// SQLite storage (ADR-0004): one file per installation, WAL, full sync, one writer connection per server.
// Migrations run once at startup inside a write transaction; a database written by a newer build is refused, so an
// older executable never runs against an incompatible schema (docs/DEPLOYMENT.md). Repositories arrive in P04.
import { DatabaseSync } from 'node:sqlite';
import type { Accounts, Sessions, Stories, StorageProbe, AccountRecord, SessionRecord, StoryRecord } from '@cn2/application';
import type { StoryRole } from '@cn2/contracts';

export const PRAGMAS = ['journal_mode = WAL', 'synchronous = FULL', 'foreign_keys = ON', 'busy_timeout = 5000'] as const;

export type Migration = Readonly<{ id: number; name: string; sql: string }>;

export const MIGRATIONS: readonly Migration[] = [
    { id: 1, name: 'installation', sql: 'CREATE TABLE installation (key TEXT PRIMARY KEY, value TEXT NOT NULL) STRICT;' },
    {
        id: 2, name: 'accounts, sessions and stories', sql: `
CREATE TABLE accounts (
  id TEXT PRIMARY KEY, name TEXT NOT NULL UNIQUE COLLATE NOCASE, password_hash TEXT NOT NULL,
  auth_epoch INTEGER NOT NULL DEFAULT 1, disabled INTEGER NOT NULL DEFAULT 0 CHECK (disabled IN (0, 1)), created_at TEXT NOT NULL) STRICT;
CREATE TABLE sessions (
  token_hash TEXT PRIMARY KEY, account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE, csrf TEXT NOT NULL,
  auth_epoch INTEGER NOT NULL, created_at TEXT NOT NULL, expires_at TEXT NOT NULL) STRICT;
CREATE INDEX sessions_account ON sessions(account_id);
CREATE TABLE stories (
  id TEXT PRIMARY KEY, owner_id TEXT NOT NULL REFERENCES accounts(id), title TEXT NOT NULL, created_at TEXT NOT NULL,
  create_key TEXT, UNIQUE (owner_id, create_key)) STRICT;
CREATE TABLE story_members (
  story_id TEXT NOT NULL REFERENCES stories(id) ON DELETE CASCADE, account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK (role IN ('owner', 'player', 'viewer')), PRIMARY KEY (story_id, account_id)) STRICT;
CREATE INDEX story_members_account ON story_members(account_id);` },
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
    accounts: Accounts;
    sessions: Sessions;
    stories: Stories;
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

    const tx = <T>(f: () => T): T => {
        db.exec('BEGIN IMMEDIATE');
        try { const r = f(); db.exec('COMMIT'); return r; } catch (e) { db.exec('ROLLBACK'); throw e; }
    };
    type Row = Record<string, string | number | null>;
    const account = (r: Row | undefined): AccountRecord | null => r ? { id: String(r['id']), name: String(r['name']), passwordHash: String(r['password_hash']), authEpoch: Number(r['auth_epoch']), disabled: r['disabled'] === 1, createdAt: String(r['created_at']) } : null;
    const session = (r: Row | undefined): SessionRecord | null => r ? { tokenHash: String(r['token_hash']), accountId: String(r['account_id']), csrf: String(r['csrf']), authEpoch: Number(r['auth_epoch']), createdAt: String(r['created_at']), expiresAt: String(r['expires_at']) } : null;
    const story = (r: Row | undefined): StoryRecord | null => r ? { id: String(r['id']), ownerId: String(r['owner_id']), title: String(r['title']), createdAt: String(r['created_at']) } : null;
    const one = (sql: string, ...args: Array<string | number>) => db.prepare(sql).get(...args) as Row | undefined;

    const accounts: Accounts = {
        create: a => { db.prepare('INSERT INTO accounts (id, name, password_hash, auth_epoch, disabled, created_at) VALUES (?, ?, ?, ?, ?, ?)').run(a.id, a.name, a.passwordHash, a.authEpoch, a.disabled ? 1 : 0, a.createdAt); },
        byName: name => account(one('SELECT * FROM accounts WHERE name = ?', name)),
        byId: id => account(one('SELECT * FROM accounts WHERE id = ?', id)),
    };
    const sessions: Sessions = {
        create: s => { db.prepare('INSERT INTO sessions (token_hash, account_id, csrf, auth_epoch, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?)').run(s.tokenHash, s.accountId, s.csrf, s.authEpoch, s.createdAt, s.expiresAt); },
        get: h => session(one('SELECT * FROM sessions WHERE token_hash = ?', h)),
        delete: h => { db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(h); },
    };
    const stories: Stories = {
        create: (s, key) => tx(() => {
            if (key !== null) {
                const existing = story(one('SELECT * FROM stories WHERE owner_id = ? AND create_key = ?', s.ownerId, key));
                if (existing) return existing;
            }
            db.prepare('INSERT INTO stories (id, owner_id, title, created_at, create_key) VALUES (?, ?, ?, ?, ?)').run(s.id, s.ownerId, s.title, s.createdAt, key);
            db.prepare("INSERT INTO story_members (story_id, account_id, role) VALUES (?, ?, 'owner')").run(s.id, s.ownerId);
            return s;
        }),
        get: id => story(one('SELECT * FROM stories WHERE id = ?', id)),
        role: (storyId, accountId) => {
            const r = one('SELECT role FROM story_members WHERE story_id = ? AND account_id = ?', storyId, accountId);
            return r ? (r['role'] as StoryRole) : null;
        },
        listFor: accountId => (db.prepare('SELECT s.*, m.role FROM stories s JOIN story_members m ON m.story_id = s.id WHERE m.account_id = ? ORDER BY s.created_at, s.id').all(accountId) as Row[])
            .map(r => ({ ...story(r)!, role: r['role'] as StoryRole })),
    };

    return {
        file,
        accounts,
        sessions,
        stories,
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
