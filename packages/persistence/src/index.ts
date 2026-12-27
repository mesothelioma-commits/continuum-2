// SQLite storage (ADR-0004): one file per installation, WAL, full sync, one writer connection per server.
// Migrations run once at startup inside a write transaction; a database written by a newer build is refused, so an
// older executable never runs against an incompatible schema (docs/DEPLOYMENT.md). Repositories arrive in P04.
import { DatabaseSync } from 'node:sqlite';
import type { StorageProbe } from '@cn2/application';

export const PRAGMAS = ['journal_mode = WAL', 'synchronous = FULL', 'foreign_keys = ON', 'busy_timeout = 5000'] as const;

export type Migration = Readonly<{ id: number; name: string; sql: string }>;

export const MIGRATIONS: readonly Migration[] = [
    { id: 1, name: 'installation', sql: 'CREATE TABLE installation (key TEXT PRIMARY KEY, value TEXT NOT NULL) STRICT;' },
];
export const SCHEMA_VERSION = MIGRATIONS.length;

export class NewerSchemaError extends Error {
    found: number;
    constructor(found: number, expected: number) {
        super(`The database has schema version ${found}, newer than this build's ${expected}. Run a newer build or restore a matching backup.`);
        this.found = found;
    }
}

export type Store = StorageProbe & Readonly<{
    file: string;
    /** Apply missing migrations in one transaction. Returns the ids applied. */
    migrate(now: Date): number[];
    version(): number;
    close(): void;
}>;

export function openStore(file: string, migrations: readonly Migration[] = MIGRATIONS): Store {
    const db = new DatabaseSync(file);
    for (const p of PRAGMAS) db.exec(`PRAGMA ${p}`);
    db.exec('CREATE TABLE IF NOT EXISTS schema_migrations (id INTEGER PRIMARY KEY, name TEXT NOT NULL, applied_at TEXT NOT NULL) STRICT');
    const expected = migrations.length;
    const version = () => Number((db.prepare('SELECT COALESCE(MAX(id), 0) AS v FROM schema_migrations').get() as { v: number }).v);

    return {
        file,
        version,
        migrate(now) {
            db.exec('BEGIN IMMEDIATE');
            try {
                const have = version();
                if (have > expected) throw new NewerSchemaError(have, expected);
                const applied: number[] = [];
                for (const m of migrations.filter(x => x.id > have)) {
                    db.exec(m.sql);
                    db.prepare('INSERT INTO schema_migrations (id, name, applied_at) VALUES (?, ?, ?)').run(m.id, m.name, now.toISOString());
                    applied.push(m.id);
                }
                db.exec('COMMIT');
                return applied;
            } catch (e) {
                db.exec('ROLLBACK');
                throw e;
            }
        },
        async check() {
            try {
                const quick = (db.prepare('PRAGMA quick_check').get() as { quick_check: string }).quick_check;
                if (quick !== 'ok') return { ok: false, detail: 'integrity check failed' };
                const v = version();
                if (v !== expected) return { ok: false, detail: `schema version ${v}, expected ${expected}` };
                db.exec('BEGIN IMMEDIATE'); // proves the file is writable and the write lock can be taken
                db.exec('ROLLBACK');
                return { ok: true, detail: `schema version ${v}` };
            } catch {
                return { ok: false, detail: 'storage unavailable' };
            }
        },
        close() { db.close(); },
    };
}
