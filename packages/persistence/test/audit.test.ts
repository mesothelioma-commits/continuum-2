// Regression tests for the independent audit of ce9ebc9 (evidence/audit-ce9ebc9): each finding about history,
// receipts, turns, imports and derived data, reproduced through the application on a real SQLite file, with the
// positive controls the audit asked for. All data here is made up.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import {
    CreateConflict, createStory, deleteLine, editLine, forkStory, importLines, lineRevisions, restoreRevision, runAttempt, sendTurn,
    turnNotes, turnStatus, undoEvent, viewStory, workOnce, worldCommand, type Provider, type StoredEvent,
} from '@cn2/application';
import { openStore, portsOf } from '@cn2/persistence';
import { fakeClock, testContext } from '@cn2/testkit';

const file = () => join(mkdtempSync(join(tmpdir(), 'cn2-audit-')), 'continuum.sqlite');
const ALEX = '00000000-0000-4000-8000-0000000000a1';
const BLAIR = '00000000-0000-4000-8000-0000000000b2';
const id = () => crypto.randomUUID();
const publish = () => () => {};

function setup(f = file()) {
    const store = openStore(f);
    const clock = fakeClock('2026-06-01T09:00:00.000Z');
    store.migrate(clock.now());
    for (const [who, name] of [[ALEX, 'Alex'], [BLAIR, 'Blair']] as const) {
        if (!store.accounts.byId(who)) store.accounts.create({ id: who, name, passwordHash: 'x', authEpoch: 1, disabled: false, createdAt: clock.now().toISOString() });
    }
    const p = portsOf(store, { next: id }, clock);
    return { store, clock, p, ctx: (who = ALEX) => testContext(who, clock), file: f };
}
type Env = ReturnType<typeof setup>;
const view = (e: Env, s: string) => viewStory(e.ctx(), e.p, s)!;
const cmd = (e: Env, s: string) => ({ commandId: id(), expectedHead: view(e, s).head });
const seqOf = (head: string) => Number(/^s(\d+)/.exec(head)![1]);
const count = (f: string, sql: string, ...args: string[]) => { const db = new DatabaseSync(f, { readOnly: true }); try { return Number((db.prepare(sql).get(...args) as { n: number }).n); } finally { db.close(); } };
const LINES = [{ role: 'player' as const, text: 'Hello', sourceId: '1' }];
const fakeProvider = (...words: string[]): Provider => ({ id: 'fake', kind: 'mock', async *stream() { for (const w of words) yield w; } });

// ---- A01: a write names the branch it was planned on ------------------------------------------------------------

test('A01 a page that saw the parent cannot write into a new branch at the same sequence; the child\'s own version can', () => {
    const e = setup();
    const s = createStory(e.ctx(), e.p, { title: 'Branches', createKey: null, template: 'mug' }).id;
    const old = view(e, s).head;
    const parent = view(e, s).branch.id;
    const f = forkStory(e.ctx(), e.p, s, { commandId: id(), expectedHead: old, atSeq: seqOf(old), makeCurrent: true }, publish);
    assert.equal(f.kind, 'forked');
    if (f.kind !== 'forked') return;
    assert.equal(seqOf(view(e, s).head), seqOf(old), 'setup: the child starts at the parent\'s sequence');
    assert.notEqual(view(e, s).head, old, 'the version a page sees names its branch, so the same sequence on another branch differs');

    const late = worldCommand(e.ctx(), e.p, s, { commandId: id(), expectedHead: old, op: 'advance', minutes: 5 }, publish);
    assert.equal(late.kind, 'stale', 'the old page is told the story changed');
    assert.equal(e.p.history.branch(f.branchId)!.head, seqOf(old), 'nothing was written to the child');
    assert.equal(e.p.history.branch(parent)!.head, seqOf(old), 'nor to the parent');

    const bare = worldCommand(e.ctx(), e.p, s, { commandId: id(), expectedHead: `s${seqOf(old)}`, op: 'advance', minutes: 5 }, publish);
    assert.equal(bare.kind, 'stale', 'a head without its branch cannot be bound to one, so it is stale');

    const ok = worldCommand(e.ctx(), e.p, s, { commandId: id(), expectedHead: view(e, s).head, op: 'advance', minutes: 5 }, publish);
    assert.equal(ok.kind, 'committed', 'control: the child\'s own version commits');
});

test('A01 a retry of a command committed on the parent answers with its first result after a fork, and writes nothing', () => {
    const e = setup();
    const s = createStory(e.ctx(), e.p, { title: 'Retry', createKey: null, template: 'mug' }).id;
    const req = { ...cmd(e, s), op: 'advance' as const, minutes: 5 };
    const first = worldCommand(e.ctx(), e.p, s, req, publish);
    assert.equal(first.kind, 'committed');
    const f = forkStory(e.ctx(), e.p, s, { commandId: id(), expectedHead: view(e, s).head, atSeq: seqOf(view(e, s).head), makeCurrent: true }, publish);
    assert.equal(f.kind, 'forked');
    const childHead = view(e, s).head;
    const again = worldCommand(e.ctx(), e.p, s, req, publish);
    assert.deepEqual(again.kind === 'committed' && { head: again.head, duplicate: again.duplicate }, { head: first.kind === 'committed' ? first.head : -1, duplicate: true });
    assert.equal(view(e, s).head, childHead, 'the child is unchanged');
});

test('A01 a turn and a preview are bound to the branch they were drawn on', async () => {
    const e = setup();
    const s = createStory(e.ctx(), e.p, { title: 'Turn', createKey: null, template: 'blank' }).id;
    const old = view(e, s).head;
    forkStory(e.ctx(), e.p, s, { commandId: id(), expectedHead: old, atSeq: seqOf(old), makeCurrent: true }, publish);
    const t = sendTurn(e.ctx(), e.p, s, { commandId: id(), expectedHead: old, text: 'Hi' });
    assert.equal(t.kind, 'stale');
    assert.equal(view(e, s).attempt, null, 'no attempt started on the child');
    const ok = sendTurn(e.ctx(), e.p, s, { commandId: id(), expectedHead: view(e, s).head, text: 'Hi' });
    assert.equal(ok.kind, 'accepted', 'control: the child\'s version starts a turn');
});

// ---- A02: a fork is a command with a receipt --------------------------------------------------------------------

test('A02 a retried fork returns the branch it made; a deliberately separate fork makes another', () => {
    const e = setup();
    const s = createStory(e.ctx(), e.p, { title: 'Forks', createKey: null, template: 'blank' }).id;
    const req = { commandId: id(), expectedHead: view(e, s).head, atSeq: 0, makeCurrent: true };
    const a = forkStory(e.ctx(), e.p, s, req, publish);
    const b = forkStory(e.ctx(), e.p, s, req, publish);
    assert.equal(a.kind, 'forked');
    assert.equal(b.kind, 'forked');
    if (a.kind !== 'forked' || b.kind !== 'forked') return;
    assert.equal(b.branchId, a.branchId, 'the retry names the first branch');
    assert.equal(b.duplicate, true);
    assert.equal(e.p.history.branches(s).length, 2, 'one child, not a chain of two');
    assert.equal(e.p.history.branch(a.branchId)!.parentId, view(e, s).branch.parentId);
    const changed = e.p.turns.eventsAfter(s, 0, 100).filter(x => x.type === 'changed');
    assert.equal(changed.length, 1, 'selected and announced once');
    const other = forkStory(e.ctx(), e.p, s, { commandId: id(), expectedHead: view(e, s).head, atSeq: 0, makeCurrent: false }, publish);
    assert.equal(other.kind, 'forked', 'control: a new command id is a new fork');
    if (other.kind === 'forked') assert.notEqual(other.branchId, a.branchId);
    assert.equal(e.p.history.branches(s).length, 3);
    const reused = forkStory(e.ctx(), e.p, s, { ...req, atSeq: 0, makeCurrent: false }, publish);
    assert.equal(reused.kind, 'conflict', 'the same id with another body is a conflict');
});

// ---- A03: a committed turn is never also discarded --------------------------------------------------------------

test('A03 a delivery fault after the commit leaves one terminal status: committed, also after a restart', async () => {
    const e = setup();
    const s = createStory(e.ctx(), e.p, { title: 'Fault', createKey: null, template: 'blank' }).id;
    const t = sendTurn(e.ctx(), e.p, s, { ...cmd(e, s), text: 'Count' });
    assert.equal(t.kind, 'accepted');
    if (t.kind !== 'accepted') return;
    const seen: string[] = [];
    const out = await runAttempt(e.p, fakeProvider('One. ', 'Two.'), s, t.attemptId, 'Count', (x: StoredEvent) => { seen.push(x.type); if (x.type === 'committed') throw new Error('simulated delivery fault'); }, new AbortController().signal);
    assert.equal(out, 'committed');
    assert.ok(!seen.includes('discarded'), 'no discarded notice after the commit');
    const terminal = () => e.p.turns.eventsAfter(s, 0, 100).filter(x => (x.type === 'committed' || x.type === 'discarded') && x.data.attemptId === t.attemptId).map(x => x.type);
    assert.deepEqual(terminal(), ['committed']);
    assert.equal(view(e, s).messages.length, 2);
    assert.equal(e.p.turns.discard(s, t.attemptId, 'interrupted'), null, 'discarding a committed attempt changes nothing and announces nothing');
    assert.deepEqual(terminal(), ['committed']);
    e.store.close();
    const again = setup(e.file);
    assert.deepEqual(again.p.turns.unfinished(), [], 'nothing left to recover after a restart');
    assert.deepEqual(again.p.turns.eventsAfter(s, 0, 100).filter(x => x.type === 'committed' || x.type === 'discarded').map(x => x.type), ['committed']);
    again.store.close();
});

test('A03 control: a failure before the commit discards the turn once', async () => {
    const e = setup();
    const s = createStory(e.ctx(), e.p, { title: 'Fails', createKey: null, template: 'blank' }).id;
    const t = sendTurn(e.ctx(), e.p, s, { ...cmd(e, s), text: 'Count' });
    if (t.kind !== 'accepted') throw new Error('setup');
    const broken: Provider = { id: 'broken', kind: 'mock', async *stream() { yield 'One'; throw new Error('provider down'); } };
    const out = await runAttempt(e.p, broken, s, t.attemptId, 'Count', () => {}, new AbortController().signal);
    assert.equal(out, 'discarded');
    assert.deepEqual(e.p.turns.eventsAfter(s, 0, 100).filter(x => x.type === 'discarded').length, 1);
    assert.equal(view(e, s).messages.length, 0);
});

// ---- A04: a retried turn reports what became of it --------------------------------------------------------------

test('A04 retrying an interrupted turn reports it interrupted, starts nothing, and hands the text back; a new id starts again', () => {
    const e = setup();
    const s = createStory(e.ctx(), e.p, { title: 'Interrupted', createKey: null, template: 'blank' }).id;
    const req = { ...cmd(e, s), text: 'Hello there' };
    const first = sendTurn(e.ctx(), e.p, s, req);
    if (first.kind !== 'accepted') throw new Error('setup');
    e.p.turns.discard(s, first.attemptId, 'interrupted');
    const before = e.p.turns.lastEventId(s);
    const retry = sendTurn(e.ctx(), e.p, s, req);
    assert.equal(retry.kind, 'accepted');
    if (retry.kind !== 'accepted') return;
    assert.deepEqual({ duplicate: retry.duplicate, status: retry.status, reason: retry.reason, attemptId: retry.attemptId }, { duplicate: true, status: 'discarded', reason: 'interrupted', attemptId: first.attemptId });
    assert.equal(view(e, s).attempt, null, 'no attempt runs');
    assert.equal(e.p.turns.lastEventId(s), before, 'no new event');
    const st = turnStatus(e.ctx(), e.p, s, req.commandId);
    assert.deepEqual(st.kind === 'turn' && { status: st.status, playerText: st.playerText }, { status: 'discarded', playerText: 'Hello there' }, 'a fresh page can recover the text');
    assert.equal(turnStatus(e.ctx(BLAIR), e.p, s, req.commandId).kind, 'not-found', 'only members can ask');
    const fresh = sendTurn(e.ctx(), e.p, s, { ...req, commandId: id() });
    assert.ok(fresh.kind === 'accepted' && !fresh.duplicate && fresh.status === 'running', 'control: an explicit retry with a new id starts a new attempt');
});

test('A04 a duplicate of a running or committed turn says so', () => {
    const e = setup();
    const s = createStory(e.ctx(), e.p, { title: 'Status', createKey: null, template: 'blank' }).id;
    const req = { ...cmd(e, s), text: 'Hi' };
    const t = sendTurn(e.ctx(), e.p, s, req);
    if (t.kind !== 'accepted') throw new Error('setup');
    const running = sendTurn(e.ctx(), e.p, s, req);
    assert.ok(running.kind === 'accepted' && running.duplicate && running.status === 'running');
    e.p.turns.token(s, t.attemptId, 'Hello.');
    e.p.turns.commit(s, t.attemptId, { event: id(), player: id(), playerRevision: id(), reply: id(), replyRevision: id() }, e.clock.now().toISOString(), []);
    const done = sendTurn(e.ctx(), e.p, s, req);
    assert.ok(done.kind === 'accepted' && done.duplicate && done.status === 'committed');
    assert.equal(turnStatus(e.ctx(), e.p, s, id()).kind, 'not-found', 'an unknown command id is not found');
});

// ---- A05, A13, A14: imports are scoped to their story and classified row by row ---------------------------------

test('A05 the same source imported into another story is imported there; a reimport there is then a no-op', () => {
    const e = setup();
    const a = createStory(e.ctx(), e.p, { title: 'A', createKey: null, template: 'blank' }).id;
    const b = createStory(e.ctx(), e.p, { title: 'B', createKey: null, template: 'blank' }).id;
    assert.equal(importLines(e.ctx(), e.p, a, { ...cmd(e, a), namespace: 'book', lines: LINES }, publish).imported, 1);
    const inB = importLines(e.ctx(), e.p, b, { ...cmd(e, b), namespace: 'book', lines: LINES }, publish);
    assert.deepEqual({ kind: inB.kind, imported: inB.imported }, { kind: 'committed', imported: 1 });
    assert.equal(view(e, b).messages.length, 1);
    const again = importLines(e.ctx(), e.p, b, { ...cmd(e, b), namespace: 'book', lines: LINES }, publish);
    assert.deepEqual({ kind: again.kind, imported: again.imported, duplicate: again.kind === 'committed' && again.duplicate }, { kind: 'committed', imported: 0, duplicate: true });
    assert.equal(view(e, b).messages.length, 1);
});

test('A05 the destination and the caller are checked before anything is deduplicated', () => {
    const e = setup();
    const a = createStory(e.ctx(), e.p, { title: 'A', createKey: null, template: 'blank' }).id;
    importLines(e.ctx(), e.p, a, { ...cmd(e, a), namespace: 'book', lines: LINES }, publish);
    const outsider = importLines(e.ctx(BLAIR), e.p, a, { commandId: id(), expectedHead: view(e, a).head, namespace: 'book', lines: LINES }, publish);
    assert.equal(outsider.kind, 'not-found', 'a non-member learns nothing, not even that the lines are there');
    const stale = importLines(e.ctx(), e.p, a, { commandId: id(), expectedHead: 's0', namespace: 'book', lines: LINES }, publish);
    assert.equal(stale.kind, 'stale', 'a stale head is stale even when every line is known');
});

test('A13 a source id twice in one batch: the same text is one line; different texts refuse the batch with a reason per row', () => {
    const e = setup();
    const s = createStory(e.ctx(), e.p, { title: 'Batch', createKey: null, template: 'blank' }).id;
    const same = importLines(e.ctx(), e.p, s, { ...cmd(e, s), namespace: 'dup', lines: [...LINES, { ...LINES[0]!, text: 'Hello\r\n' }] }, publish);
    assert.equal(same.kind, 'committed');
    assert.equal(same.imported, 1);
    assert.deepEqual(same.rows?.map(r => r.outcome), ['imported', 'repeated']);
    assert.equal(view(e, s).messages.length, 1);
    const head = view(e, s).head;
    const clash = importLines(e.ctx(), e.p, s, { commandId: id(), expectedHead: head, namespace: 'dup2', lines: [{ role: 'player', text: 'One', sourceId: '7' }, { role: 'player', text: 'Two', sourceId: '7' }, { role: 'reply', text: 'Fine', sourceId: '8' }] }, publish);
    assert.equal(clash.kind, 'refused');
    assert.deepEqual(clash.rows?.map(r => r.outcome), ['conflicting', 'conflicting', 'new']);
    assert.equal(view(e, s).head, head, 'nothing written');
    assert.equal(count(e.file, "SELECT COUNT(*) AS n FROM identity_map WHERE namespace = 'dup2'"), 0);
});

test('A14 a changed text at a known source id is held back for review and never replaces the selected revision', () => {
    const e = setup();
    const s = createStory(e.ctx(), e.p, { title: 'Changed', createKey: null, template: 'blank' }).id;
    importLines(e.ctx(), e.p, s, { ...cmd(e, s), namespace: 'src', lines: LINES }, publish);
    const head = view(e, s).head;
    const changed = importLines(e.ctx(), e.p, s, { commandId: id(), expectedHead: head, namespace: 'src', lines: [{ ...LINES[0]!, text: 'New source revision' }, { role: 'reply', text: 'Welcome', sourceId: '2' }] }, publish);
    assert.equal(changed.kind, 'refused', 'not reported as an identical duplicate');
    assert.deepEqual(changed.rows?.map(r => r.outcome), ['changed', 'new']);
    assert.equal(view(e, s).head, head);
    assert.deepEqual(view(e, s).messages.map(m => m.text), ['Hello']);
    const unchanged = importLines(e.ctx(), e.p, s, { commandId: id(), expectedHead: head, namespace: 'src', lines: LINES }, publish);
    assert.deepEqual({ kind: unchanged.kind, rows: unchanged.rows?.map(r => r.outcome) }, { kind: 'committed', rows: ['unchanged'] }, 'control: an identical reimport is a no-op');
    // An edit in the story is not a change at the source.
    const line = view(e, s).messages[0]!;
    editLine(e.ctx(), e.p, s, line.id, { ...cmd(e, s), text: 'Edited here' }, publish);
    const after = importLines(e.ctx(), e.p, s, { ...cmd(e, s), namespace: 'src', lines: LINES }, publish);
    assert.deepEqual(after.rows?.map(r => r.outcome), ['unchanged']);
    assert.deepEqual(view(e, s).messages.map(m => m.text), ['Edited here']);
});

// ---- A08: a story's creation key is bound to its request --------------------------------------------------------

test('A08 the same creation key with another title or template is a conflict and leaves the first story as it was', () => {
    const e = setup();
    const key = id();
    const first = createStory(e.ctx(), e.p, { title: 'Example', createKey: key, template: 'blank' });
    assert.throws(() => createStory(e.ctx(), e.p, { title: 'Example', createKey: key, template: 'mug' }), CreateConflict);
    assert.throws(() => createStory(e.ctx(), e.p, { title: 'Other', createKey: key, template: 'blank' }), CreateConflict);
    assert.equal(seqOf(view(e, first.id).head), 0, 'the blank story was not seeded');
    assert.deepEqual(view(e, first.id).world.entities, []);
    const again = createStory(e.ctx(), e.p, { title: 'Example', createKey: key, template: 'blank' });
    assert.equal(again.id, first.id, 'control: an identical retry returns the first story');
    const mugKey = id();
    const mug = createStory(e.ctx(), e.p, { title: 'Mug', createKey: mugKey, template: 'mug' });
    assert.equal(seqOf(view(e, mug.id).head), 1);
    const mugAgain = createStory(e.ctx(), e.p, { title: 'Mug', createKey: mugKey, template: 'mug' });
    assert.equal(mugAgain.id, mug.id);
    assert.equal(seqOf(view(e, mug.id).head), 1, 'a retry seeds nothing twice');
});

test('A08 a story and its starting world are written together or not at all', () => {
    const e = setup();
    const used = createStory(e.ctx(), e.p, { title: 'First', createKey: null, template: 'mug' });
    const eventId = e.p.history.events(view(e, used.id).branch.id)[0]!.id;
    const stories = count(e.file, 'SELECT COUNT(*) AS n FROM stories');
    // An initial event whose id is already taken fails inside the transaction: no story, member or branch remains.
    assert.throws(() => e.p.stories.create({ id: id(), ownerId: ALEX, title: 'Broken', createdAt: e.clock.now().toISOString() }, null, id(), { eventId, body: { type: 'modules.changed', action: 'set', bundle: [{ id: 'clock', version: '1.0.0' }] } }));
    assert.equal(count(e.file, 'SELECT COUNT(*) AS n FROM stories'), stories);
    assert.equal(count(e.file, "SELECT COUNT(*) AS n FROM stories WHERE title = 'Broken'"), 0);
});

// ---- A09: a receipt is consulted before the current line ----------------------------------------------------------

test('A09 a retried edit of a line deleted since answers with its first result and does not bring the line back', () => {
    const e = setup();
    const s = createStory(e.ctx(), e.p, { title: 'Edits', createKey: null, template: 'blank' }).id;
    importLines(e.ctx(), e.p, s, { ...cmd(e, s), namespace: 'edits', lines: LINES }, publish);
    const occ = view(e, s).messages[0]!.id;
    const edit = { ...cmd(e, s), text: 'Revised' };
    const first = editLine(e.ctx(), e.p, s, occ, edit, publish);
    assert.equal(first.kind, 'committed');
    assert.equal(deleteLine(e.ctx(), e.p, s, occ, cmd(e, s), publish).kind, 'committed');
    const again = editLine(e.ctx(), e.p, s, occ, edit, publish);
    assert.deepEqual(again.kind === 'committed' && { kind: again.kind, head: again.head, duplicate: again.duplicate }, { kind: 'committed', head: first.kind === 'committed' ? first.head : -1, duplicate: true });
    assert.equal(view(e, s).messages.length, 0, 'still deleted');
    assert.equal(editLine(e.ctx(), e.p, s, occ, { ...cmd(e, s), text: 'New' }, publish).kind, 'not-found', 'control: a new edit of a deleted line is not found');
    assert.equal(editLine(e.ctx(BLAIR), e.p, s, occ, edit, publish).kind, 'not-found', 'a receipt is never shown to a non-member');
});

// ---- A10: revisions are counted and listed per branch -------------------------------------------------------------

test('A10 a child\'s edit does not change the parent\'s revision count or list; restoring another branch\'s revision is refused', () => {
    const e = setup();
    const s = createStory(e.ctx(), e.p, { title: 'Counts', createKey: null, template: 'blank' }).id;
    importLines(e.ctx(), e.p, s, { ...cmd(e, s), namespace: 'counts', lines: LINES }, publish);
    const before = view(e, s).messages[0]!;
    const parent = view(e, s).branch.id;
    forkStory(e.ctx(), e.p, s, { commandId: id(), expectedHead: view(e, s).head, atSeq: seqOf(view(e, s).head), makeCurrent: true }, publish);
    editLine(e.ctx(), e.p, s, before.id, { ...cmd(e, s), text: 'Child only' }, publish);
    const childLine = view(e, s).messages[0]!;
    assert.equal(childLine.revisions, 2, 'control: the child has both');
    assert.equal(lineRevisions(e.ctx(), e.p, s, before.id)?.length, 2);
    e.p.history.setCurrent(s, parent);
    assert.equal(view(e, s).messages[0]!.revisions, before.revisions, 'the parent still has one');
    assert.equal(view(e, s).messages[0]!.text, 'Hello');
    assert.equal(lineRevisions(e.ctx(), e.p, s, before.id)?.length, 1);
    const cross = restoreRevision(e.ctx(), e.p, s, before.id, { ...cmd(e, s), revision: childLine.revision! }, publish);
    assert.equal(cross.kind, 'not-found', 'a revision made on another branch is not this branch\'s to restore');
});

// ---- A11: notes are bound to the revision they describe ---------------------------------------------------------

test('A11 a note written after an edit uses the active revision; an older note is marked out of date, and current again after an undo', async () => {
    const e = setup();
    const s = createStory(e.ctx(), e.p, { title: 'Notes', createKey: null, template: 'blank' }).id;
    const t = sendTurn(e.ctx(), e.p, s, { ...cmd(e, s), text: 'Count' });
    if (t.kind !== 'accepted') throw new Error('setup');
    assert.equal(await runAttempt(e.p, fakeProvider('Original'), s, t.attemptId, 'Count', () => {}, new AbortController().signal), 'committed');
    const branch = view(e, s).branch.id;
    const line = view(e, s).messages.at(-1)!;
    editLine(e.ctx(), e.p, s, line.id, { ...cmd(e, s), text: 'Corrected' }, publish);
    while (await workOnce(e.p, 'worker', { leaseMs: 30_000 }) !== 'idle');
    const notes = turnNotes(e.p, branch);
    assert.ok(notes.length >= 1);
    assert.ok(!notes.some(n => n.current && n.text.includes('Original')), 'no current note quotes the replaced text');
    assert.ok(notes.some(n => n.current && n.text.includes('Corrected')), 'the active revision has a current note');

    // A note written before an edit is kept but marked out of date; undoing the edit makes it current again.
    const t2 = sendTurn(e.ctx(), e.p, s, { ...cmd(e, s), text: 'Again' });
    if (t2.kind !== 'accepted') throw new Error('setup');
    await runAttempt(e.p, fakeProvider('Before'), s, t2.attemptId, 'Again', () => {}, new AbortController().signal);
    while (await workOnce(e.p, 'worker', { leaseMs: 30_000 }) !== 'idle');
    const reply2 = view(e, s).messages.at(-1)!;
    assert.ok(turnNotes(e.p, branch).some(n => n.current && n.text.includes('Before')));
    const edited = editLine(e.ctx(), e.p, s, reply2.id, { ...cmd(e, s), text: 'After' }, publish);
    assert.ok(turnNotes(e.p, branch).some(n => !n.current && n.text.includes('Before')), 'the old note is labelled out of date, not deleted');
    assert.ok(!turnNotes(e.p, branch).some(n => n.current && n.text.includes('Before')));
    undoEvent(e.ctx(), e.p, s, { ...cmd(e, s), seq: edited.kind === 'committed' ? edited.head : -1 }, publish);
    assert.ok(turnNotes(e.p, branch).some(n => n.current && n.text.includes('Before')), 'after the undo the first note describes the active text again');
});

// ---- G06 (gameplay obligation of P04, named open by the audit) -------------------------------------------------

test('G06 two identical player messages, an edit, a discarded generation and a late completion from the old branch', async () => {
    const e = setup();
    const s = createStory(e.ctx(), e.p, { title: 'Twice', createKey: null, template: 'blank' }).id;
    const turnOf = async (said: string, reply: string) => {
        const t = sendTurn(e.ctx(), e.p, s, { ...cmd(e, s), text: said });
        if (t.kind !== 'accepted') throw new Error(t.kind);
        assert.equal(await runAttempt(e.p, fakeProvider(reply), s, t.attemptId, said, () => {}, new AbortController().signal), 'committed');
    };
    await turnOf('Hi.', 'Hello.');
    await turnOf('Hi.', 'Hello.');
    const lines = view(e, s).messages;
    assert.deepEqual(lines.map(m => m.text), ['Hi.', 'Hello.', 'Hi.', 'Hello.']);
    assert.equal(new Set(lines.map(m => m.id)).size, 4, 'identical messages keep distinct ids');
    const parent = view(e, s).branch.id;
    const beforeEdit = view(e, s).head;
    // An edit of the second reply on the parent (it queues a note on the new revision there).
    assert.equal(editLine(e.ctx(), e.p, s, lines[3]!.id, { ...cmd(e, s), text: 'Hello again.' }, publish).kind, 'committed');
    // A generation that is discarded leaves nothing.
    const gone = sendTurn(e.ctx(), e.p, s, { ...cmd(e, s), text: 'Third.' });
    if (gone.kind !== 'accepted') throw new Error(gone.kind);
    await runAttempt(e.p, { id: 'down', kind: 'mock', async *stream() { throw new Error('provider down'); } }, s, gone.attemptId, 'Third.', () => {}, new AbortController().signal);
    assert.equal(view(e, s).messages.length, 4);
    // A page still on the parent; then a fork from before the edit becomes current.
    const oldPage = view(e, s).head;
    const f = forkStory(e.ctx(), e.p, s, { commandId: id(), expectedHead: oldPage, atSeq: seqOf(beforeEdit), makeCurrent: true }, publish);
    if (f.kind !== 'forked') throw new Error(f.kind);
    assert.deepEqual(view(e, s).messages.map(m => m.text), ['Hi.', 'Hello.', 'Hi.', 'Hello.'], 'the child is the history before the edit');
    // The parent's queued note completes late: it lands on the parent only and changes nothing in the active branch.
    const childView = JSON.stringify(view(e, s));
    while (await workOnce(e.p, 'worker', { leaseMs: 30_000 }) !== 'idle');
    assert.equal(JSON.stringify(view(e, s)), childView, 'stale work never affects the active branch');
    assert.ok(turnNotes(e.p, parent).some(n => n.current && n.text.includes('Hello again.')), 'the note was written on its own branch');
    assert.equal(turnNotes(e.p, f.branchId).length, 0);
    // The old page cannot write into the child, and switching back restores the parent's revision.
    assert.equal(worldCommand(e.ctx(), e.p, s, { commandId: id(), expectedHead: oldPage, op: 'advance', minutes: 1 }, publish).kind, 'stale');
    e.p.history.setCurrent(s, parent);
    const back = view(e, s).messages;
    assert.deepEqual(back.map(m => m.text), ['Hi.', 'Hello.', 'Hi.', 'Hello again.']);
    assert.deepEqual(back.map(m => m.revisions), [1, 1, 1, 2]);
    assert.deepEqual(back.map(m => m.id), lines.map(m => m.id), 'the same lines, by id');
});
