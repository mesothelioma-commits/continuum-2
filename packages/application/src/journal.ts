// The journal (P10.2-4, UX09.05): what the player's character lived through and knows, what is coming, their goals, and
// the account's own private notes. The notes stand beside the story: nothing that writes the story reads them. Telling
// the narrator one is an act of its own, which makes a memory of the story with the note's words, on this branch.
import type { Context, Operation, State } from '@cn2/core';
import type { ComingUp, JournalView, LivedPage, LivedQuery, Note, SaveNote } from '@cn2/contracts';
import type { NoteRecord, Ports } from './ports.ts';
import { commitChange, headOf, planAtHead, refusedBy, type ChangeResult, type Publish } from './change.ts';
import { know } from './things.ts';

type Know = ReturnType<typeof know>;

type Memory = { id: string; name: string; pinned?: true; archived?: true };
const memories = (world: Readonly<Record<string, unknown>>) => (world['memory'] as { memories: Memory[] } | undefined)?.memories ?? null;
const MOST = 2000, MEMORY = 600;
const shown = (p: Ports, state: State, n: NoteRecord): Note => {
    const { storyId: _s, accountId: _a, told: ids, ...rest } = n, m = memories(state.world)?.find(x => ids.includes(x.id) && !x.archived), l = n.line ? state.lines.find(x => x.occurrence === n.line) : null, words = l ? p.history.revision(l.revision)?.text.trim().replace(/\s+/g, ' ') ?? null : null;
    return { ...rest, quote: words && words.length > 160 ? `${words.slice(0, 159)}…` : words, tags: [...n.tags], who: [...n.who], told: m ? { text: m.name, always: !!m.pinned } : null };
};
const named = <T extends { id: string; name: string }>(list: Iterable<T>) => [...new Map([...list].map(x => [x.id, { id: x.id, name: x.name }])).values()].sort((a, b) => a.name.localeCompare(b.name));

/** What the story has set a time for, and this account's own reminders, soonest first. */
export function comingOf(p: Ports, k: Know, storyId: string, accountId: string): ComingUp[] {
    const at = k.at, own = p.notes.list(storyId, accountId).filter(n => n.remind && !n.done).map((n): ComingUp => ({ id: n.id, kind: 'note', title: n.text.split('\n')[0]!.slice(0, 120) || 'A line you marked', at: n.remind!, state: at && n.remind! < at ? 'late' : 'set', who: [...n.who], place: null, open: null, source: null, notes: [] }));
    return [...k.journal()?.coming ?? [], ...own].sort((x, y) => x.at.localeCompare(y.at));
}
export function readJournal(ctx: Context, p: Ports, storyId: string): JournalView | null {
    const role = p.stories.role(storyId, ctx.accountId);
    if (!role) return null;
    const b = p.history.currentBranch(storyId), k = know(p, b.id, role), j = k.journal(), lived = k.lived(), at = k.at;
    const notes = p.notes.list(storyId, ctx.accountId).map(n => shown(p, k.state, n)).reverse(), days = lived.flatMap(x => (x.at ? [x.at.slice(0, 10)] : [])).sort();
    return {
        head: headOf(b), you: k.you, at, coming: comingOf(p, k, storyId, ctx.accountId), goals: j?.goals ?? [], threads: j?.threads ?? [], notes, canPause: j?.canPause ?? false, canSet: j?.canSet ?? false, canTell: memories(k.state.world) !== null,
        people: named(lived.flatMap(x => x.who)), places: named(lived.flatMap(x => (x.place ? [x.place] : []))), days: days.length ? { first: days[0]!, last: days.at(-1)! } : null,
    };
}

const MIND = ['know', 'think', 'remember'];
export function readLived(ctx: Context, p: Ports, storyId: string, q: LivedQuery): LivedPage | null {
    const role = p.stories.role(storyId, ctx.accountId);
    if (!role) return null;
    const b = p.history.currentBranch(storyId), find = q.q?.toLowerCase();
    const list = know(p, b.id, role).lived().filter(x => MIND.includes(x.kind) === (q.part === 'known') && (!q.kind || x.kind === q.kind) && (!q.who || x.who.some(w => w.id === q.who)) && (!q.place || x.place?.id === q.place) && (!q.thing || x.thing?.id === q.thing)
        && (!q.by || (q.by === 'time' ? x.source.time : q.by === 'story' ? x.source.story && !x.source.time : !x.source.story && !x.source.time)) && (!q.from || (!!x.at && x.at.slice(0, 10) >= q.from)) && (!q.to || (!!x.at && x.at.slice(0, 10) <= q.to)) && (!find || x.text.toLowerCase().includes(find)))
        .map((x, i) => ({ x, i })).sort((a, c) => (a.x.at ?? '').localeCompare(c.x.at ?? '') || a.i - c.i).map(a => a.x);
    const anchor = q.before ?? q.after ?? q.around, i = anchor === undefined ? -1 : list.findIndex(x => x.id === anchor), n = q.lines, gone = anchor !== undefined && i < 0;
    const from = i < 0 ? list.length - n : q.before !== undefined ? i - n : q.after !== undefined ? i + 1 : Math.min(i - Math.floor(n / 2), list.length - n), start = Math.max(0, from), end = i >= 0 && q.before !== undefined ? i : start + n;
    const entries = list.slice(start, end);
    return { head: headOf(b), entries, earlier: start, later: list.length - start - entries.length, gone };
}

export type NoteResult = { kind: 'not-found' } | { kind: 'refused'; reason: string } | { kind: 'changed'; note: Note } | { kind: 'ok'; note: Note };
/** Saved over the version it was written from; asked again with the same words it answers as the first time. */
export function saveNote(ctx: Context, p: Ports, storyId: string, id: string, n: SaveNote): NoteResult {
    const role = p.stories.role(storyId, ctx.accountId);
    if (!role) return { kind: 'not-found' };
    const was = p.notes.get(id);
    if (was && (was.storyId !== storyId || was.accountId !== ctx.accountId)) return { kind: 'not-found' };
    if (!was && n.rev !== 0) return { kind: 'not-found' };
    const b = p.history.currentBranch(storyId), k = know(p, b.id, role), known = new Map([...k.ties()?.people ?? []].flatMap(x => (x.id ? [[x.id, { id: x.id, name: x.name }] as const] : [])));
    if (n.line && n.line !== was?.line && !k.state.lines.some(l => l.occurrence === n.line)) return { kind: 'refused', reason: 'That line is not in the story any more.' };
    const who = n.who.flatMap(x => was?.who.find(w => w.id === x) ?? known.get(x) ?? []), remind = n.remind && (n.remind.length === 16 ? `${n.remind}:00` : n.remind), now = ctx.now.toISOString();
    const next = { id, storyId, accountId: ctx.accountId, text: n.text, tags: [...new Set(n.tags)], who, line: n.line, at: was ? was.at : k.at, remind, pinned: n.pinned, done: n.done, told: was?.told ?? [], createdAt: was?.createdAt ?? now, updatedAt: now };
    const same = (x: NoteRecord) => JSON.stringify([x.text, x.tags, x.who.map(w => w.id), x.line, x.remind, x.pinned, x.done]) === JSON.stringify([next.text, next.tags, who.map(w => w.id), next.line, next.remind, next.pinned, next.done]);
    if (was && same(was)) return { kind: 'ok', note: shown(p, k.state, was) };
    if (was && was.rev !== n.rev) return { kind: 'changed', note: shown(p, k.state, was) };
    if (!was && p.notes.list(storyId, ctx.accountId).length >= MOST) return { kind: 'refused', reason: `A story keeps ${MOST} notes. Delete one first.` };
    if (!p.notes.save(next, n.rev)) return { kind: 'refused', reason: 'The note could not be kept. Try again.' };
    return { kind: 'ok', note: shown(p, k.state, p.notes.get(id)!) };
}
/** False when there is none of theirs. What the narrator was told of it stays until it is taken back: that is said on the page. */
export function deleteNote(ctx: Context, p: Ports, storyId: string, id: string): boolean {
    const n = p.stories.role(storyId, ctx.accountId) ? p.notes.get(id) : null;
    if (!n || n.storyId !== storyId || n.accountId !== ctx.accountId) return false;
    p.notes.delete(id);
    return true;
}

export type JournalAct = { op: 'goal'; goal: string | null; title: string | null; motive: string | null; deadline: string | null; state: 'open' | 'paused' | 'done' | 'dropped' | null; why: string } | { op: 'thread'; thread: string; state: 'open' | 'done' | 'dropped' } | { op: 'tell'; note: string; how: 'when' | 'always' | null };
export const isJournalAct = <C extends { op: string }>(c: C): c is Extract<C, { op: JournalAct['op'] }> => ['goal', 'thread', 'tell'].includes(c.op);
const STATE = { open: 'open', paused: 'postponed', done: 'done', dropped: 'abandoned' } as const;

export function useJournal(ctx: Context, p: Ports, storyId: string, c: { commandId: string; expectedHead: string } & JournalAct, publish: Publish): ChangeResult {
    const { commandId, expectedHead, ...digestOf } = c;
    return commitChange(ctx, p, storyId, {
        commandId, expectedHead, digestOf,
        build: (role, b) => {
            const k = know(p, b.id, role), j = k.journal(), op = (kind: string, payload: object): Operation => ({ kind, schema: 1, payload });
            const make = (...o: Operation[]) => { const r = planAtHead(p, b.id, o, role); return r.ok ? { body: { type: 'module' as const, ops: [...r.ops], events: [...r.events] } } : refusedBy(r.errors); };
            if (c.op === 'tell') {
                const n = p.notes.get(c.note), all = memories(k.state.world);
                if (!n || n.storyId !== storyId || n.accountId !== ctx.accountId) return { refused: 'That note is not here any more.' };
                if (!all) return { refused: 'This story has no memory to tell it to. Add “memory” under Modules.' };
                const has = all.find(m => n.told.includes(m.id));
                if (c.how === null) return has ? make(op('memory.remove', { memory: has.id })) : { noop: true };
                if (!n.text) return { refused: 'There are no words in it to tell.' };
                if (n.text.length > MEMORY) return { refused: `The narrator can be told ${MEMORY} characters at a time. This note has ${n.text.length}.` };
                if (has) return has.name === n.text && !!has.pinned === (c.how === 'always') && !has.archived ? { noop: true } : make(op('memory.update', { memory: has.id, ...(has.name !== n.text ? { text: n.text } : {}), pinned: c.how === 'always', ...(has.archived ? { archived: false } : {}) }));
                if (all.some(m => m.name.trim().toLowerCase() === n.text.trim().toLowerCase())) return { refused: 'The story remembers that already.' };
                const made = make(op('memory.add', { text: n.text, ...(n.who.length ? { about: n.who.map(w => w.id) } : {}), weight: 4 }), ...(c.how === 'always' ? [op('memory.update', { memory: n.text, pinned: true })] : []));
                // Noted before the change is written: should that fail, it names a memory there is not, which says nothing.
                if ('body' in made) p.notes.tell(n.id, (made.body.events.find(e => e.type === 'memory.added')!.data as { id: string }).id);
                return made;
            }
            if (!j || !k.you) return { refused: 'The story has not said who you play.' };
            if (c.op === 'thread') {
                const t = j.threads.find(x => x.id === c.thread);
                return !t ? { refused: 'That is not in your journal.' } : t.status === c.state ? { noop: true } : make(op('story.update', { thread: t.id, status: c.state }));
            }
            if (!j.canSet) return { refused: 'This story has no goals. Add “goal” under Modules.' };
            const g = c.goal === null ? null : j.goals.find(x => x.id === c.goal);
            if (g === undefined) return { refused: 'That is not one of your goals.' };
            if (!g && !c.title) return { refused: 'Say what you want.' };
            if (!g && j.goals.some(x => x.status !== 'done' && x.status !== 'dropped' && x.title.toLowerCase() === c.title!.toLowerCase())) return { refused: 'You have that goal already.' };
            if (c.state === 'paused' && !j.canPause) return { refused: 'This story’s “goal” module cannot take a goal up again once it is put off. Update it under Modules.' };
            if (g && c.title && c.title !== g.title) return { refused: 'What a goal is called stays. Let it go and set another.' };
            const say = { ...(c.motive !== null && c.motive !== g?.motive ? { motive: c.motive } : {}), ...(c.deadline !== null && c.deadline !== (g?.deadline ?? '') ? { deadline: c.deadline } : {}), ...(c.state && c.state !== (g?.status ?? 'open') ? { status: STATE[c.state], ...(c.why ? { why: c.why } : {}) } : {}) };
            if (g && !Object.keys(say).length) return { noop: true };
            return make(op('goal.set', g ? { goal: g.id, ...say } : { who: k.you.id, title: c.title!, kind: 'ambition', ...say }));
        },
    }, publish);
}
