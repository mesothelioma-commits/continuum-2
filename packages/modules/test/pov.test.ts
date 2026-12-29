// What the player's character may know (P10.1-3, U01): each rule with what must be there and what must not.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { askOf, characterView, memberView } from '../src/index.ts';
import type { State } from '@cn2/core';
import { W, op, past } from './story.ts';

const thing = (name: string, kind: string, ref: string, more: object = {}) => op('item.create', { name, holder: { kind, ref }, ...more }, 2);
/** Sam (the player's) and Robin in the lounge; Dana next door in the study, behind a shut door; Kim across town. */
function town() {
    const w = new W();
    w.do(op('actor.create', { name: 'Sam' }), op('actor.create', { name: 'Robin' }), op('actor.create', { name: 'Dana' }), op('actor.create', { name: 'Kim' }),
        op('place.create', { name: 'Bayside', sort: 'city' }, 2), op('place.create', { name: 'Flat', parent: 'Bayside', sort: 'apartment' }, 2), op('place.create', { name: 'Lounge', parent: 'Flat', sort: 'room', detail: 'A low sofa.' }, 2), op('place.create', { name: 'Study', parent: 'Flat', sort: 'room' }, 2), op('place.create', { name: 'Pier' }, 2),
        op('place.create', { name: 'Cellar', hidden: true }, 2), op('place.create', { name: 'Vault', parent: 'Cellar' }, 2),
        op('place.move', { actor: 'Sam', to: 'Lounge' }), op('place.move', { actor: 'Robin', to: 'Lounge' }), op('place.move', { actor: 'Dana', to: 'Study' }), op('place.move', { actor: 'Kim', to: 'Pier' }),
        op('place.door', { place: 'Lounge', to: 'Study', state: 'closed' }), op('place.door', { place: 'Lounge', to: 'Cellar', kind: 'hatch', state: 'locked' }),
        op('scene.player', { actor: 'Sam' }), op('clock.begin', { at: '2026-03-02T15:01' }));
    return w;
}
const see = (w: W) => characterView(askOf(w.cat, w.bundle, w.world), w.bundle, w.id('Sam'));
const names = (w: W, kind: string) => see(w).world.entities.filter(e => e.kind === kind).map(e => e.name).sort();
const here = (w: W) => see(w).scene.people.map(p => p.name).sort();

test('people: those in the room; not behind a shut door, not across town; through an open door they are seen but not here', () => {
    const w = town();
    assert.deepEqual(names(w, 'actor'), ['Robin', 'Sam']);
    assert.deepEqual(here(w), ['Robin']);
    assert.ok(!JSON.stringify(see(w)).includes('Dana') && !JSON.stringify(see(w)).includes('Kim'), 'no name of anyone else anywhere in it');
    w.do(op('place.door', { place: 'Lounge', to: 'Study', state: 'open' }));
    assert.deepEqual(names(w, 'actor'), ['Dana', 'Robin', 'Sam']);
    assert.deepEqual(here(w), ['Robin']);
});

test('the dark hides people and things, except whoever touches them and what they have on them', () => {
    const w = town().do(thing('torch', 'carried', 'Sam'), thing('letter', 'place', 'Lounge'), thing('cane', 'carried', 'Robin'), op('person.set', { who: 'Robin', posture: 'by the window', activity: 'reading' }), op('environment.light', { place: 'Lounge', light: 'dark' }));
    assert.deepEqual(here(w), []);
    assert.deepEqual(names(w, 'item'), ['torch']);
    assert.equal(see(w).scene.light, 'dark');
    w.do(op('touch.set', { a: 'Sam', b: 'Robin', kind: 'hold-hands' }));
    assert.deepEqual(here(w), ['Robin']);
    assert.equal(see(w).scene.people[0]!.activity, null, 'felt, not seen');
    assert.deepEqual(names(w, 'item'), ['torch'], 'what Robin holds is still not seen');
});

test('things: in sight, held or worn on the outside; not put away, shut in, under clothes, or a pick the story has not shown', () => {
    const w = town().do(
        thing('letter', 'place', 'Lounge'), thing('ledger', 'place', 'Study'), thing('box', 'place', 'Lounge'), thing('ring', 'in', 'box'),
        thing('cane', 'carried', 'Robin'), thing('knife', 'carried', 'Robin'), op('item.move', { item: 'knife', to: { kind: 'carried', ref: 'Robin' }, hands: 0 }),
        thing('white shirt', 'worn', 'Robin'), thing('blue bra', 'worn', 'Robin'), thing('grey coat', 'worn', 'Robin', { tentative: true }), thing('silver locket', 'worn', 'Robin'));
    assert.deepEqual(names(w, 'item'), ['box', 'cane', 'letter', 'silver locket', 'white shirt']);
    w.do(op('item.update', { item: 'box', open: true }), op('item.move', { item: 'white shirt', to: { kind: 'place', ref: 'Lounge' } }));
    assert.deepEqual(names(w, 'item'), ['blue bra', 'box', 'cane', 'letter', 'ring', 'silver locket', 'white shirt']);
});

test('their own bag: what is theirs, and not what someone slipped into it', () => {
    const w = town().do(thing('bag', 'carried', 'Sam', { owner: 'Sam' }), thing('keys', 'in', 'bag', { owner: 'Sam' }), thing('note', 'in', 'bag', { owner: 'Robin' }));
    assert.deepEqual(names(w, 'item'), ['bag', 'keys']);
    w.do(op('item.update', { item: 'bag', open: true }));
    assert.deepEqual(names(w, 'item'), ['bag', 'keys', 'note']);
});

test('places: not one they have not found, nor what is inside it; the way there shows without its name', () => {
    const w = town(), v = see(w);
    assert.deepEqual(v.world.places.map(p => p.name).sort(), ['Bayside', 'Flat', 'Lounge', 'Pier', 'Study']);
    assert.deepEqual(v.scene.place, { id: v.scene.place!.id, name: 'Lounge', detail: 'A low sofa.', within: ['Flat', 'Bayside'] });
    assert.deepEqual(v.scene.exits.map(x => [x.state, x.to]).sort(), [['closed', 'Study'], ['locked', null]]);
    assert.ok(!JSON.stringify(v).includes('ellar'), 'not in the name or id of the hatch either');
    w.do(op('place.door', { place: 'Lounge', to: 'Cellar', kind: 'hatch', state: 'open' }), op('place.move', { actor: 'Kim', to: 'Cellar' }));
    assert.ok(!JSON.stringify(see(w)).includes('Kim'), 'not told of someone in a place they have not found');
    w.do(op('place.move', { actor: 'Sam', to: 'Vault' }));
    assert.equal(see(w).scene.place!.name, 'Vault');
});

test('the date is given only when the story said when it begins; what was seen long ago is not said to be so now', () => {
    const w = town().do(op('environment.weather', { text: 'Rain' }), op('person.set', { who: 'Robin', posture: 'on the sofa' }));
    assert.ok(w.try([op('person.set', { who: 'Robin', appearance: 'wet hair' })], 'model').ok);
    let v = see(w);
    assert.equal(v.scene.at, '2026-03-02T15:01:00'); assert.equal(v.scene.weather, 'Rain');
    assert.equal(v.scene.people[0]!.posture, 'on the sofa'); assert.equal(v.scene.people[0]!.looks, 'wet hair');
    w.do(past(300)); v = see(w);
    assert.equal(v.scene.at, '2026-03-02T20:01:00'); assert.equal(v.scene.weather, null); assert.equal(v.scene.people[0]!.looks, null);
    const bare = new W().do(op('actor.create', { name: 'Sam' }), op('scene.player', { actor: 'Sam' }));
    v = see(bare);
    assert.equal(v.scene.at, null); assert.equal(v.world.minute, 0); assert.equal(v.scene.place, null); assert.deepEqual(v.scene.people, []);
});

test('nobody chosen: the owner sees all of it, another member only the time; once chosen, both see what the character does', () => {
    const w = town(), state = () => ({ bundle: w.bundle, world: w.world }) as unknown as State;
    assert.deepEqual(memberView(state(), true), memberView(state(), false));
    w.do(op('scene.player', { actor: '' }));
    assert.equal(memberView(state(), true).world.entities.length, 4); assert.equal(memberView(state(), true).scene, null);
    assert.deepEqual(memberView(state(), false), { world: { minute: 0, entities: [], places: [] }, scene: null });
});

test('an older story: things of the first version are shown by the same rules, without what is inside others', () => {
    const w = town();
    const old = [...w.bundle.filter(e => e.id !== 'item'), { id: 'item', version: '1.0.0' }], a = w.id('Sam'), b = w.id('Robin'), k = w.id('Kim');
    const item = (id: string, holder: object | null) => [id, { id, name: id, holder, owner: null }];
    const world = { ...w.world, item: { items: Object.fromEntries([item('mug', { kind: 'actor', id: b }), item('lid', { kind: 'item', id: 'mug' }), item('coin', { kind: 'actor', id: a }), item('gem', { kind: 'actor', id: k }), item('lost', null)]) } };
    const v = characterView(askOf(w.cat, old.filter(e => ['actor', 'place', 'clock', 'scene', 'item'].includes(e.id)), world), old, a);
    assert.deepEqual(v.world.entities.filter(e => e.kind === 'item').map(e => e.name).sort(), ['coin', 'mug']);
});
