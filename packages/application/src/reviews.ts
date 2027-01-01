// What waits for a person (P08.3): proposals held back, contradictions two corrections did not settle, replies that
// could not be read, and suggestions. Applying one plans it on the story as it is now, as the person applying it; an
// item whose reply has changed since has expired and changes nothing.
import { canonical, effective, type Operation, type Context, type ModuleEvent } from '@cn2/core';
import { bind, commitChange, planAtHead, refusedBy, staleOf, type ChangeResult, type Publish } from './change.ts';
import type { Ports, ReviewRecord, TraceRecord } from './ports.ts';
import { readKey } from './scene.ts';
import { stateAt } from './state.ts';
import { readTurns, refresh } from './tracking.ts';
import type { WorkPayload } from './turns.ts';
import { wordsFor } from './wording.ts';
import type { ChangeWords } from '@cn2/contracts';

/** Which items still stand on a branch: the reply each came from is there, in the same words. */
function standing(p: Ports, branchId: string, history = p.history.events(branchId)): (r: ReviewRecord) => boolean {
    const state = stateAt(p, branchId);
    const rev = new Map(state.lines.map(l => [l.occurrence, l.revision])), keys = new Map<string, string>();
    for (const e of history) if (e.body.type === 'turn.committed') keys.set(e.body.reply.occurrence, readKey(rev.get(e.body.player.occurrence) ?? '', rev.get(e.body.reply.occurrence) ?? ''));
    const ancestors = new Set<string>();
    for (let b = p.history.branch(branchId); b && !ancestors.has(b.id); b = b.parentId ? p.history.branch(b.parentId) : null)
        ancestors.add(b.id);
    const unread = new Set(readTurns(history,state).filter(t=>t.from!==t.now).map(t=>t.body.reply.occurrence));
    return r => {
        if (r.occurrence === null) return r.branchId === branchId;
        if (!ancestors.has(r.branchId)) return false;
        if (r.finding.kind === 'untracked' && r.branchId !== branchId &&
            (!ancestors.has(r.branchId) || !unread.has(r.occurrence))) return false;
        return keys.get(r.occurrence) === r.revision;
    };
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

type Ranked = { record: ReviewRecord; level: 'routine' | 'diagnostic' | 'important'; reason: string };
const quiet = new Set(['posture.set', 'person.set', 'item.move', 'item.put', 'item.drop', 'place.move', 'place.leave',
    'scene.set', 'environment.weather', 'place.door', 'environment.light', 'clothing.shown', 'gear.use', 'touch.set', 'touch.end',
    'fluid.release', 'mark.add', 'clothing.wear', 'clothing.mark', 'item.changeClothes', 'weather.set', 'meter.add', 'meter.set', 'substance.use', 'trait.evidence']);

function minor(op: Operation): boolean {
    if (op.kind !== 'clock.advance') return quiet.has(op.kind);
    const minutes = (op.payload as {minutes?: unknown} | null)?.minutes;
    return typeof minutes === 'number' && Number.isInteger(minutes) && minutes > 0 && minutes < 10;
}

// Only the same evidence on the same revision can describe a repeated decision.
// A new turn can legitimately repeat even the very same purchase or wait.
function key(r: ReviewRecord): string {
    const f = r.finding;
    return r.occurrence ? canonical([r.occurrence, r.revision, f.ops.length && (f.kind === 'held' || f.kind === 'suggestion') ? 'proposal' : f.kind, f.quote, f.ops, f.ops.length ? null : [f.why, f.cites]]) : r.id;
}

/** Recompute on read, including old saves. Never run a historical suggestion as the owner. */
export function reviewQueue(ctx: Context, p: Ports, storyId: string): Ranked[] | null {
    if (!mayDecide(p.stories.role(storyId,ctx.accountId))) return null;
    const rows = p.direction.reviews(storyId,'open');
    if (!rows.length) return [];
    const branch = p.history.currentBranch(storyId).id, history = p.history.events(branch);
    const open = rows.filter(standing(p,branch,history));
    if (!open.length) return [];
    const { corrected, undone } = effective(history);
    const relevant = new Set(open.map(r => r.occurrence));
    const recorded = new Map<string, Set<string>>();
    const before = new Map<string,number>();
    let elapsed = 0, lastSet = -1, lastTick = -1;
    const timed = new Set<string>();
    // A separate manual catch-up can follow the reply before another turn starts.
    // Never offer the identical advance twice. Recompute after an undo or correction.
    let lastReply: string | undefined;
    const last = new Map<string, number>(), turns = new Map<string, number>();
    // Only a later write to the very same field supersedes an old posture/activity suggestion.
    function field(o: Operation) {
        if (o.kind !== 'posture.set' && o.kind !== 'person.set') return null;
        const d = o.payload as Record<string,unknown> | null;
        if (!d || typeof d['who'] !== 'string') return null;
        const keys = Object.keys(d).filter(k => k !== 'who');
        return keys.length === 1 && ['pose','activity','posture'].includes(keys[0]!) ? canonical([o.kind,d['who'],keys[0]]) : null;
    }
    for (const e of history) {
        if (undone.has(e.seq) || (e.body.type !== 'turn.committed' && e.body.type !== 'module')) continue;
        if (e.body.type === 'turn.committed') before.set(e.body.reply.occurrence,elapsed);
        for (const ev of corrected.get(e.seq)?.events ?? e.body.events ?? []) {
            if (ev.type === 'clock.advanced') { elapsed += (ev.data as {minutes:number}).minutes; lastTick=e.seq; }
            if (ev.type === 'clock.set' || ev.type === 'clock.began') { lastSet=e.seq; elapsed=0; }
        }
        const ops = corrected.get(e.seq)?.operations ?? e.body.ops ?? [];
        if (e.body.type === 'turn.committed') lastReply = e.body.reply.occurrence;
        else if (lastReply && ops.length === 1 && ops[0]!.kind === 'clock.advance') {
            recorded.get(lastReply)?.add(canonical(ops[0]));
        }
        if (e.body.type === 'turn.committed' && relevant.has(e.body.reply.occurrence)) {
            const id = e.body.reply.occurrence;
            turns.set(id,e.seq);
            recorded.set(id,new Set(ops.map(o => canonical(o))));
            if (ops.some(o => o.kind === 'clock.advance' || o.kind === 'clock.set')) timed.add(id);
        }
        for (const o of ops) { const k = field(o); if (k) last.set(k,e.seq); }
    }
    const seen = new Set<string>();
    for (const status of ['applied','dismissed'] as const) for (const r of p.direction.reviews(storyId,status)) {
        if (r.branchId === branch && r.occurrence) seen.add(key(r));
    }
    return open.map((record): Ranked => {
        const {kind,ops,validationCode} = record.finding, id = record.occurrence, k = key(record);
        if (seen.has(k)) return {record,level:'routine',reason:'Duplicate of the same decision on this reply.'};
        seen.add(k);
        if (kind === 'untracked' || kind === 'conflict') return {record,level:'important',reason:'The reply needs attention.'};
        if (id && ops.length === 1) {
            const op = ops[0]!, target = field(op);
            if(kind==='held' && validationCode==='not_found' && /^(media\.(?:browse|outletUpdate)|phone\.(?:answer|hangup)|knowledge\.add)$/.test(op.kind))
                return {record,level:'diagnostic',reason:'Missing reference. Check the source and setup before retrying.'};
            if (recorded.get(id)?.has(canonical(op))) return {record,level:'routine',reason:'Already recorded on or immediately after this turn.'};
            // A background estimate belongs to its source turn. A later explicit
            // correction or enough elapsed time makes replaying that estimate unsafe.
            if (kind === 'suggestion' && record.source === 'simulate' && turns.has(id) && op.kind.startsWith('clock.')) {
                const n = (op.payload as {minutes?:number}|null)?.minutes;
                const passed = elapsed - (before.get(id) ?? elapsed);
                if (lastSet > turns.get(id)! || (op.kind === 'clock.advance' && n && n>0 && passed>=n && turns.get(id)!<lastTick))
                    return {record,level:'routine',reason:'Historical time estimate overtaken by the recorded clock. Do not replay it.'};
            }
            if (timed.has(id) && op.kind==='clock.advance' && kind==='held' &&
                (record.source==='turn'||record.source==='tracking'))
                return {record,level:'routine',reason:'Time was recorded. Check the interval before making a separate clock correction.'};
            if (timed.has(id) && op.kind === 'clock.advance' && minor(op) && kind === 'suggestion')
                return {record,level:'routine',reason:'Time already recorded. Do not add an estimated interval twice.'};
            if (target && (last.get(target) ?? -1) > (turns.get(id) ?? Infinity))
                return {record,level:'routine',reason:'A later change replaced this detail.'};
        }
        if ((!ops.length && kind === 'suggestion') || (ops.length && ops.every(minor) && ops.filter(o => o.kind === 'clock.advance').length <= 1))
            return {record,level:'diagnostic',reason:validationCode ? 'Validation refused this detail.' : 'Advisory only. No change applied.'};
        return {record,level:'important',reason:'Check this change before applying it.'};
    });
}

export function reviewCount(ctx: Context, p: Ports, storyId: string) {
    return reviewQueue(ctx,p,storyId)?.filter(x => x.level === 'important').length;
}

function toApply(ctx: Context, p: Ports, storyId: string, id: string, branchId: string, role: string): ReviewRecord | { notFound: true } | { refused: string } {
    if (!mayDecide(role)) return { refused: NOT_YOURS };
    const r = p.direction.review(id);
    if (!r || r.storyId !== storyId) return { notFound: true };
    if (r.status !== 'open') return { refused: 'That was decided already.' };
    if (!standing(p, branchId)(r)) return { refused: 'That reply has changed since. There is nothing left to decide here.' };
    if (reviewQueue(ctx,p,storyId)?.find(x => x.record.id === id)?.level === 'routine') return { refused: 'There is no new change to apply.' };
    return r.finding.ops.length ? r : { refused: 'There is nothing to apply. Edit the reply, or dismiss this.' };
}
export type ReviewPreview = Extract<ChangeResult, { kind: 'not-found' | 'refused' | 'stale' | 'busy' }> | { kind: 'preview'; head: number; branchId: string; events: ModuleEvent[]; affected: string[]; words: ChangeWords };
/** What applying it would do now. Nothing is written; applying plans it again at the same head, so it does the same. */
export function previewReview(ctx: Context, p: Ports, storyId: string, id: string, expectedHead: string): ReviewPreview {
    const role = p.stories.role(storyId, ctx.accountId);
    if (!role) return { kind: 'not-found' };
    const { current: b, fresh } = bind(p, storyId, expectedHead), r = toApply(ctx, p, storyId, id, b.id, role);
    if ('notFound' in r) return { kind: 'not-found' };
    if ('refused' in r) return { kind: 'refused', reason: r.refused };
    if (!fresh) return staleOf(b);
    const out = planAtHead(p, b.id, r.finding.ops, role);
    if (!out.ok) { const bad = refusedBy(out.errors); return { kind: 'refused', reason: bad.refused, problems: bad.problems }; }
    return { kind: 'preview', head: b.head, branchId: b.id, events: [...out.events], affected: [...out.affected], words: wordsFor(p, b.id, role, out) };
}

export function applyReview(ctx: Context, p: Ports, storyId: string, id: string, c: { commandId: string; expectedHead: string }, publish: Publish): ChangeResult {
    return commitChange(ctx, p, storyId, {
        commandId: c.commandId, expectedHead: c.expectedHead, digestOf: { review: id, apply: true },
        build: (role, b) => {
            const r = toApply(ctx, p, storyId, id, b.id, role);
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
    const { current:b, fresh } = bind(p,storyId,c.expectedHead);
    if (r.status === 'open') {
        if (!fresh) return staleOf(b);
        if (!standing(p,b.id)(r)) return { kind:'refused', reason:'That review no longer belongs to this version of the story.' };
    }
    const turn = r.finding.kind === 'untracked' && r.status === 'open' ? readTurns(p.history.events(b.id), stateAt(p, b.id)).find(t => t.body.reply.occurrence === r.occurrence && t.now === r.revision && t.from === null) : undefined;
    const inherited = r.finding.kind === 'untracked' && r.branchId !== b.id;
    if (inherited && !turn) return { kind:'refused', reason:'Read this changed reply again on this branch.' };
    if (!turn) {
        if (r.status === 'applied') return { kind: 'refused', reason: 'That was decided already.' };
        const closed = p.direction.close(id, 'dismissed', ctx.now.toISOString());
        if (closed) refresh(p, publish, storyId, b.id);
        return { kind: 'committed', head: b.head, duplicate: !closed, branchId: b.id };
    }
    return commitChange(ctx, p, storyId, {
        commandId: c.commandId, expectedHead: c.expectedHead, digestOf: { review: id, apply: false },
        build: () => ({ body: { type: 'event.corrected', seq: turn.seq, operations: turn.body.ops ?? [], events: turn.body.events ?? [], revision: turn.now }, extra: inherited ? {} : { closeReviews: { ids: [id], status: 'dismissed' } } }),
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
