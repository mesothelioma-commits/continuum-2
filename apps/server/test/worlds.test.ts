// P09.3: several stories in one world, through the real store and use cases. Everyone and everything here is made up.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { correctEvent, createWorld, forkStory, holders, leaveWorld, mergeTimeline, pauseWorld, previewMerge, readCity, runCommand, setWorld, storyWorld, syncBranch, syncWorlds, undoEvent, viewStory, worldAt, createStory, changeModules, CATALOG, openReviews, applyReview, sendTurn, stateAt, type StoredEvent, type WorldMode } from '@cn2/application';
import { openStore, portsOf } from '@cn2/persistence';
import { fakeClock, testContext } from '@cn2/testkit';
import { ALEX, BLAIR, FILE, id, nowOf, op, type Operation } from './play.ts';

const quiet = new AbortController().signal;
/** A small town told in several stories: each has the same district, workshop and cafe, and its own people. */
function town(file = FILE()) {
    const store = openStore(file), clock = fakeClock('2026-06-01T09:00:00.000Z');
    store.migrate(clock.now());
    for (const [who, name] of [[ALEX, 'Alex'], [BLAIR, 'Blair']] as const) store.accounts.create({ id: who, name, passwordHash: 'x', authEpoch: 1, disabled: false, createdAt: clock.now().toISOString() });
    const p = portsOf(store, { next: id }, clock), ctx = (who = ALEX) => testContext(who, clock), sent: StoredEvent[] = [], publish = () => (e: StoredEvent) => { sent.push(e); };
    const all = [...new Set(CATALOG.modules.map(m => m.id))].map(m => ({ id: m, version: CATALOG.versions(m).at(-1)! }));
    const story = (title: string, at = '2026-03-02T09:00', who = ALEX) => {
        const s = createStory(ctx(who), p, { title, createKey: null, template: 'blank' }).id, view = () => viewStory(ctx(who), p, s)!, cmd = () => ({ commandId: id(), expectedHead: view().head }), have = new Set(view().modules.installed.map(m => m.id));
        const ok = (r: { kind: string }) => { assert.equal(r.kind, 'committed', JSON.stringify(r)); return r; };
        ok(changeModules(ctx(who), p, s, { ...cmd(), action: 'update', modules: all.filter(m => have.has(m.id)) }, publish));
        for (let i = 0, rest = all.filter(m => !have.has(m.id)); i < rest.length; i += 60) ok(changeModules(ctx(who), p, s, { ...cmd(), action: 'install', modules: rest.slice(i, i + 60) }, publish));
        const ask = (...ops: Operation[]) => runCommand(ctx(who), p, s, { ...cmd(), ops }, publish), run = (...ops: Operation[]) => ok(ask(...ops));
        run(op('actor.create', { name: `${title} Lead` }), op('place.create', { name: 'Harborside', sort: 'district' }), op('place.create', { name: 'Tidewater Workshop', parent: 'Harborside', sort: 'workshop' }), op('place.create', { name: 'Gull Cafe', parent: 'Harborside', sort: 'cafe' }),
            op('place.create', { name: `${title}'s flat`, sort: 'apartment' }), op('scene.player', { actor: `${title} Lead` }), op('clock.begin', { at }));
        const branch = () => p.history.currentBranch(s).id, state = () => stateOf(p, branch());
        return {
            id: s, title, view, cmd, run, ask, branch, now: () => nowOf(state().world), city: () => readCity(ctx(who), p, s)!, world: () => storyWorld(ctx(who), p, s)!.world!, own: () => storyWorld(ctx(who), p, s)!.world!.own!,
            join: (worldId: string, mode: WorldMode = 'shared', more: object = {}) => { const r = setWorld(ctx(who), p, s, { worldId, mode, writer: title, from: 'now', ...more }); assert.equal(r.kind, 'ok', JSON.stringify(r)); },
            shut: () => readCity(ctx(who), p, s)!.closed.map(x => x.place), undo: (seq: number) => ok(undoEvent(ctx(who), p, s, { ...cmd(), seq }, publish)), head: () => p.history.branch(branch())!.head,
            fork: (atSeq: number) => { const r = forkStory(ctx(who), p, s, { ...cmd(), atSeq, makeCurrent: true }, publish); assert.equal(r.kind, 'forked', JSON.stringify(r)); },
            past: (minutes: number) => run(op('clock.advance', { minutes })), raw: () => JSON.stringify(p.history.events(branch())),
        };
    };
    return { file, store, clock, p, ctx, publish, story, sent, sync: () => syncWorlds(p, publish, quiet), world: (name = 'Tidewater') => createWorld(ctx(), p, name).id };
}
const stateOf = (p: Parameters<typeof stateAt>[0], b: string) => stateAt(p, b);
const CLOSE = op('hours.close', { place: 'Tidewater Workshop', why: 'the owner is hiding from a debt' });

test('P09.3 a closure reaches another story when its clock does, without its reason; a fork from before stays open; an unrelated world hears nothing', async () => {
    const t = town(), w = t.world(), other = t.world('Elsewhere'), a = t.story('Ana', '2026-03-02T12:00'), b = t.story('Bo', '2026-03-02T09:00'), c = t.story('Cy', '2026-03-02T15:00'), d = t.story('Di', '2026-03-02T11:00');
    a.join(w); b.join(w); c.join(other); d.join(w); await t.sync();
    a.run(op('actor.create', { name: 'Ines Vale' }), CLOSE);
    await t.sync();
    assert.deepEqual(a.shut(), ['Tidewater Workshop']);
    assert.deepEqual(b.shut(), [], 'it is nine there: the closure is at noon');
    assert.deepEqual(b.own().ahead.map(x => x.text), ['Tidewater Workshop is closed until further notice'], 'only the owner sees what lies ahead');
    b.fork(b.head()); b.past(120); await t.sync();
    assert.deepEqual(b.shut(), [], 'not yet noon');
    b.past(120); await t.sync();
    assert.deepEqual(b.shut(), ['Tidewater Workshop'], 'a fork made now keeps the world as it is now, with what is fixed ahead');

    const before = d.head();
    d.past(59); await t.sync();
    assert.deepEqual(d.shut(), []);
    d.past(1); await t.sync();
    assert.deepEqual(d.shut(), ['Tidewater Workshop'], 'at the minute it happened');
    assert.ok(!d.raw().includes('debt') && !d.raw().includes('Ines'), 'neither the reason nor the people arrive');
    const db = new DatabaseSync(t.file, { readOnly: true }), rows = JSON.stringify(db.prepare('SELECT * FROM world_log').all()); db.close();
    assert.ok(!rows.includes('debt') && !rows.includes('Ines'), 'nor are they in the world\'s own log');
    assert.equal(d.city().closed[0]!.from, '2026-03-02T12:00:00');

    // A fork of a story from before it knew: the world as it was known there, whatever happens next.
    d.fork(before); d.past(6000); await t.sync();
    assert.deepEqual(d.shut(), [], 'the fork stays open');
    assert.equal(d.world().mode, 'alternate');
    c.past(6000); await t.sync();
    assert.deepEqual(c.shut(), [], 'another world hears nothing');
    assert.equal(t.p.worlds.get(other)!.revision, 0);

    // Opening again is a publication of its own.
    const rev = t.p.worlds.get(w)!.revision;
    a.run(op('hours.reopen', { place: 'Tidewater Workshop' })); await t.sync();
    assert.equal(t.p.worlds.get(w)!.revision, rev + 1);
    const facts = worldAt(t.ctx(), t.p, w)!.facts.map(f => f.text);
    assert.deepEqual(facts, ['Tidewater Workshop is closed until further notice', 'Tidewater Workshop is open again']);
});

test('P09.3 two stories claim one thing: one holds it, both agree at every revision, and the other is told', async () => {
    const t = town(), w = t.world(), a = t.story('Ana'), b = t.story('Bo'), claim = op('city.claim', { resource: 'Berth 9', what: 'a lease' });
    a.join(w); b.join(w); await t.sync();
    // Both take it before either story has heard of the other.
    a.run(claim); b.run(claim);
    assert.ok(syncBranch(t.p, t.publish, b.branch())); assert.ok(syncBranch(t.p, t.publish, a.branch()));
    await t.sync();
    const at = worldAt(t.ctx(), t.p, w)!;
    assert.deepEqual(at.claims.map(x => x.writer), ['Bo'], 'who published first');
    assert.deepEqual(at.conflicts.map(x => [x.writer, x.with]), [['Ana', 1]]);
    const told = openReviews(t.ctx(), t.p, a.id)!.filter(r => r.source === 'world');
    assert.equal(told.length, 1); assert.match(told[0]!.finding.why, /Bo claimed "Berth 9" first/);
    assert.equal(openReviews(t.ctx(), t.p, b.id)!.length, 0);
    await t.sync(); assert.equal(openReviews(t.ctx(), t.p, a.id)!.length, 1, 'told once');
    // The loser lets go, and then sees who has it.
    assert.equal(applyReview(t.ctx(), t.p, a.id, told[0]!.id, a.cmd(), t.publish).kind, 'committed'); await t.sync();
    assert.deepEqual(a.city().claims.map(x => x.by), ['Bo']); assert.deepEqual(b.city().claims.map(x => x.by), ['this story']);
    // Someone who has not heard yet is refused when they try.
    const c = t.story('Cy'); c.join(w);
    const r = c.ask(claim); assert.equal(r.kind, 'refused'); assert.match(JSON.stringify(r), /already claimed in this world by Bo/);
    // Let go, and taken by another: publication order decides, and old revisions still say what they said.
    b.run(op('city.claim', { resource: 'Berth 9', release: true })); await t.sync(); c.run(claim); await t.sync();
    const n = t.p.worlds.get(w)!.revision;
    assert.deepEqual(worldAt(t.ctx(), t.p, w)!.claims.map(x => x.writer), ['Cy']);
    assert.deepEqual(worldAt(t.ctx(), t.p, w, at.revision), { ...at, world: t.p.worlds.get(w)! }, 'a fixed revision never changes');
    assert.deepEqual(a.city().claims.map(x => x.by), ['Cy']); assert.deepEqual(b.city().claims.map(x => x.by), ['Cy']);
    // Bo undoes having let go: too late, it stays Cy's, and Bo is told.
    const release = t.p.history.events(b.branch()).findLast(e => e.body.type === 'module' && !e.body.work && e.body.ops[0]!.kind === 'city.claim')!;
    b.undo(release.seq); await t.sync();
    assert.deepEqual([...holders(t.p.worlds.log(w)).values()].map(h => h.writer), ['Cy']);
    assert.ok(t.p.worlds.get(w)!.revision > n);
});

test('P09.3 what a story takes back, others take back; what it corrects, they correct; a person\'s own undo is respected', async () => {
    const t = town(), w = t.world(), a = t.story('Ana'), b = t.story('Bo');
    a.join(w); b.join(w); await t.sync();
    a.run(op('city.event', { text: 'The ferry has stopped running', place: 'Harborside' })); const seq = a.head(); await t.sync();
    const heard = () => b.city().happened.map(x => x.text);
    assert.deepEqual(b.city().happened.map(x => [x.text, x.from]), [['The ferry has stopped running', 'Ana']]);
    a.undo(seq); const undo = a.head(); await t.sync(); assert.deepEqual(heard(), []);
    a.undo(undo); await t.sync(); assert.deepEqual(heard(), ['The ferry has stopped running'], 'done again: told again');
    const r = correctEvent(t.ctx(), t.p, a.id, { ...a.cmd(), seq, ops: [op('city.event', { text: 'The ferry runs late', place: 'Harborside' })] }, t.publish); assert.equal(r.kind, 'committed', JSON.stringify(r)); await t.sync();
    assert.deepEqual(heard(), ['The ferry runs late']);
    const mine = t.p.history.events(b.branch()).findLast(e => e.body.type === 'module' && e.body.took)!;
    b.undo(mine.seq); await t.sync(); await t.sync(); assert.deepEqual(heard(), [], 'a person took it out here: it does not come back');
    assert.deepEqual(a.city().happened.map(x => x.text), ['The ferry runs late']);
    // Later events that rest on it do not break: the story is told, not rewritten.
    a.run(op('place.create', { name: 'Net Loft', parent: 'Harborside', sort: 'studio' })); const made = a.head(); await t.sync();
    b.run(op('place.move', { actor: 'Bo Lead', to: 'Net Loft' })); a.undo(made); await t.sync(); await t.sync();
    assert.ok(b.view().world.places.some(x => x.name === 'Net Loft'));
    assert.match(openReviews(t.ctx(), t.p, b.id)!.map(x => x.finding.why).join(), /withdrawn by the story it came from/);
    assert.equal(openReviews(t.ctx(), t.p, b.id)!.length, 1);
});

test('P09.3 nothing private leaves: only the allowlist, only public places, nothing from before it joined', async () => {
    const t = town(), w = t.world(), a = t.story('Ana'), b = t.story('Bo');
    a.run(op('city.event', { text: 'Before the world was shared' }));
    a.join(w); b.join(w);
    a.run(op('place.create', { name: 'Attic', parent: "Ana's flat" }), op('place.create', { name: 'Smugglers\' Cellar', parent: 'Harborside', hidden: true }), op('hours.close', { place: "Ana's flat" }), op('hours.close', { place: 'Smugglers\' Cellar' }));
    a.run(op('city.event', { text: 'A quarrel upstairs', place: "Ana's flat" }), op('city.event', { text: 'Rain over the harbor' }));
    a.run(op('actor.create', { name: 'Ines Vale' }), op('money.account', { owner: 'Ines Vale', name: 'Checking', cents: 90000 }), op('business.add', { name: 'Back Room', kind: 'card game', knownBy: ['Ines Vale'] }), op('business.add', { name: 'Inkwell', kind: 'tattoo studio', place: 'Gull Cafe', about: 'Fronts for the card game' }));
    a.run(op('resident.add', { name: 'Nina Hale', job: 'baker', home: "Ana's flat", work: 'Gull Cafe', routine: [{ days: 'mon-fri', from: '06:00', to: '14:00', doing: 'baking' }], ties: [{ to: 'Ines Vale', text: 'secret sister' }] }));
    await t.sync();
    assert.deepEqual(worldAt(t.ctx(), t.p, w)!.facts.map(f => f.text), ['Rain over the harbor', 'Inkwell is a tattoo studio (Gull Cafe)', 'Nina Hale, baker, lives in the city']);
    const log = JSON.stringify(t.p.worlds.log(w));
    for (const secret of ['Attic', 'Cellar', 'flat', 'quarrel', 'Before', 'Back Room', '90000', 'card game', 'sister', 'baking', 'Ines']) assert.ok(!log.includes(secret), `${secret} left the story`);
});

test('P09.3 stopping anywhere is safe: a paused world stands still, and starting over publishes and takes nothing twice', async () => {
    const t = town(), w = t.world(), a = t.story('Ana'), b = t.story('Bo');
    a.join(w); b.join(w); await t.sync();
    assert.equal(pauseWorld(t.ctx(), t.p, w, true)!.paused, true);
    a.run(CLOSE); b.run(op('city.news', { headline: 'Harbor lights to be mended' })); assert.equal(await t.sync(), 0);
    assert.equal(t.p.worlds.get(w)!.revision, 0); assert.deepEqual(b.shut(), []);
    pauseWorld(t.ctx(), t.p, w, false); await t.sync();
    assert.deepEqual(b.shut(), ['Tidewater Workshop']); assert.deepEqual(a.city().news.map(n => n.headline), ['Harbor lights to be mended']);
    const log = JSON.stringify(t.p.worlds.log(w)), heads = [a.head(), b.head()];
    for (let i = 0; i < 2; i++) { pauseWorld(t.ctx(), t.p, w, true); pauseWorld(t.ctx(), t.p, w, false); await t.sync(); }
    assert.equal(JSON.stringify(t.p.worlds.log(w)), log); assert.deepEqual([a.head(), b.head()], heads);
    assert.throws(() => { const db = new DatabaseSync(t.file); try { db.exec("UPDATE world_log SET text = 'x'"); } finally { db.close(); } }, /never rewritten/);
});

test('P09.3 merging a timeline back: shown first, every conflict settled by a person, nothing if the world has moved', async () => {
    const t = town(), w = t.world(), a = t.story('Ana'), b = t.story('Bo');
    a.join(w); b.join(w); await t.sync();
    const start = a.head();
    a.run(op('city.event', { text: 'Fireworks over the pier' })); await t.sync(); // the line that will be left behind
    a.fork(start); assert.equal(a.world().mode, 'alternate');
    a.run(op('hours.set', { place: 'Gull Cafe', hours: '24h' })); a.run(op('city.claim', { resource: 'Berth 9' })); a.run(op('city.event', { text: 'A quiet night' }));
    b.run(op('hours.set', { place: 'Gull Cafe', hours: '08:00–16:00' })); b.run(op('city.claim', { resource: 'Berth 9' })); await t.sync();
    assert.equal(setWorld(t.ctx(), t.p, a.id, { worldId: w, mode: 'shared', writer: null, from: 'now' }).kind, 'refused', 'only by a merge');
    const x = previewMerge(t.ctx(), t.p, a.id); assert.equal(x.kind, 'ok'); if (x.kind !== 'ok') return;
    assert.deepEqual(x.preview.conflicts.map(c => [c.about, c.ways]), [['place:gull cafe', ['mine', 'theirs']], ['claim:berth 9', ['theirs']]]);
    assert.deepEqual(x.preview.withdraws.map(l => l.text), ['Fireworks over the pier']);
    const at = { expectedHead: x.preview.head, revision: x.preview.revision };
    const half = mergeTimeline(t.ctx(), t.p, a.id, { ...at, settle: { 'place:gull cafe': 'mine', 'claim:berth 9': 'mine' } }); assert.equal(half.kind, 'refused'); assert.match(JSON.stringify(half), /claim:berth 9/);
    b.run(op('city.event', { text: 'Fog' })); await t.sync();
    const settle = { 'place:gull cafe': 'mine', 'claim:berth 9': 'theirs' } as const;
    assert.equal(mergeTimeline(t.ctx(), t.p, a.id, { ...at, settle }).kind, 'stale', 'the world moved on after the preview');
    assert.equal(mergeTimeline(t.ctx(), t.p, a.id, { ...at, revision: t.p.worlds.get(w)!.revision, settle }).kind, 'ok'); await t.sync();
    const now = worldAt(t.ctx(), t.p, w)!;
    assert.deepEqual(now.claims.map(c => c.writer), ['Bo']); assert.ok(!now.facts.some(f => f.text.startsWith('Fireworks'))); assert.ok(now.facts.some(f => f.text === 'A quiet night'));
    assert.deepEqual(b.city().happened.map(e => e.text).sort(), ['A quiet night', 'Fog']);
    assert.ok(a.city().happened.some(e => e.text === 'Fog'));
    const hoursOf = (s: typeof a) => JSON.stringify((stateAt(t.p, s.branch()).world['hours'] as { hours: object }).hours);
    assert.match(hoursOf(a), /24h/); assert.match(hoursOf(b), /24h/);
});

test('P09.3 services: found from another story, used there, answered back, and told to nobody else', async () => {
    const t = town(), w = t.world(), a = t.story('Ana'), b = t.story('Bo'), c = t.story('Cy');
    a.join(w); b.join(w); c.join(w); await t.sync();
    a.run(op('media.outlet', { name: 'Fansite', handle: 'rosebud', registered: true }), op('media.fans', { outlet: 'Fansite' }), op('media.audience', { outlet: 'Fansite', subPriceCents: 900 })); await t.sync();
    b.run(op('media.use', { action: 'message', by: 'Bo Lead', service: 'rosebud on Fansite', text: 'Do you ship posters?' })); await t.sync();
    type Inbox = { outlets: Record<string, { inbox: Array<{ id: string; user: string; text: string }> }> };
    const inbox = (s: typeof a) => Object.values((stateAt(t.p, s.branch()).world['media'] as Inbox).outlets).flatMap(o => o.inbox ?? []);
    assert.deepEqual(inbox(a).map(m => [m.user, m.text]), [['Bo Lead', 'Do you ship posters?']]);
    a.run(op('media.reply', { message: inbox(a)[0]!.id, text: 'From next week' })); await t.sync();
    assert.match(JSON.stringify(stateAt(t.p, b.branch()).world['text']), /From next week/);
    assert.ok(!c.raw().includes('posters') && !c.raw().includes('next week'));
    assert.ok(!JSON.stringify(worldAt(t.ctx(), t.p, w)).includes('posters'), 'the world as everyone sees it does not hold letters');
});

test('P09.3 authorization, modes, and a player whose turn is not lost to the world', async () => {
    const t = town(), w = t.world(), a = t.story('Ana'), b = t.story('Bo'), z = t.story('Zoe', undefined, BLAIR);
    assert.equal(worldAt(t.ctx(BLAIR), t.p, w), null); assert.equal(pauseWorld(t.ctx(BLAIR), t.p, w, true), null); assert.equal(storyWorld(t.ctx(BLAIR), t.p, a.id), null);
    assert.equal(setWorld(t.ctx(BLAIR), t.p, z.id, { worldId: w, mode: 'shared', writer: null, from: 'now' }).kind, 'not-found', 'another account\'s world does not exist');
    a.join(w); b.join(w, 'readonly'); await t.sync();
    const page = b.view().head;
    b.run(op('city.event', { text: 'Only here' })); a.run(op('city.event', { text: 'A parade' })); await t.sync();
    assert.deepEqual(worldAt(t.ctx(), t.p, w)!.facts.map(f => f.text), ['A parade'], 'read-only publishes nothing');
    assert.ok(b.city().happened.some(x => x.text === 'A parade')); assert.ok(page);
    const seen = b.view().head; a.run(op('city.event', { text: 'Rain' })); await t.sync(); assert.notEqual(b.view().head, seen);
    const turn = sendTurn(t.ctx(), t.p, b.id, { commandId: id(), expectedHead: seen, text: 'Hello?' }); assert.equal(turn.kind, 'accepted', 'news from the world does not make a page out of date');
    // While a reply is being written nothing arrives.
    a.run(op('city.event', { text: 'Thunder' })); const stop = AbortSignal.timeout(700); await assert.rejects(syncWorlds(t.p, t.publish, stop)); assert.ok(!b.city().happened.some(x => x.text === 'Thunder'));
    if (turn.kind === 'accepted') t.p.turns.discard(b.id, turn.attemptId, 'cancelled' as never); await t.sync(); assert.ok(b.city().happened.some(x => x.text === 'Thunder'));
    assert.equal(leaveWorld(t.ctx(), t.p, a.id, true).kind, 'ok'); await t.sync();
    assert.deepEqual(worldAt(t.ctx(), t.p, w)!.facts, []); assert.deepEqual(b.city().happened.map(x => x.text), ['Only here'], 'taken back everywhere');
});

test('P09.3 readers and writers racing: every order of publishing gives one log, and every story reads the same world from it', async () => {
    for (const order of [[0, 1, 2], [2, 1, 0], [1, 2, 0]]) {
        const t = town(), w = t.world(), s = ['Ana', 'Bo', 'Cy'].map(n => t.story(n));
        for (const x of s) x.join(w);
        for (const x of s) x.run(op('city.claim', { resource: 'Berth 9' }), op('city.event', { text: `${x.title} waves` }), op('hours.set', { place: 'Gull Cafe', hours: '24h' }));
        for (const i of order) syncBranch(t.p, t.publish, s[i]!.branch());
        await t.sync();
        const at = worldAt(t.ctx(), t.p, w)!;
        assert.deepEqual(at.claims.map(c => c.writer), [s[order[0]!]!.title]); assert.equal(at.conflicts.length, 2);
        for (const x of s) assert.deepEqual(x.city().happened.map(e => e.text).sort(), ['Ana waves', 'Bo waves', 'Cy waves']);
        assert.equal(new Set(t.p.worlds.log(w).map(e => e.rev)).size, t.p.worlds.get(w)!.revision, 'one row a revision, none lost');
    }
});

test('P09.3 a write at an old head of the world is refused whole', () => {
    const t = town(), w = t.world(), a = t.story('Ana'); a.join(w);
    a.run(op('city.event', { text: 'One' })); syncBranch(t.p, t.publish, a.branch());
    const row = t.p.worlds.log(w)[0]!, again = { ...row, id: id(), text: 'Stale' };
    assert.equal(t.p.worlds.publish({ worldId: w, expectedRev: 0, rows: [again], branchId: a.branch(), publishedSeq: 1 }), null);
    assert.equal(t.p.worlds.log(w).length, 1); assert.equal(t.p.worlds.member(a.branch())!.publishedSeq, a.head());
});
