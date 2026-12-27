// P05.3 the exemplar modules (clock, actor, place, item) through the whole pipeline: plan a batch, record its
// events in a history, replay. The golden handoff and the ambiguous-item control, no handoff through a wall,
// renames that keep references, containers that cannot hold themselves, a hook driven by a setting, the
// model-visible subset, and bundle changes (update with migration, disable and re-enable, roll back) recorded in
// history and replayed exactly. All data is made up.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
    canonical, modelView, plan, replay, runtime, validate, InvalidEvent,
    type Bundle, type EventBody, type HistoryEvent, type Operation, type Problem, type State,
} from '@cn2/core';
import { CATALOG, MUG_TEMPLATE, op, worldView } from '@cn2/modules';

/** A tiny in-memory branch: plan at the head, append the event, replay. */
function branch() {
    const events: HistoryEvent[] = [];
    let n = 0;
    const state = (): State => replay(CATALOG, events);
    const append = (body: EventBody) => { validate(CATALOG, events, body); events.push({ seq: events.length + 1, id: `e${events.length + 1}`, body }); };
    const run = (ops: Operation[], role: 'owner' | 'player' = 'owner'): { ok: true } | { ok: false; errors: readonly Problem[] } => {
        const s = state();
        const r = plan(CATALOG, s.bundle, s.world, { ops, role, actorId: null, newId: () => `x${++n}` });
        if (!r.ok) return r;
        append({ type: 'module', ops: [...r.ops], events: [...r.events] });
        return { ok: true };
    };
    const bundle = (action: 'install' | 'update' | 'disable' | 'rollback' | 'set', b: Bundle) => append({ type: 'modules.changed', action, bundle: b.map(e => ({ ...e })) });
    return { events, state, run, bundle, view: () => worldView(state()) };
}
const idOf = (v: ReturnType<typeof worldView>, name: string) => v.entities.find(e => e.name === name)!.id;
const holderName = (v: ReturnType<typeof worldView>, item: string) => { const h = v.entities.find(e => e.id === idOf(v, item))!.holder; return [...v.entities, ...v.places].find(e => e.id === h)?.name ?? null; };
const codes = (r: { ok: boolean; errors?: readonly Problem[] }) => r.ok ? [] : r.errors!.map(e => e.code);

test('P05.3 golden handoff: Robin gives Sam the mug in the kitchen; one event; the owner stays Robin', () => {
    const h = branch();
    assert.ok(h.run(MUG_TEMPLATE).ok);
    const v = h.view();
    const [robin, sam, mug] = ['Robin', 'Sam', 'mug'].map(n => idOf(v, n));
    const before = h.events.length;
    assert.ok(h.run([op('item.give', { item: 'mug', to: 'Sam' })], 'player').ok);
    const ev = h.events.at(-1)!.body;
    assert.equal(h.events.length, before + 1);
    assert.deepEqual(ev.type === 'module' && ev.events, [{ type: 'item.moved', data: { item: mug, to: { kind: 'actor', id: sam } } }]);
    const items = (h.state().world['item'] as { items: Record<string, { holder: unknown; owner: string }> }).items;
    assert.deepEqual([items[mug!]!.holder, items[mug!]!.owner], [{ kind: 'actor', id: sam }, robin]);
    assert.equal(holderName(h.view(), 'mug'), 'Sam');
});

test('P05.3 ambiguous-item control: two mugs; "the mug" is refused with both as candidates and nothing changes; an id works', () => {
    const h = branch();
    assert.ok(h.run(MUG_TEMPLATE).ok);
    assert.ok(h.run([op('item.create', { name: 'Mug', holder: { kind: 'actor', ref: 'Robin' } })]).ok);
    const before = canonical(h.state()), count = h.events.length;
    const r = h.run([op('item.give', { item: 'mug', to: 'Sam' })], 'player');
    assert.deepEqual(codes(r), ['ambiguous']);
    const cands = !r.ok ? r.errors[0]!.candidates! : [];
    assert.deepEqual(cands.map(c => c.name).sort(), ['Mug', 'mug']);
    assert.equal(canonical(h.state()), before);
    assert.equal(h.events.length, count, 'a refusal records no event');
    assert.ok(h.run([op('item.give', { item: cands[1]!.id, to: 'Sam' })], 'player').ok);
    assert.equal(h.view().entities.find(e => e.id === cands[1]!.id)!.holder, idOf(h.view(), 'Sam'));
});

test('P05.3 no handoff through a wall; walk over and it works', () => {
    const h = branch();
    assert.ok(h.run(MUG_TEMPLATE).ok);
    assert.ok(h.run([op('place.move', { actor: 'Sam', to: 'Garden' })], 'player').ok);
    const r = h.run([op('item.give', { item: 'mug', to: 'Sam' })], 'player');
    assert.deepEqual(codes(r), ['refused']);
    assert.match(!r.ok ? r.errors[0]!.message : '', /out of reach: Robin is in Kitchen and Sam is in Garden/);
    assert.equal(holderName(h.view(), 'mug'), 'Robin');
    assert.ok(h.run([op('place.move', { actor: 'Robin', to: 'Garden' }), op('item.give', { item: 'mug', to: 'Sam' })], 'player').ok, 'one batch: walk, then hand over');
    assert.equal(holderName(h.view(), 'mug'), 'Sam');
});

test('P05.3 a rename keeps every reference; the old name no longer finds anyone', () => {
    const h = branch();
    assert.ok(h.run(MUG_TEMPLATE).ok);
    const robin = idOf(h.view(), 'Robin');
    assert.ok(h.run([op('actor.rename', { actor: 'Robin', name: 'Rob' })]).ok);
    const v = h.view();
    assert.equal(v.entities.find(e => e.id === robin)!.name, 'Rob');
    assert.equal(v.entities.find(e => e.name === 'mug')!.holder, robin);
    assert.deepEqual(codes(h.run([op('item.give', { item: 'mug', to: 'Robin' })])), ['not_found']);
    assert.ok(h.run([op('item.give', { item: 'mug', to: 'Sam' }), op('item.give', { item: 'mug', to: 'Rob' })]).ok);
});

test('P05.3 containers: a box in a bag; the bag can never go inside the box, even by two steps', () => {
    const h = branch();
    assert.ok(h.run(MUG_TEMPLATE).ok);
    assert.ok(h.run([op('item.create', { name: 'bag', holder: { kind: 'actor', ref: 'Robin' } }), op('item.create', { name: 'box' }), op('item.create', { name: 'tin' }), op('item.put', { item: 'box', into: 'bag' }), op('item.put', { item: 'tin', into: 'box' })]).ok);
    assert.deepEqual(codes(h.run([op('item.put', { item: 'bag', into: 'tin' })])), ['refused']);
    assert.deepEqual(codes(h.run([op('item.put', { item: 'bag', into: 'bag' })])), ['refused']);
});

test('P05.3 a hook driven by a setting: with arrivalPlace, a new actor starts in that place, in the same event', () => {
    const h = branch();
    assert.ok(h.run(MUG_TEMPLATE).ok);
    h.bundle('set', CATALOG.base.map(e => e.id === 'place' ? { ...e, settings: { arrivalPlace: 'Garden' } } : e));
    assert.ok(h.run([op('actor.create', { name: 'Kit' })]).ok);
    const ev = h.events.at(-1)!.body;
    assert.deepEqual(ev.type === 'module' && ev.events.map(e => e.type), ['actor.created', 'place.entered']);
    const v = h.view();
    assert.equal(v.entities.find(e => e.name === 'Kit')!.place, v.places.find(p => p.name === 'Garden')!.id);
});

test('P05.3 the model sees only declared fields: an item\'s owner is not among them', () => {
    const h = branch();
    assert.ok(h.run(MUG_TEMPLATE).ok);
    const s = h.state();
    const mv = modelView(runtime(CATALOG, s.bundle), s.world) as { item: Array<Record<string, unknown>> };
    assert.deepEqual(Object.keys(mv).sort(), ['actor', 'clock', 'item', 'place']);
    assert.deepEqual(Object.keys(mv.item[0]!).sort(), ['holder', 'id', 'name']);
});

test('P05.3 bundle changes in history: update with migration, record under the new version, roll back, disable and re-enable; replay agrees', () => {
    const h = branch();
    assert.ok(h.run(MUG_TEMPLATE).ok);
    const v110 = CATALOG.base.map(e => e.id === 'place' ? { ...e, version: '1.1.0' } : e);
    h.bundle('update', v110);
    const places = () => (h.state().world['place'] as { places: Record<string, Record<string, unknown>> }).places;
    assert.ok(Object.values(places()).every(p => p['kind'] === 'indoor'), 'migrated up: every old place is indoor');
    assert.ok(h.run([op('place.create', { name: 'Roof', kind: 'outdoor' })]).ok);
    assert.deepEqual(codes(h.run([op('place.create', { name: 'Shed', kind: 'outdoor' })].map(o => ({ ...o, payload: { ...(o.payload as object), colour: 'red' } })))), ['unknown_field']);
    h.bundle('rollback', CATALOG.base);
    assert.ok(Object.values(places()).every(p => !('kind' in p)), 'migrated down: kinds dropped, places kept');
    assert.ok(Object.values(places()).some(p => p['name'] === 'Roof'));
    assert.deepEqual(codes(h.run([op('place.create', { name: 'Shed', kind: 'outdoor' })])), ['unknown_field'], 'version 1.0.0 has no kind again');

    const mug = idOf(h.view(), 'mug');
    h.bundle('disable', CATALOG.base.filter(e => e.id !== 'item'));
    assert.equal(h.view().entities.some(e => e.kind === 'item'), false);
    assert.equal((h.state().dormant['item']!.slice as { items: Record<string, unknown> }).items[mug] !== undefined, true, 'records kept while disabled');
    assert.deepEqual(codes(h.run([op('item.give', { item: 'mug', to: 'Sam' })])), ['not_installed']);
    h.bundle('install', CATALOG.base);
    assert.equal(holderName(h.view(), 'mug'), 'Robin', 're-enabled: the mug is back where it was');

    // Undoing the update now would make the event recorded under 1.1.0 unreadable: refused, nothing changes.
    const updateSeq = h.events.find(e => e.body.type === 'modules.changed' && e.body.action === 'update')!.seq;
    assert.throws(() => validate(CATALOG, h.events, { type: 'event.undone', seq: updateSeq }), InvalidEvent);
    // A bundle that does not resolve is refused as an event too.
    assert.throws(() => validate(CATALOG, h.events, { type: 'modules.changed', action: 'disable', bundle: CATALOG.base.filter(e => e.id !== 'place').map(e => ({ ...e })) }), InvalidEvent);
    // Replaying from a checkpoint in the middle equals the cold replay.
    const mid = replay(CATALOG, h.events.slice(0, 4));
    assert.equal(canonical(replay(CATALOG, h.events, mid)), canonical(h.state()));
});
