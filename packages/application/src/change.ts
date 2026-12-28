// The one way a story's history changes: heads, the transaction recipe (docs/STATE-MANAGEMENT.md), and planning at a
// head. Every use case that writes goes through commitChange here; background work goes through commitWork (tracking.ts),
// which writes as the engine, never as a person.
import { REDUCER_VERSION, canonical, plan, validate, InvalidEvent, type Context, type EventBody, type HistoryEvent, type Problem, type Role } from '@cn2/core';
import { CATALOG } from '@cn2/modules';
import type { BranchRecord, CommandKey, Commit, Ports, StoredEvent } from './ports.ts';
import { stateAt, CHECKPOINT_EVERY } from './state.ts';
import { heldElsewhere } from './world-log.ts';

/**
 * The version a page sees and names when it writes: the branch's sequence and the branch itself, `s<seq>@<branch>`
 * (ce9ebc9 audit A01). A fork makes a branch at the same sequence as its parent, so a sequence alone cannot tell a page
 * that saw the parent from one that saw the child. Opaque to clients: they compare it and send it back.
 */
export const headText = (seq: number, branchId: string) => `s${seq}@${branchId}`;
/** A head's sequence and branch; branchId is null for a bare `s<seq>` (an older page), which never matches a branch. */
export function parseHead(head: string): { seq: number; branchId: string | null } | null {
    const m = /^s(\d+)(?:@([0-9a-f-]{36}))?$/.exec(head);
    return m ? { seq: Number(m[1]), branchId: m[2] ?? null } : null;
}
export const headOf = (b: Pick<BranchRecord, 'id' | 'head'>) => headText(b.head, b.id);

/**
 * Each line's revisions as this branch's own history names them, oldest first (ce9ebc9 audit A10): a revision made on
 * another branch, even of a line both share, is not this branch's.
 */
export function branchRevisions(events: readonly HistoryEvent[]): Map<string, string[]> {
    const out = new Map<string, string[]>();
    const add = (occurrence: string, revision: string) => { const l = out.get(occurrence) ?? []; if (!l.includes(revision)) l.push(revision); out.set(occurrence, l); };
    for (const e of events) {
        const b = e.body;
        if (b.type === 'turn.committed') { add(b.player.occurrence, b.player.revision); add(b.reply.occurrence, b.reply.revision); }
        else if (b.type === 'lines.imported') for (const l of b.lines) add(l.occurrence, l.revision);
        else if (b.type === 'revision.added') add(b.occurrence, b.revision);
    }
    return out;
}

export type WireProblem = { code: string; index: number; field?: string; message: string; candidates?: Array<{ id: string; name: string }> };
/** A change's outcome. Heads are sequences on `branchId`; the wire shows them as headText(head, branchId). */
export type ChangeResult =
    | { kind: 'not-found' } | { kind: 'refused'; reason: string; problems?: WireProblem[] } | { kind: 'busy' }
    | { kind: 'stale'; head: number; branchId: string } | { kind: 'conflict' }
    | { kind: 'committed'; head: number; duplicate: boolean; branchId: string };

export type Built = { body: EventBody; extra?: Partial<Pick<Commit, 'occurrences' | 'revisions' | 'identities' | 'jobs' | 'preview' | 'reviews' | 'closeReviews' | 'trace' | 'note' | 'kept'>> };
export type BuildResult = Built | { refused: string; problems?: WireProblem[] } | { stale: true } | { notFound: true } | { noop: true };
export type ChangeInput = { commandId: string; expectedHead: string; digestOf: unknown; gate?: () => string | null; build: (role: Role, branch: BranchRecord) => BuildResult };

const wire = (ps: readonly Problem[]): WireProblem[] => ps.map(x => ({ code: x.code, index: x.index, ...(x.field ? { field: x.field } : {}), message: x.message, ...(x.candidates ? { candidates: x.candidates.map(c => ({ id: c.id, name: c.name })) } : {}) }));
export const refusedBy = (ps: readonly Problem[]) => ({ refused: ps.map(x => x.message).join('; '), problems: wire(ps) });

/**
 * Where a write lands (ce9ebc9 audit A01): the branch its head names, which must be one of this story's. `target` is
 * where its receipt is looked up (the named branch; the current one for a bare head); `fresh` says whether the head
 * is the current branch's current version, the only one a new change may be made against.
 */
export function bind(p: Ports, storyId: string, expectedHead: string): { current: BranchRecord; target: BranchRecord | null; fresh: boolean; seq: number } {
    const current = p.history.currentBranch(storyId);
    const h = parseHead(expectedHead);
    if (!h) return { current, target: null, fresh: false, seq: -1 };
    if (h.branchId === null) return { current, target: current, fresh: false, seq: h.seq };
    const named = p.history.branch(h.branchId);
    if (!named || named.storyId !== storyId) return { current, target: null, fresh: false, seq: h.seq };
    return { current, target: named, fresh: named.id === current.id && h.seq === current.head, seq: h.seq };
}
export const staleOf = (b: BranchRecord) => ({ kind: 'stale' as const, head: b.head, branchId: b.id });

/**
 * The one recipe for every change to a branch (docs/STATE-MANAGEMENT.md, "Transaction recipe"): membership, the
 * command's receipt on the branch its head names (a retry gets the first result, another body with the same key is a
 * conflict), a running reply, the expected head and branch, then build the event from the branch's content,
 * validate it with the reducer, and commit it with its receipt in one transaction. A receipt is consulted before any
 * content that may have changed since (A09). Stale and malformed requests write nothing.
 */
export function commitChange(ctx: Context, p: Ports, storyId: string, input: ChangeInput, publish: Publish): ChangeResult {
    const role = p.stories.role(storyId, ctx.accountId);
    if (!role) return { kind: 'not-found' };
    if (role === 'viewer') return { kind: 'refused', reason: 'Viewers cannot change the story.' };
    const { current: b, target, fresh, seq } = bind(p, storyId, input.expectedHead);
    const command: CommandKey = { principal: ctx.accountId, key: input.commandId, digest: canonical(input.digestOf) };
    const known = target && p.history.receipt(command.principal, target.id, command.key, command.digest);
    if (known) return known.kind === 'conflict' ? known : { kind: 'committed', head: known.seq, duplicate: true, branchId: target.id };
    const closed = input.gate?.() ?? null;
    if (closed !== null) return { kind: 'refused', reason: closed };
    if (p.turns.running(storyId)) return { kind: 'busy' };
    if (!fresh) return staleOf(b);
    const built = input.build(role, b);
    if ('stale' in built) return staleOf(b);
    if ('notFound' in built) return { kind: 'not-found' };
    if ('noop' in built) return { kind: 'committed', head: b.head, duplicate: true, branchId: b.id };
    if ('refused' in built) return { kind: 'refused', reason: built.refused, ...(built.problems ? { problems: built.problems } : {}) };
    try { validate(CATALOG, p.history.events(b.id), built.body); }
    catch (e) { if (e instanceof InvalidEvent) return { kind: 'refused', reason: e.message }; throw e; }
    const r = p.history.commit({ branchId: b.id, expectedHead: seq, eventId: p.ids.next(), body: built.body, actorId: ctx.accountId, now: ctx.now.toISOString(), command, announce: true, ...built.extra });
    switch (r.kind) {
        case 'committed':
            maybeCheckpoint(p, b.id, r.seq);
            if (r.delivery) publish(storyId)(r.delivery);
            return { kind: 'committed', head: r.seq, duplicate: false, branchId: b.id };
        case 'duplicate': return { kind: 'committed', head: r.seq, duplicate: true, branchId: b.id };
        case 'stale': return { kind: 'stale', head: r.head, branchId: b.id };
        default: return r;
    }
}
export const fixed = (body: EventBody, extra?: Built['extra']) => (): Built => ({ body, ...(extra ? { extra } : {}) });

export type Publish = (storyId: string) => (e: StoredEvent) => void;

export function maybeCheckpoint(p: Ports, branchId: string, seq: number) {
    if (seq % CHECKPOINT_EVERY === 0) p.history.saveSnapshot(branchId, stateAt(p, branchId, seq), REDUCER_VERSION);
}

/** Plan a batch of module operations at the branch's head, as the given role (P05.2). */
export function planAtHead(p: Ports, branchId: string, ops: unknown, role: Role) {
    const s = stateAt(p, branchId);
    const r = plan(CATALOG, s.bundle, s.world, { ops, role, actorId: null, newId: () => p.ids.next() });
    // Something scarce that another story of the same world holds is refused here, before this story builds on it (P09.3).
    const held = r.ok ? heldElsewhere(p, branchId, r.events) : null;
    return held ? { ok: false as const, errors: [{ code: 'refused' as const, index: 0, field: 'payload.resource', message: held }] } : r;
}

/**
 * The head a turn is sent against. A page that saw everything but the engine's own work since (memories, lives away
 * from the scene, a reply read for changes) is not out of date: no word it shows has changed, and a player who
 * answers quickly must not lose their turn to it. Any other change in between still makes it stale, and so
 * does a skip ahead: the engine moved the clock, but days have gone by that the page does not show.
 */
export function afterWork(p: Ports, storyId: string, h: ReturnType<typeof parseHead>): ReturnType<typeof parseHead> {
    const b = p.history.currentBranch(storyId);
    if (!h || h.branchId !== b.id || h.seq >= b.head) return h;
    const since = p.history.events(b.id).filter(e => e.seq > h.seq);
    return since.every(e => engineWork(e.body) && !(e.body.type === 'module' && e.body.work === SKIP)) ? { ...h, seq: b.head } : h;
}
/** The engine's own work: it changes no word a person wrote and answers to no one's command. */
export const engineWork = (b: EventBody): boolean => ((b.type === 'module' || b.type === 'event.undone') && b.work !== undefined) || (b.type === 'event.corrected' && b.revision !== undefined);
/** `work` of the steps of a skip ahead. */
export const SKIP = 'skip';
