// Encounter 1.0.0 (P06.4, legacy encounter.config, encounter.end, encounterPass): chance encounters at venues. The
// campaign (or a hand) says where (kinds of place, or places), how likely per visit, who has to be there with the
// player, the stranger's gender and ages (21 or older), whom she is drawn to and from how many minutes in, and the
// pools a stranger is built from (first and last names, looks, styles, manners, reasons, jobs, interests, limits).
// After each turn (encounter.pass, the engine's) the player's visit is tracked; at a matching venue that is not
// closed, with everyone needed there, one roll per visit decides whether someone interested is there: the same visit
// always meets the same person, and nobody can reroll by retrying. She becomes a resident of the world (so she can be
// met again). What happens is the story's; an encounter ends when the player leaves (with her, or without), or by
// hand. Follows Continuum Next 0.99.160 (src/state/encounters.js), except that the engine gives the ids; a visit's
// key names the venue as v1 made place ids, so both engines roll alike for places with unique names.
import { z } from 'zod';
import type { ModuleDef, Operation, PlanCtx, Reader, Refusal } from '@cn2/core';
import { Ref, findPerson, no, op } from './shared.ts';
import { STAMP, diffMinutes, hash as hash36 } from './when.ts';

const POOLS = ['first', 'last', 'looks', 'styles', 'manners', 'reasons', 'jobs', 'interests', 'limits'] as const;
const Pool = z.strictObject(Object.fromEntries(POOLS.map(k => [k, z.array(z.string()).max(200)])) as Record<typeof POOLS[number], z.ZodArray<z.ZodString>>);
const Def = z.strictObject({
    id: z.string(), kinds: z.array(z.string()), places: z.array(z.string()), chance: z.number().min(0).max(1), needs: z.array(z.string()), gender: z.string(), ages: z.tuple([z.number(), z.number()]),
    drawnTo: z.array(z.strictObject({ who: z.string(), from: z.number() })), interestsPick: z.number(), limitsPick: z.number(), note: z.string(), pool: Pool,
});
type Def = z.infer<typeof Def>;
const STATUS = ['none', 'open', 'ended', 'with-them', 'parted'] as const;
const Stranger = { who: z.string(), name: z.string(), age: z.number(), look: z.string(), style: z.string(), manner: z.string(), reason: z.string(), job: z.string(), interests: z.array(z.string()), limits: z.array(z.string()) };
const Enc = z.strictObject({ id: z.string(), key: z.string(), def: z.string(), place: z.string(), at: z.string().regex(STAMP), status: z.enum(STATUS), ended: z.string().regex(STAMP).optional(), ...Object.fromEntries(Object.entries(Stranger).map(([k, v]) => [k, v.optional()])) as { [K in keyof typeof Stranger]: z.ZodOptional<typeof Stranger[K]> } });
type Enc = z.infer<typeof Enc>;
const State = z.strictObject({ defs: z.record(z.string(), Def), encounters: z.record(z.string(), Enc), visit: z.strictObject({ place: z.string(), since: z.string().regex(STAMP) }).nullable() });
type State = z.infer<typeof State>;
type Ctx = PlanCtx<State>;
type PlaceRec = { id: string; name: string; parent: string | null; sort: string };

const hash = (key: string) => parseInt(hash36(key).slice(-8), 36);
const num = (v: unknown, lo: number, hi: number, d: number) => { const n = Number(v); return Number.isFinite(n) ? Math.max(lo, Math.min(hi, n)) : d; };
const text = (v: unknown, max: number) => String(v ?? '').trim().slice(0, max);
const slug = (t: string) => t.toLowerCase().normalize('NFKD').replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-+|-+$/g, '').slice(0, 48) || 'x';
const nowOf = (r: Reader) => r.select<string>('clock', 'at');
const placeOf = (r: Reader, id: string | null) => (id ? r.select<PlaceRec | null>('place', 'get', id) : null);
const pick = (list: string[], key: string) => (list.length ? list[hash(key) % list.length]! : '');
function pickSome(list: string[], n: number, key: string) {
    const out: string[] = [];
    for (let i = 0; out.length < Math.min(n, list.length) && i < 50; i++) { const x = pick(list, `${key}|${i}`); if (!out.includes(x)) out.push(x); }
    return out;
}
/** The place (or one it sits in) where the encounter can happen, if it is not closed now. */
function venueFor(r: Reader, def: Def, placeId: string) {
    for (let id: string | null = placeId, depth = 0; id && depth < 6; id = placeOf(r, id)?.parent ?? null, depth++) {
        const p = placeOf(r, id);
        if (!p) break;
        if (def.places.includes(id) || def.kinds.includes(p.sort.toLowerCase())) {
            const st = r.has('hours') ? r.select<{ open: boolean | null } | null>('hours', 'status', id, nowOf(r)) : null;
            return st && st.open === false ? null : id;
        }
    }
    return null;
}
/** A stranger, built from the pools: the same inputs always give the same person. */
function makeStranger(r: Reader, def: Def, key: string) {
    const taken = new Set([...r.select<Array<{ name: string }>>('resident', 'all'), ...r.select<Array<{ name: string }>>('actor', 'all')].map(x => x.name.toLowerCase()));
    let name = '';
    for (let i = 0; i < 40 && (!name || taken.has(name.toLowerCase())); i++) name = [pick(def.pool.first, `${key}|first|${i}`), pick(def.pool.last, `${key}|last|${i}`)].filter(Boolean).join(' ');
    if (taken.has(name.toLowerCase())) name = `${name} ${String.fromCharCode(65 + (hash(key) % 26))}.`;
    const span = def.ages[1] - def.ages[0] + 1;
    return {
        name, age: def.ages[0] + (hash(`${key}|age`) % span), look: pick(def.pool.looks, `${key}|look`), style: pick(def.pool.styles, `${key}|style`), manner: pick(def.pool.manners, `${key}|manner`),
        reason: pick(def.pool.reasons, `${key}|reason`), job: pick(def.pool.jobs, `${key}|job`), interests: pickSome(def.pool.interests, def.interestsPick, `${key}|int`), limits: pickSome(def.pool.limits, def.limitsPick, `${key}|lim`),
    };
}

type ConfigIn = { id?: string; off?: boolean; pool?: Partial<Record<typeof POOLS[number], string | string[]>>; places?: string | string[]; kinds?: string | string[]; ages?: number[]; chance?: number; needs?: string | string[]; gender?: string; drawnTo?: Array<{ who: string; from?: number }>; interestsPick?: number; limitsPick?: number; note?: string };
const Words = z.union([z.string().max(4000), z.array(z.string().max(4000)).max(1000)]);

export const encounter: ModuleDef<State> = {
    id: 'encounter', version: '1.0.0', engine: '^1.0.0',
    summary: 'Chance encounters at venues: one settled roll per visit; the stranger becomes a resident; it ends when the player leaves.',
    requires: { actor: '^1.0.0', clock: '^2.0.0', place: '^1.2.0', scene: '^1.0.0', resident: '^1.0.0' }, optional: { hours: '^1.0.0' },
    state: State, initial: { defs: {}, encounters: {}, visit: null },
    commands: {
        'encounter.config': {
            summary: 'An encounter (id, "encounter" if not said; off: true removes it): kinds of place or places, chance per visit (0–1), needs (who must be there with the player), gender, ages [min, max] (21 or older), drawnTo ([{who, from: minutes}]), interestsPick, limitsPick, note, pool (first, last, looks, styles, manners, reasons, jobs, interests, limits). By the campaign or by hand.',
            schema: 1,
            payload: z.strictObject({
                id: z.string().max(400).optional(), off: z.boolean().optional(), pool: z.strictObject(Object.fromEntries(POOLS.map(k => [k, Words.optional()]))).optional(),
                places: Words.optional(), kinds: Words.optional(), ages: z.array(z.number()).max(2).optional(), chance: z.number().optional(), needs: Words.optional(), gender: z.string().max(400).optional(),
                drawnTo: z.array(z.strictObject({ who: Ref, from: z.number().optional() })).max(20).optional(), interestsPick: z.number().optional(), limitsPick: z.number().optional(), note: z.string().max(4000).optional(),
            }),
            permissions: ['owner', 'player', 'system'],
            plan: (c: Ctx, p: ConfigIn) => {
                const id = text(p.id, 40) || 'encounter';
                if (p.off) return c.state.defs[id] ? { events: [{ type: 'encounter.defined', data: { id, def: null } }] } : {};
                const pool = Object.fromEntries(POOLS.map(k => [k, ([] as string[]).concat(p.pool?.[k] ?? []).map(x => text(x, 200)).filter(Boolean).slice(0, 200)])) as Def['pool'];
                if (!pool.first.length) return no('payload.pool.first', 'pool.first needs at least one name');
                const places: string[] = [];
                for (const ref of ([] as string[]).concat(p.places ?? [])) { const f = c.read.select<{ id: string } | { refuse: Refusal }>('place', 'find', ref, 'payload.places'); if ('refuse' in f) return f; places.push(f.id); }
                const kinds = ([] as string[]).concat(p.kinds ?? []).map(k => text(k, 30).toLowerCase()).filter(Boolean);
                if (!places.length && !kinds.length) return no('payload', 'Say where: kinds (bar, club…) or places');
                const ages = p.ages ?? [21, 35];
                if (!(ages[0]! >= 21) || !(ages[1]! >= ages[0]!) || ages[1]! > 90) return no('payload.ages', 'ages must be [min, max] with min at least 21');
                const needs: string[] = [];
                for (const n of ([] as string[]).concat(p.needs ?? [])) { const f = findPerson(c.read, n, 'payload.needs'); if ('refuse' in f) return f; needs.push(f.id); }
                const drawnTo: Def['drawnTo'] = [];
                for (const d of p.drawnTo ?? []) { const f = findPerson(c.read, d.who, 'payload.drawnTo'); if ('refuse' in f) return f; drawnTo.push({ who: f.id, from: Math.round(num(d.from, 0, 24 * 60, 0)) }); }
                const def: Def = {
                    id, kinds, places, chance: num(p.chance, 0, 1, 0.25), needs, gender: text(p.gender, 20) || 'woman', ages: [Math.round(ages[0]!), Math.round(ages[1]!)],
                    drawnTo: drawnTo.sort((a, b) => a.from - b.from), interestsPick: Math.round(num(p.interestsPick, 1, 8, 4)), limitsPick: Math.round(num(p.limitsPick, 0, 4, 1)), note: text(p.note, 800), pool,
                };
                return { events: [{ type: 'encounter.defined', data: { id, def } }] };
            },
        },
        'encounter.end': {
            summary: 'End an encounter going on (who: hers, if several): she leaves, or the night is over. By hand; otherwise it ends when the player leaves.',
            schema: 1, payload: z.strictObject({ who: z.string().max(400).optional() }), permissions: ['owner', 'player', 'system'],
            plan: (c: Ctx, p: { who?: string }) => {
                const e = Object.values(c.state.encounters).find(x => x.status === 'open' && (!p.who || x.who!.toLowerCase() === p.who.toLowerCase()));
                if (!e) return no('payload.who', 'No encounter is going on', 'not_found');
                return { events: [{ type: 'encounter.changed', data: { ...e, status: 'ended', ended: nowOf(c.read) } }] };
            },
        },
        'encounter.pass': {
            summary: 'After a turn: track the player\'s visit; at a matching venue, roll once for this visit (a stranger becomes a resident); end an encounter when the player leaves (the engine).',
            schema: 1, payload: z.strictObject({}), permissions: ['system'],
            plan: (c: Ctx) => {
                const r = c.read, defs = Object.values(c.state.defs);
                if (!defs.length) return {};
                const pid = r.select<string | null>('scene', 'player');
                const here = pid ? r.select<string | null>('place', 'placeOf', pid) : null;
                if (!here) return {};
                const now = nowOf(r), events: Array<{ type: string; data: unknown }> = [], proposals: Operation[] = [];
                const visit = c.state.visit?.place === here ? c.state.visit : { place: here, since: now };
                if (visit !== c.state.visit) events.push({ type: 'encounter.visited', data: visit });
                const actors = r.select<Array<{ id: string; name: string }>>('actor', 'all');
                const known = Object.values(c.state.encounters);
                for (const e of known) {
                    if (e.status !== 'open') continue;
                    const withThem = actors.find(a => a.name.toLowerCase() === e.who!.toLowerCase());
                    const stillThere = defs.some(d => d.id === e.def && venueFor(r, d, here) === e.place);
                    const there = !!withThem && r.select<string | null>('place', 'placeOf', withThem.id) === here;
                    if (there && !stillThere) events.push({ type: 'encounter.changed', data: { ...e, status: 'with-them', ended: now } });
                    else if (!stillThere && !there) events.push({ type: 'encounter.changed', data: { ...e, status: 'parted', ended: now } });
                }
                const added: string[] = [];
                for (const def of defs) {
                    const venue = venueFor(r, def, here);
                    if (!venue) continue;
                    const key = `${def.id}|${slug(placeOf(r, venue)!.name)}|${visit.since}`;
                    if (known.some(e => e.key === key)) continue;
                    if (def.needs.some(id => r.select<string | null>('place', 'placeOf', id) !== here)) continue;
                    const roll = (hash(`${key}|roll`) % 10000) / 10000;
                    const base = { id: c.newId(), key, def: def.id, place: venue, at: now };
                    if (roll >= def.chance) { events.push({ type: 'encounter.changed', data: { ...base, status: 'none' } }); continue; }
                    const x = makeStranger(r, def, key);
                    if (!x.name || added.includes(x.name.toLowerCase())) { events.push({ type: 'encounter.changed', data: { ...base, status: 'none' } }); continue; }
                    added.push(x.name.toLowerCase());
                    proposals.push(op('resident.add', { name: x.name, age: x.age, look: [x.look, x.style].filter(Boolean).join('; '), manner: x.manner, job: x.job, about: `Met by chance at ${placeOf(r, venue)!.name}. ${x.reason}`.trim() }));
                    events.push({ type: 'encounter.changed', data: { ...base, status: 'open', who: x.name, ...x } });
                }
                return { events, proposals };
            },
        },
    },
    events: {
        'encounter.defined': {
            summary: 'An encounter is as given (null: removed).', data: z.strictObject({ id: z.string(), def: Def.nullable() }),
            reduce: (s, d: { id: string; def: Def | null }) => { const defs = { ...s.defs }; if (d.def) defs[d.id] = d.def; else delete defs[d.id]; return { ...s, defs }; },
        },
        'encounter.visited': { summary: 'The player\'s visit to a place began.', data: z.strictObject({ place: z.string(), since: z.string().regex(STAMP) }), reduce: (s, d: { place: string; since: string }) => ({ ...s, visit: d }) },
        'encounter.changed': { summary: 'An encounter (or a visit\'s roll that found nobody) is as given.', data: Enc, reduce: (s, d: Enc) => ({ ...s, encounters: { ...s.encounters, [d.id]: d } }) },
    },
    selectors: {
        state: s => s,
        open: s => Object.values(s.encounters).filter(e => e.status === 'open'),
        /** Minutes since an encounter began: who she is drawn to now is the drawnTo stages reached. */
        since: (s, id: string, now: string) => (s.encounters[id] ? Math.max(0, diffMinutes(s.encounters[id]!.at, now)) : null),
    },
    modelView: () => ({}), modelFields: [],
    examples: (() => {
        const bar = [op('place.create', { name: 'Blue Bar', sort: 'bar' }, 2)];
        const pool = { first: ['Mara', 'Lena'], last: ['Holt'], looks: ['tall'], reasons: ['out with a friend'] };
        return [
            { name: 'someone at a bar, one night in four', setup: bar, ops: [op('encounter.config', { kinds: ['bar'], chance: 0.25, pool })], expect: 'ok' as const },
            { name: 'a stranger needs a name', setup: bar, ops: [op('encounter.config', { kinds: ['bar'], pool: { last: ['Holt'] } })], expect: 'refused' as const },
            { name: 'the story does not set encounters up', role: 'model' as const, ops: [op('encounter.config', { kinds: ['bar'], pool })], expect: 'forbidden' as const },
            { name: 'nothing going on to end', ops: [op('encounter.end', {})], expect: 'not_found' as const },
            { name: 'only the engine rolls', ops: [op('encounter.pass', {})], expect: 'forbidden' as const },
        ];
    })(),
};
