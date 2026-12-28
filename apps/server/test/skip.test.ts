// P09.4: skipping ahead, through the real store, worker and routes. Everyone and everything here is made up.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, forkStory, handlers, readCity, readSkip, runCommand, sendTurn, setWorld, skipHandler, startSkip, stateAt, stopSkip, undoEvent, viewStory, workOnce, createStory, changeModules, runAttempt, syncWorlds, CATALOG } from '@cn2/application';
import { buildApp } from '../src/app.ts';
import { hashPassword } from '../src/auth.ts';
import { ALEX, BLAIR, id, nowOf, op, setup, NOTHING, type Operation } from './play.ts';

const DAY = 1440, quiet = new AbortController().signal;
type E = ReturnType<typeof setup>;
const step = (e: E, signal?: AbortSignal, owner = 'w') => workOnce(e.p, owner, { leaseMs: 60_000, handlers: { skip: skipHandler(e.publish) }, ...(signal ? { signal } : {}) });
const ask = (e: E, until: number | string, more: object = {}) => startSkip(e.ctx(), e.p, e.story, { ...e.cmd(), until, ...more });
const steps = (e: E) => e.p.history.events(e.view().branch.id).filter(x => x.body.type === 'module' && x.body.work === 'skip');
/** A worker that stops as soon as `n` steps are in: the server went down. */
const dieAfter = async (e: E, n: number) => { const stop = new AbortController(), at = steps(e).length, h = skipHandler(() => ev => { e.sent.push(ev); if (steps(e).length >= at + n) stop.abort(); }); return workOnce(e.p, 'dead', { leaseMs: 60_000, handlers: { skip: h }, signal: stop.signal }); };
const busy = (e: E) => e.run(op('money.account', { name: 'Robin checking', owner: 'Robin Vale', cents: 90_000 }), op('money.bill', { name: 'Rent', account: 'Robin checking', cents: 4000, day: 5, autopay: true }),
    op('goal.set', { who: 'Robin Vale', title: 'mend the net', auto: true, needs: { minutes: 60 } }), op('queue.add', { key: 'van', what: 'the van comes', at: '2026-03-04T11:20' }));
const slice = (e: E, m: string) => stateAt(e.p, e.view().branch.id).world[m];

test('a skip goes in steps of a day at most, ends on the minute, and a page from before it is out of date', async () => {
    const e = setup({ narrate: { text: 'They wait.' }, extract: NOTHING });
    busy(e);
    const page = e.view().head, c = e.cmd(), r = startSkip(e.ctx(), e.p, e.story, { ...c, until: 3 * DAY + 90 });
    assert.equal(r.kind, 'ok');
    assert.deepEqual([startSkip(e.ctx(), e.p, e.story, { ...c, until: 3 * DAY + 90 }), startSkip(e.ctx(), e.p, e.story, { ...c, until: 5 }).kind], [r, 'conflict'], 'the same command asks once');
    assert.equal(ask(e, 5).kind, 'refused', 'one at a time');
    assert.equal(readSkip(e.ctx(), e.p, e.story)!.skip!.state, 'waiting');
    assert.equal(await step(e), 'completed');
    assert.equal(e.now(), '2026-03-05T16:31:00');
    assert.equal(steps(e).length, 4);
    const v = readSkip(e.ctx(), e.p, e.story)!.skip!;
    assert.deepEqual([v.state, v.from, v.to, v.now, v.why, v.before], ['done', '2026-03-02T15:01:00', '2026-03-05T16:31:00', '2026-03-05T16:31:00', null, page]);
    assert.equal(sendTurn(e.ctx(), e.p, e.story, { commandId: id(), expectedHead: page, text: 'And now?' }).kind, 'stale', 'days went by that the page does not show');
    assert.equal(ask(e, 10, { expectedHead: page }).kind, 'stale');
    assert.equal((await e.turn('And now?')).outcome, 'committed');
});

test('what is refused: no clock, nowhere to go, too far, viewers, strangers', () => {
    const e = setup({});
    for (const [until, why] of [['2026-03-02T15:01', /not later/], ['2026-02-30T09:00', /not later/], [0, /not later/], ['2028-03-02T15:01', /a year at most/]] as const) { const r = ask(e, until); assert.ok(r.kind === 'refused' && why.test(r.reason), `${until} ${JSON.stringify(r)}`); }
    assert.equal(startSkip(e.ctx(BLAIR), e.p, e.story, { ...e.cmd(), until: 5 }).kind, 'not-found');
    assert.equal(readSkip(e.ctx(BLAIR), e.p, e.story), null);
    assert.deepEqual([readSkip(e.ctx(), e.p, e.story), stopSkip(e.ctx(), e.p, e.story).kind], [{ skip: null }, 'refused']);
    const bare = createStory(e.ctx(), e.p, { title: 'Bare', createKey: null, template: 'blank' }).id;
    const r = startSkip(e.ctx(), e.p, bare, { commandId: id(), expectedHead: viewStory(e.ctx(), e.p, bare)!.head, until: 5 });
    assert.ok(r.kind === 'refused' && /no date and time/.test(r.reason), JSON.stringify(r));
});

test('a server that stops in the middle goes on from where the clock stands: no step twice, and the story ends as it would have', async () => {
    const run = async (die: number[]) => {
        const e = setup({}); busy(e);
        assert.equal(ask(e, 40 * DAY).kind, 'ok');
        for (const n of die) { assert.equal(await dieAfter(e, n), 'lost'); e.clock.advance(61_000); }
        assert.equal(await step(e), 'completed');
        const money = slice(e, 'money') as { accounts: Record<string, { cents: number }> };
        return { steps: steps(e).map(x => JSON.stringify(x.body.type === 'module' && x.body.ops![0]!.payload)), now: e.now(), cents: Object.values(money.accounts).map(a => a.cents), due: e.p.history.events(e.view().branch.id).flatMap(x => (x.body.type === 'module' ? x.body.events! : [])).filter(x => x.type === 'queue.due').map(x => { const d = x.data as { key: string; at: string }; return `${d.key.replace(/[0-9a-f-]{36}/g, '#')} ${d.at}`; }) };
    };
    const whole = await run([]);
    assert.equal(whole.steps.length, 40);
    assert.deepEqual(whole.cents, [90_000 - 2 * 4000], 'rent on the fifth of March and of April');
    assert.equal(new Set(whole.due).size, whole.due.length); assert.ok(whole.due.includes('van 2026-03-04T11:20:00'));
    assert.deepEqual(await run([1, 13, 1]), whole);
});

test('a skip stopped by hand takes no further step; a person\'s change ends it; a reply being written goes first', async () => {
    const e = setup({ narrate: { text: 'They wait.' }, extract: NOTHING });
    ask(e, 30 * DAY); await dieAfter(e, 2);
    assert.equal(stopSkip(e.ctx(), e.p, e.story).kind, 'ok');
    e.clock.advance(61_000);
    assert.equal(await step(e), 'idle');
    assert.deepEqual([steps(e).length, readSkip(e.ctx(), e.p, e.story)!.skip!.state, readSkip(e.ctx(), e.p, e.story)!.skip!.why], [2, 'stopped', 'stopped by hand']);

    // Stopped while a step is on its way: the lease is asked for just before each one.
    assert.equal(ask(e, 30 * DAY).kind, 'ok');
    let n = 0;
    assert.equal(await workOnce(e.p, 'w', { leaseMs: 60_000, handlers: { skip: skipHandler(() => () => { if (++n === 3) stopSkip(e.ctx(), e.p, e.story); }) } }), 'lost');
    assert.equal(steps(e).length, 5);

    assert.equal(ask(e, 30 * DAY).kind, 'ok'); await dieAfter(e, 1);
    e.run(op('scene.set', { summary: 'A knock at the door.' })); e.clock.advance(61_000);
    assert.equal(await step(e), 'completed');
    assert.deepEqual([steps(e).length, readSkip(e.ctx(), e.p, e.story)!.skip!.why], [6, 'the story was changed meanwhile']);
    assert.equal(readSkip(e.ctx(), e.p, e.story)!.skip!.state, 'stopped');

    // Undoing one of its own steps is a person's change too: it is not taken again.
    ask(e, 30 * DAY); await dieAfter(e, 1);
    undoEvent(e.ctx(), e.p, e.story, { ...e.cmd(), seq: steps(e).at(-1)!.seq }, e.publish); e.clock.advance(61_000);
    const at = e.now(); await step(e);
    assert.equal(e.now(), at);

    ask(e, DAY);
    const r = sendTurn(e.ctx(), e.p, e.story, { commandId: id(), expectedHead: e.view().head, text: 'We talk.' });
    assert.ok(r.kind === 'accepted');
    const going = step(e), before = steps(e).length;
    assert.equal(ask(e, 5, { commandId: id() }).kind, 'busy');
    assert.equal(await runAttempt(e.p, e.writer, e.story, r.attemptId, 'We talk.', e.publish(), quiet), 'committed');
    assert.equal(await going, 'completed');
    assert.equal(steps(e).length, before, 'they answered instead of skipping');
});

test('a fork made meanwhile and made the current one is left alone', async () => {
    const e = setup({}); ask(e, 10 * DAY); await dieAfter(e, 2);
    const v = readSkip(e.ctx(), e.p, e.story)!.skip!, parent = e.view().branch.id;
    assert.equal(forkStory(e.ctx(), e.p, e.story, { ...e.cmd(), atSeq: Number(/^s(\d+)/.exec(v.before)![1]), makeCurrent: true }, e.publish).kind, 'forked');
    e.clock.advance(61_000);
    assert.equal(await step(e), 'completed');
    assert.equal(e.now(), '2026-03-02T15:01:00', 'back before the skip');
    assert.equal(e.p.history.events(parent).filter(x => x.body.type === 'module' && x.body.work === 'skip').length, 2);
});

test('what another story published arrives on its own day, not at the end of the skip', async () => {
    const e = setup({}), w = createWorld(e.ctx(), e.p, 'Tidewater').id;
    const other = createStory(e.ctx(), e.p, { title: 'Pier', createKey: null, template: 'blank' }).id, cmd = () => ({ commandId: id(), expectedHead: viewStory(e.ctx(), e.p, other)!.head });
    const all = [...new Set(CATALOG.modules.map(m => m.id))].map(m => ({ id: m, version: CATALOG.versions(m).at(-1)! })), have = new Set(viewStory(e.ctx(), e.p, other)!.modules.installed.map(m => m.id));
    changeModules(e.ctx(), e.p, other, { ...cmd(), action: 'update', modules: all.filter(m => have.has(m.id)) }, e.publish);
    for (let i = 0, rest = all.filter(m => !have.has(m.id)); i < rest.length; i += 60) changeModules(e.ctx(), e.p, other, { ...cmd(), action: 'install', modules: rest.slice(i, i + 60) }, e.publish);
    const run = (...ops: Operation[]) => assert.equal(runCommand(e.ctx(), e.p, other, { ...cmd(), ops }, e.publish).kind, 'committed');
    run(op('clock.begin', { at: '2026-03-06T10:00' }), op('place.create', { name: 'Harborside', sort: 'district' }), op('place.create', { name: 'Gull Cafe', parent: 'Harborside', sort: 'cafe' }));
    e.run(op('place.create', { name: 'Harborside', sort: 'district' }), op('place.create', { name: 'Gull Cafe', parent: 'Harborside', sort: 'cafe' }));
    for (const s of [e.story, other]) assert.equal(setWorld(e.ctx(), e.p, s, { worldId: w, mode: 'shared', writer: null, from: 'now' }).kind, 'ok');
    run(op('hours.close', { place: 'Gull Cafe', why: 'a private quarrel' })); run(op('clock.advance', { minutes: 2 * DAY + 5 })); run(op('city.event', { text: 'A regatta fills the harbour.' }));
    await syncWorlds(e.p, e.publish, quiet);
    assert.equal(ask(e, 10 * DAY).kind, 'ok'); assert.equal(await step(e), 'completed');
    const seen = new Map<string, string>();
    for (const x of e.p.history.events(e.view().branch.id)) if (x.body.type === 'module' && x.body.took) seen.set(x.body.ops![0]!.kind, nowOf(stateAt(e.p, e.view().branch.id, x.seq).world));
    assert.deepEqual([...seen], [['hours.close', '2026-03-06T10:00:00'], ['city.event', '2026-03-08T10:05:00']]);
    assert.deepEqual(readCity(e.ctx(), e.p, e.story)!.closed.map(x => x.place), ['Gull Cafe']);
    assert.ok(!JSON.stringify(e.p.history.events(e.view().branch.id)).includes('quarrel'));
    assert.equal(e.now(), '2026-03-12T15:01:00');
});

test('over HTTP: ask, watch, stop; only who is in the story', async () => {
    const e = setup({}), hash = await hashPassword('a long password');
    for (const name of ['Casey', 'Drew']) e.store.accounts.create({ id: id(), name, passwordHash: hash, authEpoch: 1, disabled: false, createdAt: '2026-06-01T09:00:00.000Z' });
    const app = buildApp({ build: 'test', storage: e.store, logLevel: 'silent', ports: e.p, onCommitted: () => {} });
    const as = async (name: string) => { const r = await app.inject({ method: 'POST', url: '/api/v2/sessions', payload: { name, password: 'a long password' } }), headers = { cookie: String(r.headers['set-cookie']).split(';')[0]!, 'x-cn2-csrf': r.json().csrf as string }; return async (method: 'GET' | 'POST', url: string, payload?: object) => { const x = await app.inject({ method, url: `/api/v2${url}`, headers, ...(payload ? { payload } : {}) }); return { status: x.statusCode, body: x.json() }; }; };
    const casey = await as('Casey'), drew = await as('Drew'), story = (await casey('POST', '/stories', { title: 'Pier' })).body.id as string, at = `/stories/${story}/skip`;
    const head = async () => (await casey('GET', `/stories/${story}/view`)).body.head as string, body = async (x: object) => ({ commandId: id(), expectedHead: await head(), ...x });
    assert.equal((await app.inject({ method: 'GET', url: `/api/v2${at}` })).statusCode, 401);
    assert.deepEqual((await casey('GET', at)).body, { skip: null });
    assert.equal((await drew('GET', at)).status, 404); assert.equal((await drew('POST', at, await body({ minutes: 5 }))).status, 404);
    assert.equal((await casey('POST', at, await body({}))).status, 400); assert.equal((await casey('POST', at, await body({ minutes: 5, to: '2026-03-02T15:01' }))).status, 400);
    assert.equal((await casey('POST', at, await body({ minutes: 5 }))).status, 422, 'no clock yet');
    const mine = { ...e.ctx(), accountId: e.store.accounts.byName('Casey')!.id }, latest = ['actor', 'place', 'clock'].map(m => ({ id: m, version: CATALOG.versions(m).at(-1)! })), have = new Set((await casey('GET', `/stories/${story}/view`)).body.modules.installed.map((m: { id: string }) => m.id));
    const up = changeModules(mine, e.p, story, { commandId: id(), expectedHead: await head(), action: 'update', modules: latest.filter(m => have.has(m.id)) }, e.publish); assert.equal(up.kind, 'committed', JSON.stringify(up));
    const r = runCommand(mine, e.p, story, { commandId: id(), expectedHead: await head(), ops: [op('clock.begin', { at: '2026-03-02T09:00' })] as never }, e.publish);
    assert.equal(r.kind, 'committed', JSON.stringify(r));
    const ok = await casey('POST', at, await body({ to: '2026-03-09T09:00' })); assert.equal(ok.status, 202); assert.deepEqual([ok.body.skip.state, ok.body.skip.to], ['waiting', '2026-03-09T09:00:00']);
    assert.equal((await casey('POST', `${at}/stop`)).body.skip.state, 'stopped'); assert.equal((await casey('POST', `${at}/stop`)).status, 422);
    await casey('POST', at, await body({ minutes: DAY })); await workOnce(e.p, 'w', { leaseMs: 60_000, handlers: { ...handlers, skip: skipHandler(e.publish) } });
    assert.deepEqual([(await casey('GET', at)).body.skip.state, (await casey('GET', at)).body.skip.now], ['done', '2026-03-03T09:00:00']);
    await app.close();
});
