// Calendar 1.0.0 (P06.2, legacy calendar.add, calendar.set): the city's public events, recurring and one-off (a
// weekly market, trivia on Tuesdays, the first-Friday art walk, a yearly festival, a concert). A model may add a
// one-off or weekly event, call off a date, or change what an event is about or where; when it happens, and festivals,
// are the world's (by hand or the campaign). An event with a title already on the calendar replaces it. Follows
// Continuum Next 0.99.160 (src/state/calendar.js), except that an unknown place is refused (v1 left the event with no
// place), and a model naming a new day or hours is refused (v1 ignored them without saying so).
import { z } from 'zod';
import type { ModuleDef, PlanCtx } from '@cn2/core';
import { Ref, Text, findOne, no, op, same } from './shared.ts';
import { HM, isDate, parseWhen, type When } from './when.ts';

const WhenS = z.union([
    z.strictObject({ every: z.literal('week'), days: z.array(z.number().int().min(0).max(6)).min(1) }),
    z.strictObject({ every: z.literal('month'), nth: z.number().int(), day: z.number().int().min(0).max(6) }),
    z.strictObject({ every: z.literal('year'), nth: z.number().int(), day: z.number().int().min(0).max(6), month: z.number().int().min(0).max(11) }),
    z.strictObject({ every: z.enum(['year', 'once']), from: z.string(), to: z.string() }),
]);
const Entry = z.strictObject({
    id: z.string(), name: z.string().min(1).max(120), when: WhenS, from: z.string().regex(HM).optional(), to: z.string().regex(HM).optional(),
    place: z.string().nullable(), about: z.string().max(300), price: z.string().max(60).optional(), cancelled: z.array(z.string()).max(20).optional(),
});
type Entry = z.infer<typeof Entry>;
const State = z.strictObject({ events: z.record(z.string(), Entry) });
type State = z.infer<typeof State>;
type Ctx = PlanCtx<State>;
type Found = { id: string } | { refuse: never };
const Hours = z.union([z.string().regex(HM, 'looks like "19:00"'), z.literal('')]);
const WHEN_HELP = 'when must look like "sat", "first fri", "10-31", "07-18..07-20" or "2026-10-24"';

function placeOf(c: Ctx, ref: string | undefined): { id: string | null } | { refuse: never } {
    if (!ref) return { id: null };
    if (!c.read.has('place')) return no('payload.place', 'this story has no places') as never;
    return c.read.select<Found>('place', 'find', ref, 'payload.place');
}

export const calendar: ModuleDef<State> = {
    id: 'calendar', version: '1.0.0', engine: '^1.0.0',
    summary: 'The city\'s public events, recurring and one-off. A model adds one-off or weekly ones; festivals and when things happen are the world\'s.',
    optional: { place: '^1.2.0' },
    state: State, initial: { events: {} },
    commands: {
        'calendar.add': {
            summary: 'Put a public event on the calendar: when ("sat", "tue,thu", "daily", "first fri", "fourth thu of nov", "10-31", "07-18..07-20", "2026-10-24"), from and to ("19:00"), a place, what it is about, a price. The same title replaces the event.',
            schema: 1,
            payload: z.strictObject({ title: Text(120).min(1), when: Text(80).min(1), from: z.string().regex(HM).optional(), to: z.string().regex(HM).optional(), place: Ref.optional(), about: Text(300).optional(), price: Text(60).optional() }),
            permissions: ['owner', 'system', 'model'],
            plan: (c: Ctx, p: { title: string; when: string; from?: string; to?: string; place?: string; about?: string; price?: string }) => {
                const when = parseWhen(p.when);
                if (!when) return no('payload.when', WHEN_HELP, 'invalid');
                if (c.role === 'model' && when.every !== 'once' && when.every !== 'week') return no('payload.when', 'the story can add one-off or weekly events; festivals are set by the world');
                const pl = placeOf(c, p.place);
                if ('refuse' in pl) return pl;
                const had = Object.values(c.state.events).find(e => same(e.name, p.title));
                const e: Entry = { id: had?.id ?? c.newId(), name: p.title, when, ...(p.from ? { from: p.from } : {}), ...(p.to ? { to: p.to } : {}), place: pl.id, about: p.about ?? '', ...(p.price ? { price: p.price } : {}) };
                return { events: [{ type: 'calendar.set', data: e }] };
            },
        },
        'calendar.update': {
            summary: 'Change a public event: call off one date (cancel: "2026-10-24"), end it (off), change what it is about or where; by hand, also when it happens and its hours ("" clears).',
            schema: 1,
            payload: z.strictObject({ event: Ref, off: z.literal(true).optional(), cancel: z.string().optional(), when: Text(80).min(1).optional(), from: Hours.optional(), to: Hours.optional(), about: Text(300).optional(), place: z.union([Ref, z.literal('')]).optional() }),
            permissions: ['owner', 'system', 'model'],
            plan: (c: Ctx, p: { event: string; off?: true; cancel?: string; when?: string; from?: string; to?: string; about?: string; place?: string }) => {
                const f = findOne(c.state.events, p.event, 'public event', 'payload.event');
                if ('refuse' in f) return f;
                if (p.off) return { events: [{ type: 'calendar.removed', data: { id: f.id } }] };
                const e: Entry = { ...c.state.events[f.id]! };
                if (p.cancel !== undefined) {
                    if (!isDate(p.cancel)) return no('payload.cancel', 'cancel takes a date like 2026-10-24', 'invalid');
                    e.cancelled = [...new Set([...(e.cancelled ?? []), p.cancel])].slice(-20);
                }
                if (c.role === 'model' && (p.when !== undefined || p.from !== undefined || p.to !== undefined)) return no('payload', 'when a public event happens is the world\'s: change it by hand');
                if (p.when !== undefined) { const w: When | null = parseWhen(p.when); if (!w) return no('payload.when', WHEN_HELP, 'invalid'); e.when = w; }
                for (const k of ['from', 'to'] as const) if (p[k] !== undefined) { if (p[k]) e[k] = p[k]; else delete e[k]; }
                if (p.about !== undefined) e.about = p.about;
                if (p.place !== undefined) { const pl = placeOf(c, p.place); if ('refuse' in pl) return pl; e.place = pl.id; }
                return { events: [{ type: 'calendar.set', data: e }] };
            },
        },
    },
    events: {
        'calendar.set': { summary: 'A public event is on the calendar, as given.', data: Entry, reduce: (s, d: Entry) => ({ events: { ...s.events, [d.id]: d } }), affected: (d: Entry) => (d.place ? [d.place] : []) },
        'calendar.removed': { summary: 'A public event is no more.', data: z.strictObject({ id: z.string() }), reduce: (s, d: { id: string }) => { const events = { ...s.events }; delete events[d.id]; return { events }; } },
    },
    selectors: {
        get: (s, id: string) => s.events[id] ?? null,
        all: s => Object.values(s.events),
    },
    hooks: [{
        on: 'place.removed', summary: 'Events at a place that is removed have no place.',
        react: (c, d: { id: string }) => c.read.select<Entry[]>('calendar', 'all').filter(e => e.place === d.id).map(e => op('calendar.update', { event: e.id, place: '' })),
    }],
    invariants: s => Object.entries(s.events).filter(([k, e]) => k !== e.id).map(([k]) => `public event ${k} is filed under the wrong id`),
    modelView: s => Object.values(s.events).map(e => ({ id: e.id, title: e.name, when: e.when, from: e.from ?? null, to: e.to ?? null })), modelFields: ['id', 'title', 'when', 'from', 'to'],
    examples: [
        { name: 'trivia on Tuesdays', ops: [op('calendar.add', { title: 'Trivia night', when: 'tue', from: '19:00', to: '21:00' })], expect: 'ok' },
        { name: 'a festival is the world\'s', role: 'model', ops: [op('calendar.add', { title: 'Harbor Days', when: '07-18..07-20' })], expect: 'refused' },
        { name: 'a date that is not one', ops: [op('calendar.add', { title: 'Fair', when: 'someday' })], expect: 'invalid' },
        { name: 'not this week', setup: [op('calendar.add', { title: 'Trivia night', when: 'tue' })], ops: [op('calendar.update', { event: 'Trivia night', cancel: '2026-01-06' })], expect: 'ok' },
        { name: 'a model cannot move it to Wednesdays', role: 'model', setup: [op('calendar.add', { title: 'Trivia night', when: 'tue' })], ops: [op('calendar.update', { event: 'Trivia night', when: 'wed' })], expect: 'refused' },
        { name: 'it ends', setup: [op('calendar.add', { title: 'Trivia night', when: 'tue' })], ops: [op('calendar.update', { event: 'Trivia night', off: true })], expect: 'ok' },
    ],
};
