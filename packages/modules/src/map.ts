// The map as the player's character knows it, and the ways from here to there (P10.2-4, UX09.06). Not a module: reads
// the state, decides nothing. A place they have not found is not here in any form: not as a place, not as what another
// place is in, not on a drawing, and a line to it is not named. Who is somewhere is said only of people they see.
import { type Hand, since } from './known.ts';
import type { Item, Named } from './pov.ts';
import { canTraverse } from './space.ts';
import { ON_THE_WAY, routeOptions, shutNow, type Line, type Way } from './travel.ts';
import { addMinutes, diffMinutes } from './when.ts';

type XY = [number, number];
type Rec = Named & { parent: string | null; sort: string; detail: string };
export type PlaceKnown = Named & {
    sort: string; detail: string;
    /** What it is in, the outermost first. */
    path: Named[];
    /** `at`: the player's character is in this very place; `around`: in something inside it. */
    here: 'at' | 'around' | null;
    /** Straight there from where they are, with no trip: null when it is further off. */
    move: { ok: boolean; why: string | null } | null;
    /** Its point on the world's map, in miles, and its outline there. */
    at: XY | null; outline: XY[] | null;
    /** Its opening hours now; null when it has none or they are private. */
    hours: { open: boolean; text: string } | null;
    /** People they can see who are there. */
    people: Named[];
};
export type TripKnown = {
    from: Named | null; to: Named; by: string; minutes: number; gone: number; left: number; since: string;
    /** When they get there if nothing holds them up. Null while they stand still. */
    arrives: string | null; cents: number; held: boolean; back: boolean; canTurn: boolean; with: Named[];
};
export type PlanKnown = { of: Named; levels: Array<{ id: string; name: string }>; rooms: Array<{ id: string; name: string; level: string; outline: XY[] }> };
export type MapKnown = { places: PlaceKnown[]; streets: Array<{ name: string; path: XY[] }>; plans: PlanKnown[]; trip: TripKnown | null; /** Whether trips can be made step by step in this story. */ canGo: boolean; /** Who is with them, and could come along. */ company: Named[] };
export type RouteKnown = { by: string; name: string; kind: 'walk' | 'bike' | 'bus' | 'rideshare' | 'ferry' | 'vehicle'; miles: number; minutes: number; cents: number; arrives: string; ok: boolean; why: string | null; /** What it would mean, known now. */ notes: string[] };
export type RoutesKnown = { to: Named; move: PlaceKnown['move']; routes: RouteKnown[]; staying: Named[]; unmapped: boolean };

const NAMES: Readonly<Record<string, string>> = { walk: 'Walk', bike: 'Bike', bus: 'Bus', rideshare: 'Ride', ferry: 'Ferry', car: 'Car' };
/** Further than this nobody walks when there is another way. */
const FAR = 180;
const TWELVE = (t: string) => { const h = +t.slice(11, 13); return `${h % 12 || 12}:${t.slice(14, 16)} ${h < 12 ? 'AM' : 'PM'}`; };
const usd = (c: number) => `$${(c / 100).toFixed(c % 100 ? 2 : 0)}`;

const rec = (h: Hand, id: string) => h.e.get(id) as unknown as Rec;
const named = (h: Hand, id: string): Named => ({ id, name: rec(h, id).name });
/** With them, where they are, as far as they can tell. */
const company = ({ e }: Hand): Named[] => e.actors.filter(a => a.id !== e.you && e.visible.has(a.id) && e.same(e.placeOf(a.id))).map(a => ({ id: a.id, name: a.name }));

function moveTo({ e }: Hand, id: string): PlaceKnown['move'] {
    if (!e.at || id === e.at || e.up(e.at).includes(id) || rec({ e } as Hand, e.at).sort === ON_THE_WAY) return null;
    const how = e.r.select<string>('place', 'relation', e.at, id);
    if (how !== 'same' && how !== 'near') return null;
    const a = canTraverse(e.r, e.you, id);
    // The door's own name can name what it leads to; its state is what they would find on trying it.
    return a.answer === 'no' ? { ok: false, why: /locked/.test(a.why) ? 'The door is locked.' : 'Only a window joins them.' } : { ok: true, why: null };
}
const hoursAt = ({ e }: Hand, id: string, t: string | null) => { const s = t && e.r.has('hours') ? e.r.select<{ open: boolean | null; text: string } | null>('hours', 'status', id, t) : null; return s && s.open !== null ? { open: s.open, text: s.text } : null; };

export function mapOf(h: Hand): MapKnown {
    const { e } = h, { r } = e, map = r.has('travel') ? r.select<{ map: { coords: Record<string, XY> } }>('travel', 'state').map : null, city = r.select<{ districts: Record<string, XY[]>; streets: Array<{ name: string; path: XY[] }> } | null>('place', 'map');
    const known = r.select<Rec[]>('place', 'all').filter(p => p.sort !== ON_THE_WAY && e.found(p.id));
    const places = known.map((p): PlaceKnown => ({
        id: p.id, name: p.name, sort: p.sort, detail: p.detail, path: e.up(p.id).slice(1).filter(e.found).reverse().map(x => named(h, x)), here: e.at === p.id ? 'at' : e.at && e.up(e.at).includes(p.id) ? 'around' : null,
        move: moveTo(h, p.id), at: map?.coords[p.id] ?? null, outline: city?.districts[p.id] ?? null, hours: hoursAt(h, p.id, e.now), people: e.actors.filter(a => e.visible.has(a.id) && e.placeOf(a.id) === p.id).map(a => ({ id: a.id, name: a.name })),
    })).sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
    const plans = r.has('floorplan') ? Object.entries(r.select<Record<string, { levels: Array<{ id: string; name: string; z: number }>; rooms: Record<string, { level: string; polygon: XY[] }> }>>('floorplan', 'plans')).filter(([id]) => e.found(id) && r.select<boolean>('place', 'exists', id)).map(([id, p]): PlanKnown => {
        const rooms = Object.entries(p.rooms).filter(([x]) => e.found(x)).map(([x, y]) => ({ ...named(h, x), level: y.level, outline: y.polygon }));
        return { of: named(h, id), levels: [...p.levels].sort((a, b) => a.z - b.z).filter(l => rooms.some(x => x.level === l.id)).map(l => ({ id: l.id, name: l.name })), rooms };
    }).filter(p => p.rooms.length) : [];
    return { places, streets: city?.streets.map(s => ({ name: s.name, path: s.path })) ?? [], plans, trip: tripOf(h), canGo: since(e.bundle, 'travel', 1, 1), company: company(h) };
}

function tripOf(h: Hand): TripKnown | null {
    const { e } = h, w = since(e.bundle, 'travel', 1, 1) ? e.r.select<Way | null>('travel', 'way') : null;
    if (!w || !w.who.includes(e.you)) return null;
    const left = Math.max(1, Math.ceil(w.minutes - w.gone));
    return {
        from: w.from ? named(h, w.from) : null, to: named(h, w.to), by: NAMES[w.by] ?? e.byId.get(w.by)?.name ?? 'Car', minutes: w.minutes, gone: Math.floor(w.gone), left, since: w.since, arrives: w.held || !e.now ? null : addMinutes(e.now, left), cents: w.cents,
        held: !!w.held, back: !!w.back, canTurn: !!w.from && w.by !== 'bus' && w.by !== 'ferry', with: company(h),
    };
}

/** A vehicle they may use and know to stand near: their own, lent to them, or nobody's. */
function vehicles({ e }: Hand): Item[] {
    if (!e.r.has('gear') || !e.at) return [];
    const near = new Set(e.up(e.at)), r = e.r;
    return e.all.filter(i => {
        const fit = r.select<{ profile: string } | null>('gear', 'of', i.id), prof = fit && r.select<{ economy?: unknown } | null>('gear', 'def', fit.profile);
        if (!prof?.economy || !(i.owner === e.you || i.lent?.to === e.you) || i.holder?.kind !== 'place') return false;
        const spot = i.holder.id;
        return e.found(spot) && (e.knows(i) || e.up(spot).some(x => near.has(x)));
    });
}

export function routesOf(h: Hand, to: string, others: readonly string[]): RoutesKnown | null {
    const { e } = h, { r } = e;
    if (!e.found(to) || !r.select<boolean>('place', 'exists', to) || rec(h, to).sort === ON_THE_WAY) return null;
    const here = company(h), staying = here.filter(p => !others.includes(p.id)), move = moveTo(h, to), dest = named(h, to), none = { to: dest, move, routes: [], staying, unmapped: false };
    if (!e.at || !e.now || move || e.up(e.at).includes(to) || !since(e.bundle, 'travel', 1, 1) || rec(h, e.at).sort === ON_THE_WAY) return none;
    const all = routeOptions(r, e.at, to, 1 + others.length, vehicles(h)), purse = r.has('money') ? r.select<Array<{ owner: string | null; cents: number }>>('money', 'accounts').find(a => a.owner === e.you) ?? null : undefined;
    const others_ = all.filter(o => o.by !== 'walk' || o.minutes <= FAR), routes = (others_.length ? others_ : all).map((o): RouteKnown => {
        const arrives = addMinutes(e.now!, o.minutes), shut = o.line && shutNow(o.line, e.now!) ? o.line.shut! : null, there = hoursAt(h, to, arrives), notes: string[] = [];
        if (there && !there.open) notes.push(`${dest.name} is closed when you get there.`);
        if (o.line?.shut && !shut && o.line.shut.from > e.now!) notes.push(`Closes at ${TWELVE(o.line.shut.from)}${o.line.shut.why ? `: ${o.line.shut.why}` : ''}.`);
        const why = shut ? `Closed${shut.until ? ` until ${whenText(e.now!, shut.until)}` : ''}${shut.why ? `: ${shut.why}` : ''}.` : o.cents && purse === null ? 'You have no account to pay it from.' : o.cents && purse && purse.cents < o.cents ? `It costs ${usd(o.cents)}, and you have ${usd(Math.max(0, purse.cents))}.` : null;
        const kind = o.by in NAMES ? o.by as RouteKnown['kind'] : 'vehicle';
        return { by: o.by, name: o.line || kind === 'vehicle' ? lineName(h, o.line) ?? (kind === 'vehicle' ? o.name : NAMES[o.by]!) : NAMES[o.by]!, kind, miles: o.miles, minutes: o.minutes, cents: o.cents, arrives, ok: !why, why, notes };
    });
    // The fastest that can be taken comes first.
    return { ...none, routes: routes.sort((a, b) => Number(b.ok) - Number(a.ok) || a.minutes - b.minutes || a.cents - b.cents), unmapped: !routes.length };
}
/** What a line is called names its ends, so it is said only when both are known to them. */
const lineName = ({ e }: Hand, l: Line | null) => (l && e.found(l.a) && e.found(l.b) ? l.name : null);
const whenText = (now: string, t: string) => (t.slice(0, 10) === now.slice(0, 10) ? TWELVE(t) : `${TWELVE(t)}, ${t.slice(5, 10) === addMinutes(now, 1440).slice(5, 10) && diffMinutes(now, t) < 2880 ? 'tomorrow' : t.slice(0, 10)}`);
