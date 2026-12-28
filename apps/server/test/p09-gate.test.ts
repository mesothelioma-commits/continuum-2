// P09.5: the phase's demonstrations, whole: two campaigns share a closure and not its cause; a plan is followed through
// a restart; a world is stopped and started again from where it stood. Everyone and everything here is made up.
import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { pauseWorld, readPlans, readSkip, sceneAt, skipHandler, startSkip, stateAt, storyWorld, syncWorlds, workOnce, worldAt, type StoredEvent } from '@cn2/application';
import { openStore, portsOf } from '@cn2/persistence';
import { fakeClock } from '@cn2/testkit';
import { FILE, id, op } from './play.ts';
import { town } from './town.ts';

const DAY = 1440, CAUSE = 'a smuggling ring uses the cellar', quiet = new AbortController().signal;
type T = ReturnType<typeof town>; type S = ReturnType<T['story']>;
const skip = async (t: T, s: S, until: number) => { const r = startSkip(t.ctx(), t.p, s.id, { ...s.cmd(), until }); assert.equal(r.kind, 'ok', JSON.stringify(r)); assert.equal(await workOnce(t.p, 'w', { leaseMs: 60_000, handlers: { skip: skipHandler(t.publish) } }), 'completed'); };
const promptOf = (t: T, s: S) => { const b = t.p.history.branch(s.branch())!; return sceneAt(t.p, { storyId: s.id, branchId: b.id, seq: b.head, player: 'I walk to the Tidewater Workshop.', attemptId: null }); };

test('P09.5 two campaigns share a public closure while its private cause stays private', async () => {
    const t = town(), w = t.world(), a = t.story('Ana', '2026-03-02T12:00'), b = t.story('Bo', '2026-03-01T09:00'), c = t.story('Cy', '2026-03-05T09:00');
    a.join(w); b.join(w); await t.sync();
    b.run(op('actor.create', { name: 'Kit Moss' }), op('place.move', { actor: 'Kit Moss', to: 'Gull Cafe' }), op('goal.set', { who: 'Kit Moss', title: 'have the oar mended', auto: true, kind: 'appointment', at: '2026-03-03T10:00', needs: { place: 'Tidewater Workshop', minutes: 30 } }));
    const fork = b.head(); await t.sync(); // what the world was when it was there
    // The cause is in the closure itself, a fact two people know, and someone's plan; none of it is public.
    a.run(op('actor.create', { name: 'Ines Vale' }), op('knowledge.add', { text: `The workshop is shut because ${CAUSE}`, knownBy: ['Ines Vale'] }), op('hours.close', { place: 'Tidewater Workshop', why: CAUSE }), op('goal.set', { who: 'Ines Vale', title: 'move the crates before the ring notices' }));
    await t.sync();
    assert.deepEqual(b.shut(), [], 'not before its time');

    await skip(t, b, 3 * DAY);
    assert.deepEqual([a.shut(), b.shut(), c.shut()], [['Tidewater Workshop'], ['Tidewater Workshop'], []], 'the story outside the world hears nothing');
    const at = b.city().closed[0]!; assert.equal(at.from, '2026-03-02T12:00:00', 'closed at the time it closed');

    // The second campaign can plan around it.
    const plans = readPlans(t.ctx(), t.p, b.id)!; assert.ok(!('refused' in plans));
    if ('refused' in plans) return;
    const goal = plans.people.find(x => x.who === 'Kit Moss')!.goals[0]!;
    assert.notEqual(goal.status, 'done', 'nobody mended an oar in a shut workshop');
    assert.match(JSON.stringify(plans), /Tidewater Workshop is closed/);
    assert.match(JSON.stringify(promptOf(t, b).sections), /Tidewater Workshop[^"]*clos/i, 'the narrator is told it is shut');

    // The cause is nowhere it could be read from: not in the story, its prompt or plans, nor in the world, whoever asks, at any revision.
    const db = new DatabaseSync(t.file, { readOnly: true }), rows = JSON.stringify([db.prepare('SELECT * FROM world_log').all(), db.prepare('SELECT * FROM world_members').all()]); db.close();
    const views: Record<string, string> = {
        history: b.raw(), state: JSON.stringify(stateAt(t.p, b.branch()).world), prompt: JSON.stringify(promptOf(t, b).sections), city: JSON.stringify(b.city()), plans: JSON.stringify(plans), story: JSON.stringify(b.view()), membership: JSON.stringify(storyWorld(t.ctx(), t.p, b.id)),
        'the world\'s tables': rows, ...Object.fromEntries(Array.from({ length: t.p.worlds.get(w)!.revision + 1 }, (_, rev) => [`the world at ${rev}`, JSON.stringify(worldAt(t.ctx(), t.p, w, rev))])),
    };
    for (const [where, text] of Object.entries(views)) for (const word of ['smuggling', 'cellar', 'Ines', 'crates', 'because']) assert.ok(!text.includes(word), `"${word}" in ${where}`);
    assert.match(a.raw(), /smuggling/, 'the first campaign still has it');

    // A fork from before it closed stays open; opening again is a publication of its own.
    const rev = t.p.worlds.get(w)!.revision;
    a.run(op('clock.advance', { minutes: DAY }), op('hours.reopen', { place: 'Tidewater Workshop' })); await t.sync();
    assert.equal(t.p.worlds.get(w)!.revision, rev + 1); assert.deepEqual(b.shut(), []);
    assert.match(JSON.stringify(worldAt(t.ctx(), t.p, w, rev)), /closed until further notice/, 'the world as it was still says so');
    b.fork(fork); await skip(t, b, 3 * DAY); assert.deepEqual(b.shut(), []); assert.equal(b.world().mode, 'alternate');
});

test('P09.5 a plan made, asked, agreed and moved is followed through a restart: nothing is sent, done or paid twice', async () => {
    const run = async (restart: boolean) => {
        const file = FILE(); let t = town(file); const s = t.story('Bo', '2026-01-01T09:00');
        s.run(op('actor.create', { name: 'Robin Vale' }), op('actor.create', { name: 'Kit Moss' }), op('place.move', { actor: 'Robin Vale', to: 'Gull Cafe' }), op('place.move', { actor: 'Kit Moss', to: 'Gull Cafe' }), op('money.account', { name: 'Robin checking', owner: 'Robin Vale', cents: 5000 }),
            op('item.create', { name: 'brass keys', holder: { kind: 'place', ref: 'Tidewater Workshop' } }),
            op('goal.set', { who: 'Robin Vale', title: 'collect the keys', auto: true, kind: 'appointment', at: '2026-01-05T15:00', priority: 3, needs: { place: 'Tidewater Workshop', with: ['Kit Moss'], takes: ['brass keys'], cents: 700 } }),
            op('goal.set', { who: 'Robin Vale', title: 'work a shift', auto: true, kind: 'appointment', at: '2026-01-05T14:00', priority: 5, needs: { minutes: 240, place: 'Gull Cafe' } }),
            op('goal.set', { who: 'Kit Moss', title: 'look at boats', needs: { with: ['Bo Lead'] } }), op('goal.ask', { goal: 'look at boats', at: '2026-01-06T10:00' }));
        const ask = startSkip(t.ctx(), t.p, s.id, { ...s.cmd(), until: 7 * DAY }); assert.equal(ask.kind, 'ok', JSON.stringify(ask));
        let p = t.p;
        if (restart) {
            // Before the meeting, the server goes down with the skip half done; another opens the file.
            const stop = new AbortController(); let n = 0;
            assert.equal(await workOnce(p, 'dead', { leaseMs: 1000, signal: stop.signal, handlers: { skip: skipHandler(() => () => { if (++n === 3) stop.abort(); }) } }), 'lost');
            t.store.close();
            const store = openStore(file), clock = fakeClock('2026-06-01T10:00:00.000Z'); store.migrate(clock.now());
            p = portsOf(store, { next: id }, clock);
        }
        assert.equal(await workOnce(p, 'w', { leaseMs: 60_000, handlers: { skip: skipHandler(() => () => {}) } }), 'completed');
        assert.equal(readSkip(t.ctx(), p, s.id)!.skip!.state, 'done');
        const world = stateAt(p, p.history.currentBranch(s.id).id).world, names = new Map(Object.values((world['actor'] as { actors: Record<string, { id: string; name: string }> }).actors).map(a => [a.id, a.name]));
        const said = (x: unknown) => JSON.stringify(x).replace(/[0-9a-f]{8}-[0-9a-f-]{27}/g, i => names.get(i) ?? '#');
        const g = world['goal'] as { goals: Record<string, object>; asks: Record<string, object>; away: object[] };
        const out = { goals: Object.values(g.goals).map(said), asks: Object.values(g.asks).map(said).sort(), away: g.away.map(said).sort(), money: said(world['money']), items: said(world['item']), texts: said(world['text']) };
        const kinds = p.history.events(p.history.currentBranch(s.id).id).flatMap(e => (e.body.type === 'module' ? e.body.events! : [])).filter(e => e.type === 'text.sent').map(e => said(e.data));
        return { ...out, sent: kinds };
    };
    const [whole, restarted] = [await run(false), await run(true)];
    assert.deepEqual(restarted, whole);
    assert.match(whole.goals[0]!, /"status":"done"/); assert.match(whole.goals[1]!, /"status":"done"/);
    assert.match(whole.items, /"holder":\{"kind":"carried","id":"Robin Vale"\}/); assert.match(whole.money, /"cents":4300/);
    assert.ok(whole.sent.length > 0); assert.equal(new Set(whole.sent).size, whole.sent.length, 'no message twice');
});

test('P09.5 rollback: pause the world, and start it again from its last consistent watermark', async () => {
    const t = town(), w = t.world(), a = t.story('Ana', '2026-03-02T09:00'), b = t.story('Bo', '2026-03-02T09:00');
    a.join(w); b.join(w); a.run(op('city.event', { text: 'Fog' })); await t.sync();
    pauseWorld(t.ctx(), t.p, w, true);
    const rev = t.p.worlds.get(w)!.revision, head = b.head();
    a.run(op('hours.close', { place: 'Gull Cafe', why: CAUSE })); a.run(op('city.event', { text: 'A regatta' })); b.run(op('clock.advance', { minutes: 60 }));
    await t.sync();
    assert.deepEqual([t.p.worlds.get(w)!.revision, b.shut(), b.head()], [rev, [], head + 1], 'nothing goes out or in; the stories play on');
    // A sync that dies after publishing, before anyone has read it: opened again by another server.
    pauseWorld(t.ctx(), t.p, w, false);
    const stop = new AbortController(); stop.abort();
    await assert.rejects(syncWorlds(t.p, t.publish, stop.signal));
    t.store.close();
    const store = openStore(t.file), clock = fakeClock('2026-06-02T09:00:00.000Z'), p = portsOf(store, { next: id }, clock), sent: StoredEvent[] = [];
    await syncWorlds(p, () => e => { sent.push(e); }, quiet);
    const log = JSON.stringify(p.worlds.log(w)), took = (s: S) => p.history.events(p.history.currentBranch(s.id).id).flatMap(e => (e.body.type === 'module' && e.body.took ? [e.body.took.id] : []));
    assert.equal(took(b).length, 3); assert.equal(new Set(took(b)).size, 3); assert.equal(took(a).length, 0);
    for (let i = 0; i < 2; i++) { pauseWorld(t.ctx(), p, w, true); pauseWorld(t.ctx(), p, w, false); await syncWorlds(p, () => () => {}, quiet); }
    assert.equal(JSON.stringify(p.worlds.log(w)), log); assert.equal(took(b).length, 3); assert.ok(!log.includes('smuggling'));
    store.close();
});
