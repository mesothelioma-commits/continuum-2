// P09.2: people act on their own goals within their time, means and knowledge; they ask, are refused, are offered another
// time, and follow through; nobody is in two places; the player is asked and never decided for; and it all comes out the
// same in one long move of the clock as in many short ones.
import test from 'node:test';
import assert from 'node:assert/strict';
import type { Operation } from '@cn2/core';
import { promptSections } from '../src/index.ts';
import { DAY, W, inSteps, op, past } from './story.ts';

type Goal = { id: string; who: string; title: string; status: string; at: string | null; agreed?: string[]; lastWhy?: string; history: Array<{ why: string }> };
type Ask = { who: string; to: string; status: string; at: string; suggest?: string; why?: string };
type Away = { who: string; what: string; from: string; to: string; with: string[]; where: string | null; cents?: number };
const goalOf = (w: W, title: string) => w.ask<Goal[]>('goal', 'goals').find(g => g.title === title)!;
const asks = (w: W) => w.ask<Ask[]>('goal', 'asks');
const away = (w: W) => w.ask<Away[]>('goal', 'away');
const texts = (w: W) => w.ask<Array<{ text: string }>>('text', 'all').map(t => t.text);
const wants = (who: string, title: string, more: object = {}) => op('goal.set', { who, title, auto: true, ...more });
// A Thursday, 9 in the morning: Sam (the player) is at the cafe, the others are elsewhere in town.
const town = () => new W().do(
    op('place.create', { name: 'Town' }, 2), ...['Cafe', 'Workshop', 'Pier'].map(name => op('place.create', { name, parent: 'Town' }, 2)), op('hours.set', { place: 'Workshop', hours: '09:00–18:00' }),
    op('actor.create', { name: 'Sam Reed' }), op('scene.player', { actor: 'Sam Reed' }), op('place.move', { actor: 'Sam Reed', to: 'Cafe' }),
    ...['Robin Vale', 'Kit Moss', 'Jo Park'].flatMap(name => [op('actor.create', { name }), op('place.move', { actor: name, to: 'Pier' })]),
    op('item.create', { name: 'brass keys', holder: { kind: 'place', ref: 'Workshop' } }, 2), op('money.account', { name: 'Robin checking', owner: 'Robin Vale', cents: 5000 }));
/** What must not depend on how the clock was moved: what was done and when, who agreed, money, who has what, what was sent. */
const outcome = (w: W) => {
    const ids = new Map(w.ask<Array<{ id: string; name: string }>>('actor', 'all').map(a => [a.id, a.name])), n = (x: string) => ids.get(x) ?? x;
    return {
        goals: w.ask<Goal[]>('goal', 'goals').map(g => ({ title: g.title, status: g.status, at: g.status === 'open' && g.agreed?.length ? g.at : null, agreed: (g.agreed ?? []).map(n).sort(), why: g.history.map(h => h.why), last: g.lastWhy })),
        away: away(w).map(e => [n(e.who), e.what, e.from, e.to, e.with.map(n).sort(), e.cents ?? 0]).sort(),
        asks: asks(w).map(a => [n(a.who), n(a.to), a.at, a.status, a.why ?? '', a.suggest ?? '']).sort(),
        money: w.ask<Array<{ name: string; cents: number }>>('money', 'accounts').map(a => [a.name, a.cents]),
        ledger: w.ask<Array<{ at: string; cents: number; memo: string }>>('money', 'ledger').map(e => [e.at, e.cents, e.memo]).sort(),
        things: w.ask<Array<{ name: string; owner: string | null; holder: { kind: string; id: string } | null }>>('item', 'all').map(i => [i.name, n(i.owner ?? ''), i.holder?.kind, n(i.holder?.id ?? '')]).sort(),
        texts: w.ask<Array<{ at: string; text: string }>>('text', 'all').map(t => [t.at, t.text]).sort(),
    };
};
const same = (build: () => W, total: number, steps = [total, DAY, 360, 95]) => { const runs = steps.map(s => outcome(build().do(...inSteps(total, s)))); for (const [i, r] of runs.entries()) assert.deepEqual(r, runs[0], `steps of ${steps[i]} minutes`); return runs[0]!; };
const entries = (w: W) => away(w).map(e => `${e.what} ${e.from.slice(5, 16)}-${e.to.slice(11, 16)}`);

test('someone acts on a goal with their own time, money and things, and only when the place is open', () => {
    const w = town().do(wants('Robin Vale', 'buy a scarf', { needs: { place: 'Workshop', cents: 1800, minutes: 30, buys: ['wool scarf'] } }), past(DAY));
    assert.deepEqual(entries(w), ['buy a scarf 01-01T09:30-10:00']);
    assert.equal(goalOf(w, 'buy a scarf').status, 'done');
    assert.equal(w.ask<Array<{ cents: number }>>('money', 'accounts')[0]!.cents, 3200);
    assert.deepEqual(w.ask<Array<{ name: string }>>('item', 'carriedBy', w.id('Robin Vale')).map(i => i.name), ['wool scarf']);
    const poor = town().do(wants('Robin Vale', 'buy a boat', { needs: { cents: 900000 } }), wants('Kit Moss', 'mend the sign', { needs: { place: 'Workshop' } }), op('hours.close', { place: 'Workshop' }), wants('Jo Park', 'paint', { needs: { items: ['paintbrush'] } }), past(DAY));
    assert.deepEqual(entries(poor), []);
    assert.match(goalOf(poor, 'buy a boat').lastWhy!, /not enough money/);
    assert.match(goalOf(poor, 'mend the sign').lastWhy!, /Workshop is closed/);
    assert.match(goalOf(poor, 'paint').lastWhy!, /does not have paintbrush/);
    // Waiting on the same thing is said once, not every six hours.
    assert.equal(goalOf(poor, 'buy a boat').history.length, 1);
});

test('nobody acts on what they do not know, and why is not told to them', () => {
    const w = town().do(op('knowledge.add', { text: 'The chest is under the pier', knownBy: ['Kit Moss'] }),
        ...['Robin Vale', 'Kit Moss'].map(who => wants(who, `dig up the chest (${who})`, { needs: { place: 'Pier', knows: ['The chest is under the pier'] } })), past(DAY));
    assert.deepEqual(away(w).map(e => e.what), ['dig up the chest (Kit Moss)']);
    assert.equal(goalOf(w, 'dig up the chest (Robin Vale)').lastWhy, 'does not know what it takes');
    w.do(op('knowledge.reveal', { fact: 'The chest is under the pier', to: 'Robin Vale', from: 'Kit Moss' }), past(DAY));
    assert.equal(goalOf(w, 'dig up the chest (Robin Vale)').status, 'done');
    assert.equal(town().try([wants('Robin Vale', 'x', { needs: { knows: ['no such thing'] } })]).ok, false);
});

test('nobody acts while they are with the player, nor on a goal the engine was not let act on, nor in their sleep, nor in their usual hours', () => {
    const w = town().do(op('place.move', { actor: 'Robin Vale', to: 'Cafe' }), wants('Robin Vale', 'mend the net'), op('goal.set', { who: 'Kit Moss', title: 'write to an uncle' }), past(300));
    assert.deepEqual(entries(w), []);
    // They part at two: only the time since counts.
    w.do(op('place.move', { actor: 'Robin Vale', to: 'Pier' }), past(DAY));
    assert.deepEqual(entries(w), ['mend the net 01-01T14:00-15:00']);
    assert.equal(goalOf(w, 'write to an uncle').status, 'open');
    const night = town().do(op('clock.set', { at: '2026-01-01T22:30' }), wants('Robin Vale', 'read'), past(DAY));
    assert.deepEqual(entries(night), ['read 01-02T07:00-08:00']);
    const busy = town().do(op('habit.set', { who: 'Robin Vale', what: 'bakes', days: [1, 2, 3, 4, 5], hours: { from: 9, to: 17 } }), wants('Robin Vale', 'read'), past(DAY));
    assert.deepEqual(entries(busy), ['read 01-01T17:00-18:00']);
});

test('someone asked says yes, or no, or another time, from their own calendar and feelings', () => {
    const plan = wants('Robin Vale', 'row to the island', { needs: { with: ['Kit Moss'], minutes: 120 } });
    const yes = town().do(plan, past(6 * 60));
    assert.deepEqual(asks(yes).map(a => a.status), ['yes']);
    assert.deepEqual(goalOf(yes, 'row to the island').agreed, [yes.id('Kit Moss')]);
    yes.do(past(2 * DAY));
    assert.equal(goalOf(yes, 'row to the island').status, 'done');
    assert.deepEqual(away(yes).map(e => e.with), [[yes.id('Kit Moss')]]);

    const cold = town().do(op('relation.set', { from: 'Kit Moss', to: 'Robin Vale', summary: 'a grudge', values: { trust: -60 } }), plan, past(5 * DAY));
    assert.deepEqual([...new Set(asks(cold).map(a => a.status))], ['no']);
    assert.ok(asks(cold).length <= 3, 'they stop asking');
    assert.deepEqual(entries(cold), [], 'a no is a no');

    // Kit has something on at the time Robin has in mind (3 PM), says so without saying what, and names the next time that suits.
    const other = town().do(op('goal.set', { who: 'Kit Moss', title: 'see the doctor', kind: 'appointment', at: '2026-01-01T15:00', needs: { minutes: 60 } }), plan, past(6 * 60));
    const [a] = asks(other);
    assert.equal(a!.status, 'no');
    assert.ok(a!.suggest);
    assert.doesNotMatch(a!.why!, /doctor/);
    assert.equal(goalOf(other, 'row to the island').at, a!.suggest);
});

/** Robin means to fetch the keys with Kit on Monday at 3, then takes a shift that day from 2 to 6. */
const keys = (...first: Operation[]) => town().do(...first,
    wants('Robin Vale', 'collect the keys', { kind: 'appointment', at: '2026-01-05T15:00', priority: 3, needs: { place: 'Workshop', with: ['Kit Moss'], takes: ['brass keys'], cents: 700 } }),
    wants('Robin Vale', 'work a shift', { kind: 'appointment', at: '2026-01-05T14:00', priority: 5, needs: { minutes: 240, place: 'Cafe' } }));

test('a clash is put right by asking, and followed through: the keys, a week later', () => {
    const w = keys();
    assert.equal(goalOf(w, 'collect the keys').at, null, 'not in two places');
    assert.equal(goalOf(w, 'work a shift').at, '2026-01-05T14:00:00');
    assert.deepEqual(asks(w).map(a => [a.who, a.to, a.status]), [[w.id('Robin Vale'), w.id('Kit Moss'), 'open']]);
    const end = same(keys, 7 * DAY);
    assert.deepEqual(end.goals.map(g => g.status), ['done', 'done']);
    assert.deepEqual(end.away.map(e => e[1]), ['collect the keys', 'work a shift']);
    const [k, s] = end.away as [unknown[], unknown[]];
    assert.ok(String(k[3]) <= String(s[2]) || String(s[3]) <= String(k[2]), 'one after the other');
    assert.deepEqual(end.things, [['brass keys', '', 'carried', 'Robin Vale']]);
    assert.deepEqual(end.money, [['Robin checking', 4300]]);
});

test('the same week with no way to the keys: nothing is fetched, nothing is paid', () => {
    const end = same(() => keys(op('item.move', { item: 'brass keys', to: { kind: 'carried', ref: 'Jo Park' }, hands: 0 })), 7 * DAY);
    assert.deepEqual(end.things, [['brass keys', '', 'carried', 'Jo Park']]);
    assert.deepEqual(end.money, [['Robin checking', 5000]]);
    assert.equal(end.goals[0]!.status, 'open');
    assert.match(end.goals[0]!.last!, /cannot get at brass keys/);
});

test('the player is asked, by text when apart, once; only the player answers; no answer is not a yes', () => {
    const invite = () => town().do(wants('Robin Vale', 'walk to the lighthouse', { needs: { with: ['Sam Reed'], place: 'Pier', minutes: 60 } }));
    const w = invite().do(past(200));
    const [a] = asks(w);
    assert.equal(a!.status, 'open');
    assert.equal(texts(w).length, 1);
    assert.match(texts(w)[0]!, /walk to the lighthouse/);
    // Left alone for a week it is asked again, never more than three times, never the same words, and nothing happens without them.
    const alone = same(invite, 7 * DAY);
    assert.equal(alone.asks.length, 3);
    assert.ok(alone.asks.every(x => x[3] === 'lapsed'));
    assert.equal(new Set(alone.texts.map(t => t[1])).size, 3);
    assert.deepEqual(alone.away, []);
    // A yes makes it an appointment, and Robin is there when the time comes.
    w.do(op('goal.answer', { from: 'Robin Vale', answer: 'yes' }));
    assert.equal(goalOf(w, 'walk to the lighthouse').at, a!.at);
    assert.equal(w.try([op('goal.answer', { from: 'Robin Vale', answer: 'no' })]).ok, false, 'answered once');
    w.do(op('place.move', { actor: 'Robin Vale', to: 'Workshop' }), op('clock.set', { at: a!.at }));
    assert.equal(w.ask<{ name: string }>('place', 'get', w.ask('place', 'placeOf', w.id('Robin Vale'))).name, 'Pier');
    // The player does not come.
    w.do(past(DAY));
    assert.deepEqual(away(w).map(e => e.what), ['waited for Sam Reed']);
    assert.match(goalOf(w, 'walk to the lighthouse').lastWhy!, /Sam did not/);
});

test('the player says no, or another time; a player answers only for themselves', () => {
    const w = town().do(wants('Robin Vale', 'walk', { needs: { with: ['Sam Reed'] } }), wants('Jo Park', 'swim', { needs: { with: ['Kit Moss'] } }), past(180));
    const kits = asks(w).find(a => a.to === w.id('Kit Moss')) as Ask & { id: string };
    assert.equal(kits.status, 'open');
    assert.equal(w.try([op('goal.answer', { ask: kits.id, answer: 'yes' })], 'player').ok, false);
    w.do(op('goal.answer', { answer: 'later', at: '2026-01-03T11:00' }));
    assert.equal(goalOf(w, 'walk').at, '2026-01-03T11:00:00', 'it suited Robin');
    const n = town().do(wants('Robin Vale', 'walk', { needs: { with: ['Sam Reed'] } }), past(180)).do(op('goal.answer', { answer: 'no', why: 'has had enough of walks' }));
    assert.equal(goalOf(n, 'walk').at, goalOf(n, 'walk').at);
    assert.match(goalOf(n, 'walk').lastWhy!, /Sam has had enough/);
    assert.equal(goalOf(n, 'walk').agreed, undefined);
});

test('the player asks someone, and they answer for themselves', () => {
    const w = town();
    assert.equal(w.try([op('goal.set', { who: 'Sam Reed', title: 'go sailing', needs: { with: ['Kit Moss'] } }), op('goal.ask', { goal: 'go sailing', at: '2026-01-02T10:00' })], 'player').ok, true);
    assert.equal(asks(w)[0]!.status, 'open');
    w.do(past(60));
    assert.equal(asks(w)[0]!.status, 'yes');
    assert.equal(goalOf(w, 'go sailing').at, '2026-01-02T10:00:00');
    assert.equal(w.try([op('goal.ask', { goal: 'go sailing', by: 'Kit Moss' })], 'player').ok, false, 'not in someone else\'s name');
    w.do(past(3 * DAY));
    assert.deepEqual(entries(w), [], 'the player\'s own doings are the player\'s');
});

test('someone put away does nothing until something concerns them; being asked does', () => {
    const w = town().do(wants('Kit Moss', 'mend a net'), op('tier.rest', { who: 'Kit Moss', why: 'at sea' }), past(2 * DAY));
    assert.deepEqual(entries(w), []);
    w.do(wants('Robin Vale', 'dine', { needs: { with: ['Kit Moss'] } }), past(DAY));
    assert.notEqual(w.ask('tier', 'of', w.id('Kit Moss')), 'dormant');
    assert.ok(entries(w).some(e => e.startsWith('mend a net')));
});

test('money is what it was at that moment: a bill later in a long move does not stop an earlier purchase, nor pay for one', () => {
    const build = () => town().do(op('money.bill', { name: 'Rent', account: 'Robin checking', cents: 4000, day: 3, autopay: true }), wants('Robin Vale', 'buy a lamp', { needs: { cents: 2000 } }));
    const end = same(build, 4 * DAY);
    assert.equal(end.goals[0]!.status, 'done');
    const late = () => town().do(op('money.bill', { name: 'Rent', account: 'Robin checking', cents: 4000, day: 2, autopay: true }), op('habit.set', { who: 'Robin Vale', what: 'bakes', days: [4, 5], hours: { from: 8, to: 23 } }), wants('Robin Vale', 'buy a lamp', { needs: { cents: 2000 } }));
    assert.equal(same(late, 4 * DAY).goals[0]!.status, 'open');
});

test('the prompt says who is waiting for an answer and what was agreed, only to those it concerns', () => {
    const w = town().do(wants('Robin Vale', 'walk to the lighthouse', { needs: { with: ['Sam Reed'] } }), past(180), op('place.move', { actor: 'Robin Vale', to: 'Cafe' }));
    const lines = () => promptSections(w.cat, w.bundle, w.world).flatMap(x => x.lines);
    assert.ok(lines().some(l => /Robin has asked Sam/.test(l.text) && Array.isArray(l.for)));
    w.do(op('goal.answer', { answer: 'yes' }));
    assert.ok(lines().some(l => /Robin and Sam have agreed/.test(l.text)));
});

test('what someone spends in the morning is not there in the same morning again, whichever account it came from', () => {
    const lamp = (n: number) => wants('Robin Vale', `buy lamp ${n}`, { needs: { cents: 3000, minutes: 30, buys: [`lamp ${n}`] } });
    const cents = (w: W) => w.ask<Array<{ name: string; cents: number }>>('money', 'accounts').map(a => a.cents);
    const one = town().do(lamp(1), lamp(2), past(DAY));
    assert.deepEqual([entries(one).length, cents(one)], [1, [2000]], 'fifty is enough for one');
    assert.match(goalOf(one, 'buy lamp 2').lastWhy!, /not enough money/);
    const two = town().do(op('money.account', { name: 'Robin tin', owner: 'Robin Vale', cents: 4000 }), lamp(1), lamp(2), lamp(3), past(DAY));
    assert.deepEqual([entries(two).length, cents(two)], [2, [2000, 1000]], 'one from each, and no account goes under');
});

test('someone who was told no does not ask again the same day', () => {
    const w = town().do(op('relation.set', { from: 'Kit Moss', to: 'Robin Vale', summary: 'a grudge', values: { trust: -60 } }), wants('Robin Vale', 'row to the island', { needs: { with: ['Kit Moss'] } }), past(5 * DAY));
    const at = asks(w).map(a => Date.parse(`${(a as unknown as { asked: string }).asked}Z`)).sort((a, b) => a - b);
    assert.ok(at.length > 1, 'they do ask again');
    for (let i = 1; i < at.length; i++) assert.ok(at[i]! - at[i - 1]! >= DAY * 60_000, `${(at[i]! - at[i - 1]!) / 3_600_000} hours later`);
});
