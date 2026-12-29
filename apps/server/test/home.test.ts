// P10.2-5: Home. A new story with everything in it, where the last one was left, pinned, put away, the trash and deleting
// for good, and what bringing a file back would do. Real SQLite files, scripted models, made-up people.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { CATALOG, canonical, CreateConflict, CreateRefused, changeStory, checkFile, createStory, createWorld, deleteStory, emptyTrash, exportStory, savePreferences, forkStory, importStory, readHome, readStory, saveNote, sendTurn, setWorld, startSkip, storyWorld, viewStory, workOnce, worldAt, handlers } from '@cn2/application';
import { ALEX, BLAIR, NOTHING, id, op, read, setup } from './play.ts';

type E = ReturnType<typeof setup>;
const kitchen = () => setup({ narrate: { text: 'Robin nods.' }, extract: NOTHING });
const home = (e: E, who = ALEX) => readHome(e.ctx(who), e.p);
const more = (e: E, title: string, who = ALEX) => createStory(e.ctx(who), e.p, { title, createKey: null, template: 'blank' }).id;
const full = (e: E, title: string, x: object = {}, key: string | null = null) => createStory(e.ctx(), e.p, { title, createKey: key, template: 'full', ...x });
const file = (e: E, story = e.story) => { const r = exportStory(e.ctx(), e.p, story); assert.equal(r.kind, 'ok'); return JSON.parse(JSON.stringify((r as { file: object }).file)); };

test('a new story with everything: every module at its newest version, who is played, where and when; asked twice it is one', () => {
    const e = kitchen(), start = { you: 'Ada Birch', place: 'Harbour office', at: '2026-05-04T09:00' }, key = id(), s = full(e, 'Harbour', { start }, key);
    const v = viewStory(e.ctx(), e.p, s.id)!;
    assert.deepEqual(v.modules.installed.map(m => `${m.id}@${m.version}`).sort(), [...new Set(CATALOG.modules.map(m => m.id))].map(m => `${m}@${CATALOG.versions(m).at(-1)}`).sort());
    assert.deepEqual([v.scene?.you?.name, v.scene?.place?.name, v.scene?.at?.slice(0, 16), v.messages.length], ['Ada Birch', 'Harbour office', '2026-05-04T09:00', 0], 'nothing is written for it');
    assert.equal(full(e, 'Harbour', { start }, key).id, s.id);
    assert.throws(() => full(e, 'Harbour', { start: { ...start, you: 'Bo' } }, key), CreateConflict);
    const n = home(e).stories.length; assert.throws(() => full(e, 'Never', { start: { at: '2026-02-31T09:00' } }), CreateRefused); assert.equal(home(e).stories.length, n, 'a start that cannot be is no story');
});

test('Early-T02: alone, in a new shared world, in one that is there, or only hearing of it', () => {
    const e = kitchen(), start = { you: 'Ada', place: 'Pier', at: '2026-05-04T09:00' }, key = id();
    const alone = full(e, 'Alone', { start }), first = full(e, 'First', { start, world: { name: 'Bayside', mode: 'shared' } }, key);
    assert.equal(full(e, 'First', { start, world: { name: 'Bayside', mode: 'shared' } }, key).id, first.id);
    const w = storyWorld(e.ctx(), e.p, first.id)!.world!.world, second = full(e, 'Second', { start: { ...start, you: 'Bo' }, world: { id: w.id, mode: 'readonly' } });
    assert.deepEqual([storyWorld(e.ctx(), e.p, alone.id)!.world, storyWorld(e.ctx(), e.p, second.id)!.world!.mode, storyWorld(e.ctx(), e.p, second.id)!.world!.world.name], [null, 'readonly', 'Bayside']);
    assert.equal(e.p.worlds.listFor(ALEX).length, 1, 'asked twice, the world is made once');
    const theirs = createWorld(e.ctx(BLAIR), e.p, 'Theirs');
    assert.throws(() => full(e, 'Third', { world: { id: theirs.id, mode: 'shared' } }), CreateRefused);
});

test('the last played comes first, with where it was left; what is only read or done by the engine does not count', async () => {
    const e = kitchen(); e.clock.advance(60_000); const b = more(e, 'Pier');
    assert.deepEqual(home(e).stories.map(s => s.title), ['Pier', 'Kitchen']);
    e.clock.advance(60_000); await e.turn('I wait.'); const played = home(e).stories[0]!.playedAt, h = home(e);
    assert.deepEqual([h.stories.map(s => s.title), h.resume], [['Kitchen', 'Pier'], { story: e.story, branch: e.view().branch.id, you: 'Sam Reed', at: h.resume!.at, place: 'Kitchen', begun: true, savedAt: e.clock.now().toISOString(), writing: false, reviews: 0 }]);
    assert.equal(h.resume!.at!.slice(0, 13), '2026-03-02T15');
    e.clock.advance(3_600_000); viewStory(e.ctx(), e.p, b); await e.work(); assert.equal(home(e).stories.find(s => s.id === e.story)!.playedAt, played);
    const c = { commandId: id(), expectedHead: e.view().head, text: 'I go on.' }; assert.equal(sendTurn(e.ctx(), e.p, e.story, c).kind, 'accepted'); assert.equal(home(e).resume!.writing, true);
});

test('pinned and put away are one\'s own, and survive nothing being done; a renamed story stays the same story', () => {
    const e = kitchen(), set = (x: object, who = ALEX) => changeStory(e.ctx(who), e.p, e.story, x);
    assert.equal(set({ title: 'The long winter' }).kind, 'ok'); assert.equal(set({ pinned: true }).kind, 'ok'); const at = home(e).stories[0]!.playedAt;
    assert.deepEqual([e.view().story.title, home(e).stories[0]!.pinned, home(e).stories[0]!.playedAt], ['The long winter', true, at]);
    set({ archived: true }); set({ archived: true }); assert.deepEqual([home(e).stories[0]!.archived, home(e).resume], [true, null], 'what is put away is not offered to go on with');
    assert.ok(e.view(), 'and can still be opened'); set({ archived: false }); assert.equal(home(e).resume!.story, e.story);
    assert.deepEqual([set({ title: 'Mine' }, BLAIR).kind, home(e, BLAIR).stories.length], ['not-found', 0]);
    // Another member: their own pin; the title and the trash are not theirs.
    const db = new DatabaseSync(e.file); db.prepare("INSERT INTO story_members (story_id, account_id, role) VALUES (?, ?, 'player')").run(e.story, BLAIR); db.close();
    assert.equal(set({ pinned: false }, BLAIR).kind, 'ok'); assert.deepEqual([home(e).stories[0]!.pinned, home(e, BLAIR).stories[0]!.pinned], [true, false]);
    for (const x of [{ title: 'Mine' }, { trashed: true }]) assert.equal(set(x, BLAIR).kind, 'refused'); assert.equal(e.view().story.title, 'The long winter');
});

test('in the trash a story is there for nobody and nothing runs in it; put back, all of it is as it was, and its work goes on', async () => {
    const e = kitchen(); await e.turn('I wait.'); const was = e.view(), set = (x: object) => changeStory(e.ctx(), e.p, e.story, x);
    assert.equal(set({ trashed: true }).kind, 'ok'); assert.equal(set({ trashed: true }).kind, 'ok');
    assert.deepEqual([readStory(e.ctx(), e.p, e.story), viewStory(e.ctx(), e.p, e.story), sendTurn(e.ctx(), e.p, e.story, { commandId: id(), expectedHead: was.head, text: 'Hello?' }).kind], [null, null, 'not-found']);
    const h = home(e); assert.deepEqual([h.stories.length, h.resume, h.trash.map(t => [t.title, t.turns, t.branches, t.world])], [0, null, [['Kitchen', 1, 1, null]]]);
    assert.equal(await workOnce(e.p, 'w', { leaseMs: 60_000, handlers }), 'idle', 'its waiting work stays where it is'); assert.match((set({ title: 'X' }) as { reason: string }).reason, /in the trash/);
    set({ trashed: false }); assert.deepEqual(e.view(), was); assert.ok((await e.work()).includes('completed'));
});

test('not while a reply is written or time is skipped', () => {
    const e = kitchen(), set = () => changeStory(e.ctx(), e.p, e.story, { trashed: true });
    assert.equal(startSkip(e.ctx(), e.p, e.story, { ...e.cmd(), until: 600 }).kind, 'ok'); assert.match((set() as { reason: string }).reason, /being skipped/);
    const f = kitchen(); sendTurn(f.ctx(), f.p, f.story, { ...f.cmd(), text: 'I wait.' }); assert.match((changeStory(f.ctx(), f.p, f.story, { trashed: true }) as { reason: string }).reason, /being written/);
});

test('deleted for good: only from the trash and with its title; every row of it goes, nothing of another story', async () => {
    const e = kitchen(); await e.turn('I wait.'); await e.work(); const b = more(e, 'Pier');
    saveNote(e.ctx(), e.p, e.story, id(), { rev: 0, text: 'Mine.', tags: [], who: [], line: null, remind: null, pinned: false, done: false });
    assert.equal(forkStory(e.ctx(), e.p, e.story, { ...e.cmd(), atSeq: 2, makeCurrent: true }, e.publish).kind, 'forked'); await e.turn('I leave.');
    const w = createWorld(e.ctx(), e.p, 'Bayside'); assert.equal(setWorld(e.ctx(), e.p, e.story, { worldId: w.id, mode: 'shared', writer: 'Kitchen', from: 'now' }).kind, 'ok');
    e.run(op('city.event', { text: 'The lighthouse is lit again', place: 'Gallery' })); await e.work(); const told = worldAt(e.ctx(), e.p, w.id)!;
    const kept = JSON.stringify(viewStory(e.ctx(), e.p, b)), del = (t: string) => deleteStory(e.ctx(), e.p, e.story, t);
    assert.equal(del('Kitchen').kind, 'refused'); changeStory(e.ctx(), e.p, e.story, { trashed: true }); assert.equal(home(e).trash[0]!.world, 'Bayside');
    assert.equal(del('kitchen').kind, 'refused'); assert.ok(file(e).story.events.length > 0, 'a copy can still be saved'); assert.equal(del('Kitchen').kind, 'ok'); assert.equal(del('Kitchen').kind, 'not-found');
    const db = new DatabaseSync(e.file, { readOnly: true });
    for (const { name } of db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all() as Array<{ name: string }>) {
        if (name === 'model_calls' || name === 'world_log') continue; // what it cost, and what it told the world, stay
        assert.equal(db.prepare(`SELECT * FROM "${name}"`).all().filter(r => JSON.stringify(r).includes(e.story)).length, 0, name);
    }
    for (const t of ['events', 'commands', 'jobs', 'derivations', 'snapshots']) assert.equal((db.prepare(`SELECT COUNT(*) AS n FROM ${t} WHERE branch_id NOT IN (SELECT id FROM branches)`).get() as { n: number }).n, 0, t);
    assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), []); db.close();
    assert.equal(JSON.stringify(viewStory(e.ctx(), e.p, b)), kept); assert.deepEqual(worldAt(e.ctx(), e.p, w.id), told);
});

test('9.9B: what bringing a file back would do is said first and nothing is written; the original stays as it is', async () => {
    const e = setup({ narrate: { text: 'Robin hands Sam the mug.' }, extract: read() }); await e.turn('I wait.');
    const f = file(e), n = home(e).stories.length, was = JSON.stringify(e.view()), ask = (x: unknown) => checkFile(e.ctx(), e.p, x), got = ask(f);
    assert.ok(got.kind === 'ok'); assert.deepEqual([got.check.title, got.check.turns, got.check.branches, got.check.same, got.check.unknown], ['Kitchen', 1, 1, [{ id: e.story, title: 'Kitchen', how: 'original', trashed: false }], []]);
    assert.deepEqual([home(e).stories.length, JSON.stringify(e.view())], [n, was]);
    const r = importStory(e.ctx(), e.p, f, null); assert.ok(r.kind === 'ok'); const again = ask(f); assert.ok(again.kind === 'ok');
    assert.deepEqual(again.check.same.map(s => s.how).sort(), ['original', 'restored']); assert.equal(JSON.stringify(e.view()), was);
    // Parts this build does not know are named, not hidden; a file that is not whole is refused.
    const odd = structuredClone(f); odd.story.photographs = ['kitchen.png']; odd.check.sum = e.p.archive.digest(canonical(odd.story)); const o = ask(odd);
    assert.ok(o.kind === 'ok'); assert.deepEqual(o.check.unknown, ['photographs']); odd.story.title = 'Other'; assert.equal(ask(odd).kind, 'refused');
    const theirs = checkFile(e.ctx(BLAIR), e.p, f); assert.ok(theirs.kind === 'ok'); assert.deepEqual(theirs.check.same, [], 'nobody is told of another account\'s stories');
});

test('the trash deletes nothing by itself until its owner says after how long; then counted from that choice, and only theirs', async () => {
    const e = setup({}), day = 86_400_000, make = (who = ALEX, title = 'Old') => { const s = createStory(e.ctx(who), e.p, { title, createKey: null, template: 'blank' }).id; assert.equal(changeStory(e.ctx(who), e.p, s, { trashed: true }).kind, 'ok'); return s; };
    const old = make(), theirs = make(BLAIR), bin = (who = ALEX) => readHome(e.ctx(who), e.p).trash.map(t => t.id);
    e.clock.advance(400 * day); assert.equal(emptyTrash(e.p), 0); assert.deepEqual(bin(), [old]); assert.equal(readHome(e.ctx(), e.p).trash[0]!.goes, null);
    savePreferences(e.ctx(), e.p, { trashDays: 30 }); const goes = new Date(e.clock.now().getTime() + 30 * day).toISOString(); assert.deepEqual([readHome(e.ctx(), e.p).trashDays, readHome(e.ctx(), e.p).trash[0]!.goes], [30, goes]);
    assert.equal(emptyTrash(e.p), 0, 'not at once'); e.clock.advance(29 * day); savePreferences(e.ctx(), e.p, { trashDays: 30 }); const young = make(); assert.equal(emptyTrash(e.p), 0);
    e.clock.advance(day); assert.equal(emptyTrash(e.p), 1); assert.deepEqual([bin(), bin(BLAIR)], [[young], [theirs]]);
    savePreferences(e.ctx(), e.p, { trashDays: null }); e.clock.advance(400 * day); assert.equal(emptyTrash(e.p), 0); assert.deepEqual(bin(), [young]);
    savePreferences(e.ctx(), e.p, { trashDays: 1 }); e.clock.advance(2 * day); changeStory(e.ctx(), e.p, young, { trashed: false }); assert.equal(emptyTrash(e.p), 0, 'put back: it stays'); assert.equal(readHome(e.ctx(), e.p).stories.some(s => s.id === young), true);
    const last = make(); e.clock.advance(2 * day); assert.equal(e.store.accounts.change(ALEX, { disabled: true }), 'last-admin');
    assert.equal(e.store.accounts.change(BLAIR, { admin: true }), 'ok');
    assert.equal(e.store.accounts.change(ALEX, { disabled: true }), 'ok');
    assert.equal(emptyTrash(e.p), 0, 'a closed account loses nothing'); assert.ok(e.p.stories.listFor(ALEX).some(s => s.id === last));
});
