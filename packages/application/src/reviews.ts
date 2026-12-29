// What waits for a person (P08.3): proposals held back, contradictions two corrections did not settle, replies that
// could not be read, and suggestions. Applying one plans it on the story as it is now, as the person applying it; an
// item whose reply has changed since has expired and changes nothing.
import type { Context, ModuleEvent } from '@cn2/core';
import { bind, commitChange, headOf, planAtHead, refusedBy, staleOf, type ChangeResult, type Publish } from './change.ts';
import type { AiSettings } from './director.ts';
import type { Ports, ReviewRecord, TraceRecord } from './ports.ts';
import { aiSettings, readKey } from './scene.ts';
import { stateAt } from './state.ts';
import { readTurns, refresh, toRead } from './tracking.ts';
import type { WorkPayload } from './turns.ts';

/** Which items still stand on a branch: the reply each came from is there, in the same words. */
function standing(p: Ports, branchId: string): (r: ReviewRecord) => boolean {
    const rev = new Map(stateAt(p, branchId).lines.map(l => [l.occurrence, l.revision])), keys = new Map<string, string>();
    for (const e of p.history.events(branchId)) if (e.body.type === 'turn.committed') keys.set(e.body.reply.occurrence, readKey(rev.get(e.body.player.occurrence) ?? '', rev.get(e.body.reply.occurrence) ?? ''));
    return r => (r.occurrence === null ? r.branchId === branchId : keys.get(r.occurrence) === r.revision);
}
/** Only the owner: an item quotes what others in the story may not know. */
const mayDecide = (role: string | null) => role === 'owner';
const NOT_YOURS = 'Only the story\'s owner decides that.';

/** What is open on the branch now, oldest first; null to anyone who does not decide here. */
export function openReviews(ctx: Context, p: Ports, storyId: string): ReviewRecord[] | null {
    if (!mayDecide(p.stories.role(storyId, ctx.accountId))) return null;
    const open = p.direction.reviews(storyId, 'open');
    return open.length ? open.filter(standing(p, p.history.currentBranch(storyId).id)) : [];
}

function toApply(p: Ports, storyId: string, id: string, branchId: string, role: string): ReviewRecord | { notFound: true } | { refused: string } {
    if (!mayDecide(role)) return { refused: NOT_YOURS };
    const r = p.direction.review(id);
    if (!r || r.storyId !== storyId) return { notFound: true };
    if (r.status !== 'open') return { refused: 'That was decided already.' };
    if (!standing(p, branchId)(r)) return { refused: 'That reply has changed since. There is nothing left to decide here.' };
    return r.finding.ops.length ? r : { refused: 'There is nothing to apply. Edit the reply, or dismiss this.' };
}
export type ReviewPreview = Extract<ChangeResult, { kind: 'not-found' | 'refused' | 'stale' | 'busy' }> | { kind: 'preview'; head: number; branchId: string; events: ModuleEvent[]; affected: string[] };
/** What applying it would do now. Nothing is written; applying plans it again at the same head, so it does the same. */
export function previewReview(ctx: Context, p: Ports, storyId: string, id: string, expectedHead: string): ReviewPreview {
    const role = p.stories.role(storyId, ctx.accountId);
    if (!role) return { kind: 'not-found' };
    const { current: b, fresh } = bind(p, storyId, expectedHead), r = toApply(p, storyId, id, b.id, role);
    if ('notFound' in r) return { kind: 'not-found' };
    if ('refused' in r) return { kind: 'refused', reason: r.refused };
    if (!fresh) return staleOf(b);
    const out = planAtHead(p, b.id, r.finding.ops, role);
    if (!out.ok) { const bad = refusedBy(out.errors); return { kind: 'refused', reason: bad.refused, problems: bad.problems }; }
    return { kind: 'preview', head: b.head, branchId: b.id, events: [...out.events], affected: [...out.affected] };
}

export function applyReview(ctx: Context, p: Ports, storyId: string, id: string, c: { commandId: string; expectedHead: string }, publish: Publish): ChangeResult {
    return commitChange(ctx, p, storyId, {
        commandId: c.commandId, expectedHead: c.expectedHead, digestOf: { review: id, apply: true },
        build: (role, b) => {
            const r = toApply(p, storyId, id, b.id, role);
            if (!('finding' in r)) return r;
            const out = planAtHead(p, b.id, r.finding.ops, role);
            return out.ok ? { body: { type: 'module', ops: [...out.ops], events: [...out.events] }, extra: { closeReviews: { ids: [id], status: 'applied' } } } : refusedBy(out.errors);
        },
    }, publish);
}

/**
 * Decide against it. For a reply that was never read, that says it changed nothing, which the history then records;
 * anything else is only closed.
 */
export function dismissReview(ctx: Context, p: Ports, storyId: string, id: string, c: { commandId: string; expectedHead: string }, publish: Publish): ChangeResult {
    const role = p.stories.role(storyId, ctx.accountId), r = p.direction.review(id);
    if (!role || (mayDecide(role) && r?.storyId !== storyId)) return { kind: 'not-found' };
    if (!mayDecide(role) || !r) return { kind: 'refused', reason: NOT_YOURS };
    const b = p.history.currentBranch(storyId);
    const turn = r.finding.kind === 'untracked' && r.status === 'open' ? readTurns(p.history.events(b.id), stateAt(p, b.id)).find(t => t.body.reply.occurrence === r.occurrence && t.now === r.revision && t.from === null) : undefined;
    if (!turn) {
        if (r.status === 'applied') return { kind: 'refused', reason: 'That was decided already.' };
        const closed = p.direction.close(id, 'dismissed', ctx.now.toISOString());
        if (closed) refresh(p, publish, storyId, b.id);
        return { kind: 'committed', head: b.head, duplicate: !closed, branchId: b.id };
    }
    return commitChange(ctx, p, storyId, {
        commandId: c.commandId, expectedHead: c.expectedHead, digestOf: { review: id, apply: false },
        build: () => ({ body: { type: 'event.corrected', seq: turn.seq, operations: [], events: [], revision: turn.now }, extra: { closeReviews: { ids: [id], status: 'dismissed' } } }),
    }, publish);
}

/** A turn's or a piece of work's account of itself. The story's owner only: it names what was kept from whom. */
export function readTrace(ctx: Context, p: Ports, storyId: string, key: string): TraceRecord | null {
    return p.stories.role(storyId, ctx.accountId) === 'owner' ? p.direction.trace(storyId, key) : null;
}

export type WorkItem = Readonly<{ key: string; what: string; state: 'waiting' | 'running' | 'done' | 'failed' | 'unknown' | 'cancelled'; why: string | null; tries: number; due: string | null; updatedAt: string; account: boolean }>;
/** What the engine has been doing on the current branch: each piece of work, how it stands and why. The owner only: a reason can quote the story. */
export function readWork(ctx: Context, p: Ports, storyId: string): WorkItem[] | null {
    if (p.stories.role(storyId, ctx.accountId) !== 'owner') return null;
    const STATE = { queued: 'waiting', running: 'running', completed: 'done', failed: 'failed', unknown: 'unknown', cancelled: 'cancelled' } as const;
    return p.jobs.recent(p.history.currentBranch(storyId).id, ['track', 'work'], 100).map(({ job, due, updatedAt }) => ({
        key: job.workKey, what: job.kind === 'track' ? 'reading' : (job.payload as WorkPayload).work, state: STATE[job.state], why: job.reason, tries: job.attempts,
        due: job.state === 'queued' ? due : null, updatedAt, account: p.direction.trace(storyId, job.workKey) !== null,
    }));
}

export function readAi(ctx: Context, p: Ports, storyId: string): { settings: AiSettings; unread: number; head: string } | null {
    if (!p.stories.role(storyId, ctx.accountId)) return null;
    const b = p.history.currentBranch(storyId);
    return { settings: aiSettings(p, storyId), unread: toRead(p.history.events(b.id), stateAt(p, b.id)).length, head: headOf(b) };
}
export function saveAi(ctx: Context, p: Ports, storyId: string, s: AiSettings): { kind: 'not-found' | 'forbidden' } | { kind: 'ok'; settings: AiSettings } {
    const role = p.stories.role(storyId, ctx.accountId);
    if (!role) return { kind: 'not-found' };
    if (role !== 'owner') return { kind: 'forbidden' };
    p.direction.saveSettings(storyId, s);
    return { kind: 'ok', settings: aiSettings(p, storyId) };
}
