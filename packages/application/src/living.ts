// The city and its people's plans, as one story has them (P09.3): what is public in town for anyone in the story, and
// what each person means to do and why they can or cannot, for its owner alone.
import { type Context, type Reader, type State } from '@cn2/core';
import { goalConflicts, goalOptions } from '@cn2/modules';
import type { Ports } from './ports.ts';
import { stateAt } from './state.ts';
import { askOf } from './worlds.ts';

type Named = { id: string; name: string };
const readerOf = (s: Pick<State, 'bundle' | 'world'>): Reader => {
    const a = askOf(s);
    return { select: (m: string, x: string, ...r: unknown[]) => a.sel(m, x, ...r), has: (m: string) => a.slice(m) !== null } as Reader;
};
const LATELY = 60, PLAN_DAYS = 7;

export type CityView = Readonly<{
    now: string | null; happened: Array<{ at: string; text: string; place: string | null; from: string | null }>; news: Array<{ at: string; headline: string; text: string | null; from: string | null }>;
    lived: Array<{ at: string; text: string }>; closed: Array<{ place: string; from: string; until: string | null }>; calendar: Array<{ title: string; when: string }>; claims: Array<{ resource: string; what: string; by: string }>;
}>;
export function readCity(ctx: Context, p: Ports, storyId: string): CityView | null {
    if (!p.stories.role(storyId, ctx.accountId)) return null;
    const s = stateAt(p, p.history.currentBranch(storyId).id), a = askOf(s), now = a.sel<string>('clock', 'at');
    const place = (id?: string | null) => { const x = id ? a.sel<{ name: string; hidden?: true }>('place', 'get', id) : null; return x && !x.hidden ? x.name : null; };
    const c = a.slice<{ log: Array<{ at: string; text: string; place?: string; from?: string }>; news: Array<{ at: string; headline: string; text?: string; from?: string }>; lived?: Array<{ at: string; text: string }>; claims: Record<string, { resource: string; what: string; by: string }> }>('city');
    // What is said about a place nobody has found would tell of it.
    const by = <T extends { at: string; place?: string }>(l: readonly T[] = []) => l.filter(x => (!now || x.at <= now) && (!x.place || !a.sel('place', 'get', x.place) || place(x.place))).slice(-LATELY);
    return {
        now, happened: by(c?.log).map(x => ({ at: x.at, text: x.text, place: place(x.place), from: x.from ?? null })), news: by(c?.news).map(x => ({ at: x.at, headline: x.headline, text: x.text ?? null, from: x.from ?? null })), lived: by(c?.lived).map(x => ({ at: x.at, text: x.text })),
        closed: Object.entries(a.sel<Record<string, { from: string; until: string | null }>>('hours', 'closures') ?? {}).flatMap(([id, x]) => { const n = place(id); return n && (!now || !x.until || x.until > now) ? [{ place: n, from: x.from, until: x.until }] : []; }),
        calendar: (a.sel<Array<Named & { when: string }>>('calendar', 'all') ?? []).map(e => ({ title: e.name, when: e.when })), claims: Object.values(c?.claims ?? {}).map(x => ({ resource: x.resource, what: x.what, by: x.by })),
    };
}

export type PlansView = Readonly<{ now: string; people: Array<{ who: string; goals: Array<{ id: string; title: string; status: string; at: string | null; options: Array<{ title: string; feasible: boolean; reasons: string[]; from: string; to: string }> }> }>; asks: Array<{ who: string; to: string; what: string; at: string; status: string }>; clashes: Array<{ a: string; b: string; why: string }> }>;
export function readPlans(ctx: Context, p: Ports, storyId: string): PlansView | { refused: string } | null {
    const role = p.stories.role(storyId, ctx.accountId);
    if (!role) return null;
    if (role !== 'owner') return { refused: 'Only the story\'s owner sees what everyone means to do.' };
    const s = stateAt(p, p.history.currentBranch(storyId).id), a = askOf(s), r = readerOf(s), now = a.sel<string>('clock', 'at');
    type G = { id: string; who: string; title: string; status: string; at?: string };
    const slice = a.slice<{ goals: Record<string, G>; asks?: Record<string, { goal: string; who: string; to: string; at: string; status: string }> }>('goal');
    if (!slice || !now) return { now: now ?? '', people: [], asks: [], clashes: [] };
    const nameOf = (id: string) => a.sel<Named>('actor', 'get', id)?.name ?? id, end = new Date(Date.parse(`${now}Z`) + PLAN_DAYS * 86_400_000).toISOString().slice(0, 19), goals = Object.values(slice.goals), title = (id: string) => slice.goals[id]?.title ?? id;
    return {
        now, people: [...new Set(goals.map(g => g.who))].map(who => ({ who: nameOf(who), goals: goals.filter(g => g.who === who).map(g => ({
            id: g.id, title: g.title, status: g.status, at: g.at ?? null, options: g.status === 'open' ? goalOptions(r, g.id, now, end).map(o => ({ title: o.title, feasible: o.feasible, reasons: o.reasons, from: o.from, to: o.to })) : [],
        })) })).sort((x, y) => (x.who < y.who ? -1 : 1)),
        asks: Object.values(slice.asks ?? {}).map(x => ({ who: nameOf(x.who), to: nameOf(x.to), what: title(x.goal), at: x.at, status: x.status })), clashes: goalConflicts(r).map(x => ({ a: title(x.a), b: title(x.b), why: x.why })),
    };
}
