// P04.1-P04.4 on real SQLite files: versioned lines, command receipts and the outbox, checkpoints and forks,
// leases and fencing, and crashes at every boundary. All data here is made up.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';
import {
    createStory, deleteLine, editLine, forkStory, importLines, restoreRevision, sendTurn, stateAt, undoEvent, correctEvent,
    viewStory, worldCommand, workOnce, turnJobs, headText, LeaseLost, worldView, type Ports, type Handler,
} from '@cn2/application';
import { REDUCER_VERSION, canonical } from '@cn2/core';
import { openStore, portsOf, MIGRATIONS, type Store } from '@cn2/persistence';
import { fakeClock, seqIds, testContext } from '@cn2/testkit';

const file = () => join(mkdtempSync(join(tmpdir(), 'cn2-hist-')), 'continuum.sqlite');
const ALEX = '00000000-0000-4000-8000-0000000000a1';
const publish = () => () => {};

function setup(f = file()) {
    const store = openStore(f);
    const clock = fakeClock('2026-06-01T09:00:00.000Z');
    store.migrate(clock.now());
    if (!store.accounts.byId(ALEX)) store.accounts.create({ id: ALEX, name: 'Alex', passwordHash: 'x', authEpoch: 1, disabled: false, createdAt: clock.now().toISOString() });
    const p = portsOf(store, { next: () => crypto.randomUUID() }, clock);
    const ctx = () => testContext(ALEX, clock);
    return { store, clock, p, ctx, file: f };
}
type Env = ReturnType<typeof setup>;
const head = (e: Env, storyId: string) => { const b = e.p.history.currentBranch(storyId); return headText(b.head, b.id); };
/** A whole turn without a provider: begin, one token, commit. */
function turn(e: Env, storyId: string, said: string, reply: string, commandId = crypto.randomUUID()) {
    const r = sendTurn(e.ctx(), e.p, storyId, { commandId, expectedHead: head(e, storyId), text: said });
    assert.equal(r.kind, 'accepted');
    if (r.kind !== 'accepted') throw new Error();
    e.p.turns.token(storyId, r.attemptId, reply);
    const done = e.p.turns.commit(storyId, r.attemptId, { event: crypto.randomUUID(), player: crypto.randomUUID(), playerRevision: crypto.randomUUID(), reply: crypto.randomUUID(), replyRevision: crypto.randomUUID() }, e.clock.now().toISOString(), turnJobs(r.attemptId));
    assert.equal(done.type, 'committed');
    return r.attemptId;
}
const count = (f: string, sql: string) => { const db = new DatabaseSync(f, { readOnly: true }); try { return Number((db.prepare(sql).get() as { n: number }).n); } finally { db.close(); } };
const digest = (s: unknown) => canonical(s);

// ---- P04.1: versioned records, immutable revisions, owner constraints -----------------------------------------

test('P04.1 equal text survives an edit, a restore, a deletion and its undo, as distinct revisions of one line', () => {
    const e = setup();
    const s = createStory(e.ctx(), e.p, { title: 'Kitchen', createKey: null, template: 'blank' });
    turn(e, s.id, 'Hello.', 'The kettle clicks off.');
    const v1 = viewStory(e.ctx(), e.p, s.id)!;
    const reply = v1.messages.find(m => m.role === 'reply')!;
    const first = reply.revision!;

    // The same words again: a new revision, not a no-op and not a merge.
    const same = editLine(e.ctx(), e.p, s.id, reply.id, { commandId: crypto.randomUUID(), expectedHead: v1.head, text: 'The kettle clicks off.' }, publish);
    assert.equal(same.kind, 'committed');
    const changed = editLine(e.ctx(), e.p, s.id, reply.id, { commandId: crypto.randomUUID(), expectedHead: head(e, s.id), text: 'The kettle sings.' }, publish);
    assert.equal(changed.kind, 'committed');
    assert.equal(viewStory(e.ctx(), e.p, s.id)!.messages.find(m => m.id === reply.id)!.text, 'The kettle sings.');
    const restored = restoreRevision(e.ctx(), e.p, s.id, reply.id, { commandId: crypto.randomUUID(), expectedHead: head(e, s.id), revision: first }, publish);
    assert.equal(restored.kind, 'committed');
    const revs = e.p.history.revisionsOf(reply.id);
    assert.deepEqual(revs.map(r => [r.text, r.source]), [
        ['The kettle clicks off.', 'generated'], ['The kettle clicks off.', 'edited'], ['The kettle sings.', 'edited'], ['The kettle clicks off.', 'restored'],
    ]);
    assert.equal(new Set(revs.map(r => r.id)).size, 4);
    assert.deepEqual(revs.slice(1).map(r => r.parentId), revs.slice(0, 3).map(r => r.id), 'each revision names the one it replaced');

    // Delete, then undo the delete: the same line and text come back; nothing was destroyed.
    const del = deleteLine(e.ctx(), e.p, s.id, reply.id, { commandId: crypto.randomUUID(), expectedHead: head(e, s.id) }, publish);
    assert.equal(del.kind, 'committed');
    assert.equal(viewStory(e.ctx(), e.p, s.id)!.messages.some(m => m.id === reply.id), false);
    assert.equal(e.p.history.revisionsOf(reply.id).length, 4, 'a deleted line keeps its revisions');
    if (del.kind !== 'committed') throw new Error();
    assert.equal(undoEvent(e.ctx(), e.p, s.id, { commandId: crypto.randomUUID(), expectedHead: head(e, s.id), seq: del.head }, publish).kind, 'committed');
    const back = viewStory(e.ctx(), e.p, s.id)!.messages.find(m => m.id === reply.id)!;
    assert.equal(back.text, 'The kettle clicks off.');
    assert.equal(back.revisions, 4);
    e.store.close();
});

test('P04.1 a reimport matches lines by source id, never by text: equal lines stay distinct, nothing doubles', () => {
    const e = setup();
    const s = createStory(e.ctx(), e.p, { title: 'Imported', createKey: null, template: 'blank' });
    const lines = [
        { sourceId: 'L1', role: 'player' as const, text: 'Wait.' },
        { sourceId: 'L2', role: 'reply' as const, text: 'Robin waits.' },
        { sourceId: 'L3', role: 'player' as const, text: 'Wait.' }, // the same words as L1, on purpose
    ];
    const a = importLines(e.ctx(), e.p, s.id, { commandId: crypto.randomUUID(), expectedHead: head(e, s.id), namespace: 'bundle:test', lines }, publish);
    assert.equal(a.kind, 'committed'); assert.equal(a.imported, 3);
    const view = viewStory(e.ctx(), e.p, s.id)!;
    assert.deepEqual(view.messages.map(m => m.text), ['Wait.', 'Robin waits.', 'Wait.']);
    assert.equal(new Set(view.messages.map(m => m.id)).size, 3);

    // Edit one of the equal lines, then import the same bundle again (and one new line).
    const l3 = e.p.history.mapped(s.id, 'bundle:test', 'L3')!;
    editLine(e.ctx(), e.p, s.id, l3, { commandId: crypto.randomUUID(), expectedHead: head(e, s.id), text: 'Wait, please.' }, publish);
    const b = importLines(e.ctx(), e.p, s.id, { commandId: crypto.randomUUID(), expectedHead: head(e, s.id), namespace: 'bundle:test', lines: [...lines, { sourceId: 'L4', role: 'reply', text: 'Robin waits.' }] }, publish);
    assert.equal(b.kind, 'committed'); assert.equal(b.imported, 1);
    assert.deepEqual(viewStory(e.ctx(), e.p, s.id)!.messages.map(m => m.text), ['Wait.', 'Robin waits.', 'Wait, please.', 'Robin waits.']);
    const c = importLines(e.ctx(), e.p, s.id, { commandId: crypto.randomUUID(), expectedHead: head(e, s.id), namespace: 'bundle:test', lines }, publish);
    assert.equal(c.imported, 0);
    assert.equal(viewStory(e.ctx(), e.p, s.id)!.messages.length, 4);
    e.store.close();
});

test('P04.1 events and revisions cannot be changed or deleted, and rows cannot cross stories', () => {
    const e = setup();
    const a = createStory(e.ctx(), e.p, { title: 'A', createKey: null, template: 'blank' });
    const b = createStory(e.ctx(), e.p, { title: 'B', createKey: null, template: 'blank' });
    turn(e, a.id, 'Hi.', 'Hello.');
    const db = new DatabaseSync(e.file);
    db.exec('PRAGMA foreign_keys = ON');
    assert.throws(() => db.exec("UPDATE events SET body = '{}'"), /immutable/);
    assert.throws(() => db.exec('DELETE FROM events'), /never deleted/);
    assert.throws(() => db.exec("UPDATE revisions SET text = 'changed'"), /immutable/);
    const occ = String((db.prepare('SELECT id FROM occurrences LIMIT 1').get() as { id: string }).id);
    const bBranch = e.p.history.currentBranch(b.id);
    db.close();
    // A revision for story A's line, committed on story B's branch, is refused and leaves nothing behind.
    const before = count(e.file, 'SELECT COUNT(*) AS n FROM revisions');
    assert.throws(() => e.p.history.commit({ branchId: bBranch.id, expectedHead: 0, eventId: crypto.randomUUID(), actorId: ALEX, now: e.clock.now().toISOString(), command: null,
        body: { type: 'revision.added', occurrence: occ, revision: 'r-x' }, revisions: [{ id: 'r-x', occurrence: occ, text: 'x', source: 'edited', parentId: null }] }), /same story/);
    assert.equal(count(e.file, 'SELECT COUNT(*) AS n FROM revisions'), before);
    assert.equal(e.p.history.currentBranch(b.id).head, 0);
    // The reducer refuses an edit or deletion of a line that is not in the branch.
    assert.equal(deleteLine(e.ctx(), e.p, b.id, occ, { commandId: crypto.randomUUID(), expectedHead: head(e, b.id) }, publish).kind, 'refused');
    e.store.close();
});

test('P04.1 a schema-3 database moves to history with its lines, ids, head and receipts intact, after a checked backup', () => {
    const f = file();
    const old = openStore(f, MIGRATIONS.slice(0, 3));
    old.migrate(new Date('2026-05-01T00:00:00Z'));
    old.close();
    const db = new DatabaseSync(f);
    const story = '00000000-0000-4000-8000-0000000005a1';
    db.exec(`INSERT INTO accounts (id, name, password_hash, created_at) VALUES ('${ALEX}', 'Alex', 'x', '2026-05-01T00:00:00Z');
INSERT INTO stories (id, owner_id, title, created_at) VALUES ('${story}', '${ALEX}', 'Old', '2026-05-01T00:00:00Z');
INSERT INTO story_members VALUES ('${story}', '${ALEX}', 'owner');
INSERT INTO attempts (id, story_id, command_id, base_head, player_text, text, status, created_at) VALUES ('at1', '${story}', 'cmd-1', 'm0', 'Hi.', 'Hello.', 'committed', '2026-05-01T00:00:01Z');
INSERT INTO attempts (id, story_id, command_id, base_head, player_text, text, status, created_at) VALUES ('at2', '${story}', 'cmd-2', 'm2', 'Again.', 'Hello.', 'committed', '2026-05-01T00:00:02Z');
INSERT INTO messages VALUES ('${story}', 1, 'msg-1', 'player', 'Hi.', 'at1', '2026-05-01T00:00:01Z');
INSERT INTO messages VALUES ('${story}', 2, 'msg-2', 'reply', 'Hello.', 'at1', '2026-05-01T00:00:01Z');
INSERT INTO messages VALUES ('${story}', 3, 'msg-3', 'player', 'Again.', 'at2', '2026-05-01T00:00:02Z');
INSERT INTO messages VALUES ('${story}', 4, 'msg-4', 'reply', 'Hello.', 'at2', '2026-05-01T00:00:02Z');
INSERT INTO story_events VALUES ('${story}', 9, 'committed', '{}', 'at2');
INSERT INTO story_heads VALUES ('${story}', 4, 9);`);
    db.close();

    const s = openStore(f);
    const backup = join(mkdtempSync(join(tmpdir(), 'cn2-bak-')), 'pre.sqlite');
    s.backup(backup);
    assert.equal(count(backup, 'SELECT COUNT(*) AS n FROM messages'), 4, 'the backup is the old schema, whole');
    assert.deepEqual(s.migrate(new Date('2026-06-01T00:00:00Z')), [4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24],
        'the full sequence from schema 3 through party collection and publication');
    assert.equal(s.parties.get(story), null, 'migration cannot turn an existing story into a party');
    assert.deepEqual(s.parties.feed(story, ALEX, '', 0), [], 'migration creates no deliveries');
    assert.equal(s.admins.isAdmin(ALEX), true, 'the first account of an older installation becomes its administrator');
    const clock = fakeClock('2026-06-01T09:00:00.000Z');
    const p = portsOf(s, seqIds(), clock);
    const ctx = testContext(ALEX, clock);
    const v = viewStory(ctx, p, story)!;
    assert.deepEqual(v.messages.map(m => [m.id, m.role, m.text]), [['msg-1', 'player', 'Hi.'], ['msg-2', 'reply', 'Hello.'], ['msg-3', 'player', 'Again.'], ['msg-4', 'reply', 'Hello.']]);
    assert.equal(v.head, `s2@${v.branch.id}`);
    assert.equal(v.lastEventId, 9, 'delivery numbering continues, so open pages never see an id twice');
    const again = sendTurn(ctx, p, story, { commandId: 'cmd-2', expectedHead: 's2', text: 'Again.' });
    assert.deepEqual(again, { kind: 'accepted', attemptId: 'at2', duplicate: true, event: null, status: 'committed', reason: null }, 'an old turn command is still recognised');
    s.close();
});

// ---- P04.2: expected head, receipts, outbox ---------------------------------------------------------------------

test('P04.2 two matching requests yield one committed result; the same key with a different body is a conflict', () => {
    const e = setup();
    const s = createStory(e.ctx(), e.p, { title: 'Mug', createKey: null, template: 'mug' });
    const v = viewStory(e.ctx(), e.p, s.id)!;
    const mug = v.world.entities.find(x => x.name === 'mug')!, sam = v.world.entities.find(x => x.name === 'Sam')!;
    const cmd = { commandId: crypto.randomUUID(), expectedHead: v.head, op: 'transfer' as const, item: mug.id, to: sam.id };
    const one = worldCommand(e.ctx(), e.p, s.id, cmd, publish);
    const two = worldCommand(e.ctx(), e.p, s.id, cmd, publish);
    assert.deepEqual(one, { kind: 'committed', head: 2, duplicate: false, branchId: v.branch.id });
    assert.deepEqual(two, { kind: 'committed', head: 2, duplicate: true, branchId: v.branch.id });
    assert.equal(e.p.history.currentBranch(s.id).head, 2);
    assert.deepEqual(worldCommand(e.ctx(), e.p, s.id, { ...cmd, to: null }, publish), { kind: 'conflict' });
    // A fresh command against the old head is stale and changes nothing.
    assert.deepEqual(worldCommand(e.ctx(), e.p, s.id, { ...cmd, commandId: crypto.randomUUID() }, publish), { kind: 'stale', head: 2, branchId: v.branch.id });
    assert.equal(count(e.file, 'SELECT COUNT(*) AS n FROM commands'), 1);
    e.store.close();
});

test('P04.2 two connections racing on one head: exactly one commits, the other is told the new head', () => {
    const e = setup();
    const s = createStory(e.ctx(), e.p, { title: 'Race', createKey: null, template: 'mug' });
    const other = openStore(e.file);
    const p2 = portsOf(other, { next: () => crypto.randomUUID() }, e.clock);
    const h = head(e, s.id);
    const results = [e.p, p2].map(p => worldCommand(e.ctx(), p, s.id, { commandId: crypto.randomUUID(), expectedHead: h, op: 'advance', minutes: 5 }, publish));
    assert.deepEqual(results.map(r => r.kind).sort(), ['committed', 'stale']);
    assert.equal(worldView(stateAt(e.p, e.p.history.currentBranch(s.id).id)).minute, 5);
    other.close(); e.store.close();
});

test('P04.2 a turn and its background job commit together, or neither does (the outbox)', () => {
    const e = setup();
    const s = createStory(e.ctx(), e.p, { title: 'Outbox', createKey: null, template: 'blank' });
    const attempt = turn(e, s.id, 'Hi.', 'Hello.');
    assert.equal(e.p.jobs.get(`turn-note:${attempt}`)?.state, 'queued');
    // Make the job insert fail: the whole turn commit rolls back (no event, lines, receipt or job).
    const db = new DatabaseSync(e.file);
    db.exec("CREATE TRIGGER fail_jobs BEFORE INSERT ON jobs BEGIN SELECT RAISE(ABORT, 'injected'); END");
    const r = sendTurn(e.ctx(), e.p, s.id, { commandId: crypto.randomUUID(), expectedHead: head(e, s.id), text: 'Again.' });
    if (r.kind !== 'accepted') throw new Error(r.kind);
    const counts = () => ['events', 'occurrences', 'revisions', 'jobs'].map(t => count(e.file, `SELECT COUNT(*) AS n FROM ${t}`));
    const before = counts();
    assert.throws(() => e.p.turns.commit(s.id, r.attemptId, { event: 'e', player: 'p', playerRevision: 'pr', reply: 'r', replyRevision: 'rr' }, e.clock.now().toISOString(), turnJobs(r.attemptId)), /injected/);
    assert.deepEqual(counts(), before);
    assert.equal(e.p.history.currentBranch(s.id).head, 1);
    assert.equal(e.p.turns.running(s.id)?.attemptId, r.attemptId, 'the attempt is still running, to be committed or discarded');
    db.exec('DROP TRIGGER fail_jobs'); db.close();
    e.p.turns.commit(s.id, r.attemptId, { event: 'e', player: 'p', playerRevision: 'pr', reply: 'r', replyRevision: 'rr' }, e.clock.now().toISOString(), turnJobs(r.attemptId));
    assert.equal(e.p.history.currentBranch(s.id).head, 2);
    assert.equal(e.p.jobs.get(`turn-note:${r.attemptId}`)?.state, 'queued');
    e.store.close();
});

// ---- P04.3: checkpoints, forks, corrections ---------------------------------------------------------------------

function rng(seed: number) { return () => { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
/** A random but valid history: transfers, time, turns, edits, deletions, undos (of anything, including undos) and corrections. */
function randomHistory(e: Env, storyId: string, n: number, seed: number) {
    const r = rng(seed);
    const pick = <T>(xs: readonly T[]) => xs[Math.floor(r() * xs.length)]!;
    let refused = 0;
    while (e.p.history.currentBranch(storyId).head < n) {
        const b = e.p.history.currentBranch(storyId);
        const st = stateAt(e.p, b.id, undefined, 'cold');
        const h = headText(b.head, b.id);
        const c = () => ({ commandId: crypto.randomUUID(), expectedHead: h });
        const ents = worldView(st).entities;
        const actors = ents.filter(x => x.kind === 'actor').map(x => x.id);
        const items = ents.filter(x => x.kind === 'item').map(x => x.id);
        const x = r();
        let res;
        if (x < 0.25 && items.length) res = worldCommand(e.ctx(), e.p, storyId, { ...c(), op: 'transfer', item: pick(items), to: r() < 0.2 ? null : pick(actors) }, publish);
        else if (x < 0.4) res = worldCommand(e.ctx(), e.p, storyId, { ...c(), op: 'advance', minutes: 1 + Math.floor(r() * 90) }, publish);
        else if (x < 0.55) { turn(e, storyId, `Say ${b.head}`, `Reply ${b.head}`); continue; }
        else if (x < 0.65 && st.lines.length) res = editLine(e.ctx(), e.p, storyId, pick(st.lines).occurrence, { ...c(), text: r() < 0.5 ? 'Same words.' : `Edit ${b.head}` }, publish);
        else if (x < 0.72 && st.lines.length) res = deleteLine(e.ctx(), e.p, storyId, pick(st.lines).occurrence, c(), publish);
        else if (x < 0.88 && b.head > 1) res = undoEvent(e.ctx(), e.p, storyId, { ...c(), seq: 1 + Math.floor(r() * b.head) }, publish);
        else if (b.head > 1) {
            const worlds = e.p.history.events(b.id).filter(ev => ev.body.type === 'world' || ev.body.type === 'module');
            if (!worlds.length) continue;
            res = correctEvent(e.ctx(), e.p, storyId, { ...c(), seq: pick(worlds).seq, ops: [{ kind: 'clock.advance', schema: 1, payload: { minutes: 1 + Math.floor(r() * 30) } }] }, publish);
        } else continue;
        if (res.kind === 'refused') refused++;
        else assert.equal(res.kind, 'committed', JSON.stringify(res));
        if (r() < 0.15) e.p.history.saveSnapshot(e.p.history.currentBranch(storyId).id, stateAt(e.p, b.id, undefined, 'cold'), REDUCER_VERSION);
    }
    return refused;
}

test('P04.3 cold replay, checkpoint rebuild and branch replay agree at every boundary of a random history', () => {
    for (const seed of [1, 2, 3]) {
        const e = setup();
        const s = createStory(e.ctx(), e.p, { title: `Random ${seed}`, createKey: null, template: 'mug' });
        randomHistory(e, s.id, 120, seed);
        const main = e.p.history.currentBranch(s.id);
        const snaps = count(e.file, 'SELECT COUNT(*) AS n FROM snapshots');
        assert.ok(snaps >= 5, `checkpoints were taken (${snaps})`);
        const mainStates = new Map<number, string>();
        for (let k = 0; k <= main.head; k++) {
            const cold = digest(stateAt(e.p, main.id, k, 'cold'));
            assert.equal(digest(stateAt(e.p, main.id, k)), cold, `seed ${seed}: warm and cold differ at ${k}`);
            mainStates.set(k, cold);
        }
        // Forks at several points, each continued differently; then a fork of a fork.
        for (const at of [0, 1, 37, 60, main.head]) {
            e.p.history.setCurrent(s.id, main.id);
            const f = forkStory(e.ctx(), e.p, s.id, { commandId: crypto.randomUUID(), expectedHead: head(e, s.id), atSeq: at, makeCurrent: true }, publish);
            if (f.kind !== 'forked') throw new Error(f.kind);
            for (let k = 0; k <= at; k++) assert.equal(digest(stateAt(e.p, f.branchId, k)), mainStates.get(k), `fork at ${at} differs from its parent at ${k}`);
            randomHistory(e, s.id, at + 25, seed * 100 + at);
            // The fork's history is the parent's events up to the fork point, then only its own.
            const parentIds = new Map(e.p.history.events(main.id).map(ev => [ev.seq, ev.id]));
            const forkEvents = e.p.history.events(f.branchId);
            assert.deepEqual(forkEvents.map(ev => ev.seq), Array.from({ length: at + 25 }, (_, i) => i + 1));
            for (const ev of forkEvents) {
                if (ev.seq <= at) assert.equal(ev.id, parentIds.get(ev.seq), `fork at ${at}: seq ${ev.seq} is not the parent's`);
                else assert.ok(![...parentIds.values()].includes(ev.id), `fork at ${at}: seq ${ev.seq} came from the parent`);
            }
            for (let k = 0; k <= at + 25; k++) assert.equal(digest(stateAt(e.p, f.branchId, k)), digest(stateAt(e.p, f.branchId, k, 'cold')), `fork at ${at}: warm and cold differ at ${k}`);
            if (at === 37) {
                const g = forkStory(e.ctx(), e.p, s.id, { commandId: crypto.randomUUID(), expectedHead: head(e, s.id), atSeq: 50, makeCurrent: true }, publish);
                if (g.kind !== 'forked') throw new Error();
                for (let k = 0; k <= 50; k++) assert.equal(digest(stateAt(e.p, g.branchId, k)), digest(stateAt(e.p, f.branchId, k, 'cold')));
                randomHistory(e, s.id, 70, 777);
                assert.equal(digest(stateAt(e.p, g.branchId)), digest(stateAt(e.p, g.branchId, undefined, 'cold')));
            }
        }
        // The parent never changed.
        assert.equal(e.p.history.branch(main.id)!.head, main.head);
        for (let k = 0; k <= main.head; k++) assert.equal(digest(stateAt(e.p, main.id, k)), mainStates.get(k));
        e.store.close();
    }
});

test('P04.3 a damaged checkpoint is ignored, and an undo that reaches behind a checkpoint is rebuilt from earlier', () => {
    const e = setup();
    const s = createStory(e.ctx(), e.p, { title: 'Damage', createKey: null, template: 'mug' });
    const b = e.p.history.currentBranch(s.id);
    for (let i = 0; i < 5; i++) worldCommand(e.ctx(), e.p, s.id, { commandId: crypto.randomUUID(), expectedHead: head(e, s.id), op: 'advance', minutes: 10 }, publish);
    e.p.history.saveSnapshot(b.id, stateAt(e.p, b.id, undefined, 'cold'), REDUCER_VERSION);
    const db = new DatabaseSync(e.file);
    db.exec(`UPDATE snapshots SET payload = replace(payload, '"minute":50', '"minute":999')`);
    db.close();
    assert.equal(worldView(stateAt(e.p, b.id)).minute, 50, 'the tampered checkpoint failed its digest and was skipped');
    // Undo the second advance (seq 3), which is before the checkpoint at 6.
    undoEvent(e.ctx(), e.p, s.id, { commandId: crypto.randomUUID(), expectedHead: head(e, s.id), seq: 3 }, publish);
    assert.equal(worldView(stateAt(e.p, b.id)).minute, 40);
    assert.equal(digest(stateAt(e.p, b.id)), digest(stateAt(e.p, b.id, undefined, 'cold')));
    e.store.close();
});

// ---- P04.4: leases, fencing, cancellation, unknown outcomes ------------------------------------------------------

test('P04.4 an expired lease is fenced: the old worker cannot finish, the new one writes the result once', async () => {
    const e = setup();
    const s = createStory(e.ctx(), e.p, { title: 'Jobs', createKey: null, template: 'blank' });
    const attempt = turn(e, s.id, 'Hi.', 'Hello there.');
    const a = e.p.jobs.claim('worker-a', e.clock.now(), 1000, ['turn-note'])!;
    assert.equal(a.fence, 1);
    e.clock.advance(1500);
    assert.deepEqual(e.p.jobs.expire(e.clock.now(), ['turn-note']), { requeued: 1, unknown: 0 });
    const b = e.p.jobs.claim('worker-b', e.clock.now(), 1000, ['turn-note'])!;
    assert.equal(b.fence, 3);
    // Worker A wakes up while B holds the job: its writes are refused and B's lease is untouched.
    const branchId = e.p.history.currentBranch(s.id).id;
    assert.equal(e.p.jobs.finish(a, 'completed', null, { workKey: `turn-note:${attempt}`, kind: 'turn-note', branchId, ofSeq: 1, text: 'stale write', sourceRevision: null }), false);
    assert.equal(e.p.jobs.renew(a, e.clock.now(), 1000), false);
    assert.equal(e.p.jobs.get(`turn-note:${attempt}`)?.state, 'running');
    assert.equal(e.p.jobs.derivations(branchId).length, 0);
    // B's lease runs out too and the job is handed to the worker loop, which finishes it.
    e.clock.advance(1500);
    assert.equal(await workOnce(e.p, 'worker-c', { leaseMs: 1000 }), 'completed');
    assert.equal(e.p.jobs.finish(b, 'completed', null, null), false);
    const notes = e.p.jobs.derivations(e.p.history.currentBranch(s.id).id);
    assert.deepEqual(notes.map(n => n.text), ['Turn at 1: Hello there.']);
    assert.equal(e.p.jobs.get(`turn-note:${attempt}`)?.state, 'completed');
    assert.equal(await workOnce(e.p, 'worker-b', { leaseMs: 1000 }), 'idle');
    e.store.close();
});

test('P04.4 work that may have been billed is never run again by itself: an expired lease makes it unknown until the owner decides', async () => {
    const e = setup();
    const s = createStory(e.ctx(), e.p, { title: 'Billed', createKey: null, template: 'blank' });
    e.p.history.commit({ branchId: e.p.history.currentBranch(s.id).id, expectedHead: 0, eventId: crypto.randomUUID(), actorId: ALEX, now: e.clock.now().toISOString(), command: null,
        body: { type: 'world', ops: [{ op: 'clock.advance', minutes: 1 }] }, jobs: [{ workKey: 'paid:1', kind: 'paid', payload: {} }] });
    let calls = 0;
    const handlers: Record<string, Handler> = { paid: async () => { calls++; throw new Error('provider timed out after sending'); } };
    const lease = e.p.jobs.claim('w', e.clock.now(), 1000, ['paid'])!;
    void lease; // the worker "dies" holding it
    e.clock.advance(2000);
    assert.deepEqual(e.p.jobs.expire(e.clock.now(), ['turn-note']), { requeued: 0, unknown: 1 });
    assert.equal(await workOnce(e.p, 'w2', { leaseMs: 1000, handlers }), 'idle', 'an unknown job is not claimed');
    assert.equal(calls, 0);
    assert.equal(e.p.jobs.resolve('paid:1', 'retry'), true);
    assert.equal(await workOnce(e.p, 'w2', { leaseMs: 1000, handlers }), 'failed');
    assert.equal(calls, 1);
    assert.equal(e.p.jobs.get('paid:1')?.state, 'failed');
    e.store.close();
});

test('P04.4 cancelling a running job stops its heartbeat and refuses its result; an undone turn gets no note', async () => {
    const e = setup();
    const s = createStory(e.ctx(), e.p, { title: 'Cancel', createKey: null, template: 'blank' });
    const attempt = turn(e, s.id, 'Hi.', 'Hello.');
    let beat: () => void = () => {};
    let started!: () => void;
    const running = new Promise<void>(r => { started = r; });
    let release!: () => void;
    const gate = new Promise<void>(r => { release = r; });
    const handlers: Record<string, Handler> = { 'turn-note': async (_p, job, heartbeat) => { beat = heartbeat; started(); await gate; heartbeat(); return { derivation: { workKey: job.workKey, kind: 'turn-note', branchId: job.branchId!, ofSeq: 1, sourceRevision: null, text: 'should not be kept' } }; } };
    const work = workOnce(e.p, 'w', { leaseMs: 10_000, handlers });
    assert.equal(await Promise.race([running.then(() => 'started'), work]), 'started', 'the note job was claimed');
    assert.equal(e.p.jobs.cancel(`turn-note:${attempt}`, 'the owner stopped it'), true);
    assert.throws(() => beat(), LeaseLost);
    release();
    assert.equal(await work, 'lost');
    assert.equal(e.p.jobs.get(`turn-note:${attempt}`)?.state, 'cancelled');
    assert.equal(e.p.jobs.derivations(e.p.history.currentBranch(s.id).id).length, 0);

    // A second turn, undone before its note is written: the note job finds the turn gone and writes nothing.
    const second = turn(e, s.id, 'Again.', 'Once more.');
    undoEvent(e.ctx(), e.p, s.id, { commandId: crypto.randomUUID(), expectedHead: head(e, s.id), seq: 2 }, publish);
    assert.equal(await workOnce(e.p, 'w', { leaseMs: 1000 }), 'completed');
    const job = e.p.jobs.get(`turn-note:${second}`)!;
    assert.equal(job.state, 'completed');
    assert.match(job.reason ?? '', /superseded/);
    assert.equal(e.p.jobs.derivations(e.p.history.currentBranch(s.id).id).length, 0);
    e.store.close();
});

const TABLES = ['events', 'occurrences', 'revisions', 'commands', 'jobs', 'story_events', 'attempts'];
const tableCounts = (f: string) => TABLES.map(t => count(f, `SELECT COUNT(*) AS n FROM ${t}`));
/** Makes the next insert into (or update of) `table` fail, as a crash at that point of the transaction would. */
function crashAt(f: string, table: string, kind: 'INSERT' | 'UPDATE' = 'INSERT') {
    const db = new DatabaseSync(f);
    db.exec(`CREATE TRIGGER crash BEFORE ${kind} ON ${table} BEGIN SELECT RAISE(ABORT, 'crash'); END`);
    return () => { db.exec('DROP TRIGGER crash'); db.close(); };
}

test('P04.4 a crash at any write of a turn commit leaves no trace of it, and the turn can still be saved', () => {
    for (const [table, kind] of [['occurrences', 'INSERT'], ['revisions', 'INSERT'], ['events', 'INSERT'], ['branches', 'UPDATE'], ['jobs', 'INSERT'], ['attempts', 'UPDATE'], ['story_events', 'INSERT']] as const) {
        const e = setup();
        const s = createStory(e.ctx(), e.p, { title: `Crash ${table}`, createKey: null, template: 'blank' });
        turn(e, s.id, 'One.', 'Uno.');
        const r = sendTurn(e.ctx(), e.p, s.id, { commandId: crypto.randomUUID(), expectedHead: head(e, s.id), text: 'Two.' });
        if (r.kind !== 'accepted') throw new Error();
        e.p.turns.token(s.id, r.attemptId, 'Dos.');
        const before = tableCounts(e.file);
        const ids = { event: 'e2', player: 'p2', playerRevision: 'pr2', reply: 'r2', replyRevision: 'rr2' };
        const undo = crashAt(e.file, table, kind);
        assert.throws(() => e.p.turns.commit(s.id, r.attemptId, ids, e.clock.now().toISOString(), turnJobs(r.attemptId)), /crash/, `no crash at ${table}`);
        assert.deepEqual(tableCounts(e.file), before, `a crash at ${table} left rows behind`);
        assert.equal(e.p.history.currentBranch(s.id).head, 1);
        undo();
        assert.equal(e.p.turns.commit(s.id, r.attemptId, ids, e.clock.now().toISOString(), turnJobs(r.attemptId)).type, 'committed');
        assert.deepEqual(viewStory(e.ctx(), e.p, s.id)!.messages.map(m => m.text), ['One.', 'Uno.', 'Two.', 'Dos.']);
        e.store.close();
    }
});

test('P04.4 a crash at any write of a world command leaves no trace, and its retry commits once', () => {
    for (const [table, kind] of [['events', 'INSERT'], ['branches', 'UPDATE'], ['commands', 'INSERT'], ['story_events', 'INSERT']] as const) {
        const e = setup();
        const s = createStory(e.ctx(), e.p, { title: `Crash ${table}`, createKey: null, template: 'mug' });
        const cmd = { commandId: crypto.randomUUID(), expectedHead: head(e, s.id), op: 'advance' as const, minutes: 15 };
        const before = tableCounts(e.file);
        const undo = crashAt(e.file, table, kind);
        assert.throws(() => worldCommand(e.ctx(), e.p, s.id, cmd, publish), /crash/, `no crash at ${table}`);
        assert.deepEqual(tableCounts(e.file), before, `a crash at ${table} left rows behind`);
        undo();
        const branchId = e.p.history.currentBranch(s.id).id;
        assert.deepEqual(worldCommand(e.ctx(), e.p, s.id, cmd, publish), { kind: 'committed', head: 2, duplicate: false, branchId });
        assert.deepEqual(worldCommand(e.ctx(), e.p, s.id, cmd, publish), { kind: 'committed', head: 2, duplicate: true, branchId });
        assert.equal(worldView(stateAt(e.p, e.p.history.currentBranch(s.id).id)).minute, 15);
        e.store.close();
    }
});

function child(script: string, args: string[]) {
    return spawn(process.execPath, [fileURLToPath(new URL(`fixtures/${script}`, import.meta.url)), ...args], { stdio: ['ignore', 'pipe', 'pipe'] });
}

test('P04.4 a writer killed at random points never loses an acknowledged command, and history stays whole', async () => {
    const e = setup();
    const s = createStory(e.ctx(), e.p, { title: 'Kill', createKey: null, template: 'mug' });
    e.store.close();
    const acked = new Set<string>();
    const r = rng(42);
    for (let round = 0; round < 6; round++) {
        const proc = child('writer.ts', [e.file, s.id, ALEX, String(round)]);
        const target = 3 + Math.floor(r() * 30);
        let n = 0, buf = '', err = '';
        proc.stderr.on('data', d => { err += d; });
        await new Promise<void>((resolve, reject) => {
            proc.stdout.on('data', d => {
                buf += d;
                for (let i; (i = buf.indexOf('\n')) >= 0;) {
                    const line = buf.slice(0, i); buf = buf.slice(i + 1);
                    if (line.startsWith('ack ')) { acked.add(line.slice(4)); if (++n === target) { proc.kill('SIGKILL'); } }
                }
            });
            proc.on('exit', () => resolve());
            proc.on('error', reject);
        });
        assert.equal(err.replace(/.*ExperimentalWarning.*\n?/g, '').replace(/\(Use `node --trace-warnings.*\n?/g, ''), '', 'the writer printed no errors');
    }
    const after = setup(e.file);
    const b = after.p.history.currentBranch(s.id);
    const events = after.p.history.events(b.id);
    assert.deepEqual(events.map(x => x.seq), Array.from({ length: b.head }, (_, i) => i + 1), 'no gaps');
    const keys = new Set((new DatabaseSync(e.file, { readOnly: true }).prepare('SELECT key FROM commands').all() as Array<{ key: string }>).map(x => x.key));
    for (const k of acked) assert.ok(keys.has(k), `acknowledged command ${k} was lost`);
    assert.ok(acked.size >= 6);
    assert.equal(worldView(stateAt(after.p, b.id, undefined, 'cold')).minute, b.head - 1, 'each committed command advanced the clock once');
    assert.equal((await after.store.check()).ok, true);
    after.store.close();
});

test('P04.4 a worker killed mid-job: the job is recovered after its lease and its result is written exactly once', async () => {
    const e = setup();
    const s = createStory(e.ctx(), e.p, { title: 'Worker kill', createKey: null, template: 'blank' });
    const attempt = turn(e, s.id, 'Hi.', 'Hello.');
    e.store.close();
    const proc = child('stuck-worker.ts', [e.file]);
    await new Promise<void>(resolve => { proc.stdout.on('data', d => { if (String(d).includes('claimed')) { proc.kill('SIGKILL'); } }); proc.on('exit', () => resolve()); });
    const after = setup(e.file);
    const job = after.p.jobs.get(`turn-note:${attempt}`)!;
    assert.equal(job.state, 'running');
    assert.equal(await workOnce(after.p, 'w2', { leaseMs: 1000 }), 'idle', 'not taken while the dead worker\'s lease runs');
    after.clock.advance(60_000);
    assert.equal(await workOnce(after.p, 'w2', { leaseMs: 1000 }), 'completed');
    assert.equal(after.p.jobs.derivations(after.p.history.currentBranch(s.id).id).length, 1);
    assert.equal(after.p.jobs.get(`turn-note:${attempt}`)!.fence, 3, 'claimed, expired, claimed again');
    after.store.close();
});
