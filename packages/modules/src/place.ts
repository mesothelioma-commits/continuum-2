// Place: where things are. Places have names; each actor is in at most one place. Version 1.1.0 adds a kind
// (indoor or outdoor) to every place; its migration fills in "indoor" going up and drops the kind going down.
import { z } from 'zod';
import type { ModuleDef, Operation } from '@cn2/core';
import { Name, Ref, findOne, op } from './shared.ts';

const Kind = z.enum(['indoor', 'outdoor']);
type PlaceRec = { id: string; name: string; kind?: 'indoor' | 'outdoor' };
type State = { places: Record<string, PlaceRec>; at: Record<string, string> };
const Settings = z.strictObject({ arrivalPlace: Name.optional() });

function placeModule(version: '1.0.0' | '1.1.0'): ModuleDef<State> {
    const kinds = version !== '1.0.0';
    const Rec = kinds ? z.strictObject({ id: z.string(), name: z.string(), kind: Kind }) : z.strictObject({ id: z.string(), name: z.string() });
    const State = z.strictObject({ places: z.record(z.string(), Rec), at: z.record(z.string(), z.string()) }) as unknown as z.ZodType<State>;
    const createPayload = kinds ? z.strictObject({ name: Name, kind: Kind.optional() }) : z.strictObject({ name: Name });
    return {
        id: 'place', version, engine: '^1.0.0',
        summary: kinds ? 'Named places, indoor or outdoor, and which place each actor is in.' : 'Named places and which place each actor is in.',
        requires: { actor: '^1.0.0' },
        state: State, initial: { places: {}, at: {} },
        settings: { schema: Settings, defaults: {} },
        commands: {
            'place.create': {
                summary: kinds ? 'Add a place with a name and, optionally, a kind (indoor unless given).' : 'Add a place with a name.',
                schema: 1, payload: createPayload, permissions: ['owner', 'system'],
                plan: (c, p: { name: string; kind?: 'indoor' | 'outdoor' }) => ({ events: [{ type: 'place.created', data: kinds ? { id: c.newId(), name: p.name, kind: p.kind ?? 'indoor' } : { id: c.newId(), name: p.name } }] }),
            },
            'place.move': {
                summary: 'Move an actor to a place.',
                schema: 1, payload: z.strictObject({ actor: Ref, to: Ref }), permissions: ['owner', 'player', 'system'],
                plan: (c, p: { actor: string; to: string }) => {
                    const who = c.read.select<{ id: string } | { refuse: never }>('actor', 'find', p.actor, 'payload.actor');
                    if ('refuse' in who) return who;
                    const where = findOne(c.state.places, p.to, 'place', 'payload.to');
                    if ('refuse' in where) return where;
                    if (c.state.at[who.id] === where.id) return { events: [] };
                    return { events: [{ type: 'place.entered', data: { actor: who.id, place: where.id } }] };
                },
            },
        },
        events: {
            'place.created': {
                summary: 'A place exists.', data: Rec,
                reduce: (s, d: PlaceRec) => ({ ...s, places: { ...s.places, [d.id]: { ...d } } }),
                affected: (d: PlaceRec) => [d.id],
            },
            'place.entered': {
                summary: 'An actor is now in a place.', data: z.strictObject({ actor: z.string(), place: z.string() }),
                reduce: (s, d: { actor: string; place: string }) => ({ ...s, at: { ...s.at, [d.actor]: d.place } }),
                affected: (d: { actor: string; place: string }) => [d.actor, d.place],
            },
        },
        selectors: {
            exists: (s, id: string) => Object.hasOwn(s.places, id),
            get: (s, id: string) => s.places[id] ?? null,
            all: s => Object.values(s.places),
            placeOf: (s, actorId: string) => s.at[actorId] ?? null,
            find: (s, ref: string, field: string) => findOne(s.places, ref, 'place', field),
        },
        hooks: [{
            on: 'actor.created',
            summary: 'With the arrivalPlace setting, a new actor starts in that place.',
            react: (c, d: { id: string }): Operation[] => {
                const name = (c.settings as z.infer<typeof Settings>).arrivalPlace;
                return name ? [op('place.move', { actor: d.id, to: name })] : [];
            },
        }],
        invariants: (s, read) => [
            ...Object.entries(s.at).filter(([a]) => !read.select('actor', 'exists', a)).map(([a]) => `actor ${a} is placed but does not exist`),
            ...Object.entries(s.at).filter(([, p]) => !Object.hasOwn(s.places, p)).map(([a, p]) => `actor ${a} is in unknown place ${p}`),
        ],
        modelView: s => ({ places: Object.values(s.places).map(p => ({ id: p.id, name: p.name, ...(p.kind ? { kind: p.kind } : {}) })), at: { ...s.at } }),
        modelFields: kinds ? ['places.id', 'places.name', 'places.kind', 'at'] : ['places.id', 'places.name', 'at'],
        ...(kinds ? {
            migration: {
                summary: 'Up: every place becomes indoor. Down: the kind is dropped.',
                up: (prev: unknown) => { const s = prev as State; return { ...s, places: Object.fromEntries(Object.entries(s.places).map(([k, p]) => [k, { ...p, kind: 'indoor' }])) }; },
                down: (cur: unknown) => { const s = cur as State; return { ...s, places: Object.fromEntries(Object.entries(s.places).map(([k, p]) => [k, { id: p.id, name: p.name }])) }; },
            },
        } : {}),
        examples: [
            { name: 'add a place', ops: [op('place.create', kinds ? { name: 'Garden', kind: 'outdoor' } : { name: 'Kitchen' })], expect: 'ok' },
            { name: 'walk into the kitchen', setup: [op('actor.create', { name: 'Robin' }), op('place.create', { name: 'Kitchen' })], ops: [op('place.move', { actor: 'Robin', to: 'Kitchen' })], expect: 'ok' },
            { name: 'no such place', setup: [op('actor.create', { name: 'Robin' })], ops: [op('place.move', { actor: 'Robin', to: 'Attic' })], expect: 'not_found' },
            { name: 'two kitchens: refused with both as candidates', setup: [op('actor.create', { name: 'Robin' }), op('place.create', { name: 'Kitchen' }), op('place.create', { name: 'Kitchen' })], ops: [op('place.move', { actor: 'Robin', to: 'Kitchen' })], expect: 'ambiguous' },
        ],
    };
}

export const place100 = placeModule('1.0.0');
export const place110 = placeModule('1.1.0');
