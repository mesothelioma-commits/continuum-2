// Use cases. Authorization is decided here, once, for every entry point (CLAUDE.md invariant 1): a story is visible
// only to its members, and to anyone else it does not exist. Every change to history goes through commitChange:
// validate against the branch's history with the pure reducer, then commit with the expected head and the command's
// receipt in one transaction (docs/STATE-MANAGEMENT.md, "Transaction recipe").
import { dialogue } from './scene.ts';
import {
    REDUCER_VERSION, type State, before as beforeEvent, canonical, effective, plan, replay, resolve, validate, InvalidEvent,
    type BundleAction, type BundleEntry, type Context, type EventBody, type HistoryEvent, type Operation, type Problem, type Role,
} from '@cn2/core';
import { storyPackChoices } from './lore-defaults.ts';
export { setCampaignLore } from './lore-defaults.ts';
import { sceneFrame, packSettings, activePacks, packAllows, packBundle, packDefaults, editions, type PackChoice, CATALOG, MUG_TEMPLATE, memberView, worldView, type ThingAct } from '@cn2/modules';
import type { CreateStory, LinesPage, Message, StorySummary, StoryView } from '@cn2/contracts';
import type { AttemptStatus, BranchRecord, CommandKey, Commit, Derivation, InitialEvent, JobSpec, Ports, RevisionRecord, StoredEvent, TurnState } from './ports.ts';

export type * from './ports.ts';
export { branchRevisions, headOf, headText, parseHead, type ChangeResult, type Publish, type WireProblem } from './change.ts';
import { afterWork, bind, branchRevisions, commitChange, fixed, headOf, headText, parseHead, planAtHead, refusedBy, staleOf, type ChangeResult, type Publish, type WireProblem } from './change.ts';
export * from './branches.ts';
import { alternates, lastChange, fixedCampaignReply } from './branches.ts';
export { readPerson, readThing, readThings } from './things.ts';
import { actOnThing } from './things.ts';
export { PRACTICE, isPractice, practiceWriter } from './practice.ts';
import { practiceOf, practiceStart } from './practice.ts';
export { addAccount, changeAccount, readAccounts, renewSessions, workState } from './accounts.ts';
export { readPreferences, savePreferences } from './preferences.ts';
export { previewCorrection, readChoices } from './corrections.ts';
export { previewCommand, PREVIEW_MINUTES, type PreviewResult } from './preview.ts';
export { readPhone } from './phone.ts';
export { readTies } from './ties.ts';
export { readPages } from './pages.ts';
export { deleteNote, readJournal, readLived, saveNote, type JournalAct, type NoteResult } from './journal.ts';
export { readMap, readRoutes, type MapAct } from './map.ts';
export { readAround, setAround } from './around.ts';
export { changeStory, deleteStory, emptyTrash, readHome, type HomeResult } from './home.ts';
import { listed } from './home.ts';
import { createWorld, setWorld } from './worlds.ts';
import { isMapAct, useMap, type MapAct } from './map.ts';
import { isJournalAct, useJournal, type JournalAct } from './journal.ts';
import { usePhone, type PhoneAct } from './phone.ts';
import { answerFor, isAnswer, type AnswerAct } from './ties.ts';
import { isPageAct, usePages, type PageAct } from './pages.ts';
export * from './models.ts';
export * from './runtime.ts';
export * from './story-file.ts';
export * from './director.ts';
export { trackerTrial } from './tracker-trial.ts';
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

/** A creation key reused for a different request (another title or template): nothing is created or changed (A08). */
export class CreateConflict extends Error {
    constructor() { super('That creation key was already used for a different story.'); }
}

/**
 * Templates: full (every module of this build, and who, where and when it begins), blank (the base modules, nothing in
 * them), mug (the test world) and bare (only the clock; install the rest). A shared world is joined from its first moment. The story and its starting world are written in one transaction; a retry with the same key and request
 * returns the first story and seeds nothing twice; the same key with another request is a CreateConflict.
 */
export function createStory(ctx: Context, p: Ports, input: { title: string; createKey: string | null; template: CreateStory['template']; start?: CreateStory['start']; world?: CreateStory['world'] }): StorySummary {
    let initial: InitialEvent | InitialEvent[] | null = null;
    if (input.world && 'id' in input.world && p.worlds.get(input.world.id)?.ownerId !== ctx.accountId) throw new CreateRefused('That world is not there.');
    if (input.world && 'id' in input.world && p.library.campaignWorld(input.world.id)) throw new CreateRefused('Start a compatible campaign to join that world.');
    if (input.template === 'full') initial = fullStart(ctx, p, input.start ?? {});
    if (input.template === 'practice') initial = newest(p, practiceStart());
    if (input.template === 'mug') {
        const r = plan(CATALOG, CATALOG.base, replay(CATALOG, []).world, { ops: MUG_TEMPLATE, role: 'system', actorId: null, newId: () => p.ids.next() });
        if (!r.ok) throw new Error(`the test world does not plan: ${r.errors.map(e => e.message).join('; ')}`);
        initial = { eventId: p.ids.next(), body: { type: 'module', ops: [...r.ops], events: [...r.events] } };
    }
    if (input.template === 'bare') initial = { eventId: p.ids.next(), body: { type: 'modules.changed', action: 'set', bundle: [{ id: 'clock', version: '1.0.0' }] } };
    const r = p.stories.create({ id: p.ids.next(), ownerId: ctx.accountId, title: input.title, createdAt: ctx.now.toISOString() }, input.createKey, p.ids.next(), initial, canonical({ title: input.title, template: input.template, ...(input.start ? { start: input.start } : {}), ...(input.world ? { world: input.world } : {}) }));
    if (r.kind === 'conflict') throw new CreateConflict();
    if (r.kind === 'created') { if (input.template === 'practice') p.direction.saveSettings(r.story.id, { practice: true }); else startWithStandard(p, ctx.accountId, r.story.id); }
    const w = input.world;
    // Asked again after a lost answer: a world is made and joined once.
    if (w && r.story && !p.worlds.member(p.history.currentBranch(r.story.id).id)) {
        const j = setWorld(ctx, p, r.story.id, { worldId: 'id' in w ? w.id : createWorld(ctx, p, w.name).id, mode: w.mode, writer: input.title, from: 'start' });
        if (j.kind !== 'ok') throw new Error('a new story could not join its world');
    }
    return listed(p.stories.listFor(ctx.accountId, r.story.id)[0]!);
}
/** What was asked for cannot begin like that, in words: nothing was created. */
export class CreateRefused extends Error {}
function fullStart(ctx: Context, p: Ports, given: NonNullable<CreateStory['start']>): InitialEvent[] {
    const persona = given.persona ? personaStart(ctx, p, given.persona, given.you) : undefined, start = { ...given, ...(persona ? { you: persona.name } : {}) };
    if (persona === null) throw new CreateRefused('That persona is not in your library.');
    const schema = (kind: string) => CATALOG.modules.filter(m => m.commands[kind]).at(-1)!.commands[kind]!.schema, op = (kind: string, payload: object): Operation => ({ kind, schema: schema(kind), payload });
    const ops = [...(start.you ? [op('actor.create', { name: start.you })] : []), ...(start.place ? [op('place.create', { name: start.place }), op('place.move', { actor: start.you, to: start.place })] : []), ...(start.you ? [op('scene.player', { actor: start.you })] : []), ...(start.at ? [op('clock.begin', { at: start.at })] : []), ...persona?.ops ?? []];
    return newest(p, ops);
}
/** Every module at its newest version, then what the story begins with. */
function newest(p: Ports, ops: readonly Operation[]): InitialEvent[] {
    const bundle = [...new Set(CATALOG.modules.map(m => m.id))].map(id => ({ id, version: CATALOG.versions(id).at(-1)! })), first: InitialEvent = { eventId: p.ids.next(), body: { type: 'modules.changed', action: 'set', bundle } };
    if (!ops.length) return [first];
    const r = plan(CATALOG, bundle, replay(CATALOG, [{ seq: 1, id: first.eventId, body: first.body }]).world, { ops, role: 'owner', actorId: null, newId: () => p.ids.next() });
    if (!r.ok) throw new CreateRefused(r.errors.map(e => e.message).join('; '));
    return [first, { eventId: p.ids.next(), body: { type: 'module', ops: [...r.ops], events: [...r.events] } }];
}

/** null when the story does not exist or the account is not a member: callers answer both the same way. */
export function readStory(ctx: Context, p: Ports, storyId: string): StorySummary | null {
    const s = p.stories.listFor(ctx.accountId, storyId)[0];
    return s && !s.trashedAt ? listed(s) : null;
}

export { stateAt, CHECKPOINT_EVERY } from './state.ts';
import { stateAt } from './state.ts';
import { reviewQueue } from './reviews.ts';
import { rereadJobs } from './tracking.ts';
import { mayReadDraft } from './turns.ts';

export { worldView, CATALOG };

/** The bundle in force before the newest bundle change that still counts (not undone), or null if there is none. */
function previousBundle(p: Ports, branchId: string): readonly BundleEntry[] | null {
    const events = p.history.events(branchId);
    const { undone } = effective(events);
    const last = [...events].reverse().find(e => e.body.type === 'modules.changed' && !undone.has(e.seq));
    return last ? stateAt(p, branchId, last.seq - 1).bundle : null;
}

/** The lines from `start` up to `end`, as a page shows them. */
function shown(p: Ports, b: BranchRecord, lines: State['lines'], start: number, end: number): Message[] {
    const branchId = b.id, others = alternates(p, b.storyId, b), counts = branchRevisions(p.history.events(branchId));
    const part = dialogue(p, start === 0 && end === lines.length ? lines : lines.slice(start, end));
    const run=p.library.instance(b.storyId);
    return part.map(l => ({ ...(l.role==='reply' && fixedCampaignReply(p,b.storyId,b.id,run,l.seq,l.occurrence) ? {campaignLine:true} : {}), id: l.occurrence, role: l.role, text: l.text, seq: l.seq, revision: l.revision, revisions: counts.get(l.occurrence)?.length ?? 1, ...(others.has(l.occurrence) ? { alternates: others.get(l.occurrence)! } : {}) }));
}
export type LineWindow = Readonly<{ lines?: number | undefined; from?: string | undefined; around?: string | undefined }>;
/** Where a window starts and ends. A line that is not on the branch (taken out, or another branch's) gives the newest. */
function windowOf(lines: State['lines'], w: LineWindow): [number, number] {
    if (w.lines === undefined) return [0, lines.length];
    const at = lines.findIndex(l => l.occurrence === (w.from ?? w.around)), newest = Math.max(0, lines.length - w.lines);
    // Near the end there is less after a line than asked for: more from before it fills the page.
    const start = at < 0 ? newest : w.from ? at : Math.max(0, Math.min(newest, at - Math.floor(w.lines / 2)));
    return [start, Math.min(lines.length, start + w.lines)];
}
/** The lines just before or after one the page has; the newest when that line is gone. */
export function readLines(ctx: Context, p: Ports, storyId: string, w: { lines: number; before?: string | undefined; after?: string | undefined }): LinesPage | null {
    if (!p.stories.role(storyId, ctx.accountId)) return null;
    const b = p.history.currentBranch(storyId), { lines } = stateAt(p, b.id), at = lines.findIndex(l => l.occurrence === (w.before ?? w.after));
    const [start, end] = at < 0 ? windowOf(lines, { lines: w.lines }) : w.before ? [Math.max(0, at - w.lines), at] : [at + 1, Math.min(lines.length, at + 1 + w.lines)];
    return { head: headOf(b), messages: shown(p, b, lines, start, end), earlier: start, later: lines.length - end };
}

export function recentClock(ctx: Context, p: Ports, storyId: string) {
    if (p.stories.role(storyId,ctx.accountId) !== 'owner') return null;
    const history = p.history.events(p.history.currentBranch(storyId).id);
    const { undone, corrected } = effective(history);
    return history.flatMap(e => {
        if (undone.has(e.seq) || (e.body.type !== 'module' && e.body.type !== 'turn.committed')) return [];
        const events = corrected.get(e.seq)?.events ?? e.body.events ?? [];
        return events.filter(x => x.type.startsWith('clock.')).map(x => ({
            seq: e.seq, source: e.body.type, event: x.type,
            minutes: x.type === 'clock.advanced' ? (x.data as { minutes: number }).minutes : null,
        }));
    }).slice(-12);
}

export function viewStory(ctx: Context, p: Ports, storyId: string, w: LineWindow = {}): StoryView | null {
    const story = readStory(ctx, p, storyId);
    if (!story) return null;
    const b = p.history.currentBranch(storyId);
    const state = stateAt(p, b.id);
    const visible = memberView(state,story.role==='owner');
    if(visible.scene && !visible.scene.at && p.library.instance(storyId)) visible.scene.at=sceneFrame(CATALOG,state.bundle,state.world).now;
    const [start, end] = windowOf(state.lines, w), messages = shown(p, b, state.lines, start, end);
    const a = p.turns.running(storyId);
    const queue = reviewQueue(ctx,p,storyId);
    return {
        story: { id: story.id, title: story.title, role: story.role, createdAt: story.createdAt }, head: headOf(b), messages, earlier: start, later: state.lines.length - end, lastEventId: p.turns.lastEventId(storyId),
        branch: { id: b.id, parentId: b.parentId, forkSeq: b.forkSeq, head: headOf(b), name: b.name },
        branches: p.history.branches(storyId).filter(x => !x.archivedAt && !(x.again && x.head === x.forkSeq && x.id !== b.id)).length,
        undo: story.role === 'viewer' ? null : lastChange(p, b),
        ...visible,
        reviews: queue?.filter(x=>x.level==='important').length ?? null,
        diagnostics: queue?.filter(x=>x.level==='diagnostic').length ?? null,
        modules: {
            installed: state.bundle.map(e => ({ id: e.id, version: e.version })),
            dormant: Object.entries(state.dormant).map(([id, d]) => ({ id, version: d.version })).sort((x, y) => x.id.localeCompare(y.id)),
            ...(story.role === 'owner' ? { packs: storyPackChoices(p,storyId,state.bundle), lore:{loreTotal:packSettings(state.bundle).loreTotal,loreChars:packSettings(state.bundle).loreChars} } : {}),
            canRollBack: previousBundle(p, b.id) !== null,
        },
        practice: practiceOf(p, storyId, state.world, p.history.events(b.id)),
        attempt: a && { attemptId: a.attemptId, commandId: a.commandId, playerText: a.playerText, text: a.text },
    };
}

/** Every module version this build can run, for the module panel and GET /api/v2/modules. */
export function moduleCatalog() {
    return {
        packs: editions.map(p => ({
            id:p.id, title:p.title, version:p.version, describe:p.describe, adult:!!p.adult, kind:p.kind ?? 'content',
            source:JSON.stringify(p, null, 2), defaults:packDefaults(p), actions:p.actions ?? [],
            options:[...p.options ?? [], ...(!p.platforms ? [] : p.ops!.filter(o => o.op === 'platform.define').map(o => ({
                id:'platform-'+o['id'], label:String(o['name']), group:'Platforms', kind:'toggle', describe:String(o['about']),
            })))],
        })),
        base: CATALOG.base.map(e => ({ id: e.id, version: e.version })),
        modules: CATALOG.modules.map(m => ({ id: m.id, version: m.version, summary: m.summary, requires: { ...m.requires }, conflicts: { ...m.conflicts }, operations: Object.keys(m.commands) })),
    };
}

// ---- changes to history ----------------------------------------------------------------------------------------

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
export function worldCommand(ctx: Context, p: Ports, storyId: string, c: { commandId: string; expectedHead: string } & ({ op: 'transfer'; item: string; to: string | null } | { op: 'act'; thing: string; act: ThingAct['act']; to: string | null } | { op: 'advance'; minutes: number } | PhoneAct | PageAct | AnswerAct | JournalAct | MapAct), publish: Publish): ChangeResult {
    if (c.op === 'act') return actOnThing(ctx, p, storyId, c, publish);
    if (isAnswer(c)) return answerFor(ctx, p, storyId, c, publish);
    if (isPageAct(c)) return usePages(ctx, p, storyId, c, publish);
    if (isJournalAct(c)) return useJournal(ctx, p, storyId, c, publish);
    if (isMapAct(c)) return useMap(ctx, p, storyId, c, publish);
    if (c.op !== 'transfer' && c.op !== 'advance') return usePhone(ctx, p, storyId, c, publish);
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
            const body: EventBody = { type: 'revision.added', occurrence, revision };
            const jobs = [...(turn?.body.type === 'turn.committed' ? revisionJobs(turn.body.attemptId, revision) : []), ...rereadJobs(p, storyId, b.id, events, body)];
            return { body, extra: { revisions: [{ id: revision, occurrence, text: c.text, source, parentId: current.revision }], ...(jobs.length ? { jobs } : {}) } };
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
    if(c.seq <= (p.library.instance(storyId)?.boundary ?? 0)) return {kind:'refused',reason:'Campaign initialization is fixed.'};
    const body: EventBody = { type: 'event.undone', seq: c.seq };
    return commitChange(ctx, p, storyId, {
        commandId: c.commandId, expectedHead: c.expectedHead, digestOf: body,
        build: (_role, b) => {
            const events = p.history.events(b.id);
            try { validate(CATALOG, events, body); } catch (e) { if (e instanceof InvalidEvent) return { refused: e.message }; throw e; }
            return { body, extra: { jobs: rereadJobs(p, storyId, b.id, events, body) } };
        },
    }, publish);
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
            const { state: before } = beforeEvent(CATALOG, p.history.events(b.id), c.seq);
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
export function sendTurn(ctx: Context, p: Ports, storyId: string, input: { commandId: string; expectedHead: string; text: string }, rewrite?:string): SendResult {
    const role = p.stories.role(storyId, ctx.accountId);
    if (!role) return { kind: 'not-found' };
    if (role === 'viewer') return { kind: 'refused', reason: 'Viewers cannot send turns.' };
    const h = afterWork(p, storyId, parseHead(input.expectedHead));
    if(rewrite){
        const b=p.history.currentBranch(storyId);
        if(p.direction.settings(storyId)?.practice)return {kind:'refused',reason:'Practice replies are scripted.'};
        if(h?.branchId===b.id && h.seq===b.head){
            const last=stateAt(p,b.id).lines.at(-1);
            if(!last || last.role!=='reply' || last.occurrence!==rewrite || fixedCampaignReply(p,storyId,b.id,p.library.instance(storyId),last.seq,rewrite))
                return {kind:'refused',reason:'Only the latest generated reply can be rewritten.'};
        }
    }
    const r = p.turns.begin(storyId, {
        attemptId: p.ids.next(), expectedHead: h?.seq ?? -1, expectedBranch: h ? h.branchId : null, playerText: input.text, now: ctx.now.toISOString(),
        command: { principal: ctx.accountId, key: input.commandId, digest: canonical(rewrite?{rewrite}:{ turn: input.text }) },
    });
    switch (r.kind) {
        case 'started': return { kind: 'accepted', attemptId: r.attemptId, duplicate: false, event: r.event, status: 'running', reason: null };
        case 'duplicate': return { kind: 'accepted', attemptId: r.attemptId, duplicate: true, event: null, status: r.status, reason: r.reason };
        default: return r;
    }
}

export type TurnStatusResult = { kind: 'not-found' } | ({ kind: 'turn' } & TurnState);

/** What became of one of the caller's turn commands, so a fresh page can recover its text (A04). Members only. */
export function turnStatus(ctx: Context, p: Ports, storyId: string, commandId: string): TurnStatusResult {
    if (!p.stories.role(storyId, ctx.accountId)) return { kind: 'not-found' };
    const s = p.turns.status(storyId, ctx.accountId, commandId);
    return s ? { kind: 'turn', ...s, text: mayReadDraft(p, storyId, ctx.accountId) ? s.text : '' } : { kind: 'not-found' };
}

/** A turn note and whether it describes the text now active on the branch (A11): notes on replaced text are kept and labelled. */
export type TurnNote = Derivation & { current: boolean };
export function turnNotes(p: Ports, branchId: string): TurnNote[] {
    const notes = p.jobs.derivations(branchId).filter(d => d.kind === 'turn-note');
    const active = new Set(stateAt(p, branchId).lines.map(l => l.revision));
    return notes.map(n => ({ ...n, current: n.sourceRevision !== null && active.has(n.sourceRevision) }));
}

export { TRIES, keepDraft, plainWriter, runAttempt, trackJob, turnJobs, workJobs, type TrackPayload, type WorkPayload } from './turns.ts';
export { askToRead, readTurns, settleUnknown, toRead, trackHandler, type AskResult, type ReadTurn } from './tracking.ts';
export { MAY, directorHandlers, workHandler } from './work.ts';
export { afterTurn, dialoguePlan, stage, type Staged } from './stage.ts';
export * from './reviews.ts';
export * from './ai-view.ts';
export { AI_KEYS, saveAi, settingsOf, startWithStandard, usePreset, type AiResult, type Settled } from './settings.ts';
export * from './library.ts';
import { startWithStandard } from './settings.ts';
import { personaStart } from './library.ts';
export { aiSettings, notesOf, readKey, sceneAt, sceneOf } from './scene.ts';
export * from './worker.ts';
export * from './worlds.ts';
export * from './living.ts';
export * from './skip.ts';

export * from './party.ts';

export * from './studio.ts';

export * from './campaign.ts';
export { guidedCreation } from './guided.ts';

export * from './assets.ts';

export function changePacks(ctx: Context, p: Ports, storyId: string, c: {commandId:string; expectedHead:string; packs:PackChoice[]; lore?:{loreTotal:number;loreChars:number}|undefined}, publish: Publish): ChangeResult {
    return commitChange(ctx, p, storyId, {
        commandId:c.commandId, expectedHead:c.expectedHead, digestOf:{packs:c.packs,lore:c.lore??null},
        build:(role, b) => {
            if (role !== 'owner') return {refused:'Only the owner can configure story packs.'};
            try {
                const bundle = packBundle(CATALOG, stateAt(p,b.id).bundle, c.packs, c.lore);
                return {body:{type:'modules.changed', action:'set', bundle:[...bundle]}};
            } catch (e) { if (e instanceof InvalidEvent) return {refused:e.message}; throw e; }
        },
    }, publish);
}

export function packAction(ctx: Context, p: Ports, storyId: string, c: {commandId:string; expectedHead:string; action:string}, publish: Publish): ChangeResult {
    return commitChange(ctx, p, storyId, {
        commandId:c.commandId, expectedHead:c.expectedHead, digestOf:{packAction:c.action},
        build:(role, b) => {
            if (role !== 'owner') return {refused:'Only the owner can use pack actions.'};
            const s = stateAt(p,b.id);
            const who = (s.world['scene'] as {player?:string}|undefined)?.player;
            if (!who) return {refused:'Choose a player character first.'};
            const action = activePacks(s.bundle).flatMap(({pack,values}) =>
                pack.actions?.filter(a => a.id === c.action && packAllows(a.if,values)) ?? [])[0];
            if (!action) return {refused:'This action is unavailable.'};
            const ops = action.ops.map(({op,...payload}) => ({kind:op, schema:1, payload:{...payload,who}}));
            const r = planAtHead(p,b.id,ops,role);
            return r.ok ? {body:{type:'module',ops:[...r.ops],events:[...r.events]}} : refusedBy(r.errors);
        },
    }, publish);
}

export { activePacks, packAllows, packSettings, trackerNote } from '@cn2/modules';

export { privateRecall, setupRequest, campaignMenu, campaignMove, campaignRequest, campaignShelf } from './launch.ts';

export { diagnostics } from './diagnostics.ts';

export {seatSheet} from './seat-sheet.ts';
