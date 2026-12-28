// Trait 1.0.0 (P06.4, legacy trait.set, trait.remove, trait.core, trait.rules, trait.evidence, drive.set, drive.shift):
// who someone is, as it changes slowly.
// - Traits: small facts about a person in groups ("Body: freckles", "Likes: green tea"), shared or private, with words
//   that bring them up and the body area where one shows (set by the campaign or by hand).
// - Personality: core traits (set by the world or by hand; evidence against one waits for review, it never changes
//   it), and learned habits and opinions that move one step (-3 to 3) only after enough evidence in the same direction
//   on separate days within a window (three pieces on two days within thirty days, unless the world says otherwise).
// - Drives: what pulls at someone (0–100), growing or fading with time toward a floor, fed or stirred up by what
//   happens (the story moves one at most 50 at a time).
// Follows Continuum Next 0.99.160 (src/state/body.js trait.*, src/state/goals.js trait.core/rules/evidence,
// src/state/bonds.js drive.*, growDrives).
import { z } from 'zod';
import type { ModuleDef, PlanCtx, Reader } from '@cn2/core';
import { Ref, findNamed, findPerson, no, op } from './shared.ts';
import { STAMP, diffMinutes } from './when.ts';
/** Body areas a trait can show on (as clothing's). */
const ZONES = ['head', 'chest', 'waist', 'hips', 'back', 'arms', 'hands', 'legs', 'feet'] as const;

const Trait = z.strictObject({ value: z.string().max(200), shared: z.boolean(), keys: z.array(z.string().max(200)).max(30).optional(), zone: z.enum(ZONES).optional() });
type Trait = z.infer<typeof Trait>;
const Evidence = z.strictObject({ at: z.string().regex(STAMP), dir: z.union([z.literal(1), z.literal(-1)]), why: z.string().max(200) });
const Learned = z.strictObject({ level: z.number().int().min(-3).max(3), evidence: z.array(Evidence).max(20), history: z.array(z.strictObject({ at: z.string().regex(STAMP), from: z.number(), to: z.number(), why: z.string(), reversal: z.literal(true).optional() })).max(100) });
type Learned = z.infer<typeof Learned>;
const Review = z.strictObject({ trait: z.string(), dir: z.union([z.literal(1), z.literal(-1)]), why: z.string(), at: z.string().regex(STAMP), n: z.number().int().min(1) });
const Dev = z.strictObject({ core: z.record(z.string(), z.string().max(160)), learned: z.record(z.string(), Learned), review: z.array(Review).max(100) });
type Dev = z.infer<typeof Dev>;
const Drive = z.strictObject({ id: z.string(), name: z.string().max(60), level: z.number().min(0).max(100), grow: z.number().min(-20).max(20), act: z.string().max(200), floor: z.number().min(0).max(100), why: z.string().max(200).optional() });
type Drive = z.infer<typeof Drive>;
export const TRAIT_DEFAULTS = { threshold: 3, days: 2, window: 30 };
const Rules = z.strictObject({ threshold: z.number().int().min(1).max(365), days: z.number().int().min(1).max(365), window: z.number().int().min(1).max(365) });
const State = z.strictObject({
    traits: z.record(z.string(), z.record(z.string(), z.record(z.string(), Trait))), dev: z.record(z.string(), Dev), rules: Rules.nullable(),
    drives: z.record(z.string(), z.record(z.string(), Drive)),
});
type State = z.infer<typeof State>;
type Ctx = PlanCtx<State>;
const nowOf = (r: Reader) => r.select<string>('clock', 'at');
const clamp = (v: number) => Math.max(0, Math.min(100, Math.round((Number(v) || 0) * 10) / 10));
const blankDev = (): Dev => ({ core: {}, learned: {}, review: [] });
const driveId = (v: string) => v.trim().toLowerCase().replace(/\s+/g, '-');
const HAND = ['owner', 'player', 'system'] as const;
const ANY = [...HAND, 'model'] as const;

export const trait: ModuleDef<State> = {
    id: 'trait', version: '1.0.0', engine: '^1.0.0',
    summary: 'Who someone is, as it changes slowly: traits in groups, core and learned personality, and drives.',
    requires: { actor: '^1.0.0', clock: '^2.0.0' },
    state: State, initial: { traits: {}, dev: {}, rules: null, drives: {} },
    commands: {
        'trait.set': {
            summary: 'A trait in a group (Traits if not said): its value, whether others know it (shared), words that bring it up, and the body area where it shows (zone: by the campaign or by hand).',
            schema: 1, payload: z.strictObject({ who: Ref, group: z.string().max(400).optional(), name: z.string().max(400), value: z.string().max(4000), keys: z.union([z.string(), z.array(z.string())]).optional(), zone: z.string().max(40).optional(), shared: z.boolean().optional() }),
            permissions: [...ANY],
            plan: (c: Ctx, p: { who: string; group?: string; name: string; value: string; keys?: string | string[]; zone?: string; shared?: boolean }) => {
                const w = findPerson(c.read, p.who, 'payload.who');
                if ('refuse' in w) return w;
                const group = (p.group ?? 'Traits').trim().slice(0, 40), name = p.name.trim().slice(0, 60), value = p.value.trim().slice(0, 200);
                const was = c.state.traits[w.id]?.[group]?.[name];
                const keys = p.keys !== undefined ? ([] as string[]).concat(p.keys).map(k => k.trim().toLowerCase()).filter(Boolean).slice(0, 30) : (was?.keys ?? []);
                let zone = was?.zone as string | undefined;
                if (p.zone !== undefined) {
                    if (c.role === 'model') return no('payload.zone', 'Where a trait shows on the body is set by the campaign or by hand');
                    zone = p.zone || undefined;
                    if (zone && !(ZONES as readonly string[]).includes(zone)) return no('payload.zone', `zone must be one of: ${ZONES.join(', ')}`);
                }
                const t: Trait = { value, shared: p.shared ?? was?.shared ?? false, ...(keys.length ? { keys } : {}), ...(zone ? { zone: zone as Trait['zone'] } : {}) };
                return { events: [{ type: 'trait.set', data: { who: w.id, group, name, trait: t } }] };
            },
        },
        'trait.remove': {
            summary: 'Take a trait out of its group.',
            schema: 1, payload: z.strictObject({ who: Ref, group: z.string().max(400), name: z.string().max(400) }), permissions: [...HAND],
            plan: (c: Ctx, p: { who: string; group: string; name: string }) => {
                const w = findPerson(c.read, p.who, 'payload.who');
                if ('refuse' in w) return w;
                if (!c.state.traits[w.id]?.[p.group] || !Object.hasOwn(c.state.traits[w.id]![p.group]!, p.name)) return no('payload.name', `No trait "${p.name}" in ${p.group}`, 'not_found');
                return { events: [{ type: 'trait.set', data: { who: w.id, group: p.group, name: p.name, trait: null } }] };
            },
        },
        'trait.core': {
            summary: 'A core trait (changed later only through review): its words, or remove: true. By the world or by hand.',
            schema: 1, payload: z.strictObject({ who: Ref, trait: z.string().max(400), text: z.string().max(4000).optional(), remove: z.boolean().optional() }), permissions: [...HAND],
            plan: (c: Ctx, p: { who: string; trait: string; text?: string; remove?: boolean }) => {
                const w = findPerson(c.read, p.who, 'payload.who');
                if ('refuse' in w) return w;
                const name = p.trait.trim().slice(0, 40).toLowerCase();
                if (!name) return no('payload.trait', 'trait is required');
                const d = structuredClone(c.state.dev[w.id] ?? blankDev());
                if (p.remove) delete d.core[name]; else d.core[name] = (p.text ?? '').trim().slice(0, 160);
                d.review = d.review.filter(r => r.trait !== name);
                return { events: [{ type: 'trait.developed', data: { who: w.id, dev: d } }] };
            },
        },
        'trait.rules': {
            summary: 'How much evidence a lasting change takes: threshold pieces, on days separate days, within window days (1–365 each). By the world or by hand.',
            schema: 1, payload: z.strictObject({ threshold: z.number().optional(), days: z.number().optional(), window: z.number().optional() }), permissions: [...HAND],
            plan: (c: Ctx, p: { threshold?: number; days?: number; window?: number }) => {
                const r = { ...TRAIT_DEFAULTS, ...(c.state.rules ?? {}) };
                for (const k of ['threshold', 'days', 'window'] as const) if (p[k] != null) r[k] = Math.max(1, Math.min(365, Math.round(p[k]!) || TRAIT_DEFAULTS[k]));
                return { events: [{ type: 'trait.rulesSet', data: r }] };
            },
        },
        'trait.evidence': {
            summary: 'Someone acted more (dir 1) or less (dir -1) a certain way. A learned trait moves after enough of it; a core trait waits for review.',
            schema: 1, payload: z.strictObject({ who: Ref, trait: z.string().max(400), dir: z.number().optional(), why: z.string().max(4000).optional() }), permissions: [...ANY],
            plan: (c: Ctx, p: { who: string; trait: string; dir?: number; why?: string }) => {
                const w = findPerson(c.read, p.who, 'payload.who');
                if ('refuse' in w) return w;
                const name = p.trait.trim().slice(0, 40).toLowerCase();
                if (!name) return no('payload.trait', 'trait is required');
                const dir = (p.dir ?? 1) < 0 ? -1 : 1, why = (p.why ?? '').trim().slice(0, 200), now = nowOf(c.read);
                const rules = { ...TRAIT_DEFAULTS, ...(c.state.rules ?? {}) };
                const d = structuredClone(c.state.dev[w.id] ?? blankDev());
                if (Object.hasOwn(d.core, name)) {
                    const r = d.review.find(x => x.trait === name && x.dir === dir);
                    if (r) r.n++; else d.review.push({ trait: name, dir, why, at: now, n: 1 });
                } else {
                    const L: Learned = d.learned[name] ??= { level: 0, evidence: [], history: [] };
                    L.evidence.push({ at: now, dir, why });
                    L.evidence = L.evidence.filter(e => diffMinutes(e.at, now) <= rules.window * 1440).slice(-20);
                    const same = L.evidence.filter(e => e.dir === dir);
                    if (same.length >= rules.threshold && new Set(same.map(e => e.at.slice(0, 10))).size >= rules.days) {
                        const from = L.level;
                        L.level = Math.max(-3, Math.min(3, L.level + dir));
                        if (L.level !== from) {
                            const last = L.history.at(-1);
                            L.history.push({ at: now, from, to: L.level, why: why || 'repeated evidence', ...(last && Math.sign(last.to - last.from) !== dir ? { reversal: true as const } : {}) });
                        }
                        L.evidence = L.evidence.filter(e => e.dir !== dir);
                    }
                }
                return { events: [{ type: 'trait.developed', data: { who: w.id, dev: d } }] };
            },
        },
        'trait.drive': {
            summary: 'A drive (what pulls at someone): its name, level (0–100, 30 if new), how much it grows an hour (-20–20), the floor it never falls below, and what they do about it. remove: true takes it out. By the campaign or by hand.',
            schema: 1,
            payload: z.strictObject({ who: Ref, drive: z.string().max(200).optional(), name: z.string().max(200).optional(), remove: z.boolean().optional(), level: z.number().optional(), grow: z.number().optional(), floor: z.number().optional(), act: z.string().max(4000).optional() }),
            permissions: [...HAND],
            plan: (c: Ctx, p: { who: string; drive?: string; name?: string; remove?: boolean; level?: number; grow?: number; floor?: number; act?: string }) => {
                const w = findPerson(c.read, p.who, 'payload.who');
                if ('refuse' in w) return w;
                const id = driveId(p.drive ?? p.name ?? '');
                if (!id) return no('payload.drive', 'Missing drive');
                if (p.remove) return c.state.drives[w.id]?.[id] ? { events: [{ type: 'trait.driveSet', data: { who: w.id, id, drive: null } }] } : {};
                const d: Drive = { ...(c.state.drives[w.id]?.[id] ?? { id, name: id.replace(/-/g, ' '), level: 30, grow: 0, act: '', floor: 0 }) };
                if (p.name) d.name = p.name.slice(0, 60);
                if (p.level !== undefined) d.level = clamp(p.level);
                if (p.grow !== undefined) d.grow = Math.max(-20, Math.min(20, Number(p.grow) || 0));
                if (p.floor !== undefined) d.floor = clamp(p.floor);
                if (p.act !== undefined) d.act = p.act.slice(0, 200);
                return { events: [{ type: 'trait.driveSet', data: { who: w.id, id, drive: d } }] };
            },
        },
        'trait.shift': {
            summary: 'A drive is fed (negative delta) or stirred up (positive) by what happened, never below its floor; the story moves one at most 50 at a time.',
            schema: 1, payload: z.strictObject({ who: Ref, drive: z.string().max(200), delta: z.number(), why: z.string().max(4000).optional() }), permissions: [...ANY],
            plan: (c: Ctx, p: { who: string; drive: string; delta: number; why?: string }) => {
                const w = findNamed(c.read, p.who, 'payload.who');
                if ('refuse' in w) return w;
                const d = c.state.drives[w.id]?.[driveId(p.drive)];
                if (!d) return no('payload.drive', `${w.name.split(' ')[0]} has no drive "${p.drive}"`, 'not_found');
                if (!Number.isFinite(p.delta) || p.delta === 0) return no('payload.delta', 'Missing delta');
                if (c.role === 'model' && Math.abs(p.delta) > 50) return no('payload.delta', 'A drive moves at most 50 at a time');
                return { events: [{ type: 'trait.driveSet', data: { who: w.id, id: d.id, drive: { ...d, level: Math.max(d.floor, clamp(d.level + p.delta)), ...(p.why ? { why: p.why.slice(0, 200) } : {}) } } }] };
            },
        },
        'trait.pass': {
            summary: 'Time passes: drives grow or fade toward their limits (the engine, when the clock moves).',
            schema: 1, payload: z.strictObject({ minutes: z.number().int().min(1) }), permissions: ['system'],
            plan: (c: Ctx, p: { minutes: number }) => {
                const events = [];
                for (const [who, all] of Object.entries(c.state.drives)) for (const d of Object.values(all)) {
                    if (!d.grow) continue;
                    const level = Math.max(d.floor, clamp(d.level + d.grow * p.minutes / 60));
                    if (level !== d.level) events.push({ type: 'trait.driveSet', data: { who, id: d.id, drive: { ...d, level } } });
                }
                return { events };
            },
        },
    },
    events: {
        'trait.set': {
            summary: 'A trait is as given (null: taken out).', data: z.strictObject({ who: z.string(), group: z.string(), name: z.string(), trait: Trait.nullable() }),
            reduce: (s, d: { who: string; group: string; name: string; trait: Trait | null }) => {
                const mine = { ...(s.traits[d.who] ?? {}) }, g = { ...(mine[d.group] ?? {}) };
                if (d.trait) g[d.name] = d.trait; else delete g[d.name];
                if (Object.keys(g).length) mine[d.group] = g; else delete mine[d.group];
                const traits = { ...s.traits };
                if (Object.keys(mine).length) traits[d.who] = mine; else delete traits[d.who];
                return { ...s, traits };
            },
            affected: (d: { who: string }) => [d.who],
        },
        'trait.developed': { summary: 'Someone\'s personality is as given.', data: z.strictObject({ who: z.string(), dev: Dev }), reduce: (s, d: { who: string; dev: Dev }) => ({ ...s, dev: { ...s.dev, [d.who]: d.dev } }), affected: (d: { who: string }) => [d.who] },
        'trait.rulesSet': { summary: 'How much evidence a lasting change takes.', data: Rules, reduce: (s, d: z.infer<typeof Rules>) => ({ ...s, rules: d }) },
        'trait.driveSet': {
            summary: 'A drive is as given (null: taken out).', data: z.strictObject({ who: z.string(), id: z.string(), drive: Drive.nullable() }),
            reduce: (s, d: { who: string; id: string; drive: Drive | null }) => {
                const all = { ...(s.drives[d.who] ?? {}) };
                if (d.drive) all[d.id] = d.drive; else delete all[d.id];
                return { ...s, drives: { ...s.drives, [d.who]: all } };
            },
            affected: (d: { who: string }) => [d.who],
        },
    },
    selectors: { state: s => s, traitsOf: (s, who: string) => s.traits[who] ?? {}, drivesOf: (s, who: string) => Object.values(s.drives[who] ?? {}) },
    hooks: [{ on: 'clock.advanced', summary: 'Drives grow or fade with time.', react: (c, d: { minutes: number }) => (Object.values(c.read.select<State>('trait', 'state').drives).some(a => Object.values(a).some(x => x.grow)) ? [op('trait.pass', { minutes: d.minutes })] : []) },
        { on: 'clock.set', summary: 'Drives grow or fade with time.', react: (c, d: { minute: number; from: number }) => (d.minute > d.from && Object.values(c.read.select<State>('trait', 'state').drives).some(a => Object.values(a).some(x => x.grow)) ? [op('trait.pass', { minutes: d.minute - d.from })] : []) }],
    invariants: (s, read) => [...new Set([...Object.keys(s.traits), ...Object.keys(s.dev), ...Object.keys(s.drives)])].filter(k => !read.select<boolean>('actor', 'exists', k)).map(k => `traits for unknown actor ${k}`),
    modelView: () => ({}), modelFields: [],
    examples: (() => {
        const robin = [op('actor.create', { name: 'Robin' })];
        return [
            { name: 'Robin likes green tea', role: 'model' as const, setup: robin, ops: [op('trait.set', { who: 'Robin', group: 'Likes', name: 'tea', value: 'green tea, no sugar', keys: ['tea'] })], expect: 'ok' as const },
            { name: 'where a trait shows is not the story\'s', role: 'model' as const, setup: robin, ops: [op('trait.set', { who: 'Robin', group: 'Body', name: 'tattoo', value: 'a swallow', zone: 'back' })], expect: 'refused' as const },
            { name: 'no such trait', setup: robin, ops: [op('trait.remove', { who: 'Robin', group: 'Likes', name: 'tea' })], expect: 'not_found' as const },
            { name: 'a core trait', setup: robin, ops: [op('trait.core', { who: 'Robin', trait: 'patient', text: 'waits people out' })], expect: 'ok' as const },
            { name: 'not the story\'s to set', role: 'model' as const, setup: robin, ops: [op('trait.core', { who: 'Robin', trait: 'patient' })], expect: 'forbidden' as const },
            { name: 'evidence of confidence', role: 'model' as const, setup: robin, ops: [op('trait.evidence', { who: 'Robin', trait: 'confident', dir: 1, why: 'spoke up at the meeting' })], expect: 'ok' as const },
            { name: 'it takes three on two days', ops: [op('trait.rules', { threshold: 3, days: 2, window: 30 })], expect: 'ok' as const },
            { name: 'Robin wants to travel', setup: robin, ops: [op('trait.drive', { who: 'Robin', drive: 'wanderlust', level: 40, grow: 0.5, act: 'looks at flights' })], expect: 'ok' as const },
            { name: 'a postcard stirs it up', role: 'model' as const, setup: [...robin, op('trait.drive', { who: 'Robin', drive: 'wanderlust' })], ops: [op('trait.shift', { who: 'Robin', drive: 'wanderlust', delta: 10, why: 'a postcard' })], expect: 'ok' as const },
            { name: 'only the engine passes time', ops: [op('trait.pass', { minutes: 60 })], expect: 'forbidden' as const },
        ];
    })(),
};
