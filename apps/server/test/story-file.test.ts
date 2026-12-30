// A story saved as a file and brought back (U10): the copy plays exactly as the original, shares nothing with it, and a
// file that is not whole or not true adds nothing. Real SQLite files, scripted models, made-up people.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { canonical, exportStory, forkStory, importStory, stateAt, undoEvent, viewStory, type ExportResult } from '@cn2/application';
import type { StoryFile } from '@cn2/contracts';
import { ALEX, BLAIR, NOTHING, read, setup, id } from './play.ts';
import { buildApp } from '../src/app.ts';
import { hashPassword } from '../src/auth.ts';
import { fileBackups } from '../src/backups.ts';

type E = ReturnType<typeof setup>;
/** A story with what makes one hard to copy: changes read from a reply, notes, an edit, an undo, forks and a review. */
async function rich() {
    const e = setup({ narrate: { text: 'Robin hands Sam the blue mug. "Careful, it is hot."' }, extract: read({ kind: 'item.give', payload: { item: 'blue mug', to: 'Sam Reed' }, quote: 'Robin hands Sam the blue mug' }, { kind: 'item.give', payload: { item: 'no such thing', to: 'Sam Reed' }, quote: 'Careful, it is hot' }), review: { text: '{"claims":[]}' } });
    const first = await e.turn('I hold out my hand for the mug.');
    await e.work();
    e.edit(first.reply.id, 'Robin hands Sam the blue mug. "It is hot."');
    await e.work();
    const main = e.view().branch;
    const fork = forkStory(e.ctx(), e.p, e.story, { ...e.cmd(), atSeq: e.p.history.branch(main.id)!.head - 1, makeCurrent: true }, e.publish);
    assert.equal(fork.kind, 'forked');
    await e.turn('I drink.');
    undoEvent(e.ctx(), e.p, e.story, { ...e.cmd(), seq: e.p.history.currentBranch(e.story).head }, e.publish);
    return e;
}
const fileOf = (r: ExportResult): StoryFile => { assert.equal(r.kind, 'ok'); return (r as { file: StoryFile }).file; };
const saved = (e: E, story = e.story): StoryFile => JSON.parse(JSON.stringify(fileOf(exportStory(e.ctx(), e.p, story)))) as StoryFile;
const reseal = (e: E, f: StoryFile): StoryFile => { f.check.sum = e.p.archive.digest(canonical(f.story)); return f; };
/** Every row in the database, to see that a refusal writes nothing and an import changes no row that was there. */
function rows(file: string) {
    const db = new DatabaseSync(file, { readOnly: true });
    try { return new Map((db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all() as Array<{ name: string }>).map(t => [t.name, new Set(db.prepare(`SELECT * FROM "${t.name}"`).all().map(r => JSON.stringify(r)))])); } finally { db.close(); }
}

test('a copy plays exactly as the original: lines, revisions, branches, state, notes, reviews and settings', async () => {
    const e = await rich(), f = saved(e), before = rows(e.file);
    assert.ok(f.story.notes.length > 0 && f.story.reviews.length > 0 && f.story.branches.length === 2, 'the example has all of it');
    const r = importStory(e.ctx(), e.p, f, id());
    assert.ok(r.kind === 'ok', JSON.stringify(r));
    const copy = r.receipt.story.id, a = e.view(), b = viewStory(e.ctx(), e.p, copy)!;
    assert.equal(b.story.title, 'Kitchen (copy)');
    assert.deepEqual(b.messages.map(m => [m.role, m.text, m.seq, m.revisions]), a.messages.map(m => [m.role, m.text, m.seq, m.revisions]));
    assert.deepEqual(b.world, a.world); assert.deepEqual(b.modules, a.modules);
    const [was, now] = [e.p.history.branches(e.story), e.p.history.branches(copy)];
    assert.deepEqual(now.map(x => [x.forkSeq, x.head]), was.map(x => [x.forkSeq, x.head]));
    was.forEach((x, i) => {
        assert.equal(canonical(stateAt(e.p, now[i]!.id).world), canonical(stateAt(e.p, x.id).world), `branch ${i}`);
        assert.deepEqual(e.p.jobs.derivations(now[i]!.id).map(d => [d.kind, d.ofSeq]), e.p.jobs.derivations(x.id).map(d => [d.kind, d.ofSeq]));
        // Every note still points at a line of its own story.
        for (const d of e.p.jobs.derivations(now[i]!.id)) if (d.sourceRevision) assert.ok(e.p.history.events(now[i]!.id).some(ev => JSON.stringify(ev.body).includes(d.sourceRevision!)), 'a note of the copy names a revision of the copy');
    });
    assert.deepEqual(e.p.direction.reviews(copy, null).map(x => [x.status, x.finding.kind]), e.p.direction.reviews(e.story, null).map(x => [x.status, x.finding.kind]));
    assert.deepEqual(e.p.direction.settings(copy), e.p.direction.settings(e.story));
    // Nothing that was there was touched, and no id of the original stands in a row of the copy.
    const after = rows(e.file);
    for (const [t, had] of before) for (const row of had) assert.ok(after.get(t)!.has(row), `${t} lost or changed a row`);
    const old = new Set([e.story, ...f.story.branches, ...f.story.occurrences, ...f.story.revisions, ...f.story.events, ...f.story.reviews].map(x => (typeof x === 'string' ? x : x.id)));
    for (const [t, all] of after) for (const row of all) if (!before.get(t)!.has(row)) for (const x of row.match(/[0-9a-f]{8}-[0-9a-f-]{27}/g) ?? []) assert.ok(!old.has(x), `${t} of the copy names ${x} of the original`);
    // And saved again it is the same story.
    assert.equal(saved(e, copy).story.events.length, f.story.events.length);
});

test('the copy and the original go their own ways, and the copy can be played on', async () => {
    const e = await rich(), r = importStory(e.ctx(), e.p, saved(e), null);
    assert.ok(r.kind === 'ok');
    const b = e.p.history.currentBranch(r.receipt.story.id), head = `s${b.head}@${b.id}`, before = canonical(e.state());
    const undone = undoEvent(e.ctx(), e.p, r.receipt.story.id, { commandId: id(), expectedHead: head, seq: b.head }, e.publish);
    assert.equal(undone.kind, 'committed', JSON.stringify(undone));
    assert.ok(viewStory(e.ctx(), e.p, r.receipt.story.id)!.messages.some(m => m.text === 'I drink.'), 'what was taken back is there again, in the copy');
    assert.ok(!e.view().messages.some(m => m.text === 'I drink.'));
    const calls = e.models.count('extract');
    await e.work();
    assert.equal(e.models.count('extract'), calls, 'bringing a story back asks no model anything');
    assert.equal(canonical(e.state()), before);
    await e.turn('I go on.');
    assert.equal(viewStory(e.ctx(), e.p, r.receipt.story.id)!.messages.some(m => m.text === 'I go on.'), false);
});

test('another installation takes the file; whoever brings it back owns it, and the old owner is nobody there', async () => {
    const from = await rich(), to = setup({ narrate: { text: 'x' }, extract: NOTHING, review: { text: '{"claims":[]}' } });
    const f = saved(from), r = importStory(to.ctx(BLAIR), to.p, f, null);
    assert.ok(r.kind === 'ok', JSON.stringify(r));
    assert.equal(to.p.stories.role(r.receipt.story.id, BLAIR), 'owner');
    assert.equal(viewStory(to.ctx(ALEX), to.p, r.receipt.story.id), null);
    assert.equal(canonical(stateAt(to.p, to.p.history.currentBranch(r.receipt.story.id).id).world), canonical(from.state().world));
    assert.ok(!JSON.stringify(to.p.archive.read(r.receipt.story.id)).includes(ALEX));
});

test('the same file with the same key is one copy; the key with another file is a conflict', async () => {
    const e = await rich(), f = saved(e), key = id();
    const a = importStory(e.ctx(), e.p, f, key), b = importStory(e.ctx(), e.p, f, key);
    assert.ok(a.kind === 'ok' && b.kind === 'ok' && b.receipt.duplicate && a.receipt.story.id === b.receipt.story.id);
    const other = structuredClone(f); other.story.title = 'Other';
    assert.equal(importStory(e.ctx(), e.p, reseal(e, other), key).kind, 'conflict');
    assert.equal(e.p.stories.listFor(ALEX).length, 2);
});

test('text that looks like an id stays as it was written', async () => {
    const e = setup({ narrate: { text: 'x' }, extract: NOTHING, review: { text: '{"claims":[]}' } });
    await e.turn(`The note says ${e.view().branch.id}.`);
    const r = importStory(e.ctx(), e.p, saved(e), null);
    assert.ok(r.kind === 'ok');
    assert.equal(viewStory(e.ctx(), e.p, r.receipt.story.id)!.messages[0]!.text, `The note says ${e.view().branch.id}.`);
});

test('a file that is not whole or not true is refused with a reason, and nothing is written', async () => {
    const e = await rich(), good = saved(e), before = rows(e.file);
    const cases: Array<[string, RegExp, (f: any) => unknown]> = [
        ['not a story', /not a story saved/, () => ({ hello: 1 })], ['nothing', /not a story saved/, () => null], ['a list', /not a story saved/, () => [1]],
        ['newer', /newer Continuum/, f => ({ ...f, version: 3 })],
        ['a changed word', /damaged/, f => { f.story.revisions[0].text += '!'; return f; }],
        ['a missing part', /damaged/, f => { delete f.story.events; return f; }],
        ['deep nesting', /damaged/, f => { let x: any = {}; const top = x; for (let i = 0; i < 20_000; i++) x = x.a = {}; f.story.settings = top; return f; }],
        ['a gap', /gap/, f => { f.story.events.splice(2, 1); return reseal(e, f); }],
        ['a cut end', /end of its history/, f => { f.story.events.pop(); return reseal(e, f); }],
        ['a line without text', /text of a line/, f => { const last = f.story.revisions.at(-1).id; f.story.revisions = f.story.revisions.filter((r: any) => r.id !== last && r.parentId !== last); return reseal(e, f); }],
        ['a revision of another line', /no line|text of a line/, f => { f.story.revisions[0].occurrence = f.story.occurrences.at(-1).id; return reseal(e, f); }],
        ['two of one event', /twice/, f => { f.story.events[1].id = f.story.events[0].id; return reseal(e, f); }],
        ['no current branch', /branch it was on/, f => { f.story.current = id(); return reseal(e, f); }],
        ['a branch of itself', /branch does not follow/, f => { f.story.branches[0].parentId = f.story.branches[1].id; f.story.branches[0].forkSeq = 1; return reseal(e, f); }],
        ['a module it does not have', /cannot be played here/, f => { f.story.events[0].body.bundle[0].version = '99.0.0'; return reseal(e, f); }],
        ['a history that says something else', /come out here|cannot be played/, f => { const t = f.story.events.find((x: any) => x.body.type === 'turn.committed' && x.body.events?.length); t.body.events = []; return reseal(e, f); }],
    ];
    assert.equal(good.story.events[0]!.body.type, 'modules.changed');
    for (const [name, want, spoil] of cases) {
        const r = importStory(e.ctx(), e.p, spoil(structuredClone(good)), null);
        assert.ok(r.kind === 'refused', `${name}: ${r.kind}`);
        assert.match(r.reason, want, name);
    }
    assert.deepEqual(rows(e.file), before);
});

test('over HTTP: owners only, the name of the file, large bodies here and nowhere else, administrators for backups', async () => {
    const e = await rich(), dir = join(mkdtempSync(join(tmpdir(), 'cn2-backups-')), 'backups');
    const db = new DatabaseSync(e.file);
    for (const [who, name] of [[ALEX, 'Alex'], [BLAIR, 'Blair']] as const) db.prepare('UPDATE accounts SET password_hash = ?, admin = ? WHERE id = ?').run(await hashPassword(`${name} long password`), name === 'Alex' ? 1 : 0, who);
    db.prepare("INSERT INTO story_members (story_id, account_id, role) VALUES (?, ?, 'player')").run(e.story, BLAIR);
    db.prepare("UPDATE stories SET title = 'Kitchen: \"one\" / два' WHERE id = ?").run(e.story);
    db.close();
    const app = buildApp({ build: 'test', storage: e.store, logLevel: 'silent', ports: e.p, backups: fileBackups(dir, e.store.backup) });
    const as = async (name: string) => { const r = await app.inject({ method: 'POST', url: '/api/v2/sessions', payload: { name, password: `${name} long password` } }); assert.equal(r.statusCode, 201, r.body); return { cookie: String(r.headers['set-cookie']).split(';')[0]!, 'x-cn2-csrf': r.json().csrf as string }; };
    const alex = await as('Alex'), blair = await as('Blair'), url = `/api/v2/stories/${e.story}/export`;
    assert.equal((await app.inject({ url })).statusCode, 401);
    assert.equal((await app.inject({ url, headers: blair })).statusCode, 403, 'a player of the story does not get its secrets');
    assert.equal((await app.inject({ url: `/api/v2/stories/${id()}/export`, headers: alex })).statusCode, 404);
    const got = await app.inject({ url, headers: alex });
    assert.equal(got.statusCode, 200);
    assert.match(String(got.headers['content-disposition']), /^attachment; filename="story\.json"; filename\*=UTF-8''Kitchen%20one%20%D0%B4%D0%B2%D0%B0%202026-/);
    const json = { 'content-type': 'application/json' }, payload = got.body;
    assert.ok(payload.length > 0);
    assert.equal((await app.inject({ method: 'POST', url: '/api/v2/stories/import', headers: json, payload })).statusCode, 401);
    assert.equal((await app.inject({ method: 'POST', url: '/api/v2/stories/import', headers: { ...json, cookie: alex.cookie }, payload })).statusCode, 403, 'no CSRF token');
    const spaced = payload + ' '.repeat(300 * 1024); // larger than any other request may be
    const made = await app.inject({ method: 'POST', url: '/api/v2/stories/import', headers: { ...json, ...blair, 'idempotency-key': id() }, payload: spaced });
    assert.equal(made.statusCode, 201, made.body);
    assert.equal(made.json().branches, 2);
    assert.equal((await app.inject({ method: 'POST', url: '/api/v2/stories/import', headers: { ...json, ...blair }, payload: '{"format":"continuum-2-story","__proto__":{"x":1}}' })).statusCode, 400);

    assert.equal((await app.inject({ url: '/api/v2/admin/backups', headers: blair })).statusCode, 403);
    assert.equal((await app.inject({ method: 'POST', url: '/api/v2/admin/backups', headers: blair })).statusCode, 403);
    assert.deepEqual((await app.inject({ url: '/api/v2/admin/backups', headers: alex })).json(), { backups: [] });
    const b = await app.inject({ method: 'POST', url: '/api/v2/admin/backups', headers: alex });
    assert.equal(b.statusCode, 201, b.body);
    writeFileSync(join(dir, 'half.sqlite.part'), 'x'); // one that was cut off is not listed
    assert.deepEqual((await app.inject({ url: '/api/v2/admin/backups', headers: alex })).json().backups.map((x: { name: string }) => x.name), [b.json().name]);
    // The backup opens, and the story in it is the story.
    const copy = new DatabaseSync(join(dir, b.json().name as string), { readOnly: true });
    assert.equal((copy.prepare('PRAGMA integrity_check').get() as { integrity_check: string }).integrity_check, 'ok');
    assert.equal((copy.prepare('SELECT COUNT(*) AS n FROM events').get() as { n: number }).n, [...rows(e.file).get('events')!].length);
    copy.close();
    assert.equal(readdirSync(dir).length, 2);
    await app.close();
});

test('P14.3 story export and each restored table can be interrupted and retried', async () => {
    const e = await rich(), file = saved(e), before = rows(e.file);
    for (let cut = 0; cut <= Object.keys(file.check.states).length; cut++) {
        let n = 0;
        const archive = { ...e.p.archive, digest(text: string) {
            if (n++ === cut) throw new Error('interrupted');
            return e.p.archive.digest(text);
        } };
        assert.throws(() => exportStory(e.ctx(), { ...e.p, archive }, e.story), /interrupted/);
        assert.deepEqual(rows(e.file), before);
    }
    assert.throws(() => JSON.parse(JSON.stringify(file).slice(0,-1)), SyntaxError);
    assert.equal(importStory(e.ctx(),e.p,file,id()).kind,'ok');
    const baseline = rows(e.file), db = new DatabaseSync(e.file), key = id();
    try {
        for (const [table, data] of baseline) {
            if (data.size === before.get(table)?.size) continue;
            db.exec(`CREATE TRIGGER interrupt BEFORE INSERT ON "${table}" BEGIN SELECT RAISE(ABORT,'cut'); END`);
            assert.throws(() => importStory(e.ctx(),e.p,file,key), /cut/, table);
            db.exec('DROP TRIGGER interrupt');
            assert.deepEqual(rows(e.file),baseline,table);
        }
        assert.equal(importStory(e.ctx(),e.p,file,key).kind,'ok');
        const done = rows(e.file);
        importStory(e.ctx(),e.p,file,key);
        assert.deepEqual(rows(e.file),done);
    } finally { db.close(); e.store.close(); }
});
