// P09.1: what is due comes up once and in order; the six tiers follow people without touching what they have or owe; and
// the city's own life and its closures come out the same however the clock is moved.
import test from 'node:test';
import assert from 'node:assert/strict';
import { z } from 'zod';
import { defineCatalog, type ModuleDef, type Operation } from '@cn2/core';
import { CATALOG, QUEUE_RUN_MAX, promptSections } from '../src/index.ts';
import { happensOn } from '../src/when.ts';
import { DAY, W, inSteps, op, past } from './story.ts';


// ---- the queue ----
const errands = [
    op('queue.add', { key: 'b', what: 'pay the rent', at: '2026-01-03T09:00', domain: 'money' }), op('queue.add', { key: 'a', what: 'the fair opens', at: '2026-01-03T09:00', domain: 'calendar' }),
    op('queue.add', { key: 'c', what: 'a bill', at: '2026-01-03T09:00', domain: 'money' }), op('queue.add', { key: 'noon', what: 'the bell', at: '2026-01-01T12:00', every: DAY, expires: '2026-01-04T12:00' }),
    op('queue.add', { key: 'late', what: 'after the rent', at: '2026-01-02T09:00', after: ['b'] }), op('queue.add', { key: 'never', what: 'only by the 2nd', at: '2026-01-01T10:00', after: ['b'], expires: '2026-01-02T10:00' }),
];

test('what is due comes up once, by time, then by what it concerns, then by when it was asked for', () => {
    const w = new W().do(...errands, past(4 * DAY));
    assert.deepEqual(w.due(), ['noon 01-01T12:00', 'noon 01-02T12:00', 'a 01-03T09:00', 'b 01-03T09:00', 'c 01-03T09:00', 'late 01-03T09:00', 'noon 01-03T12:00', 'noon 01-04T12:00'].sort((x, y) => w.due().indexOf(x) - w.due().indexOf(y)));
    assert.deepEqual(w.due().filter(x => !x.startsWith('late')), ['noon 01-01T12:00', 'noon 01-02T12:00', 'a 01-03T09:00', 'b 01-03T09:00', 'c 01-03T09:00', 'noon 01-03T12:00', 'noon 01-04T12:00']);
    assert.ok(w.due().indexOf('late 01-03T09:00') > w.due().indexOf('b 01-03T09:00'), 'after what it waited for');
    assert.equal(w.ask<{ status: string }>('queue', 'endOf', 'never').status, 'expired');
    assert.deepEqual(w.ask<unknown[]>('queue', 'waiting'), [], 'nothing left waiting');
});

test('exactly at the end of a move counts, one minute short does not, and nothing comes up twice', () => {
    const w = new W().do(op('queue.add', { key: 'rent', what: 'the rent', at: '2026-01-01T10:00' }), past(59));
    assert.deepEqual(w.due(), []);
    w.do(past(1));
    assert.deepEqual(w.due(), ['rent 01-01T10:00']);
    // Asked for again, the clock set back and forward, run by hand: once.
    w.do(op('queue.add', { key: 'rent', what: 'the rent', at: '2026-01-01T10:00' }), op('clock.set', { at: '2026-01-01T09:30' }), past(60), op('queue.run'));
    assert.deepEqual(w.due(), ['rent 01-01T10:00']);
});

test('many short moves of the clock and one long one bring up the same things', () => {
    const runs = [4 * DAY, DAY, 360, 45].map(step => { const w = new W().do(...errands, ...inSteps(4 * DAY, step)); return { due: [...w.due()].sort(), ended: w.ask<Array<{ key: string; at: string; status: string }>>('queue', 'ended').map(e => `${e.key} ${e.at} ${e.status}`).sort() }; });
    for (const r of runs.slice(1)) assert.deepEqual(r, runs[0]);
});

test('a very long move stops at a checkpoint, and carrying on repeats nothing', () => {
    const w = new W().do(op('queue.add', { key: 'tick', what: 'every ten minutes', at: '2026-01-01T09:10', every: 10 }), past(30 * DAY));
    const all = 30 * DAY / 10;
    assert.equal(w.due().length, 2 * QUEUE_RUN_MAX);
    assert.ok(w.ask<string>('queue', 'through') < w.ask<string>('clock', 'at'));
    for (let i = 0; i < 10 && w.ask<boolean>('queue', 'behind', w.ask('clock', 'at')); i++) w.do(op('queue.run'));
    assert.equal(w.due().length, all);
    assert.equal(new Set(w.due()).size, all, 'each occurrence once');
});

test('something that comes up while the clock moves takes its own place in the order; something that only causes itself is stopped', () => {
    // A module that answers "first" with a follow-up an hour later, and "loop" with itself at the same instant.
    const echo: ModuleDef = {
        id: 'echo', version: '1.0.0', engine: '^1.0.0', summary: 'A test module that acts on what is due.', requires: { queue: '^1.0.0' }, state: z.strictObject({}), initial: {},
        commands: { 'echo.note': { summary: 'x', schema: 1, payload: z.strictObject({}), permissions: ['system'], plan: () => ({}) } }, events: {}, selectors: {},
        hooks: [{ on: 'queue.due', summary: 'x', react: (_c, d: { key: string; at: string }) => (d.key === 'first' ? [op('queue.add', { key: 'reply', what: 'a reply', at: '2026-01-01T11:00', cause: 'first' })] : d.key.startsWith('loop') ? [op('queue.add', { key: `loop${Number(d.key.slice(4)) + 1}`, what: 'again', at: d.at, cause: d.key })] : []) }],
        modelView: () => ({}), modelFields: [], examples: [{ name: 'x', ops: [op('echo.note')], expect: 'forbidden' }],
    };
    const cat = defineCatalog({ modules: [...CATALOG.modules, echo], base: CATALOG.base, legacy: CATALOG.legacy });
    const setup = [op('queue.add', { key: 'first', what: 'x', at: '2026-01-01T10:00' }), op('queue.add', { key: 'last', what: 'x', at: '2026-01-01T12:00' })];
    const long = new W(cat).do(...setup, past(DAY)), short = new W(cat).do(...setup, ...inSteps(DAY, 30));
    assert.deepEqual(long.due(), ['first 01-01T10:00', 'reply 01-01T11:00', 'last 01-01T12:00']);
    assert.deepEqual(short.due(), long.due());
    const w = new W(cat).do(op('queue.add', { key: 'loop0', what: 'x', at: '2026-01-01T10:00' }), ...inSteps(DAY, 60));
    assert.equal(w.due().length, 9);
    assert.equal(w.ask<{ status: string }>('queue', 'endOf', 'loop9').status, 'stopped');
});

test('something whose cause was called off is refused, with why; each reader sees what is meant for them', () => {
    const w = new W().do(op('queue.add', { key: 'van', what: 'the van comes', at: '2026-01-02T09:00', audience: ['x9'] }), op('queue.add', { key: 'unload', what: 'unload it', at: '2026-01-02T10:00', after: ['van'] }));
    assert.deepEqual(w.ask<Array<{ key: string }>>('queue', 'seenBy', 'x1').map(t => t.key), ['unload']);
    w.do(op('queue.cancel', { key: 'van', why: 'it broke down' }), past(2 * DAY));
    assert.deepEqual(w.due(), []);
    assert.match(w.ask<{ why: string }>('queue', 'endOf', 'unload').why, /van did not happen/);
});

// ---- tiers ----
const people = () => new W().do(
    op('place.create', { name: 'Cafe' }, 2), op('place.create', { name: 'Pier' }, 2), op('actor.create', { name: 'Sam Reed' }), op('scene.player', { actor: 'Sam Reed' }), op('place.move', { actor: 'Sam Reed', to: 'Cafe' }),
    op('resident.add', { name: 'Robin Vale', job: 'baker', home: 'Pier' }), op('resident.add', { name: 'Jo Park', ties: [{ to: 'Sam Reed', text: 'sister' }] }), op('resident.add', { name: 'Kit Moss' }));

test('promotion and demotion preserve identity and debts', () => {
    const w = people().do(op('actor.create', { name: 'Robin Vale' }), op('place.move', { actor: 'Robin Vale', to: 'Pier' }),
        op('money.account', { name: 'Robin checking', owner: 'Robin Vale', cents: 5000 }), op('money.debt', { debt: 'Loan from Kit', owner: 'Robin Vale', cents: 120000 }), op('item.create', { name: 'brass key', holder: { kind: 'carried', ref: 'Robin Vale' }, owner: 'Robin Vale' }, 2),
        op('knowledge.add', { text: 'Robin is moving away', knownBy: ['Robin Vale'] }), op('schedule.add', { title: 'Robin repays Kit', at: '2026-03-01T10:00' }),
        op('goal.set', { who: 'Robin Vale', title: 'see the dentist', kind: 'appointment', at: '2026-03-01T15:00' }));
    const robin = w.id('Robin Vale'), rest = () => Object.fromEntries(Object.entries(w.world).filter(([k]) => !['tier', 'place', 'clock', 'posture', 'scene', 'item', 'city'].includes(k)));
    const things = () => w.ask<Array<{ name: string; owner: string }>>('item', 'all').map(i => [i.name, i.owner]);
    const before = structuredClone(rest()), had = things(), seen: string[] = [];
    const step = (...ops: Operation[]) => { w.do(...ops); seen.push(w.ask('tier', 'of', robin)); assert.deepEqual(rest(), before, `${ops[0]!.kind} changed something else`); assert.deepEqual(things(), had); };
    step(op('tier.keep', { who: 'Robin Vale', tier: 'recurring' }));
    step(op('place.move', { actor: 'Robin Vale', to: 'Cafe' }));   // in: at once
    step(op('place.move', { actor: 'Robin Vale', to: 'Pier' }));   // out: not yet
    w.do(past(61)); seen.push(w.ask('tier', 'of', robin));
    step(op('tier.rest', { who: 'Robin Vale', why: 'abroad' }));
    step(op('tier.wake', { who: 'Robin Vale', why: 'a letter' }));
    assert.deepEqual(seen, ['important', 'active', 'active', 'important', 'dormant', 'important']);
    assert.deepEqual(w.ask<Array<{ cents: number }>>('money', 'debts').map(d => d.cents), [120000]);
    assert.equal(w.ask<unknown[]>('tier', 'naps', robin).length, 1, 'the time away is kept, once');
});

test('a resident who walks in is one person, linked for good, whatever either is called later', () => {
    const w = people();
    const res = w.id('Kit Moss');
    assert.equal(w.ask('tier', 'of', res), 'background');
    assert.equal(w.ask('tier', 'of', w.id('Jo Park')), 'recurring', 'tied to the story\'s people');
    w.do(op('actor.create', { name: 'Kit Moss' }));
    const actor = w.ask<Array<{ id: string; name: string }>>('actor', 'all').find(a => a.name === 'Kit Moss')!.id;
    assert.equal(w.ask('tier', 'subject', actor), res);
    w.do(op('resident.update', { resident: 'Kit Moss', name: 'Kit Moss-Vale' }), op('place.move', { actor: 'Kit Moss', to: 'Cafe' }), past(10));
    assert.equal(w.ask('tier', 'of', res), 'active');
    assert.equal(w.ask('tier', 'subject', actor), res, 'still the same person');
    assert.equal(Object.keys(w.ask<{ people: object }>('tier', 'state').people).filter(k => k === actor).length, 0, 'never followed twice');
});

test('going down is dated from when they left, however the clock is moved; a short step out changes nothing', () => {
    const run = (step: number) => { const w = people().do(op('actor.create', { name: 'Robin Vale' }), op('place.move', { actor: 'Robin Vale', to: 'Cafe' }), past(5), op('place.move', { actor: 'Robin Vale', to: 'Pier' }), ...inSteps(30 * DAY, step)); return w.ask<object>('tier', 'state'); };
    const once = run(30 * DAY);
    for (const step of [DAY, 7 * DAY]) assert.deepEqual(run(step), once);
    const w = people().do(op('actor.create', { name: 'Robin Vale' }), op('place.move', { actor: 'Robin Vale', to: 'Cafe' }));
    const since = w.ask<{ since: string }>('tier', 'why', w.id('Robin Vale')).since;
    w.do(op('place.move', { actor: 'Robin Vale', to: 'Pier' }), past(30), op('place.move', { actor: 'Robin Vale', to: 'Cafe' }), past(60));
    assert.deepEqual([w.ask('tier', 'of', w.id('Robin Vale')), w.ask<{ since: string }>('tier', 'why', w.id('Robin Vale')).since], ['active', since]);
});

test('someone put away wakes before they are dealt with: they enter, a text, something of theirs comes due', () => {
    const away = () => people().do(op('actor.create', { name: 'Robin Vale' }), op('place.move', { actor: 'Robin Vale', to: 'Pier' }), op('tier.rest', { who: 'Robin Vale' }));
    const of = (w: W) => w.ask('tier', 'of', w.id('Robin Vale'));
    assert.equal(of(away().do(past(40 * DAY))), 'dormant', 'time alone does not wake them');
    assert.equal(of(away().do(op('place.move', { actor: 'Robin Vale', to: 'Cafe' }))), 'active');
    assert.equal(of(away().do(op('text.add', { from: 'Sam Reed', to: 'Robin Vale', text: 'Are you back?' }))), 'important');
    const w = away();
    w.do(op('queue.add', { key: 'loan', what: 'the loan is due', at: '2026-02-01T09:00', subject: w.id('Robin Vale') }), past(40 * DAY));
    assert.equal(of(w), 'important');
    assert.deepEqual(w.due(), ['loan 02-01T09:00'], 'a deadline comes due whatever the tier');
    const debtor = away().do(op('money.debt', { debt: 'Loan from Kit', owner: 'Robin Vale', cents: 5000, due: '2026-01-20T09:00' }), past(10 * DAY));
    assert.equal(of(debtor), 'dormant');
    assert.equal(of(debtor.do(past(10 * DAY))), 'important', 'a debt that falls due wakes who owes it');
});

test('someone from the crowd who is met is counted once', () => {
    const w = new W().do(op('resident.population', { count: 40000, seed: 'harbour' }), op('resident.meet', { n: 7 }), op('resident.meet', { n: 7 }));
    assert.deepEqual(w.ask('resident', 'crowd'), { count: 40000, met: 1, unnamed: 39999 });
    assert.equal(w.ask<unknown[]>('resident', 'all').length, 1);
});

// ---- the city's own life ----
const NAMES = ['Ada Finch', 'Ben Marsh', 'Cleo Voss', 'Dov Hart', 'Eli Brook', 'Fay Lund', 'Hal Quint', 'Ida Rowe'];
function town(names = NAMES) {
    const w = new W().do(...['Alder Row', 'Birch Hill'].map(n => op('place.create', { name: n, sort: 'district' }, 2)), op('place.create', { name: 'Fern Cafe', sort: 'cafe' }, 2), op('hours.set', { place: 'Fern Cafe', hours: '09–17' }));
    for (const n of names) w.do(op('resident.add', { name: n, age: 30, home: 'Alder Row', inWorld: true }));
    return w.do(op('city.life', { since: '2026-01-05', rate: 0.3, world: 'Harbour' }));
}
/** The city as anyone would tell it: by names, since each story gives its own ids. */
const told = (w: W) => ({ lived: w.ask<Array<{ at: string; text: string }>>('city', 'lived').map(e => `${e.at} ${e.text}`), homes: Object.fromEntries(w.ask<Array<{ name: string; home: string }>>('resident', 'all').map(r => [r.name, w.ask<{ name: string }>('place', 'get', r.home).name]).sort()) });

test('the city lives the same weeks however the clock is moved, and in every story of the same world', () => {
    const a = town().do(past(200 * DAY));
    assert.ok(told(a).lived.length > 30);
    assert.deepEqual(told(town().do(...inSteps(200 * DAY, 7 * DAY))), told(a));
    assert.deepEqual(told(town().do(...inSteps(200 * DAY, 13 * DAY + 77))), told(a));
    // Another story, whose people were added in another order.
    assert.deepEqual(told(town([...NAMES].reverse()).do(past(200 * DAY))), told(a));
    const other = town();
    assert.notDeepEqual(told(other.do(op('city.life', { since: '2026-01-05', world: 'Inland' }), past(200 * DAY))).lived, told(a).lived);
    const n = a.events.filter(e => e.type === 'city.weeksLived').length;
    a.do(op('clock.set', { at: '2026-03-01T09:00' }), op('clock.set', { at: '2026-07-20T09:00' }));
    assert.equal(a.events.filter(e => e.type === 'city.weeksLived').length, n, 'a week is lived once, even when the clock was set back');
});

test('a scene is told how someone it mentions is doing, by how closely they are followed', () => {
    const w = town().do(past(200 * DAY));
    const line = (name: string) => promptSections(w.cat, w.bundle, w.world, { recent: `Have you seen ${name}?` }).find(s => s.id === 'elsewhere')?.lines.find(l => l.text.startsWith(name))?.text ?? '';
    const busy = NAMES.find(n => w.ask<unknown[]>('city', 'lifeOf', n, w.ask('clock', 'at')).length >= 2)!;
    assert.match(line(busy), /Lately: /);
    const plain = line(busy);
    w.do(op('tier.rest', { who: busy }));
    assert.ok(line(busy).length < plain.length, 'less is said of someone put away');
});

// ---- closures ----
test('a closure shuts a place whatever its hours say, ends by itself or when it opens again, and says only what the door says', () => {
    const w = new W().do(op('place.create', { name: 'Workshop' }, 2), op('hours.set', { place: 'Workshop', hours: '24h' }), op('actor.create', { name: 'Robin' }));
    const id = w.ask<Array<{ id: string }>>('place', 'all')[0]!.id, st = (t = w.ask<string>('clock', 'at')) => w.ask<{ open: boolean; text: string }>('hours', 'status', id, t);
    w.do(op('hours.close', { place: 'Workshop', from: '2026-01-02T00:00', until: '2026-01-05T00:00', why: 'stocktaking' }), op('knowledge.add', { text: 'The workshop shut because Robin owes the bank', knownBy: ['Robin'] }));
    assert.equal(st().open, true, 'not before it begins');
    assert.deepEqual(st('2026-01-02T00:00:00'), { open: false, text: 'closed for stocktaking until 2026-01-05' });
    assert.equal(st('2026-01-05T00:00:00').open, true, 'its last minute is before its end');
    w.do(op('hours.close', { place: 'Workshop' }));
    assert.equal(st().text, 'closed until further notice');
    assert.doesNotMatch(JSON.stringify(w.world['hours']), /bank/);
    // The city's own renovations never undo what the story did.
    w.sys(op('hours.closures', { list: [{ place: id, from: '2026-01-03T09:00:00', until: '2026-01-04T09:00:00', why: 'renovation' }] }));
    assert.equal(st('2026-01-04T10:00:00').open, false);
    w.do(op('hours.reopen', { place: 'Workshop' }));
    assert.equal(st().open, true);
    w.do(op('hours.close', { place: 'Workshop' }), op('place.remove', { place: 'Workshop' }));
    assert.deepEqual(w.world['hours'], { hours: {}, closed: {} });
});

test('P09.4 a town moves in at once: as if each came alone, whoever lives here stays as they are, and nobody else may bring them', () => {
    const people = [{ name: 'Ada Birch', age: 30, inWorld: true, ties: [{ to: 'Sam Reed', text: 'aunt' }] }, { name: 'Bo Crane', job: 'baker' }, { name: ' bo crane ' }, { name: 'Cy Dale' }];
    const base = () => new W().do(op('actor.create', { name: 'Sam Reed' }), op('resident.add', { name: 'Cy Dale', job: 'pilot' })), names = (w: W) => w.ask<Array<{ name: string; job?: string }>>('resident', 'all').map(r => ({ ...r, id: '' }));
    const many = base().do(op('resident.many', { people })), one = base().do(...[people[0]!, people[1]!].map(x => op('resident.add', x)));
    assert.deepEqual(names(many), names(one));
    assert.equal(names(many).find(r => r.name === 'Cy Dale')!.job, 'pilot');
    const tiers = (w: W) => Object.values((w.world['tier'] as { people: Record<string, object> }).people).map(x => JSON.stringify(x)).sort();
    assert.deepEqual(tiers(many), tiers(one), 'someone with a tie to the cast is followed');
    const n = many.events.length;
    many.do(op('resident.many', { people })); assert.equal(many.events.length, n, 'a second time changes nothing');
    for (const role of ['model', 'player', 'viewer'] as const) assert.equal(many.try([op('resident.many', { people: [{ name: 'Di Elm' }] })], role).ok, false, role);
    const bad = many.try([op('resident.many', { people: [{ name: 'Di Elm' }, { name: '  ' }] })]);
    assert.ok(!bad.ok && bad.errors[0]!.field === 'payload.people.1.name'); assert.equal(names(many).length, 3, 'all or none');
});

// ---- what is said in town (P10.2-4) ----
type Told = { id: string; of: string; headline: string; change?: string; at: string };
const said = (w: W) => (w.world['city'] as { reports: Told[] }).reports;
const pier = () => new W().do(op('place.create', { name: 'Pier' }, 2), op('place.create', { name: 'Isle' }, 2), op('travel.map', { coords: { Pier: [0, 0], Isle: [4, 0] } }), op('travel.line', { a: 'Pier', b: 'Isle', by: 'ferry', minutes: 20, cents: 500, name: 'Isle ferry' }));
const shut = (more = {}) => op('city.report', { headline: 'The ferry stops', line: 'Isle ferry', shut: true, starts: '2026-01-02T10:00', ends: '2026-01-02T20:00', ...more });

test('a report that shuts something shuts it; a correction moves the time, a retraction opens it, and every version is kept', () => {
    const w = pier().do(shut()), line = () => JSON.stringify((w.world['travel'] as { closed?: unknown }).closed ?? w.world['travel']);
    assert.match(line(), /2026-01-02T20:00/); const first = said(w)[0]!;
    w.do(shut()); assert.equal(said(w).length, 1, 'the same words again say nothing new');
    w.do(op('city.report', { headline: 'The ferry is back at noon', about: 'The ferry stops', change: 'correction', ends: '2026-01-02T12:00' }));
    assert.match(line(), /2026-01-02T12:00/); assert.doesNotMatch(line(), /2026-01-02T20:00/);
    w.do(op('city.report', { headline: 'The ferry runs after all', about: 'The ferry is back at noon', change: 'retraction' }));
    assert.doesNotMatch(line(), /2026-01-02T1/); assert.deepEqual(said(w).map(r => r.of), [first.of, first.of, first.of]); assert.deepEqual(said(w)[0], first, 'what was said first stays as it was said');
});

test('what one is told in the story: today\'s dates by every sort of "when", and the newest word on each matter', () => {
    const when = (at: string, w: string) => promptSections(CATALOG, new W().bundle, new W().do(op('clock.set', { at }), op('calendar.add', { title: 'Fair', when: w })).world, { recent: '' }).find(s => s.id === 'calendar')?.lines.length ?? 0;
    for (const [w, yes, no] of [['2026-10-24', '2026-10-24T12:00', '2027-10-24T12:00'], ['10-24', '2027-10-24T12:00', '2027-10-25T12:00'], ['tue', '2026-03-03T12:00', '2026-03-04T12:00']] as const) assert.deepEqual([when(yes, w), when(no, w)], [1, 0], w);
    const w = pier().do(shut(), op('city.report', { headline: 'It will be noon', about: 'The ferry stops', change: 'correction', ends: '2026-01-02T12:00' }), op('city.report', { headline: 'A whale was seen', as: 'rumour' }));
    const all = promptSections(CATALOG, w.bundle, w.world, { recent: '' }).flatMap(s => s.lines).filter(l => l.id.startsWith('report:')).map(l => l.text).join('\n');
    assert.match(all, /Correction: It will be noon/); assert.doesNotMatch(all, /The ferry stops/); assert.match(all, /Rumour, unconfirmed: A whale was seen/);
});

test('happensOn: weekly, the nth weekday of every month or of one, the last one, a stretch over new year', () => {
    const on = (w: Parameters<typeof happensOn>[0], ...dates: string[]) => dates.map(d => happensOn(w, d));
    assert.deepEqual(on({ every: 'week', days: [2] }, '2026-03-03', '2026-03-04'), [true, false]);
    assert.deepEqual(on({ every: 'year', nth: 4, day: 4, month: 10 } as never, '2026-11-26', '2026-10-22', '2026-11-19'), [true, false, false]);
    assert.deepEqual(on({ every: 'month', nth: -1, day: 5 } as never, '2026-03-27', '2026-03-20'), [true, false]);
    assert.deepEqual(on({ every: 'year', from: '12-30', to: '01-02' }, '2026-12-31', '2027-01-02', '2027-01-03'), [true, true, false]);
    assert.deepEqual(on({ every: 'once', from: '2026-05-01', to: '2026-05-03' }, '2026-05-02', '2027-05-02'), [true, false]);
});
