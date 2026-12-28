// P09.4: however time passes (one long jump, days, hours, or uneven steps), the story ends the same. What may differ
// is listed here and in docs/WORLD-SIMULATION.md "What a jump keeps", and nowhere else. Made-up people.
import test from 'node:test';
import assert from 'node:assert/strict';
import { CATALOG } from '../src/index.ts';
import { DAY, W, inSteps, op, past } from './story.ts';

type Slice = Record<string, unknown>;
/** The documented differences: when the engine last looked at something, never what is so. */
const LOOKED: Readonly<Record<string, (s: never) => unknown>> = {
    // The queue's bookmark of how far it has read.
    queue: (s: Slice) => ({ ...s, through: null }),
    // When something held too long was set down: that it was, where, and whose it is do not differ.
    item: (s: { since?: Record<string, { movedAt: string; heldAt?: string }> }) => ({ ...s, since: Object.fromEntries(Object.entries(s.since ?? {}).map(([k, x]) => [k, x.heldAt ? x : {}])) }),
    // The order lines were written down in: each has its own date, and they are read by it.
    money: (s: { ledger: Array<{ at: string }> }) => ({ ...s, ledger: s.ledger.map(l => [l.at, JSON.stringify(l)]).sort() }),
};
const seen = (w: W) => Object.fromEntries(Object.entries(w.world).map(([m, s]) => [m, LOOKED[m]?.(s as never) ?? s]));
/** The same minutes in steps of any size, the same ones each run. */
function uneven(total: number, seed: number) { const out = []; let x = seed; for (let left = total; left > 0;) { x = (x * 1103515245 + 12345) % 2147483648; const n = Math.min(left, 1 + (x % 2900)); out.push(past(n)); left -= n; } return out; }
const ways = (total: number) => ({ 'by days': inSteps(total, DAY), 'by seven hours': inSteps(total, 420), 'by uneven steps': uneven(total, 7) });

test('P09.4 every module: what its examples leave behind is the same after twelve days, in one jump or in steps', () => {
    let ran = 0;
    const total = 12 * DAY;
    for (const id of new Set(CATALOG.modules.map(m => m.id))) for (const ex of CATALOG.get(id, CATALOG.versions(id).at(-1)!)!.examples) {
        if (ex.expect !== 'ok') continue;
        const start = () => { const w = new W().do(op('clock.begin', { at: '2026-03-02T09:00' })); for (const o of ex.setup ?? []) if (!w.try([o], 'system').ok && !w.try([o]).ok) return null; return w.try([...ex.ops], ex.role ?? 'owner').ok ? w : null; };
        const long = start();
        if (!long) continue; // an example of a story whose clock has not begun, or of another time
        long.do(past(total)); ran++;
        for (const [how, steps] of Object.entries(ways(total))) assert.deepEqual(seen(start()!.do(...steps)), seen(long), `${id}: ${ex.name}, ${how}`);
    }
    assert.ok(ran > 250, `${ran} examples`);
});

test('P09.4 a full story: people with lives, money, plans, the city and things coming due are the same after three months', () => {
    const build = () => {
        const w = new W().do(op('clock.begin', { at: '2026-01-01T09:00' }), op('actor.create', { name: 'Sam Reed' }), op('actor.create', { name: 'Robin Vale' }), op('actor.create', { name: 'Kit Moss' }), op('scene.player', { actor: 'Sam Reed' }),
            op('place.create', { name: 'Alder Row' }, 2), op('place.create', { name: 'Workshop' }, 2), op('place.create', { name: 'Gull Cafe' }, 2), op('place.move', { actor: 'Robin Vale', to: 'Workshop' }), op('place.move', { actor: 'Kit Moss', to: 'Alder Row' }), op('place.move', { actor: 'Sam Reed', to: 'Gull Cafe' }),
            op('hours.set', { place: 'Gull Cafe', hours: '08:00–18:00' }),
            op('money.account', { name: 'Robin checking', owner: 'Robin Vale', cents: 900_000 }), op('money.account', { name: 'Sam savings', owner: 'Sam Reed', cents: 400_000 }), op('money.grow', { account: 'Sam savings', kind: 'savings', apy: 4.5 }),
            op('money.bill', { name: 'Rent', account: 'Robin checking', cents: 145_000, day: 5, autopay: true }), op('money.debt', { debt: 'Loan from Kit', owner: 'Robin Vale', cents: 120_000, due: '2026-02-10T09:00' }),
            op('item.create', { name: 'brass keys', holder: { kind: 'carried', ref: 'Kit Moss' } }, 2),
            op('queue.add', { key: 'bell', what: 'the bell', at: '2026-01-01T12:00', every: DAY }), op('queue.add', { key: 'fair', what: 'the fair opens', at: '2026-02-14T10:00' }),
            op('goal.set', { who: 'Robin Vale', title: 'mend the net', auto: true, needs: { minutes: 60, place: 'Workshop' } }), op('goal.set', { who: 'Kit Moss', title: 'see the dentist', kind: 'appointment', at: '2026-01-20T15:00', needs: { minutes: 60 } }),
            op('habit.set', { who: 'Robin Vale', what: 'bite their nails' }));
        for (const [i, n] of ['Ada Birch', 'Bo Crane', 'Cy Dale', 'Di Elm', 'Ed Finch', 'Flo Gale', 'Gus Hart', 'Hal Ivers'].entries()) w.do(op('resident.add', { name: n, age: 25 + i, home: 'Alder Row', inWorld: true, ...(i ? {} : { ties: [{ to: 'Robin Vale', text: 'cousin' }] }) }));
        return w;
    };
    const total = 90 * DAY, long = build().do(past(total)), end = seen(long);
    assert.ok((long.world['city'] as { lived: unknown[] }).lived.length > 0 && long.due().length > 90);
    for (const [how, steps] of Object.entries(ways(total))) assert.deepEqual(seen(build().do(...steps)), end, how);
});

test('P09.4 a life of the city nobody dated begins on the same day however far the first jump goes', () => {
    const since = (...steps: ReturnType<typeof past>[]) => (new W().do(op('clock.begin', { at: '2026-03-02T09:00' }), op('resident.add', { name: 'Ada Birch', inWorld: true }), ...steps).world['city'] as { life: { since: string } }).life.since;
    assert.deepEqual([since(past(1)), since(past(30 * DAY)), since(op('clock.set', { at: '2026-03-02T10:00' }))], Array(3).fill('2026-01-19T00:00:00'));
});
