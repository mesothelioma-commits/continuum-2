// P06.3 gate: ledger balances and ownership invariants survive transfers. A long seeded run of everything that moves
// money (payments, income splits, bills, growth, pay and payday, orders, purchases, fuel and repairs) and everything
// that moves things (deliveries, gear on items that are removed or merged), by hand and by the story, through the
// whole pipeline (plan, record, replay). Then every recorded event is checked against the books. Made-up data.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { plan, replay, type Bundle, type EventBody, type HistoryEvent, type Operation, type Role, type State } from '@cn2/core';
import { CATALOG, op } from '@cn2/modules';

const BUNDLE: Bundle = [
    ['actor', '1.0.0'], ['clock', '2.0.0'], ['place', '1.2.0'], ['item', '2.0.0'], ['posture', '1.0.0'], ['scene', '1.0.0'], ['clothing', '1.0.0'], ['meter', '1.0.0'],
    ['money', '1.0.0'], ['work', '1.0.0'], ['prices', '1.0.0'], ['order', '1.0.0'], ['business', '1.0.0'], ['gear', '1.0.0'],
].map(([id, version]) => ({ id: id!, version: version! }));

function branch() {
    const events: HistoryEvent[] = [];
    let n = 0, why = '';
    const append = (body: EventBody) => events.push({ seq: events.length + 1, id: `e${events.length + 1}`, body });
    append({ type: 'modules.changed', action: 'set', bundle: BUNDLE.map(e => ({ ...e })) });
    let state: State = replay(CATALOG, events);
    const run = (ops: Operation[], role: Role = 'owner') => {
        const r = plan(CATALOG, state.bundle, state.world, { ops, role, actorId: null, newId: () => `x${++n}` });
        if (!r.ok) { why = r.errors.map(x => x.message).join('; '); return false; }
        append({ type: 'module', ops: [...r.ops], events: [...r.events] });
        state = replay(CATALOG, events);
        return true;
    };
    const must = (ops: Operation[]) => assert.ok(run(ops), `setup refused: ${why}`);
    return { events, run, must, world: () => state.world as Record<string, any> };
}
/** mulberry32: the same run every time. */
function seeded(seed: number) {
    return () => { seed = (seed + 0x6d2b79f5) | 0; let t = seed; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

const CAR = { id: 'car', name: 'Car', fuelPrice: 'Gas', stats: [{ id: 'fuel', unit: 'gal', max: 12 }], parts: [{ id: 'brakes', name: 'Brakes', by: 'hours', life: 20, failure: 'the brakes give out', fix: { partsCents: 6000, shopCents: 18000, skill: 'mechanics' } }, { id: 'oil', by: 'days', life: 3 }] };

function world() {
    const h = branch();
    h.must([
        op('place.create', { name: 'Flat' }, 2), op('place.create', { name: 'Cafe' }, 2), op('place.create', { name: 'Garage' }, 2),
        op('actor.create', { name: 'Sam' }), op('scene.player', { actor: 'Sam' }), op('actor.create', { name: 'Robin' }), op('actor.create', { name: 'Ari' }),
        op('place.move', { actor: 'Sam', to: 'Flat' }), op('scene.set', { place: 'Flat' }),
        op('money.account', { name: 'Checking', owner: 'Sam', cents: 250000 }), op('money.account', { name: 'Savings', owner: 'Sam', cents: 40000 }),
        op('money.account', { name: 'Taxes', owner: 'Sam', cents: 0 }), op('money.account', { name: 'Robin checking', owner: 'Robin', cents: 30000 }),
        op('money.account', { name: 'Ari wallet', owner: 'Ari', cents: 5000 }),
        op('money.split', { account: 'Checking', shares: [{ to: 'Savings', pct: 20 }, { to: 'Taxes', pct: 15 }] }),
        op('money.grow', { account: 'Savings', kind: 'savings', apy: 4.5 }), op('money.grow', { account: 'Taxes', kind: 'invest', mean: 7, vol: 15 }),
        op('money.bill', { name: 'Rent', cents: 145000, day: 1, account: 'Checking', autopay: true }), op('money.bill', { name: 'Phone', cents: 6500, day: 15, account: 'Robin checking', autopay: true }),
        op('money.debt', { debt: 'Visa', cents: 84000, min: 3500, due: '2026-01-20T09:00' }),
        op('work.add', { title: 'Barista', place: 'Cafe', payCents: 1600, shiftHours: 6 }), op('work.add', { title: 'Dog walker', payCents: 2000, payday: 'weekly' }),
        op('work.take', { job: 'Barista', who: 'Sam' }), op('work.take', { job: 'Dog walker', who: 'Robin' }), op('work.take', { job: 'Dog walker', who: 'Ari' }),
        op('prices.set', { item: 'Gas', cents: 389 }),
        op('business.add', { name: 'Inkwell', person: 'Mara', owner: 'Ari' }),
        op('gear.define', CAR), op('item.create', { name: 'Hatchback', holder: { kind: 'place', ref: 'Garage' } }, 2), op('gear.fit', { item: 'Hatchback', profile: 'car', stats: { fuel: 2 } }),
    ]);
    return h;
}

const ACCOUNTS = ['Checking', 'Savings', 'Taxes', 'Robin checking', 'Ari wallet', 'Nope'];
const PEOPLE = ['Sam', 'Robin', 'Ari'];
function randomOps(r: () => number, step: number): Operation[] {
    const pick = <T,>(xs: T[]) => xs[Math.floor(r() * xs.length)]!;
    const cents = () => Math.round((r() - 0.4) * 40000);
    switch (Math.floor(r() * 14)) {
        case 0: return [op('money.pay', { account: pick(ACCOUNTS), cents: cents(), memo: `step ${step}` })];
        case 1: return [op('money.pay', { account: 'Checking', cents: Math.round(r() * 90000) + 1, memo: 'a client paid', income: true })];
        case 2: return [op('money.pay', { account: pick(ACCOUNTS), cents: -Math.round(r() * 300000), memo: 'something big' })];
        case 3: return [op('work.shift', { job: pick(['Barista', 'Dog walker']), who: pick(PEOPLE), ...(r() < 0.5 ? { hours: Math.round(r() * 10 * 4) / 4 } : {}) })];
        case 4: return [op('order.add', { items: [`Thing ${step}`, ...(r() < 0.3 ? [`Spare ${step}`] : [])], arrives: Math.round(r() * 72), cents: Math.round(r() * 9000), account: pick(ACCOUNTS), from: 'Shop', ...(r() < 0.5 ? { to: pick(['Flat', 'Cafe']) } : {}) })];
        case 5: return [op('business.buy', { business: 'Inkwell', what: `piece ${step}`, priceCents: Math.round(r() * 30000), account: pick(ACCOUNTS) })];
        case 6: return [op('gear.fill', { item: 'Hatchback', ...(r() < 0.5 ? { amount: Math.round(r() * 80) / 10 } : {}), payFrom: pick([...ACCOUNTS, ...PEOPLE]) })];
        case 7: return [op('gear.use', { item: 'Hatchback', hours: Math.round(r() * 12) })];
        case 8: return [op('gear.service', { item: 'Hatchback', part: pick(['brakes', 'oil']), ...(r() < 0.5 ? { by: pick(PEOPLE) } : {}), payFrom: pick(ACCOUNTS) })];
        case 9: return [op('money.debt', { debt: 'Visa', cents: Math.round(r() * 90000), min: Math.round(r() * 5000) })];
        case 10: return [op('money.update', { account: pick(ACCOUNTS.slice(0, 5)), cents: Math.round(r() * 500000) })];
        case 11: return [op('clock.set', { at: new Date(Date.UTC(2026, 0, 1, 9) + step * 3 * 3600e3 + Math.round(r() * 48) * 3600e3).toISOString().slice(0, 16) })];
        case 12: return [op('money.split', { account: 'Robin checking', shares: r() < 0.5 ? [] : [{ to: 'Ari wallet', pct: Math.round(r() * 50) }] })];
        default: return [op('clock.advance', { minutes: Math.round(r() * 60 * 30) })];
    }
}

test('P06.3 ledger balances and ownership invariants survive a long run of transfers', t => {
    const h = world();
    const r = seeded(20261227);
    let accepted = 0, refused = 0;
    for (let step = 0; step < 1000; step++) {
        if (h.run(randomOps(r, step), r() < 0.3 ? 'model' : 'owner')) accepted++; else refused++;
        if (step === 500) {
            // The car is scrapped half way, and a spare thing merged into another: gear and stacks go with them.
            h.must([op('item.remove', { item: 'Hatchback' })]);
            h.must([op('item.create', { name: 'Van', holder: { kind: 'place', ref: 'Garage' } }, 2), op('gear.fit', { item: 'Van', profile: 'car' })]);
        }
    }
    assert.ok(accepted > 500 && refused > 50, `a real mix: ${accepted} accepted, ${refused} refused`);

    // Every balance change is a ledger line, except opening an account and setting a balance by hand.
    const cents = new Map<string, number>();
    let lines = 0, transfers = 0, charges = 0;
    for (const e of h.events) {
        if (e.body.type !== 'module') continue;
        const evs = e.body.events as Array<{ type: string; data: any }>;
        const posted = new Map<string, number>();
        for (const ev of evs) {
            if (!ev.type.startsWith('money.')) continue;
            const byHand = ev.type === 'money.opened' || ev.type === 'money.updated';
            const here = new Map<string, number>();
            for (const l of ev.data.ledger ?? []) { here.set(l.account, (here.get(l.account) ?? 0) + l.cents); posted.set(l.memo, (posted.get(l.memo) ?? 0) + l.cents); lines++; }
            const split = (ev.data.ledger ?? []).filter((l: { memo: string }) => l.memo.startsWith('Split:'));
            if (split.length) { transfers++; assert.equal(split.reduce((t: number, l: { cents: number }) => t + l.cents, 0), 0, `a split moves money, never makes it (${e.id})`); }
            for (const [id, a] of Object.entries<{ cents: number }>(ev.data.accounts ?? {})) {
                const before = cents.get(id);
                if (!byHand) assert.equal(a.cents - (before ?? 0), here.get(id) ?? 0, `${ev.type} in ${e.id}: ${id}'s balance moved by its ledger lines only`);
                cents.set(id, a.cents);
                here.delete(id);
            }
            assert.deepEqual([...here.keys()], [], `${ev.type} in ${e.id}: no line for an account it did not touch`);
        }
        // Every charge from another module is paid exactly once, in the same record.
        for (const ev of evs) {
            if (ev.type === 'business.bought') {
                const last = ev.data.bought.at(-1);
                if (last.paidCents > 0) { charges++; assert.equal(posted.get(`Inkwell: ${last.what}${last.perk ? ` (${last.perk})` : ''}`), -last.paidCents, `${last.what} paid once`); }
            }
            if (ev.type === 'order.added' && ev.data.cents > 0) {
                charges++;
                assert.equal(posted.get(`Order from ${ev.data.from || 'a shop'}: ${ev.data.items.join(', ')}`), -ev.data.cents, `order ${ev.data.id} paid once`);
            }
        }
    }
    const w = h.world();
    for (const a of Object.values<{ id: string; cents: number; owner: string | null }>(w['money'].accounts)) {
        assert.equal(a.cents, cents.get(a.id), `${a.id}: the books and the balance agree`);
        assert.ok(a.owner === null || w['actor'].actors[a.owner], `${a.id} belongs to someone who exists`);
    }
    t.diagnostic(`${accepted} operations accepted, ${refused} refused; ${lines} ledger lines, ${transfers} split transfers, ${charges} charges from other modules`);
    assert.ok(lines > 300 && transfers > 5 && charges > 20, `the run moved money: ${lines} lines, ${transfers} splits, ${charges} charges`);

    // Ownership: who works where, what was delivered where, gear only on things that exist.
    for (const [who, posts] of Object.entries<Array<{ job: string; account: string | null }>>(w['work'].employment)) {
        assert.ok(w['actor'].actors[who], `${who} works and exists`);
        for (const p of posts) { assert.ok(w['work'].jobs[p.job], `${who}'s job exists`); assert.ok(p.account === null || w['money'].accounts[p.account], `${who} is paid into an account that exists`); }
    }
    const items = Object.values<{ name: string; holder: { kind: string; id: string } | null }>(w['item'].items);
    const arrived = Object.values<{ status: string; items: string[]; to: string | null }>(w['order'].orders).filter(o => o.status === 'arrived');
    assert.ok(arrived.length > 10, `${arrived.length} orders arrived`);
    for (const o of arrived) for (const name of o.items) {
        const got = items.filter(i => i.name === name);
        assert.equal(got.length, 1, `${name} delivered once`);
        assert.deepEqual(got[0]!.holder, o.to ? { kind: 'place', id: o.to } : null, `${name} is where it was sent`);
    }
    assert.equal(w['gear'].fitted[Object.keys(w['gear'].fitted).find(k => !w['item'].items[k]) ?? ''], undefined, 'the scrapped car took its gear readings with it');
    assert.deepEqual(Object.values<{ item: string }>(w['gear'].fitted).map(g => w['item'].items[g.item].name), ['Van']);
});
