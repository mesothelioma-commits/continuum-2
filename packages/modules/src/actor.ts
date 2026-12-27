// Actor: who is in the story. Identity is the id; names can change and can repeat, so a name alone never picks
// an actor when two share it.
import { z } from 'zod';
import type { ModuleDef } from '@cn2/core';
import { Name, Ref, findOne, op } from './shared.ts';

const ActorRec = z.strictObject({ id: z.string(), name: z.string() });
const State = z.strictObject({ actors: z.record(z.string(), ActorRec) });
type State = z.infer<typeof State>;

export const actor: ModuleDef<State> = {
    id: 'actor', version: '1.0.0', engine: '^1.0.0',
    summary: 'People in the story: identity and name. References stay valid through a rename.',
    state: State, initial: { actors: {} },
    commands: {
        'actor.create': {
            summary: 'Add an actor with a name. Names may repeat; ids never do.',
            schema: 1, payload: z.strictObject({ name: Name }),
            permissions: ['owner', 'system'],
            plan: (c, p: { name: string }) => ({ events: [{ type: 'actor.created', data: { id: c.newId(), name: p.name } }] }),
        },
        'actor.rename': {
            summary: 'Give an actor a new name. Everything that refers to the actor keeps referring to it.',
            schema: 1, payload: z.strictObject({ actor: Ref, name: Name }),
            permissions: ['owner', 'system'],
            plan: (c, p: { actor: string; name: string }) => {
                const a = findOne(c.state.actors, p.actor, 'actor', 'payload.actor');
                if ('refuse' in a) return a;
                return { events: [{ type: 'actor.renamed', data: { id: a.id, name: p.name } }] };
            },
        },
    },
    events: {
        'actor.created': {
            summary: 'An actor joined the story.', data: ActorRec,
            reduce: (s, d: { id: string; name: string }) => ({ actors: { ...s.actors, [d.id]: { id: d.id, name: d.name } } }),
            affected: (d: { id: string }) => [d.id],
        },
        'actor.renamed': {
            summary: 'An actor has a new name.', data: ActorRec,
            reduce: (s, d: { id: string; name: string }) => ({ actors: { ...s.actors, [d.id]: { ...s.actors[d.id]!, name: d.name } } }),
            affected: (d: { id: string }) => [d.id],
        },
    },
    selectors: {
        exists: (s, id: string) => Object.hasOwn(s.actors, id),
        get: (s, id: string) => s.actors[id] ?? null,
        all: s => Object.values(s.actors),
        /** { id } or { refuse } with candidates; see findOne. */
        find: (s, ref: string, field: string) => findOne(s.actors, ref, 'actor', field),
    },
    invariants: s => Object.entries(s.actors).filter(([k, a]) => k !== a.id).map(([k]) => `actor ${k} is filed under the wrong id`),
    modelView: s => Object.values(s.actors).map(a => ({ id: a.id, name: a.name })), modelFields: ['id', 'name'],
    examples: [
        { name: 'add an actor', ops: [op('actor.create', { name: 'Robin' })], expect: 'ok' },
        { name: 'rename keeps the id', setup: [op('actor.create', { name: 'Robin' })], ops: [op('actor.rename', { actor: 'Robin', name: 'Rob' })], expect: 'ok' },
        { name: 'two actors share a name: refused with both as candidates', setup: [op('actor.create', { name: 'Robin' }), op('actor.create', { name: 'Robin' })], ops: [op('actor.rename', { actor: 'robin', name: 'Rob' })], expect: 'ambiguous' },
        { name: 'nobody by that name', ops: [op('actor.rename', { actor: 'Nobody', name: 'X' })], expect: 'not_found' },
        { name: 'players cannot add actors', role: 'player', ops: [op('actor.create', { name: 'Eve' })], expect: 'forbidden' },
    ],
};
