// Use cases. Authorization is decided here, once, for every entry point (CLAUDE.md invariant 1): a story is visible
// only to its members, and to anyone else it does not exist. Every change to history goes through commitChange:
// validate against the branch's history with the pure reducer, then commit with the expected head and the command's
// receipt in one transaction (docs/STATE-MANAGEMENT.md, "Transaction recipe").
import { REDUCER_VERSION, canContinue, canonical, mugTemplate, replay, validate, InvalidEvent, type Context, type EventBody, type State } from '@cn2/core';
import type { Message, StorySummary, StoryView } from '@cn2/contracts';
import type { CommandKey, Commit, JobSpec, Ports, Provider, StoredEvent } from './ports.ts';

export type * from './ports.ts';
export type { Context } from '@cn2/core';

/** The signed-in account behind a request, or null. Sessions die with their expiry, a changed epoch, or a disabled account. */
export function resolveSession(p: Ports, tokenHash: string) {
    const s = p.sessions.get(tokenHash);
    if (!s) return null;
    const account = p.accounts.byId(s.accountId);
    if (!account || account.disabled || account.authEpoch !== s.authEpoch || Date.parse(s.expiresAt) <= p.clock.now().getTime()) {
        p.sessions.delete(tokenHash);
        return null;
    }
    return { ...s, account };
}

const summary = (s: { id: string; title: string; createdAt: string }, role: StorySummary['role']): StorySummary => ({ id: s.id, title: s.title, role, createdAt: s.createdAt });
export const headText = (seq: number) => `s${seq}`;
export const headSeq = (head: string) => Number(head.slice(1));

export function createStory(ctx: Context, p: Ports, input: { title: string; createKey: string | null; template: 'blank' | 'mug' }): StorySummary {
    const s = p.stories.create({ id: p.ids.next(), ownerId: ctx.accountId, title: input.title, createdAt: ctx.now.toISOString() }, input.createKey, p.ids.next());
    const branch = p.history.currentBranch(s.id);
    if (input.template === 'mug' && branch.head === 0) {
        p.history.commit({ branchId: branch.id, expectedHead: 0, eventId: p.ids.next(), actorId: ctx.accountId, now: ctx.now.toISOString(), command: null,
            body: { type: 'world', ops: mugTemplate({ robin: p.ids.next(), sam: p.ids.next(), mug: p.ids.next() }) } });
    }
    const role = p.stories.role(s.id, ctx.accountId);
    if (!role) throw new Error('a created story has no owner membership');
    return summary(s, role);
}

/** null when the story does not exist or the account is not a member: callers answer both the same way. */
export function readStory(ctx: Context, p: Ports, storyId: string): StorySummary | null {
    const role = p.stories.role(storyId, ctx.accountId);
    if (!role) return null;
    const s = p.stories.get(storyId);
    return s ? summary(s, role) : null;
}

export function listStories(ctx: Context, p: Ports): StorySummary[] {
    return p.stories.listFor(ctx.accountId).map(s => summary(s, s.role));
}

// ---- state: cold, from a checkpoint, through a fork ------------------------------------------------------------

export const CHECKPOINT_EVERY = 50;

/** The branch's state at `seq` (default its head): from the newest valid checkpoint that later history does not reach behind, else from the start. */
export function stateAt(p: Ports, branchId: string, seq?: number, mode: 'auto' | 'cold' = 'auto'): State {
    const b = p.history.branch(branchId);
    if (!b) throw new Error('unknown branch');
    const target = seq ?? b.head;
    const events = p.history.events(branchId, target);
    if (mode === 'cold') return replay(events);
    let at = target;
    for (;;) {
        const cp = p.history.snapshotAtOrBefore(branchId, at, REDUCER_VERSION);
        if (!cp) return replay(events);
        if (canContinue(cp.seq, events.filter(e => e.seq > cp.seq))) return replay(events, cp);
        if (cp.seq === 0) return replay(events);
        at = cp.seq - 1;
    }
}

export function viewStory(ctx: Context, p: Ports, storyId: string): StoryView | null {
    const story = readStory(ctx, p, storyId);
    if (!story) return null;
    const b = p.history.currentBranch(storyId);
    const state = stateAt(p, b.id);
    const messages: Message[] = state.lines.map(l => {
        const r = p.history.revision(l.revision);
        return { id: l.occurrence, role: l.role, text: r?.text ?? '', seq: l.seq, revision: l.revision, revisions: p.history.revisionsOf(l.occurrence).length };
    });
    const a = p.turns.running(storyId);
    return {
        story, head: headText(b.head), messages, lastEventId: p.turns.lastEventId(storyId),
        branch: { id: b.id, parentId: b.parentId, forkSeq: b.forkSeq, head: headText(b.head) },
        world: { minute: state.minute, entities: Object.values(state.entities).map(e => ({ ...e })) },
        attempt: a && { attemptId: a.attemptId, commandId: a.commandId, playerText: a.playerText, text: a.text },
    };
}

// ---- changes to history ----------------------------------------------------------------------------------------

export type ChangeResult =
    | { kind: 'not-found' } | { kind: 'refused'; reason: string } | { kind: 'busy' }
    | { kind: 'stale'; head: number } | { kind: 'conflict' }
    | { kind: 'committed'; head: number; duplicate: boolean };

type ChangeInput = { commandId: string; expectedHead: string; body: EventBody; extra?: Partial<Pick<Commit, 'occurrences' | 'revisions' | 'identities' | 'jobs'>>; digestOf?: unknown };

/** Validates and commits one event on the story's current branch, with the command's receipt. */
function commitChange(ctx: Context, p: Ports, storyId: string, input: ChangeInput, publish: Publish): ChangeResult {
    const role = p.stories.role(storyId, ctx.accountId);
    if (!role) return { kind: 'not-found' };
    if (role === 'viewer') return { kind: 'refused', reason: 'Viewers cannot change the story.' };
    const b = p.history.currentBranch(storyId);
    const command: CommandKey = { principal: ctx.accountId, key: input.commandId, digest: canonical(input.digestOf ?? input.body) };
    if (p.turns.running(storyId)) return { kind: 'busy' };
    const expected = headSeq(input.expectedHead);
    if (expected === b.head) {
        try { validate(p.history.events(b.id), input.body); }
        catch (e) { if (e instanceof InvalidEvent) return { kind: 'refused', reason: e.message }; throw e; }
    }
    const r = p.history.commit({ branchId: b.id, expectedHead: expected, eventId: p.ids.next(), body: input.body, actorId: ctx.accountId, now: ctx.now.toISOString(), command, announce: true, ...input.extra });
    switch (r.kind) {
        case 'committed':
            maybeCheckpoint(p, b.id, r.seq);
            if (r.delivery) publish(storyId)(r.delivery);
            return { kind: 'committed', head: r.seq, duplicate: false };
        case 'duplicate': return { kind: 'committed', head: r.seq, duplicate: true };
        default: return r;
    }
}

export type Publish = (storyId: string) => (e: StoredEvent) => void;

function maybeCheckpoint(p: Ports, branchId: string, seq: number) {
    if (seq % CHECKPOINT_EVERY === 0) p.history.saveSnapshot(branchId, stateAt(p, branchId, seq), REDUCER_VERSION);
}

export function worldCommand(ctx: Context, p: Ports, storyId: string, c: { commandId: string; expectedHead: string } & ({ op: 'transfer'; item: string; to: string | null } | { op: 'advance'; minutes: number }), publish: Publish): ChangeResult {
    const body: EventBody = c.op === 'transfer'
        ? { type: 'world', ops: [{ op: 'item.transfer', item: c.item, to: c.to }] }
        : { type: 'world', ops: [{ op: 'clock.advance', minutes: c.minutes }] };
    return commitChange(ctx, p, storyId, { commandId: c.commandId, expectedHead: c.expectedHead, body }, publish);
}

/** A new revision of a line: the old text stays, and is restorable. Equal text is still a new revision. */
export function editLine(ctx: Context, p: Ports, storyId: string, occurrence: string, c: { commandId: string; expectedHead: string; text: string }, publish: Publish, source: 'edited' | 'restored' = 'edited'): ChangeResult {
    const current = stateAt(p, p.history.currentBranch(storyId).id).lines.find(l => l.occurrence === occurrence);
    if (!current || !readStory(ctx, p, storyId)) return { kind: 'not-found' };
    const revision = p.ids.next();
    return commitChange(ctx, p, storyId, {
        commandId: c.commandId, expectedHead: c.expectedHead, digestOf: { occurrence, text: c.text, source },
        body: { type: 'revision.added', occurrence, revision },
        extra: { revisions: [{ id: revision, occurrence, text: c.text, source, parentId: current.revision }] },
    }, publish);
}

export function restoreRevision(ctx: Context, p: Ports, storyId: string, occurrence: string, c: { commandId: string; expectedHead: string; revision: string }, publish: Publish): ChangeResult {
    const old = p.history.revision(c.revision);
    if (!old || old.occurrence !== occurrence) return { kind: 'not-found' };
    return editLine(ctx, p, storyId, occurrence, { commandId: c.commandId, expectedHead: c.expectedHead, text: old.text }, publish, 'restored');
}

export function deleteLine(ctx: Context, p: Ports, storyId: string, occurrence: string, c: { commandId: string; expectedHead: string }, publish: Publish): ChangeResult {
    return commitChange(ctx, p, storyId, { commandId: c.commandId, expectedHead: c.expectedHead, body: { type: 'occurrence.deleted', occurrence } }, publish);
}

/** Undo (or, aimed at an undo, redo) an earlier event: a new event; the old one stays in history. */
export function undoEvent(ctx: Context, p: Ports, storyId: string, c: { commandId: string; expectedHead: string; seq: number }, publish: Publish): ChangeResult {
    return commitChange(ctx, p, storyId, { commandId: c.commandId, expectedHead: c.expectedHead, body: { type: 'event.undone', seq: c.seq } }, publish);
}

/** Correct an earlier world event in place, without rewriting it. */
export function correctEvent(ctx: Context, p: Ports, storyId: string, c: { commandId: string; expectedHead: string; seq: number; ops: Extract<EventBody, { type: 'world' }>['ops'] }, publish: Publish): ChangeResult {
    return commitChange(ctx, p, storyId, { commandId: c.commandId, expectedHead: c.expectedHead, body: { type: 'event.corrected', seq: c.seq, ops: c.ops } }, publish);
}

/** A new branch from the current one at `atSeq`; the parent never changes. */
export function forkStory(ctx: Context, p: Ports, storyId: string, c: { atSeq: number; makeCurrent: boolean }, publish: Publish): { kind: 'not-found' } | { kind: 'refused'; reason: string } | { kind: 'forked'; branchId: string; head: number } {
    const role = p.stories.role(storyId, ctx.accountId);
    if (!role) return { kind: 'not-found' };
    if (role === 'viewer') return { kind: 'refused', reason: 'Viewers cannot fork the story.' };
    const src = p.history.currentBranch(storyId);
    if (c.atSeq > src.head) return { kind: 'refused', reason: 'That point is after the current head.' };
    if (p.turns.running(storyId)) return { kind: 'refused', reason: 'A reply is being written.' };
    const b = p.history.fork(src.id, c.atSeq, p.ids.next(), ctx.now.toISOString());
    if (c.makeCurrent) { p.history.setCurrent(storyId, b.id); publish(storyId)(p.turns.changed(storyId, b.id, b.head)); }
    return { kind: 'forked', branchId: b.id, head: b.head };
}

/** Import lines with source ids (a neutral bundle, P14). Lines already imported are matched by source id, never by text, and skipped. */
export function importLines(ctx: Context, p: Ports, storyId: string, c: { commandId: string; expectedHead: string; namespace: string; lines: Array<{ sourceId: string; role: 'player' | 'reply'; text: string }> }, publish: Publish): ChangeResult & { imported?: number } {
    const fresh = c.lines.filter(l => !p.history.mapped(c.namespace, l.sourceId));
    if (!fresh.length) { const b = p.history.currentBranch(storyId); return { kind: 'committed', head: b.head, duplicate: true, imported: 0 }; }
    const rows = fresh.map(l => ({ ...l, occurrence: p.ids.next(), revision: p.ids.next() }));
    const r = commitChange(ctx, p, storyId, {
        commandId: c.commandId, expectedHead: c.expectedHead, digestOf: { namespace: c.namespace, lines: c.lines },
        body: { type: 'lines.imported', lines: rows.map(r => ({ occurrence: r.occurrence, revision: r.revision, role: r.role })) },
        extra: {
            occurrences: rows.map(r => ({ id: r.occurrence, role: r.role, authorId: null })),
            revisions: rows.map(r => ({ id: r.revision, occurrence: r.occurrence, text: r.text, source: 'imported' as const, parentId: null })),
            identities: rows.map(r => ({ namespace: c.namespace, sourceId: r.sourceId, targetId: r.occurrence })),
        },
    }, publish);
    return r.kind === 'committed' ? { ...r, imported: rows.length } : r;
}

// ---- turns -----------------------------------------------------------------------------------------------------

export type SendResult =
    | { kind: 'not-found' } | { kind: 'refused'; reason: string } | { kind: 'conflict' }
    | { kind: 'busy'; attemptId: string } | { kind: 'stale'; head: number }
    | { kind: 'accepted'; attemptId: string; duplicate: boolean; event: StoredEvent | null };

/** Accept a player's turn (TURN-CONTRACT steps 1-2). The caller then runs the attempt; see runAttempt. */
export function sendTurn(ctx: Context, p: Ports, storyId: string, input: { commandId: string; expectedHead: string; text: string }): SendResult {
    const role = p.stories.role(storyId, ctx.accountId);
    if (!role) return { kind: 'not-found' };
    if (role === 'viewer') return { kind: 'refused', reason: 'Viewers cannot send turns.' };
    const r = p.turns.begin(storyId, {
        attemptId: p.ids.next(), expectedHead: headSeq(input.expectedHead), playerText: input.text, now: ctx.now.toISOString(),
        command: { principal: ctx.accountId, key: input.commandId, digest: canonical({ turn: input.text }) },
    });
    switch (r.kind) {
        case 'started': return { kind: 'accepted', attemptId: r.attemptId, duplicate: false, event: r.event };
        case 'duplicate': return { kind: 'accepted', attemptId: r.attemptId, duplicate: true, event: null };
        default: return r;
    }
}

/** Background work recorded with each committed turn (the outbox): a note on it, written by the worker. */
export const turnJobs = (attemptId: string): JobSpec[] => [{ workKey: `turn-note:${attemptId}`, kind: 'turn-note', payload: { attemptId } }];

/** Stream the provider's reply into token deliveries, then commit or discard (TURN-CONTRACT steps 2 and 5). */
export async function runAttempt(p: Ports, provider: Provider, storyId: string, attemptId: string, playerText: string, publish: (e: StoredEvent) => void, signal: AbortSignal): Promise<'committed' | 'discarded'> {
    try {
        for await (const text of provider.stream(playerText, signal)) publish(p.turns.token(storyId, attemptId, text));
        const done = p.turns.commit(storyId, attemptId, { event: p.ids.next(), player: p.ids.next(), playerRevision: p.ids.next(), reply: p.ids.next(), replyRevision: p.ids.next() }, p.clock.now().toISOString(), turnJobs(attemptId));
        publish(done);
        if (done.type === 'committed') maybeCheckpoint(p, p.history.currentBranch(storyId).id, headSeq(done.data.head));
        return done.type === 'committed' ? 'committed' : 'discarded';
    } catch {
        publish(p.turns.discard(storyId, attemptId, signal.aborted ? 'interrupted' : 'failed'));
        return 'discarded';
    }
}

export * from './worker.ts';
