// Actor: who is in the story. Identity is the id; names can change and can repeat, so a name alone never picks
// an actor when two share it.
//
// Actor 1.1.0 (P06.4, legacy char.add, char.set name, char.remove): the story (a model) may add someone, never under a
// name someone already has, and rename someone, never to a name another has; someone can leave the story
// (actor.remove), which every module that holds records about them must let go of first (person.remove does that).
import { z } from 'zod';
import type { ModuleDef } from '@cn2/core';
import { Name, Ref, findOne, no, op, same } from './shared.ts';

const ActorRec = z.strictObject({ id: z.string(), name: z.string() });
const State = z.strictObject({ actors: z.record(z.string(), ActorRec) });
type State = z.infer<typeof State>;

function actorModule(version: '1.0.0' | '1.1.0'): ModuleDef<State> {
    const v11 = version === '1.1.0';
    const named = (s: State, name: string, except?: string) => Object.values(s.actors).filter(a => a.id !== except && same(a.name, name));
    return {
    id: 'actor', version, engine: '^1.0.0',
    summary: 'People in the story: identity and name. References stay valid through a rename.',
    state: State, initial: { actors: {} },
    commands: {
        'actor.create': {
            summary: 'Add an actor with a name. Names may repeat; ids never do.',
            schema: 1, payload: z.strictObject({ name: Name }),
            permissions: v11 ? ['owner', 'system', 'model'] : ['owner', 'system'],
            plan: (c, p: { name: string }) => {
                const taken = c.role === 'model' ? named(c.state, p.name) : [];
                if (taken.length) return no('payload.name', `${p.name} is already in the story`, 'refused', taken.map(a => ({ id: a.id, name: a.name })));
                return { events: [{ type: 'actor.created', data: { id: c.newId(), name: p.name } }] };
            },
        },
        'actor.rename': {
            summary: 'Give an actor a new name. Everything that refers to the actor keeps referring to it.',
            schema: 1, payload: z.strictObject({ actor: Ref, name: Name }),
            permissions: v11 ? ['owner', 'system', 'model'] : ['owner', 'system'],
            plan: (c, p: { actor: string; name: string }) => {
                const a = findOne(c.state.actors, p.actor, 'actor', 'payload.actor');
                if ('refuse' in a) return a;
                const taken = c.role === 'model' ? named(c.state, p.name, a.id) : [];
                if (taken.length) return no('payload.name', `someone else is called ${p.name}`, 'refused', taken.map(x => ({ id: x.id, name: x.name })));
                return { events: [{ type: 'actor.renamed', data: { id: a.id, name: p.name } }] };
            },
        },
        ...(v11 ? {
            'actor.remove': {
                summary: 'Someone leaves the story. Refused while a module still holds records about them: person.remove lets go of those first.',
                schema: 1, payload: z.strictObject({ actor: Ref }), permissions: ['owner', 'system'],
                plan: (c: { state: State }, p: { actor: string }) => {
                    const a = findOne(c.state.actors, p.actor, 'actor', 'payload.actor');
                    if ('refuse' in a) return a;
                    return { events: [{ type: 'actor.removed', data: { ...c.state.actors[a.id]! } }] };
                },
            },
        } : {}),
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
        ...(v11 ? {
            'actor.removed': {
                summary: 'Someone left the story.', data: ActorRec,
                reduce: (s: State, d: { id: string }) => { const actors = { ...s.actors }; delete actors[d.id]; return { actors }; },
                affected: (d: { id: string }) => [d.id],
            },
        } : {}),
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
        ...(v11 ? [
            { name: 'the story adds a stranger', role: 'model' as const, ops: [op('actor.create', { name: 'Mara' })], expect: 'ok' as const },
            { name: 'the story cannot add a second Robin', role: 'model' as const, setup: [op('actor.create', { name: 'Robin' })], ops: [op('actor.create', { name: 'robin' })], expect: 'refused' as const },
            { name: 'Robin leaves the story', setup: [op('actor.create', { name: 'Robin' })], ops: [op('actor.remove', { actor: 'Robin' })], expect: 'ok' as const },
            { name: 'not the story\'s to remove', role: 'model' as const, setup: [op('actor.create', { name: 'Robin' })], ops: [op('actor.remove', { actor: 'Robin' })], expect: 'forbidden' as const },
        ] : []),
    ],
    ...(v11 ? { migration: { summary: 'Up from 1.0.0: the same people; the story may add and rename them, and someone can leave. Down: the same people.', up: (prev: unknown) => structuredClone(prev), down: (cur: unknown) => structuredClone(cur) } } : {}),
    };
}

export const actor = actorModule('1.0.0');
export const actor110 = actorModule('1.1.0');
