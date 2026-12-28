// Regression tests for the independent audit of ce9ebc9 (evidence/audit-ce9ebc9): the gameplay findings, through
// the whole module pipeline (plan, record, replay), with the positive controls the audit asked for. Made-up data.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { plan, replay, runtime, validate, type Bundle, type EventBody, type HistoryEvent, type Operation, type Problem, type Role, type State } from '@cn2/core';
import { CATALOG, op, space } from '@cn2/modules';

const BUNDLE = (place = '1.3.0'): Bundle => ['actor', 'clock', 'place', 'item', 'posture', 'scene', 'clothing', 'knowledge']
    .map(id => ({ id, version: id === 'item' ? '2.0.0' : id === 'place' ? place : id === 'clock' ? '2.0.0' : '1.0.0' }));

/** A branch in memory: plan at the head, record, replay. */
function branch(bundle: Bundle = BUNDLE()) {
    const events: HistoryEvent[] = [];
    let n = 0;
    const append = (body: EventBody) => { validate(CATALOG, events, body); events.push({ seq: events.length + 1, id: `e${events.length + 1}`, body }); };
    append({ type: 'modules.changed', action: 'set', bundle: bundle.map(e => ({ ...e })) });
    const state = (): State => replay(CATALOG, events);
    const run = (ops: Operation[], role: Role = 'owner'): { ok: true } | { ok: false; errors: readonly Problem[] } => {
        const s = state();
        const r = plan(CATALOG, s.bundle, s.world, { ops, role, actorId: null, newId: () => `x${++n}` });
        if (!r.ok) return r;
        append({ type: 'module', ops: [...r.ops], events: [...r.events] });
        return { ok: true };
    };
    const must = (ops: Operation[], role?: Role) => { const r = run(ops, role); if (!r.ok) throw new Error(r.errors.map(e => e.message).join('; ')); };
    const reader = () => {
        const s = state();
        const rt = runtime(CATALOG, s.bundle);
        return { has: (m: string) => rt.active.has(m), select: <T,>(m: string, k: string, ...a: unknown[]) => rt.active.get(m)!.def.selectors[k]!(s.world[m], ...a) as T };
    };
    return { events, state, run, must, reader, append };
}
const msg = (r: { ok: boolean; errors?: readonly Problem[] }) => (r.ok ? 'accepted' : r.errors!.map(e => e.message).join('; '));
const idOf = (h: ReturnType<typeof branch>, kind: 'actor' | 'item' | 'place', name: string) => {
    const w = h.state().world as Record<string, Record<string, Record<string, { id: string; name: string }>>>;
    const recs = kind === 'actor' ? w['actor']!['actors']! : kind === 'item' ? w['item']!['items']! : w['place']!['places']!;
    return Object.values(recs).find(r => r.name === name)!.id;
};

// ---- A06: a model cannot hand someone a thing that is definitely out of their reach ------------------------------

function apart() {
    const h = branch(BUNDLE('1.2.0'));
    h.must([
        op('place.create', { name: 'Flat', sort: 'apartment' }, 2), op('place.create', { name: 'Kitchen', parent: 'Flat', sort: 'room' }, 2),
        op('place.create', { name: 'Harbor Gym', sort: 'building' }, 2),
        op('actor.create', { name: 'Jordan' }), op('actor.create', { name: 'Robin' }),
        op('place.move', { actor: 'Jordan', to: 'Harbor Gym' }), op('place.move', { actor: 'Robin', to: 'Kitchen' }),
        op('item.create', { name: 'Mug', holder: { kind: 'place', ref: 'Kitchen' } }, 2),
    ]);
    return h;
}

test('A06 a model cannot put a thing in the hands of someone in another building, even with no plan to suggest', () => {
    const h = apart();
    const reach = space.canReach(h.reader(), idOf(h, 'actor', 'Jordan'), idOf(h, 'item', 'Mug'));
    assert.equal(reach.answer, 'no', 'setup: reach says no');
    assert.equal(reach.plan, undefined, 'setup: and suggests no way round it');
    const move = h.run([op('item.move', { item: 'Mug', to: { kind: 'carried', ref: 'Jordan' } })], 'model');
    assert.equal(move.ok, false);
    assert.match(msg(move), /Harbor Gym/, 'the refusal gives the reason');
    const lend = h.run([op('item.lend', { item: 'Mug', to: 'Jordan' })], 'model');
    assert.equal(lend.ok, false, 'lending is held to the same rule');
});

test('A06 controls: a handoff in the same room, an unknown position, and a correction by hand are all accepted', () => {
    const same = apart();
    assert.equal(msg(same.run([op('item.move', { item: 'Mug', to: { kind: 'carried', ref: 'Robin' } })], 'model')), 'accepted');
    const unknown = apart();
    unknown.must([op('actor.create', { name: 'Sky' })]);
    assert.equal(space.canReach(unknown.reader(), idOf(unknown, 'actor', 'Sky'), idOf(unknown, 'item', 'Mug')).answer, 'unknown');
    assert.equal(msg(unknown.run([op('item.move', { item: 'Mug', to: { kind: 'carried', ref: 'Sky' } })], 'model')), 'accepted');
    const byHand = apart();
    assert.equal(msg(byHand.run([op('item.move', { item: 'Mug', to: { kind: 'carried', ref: 'Jordan' } })], 'owner')), 'accepted');
});

// ---- A07 / G07: places with the same name under different parents ------------------------------------------------

test('A07 G07 a Kitchen in North and a Kitchen in South are two places; a retried add makes no third; a bare name asks which', () => {
    const h = branch();
    h.must([op('place.create', { name: 'North', sort: 'house' }, 2), op('place.create', { name: 'South', sort: 'house' }, 2)]);
    h.must([op('place.create', { name: 'Kitchen', parent: 'North', sort: 'room' }, 2)]);
    assert.equal(msg(h.run([op('place.create', { name: 'Kitchen', parent: 'South', sort: 'room' }, 2)])), 'accepted');
    const retry = h.run([op('place.create', { name: 'Kitchen', parent: 'South', sort: 'room' }, 2)]);
    assert.equal(retry.ok, false, 'the same name under the same parent is still refused');
    const places = Object.values((h.state().world['place'] as { places: Record<string, { name: string; parent: string | null }> }).places);
    assert.equal(places.filter(p => p.name === 'Kitchen').length, 2, 'two distinct rooms, no third');

    h.must([op('actor.create', { name: 'Robin' })]);
    const bare = h.run([op('place.move', { actor: 'Robin', to: 'Kitchen' })]);
    assert.equal(bare.ok, false);
    if (!bare.ok) {
        assert.equal(bare.errors[0]!.code, 'ambiguous');
        assert.deepEqual(bare.errors[0]!.candidates!.map(c => c.name).sort(), ['North/Kitchen', 'South/Kitchen'], 'the candidates are named by their paths');
    }
    assert.equal(msg(h.run([op('place.move', { actor: 'Robin', to: 'South/Kitchen' })])), 'accepted', 'a qualified path names one');
    const at = h.reader().select<{ name: string; parent: string }>('place', 'get', h.reader().select<string>('place', 'placeOf', idOf(h, 'actor', 'Robin')));
    assert.equal(at.name, 'Kitchen');
    assert.equal(h.reader().select<{ name: string }>('place', 'get', at.parent).name, 'South');
    const rename = h.run([op('place.update', { place: 'North/Kitchen', name: 'Kitchen' })]);
    assert.equal(msg(rename), 'accepted', 'renaming a place to its own name is fine');
    const clash = h.run([op('place.update', { place: 'South/Kitchen', parent: 'North' })]);
    assert.equal(clash.ok, false, 'moving it next to a place of the same name is refused');
});

test('A07 G07 an unresolved fact cannot be removed and says so; place 1.2.0 histories replay unchanged', () => {
    const h = branch();
    const gone = h.run([op('knowledge.remove', { fact: 'the spare key is under the mat' })]);
    assert.equal(gone.ok, false);
    if (!gone.ok) assert.equal(gone.errors[0]!.code, 'not_found', 'an explicit result for the missing fact');

    const old = branch(BUNDLE('1.2.0'));
    old.must([op('place.create', { name: 'North', sort: 'house' }, 2), op('place.create', { name: 'South', sort: 'house' }, 2), op('place.create', { name: 'Kitchen', parent: 'North' }, 2)]);
    assert.equal(old.run([op('place.create', { name: 'Kitchen', parent: 'South' }, 2)]).ok, false, 'a released version keeps its behaviour');
    const before = JSON.stringify(old.state().world['place']);
    old.append({ type: 'modules.changed', action: 'update', bundle: [...BUNDLE('1.3.0')] });
    assert.equal(JSON.stringify(old.state().world['place']), before, 'updating migrates the places unchanged');
    assert.equal(old.run([op('place.create', { name: 'Kitchen', parent: 'South' }, 2)]).ok, true, 'and then allows the second kitchen');
    assert.equal(JSON.stringify(replay(CATALOG, old.events).world['place']), JSON.stringify(old.state().world['place']), 'the whole history replays the same');
    assert.throws(() => old.append({ type: 'modules.changed', action: 'rollback', bundle: [...BUNDLE('1.2.0')] }), 'rolling back to 1.2.0 with two kitchens is refused rather than breaking its rule');
});

// ---- A12: a split inside its own full container --------------------------------------------------------------------

test('A12 six coins in a box that holds six split into four and two in the same box; a split into another full box is refused', () => {
    const h = branch(BUNDLE('1.2.0'));
    h.must([op('item.create', { name: 'Box', capacity: 6 }, 2), op('item.create', { name: 'Coins', qty: 6, holder: { kind: 'in', ref: 'Box' } }, 2)]);
    assert.equal(msg(h.run([op('item.split', { item: 'Coins', qty: 2, to: { kind: 'in', ref: 'Box' }, name: 'Tokens' })])), 'accepted');
    const items = Object.values((h.state().world['item'] as { items: Record<string, { name: string; qty: number }> }).items);
    assert.deepEqual(items.filter(i => i.name !== 'Box').map(i => [i.name, i.qty]).sort(), [['Coins', 4], ['Tokens', 2]]);

    const full = branch(BUNDLE('1.2.0'));
    full.must([
        op('item.create', { name: 'Box', capacity: 6 }, 2), op('item.create', { name: 'Coins', qty: 6, holder: { kind: 'in', ref: 'Box' } }, 2),
        op('item.create', { name: 'Tin', capacity: 3 }, 2), op('item.create', { name: 'Buttons', qty: 3, holder: { kind: 'in', ref: 'Tin' } }, 2),
    ]);
    const over = full.run([op('item.split', { item: 'Coins', qty: 2, to: { kind: 'in', ref: 'Tin' } })]);
    assert.equal(over.ok, false, 'control: a real overflow into a different full box');
    assert.match(msg(over), /Tin holds 3/);
});
