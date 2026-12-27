// Use cases. Authorization is decided here, once, for every entry point (CLAUDE.md invariant 1): a story is visible
// only to its members, and to anyone else it does not exist. Every change to history goes through commitChange:
// validate against the branch's history with the pure reducer, then commit with the expected head and the command's
// receipt in one transaction (docs/STATE-MANAGEMENT.md, "Transaction recipe").
import {
    REDUCER_VERSION, canContinue, canonical, effective, plan, replay, resolve, validate, InvalidEvent,
    type BundleAction, type BundleEntry, type Context, type EventBody, type Operation, type Problem, type Role, type State,
} from '@cn2/core';
import { CATALOG, MUG_TEMPLATE, worldView } from '@cn2/modules';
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

/** Templates: blank (the base modules, nothing in them), mug (the test world) and bare (only the clock; install the rest). */
export function createStory(ctx: Context, p: Ports, input: { title: string; createKey: string | null; template: 'blank' | 'mug' | 'bare' }): StorySummary {
    const s = p.stories.create({ id: p.ids.next(), ownerId: ctx.accountId, title: input.title, createdAt: ctx.now.toISOString() }, input.createKey, p.ids.next());
    const branch = p.history.currentBranch(s.id);
    const first = (body: EventBody) => p.history.commit({ branchId: branch.id, expectedHead: 0, eventId: p.ids.next(), actorId: ctx.accountId, now: ctx.now.toISOString(), command: null, body });
    if (input.template === 'mug' && branch.head === 0) {
        const r = plan(CATALOG, CATALOG.base, stateAt(p, branch.id).world, { ops: MUG_TEMPLATE, role: 'system', actorId: null, newId: () => p.ids.next() });
        if (!r.ok) throw new Error(`the test world does not plan: ${r.errors.map(e => e.message).join('; ')}`);
        first({ type: 'module', ops: [...r.ops], events: [...r.events] });
    }
    if (input.template === 'bare' && branch.head === 0) first({ type: 'modules.changed', action: 'set', bundle: [{ id: 'clock', version: '1.0.0' }] });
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
    if (mode === 'cold') return replay(CATALOG, events);
    let at = target;
    for (;;) {
        const cp = p.history.snapshotAtOrBefore(branchId, at, REDUCER_VERSION);
        if (!cp) return replay(CATALOG, events);
        if (canContinue(cp.seq, events.filter(e => e.seq > cp.seq))) return replay(CATALOG, events, cp);
        if (cp.seq === 0) return replay(CATALOG, events);
        at = cp.seq - 1;
    }
}

export { worldView, CATALOG };

/** The bundle in force before the newest bundle change that still counts (not undone), or null if there is none. */
function previousBundle(p: Ports, branchId: string): readonly BundleEntry[] | null {
    const events = p.history.events(branchId);
    const { undone } = effective(events);
    const last = [...events].reverse().find(e => e.body.type === 'modules.changed' && !undone.has(e.seq));
    return last ? stateAt(p, branchId, last.seq - 1).bundle : null;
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
        world: worldView(state),
        modules: {
            installed: state.bundle.map(e => ({ id: e.id, version: e.version })),
            dormant: Object.entries(state.dormant).map(([id, d]) => ({ id, version: d.version })).sort((x, y) => x.id.localeCompare(y.id)),
            canRollBack: previousBundle(p, b.id) !== null,
        },
        attempt: a && { attemptId: a.attemptId, commandId: a.commandId, playerText: a.playerText, text: a.text },
    };
}

/** Every module version this build can run, for the module panel and GET /api/v2/modules. */
export function moduleCatalog() {
    return {
        base: CATALOG.base.map(e => ({ id: e.id, version: e.version })),
        modules: CATALOG.modules.map(m => ({ id: m.id, version: m.version, summary: m.summary, requires: { ...m.requires }, conflicts: { ...m.conflicts }, operations: Object.keys(m.commands) })),
    };
}

// ---- changes to history ----------------------------------------------------------------------------------------

export type WireProblem = { code: string; index: number; field?: string; message: string; candidates?: Array<{ id: string; name: string }> };
export type ChangeResult =
    | { kind: 'not-found' } | { kind: 'refused'; reason: string; problems?: WireProblem[] } | { kind: 'busy' }
    | { kind: 'stale'; head: number } | { kind: 'conflict' }
    | { kind: 'committed'; head: number; duplicate: boolean };

type Built = { body: EventBody; extra?: Partial<Pick<Commit, 'occurrences' | 'revisions' | 'identities' | 'jobs' | 'preview'>> };
type ChangeInput = { commandId: string; expectedHead: string; digestOf: unknown; gate?: () => string | null; build: (role: Role) => Built | { refused: string; problems?: WireProblem[] } | { stale: true } };

const wire = (ps: readonly Problem[]): WireProblem[] => ps.map(x => ({ code: x.code, index: x.index, ...(x.field ? { field: x.field } : {}), message: x.message, ...(x.candidates ? { candidates: x.candidates.map(c => ({ id: c.id, name: c.name })) } : {}) }));
const refusedBy = (ps: readonly Problem[]) => ({ refused: ps.map(x => x.message).join('; '), problems: wire(ps) });

/**
 * The one recipe for every change to a branch (docs/STATE-MANAGEMENT.md, "Transaction recipe"): membership, the
 * command's receipt (a retry gets the first result, another body with the same key is a conflict), a running
 * reply, the expected head, then build the event, validate it against the branch with the reducer, and commit it
 * with its receipt in one transaction. Stale and malformed requests write nothing.
 */
function commitChange(ctx: Context, p: Ports, storyId: string, input: ChangeInput, publish: Publish): ChangeResult {
    const role = p.stories.role(storyId, ctx.accountId);
    if (!role) return { kind: 'not-found' };
    if (role === 'viewer') return { kind: 'refused', reason: 'Viewers cannot change the story.' };
    const b = p.history.currentBranch(storyId);
    const command: CommandKey = { principal: ctx.accountId, key: input.commandId, digest: canonical(input.digestOf) };
    const known = p.history.receipt(command.principal, b.id, command.key, command.digest);
    if (known) return known.kind === 'conflict' ? known : { kind: 'committed', head: known.seq, duplicate: true };
    const closed = input.gate?.() ?? null;
    if (closed !== null) return { kind: 'refused', reason: closed };
    if (p.turns.running(storyId)) return { kind: 'busy' };
    const expected = /^s\d+$/.test(input.expectedHead) ? headSeq(input.expectedHead) : -1;
    if (expected !== b.head) return { kind: 'stale', head: b.head };
    const built = input.build(role);
    if ('stale' in built) return { kind: 'stale', head: b.head };
    if ('refused' in built) return { kind: 'refused', reason: built.refused, ...(built.problems ? { problems: built.problems } : {}) };
    try { validate(CATALOG, p.history.events(b.id), built.body); }
    catch (e) { if (e instanceof InvalidEvent) return { kind: 'refused', reason: e.message }; throw e; }
    const r = p.history.commit({ branchId: b.id, expectedHead: expected, eventId: p.ids.next(), body: built.body, actorId: ctx.accountId, now: ctx.now.toISOString(), command, announce: true, ...built.extra });
    switch (r.kind) {
        case 'committed':
            maybeCheckpoint(p, b.id, r.seq);
            if (r.delivery) publish(storyId)(r.delivery);
            return { kind: 'committed', head: r.seq, duplicate: false };
        case 'duplicate': return { kind: 'committed', head: r.seq, duplicate: true };
        default: return r;
    }
}
const fixed = (body: EventBody, extra?: Built['extra']) => (): Built => ({ body, ...(extra ? { extra } : {}) });

export type Publish = (storyId: string) => (e: StoredEvent) => void;

function maybeCheckpoint(p: Ports, branchId: string, seq: number) {
    if (seq % CHECKPOINT_EVERY === 0) p.history.saveSnapshot(branchId, stateAt(p, branchId, seq), REDUCER_VERSION);
}

/** Plan a batch of module operations at the branch's head, as the given role (P05.2). */
function planAtHead(p: Ports, branchId: string, ops: unknown, role: Role) {
    const s = stateAt(p, branchId);
    return plan(CATALOG, s.bundle, s.world, { ops, role, actorId: null, newId: () => p.ids.next() });
}

/** Run a batch of module operations: planned at the head, validated and committed as one event, or refused whole. */
export function runCommand(ctx: Context, p: Ports, storyId: string, c: { commandId: string; expectedHead: string; ops: unknown }, publish: Publish): ChangeResult {
    return commitChange(ctx, p, storyId, {
        commandId: c.commandId, expectedHead: c.expectedHead, digestOf: { ops: c.ops },
        build: role => {
            const r = planAtHead(p, p.history.currentBranch(storyId).id, c.ops, role);
            return r.ok ? { body: { type: 'module', ops: [...r.ops], events: [...r.events] } } : refusedBy(r.errors);
        },
    }, publish);
}

export const PREVIEW_MINUTES = 10;
export type PreviewResult =
    | { kind: 'not-found' } | { kind: 'refused'; reason: string; problems?: WireProblem[] } | { kind: 'busy' } | { kind: 'stale'; head: number }
    | { kind: 'preview'; token: string; head: number; events: Array<{ type: string; data: unknown }>; affected: string[]; expiresAt: string };

/**
 * Plan without committing: the same pipeline as runCommand, on a disposable copy. The plan is kept under a single-use
 * token for this account and head; applying it commits exactly this plan or asks for a new preview. A refused or
 * stale preview stores nothing.
 */
export function previewCommand(ctx: Context, p: Ports, storyId: string, c: { expectedHead: string; ops: unknown }): PreviewResult {
    const role = p.stories.role(storyId, ctx.accountId);
    if (!role) return { kind: 'not-found' };
    if (role === 'viewer') return { kind: 'refused', reason: 'Viewers cannot change the story.' };
    if (p.turns.running(storyId)) return { kind: 'busy' };
    const b = p.history.currentBranch(storyId);
    if (!/^s\d+$/.test(c.expectedHead) || headSeq(c.expectedHead) !== b.head) return { kind: 'stale', head: b.head };
    const r = planAtHead(p, b.id, c.ops, role);
    if (!r.ok) { const x = refusedBy(r.errors); return { kind: 'refused', reason: x.refused, problems: x.problems }; }
    const body: EventBody = { type: 'module', ops: [...r.ops], events: [...r.events] };
    try { validate(CATALOG, p.history.events(b.id), body); }
    catch (e) { if (e instanceof InvalidEvent) return { kind: 'refused', reason: e.message }; throw e; }
    const token = p.ids.next();
    const expiresAt = new Date(ctx.now.getTime() + PREVIEW_MINUTES * 60_000).toISOString();
    p.history.savePreview({ token, storyId, branchId: b.id, principal: ctx.accountId, head: b.head, body, createdAt: ctx.now.toISOString(), expiresAt, consumedAt: null });
    return { kind: 'preview', token, head: b.head, events: r.events.map(e => ({ type: e.type, data: e.data })), affected: [...r.affected], expiresAt };
}

/** Commit a stored preview, once, only while the branch is still at the head it was planned against. */
export function applyPreview(ctx: Context, p: Ports, storyId: string, c: { commandId: string; token: string }, publish: Publish): ChangeResult {
    const pr = p.history.preview(c.token);
    if (!pr || pr.storyId !== storyId || pr.principal !== ctx.accountId) return p.stories.role(storyId, ctx.accountId) ? { kind: 'refused', reason: 'No such preview. Preview again.' } : { kind: 'not-found' };
    return commitChange(ctx, p, storyId, {
        commandId: c.commandId, expectedHead: headText(pr.head), digestOf: { apply: c.token },
        gate: () => pr.consumedAt !== null ? 'That preview was already applied. Preview again.'
            : Date.parse(pr.expiresAt) <= ctx.now.getTime() ? 'That preview has expired. Preview again.' : null,
        build: () => {
            if (pr.branchId !== p.history.currentBranch(storyId).id) return { stale: true };
            return { body: pr.body, extra: { preview: pr.token } };
        },
    }, publish);
}

/**
 * Install, update or disable modules, or roll back to the bundle before the last change: the whole new bundle is
 * resolved (dependencies, versions, conflicts, cycles) and committed as one event, or nothing changes. Disabling
 * keeps the module's records (dormant) so enabling it again restores them. Owners only.
 */
export function changeModules(ctx: Context, p: Ports, storyId: string, c: { commandId: string; expectedHead: string; action: Exclude<BundleAction, 'set'>; modules: Array<{ id: string; version?: string | undefined }> }, publish: Publish): ChangeResult {
    return commitChange(ctx, p, storyId, {
        commandId: c.commandId, expectedHead: c.expectedHead, digestOf: { modules: c.action, list: c.modules },
        build: role => {
            if (role !== 'owner') return { refused: 'Only the story\'s owner can change its modules.' };
            const b = p.history.currentBranch(storyId);
            const s = stateAt(p, b.id);
            const current = new Map(s.bundle.map(e => [e.id, e]));
            const latest = (id: string) => CATALOG.versions(id).at(-1);
            let next: BundleEntry[];
            const ids = c.modules.map(m => m.id);
            if (new Set(ids).size !== ids.length) return { refused: 'A module is listed twice.' };
            switch (c.action) {
                case 'install':
                    if (!c.modules.length) return { refused: 'Name the modules to install.' };
                    for (const m of c.modules) if (current.has(m.id)) return { refused: `${m.id} is already installed.` };
                    next = [...s.bundle, ...c.modules.map(m => ({ id: m.id, version: m.version ?? s.dormant[m.id]?.version ?? latest(m.id) ?? '0.0.0' }))];
                    break;
                case 'update':
                    if (!c.modules.length) return { refused: 'Name the modules to update.' };
                    for (const m of c.modules) if (!current.has(m.id)) return { refused: `${m.id} is not installed.` };
                    next = s.bundle.map(e => { const m = c.modules.find(x => x.id === e.id); return m ? { ...e, version: m.version ?? latest(e.id) ?? e.version } : e; });
                    if (next.every((e, i) => e.version === s.bundle[i]!.version)) return { refused: 'Those modules are already at that version.' };
                    break;
                case 'disable':
                    if (!c.modules.length) return { refused: 'Name the modules to disable.' };
                    for (const m of c.modules) if (!current.has(m.id)) return { refused: `${m.id} is not installed.` };
                    next = s.bundle.filter(e => !ids.includes(e.id));
                    break;
                case 'rollback': {
                    if (c.modules.length) return { refused: 'A rollback restores the whole previous bundle; list no modules.' };
                    const prev = previousBundle(p, b.id);
                    if (!prev) return { refused: 'There is no earlier module change to roll back.' };
                    next = prev.map(e => ({ ...e }));
                    break;
                }
            }
            next.sort((x, y) => x.id.localeCompare(y.id));
            const r = resolve(CATALOG, next);
            if (!r.ok) return { refused: r.problems.map(x => x.message).join('; '), problems: r.problems.map(x => ({ code: x.code, index: -1, field: x.module, message: x.message })) };
            return { body: { type: 'modules.changed', action: c.action, bundle: next.map(e => ({ id: e.id, version: e.version, ...(e.settings !== undefined ? { settings: e.settings } : {}) })) } };
        },
    }, publish);
}

/** The app's world buttons (P04), now module operations: give an item to an actor (or put it down), or move the clock. */
export function worldCommand(ctx: Context, p: Ports, storyId: string, c: { commandId: string; expectedHead: string } & ({ op: 'transfer'; item: string; to: string | null } | { op: 'advance'; minutes: number }), publish: Publish): ChangeResult {
    const ops: Operation[] = c.op === 'transfer'
        ? [c.to === null ? { kind: 'item.drop', schema: 1, payload: { item: c.item } } : { kind: 'item.give', schema: 1, payload: { item: c.item, to: c.to } }]
        : [{ kind: 'clock.advance', schema: 1, payload: { minutes: c.minutes } }];
    return runCommand(ctx, p, storyId, { commandId: c.commandId, expectedHead: c.expectedHead, ops }, publish);
}

/** A new revision of a line: the old text stays, and is restorable. Equal text is still a new revision. */
export function editLine(ctx: Context, p: Ports, storyId: string, occurrence: string, c: { commandId: string; expectedHead: string; text: string }, publish: Publish, source: 'edited' | 'restored' = 'edited'): ChangeResult {
    const current = stateAt(p, p.history.currentBranch(storyId).id).lines.find(l => l.occurrence === occurrence);
    if (!current || !readStory(ctx, p, storyId)) return { kind: 'not-found' };
    const revision = p.ids.next();
    return commitChange(ctx, p, storyId, {
        commandId: c.commandId, expectedHead: c.expectedHead, digestOf: { occurrence, text: c.text, source },
        build: fixed({ type: 'revision.added', occurrence, revision }, { revisions: [{ id: revision, occurrence, text: c.text, source, parentId: current.revision }] }),
    }, publish);
}

export function restoreRevision(ctx: Context, p: Ports, storyId: string, occurrence: string, c: { commandId: string; expectedHead: string; revision: string }, publish: Publish): ChangeResult {
    const old = p.history.revision(c.revision);
    if (!old || old.occurrence !== occurrence) return { kind: 'not-found' };
    return editLine(ctx, p, storyId, occurrence, { commandId: c.commandId, expectedHead: c.expectedHead, text: old.text }, publish, 'restored');
}

export function deleteLine(ctx: Context, p: Ports, storyId: string, occurrence: string, c: { commandId: string; expectedHead: string }, publish: Publish): ChangeResult {
    const body: EventBody = { type: 'occurrence.deleted', occurrence };
    return commitChange(ctx, p, storyId, { commandId: c.commandId, expectedHead: c.expectedHead, digestOf: body, build: fixed(body) }, publish);
}

/** Undo (or, aimed at an undo, redo) an earlier event: a new event; the old one stays in history. */
export function undoEvent(ctx: Context, p: Ports, storyId: string, c: { commandId: string; expectedHead: string; seq: number }, publish: Publish): ChangeResult {
    const body: EventBody = { type: 'event.undone', seq: c.seq };
    return commitChange(ctx, p, storyId, { commandId: c.commandId, expectedHead: c.expectedHead, digestOf: body, build: fixed(body) }, publish);
}

/**
 * Correct an earlier world event without rewriting it: the new operations are planned against the state just
 * before that event, with the modules then in force, and the whole history must still replay after the change.
 */
export function correctEvent(ctx: Context, p: Ports, storyId: string, c: { commandId: string; expectedHead: string; seq: number; ops: Operation[] }, publish: Publish): ChangeResult {
    return commitChange(ctx, p, storyId, {
        commandId: c.commandId, expectedHead: c.expectedHead, digestOf: { correct: c.seq, ops: c.ops },
        build: role => {
            const b = p.history.currentBranch(storyId);
            if (!Number.isInteger(c.seq) || c.seq < 1 || c.seq > b.head) return { refused: `no event ${c.seq}` };
            const before = stateAt(p, b.id, c.seq - 1);
            const r = plan(CATALOG, before.bundle, before.world, { ops: c.ops, role, actorId: null, newId: () => p.ids.next() });
            return r.ok ? { body: { type: 'event.corrected', seq: c.seq, operations: [...r.ops], events: [...r.events] } } : refusedBy(r.errors);
        },
    }, publish);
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
        build: fixed({ type: 'lines.imported', lines: rows.map(r => ({ occurrence: r.occurrence, revision: r.revision, role: r.role })) }, {
            occurrences: rows.map(r => ({ id: r.occurrence, role: r.role, authorId: null })),
            revisions: rows.map(r => ({ id: r.revision, occurrence: r.occurrence, text: r.text, source: 'imported' as const, parentId: null })),
            identities: rows.map(r => ({ namespace: c.namespace, sourceId: r.sourceId, targetId: r.occurrence })),
        }),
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
