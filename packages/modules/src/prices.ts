// Prices 1.0.0 (P06.3, legacy price.set, venue.offer, venue.set): what things cost. Typical prices around town (rent,
// a coffee, a ferry fare), the prices a story establishes at a venue ("a pint is $8 here"), and a venue's price level.
// Leaving out cents, or remove, takes a price away. Follows Continuum Next 0.99.160 (src/state/economy.js), except that
// a piece of creator gear on a venue's list (kit) belongs to the media modules (P06.4).
import { z } from 'zod';
import type { ModuleDef, PlanCtx, Refusal } from '@cn2/core';
import { Ref, Text, no, op } from './shared.ts';

const PER = ['each', 'hour', 'day', 'week', 'month', 'night', 'person'] as const;
const LEVELS = ['$', '$$', '$$$', '$$$$'] as const;
const Price = z.strictObject({ item: z.string().min(1), cents: z.number().int().min(0).max(1e9), per: z.enum(PER), note: z.string().optional(), where: z.string().optional() });
type Price = z.infer<typeof Price>;
const Offer = z.strictObject({ item: z.string().min(1), cents: z.number().int().min(0).max(1e9), note: z.string().optional() });
type Offer = z.infer<typeof Offer>;
const Venue = z.strictObject({ priceLevel: z.enum(LEVELS).optional(), offers: z.record(z.string(), Offer) });
type Venue = z.infer<typeof Venue>;
const State = z.strictObject({ prices: z.record(z.string(), Price), venues: z.record(z.string(), Venue) });
type State = z.infer<typeof State>;
type Ctx = PlanCtx<State>;

const key = (item: string) => item.toLowerCase();
const Money = z.number().min(0).max(1e9);
const findPlace = (c: Ctx, ref: string, field: string) => c.read.select<{ id: string } | { refuse: Refusal }>('place', 'find', ref, field);
const ANY = ['owner', 'player', 'system', 'model'] as const;
const tidy = (v: Venue): Venue | null => (v.priceLevel || Object.keys(v.offers).length ? v : null);

export const prices: ModuleDef<State> = {
    id: 'prices', version: '1.0.0', engine: '^1.0.0',
    summary: 'What things cost: typical prices around town, prices established at a venue, and a venue\'s price level.',
    requires: { place: '^1.2.0' },
    state: State, initial: { prices: {}, venues: {} },
    commands: {
        'prices.set': {
            summary: 'A typical price around town (rent, a coffee, a ferry fare): cents, per (each, hour, day, week, month, night, person), a note, where. No cents, or remove: forget it.',
            schema: 1,
            payload: z.strictObject({ item: Text(100).min(1), cents: Money.optional(), per: z.enum(PER).optional(), note: Text(160).optional(), where: Ref.optional(), remove: z.boolean().optional() }),
            permissions: [...ANY],
            plan: (c: Ctx, p: { item: string; cents?: number; per?: Price['per']; note?: string; where?: string; remove?: boolean }) => {
                const k = key(p.item);
                if (p.cents === undefined || p.remove) return { events: [{ type: 'prices.priced', data: { key: k, price: null } }] };
                let where: string | undefined;
                if (p.where) { const f = findPlace(c, p.where, 'payload.where'); if ('refuse' in f) return f; where = f.id; }
                const price: Price = { item: p.item, cents: Math.round(p.cents), per: p.per ?? 'each', ...(p.note ? { note: p.note } : {}), ...(where ? { where } : {}) };
                return { events: [{ type: 'prices.priced', data: { key: k, price } }] };
            },
        },
        'prices.offer': {
            summary: 'A price the story establishes at a venue ("a pint is $8 here"), with a note. No cents, or remove: forget it.',
            schema: 1, payload: z.strictObject({ place: Ref, item: Text(80).min(1), cents: Money.optional(), note: Text(120).optional(), remove: z.boolean().optional() }),
            permissions: [...ANY],
            plan: (c: Ctx, p: { place: string; item: string; cents?: number; note?: string; remove?: boolean }) => {
                const f = findPlace(c, p.place, 'payload.place');
                if ('refuse' in f) return f;
                const v: Venue = { ...(c.state.venues[f.id] ?? { offers: {} }), offers: { ...c.state.venues[f.id]?.offers } };
                const k = key(p.item);
                if (p.cents === undefined || p.remove) delete v.offers[k];
                else v.offers[k] = { item: p.item, cents: Math.round(p.cents), ...(p.note ? { note: p.note } : {}) };
                return { events: [{ type: 'prices.venue', data: { place: f.id, venue: tidy(v) } }] };
            },
        },
        'prices.level': {
            summary: 'A venue\'s price level ($ to $$$$; "": none).',
            schema: 1, payload: z.strictObject({ place: Ref, priceLevel: z.string().trim().max(4).optional() }), permissions: [...ANY],
            plan: (c: Ctx, p: { place: string; priceLevel?: string }) => {
                const f = findPlace(c, p.place, 'payload.place');
                if ('refuse' in f) return f;
                const v: Venue = { ...(c.state.venues[f.id] ?? { offers: {} }) };
                if (p.priceLevel !== undefined) {
                    if (p.priceLevel && !(LEVELS as readonly string[]).includes(p.priceLevel)) return no('payload.priceLevel', 'priceLevel is one of $, $$, $$$, $$$$', 'invalid');
                    if (p.priceLevel) v.priceLevel = p.priceLevel as Venue['priceLevel']; else delete v.priceLevel;
                }
                return { events: [{ type: 'prices.venue', data: { place: f.id, venue: tidy(v) } }] };
            },
        },
    },
    events: {
        'prices.priced': {
            summary: 'A typical price was set or forgotten.', data: z.strictObject({ key: z.string(), price: Price.nullable() }),
            reduce: (s, d: { key: string; price: Price | null }) => { const p = { ...s.prices }; if (d.price) p[d.key] = d.price; else delete p[d.key]; return { ...s, prices: p }; },
        },
        'prices.venue': {
            summary: 'A venue\'s prices or price level changed.', data: z.strictObject({ place: z.string(), venue: Venue.nullable() }),
            reduce: (s, d: { place: string; venue: Venue | null }) => { const v = { ...s.venues }; if (d.venue) v[d.place] = d.venue; else delete v[d.place]; return { ...s, venues: v }; },
        },
    },
    selectors: {
        all: s => Object.values(s.prices),
        venues: s => s.venues,
        venue: (s, place: string) => s.venues[place] ?? null,
    },
    hooks: [],
    invariants: s => Object.entries(s.prices).filter(([k, p]) => k !== key(p.item)).map(([k]) => `price ${k} is filed under another name`),
    modelView: s => ({ prices: Object.values(s.prices).map(p => ({ item: p.item, cents: p.cents, per: p.per })) }),
    modelFields: ['prices'],
    examples: [
        { name: 'a coffee around town', ops: [op('prices.set', { item: 'Coffee', cents: 450 })], expect: 'ok' },
        { name: 'rent is by the month', ops: [op('prices.set', { item: 'Rent, one bedroom', cents: 180000, per: 'month' })], expect: 'ok' },
        { name: 'per what', ops: [op('prices.set', { item: 'Coffee', cents: 450, per: 'sip' })], expect: 'invalid' },
        { name: 'a pint at the bar', setup: [op('place.create', { name: 'Bar' }, 2)], ops: [op('prices.offer', { place: 'Bar', item: 'Pint', cents: 800 })], expect: 'ok' },
        { name: 'no such venue', ops: [op('prices.offer', { place: 'Bar', item: 'Pint', cents: 800 })], expect: 'not_found' },
        { name: 'a fancy place', setup: [op('place.create', { name: 'Bistro' }, 2)], ops: [op('prices.level', { place: 'Bistro', priceLevel: '$$$' })], expect: 'ok' },
        { name: 'levels are dollar signs', setup: [op('place.create', { name: 'Bistro' }, 2)], ops: [op('prices.level', { place: 'Bistro', priceLevel: 'cheap' })], expect: 'invalid' },
    ],
};
