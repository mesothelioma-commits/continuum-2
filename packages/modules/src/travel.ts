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
import { z } from 'zod';
import type { ModuleDef, Operation, PlanCtx, Reader, Refusal } from '@cn2/core';
import { Ref, findPerson, no, op } from './shared.ts';
import { STAMP, toMs } from './when.ts';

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
            plan: (c: Ctx, p: { who: string | string[]; to: string; by?: string; miles?: number; payFrom?: string }) => {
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
                const est = estimate(r, m, from, to, by, prof);
                const miles = p.miles != null ? clampN(p.miles, 0, 3000) : est?.miles ?? (m.local ?? 1.2);
                const out: Operation[] = [];
                if (vehicle && prof) {
                    const need = prof.economy ? round(miles / (miles > 8 ? prof.economy.highway : prof.economy.city), 2) : 0;
                    out.push(op('gear.drive', { item: vehicle.id, miles, ...(prof.fuelStat ? { fuel: need } : {}), why: `${now}|${slug(placeOf(r, to)!.name)}` }));
                    const dp = placeOf(r, to)!;
                    const lot = r.select<PlaceRec[]>('place', 'all').find(x => x.sort === 'parking' && (x.parent === to || (x.parent && x.parent === dp.parent)));
                    out.push(op('item.move', { item: vehicle.id, to: { kind: 'place', ref: lot?.id ?? to } }));
                }
                for (const who of people) out.push(op('place.move', { actor: who, to }));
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
                    out.push(op('money.pay', { account: a.id, cents: -Math.round(est.cost * (by === 'rideshare' ? 1 : people.length)), memo }));
                }
                const trip: Trip = { at: now, who: people, from, to, by: vehicle ? vehicle.id : by, miles, minutes: est?.minutes ?? null };
                return { events: [{ type: 'travel.went', data: trip }], proposals: out };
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
