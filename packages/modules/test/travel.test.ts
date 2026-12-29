// Trips under way, and lines that can close (P10.2-4, U09): 9.6A and 9.6B as far as the engine goes.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { migrate } from '@cn2/core';
import { CATALOG, promptSections, routeOptions } from '../src/index.ts';
import type { Line, Way } from '../src/travel.ts';
import { askOf } from '../src/prompt.ts';
import { W, op, past } from './story.ts';

/** Sam and Jo in the kitchen at 9:40 PM; the Harbour district is 0.6 miles away: twelve minutes on foot, or a $4 ride of five. */
const town = () => new W().do(
    op('place.create', { name: 'Old Town', sort: 'district' }, 2), op('place.create', { name: 'Flat', sort: 'apartment', parent: 'Old Town' }, 2), op('place.create', { name: 'Kitchen', sort: 'room', parent: 'Flat' }, 2), op('place.create', { name: 'Hall', sort: 'room', parent: 'Flat' }, 2),
    op('place.create', { name: 'Harbour', sort: 'district' }, 2), op('travel.map', { coords: { 'Old Town': [0, 0], Harbour: [0.6, 0] }, road: 1 }),
    op('travel.line', { a: 'Old Town', b: 'Harbour', by: 'rideshare', minutes: 5, cents: 400, name: 'Ride' }),
    ...['Sam', 'Jo', 'Kim'].map(name => op('actor.create', { name })), ...['Sam', 'Jo', 'Kim'].map(actor => op('place.move', { actor, to: 'Kitchen' })), op('scene.player', { actor: 'Sam' }),
    op('money.account', { name: 'Checking', owner: 'Sam', cents: 2000 }), op('clock.begin', { at: '2026-03-02T21:40' }));
const place = (w: W, who: string) => w.ask<{ name: string } | null>('place', 'get', w.ask('place', 'placeOf', w.id(who)))?.name;
const at = (w: W) => w.ask<string>('clock', 'at').slice(11, 16), way = (w: W) => w.ask<Way | null>('travel', 'way'), trips = (w: W) => w.ask<Array<{ at: string; who: string[]; minutes: number }>>('travel', 'trips');
const cents = (w: W) => w.ask<Array<{ cents: number }>>('money', 'accounts')[0]!.cents;
const refused = (w: W, o: ReturnType<typeof op>, role?: 'model' | 'player') => { const r = w.try([o], role); assert.equal(r.ok, false, o.kind); return r.ok ? '' : r.errors[0]!.message; };
const pid = (w: W, name: string) => w.ask<{ id: string }>('place', 'find', name, 'x').id;

test('9.6A: the walk takes 12 minutes and is free, the ride 5 and $4: 9:52 or 9:45', () => {
    const w = town(), o = routeOptions(askOf(CATALOG, w.bundle, w.world) as never, pid(w, 'Kitchen'), pid(w, 'Harbour'), 1, []);
    assert.deepEqual(o.map(x => [x.by, x.minutes, x.cents]), [['walk', 12, 0], ['rideshare', 5, 400]]);
    w.do(op('travel.start', { who: 'Sam', to: 'Harbour', by: 'rideshare' }));
    assert.equal(cents(w), 1600, 'paid on leaving'); assert.equal(place(w, 'Sam'), 'On the way'); w.do(past(4)); assert.equal(place(w, 'Sam'), 'On the way'); w.do(past(1));
    assert.deepEqual([place(w, 'Sam'), at(w), cents(w), way(w)], ['Harbour', '21:45', 1600, null]);
    const v = town().do(op('travel.start', { who: 'Sam', to: 'Harbour', by: 'walk' }), past(12)); assert.deepEqual([place(v, 'Sam'), at(v), cents(v)], ['Harbour', '21:52', 2000]);
});

test('9.6B: stopped after four minutes, the other eight are left; companions arrive together, once; who stayed did not come', () => {
    const w = town().do(op('travel.start', { who: 'Sam and Jo', to: 'Harbour', by: 'walk' }), past(4));
    assert.deepEqual([at(w), way(w)!.gone, way(w)!.minutes], ['21:44', 4, 12]); assert.deepEqual(['Sam', 'Jo', 'Kim'].map(x => place(w, x)), ['On the way', 'On the way', 'Kitchen']);
    w.do(past(8)); assert.deepEqual([at(w), ...['Sam', 'Jo', 'Kim'].map(x => place(w, x))], ['21:52', 'Harbour', 'Harbour', 'Kitchen']);
    assert.equal(trips(w).length, 1); assert.equal(trips(w)[0]!.who.length, 2); w.do(past(30)); assert.equal(trips(w).length, 1);
    // One long move of the clock ends the trip at its own time.
    const v = town().do(op('travel.start', { who: 'Sam', to: 'Harbour', by: 'walk' }), past(90)); assert.equal(trips(v)[0]!.at.slice(11, 16), '21:52');
});

test('held, time does not bring them closer; turned back, it takes as long as it took to get there and costs nothing more', () => {
    const w = town().do(op('travel.start', { who: 'Sam', to: 'Harbour', by: 'walk' }), past(3), op('travel.hold', { on: true }), past(20)); assert.equal(way(w)!.gone, 3);
    w.do(op('travel.hold', { on: false }), past(2), op('travel.turn')); assert.deepEqual([way(w)!.minutes, way(w)!.gone, way(w)!.back], [5, 0, true]);
    w.do(past(5)); assert.equal(place(w, 'Sam'), 'Kitchen'); assert.equal(way(w), null);
    w.do(op('travel.start', { who: 'Sam', to: 'Harbour', by: 'walk' }), op('travel.turn')); assert.equal(place(w, 'Sam'), 'Kitchen', 'not gone a minute'); assert.equal(at(w), '22:10');
    w.do(op('place.create', { name: 'Island' }, 2), op('travel.line', { a: 'Harbour', b: 'Island', by: 'ferry', minutes: 20, cents: 500, name: 'Island ferry' }), op('travel.go', { who: 'Sam', to: 'Harbour', by: 'walk' }), op('travel.start', { who: 'Sam', to: 'Island', by: 'ferry' }));
    assert.match(refused(w, op('travel.turn')), /does not turn/);
});

test('someone who goes elsewhere leaves the trip; the story may say they have arrived; one place on the way serves every trip', () => {
    const w = town().do(op('travel.start', { who: ['Sam', 'Jo'], to: 'Harbour', by: 'walk' }), past(2), op('place.move', { actor: 'Jo', to: 'Old Town' })); assert.deepEqual(way(w)!.who, [w.id('Sam')]);
    assert.equal(w.try([op('travel.go', { who: 'Sam', to: 'Harbour' })], 'model').ok, true); assert.deepEqual([place(w, 'Sam'), way(w), trips(w).length, cents(w)], ['Harbour', null, 1, 2000]);
    w.do(op('travel.start', { who: 'Sam', to: 'Kitchen', by: 'walk' }), op('place.move', { actor: 'Sam', to: 'Old Town' })); assert.equal(way(w), null, 'nobody left');
    w.do(op('travel.start', { who: 'Sam', to: 'Harbour', by: 'walk' }), op('place.leave', { actor: 'Sam' })); assert.equal(way(w), null);
    assert.equal(w.ask<Array<{ sort: string }>>('place', 'all').filter(p => p.sort === 'on the way').length, 1);
    // A name already taken is not used twice.
    const v = town().do(op('place.create', { name: 'On the way' }, 2), op('travel.start', { who: 'Sam', to: 'Harbour', by: 'walk' })); assert.equal(place(v, 'Sam'), 'On the way 2');
});

test('who can set out: the player\'s character, with people who are here, one trip at a time, and not to where they are', () => {
    const w = town(); assert.match(refused(w, op('travel.start', { who: 'Jo', to: 'Harbour' })), /only the player/); assert.match(refused(w, op('travel.start', { who: 'Sam', to: 'Kitchen', by: 'walk' })), /there already/);
    w.do(op('place.move', { actor: 'Jo', to: 'Harbour' })); assert.match(refused(w, op('travel.start', { who: 'Sam and Jo', to: 'Harbour', by: 'walk' })), /Jo is not here/);
    w.do(op('travel.start', { who: 'Sam', to: 'Harbour', by: 'walk' })); assert.match(refused(w, op('travel.start', { who: 'Sam', to: 'Hall', by: 'walk' })), /already on the way to Harbour/);
});

test('a closed line takes nobody, on the way or at once, until its time; closing it again corrects the time; a place that goes takes its line along', () => {
    const w = town().do(op('place.create', { name: 'Island' }, 2), op('travel.line', { a: 'Harbour', b: 'Island', by: 'ferry', minutes: 20, cents: 500, name: 'Island ferry' }), op('place.move', { actor: 'Sam', to: 'Harbour' }));
    assert.equal(w.try([op('travel.closure', { line: 'Island ferry', until: '2026-03-02T23:00', why: 'storm' })], 'model').ok, true);
    for (const k of ['travel.start', 'travel.go']) assert.match(refused(w, op(k, { who: 'Sam', to: 'Island', by: 'ferry' })), /Island ferry is closed: storm/);
    w.do(op('travel.closure', { line: 'Island ferry', until: '2026-03-02T22:00' })); const l = w.ask<Line[]>('travel', 'lines').find(x => x.by === 'ferry')!; assert.deepEqual(l.shut, { from: '2026-03-02T21:40:00', until: '2026-03-02T22:00:00', why: 'storm' });
    w.do(past(20), op('travel.start', { who: 'Sam', to: 'Island', by: 'ferry' }), op('place.remove', { place: 'Island' })); assert.equal(way(w)!.to, pid(w, 'Harbour')); assert.equal(w.ask<Line[]>('travel', 'lines').length, 1);
    w.do(past(1)); assert.equal(place(w, 'Sam'), 'Harbour');
});

test('a car goes with them and is parked where they arrive', () => {
    const profile = { id: 'car', name: 'Car', kind: 'vehicle', stats: [{ id: 'fuel', name: 'Fuel', unit: 'gal', max: 12, min: 0 }], parts: [], economy: { city: 20, highway: 30 }, fuelStat: 'fuel', fuelPrice: '', describe: '' };
    const w = town(), r = w.try([op('gear.define', profile)]);
    if (!r.ok) throw new Error(r.errors[0]!.message);
    w.do(op('item.create', { name: 'Hatchback', owner: 'Sam', holder: { kind: 'place', ref: 'Old Town' } }, 2), op('gear.fit', { item: 'Hatchback', profile: 'car' }), op('travel.start', { who: 'Sam', to: 'Harbour', by: 'Hatchback' }));
    const car = () => w.ask<{ id: string; holder: { id: string } }>('item', 'get', w.ask<{ id: string }>('item', 'find', 'Hatchback', 'x').id); assert.equal(w.ask<{ name: string }>('place', 'get', car().holder.id).name, 'On the way');
    w.do(past(10)); assert.equal(w.ask<{ name: string }>('place', 'get', car().holder.id).name, 'Harbour');
});

test('up from 1.0.0 with nothing lost; down only when nobody is on the way', () => {
    const w = town(), s = w.world['travel'] as object, down = migrate(CATALOG, 'travel', s, '1.1.0', '1.0.0') as object; assert.ok(!('way' in down) && !('lines' in down));
    assert.deepEqual(migrate(CATALOG, 'travel', down, '1.0.0', '1.1.0'), { ...s, lines: {}, way: null });
    w.do(op('travel.start', { who: 'Sam', to: 'Harbour', by: 'walk' })); assert.throws(() => migrate(CATALOG, 'travel', w.world['travel'], '1.1.0', '1.0.0'), /on the way/);
});
