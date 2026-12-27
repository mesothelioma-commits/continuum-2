// Environment 1.0.0 (P06.2, legacy weather.set, climate.set, light.set): the weather now, the world's climate (monthly
// normals, by hand or the campaign), and light. A place's own light (lit, dim, dark) is the campaign's; a light the story
// turns on or off holds for that visit, until the scene moves somewhere it is not. A place with no light of its own is
// as light as the place it is in; outside every place, it is lit. Follows Continuum Next 0.99.160 (src/state/ops.js
// weather.set; src/state/calendar.js climate.set; src/state/physical.js light.set, lightAt, resetVisitLights), except
// that a chance of rain outside 0–1 is refused (v1 clamped it).
import { z } from 'zod';
import type { ModuleDef, Operation, PlanCtx } from '@cn2/core';
import { Ref, Text, no, op } from './shared.ts';
import { STAMP } from './when.ts';

const LIGHT = ['lit', 'dim', 'dark'] as const;
type Light = (typeof LIGHT)[number];
const Month = z.strictObject({ high: z.number(), low: z.number(), rain: z.number().min(0).max(1), note: z.string().max(160).optional() });
type Month = z.infer<typeof Month>;
const MonthKey = z.string().regex(/^(1[0-2]|[1-9])$/, 'months are 1–12');
const State = z.strictObject({
    weather: z.strictObject({ text: z.string().max(200), at: z.string().regex(STAMP).nullable() }),
    climate: z.strictObject({ months: z.record(MonthKey, Month), seed: z.string().max(40).optional() }),
    light: z.record(z.string(), z.strictObject({ own: z.enum(LIGHT).optional(), now: z.enum(LIGHT).optional() })),
    scene: z.string().nullable(),
});
type State = z.infer<typeof State>;
type Ctx = PlanCtx<State>;
type Found = { id: string } | { refuse: never };

export const environment: ModuleDef<State> = {
    id: 'environment', version: '1.0.0', engine: '^1.0.0',
    summary: 'The weather now, the world\'s climate, and how light each place is.',
    requires: { clock: '^2.0.0', place: '^1.2.0' }, optional: { scene: '^1.0.0' },
    state: State, initial: { weather: { text: '', at: null }, climate: { months: {} }, light: {}, scene: null },
    commands: {
        'environment.weather': {
            summary: 'Say what the weather is doing now ("" clears it).',
            schema: 1, payload: z.strictObject({ text: Text(200) }), permissions: ['owner', 'player', 'system', 'model'],
            plan: (c: Ctx, p: { text: string }) => ({ events: [{ type: 'environment.weather_set', data: { text: p.text, at: c.read.select<string>('clock', 'at') } }] }),
        },
        'environment.climate': {
            summary: 'The world\'s monthly normals: { "10": { high: 59, low: 47, rain: 0.55, note } } (°F, chance of rain 0–1), and a seed for each day\'s forecast. Replaces the climate. By hand or the campaign.',
            schema: 1, payload: z.strictObject({ months: z.record(MonthKey, z.strictObject({ high: z.number(), low: z.number(), rain: z.number().min(0).max(1).optional(), note: Text(160).optional() })), seed: Text(40).optional() }),
            permissions: ['owner', 'system'],
            plan: (_c: Ctx, p: { months: Record<string, { high: number; low: number; rain?: number; note?: string }>; seed?: string }) => {
                const months: Record<string, Month> = Object.fromEntries(Object.entries(p.months).map(([k, v]) => [k, { high: v.high, low: v.low, rain: v.rain ?? 0, ...(v.note ? { note: v.note } : {}) }]));
                return { events: [{ type: 'environment.climate_set', data: { months, ...(p.seed ? { seed: p.seed } : {}) } }] };
            },
        },
        'environment.light': {
            summary: 'How light a place is: lit, dim or dark (place: the scene\'s if not given). From the campaign it is the place\'s own; otherwise it holds for this visit.',
            schema: 1, payload: z.strictObject({ place: Ref.optional(), light: z.enum(LIGHT) }), permissions: ['owner', 'player', 'system', 'model'],
            plan: (c: Ctx, p: { place?: string; light: Light }) => {
                let id: string | null;
                if (p.place) { const f = c.read.select<Found>('place', 'find', p.place, 'payload.place'); if ('refuse' in f) return f; id = f.id; }
                else id = c.read.has('scene') ? c.read.select<string | null>('scene', 'place') : null;
                if (!id) return no('payload.place', 'no place to light: name one');
                return { events: [{ type: 'environment.lit', data: { place: id, light: p.light, own: c.role === 'system' } }] };
            },
        },
        'environment.forget': {
            summary: 'Forget a removed place\'s light (the engine).',
            schema: 1, payload: z.strictObject({ place: z.string() }), permissions: ['system'],
            plan: (_c: Ctx, p: { place: string }) => ({ events: [{ type: 'environment.forgot', data: { place: p.place } }] }),
        },
        'environment.visit': {
            summary: 'The scene moved (place "": nowhere): lights switched on visits to places it left go back to each place\'s own (the engine).',
            schema: 1, payload: z.strictObject({ place: z.string() }), permissions: ['system'],
            plan: (c: Ctx, p: { place: string }) => {
                const keep = new Set(p.place ? c.read.select<string[]>('place', 'up', p.place) : []);
                const reset = Object.entries(c.state.light).filter(([id, l]) => l.now && !keep.has(id)).map(([id]) => id).sort();
                return { events: [{ type: 'environment.visited', data: { place: p.place || null, reset } }] };
            },
        },
    },
    events: {
        'environment.weather_set': { summary: 'The weather now.', data: z.strictObject({ text: z.string().max(200), at: z.string().regex(STAMP) }), reduce: (s, d: { text: string; at: string }) => ({ ...s, weather: d }) },
        'environment.climate_set': { summary: 'The world\'s climate.', data: State.shape.climate, reduce: (s, d: State['climate']) => ({ ...s, climate: d }) },
        'environment.lit': {
            summary: 'A place\'s own light, or its light for this visit.', data: z.strictObject({ place: z.string(), light: z.enum(LIGHT), own: z.boolean() }),
            reduce: (s, d: { place: string; light: Light; own: boolean }) => ({ ...s, light: { ...s.light, [d.place]: { ...s.light[d.place], [d.own ? 'own' : 'now']: d.light } } }),
            affected: (d: { place: string }) => [d.place],
        },
        'environment.visited': {
            summary: 'The scene is in this place now; lights for visits elsewhere are back to each place\'s own.', data: z.strictObject({ place: z.string().nullable(), reset: z.array(z.string()) }),
            reduce: (s, d: { place: string | null; reset: string[] }) => {
                const light = { ...s.light };
                for (const id of d.reset) { const { now: _gone, ...rest } = light[id]!; if (rest.own) light[id] = rest; else delete light[id]; }
                return { ...s, light, scene: d.place };
            },
        },
        'environment.forgot': {
            summary: 'A removed place\'s light is forgotten.', data: z.strictObject({ place: z.string() }),
            reduce: (s, d: { place: string }) => { const light = { ...s.light }; delete light[d.place]; return { ...s, light, scene: s.scene === d.place ? null : s.scene }; },
        },
    },
    selectors: {
        weather: s => s.weather,
        climate: s => s.climate,
        /** This place's own light or its light for this visit (not the places it is in): null when it has none. */
        lightOf: (s, place: string) => s.light[place]?.now ?? s.light[place]?.own ?? null,
        lights: s => s.light,
        /** Where the scene was when lights were last put back. */
        scene: s => s.scene,
    },
    hooks: [
        {
            on: 'scene.changed', summary: 'The scene moved somewhere new: lights switched on visits elsewhere go back.',
            react: (c, d: { place: string | null }): Operation[] => (d.place !== c.read.select<string | null>('environment', 'scene') ? [op('environment.visit', { place: d.place ?? '' })] : []),
        },
        {
            on: 'place.removed', summary: 'A removed place\'s light is forgotten.',
            react: (c, d: { id: string }): Operation[] => (c.read.select<Record<string, unknown>>('environment', 'lights')[d.id] ? [op('environment.forget', { place: d.id })] : []),
        },
    ],
    modelView: s => ({ weather: s.weather.text }), modelFields: ['weather'],
    examples: [
        { name: 'rain coming in off the bay', ops: [op('environment.weather', { text: 'Rain coming in off the bay' })], expect: 'ok' },
        { name: 'October in the city', ops: [op('environment.climate', { months: { '10': { high: 59, low: 47, rain: 0.55, note: 'Fog most mornings' } }, seed: 'bayside' })], expect: 'ok' },
        { name: 'the climate is the world\'s', role: 'model', ops: [op('environment.climate', { months: {} })], expect: 'forbidden' },
        { name: 'there is no thirteenth month', ops: [op('environment.climate', { months: { '13': { high: 1, low: 0 } } })], expect: 'invalid' },
        { name: 'she turns the lamp off', setup: [op('place.create', { name: 'Bedroom' }, 2)], ops: [op('environment.light', { place: 'Bedroom', light: 'dark' })], expect: 'ok' },
        { name: 'no place to light', ops: [op('environment.light', { light: 'dim' })], expect: 'refused' },
        { name: 'only the engine resets lights', ops: [op('environment.visit', { place: '' })], expect: 'forbidden' },
        { name: 'only the engine forgets lights', ops: [op('environment.forget', { place: 'x' })], expect: 'forbidden' },
    ],
};
