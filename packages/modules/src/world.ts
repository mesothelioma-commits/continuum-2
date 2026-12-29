// What goes on in the world as the player's character can know it (P10.2-4, UX09.07): what was said in public, matter by
// matter, with how sure it is; lines and places that are shut; public dates; and what of it touches their own plans. Not
// a module: reads the state and what known.ts and journal.ts gathered, decides nothing.
//
// Something at a place they have not found, or in someone's home, is not here in any form, unless they were there. What
// the city's life brings its people (who fell ill, who split up) is not public either; it is told in the story.
import { heardKey, since, type Hand, type Source } from './known.ts';
import type { Named } from './pov.ts';
import { isPublic, type Ask as PublicAsk } from './public.ts';
import { ON_THE_WAY, type Line } from './travel.ts';
import { addMinutes, diffMinutes, happensOn, hash, stamp, type When } from './when.ts';
import type { Report } from './city.ts';

/** Something they planned, as journal.ts has it. */
type Planned = { id: string; title: string; at: string; place: string | null };
/** `seen`: they were there. `talk`: what is said in town, from nobody in particular. */
export type SaidAs = 'announced' | 'reported' | 'rumour' | 'seen' | 'talk';
/** One thing said. `at`: when it was made public; `learned`: when it reached them, if that was later. */
export type VersionKnown = { id: string; headline: string; text: string; as: SaidAs; change: 'update' | 'correction' | 'dispute' | 'retraction' | null; by: string | null; from: string | null; at: string; learned: string | null; starts: string | null; ends: string | null; source: Source | null };
export type MatterKnown = {
    id: string; /** Newest first: the first says how it stands. */ versions: VersionKnown[]; place: Named | null; line: Named | null; shut: boolean; near: boolean;
    /** What it does to something they planned. */
    affects: Array<{ id: string; title: string; at: string; text: string }>;
};
export type LineKnown = Named & { by: string; a: Named; b: Named; near: boolean; shut: { from: string; until: string | null; why: string; now: boolean } | null };
export type ShutKnown = { place: Named; from: string; until: string | null; why: string; near: boolean };
export type DateKnown = { id: string; event: string; title: string; day: string; from: string | null; to: string | null; about: string; price: string | null; place: Named | null; near: boolean; off: boolean };
export type WorldKnown = { matters: MatterKnown[]; lines: LineKnown[]; shut: ShutKnown[]; dates: DateKnown[] };

type Said = { at: string; text: string; place?: string; from?: string };
type News = { at: string; headline: string; text?: string; place?: string; from?: string };
type Lived = { at: string; text: string; place?: string; who?: string[] };
type Entry = Named & { when: When; from?: string; to?: string; place: string | null; about: string; price?: string; cancelled?: string[] };
type XY = [number, number];
/** Matters shown at most, the newest; days of public dates; miles that still count as near. */
const MOST = 150, DAYS = 21, NEAR = 1.5, MATTER_DAYS = 90;
const HOME = /\b(home|house|flat|apartment|room|bedroom|bathroom|kitchen|suite|dorm|cabin|residence)\b/i;
const WIDE = new Set(['city', 'world', 'country', 'region']);
const TWELVE = (t: string) => { const h = +t.slice(11, 13); return `${h % 12 || 12}:${t.slice(14, 16)} ${h < 12 ? 'AM' : 'PM'}`; };
const until = (now: string, t: string | null | undefined) => (t ? ` until ${TWELVE(t)}${t.slice(0, 10) === now.slice(0, 10) ? '' : ` on ${t.slice(0, 10)}`}` : ' until further notice');

const linesOf = ({ e }: Pick<Hand, 'e'>) => (since(e.bundle, 'travel', 1, 1) ? e.r.select<Line[]>('travel', 'lines') : []).filter(l => e.found(l.a) && e.found(l.b));
type Closure = { from: string; until: string | null; why?: string };
const closuresOf = ({ e }: Pick<Hand, 'e'>) => (since(e.bundle, 'hours', 1, 1) ? e.r.select<Record<string, Closure>>('hours', 'closures') : {});
const covers = (c: { from: string; until?: string | null | undefined }, a: string, b: string) => c.from <= b && !(c.until && c.until <= a);

/** What stands in the way of being somewhere at a time, as far as is known now: the place shut then, or a line there. */
export function troubles(h: Hand, c: Pick<Planned, 'at' | 'place'>): Array<{ text: string; place?: string; line?: string }> {
    const { e } = h, now = e.now;
    if (!c.place || !now || c.at < now) return [];
    const there = e.r.select<Named[]>('place', 'all').filter(p => p.name === c.place && e.found(p.id));
    // Two places of one name: which one is meant cannot be told from it.
    if (there.length !== 1) return [];
    const at = there[0]!, up = e.up(at.id), out: Array<{ text: string; place?: string; line?: string }> = [];
    const shut = Object.entries(closuresOf(h)).find(([id, x]) => up.includes(id) && covers(x, c.at, c.at));
    if (shut) out.push({ place: shut[0], text: `${e.get(shut[0])!.name} is closed then,${until(now, shut[1].until)}.` });
    else if (e.r.has('hours') && e.r.select<{ open: boolean | null } | null>('hours', 'status', at.id, c.at)?.open === false) out.push({ text: `${at.name} is closed at that time.` });
    const here = e.at ? e.up(e.at) : [];
    for (const l of linesOf(h)) {
        const end = up.includes(l.a) ? l.a : up.includes(l.b) ? l.b : null;
        // On that side of it already, or both ends are: it is not how they would get there.
        if (!l.shut || !end || here.includes(end) || (up.includes(l.a) && up.includes(l.b)) || !covers(l.shut, addMinutes(c.at, -l.minutes), c.at)) continue;
        out.push({ line: l.id, text: `The ${l.name.replace(/^the /i, '')} is closed${until(now, l.shut.until)}.` });
    }
    return out;
}

export function worldOf(h: Hand, coming: readonly Planned[]): WorldKnown {
    const { e, trail } = h, { r } = e, now = e.now;
    if (!now) return { matters: [], lines: [], shut: [], dates: [] };
    const ask: PublicAsk = { sel: <T>(m: string, s: string, ...a: unknown[]) => (r.has(m) ? r.select<T>(m, s, ...a) : null), slice: () => null };
    const named = (id: string | null | undefined): Named | null => (id && e.found(id) && e.get(id) ? { id, name: e.get(id)!.name } : null);
    const coords = r.has('travel') ? r.select<{ map: { coords: Record<string, XY> } }>('travel', 'state').map.coords : {};
    const point = (id: string) => e.up(id).map(x => coords[x]).find(x => x), here = e.at && e.get(e.at)?.sort !== ON_THE_WAY ? e.up(e.at) : [], spot = e.at && here.length ? point(e.at) : undefined;
    const near = (id: string | null | undefined): boolean => {
        if (!id || !here.length) return false;
        if (e.up(id).some(x => here.includes(x) && !WIDE.has((e.get(x)?.sort ?? '').toLowerCase()))) return true;
        const p = point(id);
        return !!p && !!spot && Math.hypot(p[0] - spot[0], p[1] - spot[1]) <= NEAR;
    };
    /**
     * Out in public: a district or a place in one. A small story may keep its places in nothing at all: there a home is
     * not public, and something that happened (rather than was published) needs a place said to be of some other sort.
     */
    const told = (id: string | undefined, happened = false) => {
        const p = id ? e.get(id) as (Named & { sort?: string; parent?: string | null }) | null : null;
        return !p || (e.found(p.id) && (isPublic(ask, p as never) || (!p.parent && !HOME.test(p.sort ?? '') && (!happened || !!p.sort))));
    };

    const reach = coming.filter(c => c.place).flatMap(c => troubles(h, c).map(t => ({ c, ...t })));
    const matters: MatterKnown[] = [], v = (x: Partial<VersionKnown> & Pick<VersionKnown, 'id' | 'headline' | 'as' | 'at'>, key: string): VersionKnown => {
        const s = trail.heard.get(key), late = s?.source.at && s.source.at > x.at ? s.source.at : null;
        return { text: '', change: null, by: null, from: null, learned: late, starts: null, ends: null, source: s?.source ?? null, ...x };
    };
    const single = (x: VersionKnown, place: string | undefined, shut = false) => matters.push({ id: x.id, versions: [x], place: named(place), line: null, shut, near: near(place), affects: [] });
    const there = (key: string, place: string | undefined) => { const at = trail.heard.get(key)?.here; return !!place && !!at && e.up(at).includes(place); };
    if (r.has('city')) {
        for (const n of r.select<News[]>('city', 'news')) if (n.at <= now && told(n.place)) { const key = heardKey(n.at, n.headline); single(v({ id: `n:${hash(key)}`, headline: n.headline, text: n.text ?? '', as: 'reported', at: n.at, from: n.from ?? null }, key), n.place); }
        for (const n of r.select<Said[]>('city', 'log')) {
            const key = heardKey(n.at, n.text), was = there(key, n.place);
            if (n.at <= now && (was || told(n.place, true))) single(v({ id: `h:${hash(key)}`, headline: n.text, as: was ? 'seen' : 'talk', at: n.at, from: n.from ?? null }, key), n.place);
        }
        // The town's own news: about places only.
        if (since(e.bundle, 'city', 1, 1)) for (const n of r.select<Lived[]>('city', 'lived')) if (n.at <= now && n.place && !n.who && told(n.place)) { const key = heardKey(n.at, n.text); single(v({ id: `l:${hash(key)}`, headline: n.text, as: 'talk', at: n.at }, key), n.place); }
        if (since(e.bundle, 'city', 1, 2)) {
            const lines = new Map(linesOf(h).map(l => [l.id, l])), by = new Map<string, Report[]>();
            for (const x of r.select<Report[]>('city', 'reports')) if (x.at <= now) by.set(x.of, [...by.get(x.of) ?? [], x]);
            for (const [id, list] of by) {
                // One word of it about a place they do not know of keeps the whole matter back: the rest would lead there.
                if (list.some(x => !told(x.place) || (x.line && !lines.has(x.line)))) continue;
                const last = list.at(-1)!, l = last.line ? lines.get(last.line)! : null, over = !!last.ends && last.ends <= now;
                matters.push({
                    id, place: named(last.place), line: l && { id: l.id, name: l.name }, shut: !!last.shut && !over, near: near(last.place) || (!!l && (near(l.a) || near(l.b))),
                    versions: [...list].reverse().map(x => v({ id: x.id, headline: x.headline, text: x.text ?? '', as: x.as, change: x.change ?? null, by: x.by ?? null, from: x.from ?? null, at: x.at, ...(x.came ? { learned: x.came } : {}), starts: x.starts ?? null, ends: x.ends ?? null }, x.id)),
                    affects: last.shut ? reach.filter(t => (l && t.line === l.id) || (!l && !!last.place && t.place === last.place)).map(t => ({ id: t.c.id, title: t.c.title, at: t.c.at, text: t.text })) : [],
                });
            }
        }
    }
    const floor = addMinutes(now, -MATTER_DAYS * 1440);
    const newest = matters.filter(m => m.versions[0]!.at >= floor || m.affects.length).sort((a, b) => b.versions[0]!.at.localeCompare(a.versions[0]!.at) || (a.id < b.id ? -1 : 1)).slice(0, MOST);
    const lines = linesOf(h).map((l): LineKnown => ({
        id: l.id, name: l.name, by: l.by, a: named(l.a)!, b: named(l.b)!, near: near(l.a) || near(l.b), shut: l.shut && !(l.shut.until && l.shut.until <= now) ? { from: l.shut.from, until: l.shut.until ?? null, why: l.shut.why, now: l.shut.from <= now } : null,
    })).sort((a, b) => a.name.localeCompare(b.name));
    const shut = Object.entries(closuresOf(h)).flatMap(([id, c]): ShutKnown[] => { const place = named(id); return place && told(id) && !(c.until && c.until <= now) ? [{ place, from: c.from, until: c.until, why: c.why ?? '', near: near(id) }] : []; }).sort((a, b) => a.from.localeCompare(b.from) || a.place.name.localeCompare(b.place.name));
    const dates: DateKnown[] = [];
    if (r.has('calendar')) for (let d = 0; d < DAYS; d++) {
        const day = addMinutes(`${now.slice(0, 10)}T00:00:00`, d * 1440).slice(0, 10);
        for (const x of r.select<Entry[]>('calendar', 'all')) {
            if (!happensOn(x.when, day) || !told(x.place ?? undefined)) continue;
            // Over for today. One that goes on past midnight ends the next day.
            const end = x.to ? stamp(`${day}T${x.to}`) : null;
            if (d === 0 && end && !(x.from && x.to! < x.from) && diffMinutes(end, now) >= 0) continue;
            dates.push({ id: `${x.id}:${day}`, event: x.id, title: x.name, day, from: x.from ?? null, to: x.to ?? null, about: x.about, price: x.price ?? null, place: named(x.place), near: near(x.place), off: !!x.cancelled?.includes(day) });
        }
    }
    dates.sort((a, b) => `${a.day} ${a.from ?? ''}`.localeCompare(`${b.day} ${b.from ?? ''}`) || a.title.localeCompare(b.title));
    return { matters: newest, lines, shut, dates };
}
