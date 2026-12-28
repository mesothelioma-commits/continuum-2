// P05.2 and P05.5 on real SQLite files: preview and commit share one validation; stale and malformed requests write
// nothing (not an event, a receipt, a preview, a job or a delivery); a preview applies once, only at its head, only
// by its author; module bundles are installed, updated, disabled and rolled back as one event or not at all; and a
// schema-4 database (P04) upgrades and replays as before. All data here is made up.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { createHash } from 'node:crypto';
import {
    applyPreview, changeModules, createStory, headText, previewCommand, runCommand, stateAt, undoEvent, viewStory, worldView,
} from '@cn2/application';
import { canonical, type Operation } from '@cn2/core';
import { openStore, portsOf, MIGRATIONS } from '@cn2/persistence';
import { fakeClock, testContext } from '@cn2/testkit';

const ALEX = '00000000-0000-4000-8000-0000000000a1';
const BLAKE = '00000000-0000-4000-8000-0000000000b2';
const publish = () => () => {};
const op = (kind: string, payload: unknown, schema = 1): Operation => ({ kind, schema, payload });
const file = () => join(mkdtempSync(join(tmpdir(), 'cn2-mod-')), 'continuum.sqlite');

function setup(f = file()) {
    const store = openStore(f);
    const clock = fakeClock('2026-06-01T09:00:00.000Z');
    store.migrate(clock.now());
    for (const [id, name] of [[ALEX, 'Alex'], [BLAKE, 'Blake']] as const) {
        if (!store.accounts.byId(id)) store.accounts.create({ id, name, passwordHash: 'x', authEpoch: 1, disabled: false, createdAt: clock.now().toISOString() });
    }
    const p = portsOf(store, { next: () => crypto.randomUUID() }, clock);
    return { store, clock, p, file: f, ctx: (who = ALEX) => testContext(who, clock) };
}
type Env = ReturnType<typeof setup>;
const head = (e: Env, story: string) => { const b = e.p.history.currentBranch(story); return headText(b.head, b.id); };
/** Everything a request could write, as one comparable value. */
function footprint(f: string) {
    const db = new DatabaseSync(f, { readOnly: true });
    try {
        const n = (t: string) => Number((db.prepare(`SELECT COUNT(*) AS n FROM ${t}`).get() as { n: number }).n);
        const consumed = Number((db.prepare('SELECT COUNT(*) AS n FROM previews WHERE consumed_at IS NOT NULL').get() as { n: number }).n);
        const heads = (db.prepare('SELECT id, head FROM branches ORDER BY id').all() as Array<{ id: string; head: number }>).map(r => `${r.id}:${r.head}`).join();
        return { events: n('events'), commands: n('commands'), previews: n('previews'), consumed, jobs: n('jobs'), deliveries: n('story_events'), snapshots: n('snapshots'), heads };
    } finally { db.close(); }
}
const member = (e: Env, story: string, who: string, role: 'player' | 'viewer') => {
    const db = new DatabaseSync(e.file);
    db.prepare('INSERT INTO story_members (story_id, account_id, role) VALUES (?, ?, ?)').run(story, who, role);
    db.close();
};

test('P05.2 malformed and stale requests write nothing, through run, preview and apply alike', () => {
    const e = setup();
    const s = createStory(e.ctx(), e.p, { title: 'Kitchen', createKey: null, template: 'mug' });
    const before = footprint(e.file);
    const bad: unknown[] = [op('clock.advance', { minutes: 5 }), null, op('item.give', { item: 'mug', to: 'Sam', colour: 'red' }), op('nope.x', {})];
    const run = runCommand(e.ctx(), e.p, s.id, { commandId: crypto.randomUUID(), expectedHead: head(e, s.id), ops: bad }, publish);
    const pre = previewCommand(e.ctx(), e.p, s.id, { expectedHead: head(e, s.id), ops: bad });
    assert.equal(run.kind, 'refused');
    assert.equal(pre.kind, 'refused');
    const problems = (r: typeof run | typeof pre) => r.kind === 'refused' ? r.problems?.map(x => `${x.index}:${x.code}`) : null;
    assert.deepEqual(problems(run), ['1:null', '2:unknown_field', '3:not_installed'], 'every failing index');
    assert.deepEqual(problems(pre), problems(run), 'preview and commit refuse alike: one validation');
    for (const ops of [[], 'not a list', [op('item.give', { item: 'mug', to: 'Nobody' })], [op('clock.advance', { minutes: 0 })]]) {
        assert.equal(runCommand(e.ctx(), e.p, s.id, { commandId: crypto.randomUUID(), expectedHead: head(e, s.id), ops }, publish).kind, 'refused');
        assert.equal(previewCommand(e.ctx(), e.p, s.id, { expectedHead: head(e, s.id), ops }).kind, 'refused');
    }
    const good = [op('clock.advance', { minutes: 5 })];
    const branchId = e.p.history.currentBranch(s.id).id;
    assert.deepEqual(runCommand(e.ctx(), e.p, s.id, { commandId: crypto.randomUUID(), expectedHead: `s0@${branchId}`, ops: good }, publish), { kind: 'stale', head: 1, branchId });
    assert.deepEqual(previewCommand(e.ctx(), e.p, s.id, { expectedHead: `s0@${branchId}`, ops: good }), { kind: 'stale', head: 1, branchId });
    assert.deepEqual(runCommand(e.ctx(), e.p, s.id, { commandId: crypto.randomUUID(), expectedHead: 'banana', ops: good }, publish), { kind: 'stale', head: 1, branchId });
    assert.deepEqual(footprint(e.file), before, 'nothing written by any refused or stale request');
    e.store.close();
});

test('P05.2 a preview commits exactly what it showed, once, by its author, at its head; otherwise preview again', () => {
    const e = setup();
    const s = createStory(e.ctx(), e.p, { title: 'Hall', createKey: null, template: 'mug' });
    member(e, s.id, BLAKE, 'player');
    const pv = previewCommand(e.ctx(), e.p, s.id, { expectedHead: head(e, s.id), ops: [op('item.give', { item: 'mug', to: 'Sam' })] });
    assert.equal(pv.kind, 'preview');
    if (pv.kind !== 'preview') return;
    assert.equal(worldView(stateAt(e.p, e.p.history.currentBranch(s.id).id)).entities.find(x => x.name === 'mug')!.holder, worldView(stateAt(e.p, e.p.history.currentBranch(s.id).id)).entities.find(x => x.name === 'Robin')!.id, 'a preview changes nothing');

    // The head moves first: the preview is stale; nothing is written and the preview is not used up.
    assert.equal(runCommand(e.ctx(), e.p, s.id, { commandId: crypto.randomUUID(), expectedHead: head(e, s.id), ops: [op('clock.advance', { minutes: 1 })] }, publish).kind, 'committed');
    let before = footprint(e.file);
    assert.deepEqual(applyPreview(e.ctx(), e.p, s.id, { commandId: crypto.randomUUID(), token: pv.token }, publish), { kind: 'stale', head: 2, branchId: e.p.history.currentBranch(s.id).id });
    assert.deepEqual(footprint(e.file), before);

    const again = previewCommand(e.ctx(), e.p, s.id, { expectedHead: head(e, s.id), ops: [op('item.give', { item: 'mug', to: 'Sam' })] });
    if (again.kind !== 'preview') throw new Error(again.kind);
    // Someone else cannot apply it, even a member; a stranger is told it does not exist.
    before = footprint(e.file);
    assert.equal(applyPreview(e.ctx(BLAKE), e.p, s.id, { commandId: crypto.randomUUID(), token: again.token }, publish).kind, 'refused');
    assert.deepEqual(footprint(e.file), before);
    const cmd = crypto.randomUUID();
    assert.deepEqual(applyPreview(e.ctx(), e.p, s.id, { commandId: cmd, token: again.token }, publish), { kind: 'committed', head: 3, duplicate: false, branchId: e.p.history.currentBranch(s.id).id });
    const body = e.p.history.events(e.p.history.currentBranch(s.id).id).at(-1)!.body;
    assert.deepEqual(body.type === 'module' && body.events, again.events, 'the committed events are the previewed ones, ids included');
    assert.deepEqual(applyPreview(e.ctx(), e.p, s.id, { commandId: cmd, token: again.token }, publish), { kind: 'committed', head: 3, duplicate: true, branchId: e.p.history.currentBranch(s.id).id }, 'a retry gets the first result');
    before = footprint(e.file);
    const twice = applyPreview(e.ctx(), e.p, s.id, { commandId: crypto.randomUUID(), token: again.token }, publish);
    assert.equal(twice.kind, 'refused');
    assert.deepEqual(footprint(e.file), before, 'a used preview cannot commit again');

    const late = previewCommand(e.ctx(), e.p, s.id, { expectedHead: head(e, s.id), ops: [op('clock.advance', { minutes: 3 })] });
    if (late.kind !== 'preview') throw new Error(late.kind);
    e.clock.advance(11 * 60_000);
    before = footprint(e.file);
    assert.match(JSON.stringify(applyPreview(e.ctx(), e.p, s.id, { commandId: crypto.randomUUID(), token: late.token }, publish)), /expired/);
    assert.deepEqual(footprint(e.file), before);
    e.store.close();
});

test('P05.2 two connections apply the same preview at once: one event, never two', () => {
    const e = setup();
    const s = createStory(e.ctx(), e.p, { title: 'Race', createKey: null, template: 'mug' });
    const pv = previewCommand(e.ctx(), e.p, s.id, { expectedHead: head(e, s.id), ops: [op('clock.advance', { minutes: 7 })] });
    if (pv.kind !== 'preview') throw new Error(pv.kind);
    const other = openStore(e.file);
    const p2 = portsOf(other, { next: () => crypto.randomUUID() }, e.clock);
    const results = [e.p, p2].map(p => applyPreview(e.ctx(), p, s.id, { commandId: crypto.randomUUID(), token: pv.token }, publish).kind);
    assert.deepEqual(results.sort(), ['committed', 'refused']);
    assert.equal(worldView(stateAt(e.p, e.p.history.currentBranch(s.id).id)).minute, 7);
    // The guard inside the transaction too: a commit naming a used preview is a conflict even if it got past the checks.
    const b = e.p.history.currentBranch(s.id);
    const pv2 = previewCommand(e.ctx(), e.p, s.id, { expectedHead: head(e, s.id), ops: [op('clock.advance', { minutes: 1 })] });
    if (pv2.kind !== 'preview') throw new Error(pv2.kind);
    const body = e.p.history.preview(pv2.token)!.body;
    const commit = () => e.p.history.commit({ branchId: b.id, expectedHead: e.p.history.currentBranch(s.id).head, eventId: crypto.randomUUID(), body, actorId: ALEX, now: e.clock.now().toISOString(), command: null, preview: pv2.token });
    assert.equal(commit().kind, 'committed');
    assert.equal(commit().kind, 'conflict');
    other.close();
    e.store.close();
});

test('P05.2 viewers cannot preview or apply; strangers are told the story does not exist', () => {
    const e = setup();
    const s = createStory(e.ctx(), e.p, { title: 'Quiet', createKey: null, template: 'mug' });
    member(e, s.id, BLAKE, 'viewer');
    const ops = [op('clock.advance', { minutes: 5 })];
    assert.equal(previewCommand(e.ctx(BLAKE), e.p, s.id, { expectedHead: head(e, s.id), ops }).kind, 'refused');
    assert.equal(runCommand(e.ctx(BLAKE), e.p, s.id, { commandId: crypto.randomUUID(), expectedHead: head(e, s.id), ops }, publish).kind, 'refused');
    const stranger = '00000000-0000-4000-8000-0000000000c3';
    assert.equal(previewCommand(e.ctx(stranger), e.p, s.id, { expectedHead: head(e, s.id), ops }).kind, 'not-found');
    assert.equal(changeModules(e.ctx(stranger), e.p, s.id, { commandId: crypto.randomUUID(), expectedHead: head(e, s.id), action: 'rollback', modules: [] }, publish).kind, 'not-found');
    e.store.close();
});

test('P05.5 a dependency chain is installed, updated, disabled and rolled back atomically; every broken step changes nothing', () => {
    const e = setup();
    const s = createStory(e.ctx(), e.p, { title: 'Bare', createKey: null, template: 'bare' });
    member(e, s.id, BLAKE, 'player');
    const mods = () => viewStory(e.ctx(), e.p, s.id)!.modules;
    const installed = () => mods().installed.map(m => `${m.id}@${m.version}`).join(' ');
    const change = (action: 'install' | 'update' | 'disable' | 'rollback', modules: Array<{ id: string; version?: string }> = [], who = ALEX) =>
        changeModules(e.ctx(who), e.p, s.id, { commandId: crypto.randomUUID(), expectedHead: head(e, s.id), action, modules }, publish);
    const refusedQuietly = (r: ReturnType<typeof change>, why: RegExp) => {
        assert.equal(r.kind, 'refused', JSON.stringify(r));
        assert.match(r.kind === 'refused' ? r.reason : '', why);
    };
    assert.equal(installed(), 'clock@1.0.0');
    let before = footprint(e.file);
    refusedQuietly(change('install', [{ id: 'item' }]), /item requires actor.*item requires place/);
    refusedQuietly(change('install', [{ id: 'place' }]), /place requires actor/);
    refusedQuietly(change('install', [{ id: 'actor' }, { id: 'place' }, { id: 'item' }], BLAKE), /Only the story's owner/);
    refusedQuietly(change('install', [{ id: 'ghost' }]), /no module ghost/);
    assert.deepEqual(footprint(e.file), before);

    // The whole chain in one event, then a world in it.
    assert.equal(change('install', [{ id: 'item' }, { id: 'actor' }, { id: 'place' }]).kind, 'committed');
    assert.equal(installed(), 'actor@1.0.0 clock@1.0.0 item@1.0.0 place@1.0.0');
    const r = runCommand(e.ctx(), e.p, s.id, { commandId: crypto.randomUUID(), expectedHead: head(e, s.id), ops: [op('actor.create', { name: 'Robin' }), op('place.create', { name: 'Porch' }), op('place.move', { actor: 'Robin', to: 'Porch' }), op('item.create', { name: 'lamp', holder: { kind: 'actor', ref: 'Robin' } })] }, publish);
    assert.equal(r.kind, 'committed');

    before = footprint(e.file);
    refusedQuietly(change('disable', [{ id: 'place' }]), /item requires place/);
    refusedQuietly(change('disable', [{ id: 'actor' }]), /requires actor/);
    refusedQuietly(change('update', [{ id: 'place', version: '9.9.9' }]), /no module place@9.9.9/);
    refusedQuietly(change('update', [{ id: 'place', version: '1.0.0' }]), /already at that version/);
    refusedQuietly(change('install', [{ id: 'clock' }]), /already installed/);
    assert.deepEqual(footprint(e.file), before);

    assert.equal(change('update', [{ id: 'place', version: '1.1.0' }]).kind, 'committed');
    assert.equal(installed(), 'actor@1.0.0 clock@1.0.0 item@1.0.0 place@1.1.0');
    assert.deepEqual(worldView(stateAt(e.p, e.p.history.currentBranch(s.id).id)).places.map(p => p.kind), ['indoor']);
    assert.equal(change('rollback').kind, 'committed');
    assert.equal(installed(), 'actor@1.0.0 clock@1.0.0 item@1.0.0 place@1.0.0');
    assert.equal(worldView(stateAt(e.p, e.p.history.currentBranch(s.id).id)).places[0]!.kind, undefined);

    // Disable the chain's top two together; the lamp's records wait, dormant; installing them again brings it back.
    assert.equal(change('disable', [{ id: 'item' }, { id: 'place' }]).kind, 'committed');
    assert.equal(installed(), 'actor@1.0.0 clock@1.0.0');
    assert.deepEqual(mods().dormant.map(m => m.id), ['item', 'place']);
    assert.equal(change('rollback').kind, 'committed', 'roll back the disable');
    const v = worldView(stateAt(e.p, e.p.history.currentBranch(s.id).id));
    assert.equal(v.entities.find(x => x.name === 'lamp')!.holder, v.entities.find(x => x.name === 'Robin')!.id);
    assert.equal(v.entities.find(x => x.name === 'Robin')!.place, v.places.find(p => p.name === 'Porch')!.id);

    // A bundle change is an event like any other: undo it, and the state before it returns; the cold replay agrees.
    const last = e.p.history.currentBranch(s.id).head;
    assert.equal(undoEvent(e.ctx(), e.p, s.id, { commandId: crypto.randomUUID(), expectedHead: head(e, s.id), seq: last }, publish).kind, 'committed');
    assert.equal(installed(), 'actor@1.0.0 clock@1.0.0');
    const b = e.p.history.currentBranch(s.id).id;
    assert.equal(canonical(stateAt(e.p, b, undefined, 'cold')), canonical(stateAt(e.p, b)));
    e.store.close();
});

test('P05.5 a schema-4 database (P04) upgrades in place and replays its stories exactly; old checkpoints are ignored', () => {
    const f = file();
    const old = openStore(f, MIGRATIONS.slice(0, 4));
    const clock = fakeClock('2026-05-01T09:00:00.000Z');
    old.migrate(clock.now());
    old.accounts.create({ id: ALEX, name: 'Alex', passwordHash: 'x', authEpoch: 1, disabled: false, createdAt: clock.now().toISOString() });
    const p = portsOf(old, { next: () => crypto.randomUUID() }, clock);
    const made = old.stories.create({ id: crypto.randomUUID(), ownerId: ALEX, title: 'Before modules', createdAt: clock.now().toISOString() }, null, crypto.randomUUID());
    if (made.kind === 'conflict') throw new Error('setup');
    const story = made.story;
    const b = p.history.currentBranch(story.id);
    const ids = { robin: crypto.randomUUID(), sam: crypto.randomUUID(), mug: crypto.randomUUID() };
    const commit = (body: Parameters<typeof p.history.commit>[0]['body']) => p.history.commit({ branchId: b.id, expectedHead: p.history.currentBranch(story.id).head, eventId: crypto.randomUUID(), body, actorId: ALEX, now: clock.now().toISOString(), command: null });
    commit({ type: 'world', ops: [{ op: 'entity.create', id: ids.robin, kind: 'actor', name: 'Robin' }, { op: 'entity.create', id: ids.sam, kind: 'actor', name: 'Sam' }, { op: 'entity.create', id: ids.mug, kind: 'item', name: 'mug', holder: ids.robin }] });
    commit({ type: 'world', ops: [{ op: 'item.transfer', item: ids.mug, to: ids.sam }] });
    commit({ type: 'world', ops: [{ op: 'clock.advance', minutes: 45 }] });
    commit({ type: 'event.corrected', seq: 3, ops: [{ op: 'clock.advance', minutes: 30 }] });
    // A checkpoint in P04's shape (reducer version 1): it must never be read by the new reducer.
    const v1 = JSON.stringify({ seq: 4, minute: 999, entities: {}, lines: [] });
    const db = new DatabaseSync(f);
    db.prepare("INSERT INTO snapshots (branch_id, seq, reducer_version, digest, payload, created_at) VALUES (?, 4, 1, ?, ?, '2026-05-01T09:00:00Z')").run(b.id, createHash('sha256').update(v1).digest('hex'), v1);
    db.close();
    old.close();

    const e = setup(f);
    assert.equal(e.store.version(), MIGRATIONS.length);
    const v = viewStory(e.ctx(), e.p, story.id)!;
    assert.equal(v.world.minute, 30, 'the correction still applies; the old checkpoint was skipped');
    assert.equal(v.world.entities.find(x => x.name === 'mug')!.holder, ids.sam);
    assert.deepEqual(v.modules.installed.map(m => m.id), ['actor', 'clock', 'item', 'place'], 'old histories run the base bundle');
    // And it keeps going with modules: the same mug, now through item.give.
    assert.equal(runCommand(e.ctx(), e.p, story.id, { commandId: crypto.randomUUID(), expectedHead: v.head, ops: [op('item.give', { item: 'mug', to: 'Robin' })] }, publish).kind, 'committed');
    assert.equal(viewStory(e.ctx(), e.p, story.id)!.world.entities.find(x => x.name === 'mug')!.holder, ids.robin);
    e.store.close();
});

