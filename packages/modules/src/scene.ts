// Scene 1.0.0 (P06.1, legacy scene.set): where the story is now and what is happening, and who the player's character
// is. The scene is where the player is: when it moves on from where the player was, everyone there comes along, except
// someone met at a business with staff (a studio, shop, clinic…) who works there and stays. The player's character
// finds the places they go to (and the places those are in). Follows Continuum Next 0.99.160 (src/state/ops.js
// scene.set, sceneCarries, moveTo), except that an unknown place is refused (create it first, in the same batch)
// instead of being guessed from similar names or made up, and a summary is never read for clothing.
import { z } from 'zod';
import type { ModuleDef, Operation, PlanCtx } from '@cn2/core';
import { Ref, Text, no, op } from './shared.ts';

const STAFFED = new Set(['studio', 'shop', 'clinic', 'salon', 'tattoo', 'boutique', 'office', 'gym', 'gallery', 'books', 'library', 'bakery', 'café', 'garage', 'gas', 'market']);
const State = z.strictObject({ place: z.string().nullable(), summary: z.string(), player: z.string().nullable(), origin: z.record(z.string(), z.string()) });
type State = z.infer<typeof State>;
type Ctx = PlanCtx<State>;
type Found = { id: string } | { refuse: never };

export const scene: ModuleDef<State> = {
    id: 'scene', version: '1.0.0', engine: '^1.0.0',
    summary: 'Where the story is now, what is happening, and who the player\'s character is. Moving the scene brings along whoever was there with the player.',
    requires: { actor: '^1.0.0', place: '^1.2.0' },
    state: State, initial: { place: null, summary: '', player: null, origin: {} },
    commands: {
        'scene.set': {
            summary: 'Move the scene to a place (empty: nowhere) and/or say what is happening. When it moves on from where the player is, those there come along (carry: false, for a campaign setting the stage, moves nobody).',
            schema: 1, payload: z.strictObject({ place: z.union([Ref, z.literal('')]).optional(), summary: Text(4000).optional(), carry: z.literal(false).optional() }),
            permissions: ['owner', 'player', 'system', 'model'],
            plan: (c: Ctx, p: { place?: string; summary?: string; carry?: false }) => {
                if (p.place === undefined && p.summary === undefined) return no('payload', 'say where the scene is or what is happening', 'invalid');
                const was = c.state.place;
                let to = was;
                if (p.place !== undefined) {
                    if (p.place === '') to = null;
                    else { const f = c.read.select<Found>('place', 'find', p.place, 'payload.place'); if ('refuse' in f) return f; to = f.id; }
                }
                const proposals: Operation[] = [];
                const pl = c.state.player;
                if (p.carry !== false && was && to && to !== was && pl && c.read.select<string | null>('place', 'placeOf', pl) === was) {
                    const staffed = STAFFED.has(c.read.select<{ sort: string }>('place', 'get', was).sort);
                    for (const a of c.read.select<string[]>('place', 'here', was)) {
                        if (a !== pl && staffed && c.state.origin[a] === was) continue;
                        proposals.push(op('place.move', { actor: a, to }));
                    }
                }
                return { events: [{ type: 'scene.changed', data: { place: to, summary: p.summary ?? (to === was ? c.state.summary : '') } }], proposals };
            },
        },
        'scene.player': {
            summary: 'Say who the player\'s character is (empty: nobody). Set by the campaign or by hand, never by a model.',
            schema: 1, payload: z.strictObject({ actor: z.union([Ref, z.literal('')]) }), permissions: ['owner', 'system'],
            plan: (c: Ctx, p: { actor: string }) => {
                let id: string | null = null;
                if (p.actor) { const f = c.read.select<Found>('actor', 'find', p.actor, 'payload.actor'); if ('refuse' in f) return f; id = f.id; }
                return { events: [{ type: 'scene.player_set', data: { actor: id } }] };
            },
        },
        'scene.origin': {
            summary: 'Where someone first turned up (staff stay at their work; empty: forgotten). Recorded by the engine.',
            schema: 1, payload: z.strictObject({ actor: Ref, place: z.union([Ref, z.literal('')]) }), permissions: ['system'],
            plan: (c: Ctx, p: { actor: string; place: string }) => {
                const a = c.read.select<Found>('actor', 'find', p.actor, 'payload.actor');
                if ('refuse' in a) return a;
                if (!p.place) return { events: [{ type: 'scene.origin_set', data: { actor: a.id, place: null } }] };
                const f = c.read.select<Found>('place', 'find', p.place, 'payload.place');
                if ('refuse' in f) return f;
                return { events: [{ type: 'scene.origin_set', data: { actor: a.id, place: f.id } }] };
            },
        },
    },
    events: {
        'scene.changed': {
            summary: 'The scene is in a place (or nowhere) and this is happening.', data: z.strictObject({ place: z.string().nullable(), summary: z.string() }),
            reduce: (s, d: { place: string | null; summary: string }) => ({ ...s, place: d.place, summary: d.summary }),
            affected: (d: { place: string | null }) => (d.place ? [d.place] : []),
        },
        'scene.player_set': { summary: 'The player\'s character is this actor (or nobody).', data: z.strictObject({ actor: z.string().nullable() }), reduce: (s, d: { actor: string | null }) => ({ ...s, player: d.actor }) },
        'scene.origin_set': {
            summary: 'Where someone first turned up (null: forgotten).', data: z.strictObject({ actor: z.string(), place: z.string().nullable() }),
            reduce: (s, d: { actor: string; place: string | null }) => { const origin = { ...s.origin }; if (d.place) origin[d.actor] = d.place; else delete origin[d.actor]; return { ...s, origin }; },
        },
    },
    selectors: {
        place: s => s.place,
        summary: s => s.summary,
        player: s => s.player,
        isPlayer: (s, id: string) => s.player === id,
        origin: (s, id: string) => s.origin[id] ?? null,
        origins: s => Object.entries(s.origin).sort(),
    },
    hooks: [
        {
            on: 'place.entered',
            summary: 'Someone other than the player turning up somewhere for the first time is from there; the player finds the place they go to and the places it is in.',
            react: (c, d: { actor: string; place: string; from: string | null }): Operation[] => {
                if (c.read.select<boolean>('scene', 'isPlayer', d.actor)) {
                    const reveal = c.read.select<string[]>('place', 'up', d.place).filter(x => c.read.select<{ hidden?: true }>('place', 'get', x).hidden).map(x => op('place.update', { place: x, hidden: false }));
                    // scene.set has already installed its new summary before carrying the party.
                    if (d.from && c.read.select('scene', 'place') !== d.place)
                        reveal.push(op('scene.set', { place: d.place, carry: false }));
                    return reveal;
                }
                return c.read.select<string | null>('scene', 'origin', d.actor) ? [] : [op('scene.origin', { actor: d.actor, place: d.place })];
            },
        },
        {
            on: 'place.removed',
            summary: 'A scene in a place that is removed is nowhere now; nobody is from there any more.',
            react: (c, d: { id: string }): Operation[] => [
                ...(c.read.select<string | null>('scene', 'place') === d.id ? [op('scene.set', { place: '' })] : []),
                ...c.read.select<Array<[string, string]>>('scene', 'origins').filter(([, p]) => p === d.id).map(([a]) => op('scene.origin', { actor: a, place: '' })),
            ],
        },
    ],
    invariants: (s, read) => [
        ...(s.place && !read.select('place', 'exists', s.place) ? [`the scene is in unknown place ${s.place}`] : []),
        ...(s.player && !read.select('actor', 'exists', s.player) ? [`the player is unknown actor ${s.player}`] : []),
        ...Object.entries(s.origin).filter(([a, p]) => !read.select('actor', 'exists', a) || !read.select('place', 'exists', p)).map(([a]) => `origin of ${a} names an unknown actor or place`),
    ],
    modelView: s => ({ place: s.place, summary: s.summary, player: s.player }), modelFields: ['place', 'summary', 'player'],
    examples: (() => {
        const flat = [op('actor.create', { name: 'Sam' }), op('actor.create', { name: 'Robin' }), op('place.create', { name: 'Lounge' }, 2), op('place.create', { name: 'Bedroom' }, 2), op('scene.player', { actor: 'Sam' }), op('place.move', { actor: 'Sam', to: 'Lounge' }), op('place.move', { actor: 'Robin', to: 'Lounge' }), op('scene.set', { place: 'Lounge' })];
        return [
            { name: 'the scene moves to the bedroom, and Robin comes along', setup: flat, ops: [op('scene.set', { place: 'Bedroom', summary: 'Getting ready for bed' })], expect: 'ok' as const },
            { name: 'no such place', setup: flat, ops: [op('scene.set', { place: 'Attic' })], expect: 'not_found' as const },
            { name: 'say something', setup: flat, ops: [op('scene.set', {})], expect: 'invalid' as const },
            { name: 'Sam is the player', setup: [op('actor.create', { name: 'Sam' })], ops: [op('scene.player', { actor: 'Sam' })], expect: 'ok' as const },
            { name: 'a model cannot choose the player', role: 'model' as const, setup: [op('actor.create', { name: 'Sam' })], ops: [op('scene.player', { actor: 'Sam' })], expect: 'forbidden' as const },
            { name: 'where Robin first turned up', role: 'system' as const, setup: [op('actor.create', { name: 'Robin' }), op('place.create', { name: 'Shop', sort: 'shop' }, 2)], ops: [op('scene.origin', { actor: 'Robin', place: 'Shop' })], expect: 'ok' as const },
        ];
    })(),
};
