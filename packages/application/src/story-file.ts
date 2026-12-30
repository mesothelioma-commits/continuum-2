// A story as a file, and a file as a new story (gap U10, ADR-0006 C3). The file holds the whole private history, so only
// the owner takes it out. Bringing one back never touches the story it came from: every id that is unique in the
// database is new, and whoever brings it back owns it. A file is not trusted: its shape, its references and its
// checksum are looked at, every branch is replayed, and only then is it written, all of it or nothing.
import { REDUCER_VERSION, canonical, validate, replay, InvalidEvent, type EventBody, type HistoryEvent, type State } from '@cn2/core';
import { CATALOG } from '@cn2/modules';
import { STORY_FILE, STORY_FILE_VERSION, StoryFile, type FileCheck, type ImportReceipt, type StoryContents } from '@cn2/contracts';
import type { Context } from '@cn2/core';
import type { Ports } from './ports.ts';
import { collect, dependencyProblem, restoreDependencies } from './story-dependencies.ts';
export { attachPackage } from './story-dependencies.ts';

export { canonical };

export type ExportResult = { kind: 'not-found' } | { kind: 'forbidden' } | { kind: 'ok'; file: StoryFile };
export type ImportResult = { kind: 'refused'; reason: string } | { kind: 'conflict' } | { kind: 'ok'; receipt: ImportReceipt };

/** Each branch's own history in order, what it inherited first. Parents come before children. */
function histories(s: StoryContents): Map<string, HistoryEvent[]> {
    const own = new Map<string, HistoryEvent[]>(s.branches.map(b => [b.id, []]));
    for (const e of s.events) own.get(e.branchId)?.push({ seq: e.seq, id: e.id, body: e.body as unknown as EventBody });
    const out = new Map<string, HistoryEvent[]>();
    for (const b of s.branches) out.set(b.id, [...(b.parentId === null ? [] : out.get(b.parentId)!.filter(e => e.seq <= b.forkSeq!)), ...own.get(b.id)!]);
    return out;
}

export function exportStory(ctx: Context, p: Ports, storyId: string, includeBytes = true): ExportResult {
    return p.archive.atomic(() => snapshot(ctx,p,storyId,includeBytes));
}

function snapshot(ctx: Context,p: Ports,storyId: string,includeBytes: boolean): ExportResult {
    // Also out of the trash: a copy is offered before something is deleted.
    const role = p.stories.listFor(ctx.accountId, storyId)[0]?.role;
    if (!role) return { kind: 'not-found' };
    if (role !== 'owner') return { kind: 'forbidden' };
    if (p.library.instance(storyId)) return {kind:'forbidden'}; // full event logs contain unrevealed campaign data
    const story = p.archive.read(storyId);
    story.dependencies = collect(ctx,p,storyId,story,includeBytes);
    const states = Object.fromEntries([...histories(story)].map(([id, events]) => [id, p.archive.digest(canonical(replay(CATALOG, events)))]));
    return { kind: 'ok', file: { format: STORY_FILE, version: STORY_FILE_VERSION, exportedAt: ctx.now.toISOString(), check: { sum: p.archive.digest(canonical(story)), reducer: REDUCER_VERSION, states }, story } };
}

/** What the parts of a file say about each other that cannot be, or null. */
function brokenBy(s: StoryContents): string | null {
    for (const [what, ids] of [['branch', s.branches], ['line', s.occurrences], ['revision', s.revisions], ['event', s.events], ['review', s.reviews]] as const) if (new Set(ids.map(x => x.id)).size !== ids.length) return `a ${what} is in it twice`;
    const branches = new Map<string, StoryContents['branches'][number]>();
    for (const b of s.branches) {
        const from = b.parentId === null ? null : branches.get(b.parentId);
        if (b.parentId === null ? b.forkSeq !== null || branches.size > 0 : !from || b.forkSeq === null || b.forkSeq > from.head || b.forkSeq > b.head) return 'a branch does not follow from the one before it';
        branches.set(b.id, b);
    }
    if (!branches.has(s.current)) return 'the branch it was on is missing';
    const next = new Map(s.branches.map(b => [b.id, (b.forkSeq ?? 0) + 1]));
    for (const e of s.events) { if (e.seq !== next.get(e.branchId)) return 'its history has a gap'; next.set(e.branchId, e.seq + 1); }
    if (s.branches.some(b => next.get(b.id) !== b.head + 1)) return 'the end of its history is missing';
    const lines = new Set(s.occurrences.map(o => o.id)), revisions = new Map<string, string>();
    if (s.occurrences.some(o => !branches.has(o.branchId))) return 'a line belongs to no branch';
    for (const r of s.revisions) {
        if (!lines.has(r.occurrence) || (r.parentId !== null && revisions.get(r.parentId) !== r.occurrence)) return 'a revision belongs to no line';
        revisions.set(r.id, r.occurrence);
    }
    for (const { body: b } of s.events) {
        const named = b.type === 'turn.committed' ? [b.player, b.reply] : b.type === 'revision.added' ? [b] : b.type === 'lines.imported' ? b.lines : [];
        if (named.some(x => revisions.get(x.revision) !== x.occurrence) || (b.type === 'occurrence.deleted' && !lines.has(b.occurrence))) return 'the text of a line is missing';
    }
    if (new Set((s.journal ?? []).map(n => n.id)).size !== (s.journal ?? []).length) return 'a note is in it twice';
    if ([...s.notes, ...s.reviews].some(x => !branches.has(x.branchId))) return 'a note belongs to no branch';
    return null;
}

const UUID = /[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}/gi;
/** The same value with every id that has a new one replaced, wherever it stands. */
function renamed<T>(value: T, ids: ReadonlyMap<string, string>): T {
    const text = (t: string) => t.replace(UUID, x => ids.get(x) ?? x);
    const walk = (v: unknown): unknown => typeof v === 'string' ? text(v) : Array.isArray(v) ? v.map(walk)
        : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [text(k), walk(x)])) : v;
    return walk(value) as T;
}

type Vetted = { kind: 'refused'; reason: string } | { kind: 'fit'; file: StoryFile; was: Map<string, State> };
/** Whole, true and playable here? Nothing is written. */
function vet(ctx: Context,p: Ports, raw: unknown): Vetted {
    const refused = (reason: string): Vetted => ({ kind: 'refused', reason });
    const head = raw as { format?: unknown; version?: unknown; story?: unknown } | null;
    if (head?.format !== STORY_FILE) return refused('This is not a story saved by Continuum 2.0.');
    if (typeof head.version === 'number' && head.version > STORY_FILE_VERSION) return refused('This story was saved by a newer Continuum. Update this one first.');
    const parsed = StoryFile.safeParse(raw);
    // The checksum is of the story as it stands in the file, whether or not every part of it is known here.
    const sum = () => { try { return p.archive.digest(canonical(head.story)); } catch { return null; } }; // nested too deep to read
    if (!parsed.success || sum() !== parsed.data.check.sum) return refused('This file is damaged: it is not as it was saved. Nothing was added.');
    const { story: s, check } = parsed.data, broken = brokenBy(s);
    if (broken) return refused(`This file cannot be used: ${broken}. Nothing was added.`);

    if ((parsed.data.version === 2) !== !!s.dependencies) return refused('This file has a missing or incompatible dependency list.');
    const issue = dependencyProblem(ctx,p,s);
    if (issue) return refused('This story cannot be played here. Check dependencies: ' + issue);
    const was = new Map<string, State>();
    try {
        for (const [id, events] of histories(s)) {
            const last = events.at(-1), state = last ? validate(CATALOG, events.slice(0, -1), last.body) : replay(CATALOG, []);
            if (check.reducer === REDUCER_VERSION && p.archive.digest(canonical(state)) !== check.states[id]) return refused('This story does not come out here as it was when it was saved. Nothing was added.');
            was.set(id, state);
        }
    } catch (e) { return refused(`This story cannot be played here${e instanceof InvalidEvent ? `: ${e.message}` : ''}. Nothing was added.`); }
    return { kind: 'fit', file: parsed.data, was };
}

const turnsOf = (s: StoryContents) => s.events.filter(e => e.body.type === 'turn.committed');
/** What bringing it back would do: what is in it, whether it is here already, and what would be left out. */
export function checkFile(ctx: Context, p: Ports, raw: unknown): { kind: 'refused'; reason: string } | { kind: 'ok'; check: FileCheck } {
    const r = vet(ctx,p, raw);
    if (r.kind === 'refused') return r;
    const { story: s, check, exportedAt } = r.file, turns = turnsOf(s);
    return { kind: 'ok', check: {
        title: s.title, savedAt: exportedAt, turns: turns.length, branches: s.branches.length, notes: s.journal?.length ?? 0, lastTurn: turns.map(e => e.createdAt).sort().at(-1) ?? null,
        pictures: s.dependencies?.pictures.length ?? 0, packages:s.dependencies?.modules.length ?? 0,
        worlds:[...new Set(s.dependencies?.worlds.map(x => x.name))], campaign:s.dependencies?.campaign?.payload.scenario.title ?? null,
        missing:s.dependencies?.pictures.filter(x => !x.linked || !s.dependencies!.bytes[x.hash]).map(x => x.caption) ?? [],
        same: p.stories.twins(ctx.accountId, check.sum, s.branches.map(b => b.id)), unknown: Object.keys((raw as { story: object }).story).filter(k => !(k in s)),
    } };
}

export function importStory(ctx: Context, p: Ports, raw: unknown, key: string | null): ImportResult {
    const v = vet(ctx,p, raw);
    if (v.kind === 'refused') return v;
    const { file: { story: s, check }, was } = v;

    const ids = new Map<string, string>([[s.owner, ctx.accountId]]), storyId = p.ids.next();
    for (const x of [...s.branches, ...s.occurrences, ...s.revisions, ...s.events, ...s.reviews]) ids.set(x.id, p.ids.next());
    for (const { body } of s.events) if (body.type === 'turn.committed') ids.set(body.attemptId, ids.get(body.attemptId) ?? p.ids.next());
    const title = `${s.title.slice(0, 113)} (copy)`;
    const copy: StoryContents = {
        ...renamed({ ...s, dependencies: undefined, title: '', revisions: [], occurrences: [], journal: [] }, ids), title, owner: ctx.accountId,
        // Text is the player's and the narrator's: never looked into for ids.
        revisions: s.revisions.map(r => ({ ...r, id: ids.get(r.id)!, occurrence: ids.get(r.occurrence)!, parentId: r.parentId && ids.get(r.parentId)! })),
        occurrences: s.occurrences.map(o => ({ ...o, id: ids.get(o.id)!, branchId: ids.get(o.branchId)!, authorId: o.authorId === s.owner ? ctx.accountId : null })),
    };
    copy.journal = (s.journal ?? []).map(n => ({ ...n, id: p.ids.next(), line: n.line && (ids.get(n.line) ?? null) }));
    copy.events = copy.events.map(e => ({ ...e, actorId: e.actorId === ctx.accountId ? e.actorId : null }));
    copy.reviews = copy.reviews.map(r => ({ ...r, storyId }));
    // The copy plays as the original does: only the names of its rows are other ones.
    for (const [id, events] of histories(copy)) {
        const old = [...ids].find(([, x]) => x === id)![0];
        if (canonical(replay(CATALOG, events)) !== canonical(renamed(was.get(old), ids))) throw new Error('a copied story does not replay as the original');
    }
    const turns = turnsOf(copy).length;
    return p.archive.atomic(() => {
        const r = p.archive.write({ id: storyId, ownerId: ctx.accountId, title, createdAt: ctx.now.toISOString() }, copy, key, check.sum);
        if (r.kind === 'conflict') return r;
        if (r.kind === 'created' && s.dependencies) restoreDependencies(ctx,p,storyId,s.dependencies,ids);
        return { kind: 'ok', receipt: { story: { id: r.story.id, title: r.story.title }, turns, branches: copy.branches.length, duplicate: r.kind === 'existing' } };
    });
}
