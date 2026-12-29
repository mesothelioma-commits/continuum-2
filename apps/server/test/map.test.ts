// The map and trips through the real pipeline (P10.2-4, UX09.06): 9.6A, 9.6B, and what the map must not give away.
import test from 'node:test';
import assert from 'node:assert/strict';
import { MapView, RoutesView } from '@cn2/contracts';
import { readJournal, readLived, readMap, readRoutes, worldCommand, type MapAct } from '@cn2/application';
import { openStore, portsOf } from '@cn2/persistence';
import { ALEX, NOTHING, BLAIR, id, op, setup } from './play.ts';

type E = ReturnType<typeof setup>;
const SAM = 'Sam Reed', ROBIN = 'Robin Vale', quiet = { narrate: { text: 'x' }, extract: NOTHING };
const map = (e: E) => MapView.parse(readMap(e.ctx(), e.p, e.story));
const spot = (e: E, name: string) => map(e).places.find(p => p.name === name)!;
const ways = (e: E, to: string, ...others: string[]) => { const r = readRoutes(e.ctx(), e.p, e.story, { to, with: others }); return r && RoutesView.parse(r); };
const use = (e: E, a: MapAct, head = e.view().head) => worldCommand(e.ctx(), e.p, e.story, { commandId: id(), expectedHead: head, ...a }, e.publish);
const done = (r: ReturnType<typeof use>) => assert.equal(r.kind, 'committed', JSON.stringify(r));
const refusal = (r: ReturnType<typeof use>) => { assert.equal(r.kind, 'refused', JSON.stringify(r)); return r.kind === 'refused' ? r.reason : ''; };
const time = (e: E) => e.now().slice(11, 16), where = (e: E) => e.view().scene!.place!.name;
const cents = (e: E) => Object.values((e.state().world['money'] as { accounts: Record<string, { cents: number }> }).accounts)[0]!.cents;

/** 9:40 PM in the flat's kitchen, the hall next door, and the Harbour district 0.6 miles away: twelve minutes on foot, or a $4 ride of five. */
function town() {
    const e = setup(quiet);
    e.run(op('place.create', { name: 'Old Town', sort: 'district' }), op('place.create', { name: 'Flat', sort: 'apartment', parent: 'Old Town' }), op('place.update', { place: 'Kitchen', parent: 'Flat', sort: 'room' }), op('place.create', { name: 'Hall', sort: 'room', parent: 'Flat' }), op('place.create', { name: 'Harbour', sort: 'district' }),
        op('place.door', { place: 'Kitchen', to: 'Hall', kind: 'archway' }), op('travel.map', { coords: { 'Old Town': [0, 0], Harbour: [0.6, 0] }, road: 1 }), op('travel.line', { a: 'Old Town', b: 'Harbour', by: 'rideshare', minutes: 5, cents: 400, name: 'Night ride' }),
        op('money.account', { name: 'Checking', owner: SAM, cents: 2000 }), op('clock.advance', { minutes: 399 }));
    assert.equal(time(e), '21:40'); return e;
}

test('9.6A: straight into the hall; then a free walk of 12 minutes or a $4 ride of 5, and there at 9:52 or 9:45', () => {
    const e = town(); assert.deepEqual([spot(e, 'Kitchen').here, spot(e, 'Flat').here, spot(e, 'Kitchen').path.map(p => p.name)], ['at', 'around', ['Old Town', 'Flat']]);
    assert.deepEqual(spot(e, 'Hall').move, { ok: true, why: null }); done(use(e, { op: 'move', to: spot(e, 'Hall').id })); assert.deepEqual([where(e), time(e), cents(e)], ['Hall', '21:40', 2000]);
    const to = spot(e, 'Harbour').id, r = ways(e, to)!; assert.deepEqual(r.routes.map(o => [o.name, o.minutes, o.cents, o.arrives.slice(11, 16), o.ok]), [['Night ride', 5, 400, '21:45', true], ['Walk', 12, 0, '21:52', true]]);
    assert.deepEqual(r.routes[0]!.notes, ['It costs $4, paid when you leave.']); assert.match(refusal(use(e, { op: 'move', to })), /not next to/);
    done(use(e, { op: 'setOut', to, by: 'rideshare', with: [], minutes: 5, cents: 400, for: null })); assert.deepEqual([where(e), time(e), cents(e), map(e).trip], ['Harbour', '21:45', 1600, null]);
    const f = town(); done(use(f, { op: 'setOut', to: spot(f, 'Harbour').id, by: 'walk', with: [], minutes: 12, cents: 0, for: null })); assert.deepEqual([where(f), time(f), cents(f)], ['Harbour', '21:52', 2000]);
});

test('9.6B: the walk stops after four minutes, is there when the app is opened again at 9:44, and has eight minutes left; asked twice it goes on once', async () => {
    const e = town(), to = spot(e, 'Harbour').id; done(use(e, { op: 'setOut', to, by: 'walk', with: [], minutes: 12, cents: 0, for: 4 }));
    const again = openStore(e.file), t = readMap(e.ctx(), portsOf(again, { next: id }, e.clock), e.story)!; again.close();
    assert.deepEqual([t.at!.slice(11, 16), t.trip!.gone, t.trip!.left, t.trip!.arrives!.slice(11, 16), t.trip!.to.name], ['21:44', 4, 8, '21:52', 'Harbour']); assert.equal(where(e), 'On the way to Harbour');
    assert.ok(!t.places.some(p => p.name === 'On the way')); assert.deepEqual(ways(e, spot(e, 'Hall').id)!.routes, []); assert.match(refusal(use(e, { op: 'setOut', to, by: 'walk', with: [], minutes: 12, cents: 0, for: null })), /already/);
    await e.turn('I look at the boats.'); const said = JSON.stringify(e.models.calls.at(-1)!.messages); assert.match(said, /On the way to Harbour/); assert.match(said, /arrive in 8 minutes/);
    const c = { commandId: id(), expectedHead: e.view().head, op: 'travelOn' as const, for: null }; for (let i = 0; i < 2; i++) done(worldCommand(e.ctx(), e.p, e.story, c, e.publish));
    assert.deepEqual([where(e), time(e)], ['Harbour', '21:52']);
    const texts = readLived(e.ctx(), e.p, e.story, { part: 'lived', lines: 40, kind: 'place' })!.entries; assert.deepEqual(texts.slice(-2).map(x => [x.text, x.place?.name ?? null]), [['Set out for Harbour', null], ['Came to Harbour', 'Harbour']]);
    assert.ok(!readJournal(e.ctx(), e.p, e.story)!.places.some(p => /way/i.test(p.name)));
});

test('a message on the way stops the trip at its minute, and says so; then on, standing still, and back', () => {
    const e = town(), to = spot(e, 'Harbour').id; e.run(op('text.add', { from: ROBIN, to: SAM, text: 'Forgot your keys', at: '2026-03-02T21:46' }));
    done(use(e, { op: 'setOut', to, by: 'walk', with: [], minutes: 12, cents: 0, for: null })); assert.deepEqual([time(e), map(e).trip!.left, map(e).trip!.because], ['21:46', 6, 'A message came.']);
    done(use(e, { op: 'standStill' })); assert.equal(map(e).trip!.arrives, null); e.run(op('clock.advance', { minutes: 10 })); assert.equal(map(e).trip!.left, 6);
    done(use(e, { op: 'turnBack' })); assert.deepEqual([map(e).trip!.to.name, map(e).trip!.left, map(e).trip!.back], ['Kitchen', 6, true]);
    done(use(e, { op: 'travelOn', for: null })); assert.deepEqual([where(e), time(e)], ['Kitchen', '22:02']); assert.match(refusal(use(e, { op: 'travelOn', for: null })), /not on the way/); assert.match(refusal(use(e, { op: 'turnBack' })), /not on the way/);
});

test('who comes along is who was named: the others stay, and it is said before leaving; what is due on the way is said too', () => {
    const e = town(), to = spot(e, 'Harbour').id, robin = map(e).company[0]!; assert.equal(robin.name, ROBIN);
    assert.deepEqual(ways(e, to)!.staying, [robin]); assert.ok(ways(e, to)!.routes[1]!.notes.includes('Robin Vale stays here.')); assert.deepEqual(ways(e, to, robin.id)!.staying, []);
    done(use(e, { op: 'setOut', to, by: 'walk', with: [robin.id], minutes: 12, cents: 0, for: 3 })); assert.deepEqual([map(e).trip!.with, e.view().scene!.people.map(x => x.name)], [[robin], [ROBIN]]);
    done(use(e, { op: 'travelOn', for: null })); assert.deepEqual(spot(e, 'Harbour').people, [robin]);
    const f = town(); e.run(op('place.move', { actor: ROBIN, to: 'Hall' })); assert.match(refusal(use(e, { op: 'setOut', to: spot(e, 'Kitchen').id, by: 'walk', with: [robin.id], minutes: 12, cents: 0, for: null })), /not here any more/);
    f.run(op('goal.set', { who: SAM, title: 'Call the bank', deadline: '2026-03-02T21:50' })); const n = ways(f, spot(f, 'Harbour').id)!.routes; assert.ok(n[1]!.notes.includes('“Call the bank” is at 9:50 PM, before you get there.')); assert.ok(!n[0]!.notes.some(x => x.includes('bank')));
});

test('terms that changed since they were shown need another yes; what cannot be paid, or is closed, cannot be taken', () => {
    const e = town(), to = spot(e, 'Harbour').id, go = (minutes: number, cents: number) => use(e, { op: 'setOut', to, by: 'rideshare', with: [], minutes, cents, for: null });
    e.run(op('travel.line', { line: 'Night ride', minutes: 6, cents: 650 })); assert.match(refusal(go(5, 400)), /6 minutes and \$6\.50 now/); assert.equal(cents(e), 2000);
    e.run(op('money.update', { account: 'Checking', cents: 300 })); assert.equal(ways(e, to)!.routes.find(o => o.by === 'rideshare')!.why, 'It costs $6.50, and you have $3.'); refusal(go(6, 650));
    e.run(op('money.update', { account: 'Checking', cents: 3000 }), op('travel.closure', { line: 'Night ride', until: '2026-03-02T23:30', why: 'the bridge is up' }));
    const r = ways(e, to)!.routes; assert.deepEqual(r.map(o => [o.by, o.ok]), [['walk', true], ['rideshare', false]]); assert.equal(r[1]!.why, 'Closed until 11:30 PM: the bridge is up.'); assert.match(refusal(go(6, 650)), /bridge/); assert.equal(time(e), '21:40');
    const stale = e.view().head; e.run(op('clock.advance', { minutes: 1 })); assert.equal(use(e, { op: 'setOut', to, by: 'walk', with: [], minutes: 12, cents: 0, for: null }, stale).kind, 'stale');
});

test('a hidden place is nowhere: not in the list, a path, a plan, a line\'s name or an answer; nor is who is out of sight', () => {
    const e = town(); e.run(op('place.create', { name: 'VAULT', sort: 'room', parent: 'Flat', hidden: true }), op('place.create', { name: 'VAULT shelf', parent: 'VAULT' }), op('place.door', { place: 'Kitchen', to: 'VAULT' }), op('travel.line', { a: 'Harbour', b: 'VAULT', by: 'ferry', minutes: 9, name: 'VAULT ferry' }), op('actor.create', { name: 'Kim Ash' }), op('place.move', { actor: 'Kim Ash', to: 'Hall' }), op('place.door', { place: 'Kitchen', to: 'Hall', kind: 'door', state: 'locked', see: 'opaque' }),
        op('floorplan.set', { building: 'Flat', levels: [{ id: 'g', name: 'Ground', z: 0 }], rooms: { Kitchen: { level: 'g', polygon: [[0, 0], [4, 0], [4, 4], [0, 4]] }, Hall: { level: 'g', polygon: [[4, 0], [8, 0], [8, 4], [4, 4]] }, VAULT: { level: 'g', polygon: [[0, 4], [4, 4], [4, 8], [0, 8]] } }, portals: [{ kind: 'door', between: ['Kitchen', 'Hall'], at: [4, 2] }, { kind: 'door', between: ['Kitchen', 'VAULT'], at: [2, 4] }], entrance: 'Kitchen' }));
    const m = map(e), all = JSON.stringify([m, ...m.places.map(p => ways(e, p.id))]); assert.ok(!/VAULT/.test(all)); assert.ok(!/Kim/.test(all)); assert.deepEqual(m.plans[0]!.rooms.map(r => r.name).sort(), ['Hall', 'Kitchen']);
    const secret = Object.values((e.state().world['place'] as { places: Record<string, { id: string; name: string }> }).places).find(p => p.name === 'VAULT')!.id;
    assert.equal(ways(e, secret), null); assert.equal(ways(e, 'nothing'), null); assert.equal(refusal(use(e, { op: 'move', to: secret })), refusal(use(e, { op: 'move', to: 'nothing' }))); assert.equal(refusal(use(e, { op: 'setOut', to: secret, by: 'walk', with: [], minutes: 1, cents: 0, for: null })), refusal(use(e, { op: 'setOut', to: 'nothing', by: 'walk', with: [], minutes: 1, cents: 0, for: null })));
    assert.deepEqual(spot(e, 'Hall').move, { ok: false, why: 'The door is locked.' }); assert.equal(refusal(use(e, { op: 'move', to: spot(e, 'Hall').id })), 'The door is locked.'); assert.equal(readMap(e.ctx(BLAIR), e.p, e.story), null); assert.ok(ALEX);
});

test('no map of the world: nothing is made up; a place with hours says when it is closed on arrival', () => {
    const e = town(); e.run(op('place.create', { name: 'Far Shore', sort: 'town' })); assert.deepEqual([ways(e, spot(e, 'Far Shore').id)!.routes, ways(e, spot(e, 'Far Shore').id)!.unmapped], [[], true]);
    e.run(op('place.create', { name: 'Cafe', parent: 'Harbour' }), op('hours.set', { place: 'Cafe', hours: '07:00–21:50 daily' })); const r = ways(e, spot(e, 'Cafe').id)!.routes; assert.equal(spot(e, 'Cafe').hours!.open, true);
    assert.deepEqual(r.map(o => [o.by, o.notes.includes('Cafe is closed when you get there.')]), [['rideshare', false], ['walk', true]]);
});
