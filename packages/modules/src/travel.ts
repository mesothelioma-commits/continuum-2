// Travel 1.0.0 (P06.4, legacy travel.map, travel): getting around. The world's map gives districts coordinates in
// miles, a road factor over the straight line, how far a hop inside a district is, and fares. A trip takes people
// somewhere by car, on foot, by bike, bus, rideshare or ferry, or in a vehicle with a gear profile: the vehicle must
// be able to run (no failed part that stops it), be parked where they are, and have the fuel; it burns fuel, wears
// its parts by miles (gear.drive) and is parked at the destination's own parking when it has one. A paid ride is paid
// by whoever was named, else the first of them with an account (a ride is never free). Rush hour on weekdays slows
// all but walking, cycling and the ferry. The latest sixty trips are kept. Follows Continuum Next 0.99.160
// (src/state/gear.js travel.map, travel, tripEstimate), except that a part's failure draw is keyed on the
// destination's name as v1 made place ids (v1: the id itself), so both engines draw alike for places with unique
// names.
// Travel 1.1.0 (P10.2-4) is at the end of the file.
import { z } from 'zod';
import type { ModuleDef, Operation, PlanCtx, Reader, Refusal } from '@cn2/core';
import { Ref, findOne, findPerson, no, op, without } from './shared.ts';
import { STAMP, addMinutes, stamp, toMs } from './when.ts';

const XY = z.tuple([z.number(), z.number()]);
const Fares = z.strictObject({ bus: z.number().optional(), ferry: z.number().optional(), rideshareBase: z.number().optional(), ridesharePerMile: z.number().optional() });
const Map = z.strictObject({ coords: z.record(z.string(), XY), road: z.number().optional(), local: z.number().optional(), fares: Fares.optional() });
type Map = z.infer<typeof Map>;
const Trip = z.strictObject({ at: z.string().regex(STAMP), who: z.array(z.string()), from: z.string().nullable(), to: z.string(), by: z.string(), miles: z.number(), minutes: z.number().nullable() });
type Trip = z.infer<typeof Trip>;
const State = z.strictObject({ map: Map, trips: z.array(Trip).max(60) });
type State = z.infer<typeof State>;
type Ctx = PlanCtx<State>;
type PlaceRec = { id: string; name: string; parent: string | null; sort: string };
type Vehicle = { id: string; name: string; holder: { kind: string; id: string } | null };

const MODES: Record<string, { mph: number; fixed: number }> = {
    car: { mph: 24, fixed: 4 }, walk: { mph: 3, fixed: 0 }, bike: { mph: 10, fixed: 2 }, bus: { mph: 13, fixed: 10 }, rideshare: { mph: 24, fixed: 7 }, ferry: { mph: 14, fixed: 15 },
};
const round = (n: number, d = 1) => Math.round(n * 10 ** d) / 10 ** d;
const clampN = (n: number, min = -Infinity, max = Infinity) => Math.min(max, Math.max(min, n));
const slug = (t: string) => t.toLowerCase().normalize('NFKD').replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-+|-+$/g, '').slice(0, 48) || 'x';
const nowOf = (r: Reader) => r.select<string>('clock', 'at');
const placeOf = (r: Reader, id: string | null) => (id ? r.select<PlaceRec | null>('place', 'get', id) : null);

function rushHour(t: string) {
    const d = new Date(toMs(t)), h = d.getUTCHours() + d.getUTCMinutes() / 60, wd = d.getUTCDay() % 6 !== 0;
    return wd && ((h >= 7 && h < 9.5) || (h >= 16 && h < 18.75));
}
/** The place (or the nearest place it sits in) the map has a point for. */
function mapPoint(r: Reader, m: Map, pid: string | null) {
    for (let id = pid, n = 0; id && n < 12; id = placeOf(r, id)?.parent ?? null, n++) if (m.coords[id]) return { id, xy: m.coords[id]! };
    return null;
}
/** Straight-line distance between districts times the road factor; a short hop inside a district. */
function routeMiles(r: Reader, m: Map, from: string | null, to: string) {
    if (!from || from === to) return 0;
    const a = mapPoint(r, m, from), b = mapPoint(r, m, to);
    if (!a || !b) return null;
    if (a.id === b.id) return placeOf(r, from)?.parent === placeOf(r, to)?.parent ? 0.1 : (m.local ?? 1.2);
    return round(Math.hypot(a.xy[0] - b.xy[0], a.xy[1] - b.xy[1]) * (m.road ?? 1.35), 1);
}
type GearProfile = { parts: Array<{ id: string; name: string; blocks?: true; failure: string }>; economy?: { city: number; highway: number }; fuelStat: string };
type GearFit = { profile: string; stats: Record<string, number>; parts: Record<string, { failed?: string }> };
/** Minutes, cost and fuel for a trip; null when the map does not know one of the places. */
function estimate(r: Reader, m: Map, from: string | null, to: string, by: string, prof: GearProfile | null) {
    const miles = routeMiles(r, m, from, to);
    if (miles == null) return null;
    const mode = MODES[by] ?? MODES['car']!, now = nowOf(r), rush = rushHour(now);
    const speed = (by === 'car' || by === 'rideshare' || by === 'bus') && miles > 8 ? mode.mph * 1.6 : mode.mph;
    const minutes = miles === 0 ? 0 : Math.round(mode.fixed + (miles / speed) * 60 * (rush && by !== 'walk' && by !== 'bike' && by !== 'ferry' ? 1.4 : 1));
    const mpg = prof?.economy ? (miles > 8 ? prof.economy.highway : prof.economy.city) : null;
    const f = m.fares ?? {};
    const cost = by === 'bus' ? f.bus ?? 275 : by === 'ferry' ? f.ferry ?? 450 : by === 'rideshare' ? Math.round((f.rideshareBase ?? 600) + miles * (f.ridesharePerMile ?? 210)) : 0;
    return { miles, minutes, fuel: mpg ? round(miles / mpg, 2) : 0, cost };
}
/** An account by id or name, else the first account of the person named. */
function accountFor(r: Reader, ref: string): { id: string } | { refuse: Refusal } {
    if (!r.has('money')) return no('payload.payFrom', 'paying needs the money module');
    const f = r.select<{ id: string } | { refuse: Refusal }>('money', 'find', ref, 'payload.payFrom');
    if ('id' in f || f.refuse.code === 'ambiguous') return f;
    const who = findPerson(r, ref, 'payload.payFrom');
    const own = 'id' in who ? r.select<Array<{ id: string; owner: string | null }>>('money', 'accounts').find(a => a.owner === who.id) : undefined;
    return own ? { id: own.id } : no('payload.payFrom', `Unknown account "${ref}"`, 'not_found');
}

type GoIn = { who: string | string[]; to: string; by?: string; miles?: number; payFrom?: string };
/** Who leaves, how, what it costs and burns, and where the vehicle is parked; or why they cannot go. `lines`: 1.1.0's fixed lines. */
function depart(c: { read: Reader; state: { map: Map } }, p: GoIn, lines?: readonly Line[]) {
    const r = c.read, m = c.state.map, now = nowOf(r);
    const refs = (Array.isArray(p.who) ? p.who : p.who.split(/\s*(?:,|\band\b)\s*/)).filter(Boolean);
    const people: string[] = [];
    for (const w of refs) { const f = findPerson(r, w, 'payload.who'); if ('refuse' in f) return f; people.push(f.id); }
    if (!people.length) return no('payload.who', 'Who is going?');
    const dest = r.select<{ id: string } | { refuse: Refusal }>('place', 'find', p.to, 'payload.to');
    if ('refuse' in dest) return dest;
    const to = dest.id, from = r.select<string | null>('place', 'placeOf', people[0]!);
    const mode = (p.by ?? 'car').toLowerCase();
    let vehicle = null as Vehicle | null, prof: GearProfile | null = null, fit: GearFit | null = null;
    if (!MODES[mode]) {
        if (!r.has('item')) return no('payload.by', `Unknown way to go "${p.by}"`, 'not_found');
        const f = r.select<{ id: string } | { refuse: Refusal }>('item', 'find', p.by!, 'payload.by');
        if ('refuse' in f) return f;
        const v = r.select<Vehicle | null>('item', 'get', f.id)!;
        vehicle = v;
        fit = r.has('gear') ? r.select<GearFit | null>('gear', 'of', f.id) : null;
        prof = fit ? r.select<GearProfile | null>('gear', 'def', fit.profile) : null;
        if (!fit || !prof) return no('payload.by', `${vehicle.name} is not a vehicle with a gear profile`);
        const stuck = prof.parts.find(x => x.blocks && fit!.parts[x.id]?.failed);
        if (stuck) return no('payload.by', `${vehicle.name} cannot be driven: ${stuck.failure || `${stuck.name} failed`}`);
        if (vehicle.holder?.kind === 'place' && from && mapPoint(r, m, vehicle.holder.id)?.id !== mapPoint(r, m, from)?.id) return no('payload.by', `${vehicle.name} is parked at ${placeOf(r, vehicle.holder.id)?.name}, not here`);
    }
    const by = vehicle ? 'car' : mode;
    const line = lines ? lineFor(r, lines, from, to, by) : null, est = line ? lineEstimate(r, m, line, from, to) : estimate(r, m, from, to, by, prof);
    if (line && shutNow(line, now)) return no('payload.by', shutWords(line));
    const miles = p.miles != null ? clampN(p.miles, 0, 3000) : est?.miles ?? (m.local ?? 1.2);
    const ride: Operation[] = [], fare: Operation[] = [];
    let park: Operation | null = null, cents = 0;
    if (vehicle && prof) {
        const need = prof.economy ? round(miles / (miles > 8 ? prof.economy.highway : prof.economy.city), 2) : 0;
        ride.push(op('gear.drive', { item: vehicle.id, miles, ...(prof.fuelStat ? { fuel: need } : {}), why: `${now}|${slug(placeOf(r, to)!.name)}` }));
        const dp = placeOf(r, to)!;
        const lot = r.select<PlaceRec[]>('place', 'all').find(x => x.sort === 'parking' && (x.parent === to || (x.parent && x.parent === dp.parent)));
        park = op('item.move', { item: vehicle.id, to: { kind: 'place', ref: lot?.id ?? to } });
    }
    const paid = by === 'rideshare' || by === 'bus' || by === 'ferry';
    let payer: string | null = p.payFrom ?? null;
    if (!payer && paid && r.has('money')) {
        const accounts = r.select<Array<{ id: string; owner: string | null }>>('money', 'accounts');
        payer = people.find(x => accounts.some(a => a.owner === x)) ?? null;
    }
    if (payer && est?.cost) {
        const a = accountFor(r, payer);
        if ('refuse' in a) return a;
        const memo = `${by === 'rideshare' ? 'Rideshare' : by === 'bus' ? 'Bus fare' : 'Ferry fare'} to ${placeOf(r, to)!.name}`;
        cents = Math.round(est.cost * (by === 'rideshare' ? 1 : people.length));
        fare.push(op('money.pay', { account: a.id, cents: -cents, memo }));
    }
    return { now, people, from, to, by: vehicle ? vehicle.id : by, vehicle, miles, minutes: est?.minutes ?? null, cents, ride, park, fare };
}

export const travel: ModuleDef<State> = {
    id: 'travel', version: '1.0.0', engine: '^1.0.0',
    summary: 'Getting around: the world\'s map and fares, and trips on foot, by bike, bus, rideshare or ferry, or in a vehicle that burns fuel and wears.',
    requires: { actor: '^1.0.0', clock: '^2.0.0', place: '^1.2.0' }, optional: { item: '^2.0.0', gear: '^1.1.0', money: '^1.0.0' },
    state: State, initial: { map: { coords: {} }, trips: [] },
    commands: {
        'travel.map': {
            summary: 'The world\'s map: coords (a place\'s point in miles), road (1–3, the road factor over the straight line), local (0–10, a hop inside a district), fares (bus, ferry, rideshareBase, ridesharePerMile, in cents). From the world.',
            schema: 1, payload: z.strictObject({ coords: z.record(z.string(), XY).optional(), road: z.number().optional(), local: z.number().optional(), fares: Fares.optional() }), permissions: ['owner', 'player', 'system'],
            plan: (c: Ctx, p: { coords?: Record<string, [number, number]>; road?: number; local?: number; fares?: z.infer<typeof Fares> }) => {
                const m: Map = structuredClone(c.state.map);
                for (const [ref, xy] of Object.entries(p.coords ?? {})) {
                    const f = c.read.select<{ id: string } | { refuse: Refusal }>('place', 'find', ref, 'payload.coords');
                    if ('refuse' in f) return f;
                    m.coords[f.id] = [xy[0], xy[1]];
                }
                if (p.road != null) m.road = clampN(p.road, 1, 3);
                if (p.local != null) m.local = clampN(p.local, 0, 10);
                if (p.fares) m.fares = { ...(m.fares ?? {}), ...p.fares };
                return { events: [{ type: 'travel.mapped', data: m }] };
            },
        },
        'travel.go': {
            summary: 'People go somewhere: who (one, a list, or "Robin and Sam"), to, by (car if not said; walk, bike, bus, rideshare, ferry, or a vehicle by name), miles (if the map does not know), payFrom (an account or a person; else the first of them with an account pays a fare).',
            schema: 1,
            payload: z.strictObject({ who: z.union([z.string().max(400), z.array(Ref).max(20)]), to: Ref, by: z.string().max(120).optional(), miles: z.number().optional(), payFrom: Ref.optional() }),
            permissions: ['owner', 'player', 'system', 'model'],
            plan: (c: Ctx, p: GoIn) => {
                const d = depart(c, p);
                if ('refuse' in d) return d;
                const moves = d.people.map(who => op('place.move', { actor: who, to: d.to }));
                const trip: Trip = { at: d.now, who: d.people, from: d.from, to: d.to, by: d.by, miles: d.miles, minutes: d.minutes };
                return { events: [{ type: 'travel.went', data: trip }], proposals: [...d.ride, ...(d.park ? [d.park] : []), ...moves, ...d.fare] };
            },
        },
    },
    events: {
        'travel.mapped': { summary: 'The world\'s map is as given.', data: Map, reduce: (s, d: Map) => ({ ...s, map: d }) },
        'travel.went': { summary: 'A trip was made.', data: Trip, reduce: (s, d: Trip) => ({ ...s, trips: [...s.trips, d].slice(-60) }) },
    },
    selectors: {
        state: s => s, trips: s => s.trips,
    },
    invariants: (s, read) => [...Object.keys(s.map.coords).filter(k => !read.select<boolean>('place', 'exists', k)).map(k => `the map has a point for unknown place ${k}`)],
    modelView: () => ({}), modelFields: [],
    examples: [
        { name: 'the map', setup: [op('place.create', { name: 'Harbour' }, 2), op('place.create', { name: 'Hill' }, 2)], ops: [op('travel.map', { coords: { Harbour: [0, 0], Hill: [3, 4] }, fares: { bus: 300 } })], expect: 'ok' },
        { name: 'the map comes from the world', role: 'model', ops: [op('travel.map', { road: 2 })], expect: 'forbidden' },
        { name: 'Sam walks to the hill', setup: [op('place.create', { name: 'Harbour' }, 2), op('place.create', { name: 'Hill' }, 2), op('actor.create', { name: 'Sam' }), op('place.move', { actor: 'Sam', to: 'Harbour' })], ops: [op('travel.go', { who: 'Sam', to: 'Hill', by: 'walk' })], expect: 'ok' },
        { name: 'nowhere to go', setup: [op('actor.create', { name: 'Sam' })], ops: [op('travel.go', { who: 'Sam', to: 'Moon' })], expect: 'not_found' },
    ],
};

// ---- 1.1.0 ----
// Travel 1.1.0 (P10.2-4, UX-INTEGRATION.md U09): a trip can be under way. travel.start sets out: the fare is paid and the
// fuel burnt at departure, the travellers are in a place of their own ("On the way", known by its sort, one for the whole story) so
// they stay together and nobody left behind sees or hears them, and they arrive when the clock has run the trip's
// minutes, however many steps that takes. It can be held (time then does not count) and turned back. Only the player's
// character's trip is kept this way (where the story has a scene to say who that is); everyone else goes at once, with travel.go, as before. The world may also have
// lines: a ferry or a shuttle between two places with its own minutes and price, which can be closed for a time.
const Shut = z.strictObject({ from: z.string().regex(STAMP), until: z.string().regex(STAMP).optional(), why: z.string().max(200) });
const Line = z.strictObject({ id: z.string().min(1), name: z.string(), a: z.string(), b: z.string(), by: z.enum(['walk', 'bike', 'bus', 'rideshare', 'ferry']), minutes: z.number().int().min(1).max(2880), cents: z.number().int().min(0).optional(), shut: Shut.optional() });
export type Line = z.infer<typeof Line>;
const Way = z.strictObject({
    who: z.array(z.string()).min(1), from: z.string().nullable(), to: z.string(), by: z.string(), miles: z.number(), minutes: z.number().int().min(1), gone: z.number().min(0),
    since: z.string().regex(STAMP), cents: z.number().int().min(0), held: z.literal(true).optional(), back: z.literal(true).optional(),
});
export type Way = z.infer<typeof Way>;
const State110 = State.extend({ lines: z.record(z.string(), Line), way: Way.nullable() });
type State110 = z.infer<typeof State110>;
type Ctx110 = PlanCtx<State110>;
/** The sort of the one place people are in while they are on the way. */
export const ON_THE_WAY = 'on the way';
export const wayPlace = (r: Reader) => r.select<PlaceRec[]>('place', 'all').find(p => p.sort === ON_THE_WAY) ?? null;

/** What the place people are in on the way is called while the player's character is on a trip: "On the way to the pier". Null for any other place. */
export function wayText(r: Reader, place: { sort?: string } | null): string | null {
    if (place?.sort !== ON_THE_WAY) return null;
    const w = r.has('travel') ? r.select<State110>('travel', 'state').way : null;
    return w ? `On the way to ${placeOf(r, w.to)?.name}` : 'On the way';
}

/** The line that joins two places this way, whichever end they are at; a room counts as in the place it is in. */
function lineFor(r: Reader, lines: readonly Line[], from: string | null, to: string, by: string): Line | null {
    if (!from) return null;
    const a = r.select<string[]>('place', 'up', from), b = r.select<string[]>('place', 'up', to);
    const joins = (x: string, y: string) => a.includes(x) && b.includes(y) && !b.includes(x) && !a.includes(y);
    return lines.find(l => l.by === by && (joins(l.a, l.b) || joins(l.b, l.a))) ?? null;
}
const lineEstimate = (r: Reader, m: Map, l: Line, from: string | null, to: string) => ({ miles: routeMiles(r, m, from, to) ?? round((MODES[l.by]!.mph * l.minutes) / 60, 1), minutes: l.minutes, fuel: 0, cost: l.cents ?? 0 });
export const shutNow = (l: Line, t: string) => !!l.shut && toMs(l.shut.from) <= toMs(t) && (!l.shut.until || toMs(t) < toMs(l.shut.until));
const shutWords = (l: Line) => `${l.name} is closed${l.shut?.why ? `: ${l.shut.why}` : ''}`;

export type RouteOption = { by: string; name: string; miles: number; minutes: number; cents: number; line: Line | null };
/**
 * The ways from one place to another that this world has: on foot; by bus, ferry or a hired ride where it says there is
 * one (a fare or a line); and in each vehicle given. Null minutes never occur: a way the map cannot measure is left out.
 */
export function routeOptions(r: Reader, from: string, to: string, people: number, vehicles: ReadonlyArray<{ id: string; name: string }>): RouteOption[] {
    const s = r.select<State110>('travel', 'state'), lines = Object.values(s.lines ?? {}), f = s.map.fares ?? {}, out: RouteOption[] = [];
    const put = (by: string, name: string, line: Line | null, e: { miles: number; minutes: number; cost: number } | null) => { if (e) out.push({ by, name, miles: e.miles, minutes: Math.max(1, e.minutes), cents: Math.round(e.cost * (by === 'rideshare' ? 1 : people)), line }); };
    for (const by of ['walk', 'bus', 'ferry', 'rideshare', 'bike'] as const) {
        const line = lineFor(r, lines, from, to, by);
        const there = by === 'walk' || (by === 'bus' && f.bus != null) || (by === 'ferry' && f.ferry != null && !lines.some(l => l.by === 'ferry')) || (by === 'rideshare' && (f.rideshareBase != null || f.ridesharePerMile != null));
        if (line) put(by, line.name, line, lineEstimate(r, s.map, line, from, to)); else if (there) put(by, by, null, estimate(r, s.map, from, to, by, null));
    }
    for (const v of vehicles) {
        const fit = r.has('gear') ? r.select<GearFit | null>('gear', 'of', v.id) : null, prof = fit && r.select<GearProfile | null>('gear', 'def', fit.profile);
        if (prof) put(v.id, v.name, null, estimate(r, s.map, from, to, 'car', prof));
    }
    return out;
}

const you = (r: Reader) => (r.has('scene') ? r.select<string | null>('scene', 'player') : null);
/** Everyone who is on the way now: those who set out, and whoever joined them there. */
const aboard = (r: Reader, w: Way) => { const at = wayPlace(r)?.id, here = at ? r.select<Array<{ id: string }>>('actor', 'all').filter(a => r.select<string | null>('place', 'placeOf', a.id) === at).map(a => a.id) : []; return here.length ? here : w.who; };
/** Together to where they were going: the people, and the vehicle to its parking. */
function arrive(r: Reader, w: Way, at: string) {
    const people = aboard(r, w), dest = placeOf(r, w.to)!, out: Operation[] = [];
    const v = !MODES[w.by] && r.has('item') ? r.select<Vehicle | null>('item', 'get', w.by) : null;
    if (v && v.holder?.kind === 'place' && v.holder.id === wayPlace(r)?.id) {
        const lot = r.select<PlaceRec[]>('place', 'all').find(x => x.sort === 'parking' && (x.parent === w.to || (x.parent && x.parent === dest.parent)));
        out.push(op('item.move', { item: v.id, to: { kind: 'place', ref: lot?.id ?? w.to } }));
    }
    for (const actor of people) out.push(op('place.move', { actor, to: w.to }));
    const trip: Trip = { at, who: people, from: w.from, to: w.to, by: w.by, miles: w.miles, minutes: w.minutes };
    return { events: [{ type: 'travel.arrived', data: trip }], proposals: out };
}
const ANY = ['owner', 'player', 'system', 'model'] as const;
const two = [op('place.create', { name: 'Harbour' }, 2), op('place.create', { name: 'Hill' }, 2), op('travel.map', { coords: { Harbour: [0, 0], Hill: [0.6, 0] }, road: 1 }), op('actor.create', { name: 'Sam' }), op('place.move', { actor: 'Sam', to: 'Harbour' })];

export const travel110: ModuleDef<State110> = {
    ...(travel as unknown as ModuleDef<State110>), version: '1.1.0',
    summary: `${travel.summary} The player's character's trip can be under way, minute by minute; the world may have lines (a ferry, a shuttle) that can close.`,
    optional: { ...travel.optional, scene: '^1.0.0' },
    state: State110, initial: { map: { coords: {} }, trips: [], lines: {}, way: null },
    commands: {
        ...(travel.commands as unknown as ModuleDef<State110>['commands']),
        'travel.go': {
            ...(travel.commands['travel.go'] as unknown as ModuleDef<State110>['commands'][string]),
            summary: `${travel.commands['travel.go']!.summary} At once, whatever the clock says. For people who are on the way, going where they were going is arriving.`,
            plan: (c: Ctx110, p: GoIn) => {
                const d = depart(c, p, Object.values(c.state.lines)), w = c.state.way;
                if (w && !('refuse' in d) && d.to === w.to && d.people.some(x => w.who.includes(x))) return arrive(c.read, w, d.now);
                if ('refuse' in d) return d;
                const trip: Trip = { at: d.now, who: d.people, from: d.from, to: d.to, by: d.by, miles: d.miles, minutes: d.minutes };
                return { events: [{ type: 'travel.went', data: trip }], proposals: [...d.ride, ...(d.park ? [d.park] : []), ...d.people.map(who => op('place.move', { actor: who, to: d.to })), ...d.fare] };
            },
        },
        'travel.start': {
            summary: 'The player\'s character sets out, alone or with others (who, to, by, payFrom as in travel.go), and is on the way until the clock has run the trip\'s minutes: then they all arrive. The fare is paid now. Use travel.go for a trip the story skips over, and for everyone else.',
            schema: 1, payload: z.strictObject({ who: z.union([z.string().max(400), z.array(Ref).max(20)]), to: Ref, by: z.string().max(120).optional(), payFrom: Ref.optional() }), permissions: [...ANY],
            plan: (c: Ctx110, p: GoIn) => {
                const w = c.state.way;
                if (w) return no('payload.to', `already on the way to ${placeOf(c.read, w.to)?.name}: arrive, or turn back first`);
                const d = depart(c, p, Object.values(c.state.lines)), me = you(c.read);
                if ('refuse' in d) return d;
                if (c.read.has('scene') && (!me || !d.people.includes(me))) return no('payload.who', 'only the player\'s character\'s trips are followed on the way; use travel.go');
                if (!d.from) return no('payload.who', 'where they are now is not known');
                if (d.from === d.to) return no('payload.to', 'they are there already');
                if (d.minutes == null) return no('payload.to', 'the map does not say how far that is');
                const apart = d.people.find(x => c.read.select<string>('place', 'relation', d.from, c.read.select<string | null>('place', 'placeOf', x)) !== 'same');
                if (apart) return no('payload.who', `${c.read.select<{ name: string }>('actor', 'get', apart).name} is not here to come along`);
                const out: Operation[] = [...d.ride];
                let there = wayPlace(c.read) as { id: string } | null;
                if (!there) {
                    const names = new Set(c.read.select<PlaceRec[]>('place', 'all').map(x => x.name.toLowerCase()));
                    let name = 'On the way';
                    for (let n = 2; names.has(name.toLowerCase()); n++) name = `On the way ${n}`;
                    out.push(op('place.create', { name, kind: 'outdoor', sort: ON_THE_WAY }, 2));
                    there = { id: name };
                }
                if (d.vehicle) out.push(op('item.move', { item: d.vehicle.id, to: { kind: 'place', ref: there.id } }));
                for (const actor of d.people) out.push(op('place.move', { actor, to: there!.id }));
                const way: Way = { who: d.people, from: d.from, to: d.to, by: d.by, miles: d.miles, minutes: Math.max(1, d.minutes), gone: 0, since: d.now, cents: d.cents };
                return { events: [{ type: 'travel.under_way', data: way }], proposals: [...out, ...d.fare] };
            },
        },
        'travel.hold': {
            summary: 'The trip under way stops for a while (on: true), so passing time does not bring them closer, or goes on (on: false).',
            schema: 1, payload: z.strictObject({ on: z.boolean() }), permissions: [...ANY],
            plan: (c: Ctx110, p: { on: boolean }) => {
                const w = c.state.way;
                if (!w) return no('payload.on', 'nobody is on the way', 'not_found');
                if (!!w.held === p.on) return { events: [] };
                const n: Way = { ...w };
                if (p.on) n.held = true; else delete n.held;
                return { events: [{ type: 'travel.under_way', data: n }] };
            },
        },
        'travel.turn': {
            summary: 'The trip under way turns back: as long as it took to get this far, at no further cost. A bus or a ferry does not turn round.',
            schema: 1, payload: z.strictObject({}), permissions: [...ANY],
            plan: (c: Ctx110) => {
                const w = c.state.way;
                if (!w) return no('payload', 'nobody is on the way', 'not_found');
                if (w.by === 'bus' || w.by === 'ferry') return no('payload', `the ${w.by} does not turn round`);
                if (!w.from) return no('payload', 'there is nowhere to turn back to');
                const n: Way = { ...w, from: w.to, to: w.from, miles: round((w.miles * w.gone) / w.minutes), minutes: Math.max(1, Math.round(w.gone)), gone: 0, since: nowOf(c.read), back: true };
                delete n.held;
                return w.gone < 1 ? arrive(c.read, n, nowOf(c.read)) : { events: [{ type: 'travel.under_way', data: n }] };
            },
        },
        'travel.pass': {
            summary: 'Minutes go by on the trip under way; when it has run its time they arrive (the engine, as the clock moves).',
            schema: 1, payload: z.strictObject({ minutes: z.number().min(0) }), permissions: ['system'],
            plan: (c: Ctx110, p: { minutes: number }) => {
                const w = c.state.way;
                if (!w || w.held || !p.minutes) return { events: [] };
                const gone = w.gone + p.minutes;
                return gone >= w.minutes ? arrive(c.read, w, addMinutes(nowOf(c.read), w.minutes - gone)) : { events: [{ type: 'travel.under_way', data: { ...w, gone } }] };
            },
        },
        'travel.leave': {
            summary: 'Someone on the way is somewhere else now; with nobody left the trip is over (the engine).',
            schema: 1, payload: z.strictObject({ who: z.string() }), permissions: ['system'],
            plan: (c: Ctx110, p: { who: string }) => (c.state.way?.who.includes(p.who) ? { events: [{ type: 'travel.left', data: { who: p.who } }] } : { events: [] }),
        },
        'travel.lost': {
            summary: 'A place of the trip under way, or an end of a line, is gone: they turn back when it was where they were going (the engine).',
            schema: 1, payload: z.strictObject({ place: z.string() }), permissions: ['system'],
            plan: (c: Ctx110, p: { place: string }) => ({ events: [{ type: 'travel.place_lost', data: { place: p.place } }] }),
        },
        'travel.line': {
            summary: 'A way between two places with its own time and price: a and b, by (walk, bike, bus, rideshare, ferry), minutes, cents (each person; a ride: together), a name; or remove one by name. It is used both ways, before the map\'s own estimate. From the world.',
            schema: 1, payload: z.strictObject({ line: z.string().max(120).optional(), a: Ref.optional(), b: Ref.optional(), by: Line.shape.by.optional(), minutes: Line.shape.minutes.optional(), cents: z.number().int().min(0).max(1e8).optional(), name: z.string().trim().min(1).max(80).optional(), remove: z.literal(true).optional() }),
            permissions: ['owner', 'player', 'system'],
            plan: (c: Ctx110, p: { line?: string; a?: string; b?: string; by?: Line['by']; minutes?: number; cents?: number; name?: string; remove?: true }) => {
                const f = p.line ? lineNamed(c.state, p.line) : null;
                if (f && 'refuse' in f) return f;
                if (p.remove) return f ? { events: [{ type: 'travel.line_removed', data: { id: f.id } }] } : no('payload.line', 'which line?', 'invalid');
                const ends: Partial<Record<'a' | 'b', string>> = {};
                for (const k of ['a', 'b'] as const) if (p[k]) { const x = c.read.select<{ id: string } | { refuse: Refusal }>('place', 'find', p[k]!, `payload.${k}`); if ('refuse' in x) return x; ends[k] = x.id; }
                const a = ends.a ?? f?.a, b = ends.b ?? f?.b, by = p.by ?? f?.by, minutes = p.minutes ?? f?.minutes;
                if (!a || !b || !by || !minutes) return no('payload', 'a line needs a, b, by and minutes', 'invalid');
                if (a === b) return no('payload.b', 'a line joins two different places');
                const cents = p.cents ?? f?.cents, name = p.name ?? f?.name ?? `${by[0]!.toUpperCase()}${by.slice(1)} ${placeOf(c.read, a)!.name} – ${placeOf(c.read, b)!.name}`;
                if (Object.values(c.state.lines).some(l => l.id !== f?.id && l.name.toLowerCase() === name.toLowerCase())) return no('payload.name', `a line called ${name} already exists`);
                return { events: [{ type: 'travel.line_set', data: { ...(f?.shut ? { shut: f.shut } : {}), id: f?.id ?? c.newId(), name, a, b, by, minutes, ...(cents ? { cents } : {}) } }] };
            },
        },
        'travel.closure': {
            summary: 'A line is closed: from (now if not given), until (open-ended if not given), why; or open: true, it runs again. Closing it again corrects the times.',
            schema: 1, payload: z.strictObject({ line: z.string().min(1).max(120), from: z.string().max(40).optional(), until: z.string().max(40).optional(), why: z.string().trim().max(200).optional(), open: z.literal(true).optional() }), permissions: [...ANY],
            plan: (c: Ctx110, p: { line: string; from?: string; until?: string; why?: string; open?: true }) => {
                const f = lineNamed(c.state, p.line);
                if ('refuse' in f) return f;
                const n: Line = { ...f };
                delete n.shut;
                if (!p.open) {
                    const from = p.from ? stamp(p.from) : f.shut?.from ?? nowOf(c.read), until = p.until ? stamp(p.until) : undefined;
                    if (!from) return no('payload.from', `not a time: ${p.from}`, 'invalid');
                    if (until === null) return no('payload.until', `not a time: ${p.until}`, 'invalid');
                    if (until && toMs(until) <= toMs(from)) return no('payload.until', 'it would open before it closes');
                    n.shut = { from, ...(until ? { until } : {}), why: p.why ?? f.shut?.why ?? '' };
                }
                return { events: [{ type: 'travel.line_set', data: n }] };
            },
        },
    },
    events: {
        ...(travel.events as unknown as ModuleDef<State110>['events']),
        'travel.under_way': { summary: 'The trip under way is as given.', data: Way, reduce: (s, d: Way) => ({ ...s, way: d }) },
        'travel.arrived': { summary: 'The trip under way is over: they are there.', data: Trip, reduce: (s, d: Trip) => ({ ...s, way: null, trips: [...s.trips, d].slice(-60) }) },
        'travel.left': { summary: 'Someone left the trip under way.', data: z.strictObject({ who: z.string() }), reduce: (s, d: { who: string }) => { const who = s.way?.who.filter(x => x !== d.who) ?? []; return { ...s, way: s.way && who.length ? { ...s.way, who } : null }; } },
        'travel.place_lost': {
            summary: 'A place is gone from the trip under way and from the lines.', data: z.strictObject({ place: z.string() }),
            reduce: (s, d: { place: string }) => {
                const w = s.way, lines = Object.fromEntries(Object.entries(s.lines).filter(([, l]) => l.a !== d.place && l.b !== d.place));
                const way = !w ? null : w.to === d.place ? (w.from ? { ...w, to: w.from, from: null, minutes: Math.max(1, Math.round(w.gone)), gone: 0, back: true as const } : null) : w.from === d.place ? { ...w, from: null } : w;
                return { ...s, lines, way };
            },
        },
        'travel.line_set': { summary: 'A line is as given.', data: Line, reduce: (s, d: Line) => ({ ...s, lines: { ...s.lines, [d.id]: d } }) },
        'travel.line_removed': { summary: 'A line is gone.', data: z.strictObject({ id: z.string() }), reduce: (s, d: { id: string }) => ({ ...s, lines: without(s.lines, d.id) }) },
    },
    selectors: { ...(travel.selectors as unknown as ModuleDef<State110>['selectors']), way: s => s.way, lines: s => Object.values(s.lines) },
    hooks: [
        { on: 'clock.advanced', summary: 'Time brings travellers closer, and there.', react: (c, d: { minutes: number }): Operation[] => (c.read.select<Way | null>('travel', 'way') ? [op('travel.pass', { minutes: d.minutes })] : []) },
        { on: 'place.entered', summary: 'Whoever goes somewhere else on the way is no longer travelling.', react: (c, d: { actor: string; place: string }): Operation[] => (c.read.select<Way | null>('travel', 'way')?.who.includes(d.actor) && placeOf(c.read, d.place)?.sort !== ON_THE_WAY ? [op('travel.leave', { who: d.actor })] : []) },
        ...(['place.left', 'actor.removed'] as const).map(on => ({ on, summary: 'Whoever leaves the story is no longer travelling.', react: (c: { read: Reader }, d: { actor?: string; id?: string }): Operation[] => { const who = d.actor ?? d.id; return who && c.read.select<Way | null>('travel', 'way')?.who.includes(who) ? [op('travel.leave', { who })] : []; } })),
        { on: 'place.removed', summary: 'A place that is gone is no destination.', react: (c, d: { id: string }): Operation[] => { const s = c.read.select<State110>('travel', 'state'); return s.way?.to === d.id || s.way?.from === d.id || Object.values(s.lines).some(l => l.a === d.id || l.b === d.id) ? [op('travel.lost', { place: d.id })] : []; } },
    ],
    invariants: (s, read) => {
        const gone = (id: string) => !read.select<boolean>('place', 'exists', id);
        return [
            ...travel.invariants!(s as never, read),
            ...Object.values(s.lines).filter(l => gone(l.a) || gone(l.b)).map(l => `${l.name} joins an unknown place`),
            ...(s.way && (gone(s.way.to) || (s.way.from && gone(s.way.from))) ? ['the trip under way joins an unknown place'] : []),
        ];
    },
    migration: {
        summary: 'Up from 1.0.0: the same map and trips, no lines and nobody on the way. Down: lines are dropped; refused while someone is on the way.',
        up: (prev: unknown) => ({ ...structuredClone(prev as State), lines: {}, way: null }),
        down: (cur: unknown) => { const { lines: _, way, ...rest } = structuredClone(cur as State110); if (way) throw new Error('someone is on the way: let them arrive first'); return rest; },
    },
    examples: [
        ...travel.examples!,
        { name: 'Sam sets out on foot', setup: two, ops: [op('travel.start', { who: 'Sam', to: 'Hill', by: 'walk' })], expect: 'ok' },
        { name: 'four minutes, then the other eight', setup: [...two, op('travel.start', { who: 'Sam', to: 'Hill', by: 'walk' }), op('clock.advance', { minutes: 4 })], ops: [op('clock.advance', { minutes: 8 })], expect: 'ok' },
        { name: 'standing still for a while', setup: [...two, op('travel.start', { who: 'Sam', to: 'Hill', by: 'walk' })], ops: [op('travel.hold', { on: true }), op('clock.advance', { minutes: 30 })], expect: 'ok' },
        { name: 'turning back', setup: [...two, op('travel.start', { who: 'Sam', to: 'Hill', by: 'walk' }), op('clock.advance', { minutes: 5 })], ops: [op('travel.turn', {})], expect: 'ok' },
        { name: 'nobody to turn back', setup: two, ops: [op('travel.turn', {})], expect: 'not_found' },
        { name: 'one trip at a time', setup: [...two, op('travel.start', { who: 'Sam', to: 'Hill', by: 'walk' })], ops: [op('travel.start', { who: 'Sam', to: 'Harbour' })], expect: 'refused' },
        { name: 'nobody to hold', setup: two, ops: [op('travel.hold', { on: true })], expect: 'not_found' },
        { name: 'a ferry line', setup: two, ops: [op('travel.line', { a: 'Harbour', b: 'Hill', by: 'ferry', minutes: 20, cents: 500, name: 'Harbour ferry' })], expect: 'ok' },
        { name: 'a line needs its minutes', setup: two, ops: [op('travel.line', { a: 'Harbour', b: 'Hill', by: 'ferry' })], expect: 'invalid' },
        { name: 'lines come from the world', role: 'model', setup: two, ops: [op('travel.line', { a: 'Harbour', b: 'Hill', by: 'ferry', minutes: 20 })], expect: 'forbidden' },
        { name: 'the ferry is closed', setup: [...two, op('travel.line', { a: 'Harbour', b: 'Hill', by: 'ferry', minutes: 20, name: 'Harbour ferry' }), op('travel.closure', { line: 'Harbour ferry', why: 'storm' })], ops: [op('travel.start', { who: 'Sam', to: 'Hill', by: 'ferry' })], expect: 'refused' },
        { name: 'no such line', ops: [op('travel.closure', { line: 'Night bus' })], expect: 'not_found' },
        { name: 'only the clock moves travellers', ops: [op('travel.pass', { minutes: 5 })], expect: 'forbidden' },
        { name: 'only the engine takes someone off a trip', ops: [op('travel.leave', { who: 'x1' })], expect: 'forbidden' },
        { name: 'only the engine loses a place', ops: [op('travel.lost', { place: 'x1' })], expect: 'forbidden' },
    ],
};
function lineNamed(s: State110, ref: string): Line | { refuse: Refusal } {
    const f = findOne(s.lines, ref, 'line', 'payload.line');
    return 'refuse' in f ? f : s.lines[f.id]!;
}

// Restricted vehicles require an explicit one-trip grant. Possession of an
// inventory item (including keys) never changes the driver list.
const Access = z.strictObject({ owner: z.string(), guest: z.string().nullable() });
const State120 = State110.extend({ access: z.record(z.string(),Access).optional() });
type State120 = z.infer<typeof State120>;
function guardedTrip(kind:'travel.go'|'travel.start') {
    const command=travel110.commands[kind]!;
    return {...command, plan(c:PlanCtx<State120>,p:GoIn) {
        const result=command.plan(c,p);
        if('refuse' in result) return result;
        const trip=result.events?.find(e=>e.type==='travel.went'||e.type==='travel.under_way')?.data as Trip|Way|undefined;
        if(!trip) return result;
        const rule=c.state.access?.[trip.by];
        if(!rule) return result;
        const vehicle=c.read.select<{owner:string|null}|null>('item','get',trip.by);
        const driver=trip.who[0];
        if(vehicle?.owner!==rule.owner || (driver!==rule.owner && driver!==rule.guest))
            return no('payload.by','The first traveller needs permission to drive this vehicle.');
        if(!rule.guest) return result;
        return {...result,events:[...result.events??[],{type:'travel.access_set',data:{item:trip.by,access:{...rule,guest:null}}}]};
    }};
}
export const travel120:ModuleDef<State120>={
    ...travel110, version:'1.2.0',state:State120,
    commands:{
        ...travel110.commands,
        'travel.go':guardedTrip('travel.go'),
        'travel.start':guardedTrip('travel.start'),
        'travel.access':{
            summary:'Restrict driving to the vehicle owner. Optionally record a guest authorized for the next trip only. Clear removes the restriction.',
            schema:1,permissions:['owner'],payload:z.strictObject({item:Ref,guest:Ref.optional(),clear:z.boolean().optional()}),
            plan:(c:PlanCtx<State120>,p:{item:string;guest?:string;clear?:boolean})=>{
                if(!c.read.has('item')) return no('payload.item','Items are unavailable.');
                const f=c.read.select<{id:string}|{refuse:Refusal}>('item','find',p.item,'payload.item');
                if('refuse' in f) return f;
                const owner=c.read.select<{owner:string|null}>('item','get',f.id).owner;
                const guest=p.guest?findPerson(c.read,p.guest,'payload.guest'):null;
                if(guest && 'refuse' in guest) return guest;
                if(!p.clear&&!owner) return no('payload.item','Set the vehicle owner first.');
                return {events:[{type:'travel.access_set',data:{item:f.id,access:p.clear?null:{owner,guest:guest?.id??null}}}]};
            },
        },
    },
    events:{
        ...travel110.events,
        'travel.access_set':{
            summary:'The vehicle has a new driving permission.',
            data:z.strictObject({item:z.string(),access:Access.nullable()}),
            reduce:(s,d:{item:string;access:z.infer<typeof Access>|null})=>{
                const access={...s.access};
                if(d.access) access[d.item]=d.access; else delete access[d.item];
                return {...s,access};
            },affected:(d:{item:string})=>[d.item],
        },
    },
    migration:{
        summary:'Existing vehicles remain unrestricted. Clear driving restrictions before downgrading.',
        up:(prev:unknown)=>structuredClone(prev),
        down:(cur:unknown)=>{
            const {access,...rest}=structuredClone(cur as State120);
            if(Object.keys(access??{}).length) throw Error('Clear driving restrictions first.');
            return rest;
        },
    },
    examples:[...travel110.examples,
        {name:'owner only',setup:[...two,op('item.create',{name:'Van',owner:'Sam'},2)],ops:[op('travel.access',{item:'Van'})],expect:'ok'},
        {name:'missing vehicle',ops:[op('travel.access',{item:'Unknown'})],expect:'not_found'},
    ],
};
