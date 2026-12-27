// Item: things that can be held. Each item has at most one live holder (an actor, a place or another item) and,
// separately, an owner; moving an item never changes its owner. Containers cannot end up inside themselves. A
// handoff needs both people in the same place, so nothing passes through a wall.
import { z } from 'zod';
import type { ModuleDef, PlanCtx, PlanOutcome, Reader } from '@cn2/core';
import { Name, Ref, findOne, op } from './shared.ts';

const Holder = z.strictObject({ kind: z.enum(['actor', 'place', 'item']), id: z.string() });
type Holder = z.infer<typeof Holder>;
const ItemRec = z.strictObject({ id: z.string(), name: z.string(), holder: Holder.nullable(), owner: z.string().nullable() });
type ItemRec = z.infer<typeof ItemRec>;
const State = z.strictObject({ items: z.record(z.string(), ItemRec) });
type State = z.infer<typeof State>;
type Ctx = PlanCtx<State>;

const findItem = (c: Ctx, ref: string, field: string) => findOne(c.state.items, ref, 'item', field);
const findActor = (c: Ctx, ref: string, field: string) => c.read.select<{ id: string } | { refuse: never }>('actor', 'find', ref, field);
const nameOf = (read: Reader, kind: 'actor' | 'place', id: string) => (read.select<{ name: string } | null>(kind, 'get', id))?.name ?? id;
const moved = (item: string, to: Holder | null): PlanOutcome => ({ events: [{ type: 'item.moved', data: { item, to } }] });

/** Whether putting `item` into `container` would make the item contain itself. */
function wouldCycle(items: State['items'], item: string, container: string): boolean {
    for (let at: string | null = container, n = 0; at && n <= Object.keys(items).length; n++) {
        if (at === item) return true;
        const h: Holder | null = items[at]?.holder ?? null;
        at = h?.kind === 'item' ? h.id : null;
    }
    return false;
}

export const item: ModuleDef<State> = {
    id: 'item', version: '1.0.0', engine: '^1.0.0',
    summary: 'Things: one live holder each (actor, place or container), an owner that moving never changes, no container inside itself.',
    requires: { actor: '^1.0.0', place: '^1.0.0' },
    state: State, initial: { items: {} },
    commands: {
        'item.create': {
            summary: 'Add an item, optionally held by an actor, lying in a place, or inside another item, and optionally owned by an actor.',
            schema: 1,
            payload: z.strictObject({ name: Name, holder: z.strictObject({ kind: z.enum(['actor', 'place', 'item']), ref: Ref }).optional(), owner: Ref.optional() }),
            permissions: ['owner', 'system'],
            plan: (c: Ctx, p: { name: string; holder?: { kind: Holder['kind']; ref: string }; owner?: string }) => {
                let holder: Holder | null = null;
                if (p.holder) {
                    const f = p.holder.kind === 'actor' ? findActor(c, p.holder.ref, 'payload.holder.ref')
                        : p.holder.kind === 'place' ? c.read.select<{ id: string } | { refuse: never }>('place', 'find', p.holder.ref, 'payload.holder.ref')
                            : findItem(c, p.holder.ref, 'payload.holder.ref');
                    if ('refuse' in f) return f;
                    holder = { kind: p.holder.kind, id: f.id };
                }
                let owner: string | null = null;
                if (p.owner) { const o = findActor(c, p.owner, 'payload.owner'); if ('refuse' in o) return o; owner = o.id; }
                return { events: [{ type: 'item.created', data: { id: c.newId(), name: p.name, holder, owner } }] };
            },
        },
        'item.give': {
            summary: 'The actor holding an item hands it to another actor in the same place. The owner does not change.',
            schema: 1, payload: z.strictObject({ item: Ref, to: Ref }), permissions: ['owner', 'player', 'system'],
            plan: (c: Ctx, p: { item: string; to: string }) => {
                const it = findItem(c, p.item, 'payload.item');
                if ('refuse' in it) return it;
                const to = findActor(c, p.to, 'payload.to');
                if ('refuse' in to) return to;
                const h = c.state.items[it.id]!.holder;
                if (h?.kind !== 'actor') return { refuse: { code: 'refused', field: 'payload.item', message: 'nobody is holding that item' } };
                if (h.id === to.id) return { refuse: { code: 'refused', field: 'payload.to', message: 'they already hold it' } };
                const [a, b] = [c.read.select<string | null>('place', 'placeOf', h.id), c.read.select<string | null>('place', 'placeOf', to.id)];
                if (a !== null && b !== null && a !== b) {
                    return { refuse: { code: 'refused', field: 'payload.to', message: `out of reach: ${nameOf(c.read, 'actor', h.id)} is in ${nameOf(c.read, 'place', a)} and ${nameOf(c.read, 'actor', to.id)} is in ${nameOf(c.read, 'place', b)}` } };
                }
                return moved(it.id, { kind: 'actor', id: to.id });
            },
        },
        'item.put': {
            summary: 'Put an item inside another item (a container). Refused if the container is inside the item.',
            schema: 1, payload: z.strictObject({ item: Ref, into: Ref }), permissions: ['owner', 'player', 'system'],
            plan: (c: Ctx, p: { item: string; into: string }) => {
                const it = findItem(c, p.item, 'payload.item');
                if ('refuse' in it) return it;
                const into = findItem(c, p.into, 'payload.into');
                if ('refuse' in into) return into;
                if (wouldCycle(c.state.items, it.id, into.id)) return { refuse: { code: 'refused', field: 'payload.into', message: 'an item cannot go inside itself' } };
                return moved(it.id, { kind: 'item', id: into.id });
            },
        },
        'item.drop': {
            summary: 'The holder puts an item down in the place they are in.',
            schema: 1, payload: z.strictObject({ item: Ref }), permissions: ['owner', 'player', 'system'],
            plan: (c: Ctx, p: { item: string }) => {
                const it = findItem(c, p.item, 'payload.item');
                if ('refuse' in it) return it;
                const h = c.state.items[it.id]!.holder;
                if (h?.kind !== 'actor') return { refuse: { code: 'refused', field: 'payload.item', message: 'nobody is holding that item' } };
                const where = c.read.select<string | null>('place', 'placeOf', h.id);
                if (where === null) return { refuse: { code: 'refused', field: 'payload.item', message: `${nameOf(c.read, 'actor', h.id)} is not in any place` } };
                return moved(it.id, { kind: 'place', id: where });
            },
        },
        'item.take': {
            summary: 'An actor picks up an item lying in the place they are in.',
            schema: 1, payload: z.strictObject({ item: Ref, actor: Ref }), permissions: ['owner', 'player', 'system'],
            plan: (c: Ctx, p: { item: string; actor: string }) => {
                const it = findItem(c, p.item, 'payload.item');
                if ('refuse' in it) return it;
                const who = findActor(c, p.actor, 'payload.actor');
                if ('refuse' in who) return who;
                const h = c.state.items[it.id]!.holder;
                if (h?.kind !== 'place') return { refuse: { code: 'refused', field: 'payload.item', message: 'that item is not lying anywhere' } };
                if (c.read.select<string | null>('place', 'placeOf', who.id) !== h.id) return { refuse: { code: 'refused', field: 'payload.actor', message: `out of reach: it is in ${nameOf(c.read, 'place', h.id)}` } };
                return moved(it.id, { kind: 'actor', id: who.id });
            },
        },
    },
    events: {
        'item.created': {
            summary: 'An item exists.', data: ItemRec,
            reduce: (s, d: ItemRec) => ({ items: { ...s.items, [d.id]: { ...d } } }),
            affected: (d: ItemRec) => [d.id],
        },
        'item.moved': {
            summary: 'An item has a new holder (or none).', data: z.strictObject({ item: z.string(), to: Holder.nullable() }),
            reduce: (s, d: { item: string; to: Holder | null }) => ({ items: { ...s.items, [d.item]: { ...s.items[d.item]!, holder: d.to } } }),
            affected: (d: { item: string; to: Holder | null }) => d.to ? [d.item, d.to.id] : [d.item],
        },
    },
    selectors: {
        exists: (s, id: string) => Object.hasOwn(s.items, id),
        get: (s, id: string) => s.items[id] ?? null,
        all: s => Object.values(s.items),
        heldBy: (s, id: string) => Object.values(s.items).filter(i => i.holder?.id === id).map(i => i.id),
        find: (s, ref: string, field: string) => findOne(s.items, ref, 'item', field),
    },
    invariants: (s, read) => {
        const out: string[] = [];
        for (const i of Object.values(s.items)) {
            if (!i.name) out.push(`item ${i.id} has no name`);
            const h = i.holder;
            if (h && !(h.kind === 'item' ? Object.hasOwn(s.items, h.id) : read.select(h.kind, 'exists', h.id))) out.push(`item ${i.id} is held by unknown ${h.kind} ${h.id}`);
            if (h?.kind === 'item' && wouldCycle(s.items, i.id, h.id)) out.push(`item ${i.id} is inside itself`);
            if (i.owner !== null && !read.select('actor', 'exists', i.owner)) out.push(`item ${i.id} is owned by unknown actor ${i.owner}`);
        }
        return out;
    },
    modelView: s => Object.values(s.items).map(i => ({ id: i.id, name: i.name, holder: i.holder })), modelFields: ['id', 'name', 'holder'],
    examples: [
        { name: 'a mug in Robin\'s hand', setup: [op('actor.create', { name: 'Robin' })], ops: [op('item.create', { name: 'mug', holder: { kind: 'actor', ref: 'Robin' }, owner: 'Robin' })], expect: 'ok' },
        {
            name: 'golden handoff: Robin gives Sam the mug in the kitchen; Robin still owns it',
            setup: [op('actor.create', { name: 'Robin' }), op('actor.create', { name: 'Sam' }), op('place.create', { name: 'Kitchen' }), op('place.move', { actor: 'Robin', to: 'Kitchen' }), op('place.move', { actor: 'Sam', to: 'Kitchen' }), op('item.create', { name: 'mug', holder: { kind: 'actor', ref: 'Robin' }, owner: 'Robin' })],
            ops: [op('item.give', { item: 'mug', to: 'Sam' })], expect: 'ok',
        },
        {
            name: 'no handoff through a wall',
            setup: [op('actor.create', { name: 'Robin' }), op('actor.create', { name: 'Sam' }), op('place.create', { name: 'Kitchen' }), op('place.create', { name: 'Garden' }), op('place.move', { actor: 'Robin', to: 'Kitchen' }), op('place.move', { actor: 'Sam', to: 'Garden' }), op('item.create', { name: 'mug', holder: { kind: 'actor', ref: 'Robin' } })],
            ops: [op('item.give', { item: 'mug', to: 'Sam' })], expect: 'refused',
        },
        {
            name: 'ambiguous item: two mugs, refused with both as candidates',
            setup: [op('actor.create', { name: 'Robin' }), op('actor.create', { name: 'Sam' }), op('item.create', { name: 'mug', holder: { kind: 'actor', ref: 'Robin' } }), op('item.create', { name: 'Mug', holder: { kind: 'actor', ref: 'Robin' } })],
            ops: [op('item.give', { item: 'mug', to: 'Sam' })], expect: 'ambiguous',
        },
        {
            name: 'a box goes in a bag; the bag cannot then go in the box',
            setup: [op('actor.create', { name: 'Robin' }), op('item.create', { name: 'bag', holder: { kind: 'actor', ref: 'Robin' } }), op('item.create', { name: 'box', holder: { kind: 'actor', ref: 'Robin' } }), op('item.put', { item: 'box', into: 'bag' })],
            ops: [op('item.put', { item: 'bag', into: 'box' })], expect: 'refused',
        },
        { name: 'put a box in a bag', setup: [op('actor.create', { name: 'Robin' }), op('item.create', { name: 'bag', holder: { kind: 'actor', ref: 'Robin' } }), op('item.create', { name: 'box' })], ops: [op('item.put', { item: 'box', into: 'bag' })], expect: 'ok' },
        {
            name: 'drop the keys in the hall, then pick them up',
            setup: [op('actor.create', { name: 'Robin' }), op('place.create', { name: 'Hall' }), op('place.move', { actor: 'Robin', to: 'Hall' }), op('item.create', { name: 'keys', holder: { kind: 'actor', ref: 'Robin' } })],
            ops: [op('item.drop', { item: 'keys' }), op('item.take', { item: 'keys', actor: 'Robin' })], expect: 'ok',
        },
        {
            name: 'no pickup from another room',
            setup: [op('actor.create', { name: 'Robin' }), op('place.create', { name: 'Hall' }), op('place.create', { name: 'Attic' }), op('place.move', { actor: 'Robin', to: 'Attic' }), op('item.create', { name: 'keys', holder: { kind: 'place', ref: 'Hall' } })],
            ops: [op('item.take', { item: 'keys', actor: 'Robin' })], expect: 'refused',
        },
        { name: 'an unknown field is refused', setup: [op('actor.create', { name: 'Robin' })], ops: [op('item.create', { name: 'mug', colour: 'blue' })], expect: 'unknown_field' },
    ],
};
