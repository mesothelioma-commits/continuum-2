// Use cases. Authorization is decided here, once, for every entry point (CLAUDE.md invariant 1): a story is visible
// only to its members, and to anyone else it does not exist. Every change to history goes through commitChange:
// validate against the branch's history with the pure reducer, then commit with the expected head and the command's
// receipt in one transaction (docs/STATE-MANAGEMENT.md, "Transaction recipe").
import {
    REDUCER_VERSION, canonical, effective, plan, replay, resolve, validate, InvalidEvent,
    type BundleAction, type BundleEntry, type Context, type EventBody, type HistoryEvent, type Operation, type Problem, type Role,
} from '@cn2/core';
import { CATALOG, MUG_TEMPLATE, worldView } from '@cn2/modules';
import type { Message, StorySummary, StoryView } from '@cn2/contracts';
import type { AttemptStatus, BranchRecord, CommandKey, Commit, Derivation, InitialEvent, JobSpec, Ports, Provider, RevisionRecord, StoredEvent } from './ports.ts';

export type * from './ports.ts';
export * from './models.ts';
export * from './director.ts';
export type { Audience as LineAudience, PromptLine, PromptSection, SceneFrame } from '@cn2/modules';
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

/** A creation key reused for a different request (another title or template): nothing is created or changed (A08). */
export class CreateConflict extends Error {
    constructor() { super('That creation key was already used for a different story.'); }
}

/**
 * Templates: blank (the base modules, nothing in them), mug (the test world) and bare (only the clock; install the
 * rest). The story and its starting world are written in one transaction; a retry with the same key and request
 * returns the first story and seeds nothing twice; the same key with another request is a CreateConflict.
 */
export function createStory(ctx: Context, p: Ports, input: { title: string; createKey: string | null; template: 'blank' | 'mug' | 'bare' }): StorySummary {
    let initial: InitialEvent | null = null;
    if (input.template === 'mug') {
        const r = plan(CATALOG, CATALOG.base, replay(CATALOG, []).world, { ops: MUG_TEMPLATE, role: 'system', actorId: null, newId: () => p.ids.next() });
        if (!r.ok) throw new Error(`the test world does not plan: ${r.errors.map(e => e.message).join('; ')}`);
        initial = { eventId: p.ids.next(), body: { type: 'module', ops: [...r.ops], events: [...r.events] } };
    }
    if (input.template === 'bare') initial = { eventId: p.ids.next(), body: { type: 'modules.changed', action: 'set', bundle: [{ id: 'clock', version: '1.0.0' }] } };
    const r = p.stories.create({ id: p.ids.next(), ownerId: ctx.accountId, title: input.title, createdAt: ctx.now.toISOString() }, input.createKey, p.ids.next(), initial, canonical({ title: input.title, template: input.template }));
    if (r.kind === 'conflict') throw new CreateConflict();
    const role = p.stories.role(r.story.id, ctx.accountId);
    if (!role) throw new Error('a created story has no owner membership');
    return summary(r.story, role);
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

export { stateAt, CHECKPOINT_EVERY } from './state.ts';
import { stateAt, CHECKPOINT_EVERY } from './state.ts';

export { worldView, CATALOG };

/** The bundle in force before the newest bundle change that still counts (not undone), or null if there is none. */
function previousBundle(p: Ports, branchId: string): readonly BundleEntry[] | null {
    const events = p.history.events(branchId);
    const { undone } = effective(events);
    const last = [...events].reverse().find(e => e.body.type === 'modules.changed' && !undone.has(e.seq));
    return last ? stateAt(p, branchId, last.seq - 1).bundle : null;
}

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

export function viewStory(ctx: Context, p: Ports, storyId: string): StoryView | null {
    const story = readStory(ctx, p, storyId);
    if (!story) return null;
    const b = p.history.currentBranch(storyId);
    const state = stateAt(p, b.id);
    const counts = branchRevisions(p.history.events(b.id));
    const texts = new Map(p.history.revisions(state.lines.map(l => l.revision)).map(r => [r.id, r.text]));
    const messages: Message[] = state.lines.map(l => ({ id: l.occurrence, role: l.role, text: texts.get(l.revision) ?? '', seq: l.seq, revision: l.revision, revisions: counts.get(l.occurrence)?.length ?? 1 }));
    const a = p.turns.running(storyId);
    return {
        story, head: headOf(b), messages, lastEventId: p.turns.lastEventId(storyId),
        branch: { id: b.id, parentId: b.parentId, forkSeq: b.forkSeq, head: headOf(b) },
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
/** A change's outcome. Heads are sequences on `branchId`; the wire shows them as headText(head, branchId). */
export type ChangeResult =
    | { kind: 'not-found' } | { kind: 'refused'; reason: string; problems?: WireProblem[] } | { kind: 'busy' }
    | { kind: 'stale'; head: number; branchId: string } | { kind: 'conflict' }
    | { kind: 'committed'; head: number; duplicate: boolean; branchId: string };

type Built = { body: EventBody; extra?: Partial<Pick<Commit, 'occurrences' | 'revisions' | 'identities' | 'jobs' | 'preview'>> };
type BuildResult = Built | { refused: string; problems?: WireProblem[] } | { stale: true } | { notFound: true } | { noop: true };
type ChangeInput = { commandId: string; expectedHead: string; digestOf: unknown; gate?: () => string | null; build: (role: Role, branch: BranchRecord) => BuildResult };

const wire = (ps: readonly Problem[]): WireProblem[] => ps.map(x => ({ code: x.code, index: x.index, ...(x.field ? { field: x.field } : {}), message: x.message, ...(x.candidates ? { candidates: x.candidates.map(c => ({ id: c.id, name: c.name })) } : {}) }));
const refusedBy = (ps: readonly Problem[]) => ({ refused: ps.map(x => x.message).join('; '), problems: wire(ps) });

/**
 * Where a write lands (ce9ebc9 audit A01): the branch its head names, which must be one of this story's. `target` is
 * where its receipt is looked up (the named branch; the current one for a bare head); `fresh` says whether the head
 * is the current branch's current version, the only one a new change may be made against.
 */
function bind(p: Ports, storyId: string, expectedHead: string): { current: BranchRecord; target: BranchRecord | null; fresh: boolean; seq: number } {
    const current = p.history.currentBranch(storyId);
    const h = parseHead(expectedHead);
    if (!h) return { current, target: null, fresh: false, seq: -1 };
    if (h.branchId === null) return { current, target: current, fresh: false, seq: h.seq };
    const named = p.history.branch(h.branchId);
    if (!named || named.storyId !== storyId) return { current, target: null, fresh: false, seq: h.seq };
    return { current, target: named, fresh: named.id === current.id && h.seq === current.head, seq: h.seq };
}
const staleOf = (b: BranchRecord) => ({ kind: 'stale' as const, head: b.head, branchId: b.id });

/**
 * The one recipe for every change to a branch (docs/STATE-MANAGEMENT.md, "Transaction recipe"): membership, the
 * command's receipt on the branch its head names (a retry gets the first result, another body with the same key is a
 * conflict), a running reply, the expected head and branch, then build the event from the branch's content,
 * validate it with the reducer, and commit it with its receipt in one transaction. A receipt is consulted before any
 * content that may have changed since (A09). Stale and malformed requests write nothing.
 */
function commitChange(ctx: Context, p: Ports, storyId: string, input: ChangeInput, publish: Publish): ChangeResult {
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
        build: (role, b) => {
            const r = planAtHead(p, b.id, c.ops, role);
            return r.ok ? { body: { type: 'module', ops: [...r.ops], events: [...r.events] } } : refusedBy(r.errors);
        },
    }, publish);
}

export const PREVIEW_MINUTES = 10;
export type PreviewResult =
    | { kind: 'not-found' } | { kind: 'refused'; reason: string; problems?: WireProblem[] } | { kind: 'busy' } | { kind: 'stale'; head: number; branchId: string }
    | { kind: 'preview'; token: string; head: number; branchId: string; events: Array<{ type: string; data: unknown }>; affected: string[]; expiresAt: string };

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
    const { current: b, fresh } = bind(p, storyId, c.expectedHead);
    if (!fresh) return staleOf(b);
    const r = planAtHead(p, b.id, c.ops, role);
    if (!r.ok) { const x = refusedBy(r.errors); return { kind: 'refused', reason: x.refused, problems: x.problems }; }
    const body: EventBody = { type: 'module', ops: [...r.ops], events: [...r.events] };
    try { validate(CATALOG, p.history.events(b.id), body); }
    catch (e) { if (e instanceof InvalidEvent) return { kind: 'refused', reason: e.message }; throw e; }
    const token = p.ids.next();
    const expiresAt = new Date(ctx.now.getTime() + PREVIEW_MINUTES * 60_000).toISOString();
    p.history.savePreview({ token, storyId, branchId: b.id, principal: ctx.accountId, head: b.head, body, createdAt: ctx.now.toISOString(), expiresAt, consumedAt: null });
    return { kind: 'preview', token, head: b.head, branchId: b.id, events: r.events.map(e => ({ type: e.type, data: e.data })), affected: [...r.affected], expiresAt };
}

/** Commit a stored preview, once, only while the branch is still at the head it was planned against. */
export function applyPreview(ctx: Context, p: Ports, storyId: string, c: { commandId: string; token: string }, publish: Publish): ChangeResult {
    const pr = p.history.preview(c.token);
    if (!pr || pr.storyId !== storyId || pr.principal !== ctx.accountId) return p.stories.role(storyId, ctx.accountId) ? { kind: 'refused', reason: 'No such preview. Preview again.' } : { kind: 'not-found' };
    return commitChange(ctx, p, storyId, {
        commandId: c.commandId, expectedHead: headText(pr.head, pr.branchId), digestOf: { apply: c.token },
        gate: () => pr.consumedAt !== null ? 'That preview was already applied. Preview again.'
            : Date.parse(pr.expiresAt) <= ctx.now.getTime() ? 'That preview has expired. Preview again.' : null,
        build: (_role, b) => (pr.branchId !== b.id ? { stale: true } : { body: pr.body, extra: { preview: pr.token } }),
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
        build: (role, b) => {
            if (role !== 'owner') return { refused: 'Only the story\'s owner can change its modules.' };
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

/** The background note work for a new revision of a turn's reply (A11): a note on the text now active, keyed by revision. */
export const revisionJobs = (attemptId: string, revision: string): JobSpec[] => [{ workKey: `turn-note:${attemptId}:${revision}`, kind: 'turn-note', payload: { attemptId } }];

/**
 * A new revision of a line: the old text stays, and is restorable. Equal text is still a new revision. The line is
 * looked for after the receipt (A09), so a retried edit answers with its first result even if the line has gone
 * since. A new revision of a reply queues a fresh note on it (A11).
 */
export function editLine(ctx: Context, p: Ports, storyId: string, occurrence: string, c: { commandId: string; expectedHead: string; text: string }, publish: Publish, source: 'edited' | 'restored' = 'edited', allowed?: (branchRevisions: readonly string[]) => boolean): ChangeResult {
    return commitChange(ctx, p, storyId, {
        commandId: c.commandId, expectedHead: c.expectedHead, digestOf: { occurrence, text: c.text, source },
        build: (_role, b) => {
            const current = stateAt(p, b.id).lines.find(l => l.occurrence === occurrence);
            if (!current) return { notFound: true };
            const events = p.history.events(b.id);
            if (allowed && !allowed(branchRevisions(events).get(occurrence) ?? [])) return { notFound: true };
            const revision = p.ids.next();
            const turn = events.find(e => e.body.type === 'turn.committed' && e.body.reply.occurrence === occurrence);
            const jobs = turn?.body.type === 'turn.committed' ? revisionJobs(turn.body.attemptId, revision) : [];
            return { body: { type: 'revision.added', occurrence, revision }, extra: { revisions: [{ id: revision, occurrence, text: c.text, source, parentId: current.revision }], ...(jobs.length ? { jobs } : {}) } };
        },
    }, publish);
}

/** Restore an earlier revision of a line as a new one. Only a revision this branch's history names can be restored (A10). */
export function restoreRevision(ctx: Context, p: Ports, storyId: string, occurrence: string, c: { commandId: string; expectedHead: string; revision: string }, publish: Publish): ChangeResult {
    const old = p.history.revision(c.revision);
    if (!old || old.occurrence !== occurrence) return { kind: 'not-found' };
    return editLine(ctx, p, storyId, occurrence, { commandId: c.commandId, expectedHead: c.expectedHead, text: old.text }, publish, 'restored', ids => ids.includes(old.id));
}

/** A line's revisions on the current branch, oldest first; null when there is no such line there or the caller is not a member (A10). */
export function lineRevisions(ctx: Context, p: Ports, storyId: string, occurrence: string): RevisionRecord[] | null {
    if (!readStory(ctx, p, storyId)) return null;
    const ids = branchRevisions(p.history.events(p.history.currentBranch(storyId).id)).get(occurrence);
    if (!ids) return null;
    const byId = new Map(p.history.revisions(ids).map(r => [r.id, r]));
    return ids.map(i => byId.get(i)).filter((r): r is RevisionRecord => r !== undefined);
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
        build: (role, b) => {
            if (!Number.isInteger(c.seq) || c.seq < 1 || c.seq > b.head) return { refused: `no event ${c.seq}` };
            const before = stateAt(p, b.id, c.seq - 1);
            const r = plan(CATALOG, before.bundle, before.world, { ops: c.ops, role, actorId: null, newId: () => p.ids.next() });
            return r.ok ? { body: { type: 'event.corrected', seq: c.seq, operations: [...r.ops], events: [...r.events] } } : refusedBy(r.errors);
        },
    }, publish);
}

export type ForkResult =
    | { kind: 'not-found' } | { kind: 'refused'; reason: string } | { kind: 'conflict' } | { kind: 'stale'; head: number; branchId: string }
    | { kind: 'forked'; branchId: string; head: number; duplicate: boolean };

/**
 * A new branch from the current one at `atSeq`; the parent never changes. A fork is a command (A02): it names the
 * head it was asked from and carries a command id, and the branch, its receipt, the switch to it and the notice to
 * open pages are written in one transaction. A retry returns the branch the first request made.
 */
export function forkStory(ctx: Context, p: Ports, storyId: string, c: { commandId: string; expectedHead: string; atSeq: number; makeCurrent: boolean }, publish: Publish): ForkResult {
    const role = p.stories.role(storyId, ctx.accountId);
    if (!role) return { kind: 'not-found' };
    if (role === 'viewer') return { kind: 'refused', reason: 'Viewers cannot fork the story.' };
    const { current, target, fresh, seq } = bind(p, storyId, c.expectedHead);
    const command: CommandKey = { principal: ctx.accountId, key: c.commandId, digest: canonical({ fork: c.atSeq, makeCurrent: c.makeCurrent }) };
    const known = target && p.history.receipt(command.principal, target.id, command.key, command.digest);
    if (known?.kind === 'conflict') return known;
    if (!known) {
        if (p.turns.running(storyId)) return { kind: 'refused', reason: 'A reply is being written.' };
        if (!fresh) return staleOf(current);
        if (c.atSeq > current.head) return { kind: 'refused', reason: 'That point is after the current head.' };
    }
    const r = p.history.forkCommand({ storyId, sourceId: (target ?? current).id, expectedHead: seq, atSeq: c.atSeq, newId: p.ids.next(), now: ctx.now.toISOString(), command, makeCurrent: c.makeCurrent });
    switch (r.kind) {
        case 'forked':
            if (r.delivery) publish(storyId)(r.delivery);
            return { kind: 'forked', branchId: r.branch.id, head: r.branch.head, duplicate: false };
        case 'duplicate': return { kind: 'forked', branchId: r.branchId, head: p.history.branch(r.branchId)!.head, duplicate: true };
        case 'stale': return staleOf(current);
        default: return r;
    }
}

/**
 * What became of each row of an import (A13, A14). new: not seen before (imported, once the batch commits);
 * repeated: the same source id again in the batch with the same text (one line); conflicting: the same source id
 * twice in the batch with different texts or roles; unchanged: already imported with this text; changed: already
 * imported, and the source's text is now different (held for review: the story's own revision is never replaced).
 */
export type ImportOutcome = 'new' | 'imported' | 'repeated' | 'conflicting' | 'unchanged' | 'changed';
export type ImportRow = { sourceId: string; outcome: ImportOutcome };
const sameText = (a: string, b: string) => a.replace(/\r\n?/g, '\n').trim() === b.replace(/\r\n?/g, '\n').trim();

/**
 * Import lines with source ids (a neutral bundle, P14) into this story. Membership, the receipt and the head are
 * checked before anything is looked up (A05); source ids are matched within this story, never by text. Any
 * conflicting or changed row refuses the whole batch, with every row's outcome; nothing is written.
 */
export function importLines(ctx: Context, p: Ports, storyId: string, c: { commandId: string; expectedHead: string; namespace: string; lines: Array<{ sourceId: string; role: 'player' | 'reply'; text: string }> }, publish: Publish): ChangeResult & { imported?: number; rows?: ImportRow[] } {
    let rows: ImportRow[] | undefined;
    let fresh: Array<{ sourceId: string; role: 'player' | 'reply'; text: string; occurrence: string; revision: string }> = [];
    const r = commitChange(ctx, p, storyId, {
        commandId: c.commandId, expectedHead: c.expectedHead, digestOf: { namespace: c.namespace, lines: c.lines },
        build: () => {
            const first = new Map<string, number>();
            const out: ImportRow[] = c.lines.map((l, i) => {
                const at = first.get(l.sourceId);
                if (at !== undefined) {
                    const f = c.lines[at]!;
                    return { sourceId: l.sourceId, outcome: f.role === l.role && sameText(f.text, l.text) ? 'repeated' : 'conflicting' };
                }
                first.set(l.sourceId, i);
                const target = p.history.mapped(storyId, c.namespace, l.sourceId);
                if (!target) return { sourceId: l.sourceId, outcome: 'new' };
                const was = p.history.revisionsOf(target).find(x => x.source === 'imported');
                return { sourceId: l.sourceId, outcome: was && sameText(was.text, l.text) ? 'unchanged' : 'changed' };
            });
            // A clash makes every row with that source id conflicting, the first included.
            const clash = new Set(out.filter(x => x.outcome === 'conflicting').map(x => x.sourceId));
            const all = out.map(x => (clash.has(x.sourceId) ? { ...x, outcome: 'conflicting' as const } : x));
            rows = all;
            const bad = all.filter(x => x.outcome === 'conflicting' || x.outcome === 'changed');
            if (bad.length) return { refused: `${bad.length} of ${all.length} rows cannot be imported as they are: ${[...new Set(bad.map(x => `${x.sourceId} (${x.outcome})`))].join(', ')}` };
            fresh = c.lines.flatMap((l, i) => (all[i]!.outcome === 'new' ? [{ ...l, occurrence: p.ids.next(), revision: p.ids.next() }] : []));
            if (!fresh.length) return { noop: true };
            return {
                body: { type: 'lines.imported', lines: fresh.map(x => ({ occurrence: x.occurrence, revision: x.revision, role: x.role })) },
                extra: {
                    occurrences: fresh.map(x => ({ id: x.occurrence, role: x.role, authorId: null })),
                    revisions: fresh.map(x => ({ id: x.revision, occurrence: x.occurrence, text: x.text, source: 'imported' as const, parentId: null })),
                    identities: fresh.map(x => ({ namespace: c.namespace, sourceId: x.sourceId, targetId: x.occurrence })),
                },
            };
        },
    }, publish);
    const done = r.kind === 'committed' && !r.duplicate;
    const shown = rows?.map(x => (done && x.outcome === 'new' ? { ...x, outcome: 'imported' as const } : x));
    return { ...r, ...(r.kind === 'committed' ? { imported: done ? fresh.length : 0 } : {}), ...(shown ? { rows: shown } : {}) };
}

// ---- turns -----------------------------------------------------------------------------------------------------

export type SendResult =
    | { kind: 'not-found' } | { kind: 'refused'; reason: string } | { kind: 'conflict' }
    | { kind: 'busy'; attemptId: string } | { kind: 'stale'; head: number; branchId: string }
    | { kind: 'accepted'; attemptId: string; duplicate: boolean; event: StoredEvent | null; status: AttemptStatus; reason: string | null };

/**
 * Accept a player's turn (TURN-CONTRACT steps 1-2). The caller then runs the attempt; see runAttempt. A retry of a
 * known command starts nothing and says what became of it (A04): running, committed, or discarded with its reason.
 */
export function sendTurn(ctx: Context, p: Ports, storyId: string, input: { commandId: string; expectedHead: string; text: string }): SendResult {
    const role = p.stories.role(storyId, ctx.accountId);
    if (!role) return { kind: 'not-found' };
    if (role === 'viewer') return { kind: 'refused', reason: 'Viewers cannot send turns.' };
    const h = parseHead(input.expectedHead);
    const r = p.turns.begin(storyId, {
        attemptId: p.ids.next(), expectedHead: h?.seq ?? -1, expectedBranch: h ? h.branchId : null, playerText: input.text, now: ctx.now.toISOString(),
        command: { principal: ctx.accountId, key: input.commandId, digest: canonical({ turn: input.text }) },
    });
    switch (r.kind) {
        case 'started': return { kind: 'accepted', attemptId: r.attemptId, duplicate: false, event: r.event, status: 'running', reason: null };
        case 'duplicate': return { kind: 'accepted', attemptId: r.attemptId, duplicate: true, event: null, status: r.status, reason: r.reason };
        default: return r;
    }
}

export type TurnStatusResult = { kind: 'not-found' } | { kind: 'turn'; attemptId: string; status: AttemptStatus; reason: string | null; playerText: string };

/** What became of one of the caller's turn commands, so a fresh page can recover its text (A04). Members only. */
export function turnStatus(ctx: Context, p: Ports, storyId: string, commandId: string): TurnStatusResult {
    if (!p.stories.role(storyId, ctx.accountId)) return { kind: 'not-found' };
    const s = p.turns.status(storyId, ctx.accountId, commandId);
    return s ? { kind: 'turn', ...s } : { kind: 'not-found' };
}

/** A turn note and whether it describes the text now active on the branch (A11): notes on replaced text are kept and labelled. */
export type TurnNote = Derivation & { current: boolean };
export function turnNotes(p: Ports, branchId: string): TurnNote[] {
    const notes = p.jobs.derivations(branchId).filter(d => d.kind === 'turn-note');
    const active = new Set(stateAt(p, branchId).lines.map(l => l.revision));
    return notes.map(n => ({ ...n, current: n.sourceRevision !== null && active.has(n.sourceRevision) }));
}

/** Background work recorded with each committed turn (the outbox): a note on it, written by the worker. */
export const turnJobs = (attemptId: string): JobSpec[] => [{ workKey: `turn-note:${attemptId}`, kind: 'turn-note', payload: { attemptId } }];

/**
 * Stream the provider's reply into token deliveries, then commit or discard (TURN-CONTRACT steps 2 and 5). Only the
 * provider and the commit decide the outcome: once the commit is stored, a failure to deliver or checkpoint never
 * discards it (A03); open pages catch up from the stored event.
 */
export async function runAttempt(p: Ports, provider: Provider, storyId: string, attemptId: string, playerText: string, publish: (e: StoredEvent) => void, signal: AbortSignal): Promise<'committed' | 'discarded'> {
    const deliver = (e: StoredEvent | null) => { if (e) try { publish(e); } catch { /* a page that misses it reads it from the stream */ } };
    let done: StoredEvent;
    try {
        for await (const text of provider.stream(playerText, signal)) deliver(p.turns.token(storyId, attemptId, text));
        done = p.turns.commit(storyId, attemptId, { event: p.ids.next(), player: p.ids.next(), playerRevision: p.ids.next(), reply: p.ids.next(), replyRevision: p.ids.next() }, p.clock.now().toISOString(), turnJobs(attemptId));
    } catch {
        deliver(p.turns.discard(storyId, attemptId, signal.aborted ? 'interrupted' : 'failed'));
        return 'discarded';
    }
    deliver(done);
    if (done.type !== 'committed') return 'discarded';
    try { const h = parseHead(done.data.head); if (h?.branchId) maybeCheckpoint(p, h.branchId, h.seq); } catch { /* a checkpoint only saves time */ }
    return 'committed';
}

export * from './worker.ts';
