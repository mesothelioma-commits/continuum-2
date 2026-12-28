// The world findings of the legacy re-audits (registers/historical-scenarios.csv, owner P09), as they stand in shared
// worlds here. Everyone and everything is made up.
import test from 'node:test';
import assert from 'node:assert/strict';
import { leaveWorld, holders, syncBranch, worldAt } from '@cn2/application';
import { op } from './play.ts';
import { town } from './town.ts';

const CLAIM = op('city.claim', { resource: 'Berth 9' }), FREE = op('city.claim', { resource: 'Berth 9', release: true });
type T = ReturnType<typeof town>;
const holder = (t: T, w: string, rev?: number) => worldAt(t.ctx(), t.p, w, rev)!.claims.map(c => c.writer);

test('APP-303, APP-401: a story that takes the name another wrote under has no hold on what that one published', async () => {
    const t = town(), w = t.world(), first = t.story('City'), reader = t.story('Bo');
    first.join(w); reader.join(w); first.run(op('hours.close', { place: 'Tidewater Workshop' }), CLAIM); await t.sync();
    const second = t.story('City'); second.join(w); // the same title, and the same name in the world
    second.run(op('city.event', { text: 'Fog' })); await t.sync(); const log = t.p.worlds.log(w).length;
    assert.deepEqual(reader.shut(), ['Tidewater Workshop']); assert.equal(second.ask(CLAIM).kind, 'refused', 'the name is not the story');
    reader.fork(reader.head());
    assert.equal(leaveWorld(t.ctx(), t.p, second.id, true).kind, 'ok'); await t.sync();
    assert.deepEqual(worldAt(t.ctx(), t.p, w)!.facts.map(f => f.text).sort(), ['Berth 9 is taken', 'Tidewater Workshop is closed until further notice'], 'only its own is taken back');
    assert.equal(t.p.worlds.log(w).length, log + 1); assert.deepEqual(reader.shut(), ['Tidewater Workshop']);
    assert.deepEqual([...holders(t.p.worlds.log(w)).values()].map(h => h.storyId), [first.id]);
});

test('ENG-310, ENG-411: who published first holds it, whatever the stories\' clocks say and though every row was written at one instant', async () => {
    for (const [early, late] of [['2026-03-02T09:00', '2026-03-20T09:00'], ['2026-03-20T09:00', '2026-03-02T09:00']] as const) {
        const t = town(), w = t.world(), a = t.story('Ana', early), b = t.story('Bo', late), c = t.story('Cy', '2026-03-01T09:00');
        for (const x of [a, b, c]) x.join(w);
        a.run(CLAIM); b.run(CLAIM); syncBranch(t.p, t.publish, a.branch()); syncBranch(t.p, t.publish, b.branch()); await t.sync();
        assert.equal(new Set(t.p.worlds.log(w).map(e => e.recordedAt)).size, 1);
        for (const x of [a, b, c]) x.past(30 * 1440);
        await t.sync();
        assert.deepEqual([holder(t, w), a.city().claims.map(x => x.by), c.city().claims.map(x => x.by)], [['Ana'], ['this story'], ['Ana']]);
        assert.deepEqual(worldAt(t.ctx(), t.p, w)!.conflicts.map(x => x.writer), ['Bo']);
    }
});

test('ENG-310: two stories claim one thing before the world hears of either: who did it first has it, not who joined first', async () => {
    for (const first of [0, 1]) {
        const t = town(), w = t.world(), s = [t.story('Ana'), t.story('Bo')]; for (const x of s) x.join(w);
        await t.sync();
        s[first]!.run(CLAIM); t.clock.advance(1000); s[1 - first]!.run(CLAIM); await t.sync();
        assert.deepEqual(holder(t, w), [s[first]!.title]);
    }
});

test('ENG-408: a losing claim taken back, and put again, changes nothing for a fork that had read the world before', async () => {
    const t = town(), w = t.world(), a = t.story('Ana'), b = t.story('Bo'), c = t.story('Cy');
    for (const x of [a, b, c]) x.join(w);
    a.run(CLAIM); b.run(CLAIM); const claim = b.head(); syncBranch(t.p, t.publish, a.branch()); syncBranch(t.p, t.publish, b.branch()); await t.sync();
    c.fork(c.head()); const at = c.world().atRev!, before = worldAt(t.ctx(), t.p, w, at)!, seen = c.city().claims;
    assert.deepEqual(before.claims.map(x => x.writer), ['Ana']);
    b.undo(claim); const undo = b.head(); await t.sync(); assert.deepEqual(holder(t, w), ['Ana']);
    b.undo(undo); await t.sync(); assert.deepEqual(holder(t, w), ['Ana']);
    c.past(1440); await t.sync();
    assert.deepEqual([worldAt(t.ctx(), t.p, w, at)!.claims, c.city().claims, c.world().atRev], [before.claims, seen, at]);
});

test('ENG-409: letting go counts in the order it was done, not by the story\'s clock; what was let go does not come back', async () => {
    const t = town(), w = t.world(), a = t.story('Ana', '2026-03-02T09:00'), b = t.story('Bo', '2026-03-09T09:00'), c = t.story('Cy', '2026-03-09T09:00');
    for (const x of [a, b, c]) x.join(w);
    a.past(3 * 1440); a.run(CLAIM); a.run(op('clock.set', { at: '2026-03-03T09:00' })); a.run(FREE); await t.sync();
    assert.deepEqual([holder(t, w), a.city().claims, b.city().claims], [[], [], []], 'the observer agrees');
    c.run(CLAIM); await t.sync(); a.past(10 * 1440); b.past(1440); await t.sync();
    assert.deepEqual([holder(t, w), a.city().claims.map(x => x.by), b.city().claims.map(x => x.by)], [['Cy'], ['Cy'], ['Cy']]);
});
