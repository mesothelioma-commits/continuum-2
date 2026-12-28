// Physique 1.0.0 (P06.2, legacy body.set, anatomy.set, physical.config): body measurements (kept in millimetres and
// kilograms, given in any unit), what someone's body has (penis, vulva, breasts: set by hand, else read from the
// measurements and body facts, else unknown, and then nothing is refused), and the campaign's physical settings: which
// meter and level mean erect, and how explicit intimate scenes are written. Follows Continuum Next 0.99.160
// (src/state/physical.js body.set, physical.config, toBase; src/state/acts.js anatomy.set, anatomyOf, lacks), except
// that numbers must be numbers.
import { z } from 'zod';
import type { ModuleDef, PlanCtx, Reader } from '@cn2/core';
import { Ref, Text, findPerson, no, op } from './shared.ts';
import { PARTS, type Part } from './anatomy.ts';

const MM = 25.4;
const LEN: Record<string, number> = { mm: 1, cm: 10, m: 1000, in: MM, ft: 12 * MM };
const MASS: Record<string, number> = { kg: 1, lb: 0.45359237 };
export const BODY_FIELDS: Record<string, 'length' | 'mass'> = {
    height: 'length', weight: 'mass',
    chest: 'length', bust: 'length', underbust: 'length', waist: 'length', hips: 'length', thigh: 'length', arm: 'length', inseam: 'length',
    handLength: 'length', palmWidth: 'length', fingerLoop: 'length', thighWidth: 'length', thighDepth: 'length',
    flaccidLength: 'length', flaccidCirc: 'length', erectLength: 'length', erectCirc: 'length',
};
const Body = z.strictObject({ values: z.record(z.string(), z.number().positive()), anatomy: z.array(z.enum(PARTS)).optional() });
type Body = z.infer<typeof Body>;
const Config = z.strictObject({ erectMeter: z.string().max(48).optional(), erectAt: z.number().optional(), intimateNote: z.string().max(2000).optional() });
type Config = z.infer<typeof Config>;
const State = z.strictObject({ bodies: z.record(z.string(), Body), config: Config });
type State = z.infer<typeof State>;
type Ctx = PlanCtx<State>;

export const physique: ModuleDef<State> = {
    id: 'physique', version: '1.0.0', engine: '^1.0.0',
    summary: 'Body measurements, what someone\'s body has, and the campaign\'s physical settings.',
    requires: { actor: '^1.0.0' }, optional: { knowledge: '^1.0.0', meter: '^1.0.0' },
    state: State, initial: { bodies: {}, config: {} },
    commands: {
        'physique.measure': {
            summary: 'Someone\'s measurements: values (field: number; "" removes it) or one field and value, in a unit (mm, cm, m, in, ft for lengths; kg, lb for weight; mm and kg if not said). By the campaign or by hand.',
            schema: 1,
            payload: z.strictObject({ who: Ref, values: z.record(Text(30).min(1), z.union([z.number(), z.literal('')])).optional(), field: Text(30).min(1).optional(), value: z.union([z.number(), z.literal('')]).optional(), unit: Text(4).min(1).optional() }),
            permissions: ['owner', 'player', 'system'],
            plan: (c: Ctx, p: { who: string; values?: Record<string, number | ''>; field?: string; value?: number | ''; unit?: string }) => {
                const w = findPerson(c.read, p.who, 'payload.who');
                if ('refuse' in w) return w;
                const vals = p.values ?? (p.field !== undefined ? { [p.field]: p.value ?? '' } : {});
                if (!Object.keys(vals).length) return no('payload', 'give values, or a field and its value', 'invalid');
                const b: Body = { values: { ...c.state.bodies[w.id]?.values }, ...(c.state.bodies[w.id]?.anatomy ? { anatomy: c.state.bodies[w.id]!.anatomy } : {}) };
                for (const [k, v] of Object.entries(vals)) {
                    const dim = BODY_FIELDS[k];
                    if (!dim) return no('payload.field', `unknown body field "${k}" (known: ${Object.keys(BODY_FIELDS).join(', ')})`, 'invalid');
                    if (v === '') { delete b.values[k]; continue; }
                    if (!(v > 0 && v <= 1e5)) return no('payload.value', `${k} must be a positive number`, 'invalid');
                    const table = dim === 'mass' ? MASS : LEN;
                    const u = p.unit ?? (dim === 'mass' ? 'kg' : 'mm');
                    if (!table[u]) return no('payload.unit', `${k}: unit must be one of ${Object.keys(table).join(', ')}`, 'invalid');
                    b.values[k] = Math.round(v * table[u] * 10) / 10;
                }
                return { events: [{ type: 'physique.set', data: { who: w.id, body: b } }] };
            },
        },
        'physique.anatomy': {
            summary: 'What someone\'s body has (penis, vulva, breasts); "" to read it from the story again. By the campaign or by hand.',
            schema: 1, payload: z.strictObject({ who: Ref, has: z.union([z.array(z.enum(PARTS)).max(3), z.literal('')]) }), permissions: ['owner', 'player', 'system'],
            plan: (c: Ctx, p: { who: string; has: Part[] | '' }) => {
                const w = findPerson(c.read, p.who, 'payload.who');
                if ('refuse' in w) return w;
                const b: Body = { values: { ...c.state.bodies[w.id]?.values } };
                if (p.has !== '') b.anatomy = [...new Set(p.has)];
                return { events: [{ type: 'physique.set', data: { who: w.id, body: b } }] };
            },
        },
        'physique.config': {
            summary: 'Physical settings: the meter and level that mean erect (arousal, 50), and how explicit intimate scenes are written ("" for the engine\'s plain default). By the campaign or by hand.',
            schema: 1, payload: z.strictObject({ erectMeter: Text(48).min(1).optional(), erectAt: z.number().optional(), intimateNote: Text(2000).optional() }), permissions: ['owner', 'system'],
            plan: (c: Ctx, p: { erectMeter?: string; erectAt?: number; intimateNote?: string }) => {
                const cfg: Config = { ...c.state.config };
                if (p.erectMeter !== undefined) cfg.erectMeter = p.erectMeter;
                if (p.erectAt !== undefined) cfg.erectAt = p.erectAt;
                if (p.intimateNote !== undefined) { if (p.intimateNote) cfg.intimateNote = p.intimateNote; else delete cfg.intimateNote; }
                return { events: [{ type: 'physique.configured', data: cfg }] };
            },
        },
    },
    events: {
        'physique.set': { summary: 'Someone\'s body, as it now is.', data: z.strictObject({ who: z.string(), body: Body }), reduce: (s, d: { who: string; body: Body }) => ({ ...s, bodies: { ...s.bodies, [d.who]: d.body } }), affected: (d: { who: string }) => [d.who] },
        'physique.configured': { summary: 'Physical settings.', data: Config, reduce: (s, d: Config) => ({ ...s, config: d }) },
    },
    selectors: { of: (s, who: string) => s.bodies[who] ?? null, all: s => s.bodies, config: s => s.config },
    modelView: s => s.bodies, modelFields: ['values', 'anatomy'],
    examples: [
        { name: 'Robin is 5 ft 6', setup: [op('actor.create', { name: 'Robin' })], ops: [op('physique.measure', { who: 'Robin', field: 'height', value: 66, unit: 'in' })], expect: 'ok' },
        { name: 'not a body field', setup: [op('actor.create', { name: 'Robin' })], ops: [op('physique.measure', { who: 'Robin', field: 'wingspan', value: 2 })], expect: 'invalid' },
        { name: 'measurements are the campaign\'s', role: 'model', setup: [op('actor.create', { name: 'Robin' })], ops: [op('physique.measure', { who: 'Robin', field: 'height', value: 1700 })], expect: 'forbidden' },
        { name: 'Robin\'s anatomy, by hand', setup: [op('actor.create', { name: 'Robin' })], ops: [op('physique.anatomy', { who: 'Robin', has: ['vulva', 'breasts'] })], expect: 'ok' },
        { name: 'erect at 60', ops: [op('physique.config', { erectAt: 60 })], expect: 'ok' },
    ],
};
