// Fluid 1.0.0 (P06.2, legacy fluid.set, fluid.release): body fluids with amounts. Each person has a profile per kind
// (typical, low and high millilitres; how fast it refills; whether a fuller bladder means more; how fast it dries),
// set by the campaign or by hand, with research-based amounts for squirt, climax-pee and leak when left out. A release
// takes its amount from the profile (less soon after the last time, more after a while; more with a full bladder)
// unless the story states one, and lands as a mark that keeps the millilitres and dries over time; more on the same
// spot adds up. Follows Continuum Next 0.99.160 (src/state/fluids.js), except that numbers must be numbers.
//
// The amount chosen is the same for the same moment: as v1, from a hash of the person's name made into an id (as v1's
// ids were), the kind and the time, so a campaign brought over from v1 gets the amounts it had.
import { z } from 'zod';
import type { ModuleDef, PlanCtx, Reader } from '@cn2/core';
import { On, Ref, Text, findPerson, no, op, target } from './shared.ts';
import { STAMP, diffMinutes } from './when.ts';

export const FLUID_REFERENCE: Record<string, { typical: number; low: number; high: number; bladder: boolean }> = {
    squirt: { typical: 60, low: 25, high: 150, bladder: true },
    'climax-pee': { typical: 30, low: 10, high: 100, bladder: true },
    leak: { typical: 3, low: 1, high: 10, bladder: true },
};
const KIND = /^[a-z][a-z0-9-]{1,23}$/;
const INSIDE = /\b(inside|in (?:her|his|their) (?:mouth|pussy|ass|throat))\b/i;
const round = (ml: number) => (ml >= 10 ? Math.round(ml) : Math.round(ml * 10) / 10);
/** v1's FNV-1a over the characters of the key, as a number from 0 to 1. */
const rnd = (key: string) => { let h = 2166136261; for (const ch of key) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619) >>> 0; } return h / 2 ** 32; };
const slug = (t: string) => t.toLowerCase().normalize('NFKD').replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-+|-+$/g, '').slice(0, 48) || 'x';

const Profile = z.strictObject({
    kind: z.string().regex(KIND), typical: z.number().min(0.1).max(2000), low: z.number().min(0), high: z.number().max(5000), label: z.string().max(40),
    recoverHours: z.number().min(0.5).max(240).optional(), bladder: z.literal(true).optional(), dryHours: z.number().min(0.1).max(72), dries: z.string().max(40).optional(),
    verb: z.string().max(40).optional(), often: z.string().max(60).optional(), last: z.string().regex(STAMP).nullable(),
});
type Profile = z.infer<typeof Profile>;
const Log = z.strictObject({ at: z.string().regex(STAMP), who: z.string(), kind: z.string(), ml: z.number(), on: On, where: z.string(), stated: z.boolean() });
type Log = z.infer<typeof Log>;
const State = z.strictObject({ profiles: z.record(z.string(), z.record(z.string(), Profile)), log: z.array(Log).max(30) });
type State = z.infer<typeof State>;
type Ctx = PlanCtx<State>;
const nameOf = (read: Reader, id: string) => read.select<{ name: string } | null>('actor', 'get', id)?.name ?? id;

/** What someone would release now: the profile, with time since the last one and the bladder (meter "bladder", 30 if none). */
export function expectedMl(read: Reader, who: string, kind: string, at = read.select<string>('clock', 'at')): number | null {
    const p = read.select<Profile | null>('fluid', 'profile', who, kind);
    if (!p) return null;
    const u = rnd(`${slug(nameOf(read, who))}|${kind}|${at}`);
    let ml = u < 0.5 ? p.low + (p.typical - p.low) * Math.sqrt(u * 2) : p.high - (p.high - p.typical) * Math.sqrt((1 - u) * 2);
    if (p.recoverHours && p.last) {
        const h = Math.max(0, diffMinutes(p.last, at) / 60), r = p.recoverHours;
        ml *= h < r * 0.05 ? 0.55 : h < r * 0.15 ? 0.65 : h < r * 0.4 ? 0.8 : h < r ? 0.9 : h < r * 3 ? 1 : 1.15;
    }
    if (p.bladder) {
        const b = read.has('meter') ? Number(read.select<number | null>('meter', 'value', who, 'bladder') ?? 30) : 30;
        ml *= 0.6 + (0.8 * Math.max(0, Math.min(100, b))) / 100;
    }
    return round(Math.max(0.1, Math.min(p.high * 1.3, ml)));
}
/** Millilitres on a mark, and how much is still wet: it dries over the profile's hours (half as long on skin). */
export function markWet(read: Reader, m: { on: On; drops?: Array<{ at: string; ml: number }>; fluid?: { who: string; kind: string } }, at = read.select<string>('clock', 'at')) {
    if (!m.drops?.length) return null;
    const p = m.fluid ? read.select<Profile | null>('fluid', 'profile', m.fluid.who, m.fluid.kind) : null;
    const dry = (p?.dryHours ?? 3) * (m.on.kind === 'actor' ? 0.5 : 1);
    let total = 0, wet = 0;
    for (const d of m.drops) { total += d.ml; wet += d.ml * Math.max(0, 1 - Math.max(0, diffMinutes(d.at, at) / 60) / dry); }
    return { total: round(total), wet: round(wet) };
}
const Num = (min: number, max: number) => z.number().min(min).max(max);

export const fluid: ModuleDef<State> = {
    id: 'fluid', version: '1.0.0', engine: '^1.0.0',
    summary: 'Body fluids with amounts: each person\'s profile per kind, and releases that land as marks keeping their millilitres.',
    requires: { actor: '^1.0.0', clock: '^2.0.0', mark: '^1.0.0' }, optional: { item: '^2.0.0', place: '^1.2.0', scene: '^1.0.0', meter: '^1.0.0' },
    state: State, initial: { profiles: {}, log: [] },
    commands: {
        'fluid.set': {
            summary: 'Someone\'s profile for one kind (a short id: semen, squirt, leak): typical, low and high ml (standard amounts for squirt, climax-pee and leak), label, recoverHours, bladder, dryHours (3), dries, verb, often. By the campaign or by hand.',
            schema: 1,
            payload: z.strictObject({
                who: Ref, kind: Text(24).min(1), typical: Num(0.1, 2000).optional(), low: z.number().min(0).optional(), high: z.number().max(5000).optional(), label: Text(40).optional(),
                recoverHours: Num(0.5, 240).optional(), bladder: z.boolean().optional(), dryHours: Num(0.1, 72).optional(), dries: Text(40).optional(), verb: Text(40).optional(), often: Text(60).optional(),
            }),
            permissions: ['owner', 'player', 'system'],
            plan: (c: Ctx, p: { who: string; kind: string; typical?: number; low?: number; high?: number; label?: string; recoverHours?: number; bladder?: boolean; dryHours?: number; dries?: string; verb?: string; often?: string }) => {
                const w = findPerson(c.read, p.who, 'payload.who');
                if ('refuse' in w) return w;
                const kind = p.kind.toLowerCase();
                if (!KIND.test(kind)) return no('payload.kind', 'kind is a short id like semen, squirt, leak', 'invalid');
                const ref = FLUID_REFERENCE[kind];
                if (p.typical === undefined && !ref) return no('payload.typical', `typical is needed for "${kind}" (known kinds with standard amounts: ${Object.keys(FLUID_REFERENCE).join(', ')})`, 'invalid');
                const typical = p.typical ?? ref!.typical;
                if (p.low !== undefined && p.low > typical) return no('payload.low', `low must be a number from 0 to ${typical}`, 'invalid');
                if (p.high !== undefined && p.high < typical) return no('payload.high', `high must be a number from ${typical} to 5000`, 'invalid');
                const low = p.low ?? (ref && ref.low <= typical ? ref.low : typical * 0.6);
                const high = p.high ?? (ref && ref.high >= typical ? ref.high : typical * 1.5);
                const prof: Profile = {
                    kind, typical, low, high, label: p.label ?? kind, ...(p.recoverHours !== undefined ? { recoverHours: p.recoverHours } : {}), ...((p.bladder ?? ref?.bladder) ? { bladder: true as const } : {}),
                    dryHours: p.dryHours ?? 3, ...(p.dries ? { dries: p.dries } : {}), ...(p.verb ? { verb: p.verb } : {}), ...(p.often ? { often: p.often } : {}), last: c.state.profiles[w.id]?.[kind]?.last ?? null,
                };
                return { events: [{ type: 'fluid.profiled', data: { who: w.id, profile: prof } }] };
            },
        },
        'fluid.release': {
            summary: 'Someone releases a fluid onto a person, thing or place (where on it). ml only when the story states it; else it comes from their profile.',
            schema: 1, payload: z.strictObject({ who: Ref, kind: Text(24).min(1), on: Ref, where: Text(200).optional(), ml: Num(0.1, 5000).optional(), clearedBy: z.union([Text(40), z.array(Text(40)).max(8)]).optional() }),
            permissions: ['owner', 'player', 'system', 'model'],
            plan: (c: Ctx, p: { who: string; kind: string; on: string; where?: string; ml?: number; clearedBy?: string | string[] }) => {
                const w = findPerson(c.read, p.who, 'payload.who');
                if ('refuse' in w) return w;
                const kind = p.kind.toLowerCase();
                const prof = c.state.profiles[w.id]?.[kind];
                if (!prof) return no('payload.kind', `${nameOf(c.read, w.id)} has no "${kind}" profile`, 'not_found');
                const ml = round(p.ml ?? expectedMl(c.read, w.id, kind)!);
                let where = (p.where ?? '').slice(0, 80);
                let t = target(c.read, p.on);
                if ('refuse' in t) {
                    const room = c.read.has('scene') ? c.read.select<string | null>('scene', 'place') : null;
                    if (!room || t.refuse.code === 'ambiguous' || p.on.length > 60) return t;
                    t = { on: { kind: 'place', id: room } };
                    where = [p.on.trim(), where].filter(Boolean).join(', ');
                }
                const at = c.read.select<string>('clock', 'at');
                return {
                    events: [{ type: 'fluid.released', data: { at, who: w.id, kind, ml, on: t.on, where, stated: p.ml !== undefined } }],
                    proposals: [op('mark.fluid', { on: t.on, what: prof.label, where, ...(p.clearedBy !== undefined ? { clearedBy: (typeof p.clearedBy === 'string' ? [p.clearedBy] : p.clearedBy).slice(0, 8) } : {}), who: w.id, kind, ml, inside: INSIDE.test(where) })],
                };
            },
        },
    },
    events: {
        'fluid.profiled': {
            summary: 'Someone\'s profile for one kind.', data: z.strictObject({ who: z.string(), profile: Profile }),
            reduce: (s, d: { who: string; profile: Profile }) => ({ ...s, profiles: { ...s.profiles, [d.who]: { ...s.profiles[d.who], [d.profile.kind]: d.profile } } }), affected: (d: { who: string }) => [d.who],
        },
        'fluid.released': {
            summary: 'Someone released a fluid: the amount and where it landed.', data: Log,
            reduce: (s, d: Log) => ({ profiles: { ...s.profiles, [d.who]: { ...s.profiles[d.who], [d.kind]: { ...s.profiles[d.who]![d.kind]!, last: d.at } } }, log: [...s.log, d].slice(-30) }),
            affected: (d: Log) => [d.who],
        },
    },
    selectors: {
        profile: (s, who: string, kind: string) => s.profiles[who]?.[kind] ?? null,
        profiles: (s, who: string) => Object.values(s.profiles[who] ?? {}),
        all: s => s.profiles,
        log: s => s.log,
    },
    invariants: s => Object.entries(s.profiles).flatMap(([who, m]) => Object.entries(m).filter(([k, p]) => k !== p.kind || p.low > p.typical || p.high < p.typical).map(([k]) => `${who}'s ${k} profile is out of order`)),
    modelView: s => s.log.slice(-10).map(x => ({ who: x.who, kind: x.kind, ml: x.ml, at: x.at })), modelFields: ['who', 'kind', 'ml', 'at'],
    examples: [
        { name: 'a standard squirt profile', setup: [op('actor.create', { name: 'Robin' })], ops: [op('fluid.set', { who: 'Robin', kind: 'squirt' })], expect: 'ok' },
        { name: 'an unknown kind needs its amount', setup: [op('actor.create', { name: 'Robin' })], ops: [op('fluid.set', { who: 'Robin', kind: 'sweat' })], expect: 'invalid' },
        { name: 'profiles are the campaign\'s', role: 'model', setup: [op('actor.create', { name: 'Robin' })], ops: [op('fluid.set', { who: 'Robin', kind: 'squirt' })], expect: 'forbidden' },
        { name: 'onto Sam', setup: [op('actor.create', { name: 'Robin' }), op('actor.create', { name: 'Sam' }), op('fluid.set', { who: 'Robin', kind: 'squirt' })], ops: [op('fluid.release', { who: 'Robin', kind: 'squirt', on: 'Sam', where: 'thighs' })], expect: 'ok' },
        { name: 'no such profile', setup: [op('actor.create', { name: 'Robin' })], ops: [op('fluid.release', { who: 'Robin', kind: 'squirt', on: 'Robin' })], expect: 'not_found' },
    ],
};
