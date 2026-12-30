import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { openStore, MIGRATIONS, type Migration } from '@cn2/persistence';

const file = () => join(mkdtempSync(join(tmpdir(), 'cn2-store-')), 'continuum.sqlite');
const now = new Date('2026-01-01T09:00:00Z');

test('migrations apply once, in order', async () => {
    const s = openStore(file());
    assert.deepEqual(s.migrate(now), MIGRATIONS.map(m => m.id));
    assert.deepEqual(s.migrate(now), []);
    assert.deepEqual(await s.check(), { ok: true, detail: `schema version ${MIGRATIONS.length}` });
    s.close();
});

test('a failing migration rolls back entirely: no partial tables, version unchanged, not ready', async () => {
    const f = file();
    const broken: Migration[] = [...MIGRATIONS, { id: MIGRATIONS.length + 1, name: 'half', sql: 'CREATE TABLE half (a TEXT) STRICT; CREATE TABLE half (b TEXT) STRICT;' }];
    const s = openStore(f, broken);
    assert.throws(() => s.migrate(now), /already exists/);
    assert.equal(s.version(), 0);
    assert.equal((await s.check()).ok, false);
    s.close();
    const again = openStore(f);
    assert.deepEqual(again.migrate(now), MIGRATIONS.map(m => m.id));
    again.close();
});

test('the database file is left in WAL mode', () => {
    const f = file();
    const s = openStore(f);
    s.migrate(now);
    s.close();
    const db = new DatabaseSync(f);
    assert.equal((db.prepare('PRAGMA journal_mode').get() as { journal_mode: string }).journal_mode, 'wal');
    db.close();
});

test('P16 migration 22 reads schema 21 trace JSON without rewriting the original', () => {
    const f = file(), old = openStore(f, MIGRATIONS.slice(0, 21));
    old.migrate(now);
    const ownerId = crypto.randomUUID(), id = crypto.randomUUID(), createdAt = now.toISOString();
    old.accounts.create({ id: ownerId, name: 'Test', passwordHash: 'unused', authEpoch: 1, disabled: false, createdAt });
    old.stories.create({ id, ownerId, title: 'Test', createdAt }, null, crypto.randomUUID());
    old.close();
    const db = new DatabaseSync(f);
    const trace = { manifest: null, steps: [], edits: [], notes: ['Earlier'] };
    db.prepare('INSERT INTO traces (key, story_id, body, created_at) VALUES (?, ?, ?, ?)').run('test', id, JSON.stringify(trace), createdAt);
    db.close();
    const upgraded = openStore(f);
    try {
        assert.equal(upgraded.migrate(now)[0], 22);
        assert.deepEqual(upgraded.direction.trace(id, 'test')?.trace, trace);
    } finally { upgraded.close(); }
});
