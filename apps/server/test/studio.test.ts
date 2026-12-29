import assert from 'node:assert/strict';
import test from 'node:test';
import { openStore, portsOf } from '@cn2/persistence';
import { fakeClock, testContext } from '@cn2/testkit';
import { listTemplates, readTemplate, saveTemplate } from '@cn2/application';
import { WorldTemplate } from '@cn2/contracts';
import { ALEX, BLAIR, FILE, id } from './play.ts';

function sample() {
    const from = id(), to = id();
    return {
        title: 'The Inlet', calendar: { name: 'Tide', firstYear: 8, week: 5, months: [25,26] },
        places: [{ id: from, name: 'Gate', hidden: false }, { id: to, name: 'Archive', hidden: true }],
        routes: [{ id: id(), from, to, minutes: 20, bothWays: false }],
        people: [{ id: id(), name: 'Keeper', home: to, institution: 'Guild' }],
        rules: [{ id: id(), text: 'Author only', shared: false }],
    };
}

test('P12.1 standalone world validation rejects broken references, calendar, travel, duplicate identities and foreign fields', () => {
    const x = sample(), r = x.routes[0]!;
    assert.ok(WorldTemplate.safeParse(x).success);
    for (const change of [
        { places: [] }, { places: x.places.slice(0,1) }, { calendar: { ...x.calendar, months: [0] } },
        { routes: [{ ...r, to: r.from }] }, { routes: [{ ...r, minutes: -1 }] }, { people: [{ ...x.people[0], home: id() }] },
        { rules: [{ ...x.rules[0], id: r.from }] }, { places: [x.places[0], { ...x.places[1], name: ' gate ' }] },
        { campaign: {} }, { provider: 'forbidden' },
    ]) assert.equal(WorldTemplate.safeParse({ ...x, ...change }).success, false);
});

test('P12.1 no story needed, private editions survive restart, stale drafts and retries never replace a newer edition', () => {
    const file = FILE(), store = openStore(file), clock = fakeClock('2026-06-01T09:00:00.000Z');
    store.migrate(clock.now());
    for (const [who,name] of [[ALEX,'Alex'],[BLAIR,'Blair']] as const) store.accounts.create({ id: who, name, passwordHash: 'x', authEpoch: 1, disabled: false, createdAt: clock.now().toISOString() });
    const p = portsOf(store, { next: id }, clock), a = testContext(ALEX, clock), b = testContext(BLAIR, clock);
    const key = id(), body = sample(), first = { id: key, body, version: 1 };
    assert.equal(saveTemplate(a,p,key,{ base: 0, body: { ...body, places: [] } }), 'invalid');
    assert.deepEqual(listTemplates(a,p), []);
    for (let i=0; i<2; i++) assert.deepEqual(saveTemplate(a,p,key,{ base: 0, body }), first);
    assert.deepEqual(listTemplates(b,p), []);
    assert.equal(readTemplate(b,p,key,1), null);
    assert.equal(saveTemplate(b,p,key,{ base: 1, body }), 'changed');
    const changed = { ...body, title: 'High tide' };
    assert.deepEqual(saveTemplate(a,p,key,{ base: 1, body: changed }), { ...first, version: 2, body: changed });
    assert.equal(saveTemplate(a,p,key,{ base: 0, body }), 'changed');
    assert.equal(saveTemplate(a,p,key,{ base: 1, body }), 'changed');
    store.close();
    const again = openStore(file), q = portsOf(again, { next: id }, clock);
    assert.deepEqual(readTemplate(a,q,key,1), first);
    assert.deepEqual(listTemplates(a,q), [{ id: key, version: 2, title: changed.title }]);
    assert.deepEqual(readTemplate(a,q,key)?.body, changed);
    again.close();
});
