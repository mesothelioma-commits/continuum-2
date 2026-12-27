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
