// SQLite storage (ADR-0004): one file per installation, WAL, full sync, one writer connection per server.
// Migrations run once at startup inside a write transaction; a database written by a newer build is refused, so an
// older executable never runs against an incompatible schema (docs/DEPLOYMENT.md). Repositories arrive in P04.
import { DatabaseSync } from 'node:sqlite';
import type { Accounts, Sessions, Stories, StorageProbe, AccountRecord, SessionRecord, StoryRecord, Turns, StoredEvent } from '@cn2/application';
import type { Message, StoryEvent, StoryRole } from '@cn2/contracts';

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
    {
        id: 3, name: 'messages, attempts and story events', sql: `
CREATE TABLE messages (
  story_id TEXT NOT NULL REFERENCES stories(id) ON DELETE CASCADE, seq INTEGER NOT NULL, id TEXT NOT NULL UNIQUE,
  role TEXT NOT NULL CHECK (role IN ('player', 'reply')), text TEXT NOT NULL, attempt_id TEXT NOT NULL, created_at TEXT NOT NULL,
  PRIMARY KEY (story_id, seq)) STRICT;
CREATE TABLE attempts (
  id TEXT PRIMARY KEY, story_id TEXT NOT NULL REFERENCES stories(id) ON DELETE CASCADE, command_id TEXT NOT NULL,
  base_head TEXT NOT NULL, player_text TEXT NOT NULL, text TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL CHECK (status IN ('planned', 'committed', 'discarded')), reason TEXT, created_at TEXT NOT NULL,
  UNIQUE (story_id, command_id)) STRICT;
CREATE UNIQUE INDEX attempts_one_running ON attempts(story_id) WHERE status = 'planned';
CREATE TABLE story_events (
  story_id TEXT NOT NULL REFERENCES stories(id) ON DELETE CASCADE, id INTEGER NOT NULL, type TEXT NOT NULL, data TEXT NOT NULL,
  attempt_id TEXT, PRIMARY KEY (story_id, id)) STRICT;
CREATE TABLE story_heads (story_id TEXT PRIMARY KEY REFERENCES stories(id) ON DELETE CASCADE, seq INTEGER NOT NULL, last_event INTEGER NOT NULL) STRICT;` },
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
    turns: Turns;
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

    // The head is the seq of the latest committed message, as text ('m0' for an empty story). last_event numbers
    // the story's events; ids keep growing even when token events are dropped after a commit.
    const headRow = (storyId: string) => (one('SELECT seq, last_event FROM story_heads WHERE story_id = ?', storyId) as { seq: number; last_event: number } | undefined) ?? { seq: 0, last_event: 0 };
    const emit = (storyId: string, e: StoryEvent, attemptId: string | null): StoredEvent => {
        const h = headRow(storyId);
        const id = h.last_event + 1;
        db.prepare('INSERT INTO story_events (story_id, id, type, data, attempt_id) VALUES (?, ?, ?, ?, ?)').run(storyId, id, e.type, JSON.stringify(e.data), attemptId);
        db.prepare('INSERT INTO story_heads (story_id, seq, last_event) VALUES (?, ?, ?) ON CONFLICT(story_id) DO UPDATE SET last_event = excluded.last_event').run(storyId, h.seq, id);
        return { ...e, id } as StoredEvent;
    };
    const attemptRow = (id: string) => one('SELECT * FROM attempts WHERE id = ?', id);
    const discardIn = (storyId: string, attemptId: string, reason: 'interrupted' | 'failed' | 'stale'): StoredEvent => {
        const a = attemptRow(attemptId);
        if (!a) throw new Error('unknown attempt');
        db.prepare("UPDATE attempts SET status = 'discarded', reason = ? WHERE id = ? AND status = 'planned'").run(reason, attemptId);
        db.prepare("DELETE FROM story_events WHERE story_id = ? AND attempt_id = ? AND type = 'token'").run(storyId, attemptId);
        return emit(storyId, { type: 'discarded', data: { attemptId, commandId: String(a['command_id']), playerText: String(a['player_text']), reason } }, attemptId);
    };
    const turns: Turns = {
        head: storyId => `m${headRow(storyId).seq}`,
        messages: storyId => (db.prepare('SELECT id, role, text, seq FROM messages WHERE story_id = ? ORDER BY seq').all(storyId) as Row[])
            .map(r => ({ id: String(r['id']), role: r['role'] as Message['role'], text: String(r['text']), seq: Number(r['seq']) })),
        running: storyId => {
            const a = one("SELECT * FROM attempts WHERE story_id = ? AND status = 'planned'", storyId);
            return a ? { attemptId: String(a['id']), commandId: String(a['command_id']), playerText: String(a['player_text']), text: String(a['text']) } : null;
        },
        lastEventId: storyId => headRow(storyId).last_event,
        firstEventId: storyId => Number((one('SELECT COALESCE(MIN(id), 0) AS v FROM story_events WHERE story_id = ?', storyId) as { v: number }).v),
        begin: (storyId, a) => tx(() => {
            const known = one('SELECT id FROM attempts WHERE story_id = ? AND command_id = ?', storyId, a.commandId);
            if (known) return { kind: 'duplicate' as const, attemptId: String(known['id']) };
            const running = one("SELECT id FROM attempts WHERE story_id = ? AND status = 'planned'", storyId);
            if (running) return { kind: 'busy' as const, attemptId: String(running['id']) };
            const head = `m${headRow(storyId).seq}`;
            if (a.expectedHead !== head) return { kind: 'stale' as const, head };
            db.prepare("INSERT INTO attempts (id, story_id, command_id, base_head, player_text, status, created_at) VALUES (?, ?, ?, ?, ?, 'planned', ?)").run(a.attemptId, storyId, a.commandId, head, a.playerText, a.now);
            const event = emit(storyId, { type: 'started', data: { attemptId: a.attemptId, commandId: a.commandId, playerText: a.playerText, head } }, a.attemptId);
            return { kind: 'started' as const, attemptId: a.attemptId, event };
        }),
        token: (storyId, attemptId, text) => tx(() => {
            db.prepare("UPDATE attempts SET text = text || ? WHERE id = ? AND status = 'planned'").run(text, attemptId);
            return emit(storyId, { type: 'token', data: { attemptId, text } }, attemptId);
        }),
        commit: (storyId, attemptId, ids, now) => tx(() => {
            const a = attemptRow(attemptId);
            if (!a || a['status'] !== 'planned') throw new Error('the attempt is not running');
            const h = headRow(storyId);
            if (a['base_head'] !== `m${h.seq}`) return discardIn(storyId, attemptId, 'stale');
            const insert = db.prepare('INSERT INTO messages (story_id, seq, id, role, text, attempt_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)');
            insert.run(storyId, h.seq + 1, ids.player, 'player', String(a['player_text']), attemptId, now);
            insert.run(storyId, h.seq + 2, ids.reply, 'reply', String(a['text']), attemptId, now);
            db.prepare("UPDATE attempts SET status = 'committed' WHERE id = ?").run(attemptId);
            db.prepare('INSERT INTO story_heads (story_id, seq, last_event) VALUES (?, ?, ?) ON CONFLICT(story_id) DO UPDATE SET seq = excluded.seq').run(storyId, h.seq + 2, h.last_event);
            db.prepare("DELETE FROM story_events WHERE story_id = ? AND attempt_id = ? AND type = 'token'").run(storyId, attemptId);
            const messages: Message[] = [
                { id: ids.player, role: 'player', text: String(a['player_text']), seq: h.seq + 1 },
                { id: ids.reply, role: 'reply', text: String(a['text']), seq: h.seq + 2 },
            ];
            return emit(storyId, { type: 'committed', data: { attemptId, head: `m${h.seq + 2}`, messages } }, attemptId);
        }),
        discard: (storyId, attemptId, reason) => tx(() => discardIn(storyId, attemptId, reason)),
        unfinished: () => (db.prepare("SELECT story_id, id FROM attempts WHERE status = 'planned'").all() as Row[]).map(r => ({ storyId: String(r['story_id']), attemptId: String(r['id']) })),
        eventsAfter: (storyId, after, limit) => (db.prepare('SELECT id, type, data FROM story_events WHERE story_id = ? AND id > ? ORDER BY id LIMIT ?').all(storyId, after, limit) as Row[])
            .map(r => ({ id: Number(r['id']), type: r['type'], data: JSON.parse(String(r['data'])) }) as StoredEvent),
    };

    return {
        file,
        accounts,
        sessions,
        stories,
        turns,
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
