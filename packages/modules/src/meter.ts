// Meter 1.0.0 (P06.2, legacy meter.define, meter.add, meter.set, upkeep.config): numbers the campaign defines for a
// person (hunger, arousal, stress) or for the world (tension), each within its range. As time passes a meter drifts back
// to its rest value at its own rate, except while the person is in a kind of contact it holds during (arousal during
// sex, when touch is installed). Upkeep is what ordinary life takes care of in skipped time: after enough minutes, a
// meter past a line is set (they ate), and a skip across the small hours is a night's sleep. Follows Continuum Next
// 0.99.160 (src/state/ops.js meter.*, tick's decay; src/state/body.js upkeep.config, offscreenUpkeep), except that a
// meter is found by its id or its name only (not a name like it), and changing clothes after a night belongs to clothing.
import { z } from 'zod';
import type { ModuleDef, PlanCtx, Reader } from '@cn2/core';
import { Ref, STAYS_ON, Text, findPerson, no, op } from './shared.ts';
import { STAMP, addMinutes, diffMinutes } from './when.ts';

const Band = z.strictObject({ atLeast: z.number(), text: z.string().max(300) });
const Def = z.strictObject({
    id: z.string().min(1).max(48), name: z.string().min(1).max(60), min: z.number(), max: z.number(), scope: z.enum(['character', 'world']), rest: z.number(),
    decayPerHour: z.number().min(0).max(1e6), unit: z.string().max(20), hidden: z.boolean(), private: z.boolean(), bands: z.array(Band).max(20), describe: z.string().max(300),
    holdDuring: z.array(z.string().max(60)).max(20).optional(),
});
type Def = z.infer<typeof Def>;
const Rule = z.strictObject({ meter: z.string().min(1).max(48), after: z.number().positive(), above: z.number().optional(), below: z.number().optional(), set: z.number(), awake: z.literal(true).optional(), text: z.string().max(80).optional() });
type Rule = z.infer<typeof Rule>;
const Sleep = z.strictObject({ after: z.number().positive(), set: z.record(z.string(), z.number()), add: z.record(z.string(), z.number()), text: z.string().max(80).optional() });
const Upkeep = z.strictObject({ rules: z.array(Rule).max(12), sleep: Sleep.optional() });
type Upkeep = z.infer<typeof Upkeep>;
const Offscreen = z.strictObject({ at: z.string().regex(STAMP), from: z.string().regex(STAMP), text: z.string() });
type Offscreen = z.infer<typeof Offscreen>;
type Values = Record<string, Record<string, number>>;
const State = z.strictObject({
    defs: z.record(z.string(), Def), values: z.record(z.string(), z.record(z.string(), z.number())), exact: z.record(z.string(), z.record(z.string(), z.number())),
    upkeep: Upkeep.nullable(), offscreen: Offscreen.nullable(),
});
type State = z.infer<typeof State>;
type Ctx = PlanCtx<State>;
export const WORLD = 'world';

const slug = (t: string) => t.toLowerCase().normalize('NFKD').replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-+|-+$/g, '').slice(0, 48) || 'x';
const clamp = (d: Def, v: number) => Math.min(d.max, Math.max(d.min, v));
const round4 = (v: number) => Math.round(v * 1e4) / 1e4;
const hourOf = (t: string) => Number(t.slice(11, 13));
/** A meter by its id, "Name [id]", or its name. */
function defOf(s: State, ref: string): Def | null {
    return defHits(s, ref)[0] ?? null;
}
function defHits(s: State, ref: string): Def[] {
    if (s.defs[ref]) return [s.defs[ref]];
    const tag = /\[([^\]]+)\]\s*$/.exec(ref)?.[1];
    if (tag && s.defs[tag]) return [s.defs[tag]];
    const hits = Object.values(s.defs).filter(d => d.name.toLowerCase() === ref.trim().toLowerCase());
    return hits.length === 1 ? hits : [];
}
function ownerOf(c: Ctx, d: Def, ref: string | undefined): { id: string } | { refuse: never } {
    if (d.scope === 'world') return { id: WORLD };
    if (!ref) return no('payload.owner', `${d.name} belongs to a person: say whose`, 'invalid') as never;
    return findPerson(c.read, ref, 'payload.owner') as { id: string } | { refuse: never };
}
function findDef(s: State, ref: string): { def: Def } | { refuse: never } {
    const d = defOf(s, ref);
    if (d) return { def: d };
    const same = Object.values(s.defs).filter(x => x.name.toLowerCase() === ref.trim().toLowerCase());
    if (same.length > 1) return no('payload.meter', `"${ref}" names ${same.length} meters (${same.map(x => x.id).join(', ')}): use the id`, 'ambiguous', same.map(x => ({ id: x.id, name: x.name }))) as never;
    return no('payload.meter', `unknown meter "${ref}"`, 'not_found') as never;
}
const put = (v: Values, owner: string, id: string, x: number): Values => ({ ...v, [owner]: { ...v[owner], [id]: x } });

/** Time passing from `from` to `to`: every meter drifts toward rest, then upkeep runs. */
function pass(s: State, read: Reader, from: string, to: string, clothes = false): { values: Values; exact: Values; offscreen: Offscreen | null; changeClothes?: true } {
    const mins = diffMinutes(from, to);
    let values: Values = s.values, exact: Values = s.exact;
    const touching = (owner: string, kinds: readonly string[]) => read.has('touch') && read.select<boolean>('touch', 'inAny', owner, kinds);
    for (const d of Object.values(s.defs)) {
        if (!d.decayPerHour) continue;
        const step = (d.decayPerHour * mins) / 60;
        for (const owner of Object.keys(values)) {
            const v = values[owner]?.[d.id];
            if (typeof v !== 'number') continue;
            if (d.holdDuring?.length && touching(owner, d.holdDuring)) continue;
            // As v1: kept to 4 places, the part below carried to the next step while the value is unchanged otherwise.
            const ex = exact[owner]?.[d.id];
            const start = typeof ex === 'number' && round4(ex) === v ? ex : v;
            const next = start > d.rest ? Math.max(d.rest, start - step) : Math.min(d.rest, start + step);
            const shown = round4(next);
            values = put(values, owner, d.id, shown);
            if (shown !== next) exact = put(exact, owner, d.id, next);
            else if (exact[owner]?.[d.id] !== undefined) {
                const mine = { ...exact[owner] }; delete mine[d.id];
                exact = { ...exact }; if (Object.keys(mine).length) exact[owner] = mine; else delete exact[owner];
            }
        }
    }
    const cfg = s.upkeep;
    if (!cfg) return { values, exact, offscreen: s.offscreen };
    const did = new Set<string>();
    const people = Object.keys(values).filter(k => k !== WORLD);
    const night = () => { for (let m = 0; m <= mins; m += 30) { const h = hourOf(addMinutes(from, m)); if (h >= 1 && h <= 5) return true; } return false; };
    const sleepAfter = cfg.sleep?.after ?? 300;
    const asleep = !!cfg.sleep && mins >= sleepAfter && night();
    for (const r of cfg.rules) {
        if (mins < r.after || !s.defs[r.meter] || (r.awake && asleep && mins < 1440)) continue;
        for (const id of people) {
            const v = values[id]?.[r.meter];
            if (typeof v !== 'number' || (r.below !== undefined ? v > r.below : v < r.above!)) continue;
            values = put(values, id, r.meter, r.set);
            did.add(r.text ?? `${r.meter} taken care of`);
        }
    }
    if (cfg.sleep && asleep) {
        for (const id of people) {
            for (const [k, v] of Object.entries(cfg.sleep.set)) if (s.defs[k] && typeof values[id]?.[k] === 'number') values = put(values, id, k, v);
            for (const [k, v] of Object.entries(cfg.sleep.add)) if (s.defs[k] && typeof values[id]?.[k] === 'number') values = put(values, id, k, Math.min(s.defs[k].max, Math.max(s.defs[k].min, values[id]![k]! + v)));
        }
        did.add(cfg.sleep.text ?? 'slept');
    }
    // 1.1.0: after a night (or most of a day) nobody is still in yesterday's clothes: what they wore goes back to their
    // bedroom (the item module moves it), and the story says what they have on now. Glasses, jewelry and the like stay on.
    let changeClothes = false;
    if (clothes && read.has('item') && (mins >= 1080 || (cfg.sleep !== null && mins >= sleepAfter && night()))) {
        const worn = read.select<Array<{ holder: { kind: string; id: string } | null; name: string; sort: string }>>('item', 'all')
            .filter(i => i.holder?.kind === 'worn' && read.select('actor', 'exists', i.holder.id) && !STAYS_ON.test(`${i.name} ${i.sort}`));
        if (worn.length) { changeClothes = true; did.add('changed clothes (what they wear now is whatever the story says)'); }
    }
    return { values, exact, offscreen: did.size ? { at: to, from, text: [...did].join(', ') } : s.offscreen, ...(changeClothes ? { changeClothes: true as const } : {}) };
}

const Bands = z.array(z.strictObject({ atLeast: z.number(), text: Text(300).optional() })).max(40);
const RuleIn = z.strictObject({ meter: Ref, after: z.number(), above: z.number().optional(), below: z.number().optional(), set: z.number(), awake: z.boolean().optional(), text: Text(80).optional() });

function meterModule(version: '1.0.0' | '1.1.0'): ModuleDef<State> {
    const forgets = version === '1.1.0';
    return {
    id: 'meter', version, engine: '^1.0.0',
    summary: 'Numbers the campaign defines for a person or the world (hunger, arousal, tension): their ranges, how they drift back over time, and what ordinary life takes care of in skipped time.',
    requires: { clock: '^2.0.0' }, optional: { actor: '^1.0.0', ...(forgets ? { item: '^2.1.0' } : {}) },
    state: State, initial: { defs: {}, values: {}, exact: {}, upkeep: null, offscreen: null },
    commands: {
        ...(forgets ? {
            'meter.forget': {
                summary: 'The meters of someone who left the story are dropped. Recorded by the engine.',
                schema: 1, payload: z.strictObject({ owner: z.string().min(1) }), permissions: ['system'],
                plan: (c: Ctx, p: { owner: string }) => (p.owner !== WORLD && (Object.hasOwn(c.state.values, p.owner) || Object.hasOwn(c.state.exact, p.owner)) ? { events: [{ type: 'meter.forgotten', data: { owner: p.owner } }] } : { events: [] }),
            },
        } : {}),
        'meter.define': {
            summary: 'A meter: name, id (from the name if not given; a meter with that id is defined anew), range (0–100 if not said), scope (a person\'s, or the world\'s), rest (where it drifts back to), decayPerHour, unit, hidden, private (shown for people the AI plays, never the player\'s own), bands (text from a value up), describe, and kinds of contact it holds during.',
            schema: 1,
            payload: z.strictObject({
                name: Text(60).min(1), id: Text(48).min(1).optional(), min: z.number().optional(), max: z.number().optional(), scope: z.enum(['character', 'world']).optional(), rest: z.number().optional(),
                decayPerHour: z.number().min(0).max(1e6).optional(), unit: Text(20).optional(), hidden: z.boolean().optional(), private: z.boolean().optional(), bands: Bands.optional(), describe: Text(300).optional(),
                holdDuring: z.array(Text(60).min(1)).max(40).optional(),
            }),
            permissions: ['owner', 'system'],
            plan: (c: Ctx, p: { name: string; id?: string; min?: number; max?: number; scope?: 'character' | 'world'; rest?: number; decayPerHour?: number; unit?: string; hidden?: boolean; private?: boolean; bands?: Array<{ atLeast: number; text?: string }>; describe?: string; holdDuring?: string[] }) => {
                let id = p.id;
                if (!id) { const base = slug(p.name); id = base; for (let i = 2; c.state.defs[id]; i++) id = `${base}-${i}`; }
                const min = p.min ?? 0, max = p.max ?? 100;
                if (min >= max) return no('payload.min', 'min must be below max', 'invalid');
                if (p.rest !== undefined && (p.rest < min || p.rest > max)) return no('payload.rest', `rest out of range (${min}–${max})`, 'invalid');
                const d: Def = {
                    id, name: p.name, min, max, scope: p.scope ?? 'character', rest: p.rest ?? min, decayPerHour: p.decayPerHour ?? 0, unit: p.unit ?? '', hidden: !!p.hidden, private: !!p.private,
                    bands: (p.bands ?? []).slice(0, 20).map(b => ({ atLeast: b.atLeast, text: b.text ?? '' })).sort((a, b) => a.atLeast - b.atLeast), describe: p.describe ?? '',
                    ...(p.holdDuring?.length ? { holdDuring: p.holdDuring.slice(0, 20) } : {}),
                };
                return { events: [{ type: 'meter.defined', data: d }] };
            },
        },
        'meter.add': {
            summary: 'Move a meter by delta for its owner (a person; none for a world meter); it stays within its range.',
            schema: 1, payload: z.strictObject({ meter: Ref, owner: Ref.optional(), delta: z.number().min(-1e12).max(1e12) }), permissions: ['owner', 'player', 'system', 'model'],
            plan: (c: Ctx, p: { meter: string; owner?: string; delta: number }) => {
                const f = findDef(c.state, p.meter);
                if ('refuse' in f) return f;
                const d = f.def;
                const o = ownerOf(c, d, p.owner);
                if ('refuse' in o) return o;
                const cur = c.state.values[o.id]?.[d.id] ?? d.rest;
                return { events: [{ type: 'meter.changed', data: { owner: o.id, meter: d.id, value: clamp(d, cur + p.delta) } }] };
            },
        },
        'meter.set': {
            summary: 'Set a meter for its owner; it stays within its range.',
            schema: 1, payload: z.strictObject({ meter: Ref, owner: Ref.optional(), value: z.number().min(-1e12).max(1e12) }), permissions: ['owner', 'player', 'system', 'model'],
            plan: (c: Ctx, p: { meter: string; owner?: string; value: number }) => {
                const f = findDef(c.state, p.meter);
                if ('refuse' in f) return f;
                const d = f.def;
                const o = ownerOf(c, d, p.owner);
                if ('refuse' in o) return o;
                return { events: [{ type: 'meter.changed', data: { owner: o.id, meter: d.id, value: clamp(d, p.value) } }] };
            },
        },
        'meter.upkeep': {
            summary: 'What ordinary life takes care of in skipped time: rules (after minutes, a meter above or at/below a line is set; awake: not in a skip spent asleep) and sleep (a skip of at least after minutes across 1–5 AM sets and adds to meters). Nothing given: none.',
            schema: 1,
            payload: z.strictObject({ rules: z.array(RuleIn).max(40).optional(), sleep: z.strictObject({ after: z.number().positive().optional(), set: z.record(Text(48), z.number()).optional(), add: z.record(Text(48), z.number()).optional(), text: Text(80).optional() }).optional() }),
            permissions: ['owner', 'system'],
            plan: (_c: Ctx, p: { rules?: Array<z.infer<typeof RuleIn>>; sleep?: { after?: number; set?: Record<string, number>; add?: Record<string, number>; text?: string } }) => {
                const rules: Rule[] = [];
                for (const [i, r] of (p.rules ?? []).slice(0, 12).entries()) {
                    if (!(r.after > 0) || (r.above === undefined && r.below === undefined)) return no(`payload.rules.${i}`, `rules[${i}] needs meter, after (minutes), above or below, and set`, 'invalid');
                    rules.push({ meter: r.meter, after: r.after, ...(r.below !== undefined ? { below: r.below } : { above: r.above! }), set: r.set, ...(r.awake ? { awake: true as const } : {}), ...(r.text ? { text: r.text } : {}) });
                }
                const sleep = p.sleep ? { after: p.sleep.after ?? 300, set: p.sleep.set ?? {}, add: p.sleep.add ?? {}, ...(p.sleep.text ? { text: p.sleep.text } : {}) } : undefined;
                return { events: [{ type: 'meter.upkeep_set', data: rules.length || sleep ? { rules, ...(sleep ? { sleep } : {}) } : null }] };
            },
        },
        'meter.pass': {
            summary: 'Time passed from one time to another: meters drift toward rest, then upkeep runs (the engine, as the clock moves).',
            schema: 1, payload: z.strictObject({ from: z.string().regex(STAMP), to: z.string().regex(STAMP) }), permissions: ['system'],
            plan: (c: Ctx, p: { from: string; to: string }) => {
                if (diffMinutes(p.from, p.to) <= 0) return {};
                const { changeClothes, ...r } = pass(c.state, c.read, p.from, p.to, forgets);
                return { events: [{ type: 'meter.passed', data: r }], ...(changeClothes ? { proposals: [op('item.changeClothes', {})] } : {}) };
            },
        },
    },
    events: {
        ...(forgets ? {
            'meter.forgotten': {
                summary: 'Someone\'s meters are dropped.', data: z.strictObject({ owner: z.string() }),
                reduce: (s: State, d: { owner: string }) => { const values = { ...s.values }, exact = { ...s.exact }; delete values[d.owner]; delete exact[d.owner]; return { ...s, values, exact }; },
                affected: (d: { owner: string }) => [d.owner],
            },
        } : {}),
        'meter.defined': { summary: 'A meter is defined.', data: Def, reduce: (s, d: Def) => ({ ...s, defs: { ...s.defs, [d.id]: d } }) },
        'meter.changed': {
            summary: 'A meter has a new value for its owner (any carried fraction is dropped).', data: z.strictObject({ owner: z.string(), meter: z.string(), value: z.number() }),
            reduce: (s, d: { owner: string; meter: string; value: number }) => {
                let exact = s.exact;
                if (exact[d.owner]?.[d.meter] !== undefined) { const mine = { ...exact[d.owner] }; delete mine[d.meter]; exact = { ...exact }; if (Object.keys(mine).length) exact[d.owner] = mine; else delete exact[d.owner]; }
                return { ...s, values: put(s.values, d.owner, d.meter, d.value), exact };
            },
            affected: (d: { owner: string }) => (d.owner === WORLD ? [] : [d.owner]),
        },
        'meter.upkeep_set': { summary: 'Upkeep rules (null: none).', data: Upkeep.nullable(), reduce: (s, d: Upkeep | null) => ({ ...s, upkeep: d }) },
        'meter.passed': {
            summary: 'Meters after time passed, and what was taken care of off screen.', data: z.strictObject({ values: State.shape.values, exact: State.shape.exact, offscreen: Offscreen.nullable() }),
            reduce: (s, d: { values: Values; exact: Values; offscreen: Offscreen | null }) => ({ ...s, values: d.values, exact: d.exact, offscreen: d.offscreen }),
        },
    },
    selectors: {
        state: s => s,
        defs: s => Object.values(s.defs),
        def: (s, ref: string) => defOf(s, ref),
        /** A meter's value for an owner (a person, or "world"), or null when it has none. */
        value: (s, owner: string, ref: string) => { const d = defOf(s, ref); return d ? s.values[owner]?.[d.id] ?? null : null; },
        of: (s, owner: string) => s.values[owner] ?? {},
        upkeep: s => s.upkeep,
        offscreen: s => s.offscreen,
        /** The band text for a value. */
        band: (s, ref: string, v: number) => { const d = defOf(s, ref); return d ? [...d.bands].reverse().find(b => v >= b.atLeast)?.text ?? null : null; },
    },
    hooks: [
        { on: 'clock.advanced', summary: 'Meters drift and upkeep runs as time passes.', react: (c, d: { minutes: number }) => { const to = c.read.select<string>('clock', 'at'); return [op('meter.pass', { from: addMinutes(to, -d.minutes), to })]; } },
        { on: 'clock.set', summary: 'Meters drift and upkeep runs as time passes.', react: (c, d: { minute: number; from: number }) => (d.minute > d.from ? [op('meter.pass', { from: addMinutes(c.read.select<string>('clock', 'start'), d.from), to: c.read.select<string>('clock', 'at') })] : []) },
    ],
    invariants: s => [
        ...Object.entries(s.defs).filter(([k, d]) => k !== d.id).map(([k]) => `meter ${k} is filed under the wrong id`),
        ...Object.entries(s.values).flatMap(([o, m]) => Object.entries(m).filter(([k, v]) => s.defs[k] && (v < s.defs[k].min || v > s.defs[k].max)).map(([k]) => `${o}'s ${k} is out of its range`)),
    ],
    modelView: s => ({ meters: Object.values(s.defs).filter(d => !d.hidden).map(d => ({ id: d.id, name: d.name, private: d.private })), values: s.values }), modelFields: ['meters', 'values'],
    examples: [
        { name: 'hunger', ops: [op('meter.define', { name: 'Hunger', decayPerHour: 0, rest: 0 })], expect: 'ok' },
        { name: 'a range needs room', ops: [op('meter.define', { name: 'Hunger', min: 5, max: 5 })], expect: 'invalid' },
        { name: 'the story cannot define meters', role: 'model', ops: [op('meter.define', { name: 'Luck' })], expect: 'forbidden' },
        { name: 'Sam gets hungry', setup: [op('actor.create', { name: 'Sam' }), op('meter.define', { name: 'Hunger' })], ops: [op('meter.add', { meter: 'hunger', owner: 'Sam', delta: 30 })], expect: 'ok' },
        { name: 'whose hunger?', setup: [op('meter.define', { name: 'Hunger' })], ops: [op('meter.add', { meter: 'hunger', delta: 30 })], expect: 'invalid' },
        { name: 'the town grows tense', setup: [op('meter.define', { name: 'Tension', scope: 'world' })], ops: [op('meter.set', { meter: 'Tension', value: 70 })], expect: 'ok' },
        { name: 'no such meter', ops: [op('meter.set', { meter: 'luck', value: 7 })], expect: 'not_found' },
        { name: 'they eat in skipped time', setup: [op('meter.define', { name: 'Hunger' })], ops: [op('meter.upkeep', { rules: [{ meter: 'hunger', after: 240, above: 60, set: 20, text: 'ate' }] })], expect: 'ok' },
        { name: 'a rule needs a line', ops: [op('meter.upkeep', { rules: [{ meter: 'hunger', after: 240, set: 20 }] })], expect: 'invalid' },
        { name: 'only the engine passes time', ops: [op('meter.pass', { from: '2026-01-01T09:00:00', to: '2026-01-01T10:00:00' })], expect: 'forbidden' },
        ...(forgets ? [{ name: 'only the engine forgets meters', ops: [op('meter.forget', { owner: 'x1' })], expect: 'forbidden' as const }] : []),
    ],
    ...(forgets ? { migration: { summary: 'Up from 1.0.0: the same meters; meter.forget is new. Down: the same meters.', up: (prev: unknown) => structuredClone(prev), down: (cur: unknown) => structuredClone(cur) } } : {}),
    };
}

export const meter = meterModule('1.0.0');
export const meter110 = meterModule('1.1.0');
