// SQLite storage (ADR-0004): one file per installation, WAL, full sync, one writer connection per server.
// Migrations run once at startup inside a write transaction; a database written by a newer build is refused, so an
// older executable never runs against an incompatible schema (docs/DEPLOYMENT.md). Every repository method is one
// transaction; history events and revisions are immutable (enforced by triggers as well as by the code).
import { encodeTrace, decodeTrace } from './trace.ts';
import { DatabaseSync } from 'node:sqlite';
import { createHash, randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, rmSync } from 'node:fs';
import { dirname } from 'node:path';
import type {
    Accounts, AccountRecord, Archive, AttemptStatus, BranchRecord, Clock, Commit, Ids, Ports, CommitResult, History, JobRecord, JobState, Jobs, JobSpec, Lease,
    Worlds, WorldChoices, WorldEntry, WorldMember, WorldMode, WorldRecord,
    Admins, Assignment, CallReceipt, Connection, Limit, ModelStore, Pause, Spending,
    StorySettings, Derivation, Direction, DiscardReason, ReviewRecord, TraceRecord,
    PartyRecord, PartyStore, PreferenceStore, Library, LibraryRecord, NoteRecord, Notes, PreviewRecord, RevisionRecord, SessionRecord, Sessions, StorageProbe, StoredEvent, Stories, StoryRecord, Turns, TurnState, Watching, WatchingStore,
} from '@cn2/application';
import { limitProblem } from '@cn2/application';
import { canonical, type EventBody, type HistoryEvent, type State } from '@cn2/core';
import type { ModelRouting, PartyDelivery, PartyVersion, Message, StoryContents, StoryEvent, StoryRole } from '@cn2/contracts';
import { MIGRATIONS, type Migration } from './migrations.ts';

export { MIGRATIONS, type Migration } from './migrations.ts';
export const SCHEMA_VERSION = MIGRATIONS.length;
export const PRAGMAS = ['journal_mode = WAL', 'synchronous = FULL', 'foreign_keys = ON', 'busy_timeout = 5000'] as const;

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
    history: History;
    turns: Turns;
    jobs: Jobs;
    direction: Direction;
    admins: Admins & { set(accountId: string, admin: boolean): boolean };
    models: ModelStore;
    worlds: Worlds;
    notes: Notes;
    parties: PartyStore;
    preferences: PreferenceStore;
    assets: Ports['assets'];
    library: Library;
    watching: WatchingStore;
    archive: Archive;
    /** Apply missing migrations in one transaction. Returns the ids applied. */
    migrate(now: Date): number[];
    version(): number;
    /** A consistent copy of the whole database (VACUUM INTO), checked before it is reported done. */
    backup(file: string): void;
    expireDrafts(now: Date): void;
    close(): void;
}>;

const sha256 = (t: string) => createHash('sha256').update(t).digest('hex');
/** The version a page sees: the sequence and the branch it is on (ce9ebc9 audit A01; the same as headText in @cn2/application). */
const headOf = (seq: number, branchId: string) => `s${seq}@${branchId}`;
/** Accounts of turns are kept this long: they say what a prompt held, which is only of use while it is fresh. */
export const TRACE_DAYS = 30;
const statusOf = (s: unknown): AttemptStatus => (s === 'planned' ? 'running' : s === 'committed' ? 'committed' : 'discarded');
type Row = Record<string, string | number | null>;

export function openStore(file: string, migrations: readonly Migration[] = MIGRATIONS): Store {
    const db = new DatabaseSync(file);
    for (const p of PRAGMAS) db.exec(`PRAGMA ${p}`);
    db.exec('CREATE TABLE IF NOT EXISTS schema_migrations (id INTEGER PRIMARY KEY, name TEXT NOT NULL, applied_at TEXT NOT NULL) STRICT');
    const expected = migrations.length;
    const version = () => Number((db.prepare('SELECT COALESCE(MAX(id), 0) AS v FROM schema_migrations').get() as { v: number }).v);

    let depth = 0;
    const tx = <T>(f: () => T): T => {
        if (depth > 0) return f(); // already inside this connection's transaction
        db.exec('BEGIN IMMEDIATE');
        depth++;
        try { const r = f(); db.exec('COMMIT'); return r; } catch (e) { db.exec('ROLLBACK'); throw e; } finally { depth--; }
    };
    const one = (sql: string, ...args: Array<string | number | null>) => db.prepare(sql).get(...args) as Row | undefined;
    const all = (sql: string, ...args: Array<string | number | null>) => db.prepare(sql).all(...args) as Row[];
    const run = (sql: string, ...args: Array<string | number | null>) => db.prepare(sql).run(...args);

    // ---- accounts, sessions, stories ----
    const account = (r: Row | undefined): AccountRecord | null => r ? { id: String(r['id']), name: String(r['name']), passwordHash: String(r['password_hash']), authEpoch: Number(r['auth_epoch']), disabled: r['disabled'] === 1, createdAt: String(r['created_at']) } : null;
    const session = (r: Row | undefined): SessionRecord | null => r ? { tokenHash: String(r['token_hash']), accountId: String(r['account_id']), csrf: String(r['csrf']), authEpoch: Number(r['auth_epoch']), createdAt: String(r['created_at']), expiresAt: String(r['expires_at']) } : null;
    const story = (r: Row | undefined): StoryRecord | null => r ? { id: String(r['id']), ownerId: String(r['owner_id']), title: String(r['title']), createdAt: String(r['created_at']) } : null;

    const accounts: Accounts = {
        create: a => { run('INSERT INTO accounts (id, name, password_hash, auth_epoch, disabled, created_at) VALUES (?, ?, ?, ?, ?, ?)', a.id, a.name, a.passwordHash, a.authEpoch, a.disabled ? 1 : 0, a.createdAt);
            // The first account runs the installation (migration 7); the rest are made administrators by name (admin.ts).
            if (version() >= 7) run('UPDATE accounts SET admin = 1 WHERE id = ? AND (SELECT COUNT(*) FROM accounts) = 1', a.id);
        },
        byName: name => account(one('SELECT * FROM accounts WHERE name = ?', name)),
        byId: id => account(one('SELECT * FROM accounts WHERE id = ?', id)),
        list: () => all('SELECT a.*, (SELECT COUNT(*) FROM stories s WHERE s.owner_id = a.id AND s.trashed_at IS NULL) AS n, (SELECT MAX(created_at) FROM sessions x WHERE x.account_id = a.id) AS seen FROM accounts a ORDER BY a.created_at, a.name')
            .map(r => ({ id: String(r['id']), name: String(r['name']), disabled: r['disabled'] === 1, createdAt: String(r['created_at']), admin: r['admin'] === 1, stories: Number(r['n']), lastSignIn: r['seen'] === null ? null : String(r['seen']) })),
        change: (id, x, keep) => tx(() => {
            const was = one('SELECT * FROM accounts WHERE id = ?', id);
            if (!was) return 'missing';
            const admin = x.admin ?? was['admin'] === 1, disabled = x.disabled ?? was['disabled'] === 1;
            if (was['admin'] === 1 && was['disabled'] === 0 && (!admin || disabled) && !one('SELECT 1 AS x FROM accounts WHERE admin = 1 AND disabled = 0 AND id <> ?', id)) return 'last-admin';
            run('UPDATE accounts SET admin = ?, disabled = ?, password_hash = ? WHERE id = ?', admin ? 1 : 0, disabled ? 1 : 0, x.passwordHash ?? String(was['password_hash']), id);
            if (x.passwordHash !== undefined || x.renew || (disabled && was['disabled'] === 0)) {
                run('UPDATE accounts SET auth_epoch = auth_epoch + 1 WHERE id = ?', id);
                run('DELETE FROM sessions WHERE account_id = ? AND token_hash <> ?', id, keep ?? '');
                if (keep) run('UPDATE sessions SET auth_epoch = ? WHERE token_hash = ? AND account_id = ?', Number(was['auth_epoch']) + 1, keep, id);
            }
            return 'ok';
        }),
    };
    const sessions: Sessions = {
        create: s => { run('INSERT INTO sessions (token_hash, account_id, csrf, auth_epoch, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?)', s.tokenHash, s.accountId, s.csrf, s.authEpoch, s.createdAt, s.expiresAt); },
        get: h => session(one('SELECT * FROM sessions WHERE token_hash = ?', h)),
        delete: h => { run('DELETE FROM sessions WHERE token_hash = ?', h); },
    };
    /** What a creation key was used for before, if it was. */
    const madeWith = (ownerId: string, key: string | null, digest?: string) => {
        const row = key === null ? undefined : one('SELECT * FROM stories WHERE owner_id = ? AND create_key = ?', ownerId, key);
        if (!row) return null;
        // A story made before digests were kept (null) answers a repeated key as it always did.
        const same = row['create_digest'] === null || digest === undefined || row['create_digest'] === sha256(digest);
        return same ? { kind: 'existing' as const, story: story(row)! } : { kind: 'conflict' as const };
    };
    const stories: Stories = {
        create: (s, key, mainBranchId, initial, digest) => tx(() => {
            const known = madeWith(s.ownerId, key, digest);
            if (known) return known;
            if (digest === undefined) run('INSERT INTO stories (id, owner_id, title, created_at, create_key) VALUES (?, ?, ?, ?, ?)', s.id, s.ownerId, s.title, s.createdAt, key);
            else run('INSERT INTO stories (id, owner_id, title, created_at, create_key, create_digest) VALUES (?, ?, ?, ?, ?, ?)', s.id, s.ownerId, s.title, s.createdAt, key, sha256(digest));
            run("INSERT INTO story_members (story_id, account_id, role) VALUES (?, ?, 'owner')", s.id, s.ownerId);
            run('INSERT INTO branches (id, story_id, head, created_at) VALUES (?, ?, 0, ?)', mainBranchId, s.id, s.createdAt);
            run('INSERT INTO story_current (story_id, branch_id) VALUES (?, ?)', s.id, mainBranchId);
            (initial === null || initial === undefined ? [] : 'body' in initial ? [initial] : initial).forEach((x, i) => { commitIn({ branchId: mainBranchId, expectedHead: i, eventId: x.eventId, body: x.body, actorId: s.ownerId, now: s.createdAt, command: null }); });
            return { kind: 'created' as const, story: s };
        }),
        get: id => story(one('SELECT * FROM stories WHERE id = ?', id)),
        role: (storyId, accountId) => {
            const r = one('SELECT m.role FROM story_members m JOIN stories s ON s.id = m.story_id WHERE m.story_id = ? AND m.account_id = ? AND s.trashed_at IS NULL', storyId, accountId);
            return r ? (r['role'] as StoryRole) : null;
        },
        members: id => Number(one('SELECT COUNT(*) AS n FROM story_members WHERE story_id = ?', id)?.['n'] ?? 0),
        listFor: (accountId, only) => all(`SELECT s.*, m.role, m.pinned, m.archived_at, COALESCE(m.played_at, s.created_at) AS played, b.name AS branch,
  (SELECT COUNT(*) FROM branches x WHERE x.story_id = s.id AND x.archived_at IS NULL AND NOT (x.again = 1 AND x.head = x.fork_seq AND x.id <> c.branch_id)) AS branches
  FROM stories s JOIN story_members m ON m.story_id = s.id JOIN story_current c ON c.story_id = s.id JOIN branches b ON b.id = c.branch_id WHERE m.account_id = ? AND (? IS NULL OR s.id = ?) ORDER BY played DESC, s.created_at DESC, s.id`, accountId, only ?? null, only ?? null)
            .map(r => ({ ...story(r)!, role: r['role'] as StoryRole, playedAt: String(r['played']), pinned: r['pinned'] === 1, archivedAt: r['archived_at'] === null ? null : String(r['archived_at']), trashedAt: r['trashed_at'] === null ? null : String(r['trashed_at']), branch: r['branch'] === null ? null : String(r['branch']), branches: Number(r['branches']) })),
        change: (id, accountId, x) => tx(() => {
            if (x.title !== undefined) run('UPDATE stories SET title = ? WHERE id = ?', x.title, id);
            if (x.trashedAt !== undefined) run('UPDATE stories SET trashed_at = ? WHERE id = ?', x.trashedAt, id);
            if (x.pinned !== undefined) run('UPDATE story_members SET pinned = ? WHERE story_id = ? AND account_id = ?', x.pinned ? 1 : 0, id, accountId);
            if (x.archivedAt !== undefined) run('UPDATE story_members SET archived_at = ? WHERE story_id = ? AND account_id = ?', x.archivedAt, id, accountId);
        }),
        size: id => {
            const n = (sql: string) => Number(one(sql, id)!['n']);
            return { turns: n("SELECT COUNT(*) AS n FROM events e JOIN branches b ON b.id = e.branch_id WHERE b.story_id = ? AND e.type = 'turn.committed'"), branches: n('SELECT COUNT(*) AS n FROM branches WHERE story_id = ?'), notes: n('SELECT COUNT(*) AS n FROM player_notes WHERE story_id = ?') };
        },
        purge: id => tx(() => {
            resetReads();
            // Rows refer to each other in circles (a branch to its parent, a line to its branch): checked once all are gone.
            db.exec('PRAGMA defer_foreign_keys = ON');
            for (const t of ['previews', 'attempts', 'revisions', 'occurrences']) run(`DELETE FROM ${t} WHERE story_id = ?`, id);
            run('DELETE FROM stories WHERE id = ?', id);
        }),
        twins: (accountId, digest, branchIds) => all(`SELECT s.id, s.title, s.trashed_at, s.create_digest = ? AS restored FROM stories s WHERE s.owner_id = ? AND (s.create_digest = ? OR s.id IN (SELECT story_id FROM branches WHERE id IN (SELECT value FROM json_each(?)))) ORDER BY s.created_at`, sha256(digest), accountId, sha256(digest), JSON.stringify(branchIds))
            .map(r => ({ id: String(r['id']), title: String(r['title']), how: r['restored'] === 1 ? 'restored' as const : 'original' as const, trashed: r['trashed_at'] !== null })),
    };

    // ---- history ----
    const branchOf = (r: Row | undefined): BranchRecord | null => r ? { id: String(r['id']), storyId: String(r['story_id']), parentId: r['parent_id'] === null ? null : String(r['parent_id']), forkSeq: r['fork_seq'] === null ? null : Number(r['fork_seq']), head: Number(r['head']), createdAt: String(r['created_at']), name: r['name'] === null ? null : String(r['name']), archivedAt: r['archived_at'] === null ? null : String(r['archived_at']), again: Number(r['again']) === 1 } : null;
    const getBranch = (id: string) => branchOf(one('SELECT * FROM branches WHERE id = ?', id));
    /** The branch's lineage: [branch, its parent up to the fork, ...], each with the last seq it contributes. */
    const lineage = (id: string, upTo: number): Array<{ id: string; upTo: number }> => {
        const out: Array<{ id: string; upTo: number }> = [];
        let b = getBranch(id), limit = upTo;
        while (b) {
            out.push({ id: b.id, upTo: limit });
            if (b.parentId === null || b.forkSeq === null) break;
            limit = Math.min(limit, b.forkSeq);
            b = getBranch(b.parentId);
        }
        return out;
    };
    // Immutable rows only, per open connection. Never retain a view, role, note or permission.
    // External commits and local purge discard both caches. Never publish uncommitted rows.
    let recent: { branch: string; events: HistoryEvent[] } | undefined;
    const texts = new Map<string, RevisionRecord | string>();
    let dataVersion = -1;
    const resetReads = () => { recent = undefined; texts.clear(); };
    const reusable = () => {
        if (depth) return false;
        const version = Number(one('PRAGMA data_version')!['data_version']);
        if (version !== dataVersion) { resetReads(); dataVersion = version; }
        return true;
    };
    function immutable<T>(value: T): T {
        if (value && typeof value === 'object') {
            for (const x of Object.values(value)) immutable(x);
            Object.freeze(value);
        }
        return value;
    }
    const eventsOf = (branchId: string, upTo?: number, cold = false): HistoryEvent[] => {
        const b = getBranch(branchId);
        if (!b) return [];
        const target = Math.min(upTo ?? b.head, b.head);
        const keep = !cold && target >= 250 && target <= 30000 && reusable();
        const prefix = keep && recent?.branch === branchId ? recent.events : [];
        if (prefix.length >= target && keep) return prefix.slice(0, target);
        const out = prefix.slice();
        // Oldest ancestor first: each part supplies the seqs after the previous part's limit, up to its own.
        let from = out.length;
        for (const part of lineage(branchId, target).reverse()) {
            if (part.upTo <= from) continue;
            for (const r of all('SELECT seq, id, body FROM events WHERE branch_id = ? AND seq > ? AND seq <= ? ORDER BY seq', part.id, from, part.upTo)) {
                out.push({ seq: Number(r['seq']), id: String(r['id']), body: JSON.parse(String(r['body'])) as EventBody });
            }
            from = part.upTo;
        }
        if (keep && out.length === target) {
            for (let i = prefix.length; i < out.length; i++) immutable(out[i]);
            recent = { branch: branchId, events: out.slice() };
        }
        return out;
    };
    const revisionOf = (r: Row | undefined): RevisionRecord | null => r ? { id: String(r['id']), occurrence: String(r['occurrence_id']), text: String(r['text']), source: r['source'] as RevisionRecord['source'], parentId: r['parent_id'] === null ? null : String(r['parent_id']), createdAt: String(r['created_at']) } : null;

    const receiptOf = (principal: string, branchId: string, key: string, digest: string): { kind: 'duplicate'; seq: number } | { kind: 'conflict' } | null => {
        const known = one('SELECT digest, result FROM commands WHERE principal_id = ? AND branch_id = ? AND key = ?', principal, branchId, key);
        if (!known) return null;
        if (known['digest'] !== 'legacy' && known['digest'] !== sha256(digest)) return { kind: 'conflict' };
        return { kind: 'duplicate', seq: Number((JSON.parse(String(known['result'])) as { seq?: number }).seq ?? 0) };
    };
    const previewOf = (r: Row | undefined): PreviewRecord | null => r ? {
        token: String(r['token']), storyId: String(r['story_id']), branchId: String(r['branch_id']), principal: String(r['principal_id']), head: Number(r['head']),
        body: JSON.parse(String(r['body'])) as EventBody, createdAt: String(r['created_at']), expiresAt: String(r['expires_at']), consumedAt: r['consumed_at'] === null ? null : String(r['consumed_at']),
    } : null;

    const commitIn = (c: Commit): CommitResult => {
        const b = getBranch(c.branchId);
        if (!b) throw new Error('unknown branch');
        if (c.command) {
            const known = receiptOf(c.command.principal, c.branchId, c.command.key, c.command.digest);
            if (known) return known;
        }
        if (b.head !== c.expectedHead) return { kind: 'stale', head: b.head };
        if (c.preview !== undefined && Number(run('UPDATE previews SET consumed_at = ? WHERE token = ? AND branch_id = ? AND head = ? AND consumed_at IS NULL', c.now, c.preview, b.id, b.head).changes) !== 1) return { kind: 'conflict' };
        if (c.kept !== undefined && Number(run("UPDATE attempts SET status = 'committed' WHERE id = ? AND branch_id = ? AND base_seq = ? AND status = 'discarded'", c.kept, b.id, b.head).changes) !== 1) return { kind: 'conflict' };
        const closing = c.closeReviews?.ids ?? [];
        if (closing.some(id => one('SELECT status FROM reviews WHERE id = ?', id)?.['status'] !== 'open')) return { kind: 'conflict' };
        for (const id of closing) closeReview(id, c.closeReviews!.status, c.now);
        const seq = b.head + 1;
        for (const o of c.occurrences ?? []) run('INSERT INTO occurrences (id, story_id, branch_id, role, author_id, created_seq, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)', o.id, b.storyId, b.id, o.role, o.authorId, seq, c.now);
        for (const r of c.revisions ?? []) {
            const occ = one('SELECT story_id FROM occurrences WHERE id = ?', r.occurrence);
            if (!occ || occ['story_id'] !== b.storyId) throw new Error('a revision must belong to an occurrence of the same story');
            run('INSERT INTO revisions (id, story_id, occurrence_id, parent_id, text, text_hash, source, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)', r.id, b.storyId, r.occurrence, r.parentId, r.text, sha256(r.text), r.source, c.now);
        }
        for (const m of c.identities ?? []) run('INSERT INTO identity_map (story_id, namespace, source_id, target_id) VALUES (?, ?, ?, ?)', b.storyId, m.namespace, m.sourceId, m.targetId);
        run('INSERT INTO events (branch_id, seq, id, type, version, body, actor_id, created_at) VALUES (?, ?, ?, ?, 1, ?, ?, ?)', b.id, seq, c.eventId, c.body.type, JSON.stringify(c.body), c.actorId, c.now);
        run('UPDATE branches SET head = ? WHERE id = ? AND head = ?', seq, b.id, b.head);
        if (c.command) run('INSERT INTO commands (principal_id, branch_id, key, digest, result, created_at) VALUES (?, ?, ?, ?, ?, ?)', c.command.principal, b.id, c.command.key, sha256(c.command.digest), JSON.stringify({ seq }), c.now);
        for (const j of c.jobs ?? []) enqueue(j, b.id, c.now);
        for (const x of c.reviews ?? []) addReview(x);
        if (c.trace) addTrace(c.trace);
        if (c.note) addNote(c.note);
        const delivery = c.announce ? emit(b.storyId, { type: 'changed', data: { branchId: b.id, head: headOf(seq, b.id) } }, null) : null;
        return { kind: 'committed', seq, delivery };
    };
    const reviewOf = (r: Row): ReviewRecord => ({ ...(JSON.parse(String(r['body'])) as ReviewRecord), status: r['status'] as ReviewRecord['status'], closedAt: r['closed_at'] === null ? null : String(r['closed_at']) });
    const addReview = (x: ReviewRecord) => { run('INSERT INTO reviews (id, story_id, branch_id, occurrence, revision, kind, status, body, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)', x.id, x.storyId, x.branchId, x.occurrence, x.revision, x.finding.kind, x.status, JSON.stringify(x), x.createdAt); };
    const closeReview = (id: string, status: string, now: string) => run("UPDATE reviews SET status = ?, closed_at = ? WHERE id = ? AND status = 'open'", status, now, id).changes === 1;
    const expire = (now: Date) => {
        const cutoff = new Date(now.getTime() - TRACE_DAYS * 86_400_000).toISOString();
        run('DELETE FROM traces WHERE created_at < ?', cutoff);
        // Preserve stream cursors and command receipts, never touch live or committed turns.
        run("UPDATE story_events SET data=json_remove(json_set(data,'$.playerText',''),'$.message') WHERE type IN ('started','discarded') AND attempt_id IN (SELECT id FROM attempts WHERE status='discarded' AND created_at < ? AND (player_text<>'' OR text<>'' OR message IS NOT NULL))", cutoff);
        run("UPDATE attempts SET text='', player_text='', message=NULL WHERE status='discarded' AND created_at < ? AND (player_text<>'' OR text<>'' OR message IS NOT NULL)", cutoff);
    };
    const addTrace = (t: TraceRecord) => {
        const { body, runs } = encodeTrace(t.trace);
        run('INSERT INTO traces (key, story_id, body, created_at, entry_runs) VALUES (?, ?, ?, ?, ?) ON CONFLICT(story_id, key) DO UPDATE SET body = excluded.body, created_at = excluded.created_at, entry_runs = excluded.entry_runs', t.key, t.storyId, body, t.createdAt, runs);
        run('DELETE FROM traces WHERE created_at < ?', new Date(Date.parse(t.createdAt) - TRACE_DAYS * 86_400_000).toISOString());
    };
    const addNote = (d: Derivation) => { run('INSERT INTO derivations (work_key, kind, branch_id, of_seq, text, source_revision, created_at) VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT(work_key) DO NOTHING', d.workKey, d.kind, d.branchId, d.ofSeq, d.text, d.sourceRevision, new Date().toISOString()); };
    const enqueue = (j: JobSpec, branchId: string | null, now: string, due = now) => {
        run("INSERT INTO jobs (id, work_key, kind, branch_id, payload, state, due, created_at, updated_at) VALUES (?, ?, ?, ?, ?, 'queued', ?, ?, ?) ON CONFLICT(work_key) DO NOTHING",
            randomUUID(), j.workKey, j.kind, branchId, JSON.stringify(j.payload), due, now, now);
    };

    const memberOf = (r: Row | undefined): WorldMember | null => r ? {
        branchId: String(r['branch_id']), storyId: String(r['story_id']), worldId: String(r['world_id']), mode: r['mode'] as WorldMode, atRev: r['at_rev'] === null ? null : Number(r['at_rev']), writer: r['writer'] === null ? null : String(r['writer']),
        sinceSeq: Number(r['since_seq']), publishedSeq: Number(r['published_seq']), syncedSeq: Number(r['synced_seq']), readRev: Number(r['read_rev']), choices: JSON.parse(String(r['choices'])) as WorldChoices, joinedAt: String(r['joined_at']),
    } : null;
    const putMember = (m: WorldMember) => {
        run(`INSERT INTO world_members (branch_id, story_id, world_id, mode, at_rev, writer, since_seq, published_seq, synced_seq, read_rev, choices, joined_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(branch_id) DO UPDATE SET world_id = excluded.world_id, mode = excluded.mode, at_rev = excluded.at_rev, writer = excluded.writer, since_seq = excluded.since_seq,
            published_seq = excluded.published_seq, synced_seq = excluded.synced_seq, read_rev = excluded.read_rev, choices = excluded.choices, joined_at = excluded.joined_at`,
            m.branchId, m.storyId, m.worldId, m.mode, m.atRev, m.writer, m.sinceSeq, m.publishedSeq, m.syncedSeq, m.readRev, JSON.stringify(m.choices), m.joinedAt);
    };
    const putAck = (branchId: string, seq: number, rev: number) => { run('INSERT INTO world_acks (branch_id, seq, rev) VALUES (?, ?, ?) ON CONFLICT(branch_id, seq) DO NOTHING', branchId, seq, rev); };
    /** What a branch had read of its world by `seq`, its own history or its parents'. */
    const ackAt = (branchId: string, seq: number): number => {
        for (const part of lineage(branchId, seq)) {
            const r = one('SELECT rev FROM world_acks WHERE branch_id = ? AND seq <= ? ORDER BY seq DESC LIMIT 1', part.id, part.upTo);
            if (r) return Number(r['rev']);
        }
        return 0;
    };
    const worldOf = (r: Row | undefined): WorldRecord | null => r ? { id: String(r['id']), name: String(r['name']), ownerId: String(r['owner_id']), revision: Number(r['revision']), paused: Number(r['paused']) === 1, createdAt: String(r['created_at']) } : null;
    const entryOf = (r: Row): WorldEntry => ({
        rev: Number(r['rev']), id: String(r['id']), kind: r['kind'] as WorldEntry['kind'], storyId: String(r['story_id']), branchId: String(r['branch_id']), writer: r['writer'] === null ? null : String(r['writer']),
        eventId: String(r['event_id']), slot: String(r['slot']), at: String(r['at']), op: r['body'] === null ? null : JSON.parse(String(r['body'])) as WorldEntry['op'], text: String(r['text']),
        entity: r['entity'] === null ? null : String(r['entity']), audience: r['audience'] === null ? null : String(r['audience']), deps: JSON.parse(String(r['deps'])) as number[],
        previous: r['previous'] === null ? null : Number(r['previous']), conflict: r['conflict'] === null ? null : Number(r['conflict']), recordedAt: String(r['recorded_at']),
    });
    const worlds: Worlds = {
        create: w => { run('INSERT INTO worlds (id, name, owner_id, created_at) VALUES (?, ?, ?, ?)', w.id, w.name, w.ownerId, w.createdAt); },
        get: id => worldOf(one('SELECT * FROM worlds WHERE id = ?', id)),
        listFor: accountId => all('SELECT * FROM worlds WHERE owner_id = ? ORDER BY created_at, id', accountId).map(r => worldOf(r)!),
        pause: (id, paused) => tx(() => {
            run('UPDATE worlds SET paused = ? WHERE id = ?', paused ? 1 : 0, id);
            if (!paused) run("UPDATE world_members SET published_seq = since_seq, synced_seq = -1 WHERE world_id = ? AND mode = 'shared'", id);
        }),
        member: branchId => memberOf(one('SELECT * FROM world_members WHERE branch_id = ?', branchId)),
        members: worldId => all('SELECT * FROM world_members WHERE world_id = ? ORDER BY joined_at, branch_id', worldId).map(r => memberOf(r)!),
        save: m => tx(() => putMember(m)),
        leave: branchId => { run('DELETE FROM world_members WHERE branch_id = ?', branchId); },
        log: (worldId, upTo) => all('SELECT * FROM world_log WHERE world_id = ? AND rev <= ? ORDER BY rev', worldId, upTo ?? Number.MAX_SAFE_INTEGER).map(entryOf),
        publish: c => tx(() => {
            const w = worlds.get(c.worldId);
            if (!w || w.revision !== c.expectedRev || w.paused) return null;
            let rev = w.revision;
            for (const x of c.rows) {
                rev++;
                run('INSERT INTO world_log (world_id, rev, id, kind, story_id, branch_id, writer, event_id, slot, at, body, text, entity, audience, deps, previous, conflict, recorded_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
                    c.worldId, rev, x.id, x.kind, x.storyId, x.branchId, x.writer, x.eventId, x.slot, x.at, x.op ? JSON.stringify(x.op) : null, x.text, x.entity, x.audience, JSON.stringify(x.deps), x.previous, x.conflict, x.recordedAt);
            }
            if (rev !== w.revision) run('UPDATE worlds SET revision = ? WHERE id = ?', rev, w.id);
            run('UPDATE world_members SET published_seq = ? WHERE branch_id = ?', c.publishedSeq, c.branchId);
            return rev;
        }),
        ack: putAck,
        // Who did something first tells the world first: never the order of ids. Those with nothing to tell come after.
        behind: () => all(`SELECT m.branch_id FROM world_members m JOIN branches b ON b.id = m.branch_id JOIN story_current s ON s.branch_id = b.id JOIN worlds w ON w.id = m.world_id
            WHERE w.paused = 0 AND (b.head <> m.synced_seq OR (m.mode <> 'alternate' AND w.revision <> m.read_rev)) 
            ORDER BY CASE WHEN m.mode = 'shared' THEN (SELECT e.created_at FROM events e WHERE e.branch_id = m.branch_id AND e.seq > m.published_seq ORDER BY e.seq LIMIT 1) END NULLS LAST, m.joined_at, m.rowid`).map(r => String(r['branch_id'])),
    };

    const forkIn = (sourceId: string, atSeq: number, newId: string, now: string, again = false): BranchRecord => {
        const src = getBranch(sourceId);
        if (!src) throw new Error('unknown branch');
        if (!Number.isInteger(atSeq) || atSeq < 0 || atSeq > src.head) throw new Error('fork point outside the branch');
        run('INSERT INTO branches (id, story_id, parent_id, fork_seq, head, created_at, again) VALUES (?, ?, ?, ?, ?, ?, ?)', newId, src.storyId, src.id, atSeq, atSeq, now, again ? 1 : 0);
        // A fork of a story in a shared world goes its own way: it keeps the world as its story knew it at that point.
        const m = memberOf(one('SELECT * FROM world_members WHERE branch_id = ?', src.id));
        if (m) {
            const known = atSeq === src.head ? m.readRev : ackAt(src.id, atSeq), atRev = m.mode === 'alternate' ? Math.min(m.atRev!, known) : known;
            putMember({ ...m, branchId: newId, mode: 'alternate', atRev, sinceSeq: atSeq, publishedSeq: atSeq, syncedSeq: atSeq, readRev: atRev, joinedAt: now });
        }
        return getBranch(newId)!;
    };

    const eventRow = (branchId: string, seq: number): Row | undefined => { const parts = lineage(branchId, getBranch(branchId)?.head ?? 0), i = parts.findIndex((x, n) => seq <= x.upTo && seq > (parts[n + 1]?.upTo ?? 0)); return i < 0 ? undefined : one('SELECT * FROM events WHERE branch_id = ? AND seq = ?', parts[i]!.id, seq); };
    const history: History = {
        currentBranch: storyId => getBranch(String(one('SELECT branch_id FROM story_current WHERE story_id = ?', storyId)?.['branch_id'] ?? ''))!,
        branch: getBranch,
        branches: storyId => all('SELECT * FROM branches WHERE story_id = ? ORDER BY rowid', storyId).map(r => branchOf(r)!),
        savedAt: branchId => {
            const b = getBranch(branchId);
            for (const x of b ? lineage(branchId, b.head) : []) { const r = one('SELECT created_at FROM events WHERE branch_id = ? AND seq <= ? ORDER BY seq DESC LIMIT 1', x.id, x.upTo); if (r) return String(r['created_at']); }
            return null;
        },
        events: eventsOf,
        coldEvents: (id, seq) => eventsOf(id, seq, true),
        receipt: receiptOf,
        savePreview: r => { run('INSERT INTO previews (token, story_id, branch_id, principal_id, head, body, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)', r.token, r.storyId, r.branchId, r.principal, r.head, JSON.stringify(r.body), r.createdAt, r.expiresAt); },
        preview: token => previewOf(one('SELECT * FROM previews WHERE token = ?', token)),
        commit: c => tx(() => commitIn(c)),
        fork: (sourceId, atSeq, newId, now) => tx(() => forkIn(sourceId, atSeq, newId, now)),
        forkCommand: c => tx(() => {
            const src = getBranch(c.sourceId);
            if (!src || src.storyId !== c.storyId) throw new Error('unknown branch');
            const known = one('SELECT digest, result FROM commands WHERE principal_id = ? AND branch_id = ? AND key = ?', c.command.principal, src.id, c.command.key);
            if (known) {
                const made = (JSON.parse(String(known['result'])) as { branchId?: string }).branchId;
                return known['digest'] === sha256(c.command.digest) && made ? { kind: 'duplicate' as const, branchId: made } : { kind: 'conflict' as const };
            }
            if (src.head !== c.expectedHead) return { kind: 'stale' as const, head: src.head };
            const branch = forkIn(src.id, c.atSeq, c.newId, c.now, c.again);
            run('INSERT INTO commands (principal_id, branch_id, key, digest, result, created_at) VALUES (?, ?, ?, ?, ?, ?)', c.command.principal, src.id, c.command.key, sha256(c.command.digest), JSON.stringify({ branchId: branch.id }), c.now);
            if (!c.makeCurrent) return { kind: 'forked' as const, branch, delivery: null };
            run('UPDATE story_current SET branch_id = ? WHERE story_id = ?', branch.id, c.storyId);
            return { kind: 'forked' as const, branch, delivery: emit(c.storyId, { type: 'changed', data: { branchId: branch.id, head: headOf(branch.head, branch.id) } }, null) };
        }),
        setCurrent: (storyId, branchId) => { run('UPDATE story_current SET branch_id = ? WHERE story_id = ?', branchId, storyId); },
        switchTo: (storyId, c) => tx(() => {
            const to = getBranch(c.to);
            if (!to || to.storyId !== storyId || getBranch(c.from)?.head !== c.head || run('UPDATE story_current SET branch_id = ? WHERE story_id = ? AND branch_id = ?', to.id, storyId, c.from).changes !== 1) return null;
            run('UPDATE branches SET archived_at = NULL WHERE id = ?', to.id);
            return emit(storyId, { type: 'changed', data: { branchId: to.id, head: headOf(to.head, to.id) } }, null);
        }),
        describe: (id, c) => { run('UPDATE branches SET name = ?, archived_at = ? WHERE id = ?', c.name, c.archivedAt, id); },
        eventAt: (branchId, seq) => { const r = eventRow(branchId, seq); return r ? { seq, id: String(r['id']), body: JSON.parse(String(r['body'])) as EventBody } : null; },
        lastAt: id => { const b = getBranch(id)!; return b.head === b.forkSeq || !b.head ? b.createdAt : String(eventRow(id, b.head)?.['created_at'] ?? b.createdAt); },
        stands: (branchId, seq) => {
            // The same reading as effective() (core), from the undo events alone.
            const cancelled = new Set<number>();
            for (const part of lineage(branchId, getBranch(branchId)!.head)) for (const r of all("SELECT seq, json_extract(body, '$.seq') AS of FROM events WHERE branch_id = ? AND type = 'event.undone' AND seq <= ? ORDER BY seq DESC", part.id, part.upTo)) if (!cancelled.has(Number(r['seq']))) cancelled.add(Number(r['of']));
            return !cancelled.has(seq);
        },
        revision: id => revisionOf(one('SELECT * FROM revisions WHERE id = ?', id)),
        revisionsOf: occurrence => all('SELECT * FROM revisions WHERE occurrence_id = ? ORDER BY created_at, rowid', occurrence).map(r => revisionOf(r)!),
        revisions: ids => {
            const out: RevisionRecord[] = [];
            const keep = ids.length >= 500 && ids.length <= 32000 && reusable();
            const hits: RevisionRecord[] = [], missing: string[] = [];
            for (const id of ids) {
                const hit = keep && texts.get(id);
                if (hit && typeof hit!=='string') hits.push(hit);
                else missing.push(id);
            }
            for (let i = 0; i < missing.length; i += 500) {
                const part = missing.slice(i, i + 500);
                out.push(...all(`SELECT * FROM revisions WHERE id IN (${part.map(() => '?').join(',')})`, ...part).map(r => revisionOf(r)!));
            }
            if (!keep) return out;
            if (texts.size + out.length > 32000) texts.clear();
            for (const row of out) texts.set(row.id, Object.freeze(row));
            return hits.concat(out);
        },
        revisionTexts: ids => {
            // Reading a transcript needs no occurrence metadata, text hashes or parent revisions.
            // Select only the revision ids from the authorized branch, including inherited lines.
            const keep = ids.length >= 500 && ids.length <= 32000 && reusable();
            const out = new Map<string,string>(), missing:string[]=[];
            for(const id of ids){
                const hit=keep?texts.get(id):undefined;
                if(hit===undefined)missing.push(id);
                else out.set(id,typeof hit==='string'?hit:hit.text);
            }
            if(!missing.length)return out;
            // Walk the requested ids in transcript order instead of sorting random UUIDs.
            const query=db.prepare('SELECT r.id, r.text FROM json_each(?) AS j JOIN revisions AS r ON r.id = j.value');
            query.setReturnArrays(true);
            if(keep && texts.size + missing.length>32000)texts.clear();
            for(let i=0;i<missing.length;i+=500){
                const rows=query.all(JSON.stringify(missing.slice(i,i+500))) as unknown as [string,string][];
                for(const [id,text] of rows) {
                    out.set(id,text);
                    if(keep)texts.set(id,text);
                }
            }
            return out;
        },
        mapped: (storyId, namespace, sourceId) => {
            const r = one('SELECT target_id FROM identity_map WHERE story_id = ? AND namespace = ? AND source_id = ?', storyId, namespace, sourceId);
            return r ? String(r['target_id']) : null;
        },
        saveSnapshot: (branchId, state, reducerVersion) => {
            const payload = canonical(state);
            run('INSERT OR IGNORE INTO snapshots (branch_id, seq, reducer_version, digest, payload, created_at) VALUES (?, ?, ?, ?, ?, ?)', branchId, state.seq, reducerVersion, sha256(payload), payload, new Date().toISOString());
        },
        snapshotAtOrBefore: (branchId, seq, reducerVersion) => {
            for (const part of lineage(branchId, seq)) {
                for (const r of all('SELECT digest, payload FROM snapshots WHERE branch_id = ? AND seq <= ? AND reducer_version = ? ORDER BY seq DESC', part.id, part.upTo, reducerVersion)) {
                    if (sha256(String(r['payload'])) === r['digest']) return JSON.parse(String(r['payload'])) as State; // a damaged checkpoint is skipped
                }
            }
            return null;
        },
    };

    // ---- turns and the story delivery stream ----
    const lastDelivery = (storyId: string) => Number(one('SELECT last_event FROM story_delivery WHERE story_id = ?', storyId)?.['last_event'] ?? 0);
    const emit = (storyId: string, e: StoryEvent, attemptId: string | null): StoredEvent => {
        const id = lastDelivery(storyId) + 1;
        run('INSERT INTO story_events (story_id, id, type, data, attempt_id) VALUES (?, ?, ?, ?, ?)', storyId, id, e.type, JSON.stringify(e.data), attemptId);
        run('INSERT INTO story_delivery (story_id, last_event) VALUES (?, ?) ON CONFLICT(story_id) DO UPDATE SET last_event = excluded.last_event', storyId, id);
        return { ...e, id } as StoredEvent;
    };
    const attemptRow = (id: string) => one('SELECT * FROM attempts WHERE id = ?', id);
    /** Only a running attempt is discarded: one already committed or discarded keeps its one terminal status, and nothing is announced (ce9ebc9 audit A03). */
    const discardIn = (storyId: string, attemptId: string, reason: DiscardReason, x: { message?: string; trace?: TraceRecord; text?: string } = {}): StoredEvent | null => {
        const a = attemptRow(attemptId);
        if (!a) throw new Error('unknown attempt');
        if (Number(run("UPDATE attempts SET status = 'discarded', reason = ?, message = ?, text = COALESCE(?, text) WHERE id = ? AND status = 'planned'", reason, x.message ?? null, x.text ?? null, attemptId).changes) !== 1) return null;
        if (x.trace) addTrace(x.trace);
        run("DELETE FROM story_events WHERE story_id = ? AND attempt_id = ? AND type = 'token'", storyId, attemptId);
        // Another reply that did not come: back to the branch it was asked from, in the same step.
        const b = getBranch(String(a['branch_id']))!, from = b.again && b.head === b.forkSeq ? getBranch(b.parentId!)! : null;
        const back = from && run('UPDATE story_current SET branch_id = ? WHERE story_id = ? AND branch_id = ?', from.id, storyId, b.id).changes === 1 ? { head: headOf(from.head, from.id) } : {};
        return emit(storyId, { type: 'discarded', data: { attemptId, commandId: String(a['command_id']), playerText: String(a['player_text']), reason, ...(x.message ? { message: x.message } : {}), ...back } }, attemptId);
    };
    const attemptOf = (a: Row | undefined) => (a ? { attemptId: String(a['id']), commandId: String(a['command_id']), branchId: String(a['branch_id']), baseHead: Number(a['base_seq']), playerText: String(a['player_text']), text: String(a['text']) } : null);
    const turns: Turns = {
        running: storyId => {
            const a = one("SELECT a.* FROM attempts a JOIN story_current c ON c.branch_id = a.branch_id WHERE c.story_id = ? AND a.status = 'planned'", storyId);
            return attemptOf(a);
        },
        attempt: id => attemptOf(attemptRow(id)),
        lastEventId: lastDelivery,
        begin: (storyId, a) => tx(() => {
            const b = history.currentBranch(storyId);
            const named = a.expectedBranch === null ? null : getBranch(a.expectedBranch);
            const foreign = a.expectedBranch !== null && (!named || named.storyId !== storyId);
            // A turn's command id is the story's (one attempt per id): the receipt is found on whichever branch it was sent to.
            const prior = foreign ? undefined : one('SELECT a.id, a.status, a.reason, c.digest FROM attempts a LEFT JOIN commands c ON c.principal_id = ? AND c.branch_id = a.branch_id AND c.key = a.command_id WHERE a.story_id = ? AND a.command_id = ?', a.command.principal, storyId, a.command.key);
            if (prior) {
                if (prior['digest'] === null || (prior['digest'] !== 'legacy' && prior['digest'] !== sha256(a.command.digest))) return { kind: 'conflict' as const };
                return { kind: 'duplicate' as const, attemptId: String(prior['id']), status: statusOf(prior['status']), reason: prior['reason'] === null ? null : String(prior['reason']) };
            }
            const other = foreign ? undefined : one('SELECT 1 AS x FROM commands WHERE principal_id = ? AND branch_id = ? AND key = ?', a.command.principal, (named ?? b).id, a.command.key);
            if (other) return { kind: 'conflict' as const }; // the id names another kind of command
            const running = one("SELECT id FROM attempts WHERE branch_id = ? AND status = 'planned'", b.id);
            if (running) return { kind: 'busy' as const, attemptId: String(running['id']) };
            if (!named || named.id !== b.id || a.expectedHead !== b.head) return { kind: 'stale' as const, head: b.head, branchId: b.id };
            run("INSERT INTO attempts (id, story_id, command_id, base_head, player_text, status, created_at, branch_id, base_seq) VALUES (?, ?, ?, ?, ?, 'planned', ?, ?, ?)",
                a.attemptId, storyId, a.command.key, String(b.head), a.playerText, a.now, b.id, b.head);
            run('INSERT INTO commands (principal_id, branch_id, key, digest, result, created_at) VALUES (?, ?, ?, ?, ?, ?)', a.command.principal, b.id, a.command.key, sha256(a.command.digest), JSON.stringify({ attemptId: a.attemptId }), a.now);
            const event = emit(storyId, { type: 'started', data: { attemptId: a.attemptId, commandId: a.command.key, playerText: a.playerText, head: headOf(b.head, b.id) } }, a.attemptId);
            return { kind: 'started' as const, attemptId: a.attemptId, event };
        }),
        status: (storyId, principal, commandId): TurnState | null => {
            const r = one('SELECT a.* FROM attempts a JOIN commands c ON c.branch_id = a.branch_id AND c.key = a.command_id AND c.principal_id = ? WHERE a.story_id = ? AND a.command_id = ?', principal, storyId, commandId);
            return r ? { attemptId: String(r['id']), status: statusOf(r['status']), reason: r['reason'] === null ? null : String(r['reason']), playerText: String(r['player_text']), text: r['status'] === 'planned' ? '' : String(r['text']), message: r['message'] === null ? null : String(r['message']), branchId: String(r['branch_id']), baseHead: Number(r['base_seq']) } : null;
        },
        token: (storyId, attemptId, text) => tx(() => {
            run("UPDATE attempts SET text = text || ? WHERE id = ? AND status = 'planned'", text, attemptId);
            return emit(storyId, { type: 'token', data: { attemptId, text } }, attemptId);
        }),
        commit: (storyId, attemptId, ids, now, jobs, x = {}) => tx(() => {
            const a = attemptRow(attemptId);
            if (!a || a['status'] !== 'planned') throw new Error('the attempt is not running');
            const replyText = x.text ?? String(a['text']);
            if (x.draft !== undefined) run('UPDATE attempts SET text = ? WHERE id = ?', x.draft, attemptId);
            const authorId = String(one('SELECT owner_id FROM stories WHERE id = ?', storyId)?.['owner_id'] ?? '') || null;
            const r = x.rewrite ? commitIn({
                branchId:String(a['branch_id']),expectedHead:Number(a['base_seq']),eventId:ids.event,actorId:null,
                command:null,now,jobs,announce:true,...(x.trace?{trace:x.trace}:{}),
                body:{type:'revision.added',occurrence:x.rewrite.occurrence,revision:ids.replyRevision,rewriteFrom:x.rewrite.parent},
                revisions:[{id:ids.replyRevision,occurrence:x.rewrite.occurrence,text:replyText,source:'generated',parentId:x.rewrite.parent}],
            }) : commitIn({
                branchId: String(a['branch_id']), expectedHead: Number(a['base_seq']), eventId: ids.event, actorId: null, now, command: null, jobs,
                body: { type: 'turn.committed', attemptId, ...(x.speechCarry !== undefined ? { speechCarry:x.speechCarry } : {}), player: { occurrence: ids.player, revision: ids.playerRevision }, reply: { occurrence: ids.reply, revision: ids.replyRevision }, ...(x.events ? { ops: [...(x.ops ?? [])], events: [...x.events] } : {}), ...(x.tracked === false ? { tracked: false as const } : {}) },
                ...(x.reviews ? { reviews: x.reviews } : {}), ...(x.trace ? { trace: x.trace } : {}),
                ...(x.campaignStep ? { identities: [{ namespace:x.campaignStep.namespace, sourceId:ids.reply, targetId:[ids.reply,x.campaignStep.target,...(x.campaignStep.prior??[])].join('/') }] } : {}),
                occurrences: [{ id: ids.player, role: 'player', authorId }, { id: ids.reply, role: 'reply', authorId: null }],
                revisions: [
                    { id: ids.playerRevision, occurrence: ids.player, text: String(a['player_text']), source: 'typed', parentId: null },
                    { id: ids.replyRevision, occurrence: ids.reply, text: replyText, source: 'generated', parentId: null },
                ],
            });
            if (r.kind !== 'committed') return discardIn(storyId, attemptId, 'stale')!; // still running here, so always announced
            run("UPDATE attempts SET status = 'committed' WHERE id = ?", attemptId);
            run("DELETE FROM story_events WHERE story_id = ? AND attempt_id = ? AND type = 'token'", storyId, attemptId);
            if(r.delivery)return r.delivery;
            const messages: Message[] = [
                { id: ids.player, role: 'player', text: String(a['player_text']), seq: r.seq },
                { id: ids.reply, role: 'reply', text: replyText, seq: r.seq },
            ];
            return emit(storyId, { type: 'committed', data: { attemptId, head: headOf(r.seq, String(a['branch_id'])), messages } }, attemptId);
        }),
        discard: (storyId, attemptId, reason, extras) => tx(() => discardIn(storyId, attemptId, reason, extras)),
        unfinished: () => all("SELECT story_id, id FROM attempts WHERE status = 'planned'").map(r => ({ storyId: String(r['story_id']), attemptId: String(r['id']) })),
        eventsAfter: (storyId, after, limit) => all('SELECT id, type, data FROM story_events WHERE story_id = ? AND id > ? ORDER BY id LIMIT ?', storyId, after, limit)
            .map(r => ({ id: Number(r['id']), type: r['type'], data: JSON.parse(String(r['data'])) }) as StoredEvent),
        refresh: (storyId, branchId, head) => tx(() => emit(storyId, { type: 'changed', data: { branchId, head: headOf(head, branchId), refresh: true } }, null)),
    };

    // ---- jobs: leases with fencing tokens ----
    const jobOf = (r: Row | undefined): JobRecord | null => r ? { id: String(r['id']), workKey: String(r['work_key']), kind: String(r['kind']), branchId: r['branch_id'] === null ? null : String(r['branch_id']), payload: JSON.parse(String(r['payload'])), state: r['state'] as JobState, fence: Number(r['fence']), attempts: Number(r['attempts']), leaseUntil: r['lease_until'] === null ? null : String(r['lease_until']), reason: r['reason'] === null ? null : String(r['reason']) } : null;
    const jobs: Jobs = {
        claim: (owner, now, leaseMs, kinds) => tx(() => {
            if (!kinds.length) return null;
            const marks = kinds.map(() => '?').join(',');
            const r = one(`SELECT * FROM jobs WHERE state = 'queued' AND due <= ? AND kind IN (${marks}) AND NOT EXISTS (SELECT 1 FROM branches b JOIN stories s ON s.id = b.story_id WHERE b.id = jobs.branch_id AND s.trashed_at IS NOT NULL) ORDER BY due, created_at LIMIT 1`, now.toISOString(), ...kinds);
            if (!r) return null;
            run("UPDATE jobs SET state = 'running', fence = fence + 1, lease_owner = ?, lease_until = ?, attempts = attempts + 1, updated_at = ? WHERE id = ?",
                owner, new Date(now.getTime() + leaseMs).toISOString(), now.toISOString(), String(r['id']));
            const job = jobOf(one('SELECT * FROM jobs WHERE id = ?', String(r['id'])))!;
            return { job, fence: job.fence };
        }),
        renew: (lease, now, leaseMs) => tx(() => run("UPDATE jobs SET lease_until = ?, updated_at = ? WHERE id = ? AND fence = ? AND state = 'running'",
            new Date(now.getTime() + leaseMs).toISOString(), now.toISOString(), lease.job.id, lease.fence).changes === 1),
        finish: (lease, state, reason, derivation) => tx(() => {
            const ok = run("UPDATE jobs SET state = ?, reason = ?, lease_owner = NULL, lease_until = NULL, updated_at = ? WHERE id = ? AND fence = ? AND state = 'running'",
                state, reason, new Date().toISOString(), lease.job.id, lease.fence).changes === 1;
            if (ok && derivation) addNote(derivation);
            return ok;
        }),
        add: (specs, branchId, now, due) => tx(() => { for (const j of specs) enqueue(j, branchId, now, due ?? now); }),
        defer: (lease, due, reason, counts) => tx(() => run("UPDATE jobs SET state = 'queued', due = ?, reason = ?, fence = fence + 1, attempts = attempts - ?, lease_owner = NULL, lease_until = NULL, updated_at = ? WHERE id = ? AND fence = ? AND state = 'running'",
            due, reason, counts ? 0 : 1, new Date().toISOString(), lease.job.id, lease.fence).changes === 1),
        cancel: (workKey, reason) => tx(() => run("UPDATE jobs SET state = 'cancelled', reason = ?, fence = fence + 1, lease_owner = NULL, lease_until = NULL, updated_at = ? WHERE work_key = ? AND state IN ('queued', 'running', 'unknown')",
            reason, new Date().toISOString(), workKey).changes === 1),
        expire: (now, idempotentKinds) => tx(() => {
            const stuck = all("SELECT id, kind FROM jobs WHERE state = 'running' AND lease_until < ?", now.toISOString());
            let requeued = 0, unknown = 0;
            for (const r of stuck) {
                if (idempotentKinds.includes(String(r['kind']))) { run("UPDATE jobs SET state = 'queued', fence = fence + 1, lease_owner = NULL, lease_until = NULL, reason = 'lease expired', updated_at = ? WHERE id = ?", now.toISOString(), String(r['id'])); requeued++; }
                else { run("UPDATE jobs SET state = 'unknown', fence = fence + 1, lease_owner = NULL, lease_until = NULL, reason = 'lease expired: outcome unknown', updated_at = ? WHERE id = ?", now.toISOString(), String(r['id'])); unknown++; }
            }
            return { requeued, unknown };
        }),
        unknown: kinds => (kinds.length ? all(`SELECT * FROM jobs WHERE state = 'unknown' AND kind IN (${kinds.map(() => '?').join(',')}) ORDER BY created_at`, ...kinds).map(r => jobOf(r)!) : []),
        pending: (branchId, kind, occurrence) => !!one("SELECT 1 AS x FROM jobs WHERE branch_id = ? AND kind = ? AND state IN ('queued', 'running') AND json_extract(payload, '$.occurrence') = ? LIMIT 1", branchId, kind, occurrence),
        get: workKey => jobOf(one('SELECT * FROM jobs WHERE work_key = ?', workKey)),
        standing: () => all("SELECT kind, state, COUNT(*) AS n, MAX(updated_at) AS at FROM jobs WHERE state NOT IN ('completed', 'cancelled') GROUP BY kind, state ORDER BY state, kind").map(r => ({ kind: String(r['kind']), state: String(r['state']), count: Number(r['n']), at: String(r['at']) })),
        derivations: branchId => all('SELECT * FROM derivations WHERE branch_id = ? ORDER BY of_seq, work_key', branchId)
            .map(r => ({ workKey: String(r['work_key']), kind: String(r['kind']), branchId: String(r['branch_id']), ofSeq: Number(r['of_seq']), text: String(r['text']), sourceRevision: r['source_revision'] === null ? null : String(r['source_revision']) })),
        recent: (branchId, kinds, limit) => (kinds.length ? all(`SELECT * FROM jobs WHERE branch_id = ? AND kind IN (${kinds.map(() => '?').join(',')}) ORDER BY updated_at DESC, created_at DESC, id LIMIT ?`, branchId, ...kinds, limit).map(r => ({ job: jobOf(r)!, due: String(r['due']), updatedAt: String(r['updated_at']) })) : []),
        resolve: (workKey, decision, why) => tx(() => run(`UPDATE jobs SET state = ?, reason = ?, updated_at = ? WHERE work_key = ? AND state = 'unknown'`,
            decision === 'retry' ? 'queued' : 'failed', why ?? (decision === 'retry' ? 'retried by the owner' : 'marked failed by the owner'), new Date().toISOString(), workKey).changes === 1),
    };

    // ---- the turn's reviews, accounts and settings (P08.3) ----
    const direction: Direction = {
        settings: id => { const r = one('SELECT body FROM story_settings WHERE story_id = ?', id); return r ? JSON.parse(String(r['body'])) as StorySettings : null; },
        saveSettings: (id, x) => { run('INSERT INTO story_settings (story_id, body) VALUES (?, ?) ON CONFLICT(story_id) DO UPDATE SET body = excluded.body', id, JSON.stringify(x)); },
        review: id => { const r = one('SELECT * FROM reviews WHERE id = ?', id); return r ? reviewOf(r) : null; },
        diagnosticPage: (id, offset, limit) => {
            const totals = { open: 0, applied: 0, dismissed: 0, settled: 0 };
            for (const row of all('SELECT status, count(*) AS n FROM reviews WHERE story_id = ? GROUP BY status', id))
                totals[row['status'] as ReviewRecord['status']] = Number(row['n']);
            const reviews = all(`SELECT * FROM reviews WHERE rowid IN (
                SELECT rowid FROM reviews WHERE story_id = ? ORDER BY created_at DESC, rowid DESC LIMIT ? OFFSET ?
            ) ORDER BY created_at DESC, rowid DESC`, id, limit, offset).map(reviewOf);
            const tasks = all(`SELECT * FROM (
                SELECT j.work_key AS ref, j.updated_at AS stamp, j.kind AS system, j.state, j.attempts, j.reason
                FROM jobs j JOIN branches b ON j.branch_id=b.id
                WHERE b.story_id=? AND (j.state <> 'completed' OR j.attempts > 1)
                UNION ALL SELECT id, created_at, 'turn', status, 1, reason FROM attempts WHERE story_id=? AND status='discarded'
            ) ORDER BY stamp DESC, ref DESC LIMIT ? OFFSET ?`, id, id, limit, offset).map(r => ({
                key:String(r['ref']), at:String(r['stamp']), system:String(r['system']), state:String(r['state']),
                attempts:Number(r['attempts']), reason:String(r['reason'] ?? ''),
            }));
            // Never expand long prompt manifests here. Only the summary, steps and edit categories are needed.
            const traces = all(`SELECT key, created_at, body FROM traces WHERE rowid IN (
                SELECT rowid FROM traces WHERE story_id=? ORDER BY created_at DESC, rowid DESC LIMIT ? OFFSET ?
            ) ORDER BY created_at DESC, rowid DESC`, id, limit, offset);
            const moreTraces = traces.length === limit;
            if (moreTraces) traces.pop();
            const selected = traces.length;
            const keys = new Set(traces.map(r => String(r['key'])));
            for (const key of [...reviews.slice(0,limit-1).map(r => r.traceKey), ...tasks.slice(0,limit-1).map(t => t.key)]) {
                if (!key || keys.has(key)) continue;
                keys.add(key);
                const row = one('SELECT key, created_at, body FROM traces WHERE story_id=? AND key=?', id, key);
                if (row) traces.push(row);
            }
            return { reviews, totals, tasks, moreTraces, selected,
                traces: traces.map(r => ({ storyId:id, key:String(r['key']), createdAt:String(r['created_at']), trace:JSON.parse(String(r['body'])) as TraceRecord['trace'] })) };
        },
        reviews: (id, status) => all('SELECT * FROM reviews WHERE story_id = ? AND (? IS NULL OR status = ?) ORDER BY created_at, rowid', id, status, status).map(reviewOf),
        record: (list, trace) => tx(() => { for (const x of list) addReview(x); if (trace) addTrace(trace); }),
        close: (id, status, now) => tx(() => closeReview(id, status, now)),
        trace: (id, key) => { const r = one('SELECT * FROM traces WHERE story_id = ? AND key = ?', id, key); return r ? { key, storyId: id, createdAt: String(r['created_at']), trace: decodeTrace(String(r['body']), r['entry_runs']) } : null; },
    };

    // ---- private notes (P10.2-4) ----
    const noteOf = (r: Row): NoteRecord => ({ ...JSON.parse(String(r['body'])) as Omit<NoteRecord, 'id' | 'storyId' | 'accountId' | 'rev' | 'createdAt' | 'updatedAt'>, id: String(r['id']), storyId: String(r['story_id']), accountId: String(r['account_id']), rev: Number(r['rev']), createdAt: String(r['created_at']), updatedAt: String(r['updated_at']) });
    const notes: Notes = {
        list: (story, account) => all('SELECT * FROM player_notes WHERE story_id = ? AND account_id = ? ORDER BY rowid', story, account).map(noteOf),
        get: id => { const r = one('SELECT * FROM player_notes WHERE id = ?', id); return r ? noteOf(r) : null; },
        save: ({ id, storyId, accountId, createdAt, updatedAt, ...body }, rev) => rev === 0
            ? run('INSERT INTO player_notes (id, story_id, account_id, rev, body, created_at, updated_at) VALUES (?, ?, ?, 1, ?, ?, ?) ON CONFLICT(id) DO NOTHING', id, storyId, accountId, JSON.stringify(body), createdAt, updatedAt).changes === 1
            : run('UPDATE player_notes SET rev = rev + 1, body = ?, updated_at = ? WHERE id = ? AND story_id = ? AND account_id = ? AND rev = ?', JSON.stringify(body), updatedAt, id, storyId, accountId, rev).changes === 1,
        tell: (id, memory) => { run("UPDATE player_notes SET body = json_insert(body, '$.told[#]', ?) WHERE id = ?", memory, id); },
        delete: id => { run('DELETE FROM player_notes WHERE id = ?', id); },
    };

    const watching: WatchingStore = {
        get: (story, account) => { const r = one('SELECT body FROM player_watching WHERE story_id = ? AND account_id = ?', story, account); return r ? JSON.parse(String(r['body'])) as Watching : null; },
        save: (story, account, w) => { run('INSERT INTO player_watching (story_id, account_id, body) VALUES (?, ?, ?) ON CONFLICT(story_id, account_id) DO UPDATE SET body = excluded.body', story, account, JSON.stringify(w)); },
    };

    // ---- cards, personas and presets (P10.2-6) ----
    const itemOf = (r: Row): LibraryRecord => ({
        id: String(r['id']), accountId: String(r['account_id']), kind: r['kind'] as LibraryRecord['kind'], version: Number(r['version']), archived: Number(r['archived']) === 1, standard: Number(r['standard']) === 1,
        body: JSON.parse(String(r['body'])) as LibraryRecord['body'], createdAt: String(r['created_at']), updatedAt: String(r['updated_at']),
    });
    const ITEM = 'SELECT l.*, v.body FROM library l JOIN library_versions v ON v.item_id = l.id AND v.version = l.version';
    const parties: PartyStore = {
        atomic: tx,
        frozen: (story, lock) => {
            const r = one('SELECT body FROM party_locks WHERE story_id = ? AND generation = ?', story, lock);
            return r ? JSON.parse(String(r['body'])) as PartyRecord : null;
        },
        resolve: (story, lock, resolution) => { run('INSERT INTO party_resolutions VALUES (?, ?, ?)', story, lock, JSON.stringify(resolution)); },
        version: (story, lock, v) => { run('INSERT INTO party_versions VALUES (?, ?, ?, ?)', v.id, story, lock, JSON.stringify(v)); },
        versions: (story, lock) => all('SELECT body FROM party_versions WHERE story_id = ? AND generation = ? ORDER BY rowid', story, lock)
            .map(r => JSON.parse(String(r['body'])) as PartyVersion),
        deliver: (story, account, r) => {
            run('INSERT INTO party_delivery VALUES (?, ?, ?, ?, ?)', story, r.cursor, account, r.seatId ?? '', JSON.stringify(r));
        },
        feed: (story, account, seat, after) => all('SELECT body FROM party_delivery WHERE story_id = ? AND account_id = ? AND seat_id = ? AND generation > ? ORDER BY generation LIMIT 51', story, account, seat, after)
            .map(r => JSON.parse(String(r['body'])) as PartyDelivery),
        ids: account => all(`SELECT p.story_id FROM parties p JOIN stories s ON s.id = p.story_id
            WHERE s.owner_id = ? OR EXISTS (SELECT 1 FROM json_each(p.body, '$.seats') j WHERE json_extract(j.value, '$.account') = ?)
            ORDER BY p.story_id`, account, account).map(r => String(r['story_id'])),
        get: story => {
            const r = one('SELECT body FROM parties WHERE story_id = ?', story);
            return r ? JSON.parse(String(r['body'])) as PartyRecord : null;
        },
        story: round => {
            const r = one('SELECT story_id FROM parties WHERE round_id = ? UNION ALL SELECT story_id FROM party_commands WHERE round_id = ? LIMIT 1', round, round);
            return r ? String(r['story_id']) : null;
        },
        receipt: (story, account, key, digest) => {
            const r = one('SELECT * FROM party_commands WHERE story_id = ? AND principal = ? AND command_id = ?', story, account, key);
            if (!r) return null;
            return r['digest'] === createHash('sha256').update(digest).digest('hex')
                ? { revision: Number(r['revision']), roundId: String(r['round_id']) } : 'conflict';
        },
        save: (party, account, key, digest, action, at) => tx(() => {
            const body = JSON.stringify(party);
            run('INSERT INTO parties VALUES (?, ?, ?) ON CONFLICT(story_id) DO UPDATE SET body = excluded.body, round_id = excluded.round_id', party.id, party.roundId, body);
            run('INSERT INTO party_commands VALUES (?, ?, ?, ?, ?, ?, ?, ?)', party.id, account, key,
                createHash('sha256').update(digest).digest('hex'), action, party.revision, party.roundId, at);
            if (action === 'lock') run('INSERT INTO party_locks VALUES (?, ?, ?)', party.id, party.lock, body);
        }),
    };
    const preferences: PreferenceStore = {
        having: key => all('SELECT p.account_id AS id FROM preferences p WHERE EXISTS (SELECT 1 FROM json_each(p.body) j WHERE j.key = ? AND j.type <> ?) ORDER BY p.account_id', key, 'null').map(r => String(r['id'])),
        get: id => { const r = one('SELECT rev, body FROM preferences WHERE account_id = ?', id); return r ? { rev: Number(r['rev']), chosen: JSON.parse(String(r['body'])) as Record<string, unknown> } : null; },
        change: (id, patch, now) => tx(() => {
            const was = preferences.get(id), chosen = Object.fromEntries(Object.entries({ ...was?.chosen, ...patch }).filter(([, v]) => v !== null && v !== undefined)), rev = (was?.rev ?? 0) + 1;
            run('INSERT INTO preferences (account_id, rev, body, updated_at) VALUES (?, ?, ?, ?) ON CONFLICT(account_id) DO UPDATE SET rev = excluded.rev, body = excluded.body, updated_at = excluded.updated_at', id, rev, JSON.stringify(chosen), now);
            return { rev, chosen };
        }),
    };
    const assets: Ports['assets'] = {
        atomic: tx,
        list: (story,owner,branch) => all('SELECT body FROM picture_jobs WHERE story=? AND owner=? AND branch=? ORDER BY rowid DESC',story,owner,branch).map(r => JSON.parse(String(r['body']))),
        get: id => JSON.parse(String(one('SELECT body FROM picture_jobs WHERE id=?',id)?.['body'] ?? 'null')),
        save: x => { run('INSERT INTO picture_jobs VALUES (?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET body=excluded.body WHERE story=excluded.story AND owner=excluded.owner AND branch=excluded.branch',x.id,x.story,x.owner,x.branch,JSON.stringify(x)); },
        has: (story,hash) => !!one('SELECT 1 FROM picture_data WHERE story=? AND hash=?',story,hash),
        bytes: (story,hash) => one('SELECT png FROM picture_data WHERE story=? AND hash=?',story,hash)?.['png'] as string ?? null,
        put: (story,hash,png) => { run('INSERT OR IGNORE INTO picture_data VALUES (?,?,?)',story,hash,png); },
        prune: story => { run(`DELETE FROM picture_data WHERE story=? AND NOT EXISTS
            (SELECT 1 FROM picture_jobs WHERE story=? AND json_extract(body,'$.status')='ready' AND json_extract(body,'$.hash')=picture_data.hash)`,story,story); },
        dispatch: id => JSON.parse(String(one('SELECT body FROM group_dispatch WHERE id=?',id)?.['body'] ?? 'null')),
        record: d => { run('INSERT INTO group_dispatch VALUES (?,?,?,?) ON CONFLICT(id) DO UPDATE SET body=excluded.body WHERE owner=excluded.owner AND story=excluded.story',d.id,d.story,d.owner,JSON.stringify(d)); },
        recover: () => tx(() => {
            run(`UPDATE picture_jobs SET body=json_set(body,'$.status','unknown','$.note','Server restarted. Check this job before requesting another.') WHERE json_extract(body,'$.status')='running'`);
            run(`UPDATE group_dispatch SET body=json_set(body,'$.status','unknown') WHERE json_extract(body,'$.status')='sending'`);
        }),
    };
    const library: Library = {
        campaigns:owner=>all('SELECT id,version FROM simulation_editions WHERE owner=? ORDER BY version DESC',owner).map(r=>({id:String(r['id']),version:Number(r['version'])})),
        campaign:(owner,id,v)=>{
            const r=one('SELECT body FROM simulation_editions WHERE owner=? AND id=? AND version=?',owner,id,v);
            return r ? JSON.parse(String(r['body'])) : null;
        },
        setups:(owner,campaign,version)=>all(`SELECT * FROM campaign_setups WHERE owner=? AND campaign=? AND version=?
            AND (id,revision) IN (SELECT id,MAX(revision) FROM campaign_setups WHERE owner=? GROUP BY id)
            ORDER BY name,id`,owner,campaign,version,owner).map(s=>({
            id:String(s['id']),revision:Number(s['revision']),name:String(s['name']),draft:JSON.parse(String(s['draft'])),prologue:String(s['prologue']),
            stories:all(`SELECT s.id,s.title,p.revision FROM setup_plays p JOIN stories s ON p.story=s.id
                WHERE p.owner=? AND p.id=? AND s.owner_id=? AND s.trashed_at IS NULL ORDER BY s.created_at DESC`,owner,String(s['id']),owner)
                .map(r=>({id:String(r['id']),title:String(r['title']),revision:Number(r['revision'])})),
        })),
        setup:(owner,campaign,version,id,revision)=>{
            const row=one('SELECT draft FROM campaign_setups WHERE owner=? AND campaign=? AND version=? AND id=? AND revision=?',owner,campaign,version,id,revision);
            return row?JSON.parse(String(row['draft'])):null;
        },
        saveSetup:(owner,campaign,version,id,revision,name,draft,prologue)=>{
            run('INSERT INTO campaign_setups VALUES(?,?,?,?,?,?,?,?)',owner,campaign,version,id,revision,name,JSON.stringify(draft),prologue);
        },
        setupPlay:(owner,story,id,revision)=>{run('INSERT INTO setup_plays VALUES(?,?,?,?)',story,owner,id,revision);},
        installCampaign:(owner,x,sum)=>{run('INSERT INTO simulation_editions VALUES(?,?,?,?,?)',owner,x.id,x.version,JSON.stringify(x),sum);},
        instance:id=>{
            const r=one('SELECT * FROM simulation_runs WHERE story=?',id);
            return r ? {...JSON.parse(String(r['pin'])),test:r['testing']===1,guidance:String(r['guidance']),boundary:Number(r['boundary']),script:JSON.parse(String(r['script']))} : null;
        },
        launch:(id,pin,guidance,boundary,script)=>{run('INSERT INTO simulation_runs VALUES(?,?,?,?,?,?)',id,JSON.stringify(pin),guidance,boundary,Number(pin.test),JSON.stringify(script));},
        keepTest:id=>{run('UPDATE simulation_runs SET testing=0 WHERE story=?',id);},
        campaignWorld:id=>!!one('SELECT world FROM simulation_worlds WHERE world=?',id),
        bindWorld:(owner,id,sum)=>{run('INSERT INTO simulation_worlds VALUES(?,?,?)',id,owner,sum);},
        worldMatches:(owner,id,sum)=>!!one('SELECT world FROM simulation_worlds WHERE world=? AND owner=? AND fingerprint=?',id,owner,sum),
        digest: sha256,
        scenarios: owner => all(`SELECT id, version, json_extract(body, '$.title') AS title FROM campaign_editions
            WHERE account_id = ? AND (id, version) IN (SELECT id, MAX(version) FROM campaign_editions WHERE account_id = ? GROUP BY id)
            ORDER BY title COLLATE NOCASE, id`, owner, owner).map(r => ({ id: String(r['id']), version: Number(r['version']), title: String(r['title']) })),
        edition: (owner, id, version) => {
            const r = one('SELECT * FROM campaign_editions WHERE account_id = ? AND id = ? AND (? IS NULL OR version = ?) ORDER BY version DESC LIMIT 1', owner, id, version ?? null, version ?? null);
            return r ? { id, version: Number(r['version']), receipt: String(r['receipt']), scenario: JSON.parse(String(r['body'])), pin: { id: String(r['world_id']), version: Number(r['world_version']) } } : null;
        },
        appendEdition: (owner, x) => { run('INSERT INTO campaign_editions VALUES (?, ?, ?, ?, ?, ?, ?)', owner, x.id, x.version, x.pin.id, x.pin.version, JSON.stringify(x.scenario), x.receipt); },
        atomic: tx,
        templates: owner => all(`SELECT id, version, json_extract(body, '$.title') AS title FROM world_templates
            WHERE account_id = ? AND (id, version) IN (SELECT id, MAX(version) FROM world_templates WHERE account_id = ? GROUP BY id)
            ORDER BY title COLLATE NOCASE, id`, owner, owner).map(r => ({ id: String(r['id']), version: Number(r['version']), title: String(r['title']) })),
        template: (owner, id, version) => {
            const r = version === undefined
                ? one('SELECT version, body FROM world_templates WHERE account_id = ? AND id = ? ORDER BY version DESC LIMIT 1', owner, id)
                : one('SELECT version, body FROM world_templates WHERE account_id = ? AND id = ? AND version = ?', owner, id, version);
            return r ? { id, version: Number(r['version']), body: JSON.parse(String(r['body'])) } : null;
        },
        appendTemplate: (owner, x) => { run('INSERT INTO world_templates VALUES (?, ?, ?, ?)', owner, x.id, x.version, JSON.stringify(x.body)); },
        list: account => all(`${ITEM} WHERE l.account_id = ? ORDER BY l.kind, l.rowid`, account).map(itemOf),
        get: id => { const r = one(`${ITEM} WHERE l.id = ?`, id); return r ? itemOf(r) : null; },
        versions: id => all('SELECT * FROM library_versions WHERE item_id = ? ORDER BY version DESC', id).map(r => ({ version: Number(r['version']), body: JSON.parse(String(r['body'])) as LibraryRecord['body'], createdAt: String(r['created_at']) })),
        body: (id, version) => { const r = one('SELECT body FROM library_versions WHERE item_id = ? AND version = ?', id, version); return r ? JSON.parse(String(r['body'])) as LibraryRecord['body'] : null; },
        save: (x, base) => tx(() => {
            const done = base === 0
                ? run('INSERT INTO library (id, account_id, kind, version, created_at, updated_at) VALUES (?, ?, ?, 1, ?, ?) ON CONFLICT(id) DO NOTHING', x.id, x.accountId, x.kind, x.now, x.now)
                : run('UPDATE library SET version = version + 1, updated_at = ? WHERE id = ? AND account_id = ? AND kind = ? AND version = ?', x.now, x.id, x.accountId, x.kind, base);
            if (done.changes !== 1) return false;
            run('INSERT INTO library_versions (item_id, version, body, created_at) VALUES (?, ?, ?, ?)', x.id, base + 1, JSON.stringify(x.body), x.now);
            return true;
        }),
        change: (id, x) => tx(() => {
            if (x.standard) run('UPDATE library SET standard = 0 WHERE standard = 1 AND account_id = (SELECT account_id FROM library WHERE id = ?)', id);
            if (x.archived !== undefined) run('UPDATE library SET archived = ?, standard = CASE WHEN ? = 1 THEN 0 ELSE standard END WHERE id = ?', x.archived ? 1 : 0, x.archived ? 1 : 0, id);
            if (x.standard !== undefined) run('UPDATE library SET standard = ? WHERE id = ?', x.standard ? 1 : 0, id);
        }),
        delete: id => { run('DELETE FROM library WHERE id = ?', id); },
    };

    // ---- a story as a file, and back (P10.4) ----
    const str = (x: unknown) => String(x), orNull = (x: unknown) => (x === null ? null : String(x));
    const archive: Archive = {
        atomic: tx, validatePicture: cleanPicture,
        pin: (story,account,id,version) => { run('INSERT INTO story_packages VALUES (?,?,?,?)',story,account,id,version); },
        packageOf: (story,account) => {
            const r = one('SELECT campaign_id, edition FROM story_packages WHERE story_id=? AND account_id=?',story,account);
            return r ? { id:String(r['campaign_id']), version:Number(r['edition']) } : null;
        },
        digest: sha256,
        // By rowid: as they were made, so what something refers to comes before it.
        read: id => tx(() => {
            const s = stories.get(id)!, mine = 'branch_id IN (SELECT id FROM branches WHERE story_id = ?)';
            return {
                title: s.title, owner: s.ownerId, current: history.currentBranch(id).id,
                branches: all('SELECT * FROM branches WHERE story_id = ? ORDER BY rowid', id).map(r => branchOf(r)!).map(({ id, parentId, forkSeq, head, createdAt, name, archivedAt, again }) => ({ id, parentId, forkSeq, head, createdAt, ...(name !== null ? { name } : {}), ...(archivedAt !== null ? { archivedAt } : {}), ...(again ? { again } : {}) })),
                occurrences: all('SELECT * FROM occurrences WHERE story_id = ? ORDER BY rowid', id).map(r => ({ id: str(r['id']), branchId: str(r['branch_id']), role: r['role'] as 'player' | 'reply', authorId: orNull(r['author_id']), seq: Number(r['created_seq']), createdAt: str(r['created_at']) })),
                revisions: all('SELECT * FROM revisions WHERE story_id = ? ORDER BY rowid', id).map(r => revisionOf(r)!).map(({ id, occurrence, parentId, text, source, createdAt }) => ({ id, occurrence, parentId, text, source, createdAt })),
                events: all(`SELECT * FROM events WHERE ${mine} ORDER BY rowid`, id).map(r => ({ branchId: str(r['branch_id']), seq: Number(r['seq']), id: str(r['id']), body: JSON.parse(str(r['body'])) as StoryContents['events'][number]['body'], actorId: orNull(r['actor_id']), createdAt: str(r['created_at']) })),
                notes: all(`SELECT * FROM derivations WHERE ${mine} ORDER BY rowid`, id).map(r => ({ workKey: str(r['work_key']), kind: str(r['kind']), branchId: str(r['branch_id']), ofSeq: Number(r['of_seq']), text: str(r['text']), sourceRevision: orNull(r['source_revision']) })),
                reviews: direction.reviews(id, null).map(({ traceKey: _local, ...r }) => r),
                identities: all('SELECT * FROM identity_map WHERE story_id = ? ORDER BY rowid', id).map(r => ({ namespace: str(r['namespace']), sourceId: str(r['source_id']), targetId: str(r['target_id']) })),
                settings: direction.settings(id) as Record<string, unknown> | null,
                journal: notes.list(id, s.ownerId).map(({ storyId: _s, accountId: _a, rev: _r, ...n }) => ({ ...n, tags: [...n.tags], who: [...n.who], told: [...n.told] })),
                watching: (w => w && { follows: [...w.follows], seen: w.seen && [...w.seen] })(watching.get(id, s.ownerId)),
            };
        }),
        write: (s, x, key, digest) => tx(() => {
            const known = madeWith(s.ownerId, key, digest);
            if (known) return known;
            run('INSERT INTO stories (id, owner_id, title, created_at, create_key, create_digest) VALUES (?, ?, ?, ?, ?, ?)', s.id, s.ownerId, s.title, s.createdAt, key, sha256(digest));
            run("INSERT INTO story_members (story_id, account_id, role) VALUES (?, ?, 'owner')", s.id, s.ownerId);
            for (const b of x.branches) run('INSERT INTO branches (id, story_id, parent_id, fork_seq, head, created_at, name, archived_at, again) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)', b.id, s.id, b.parentId, b.forkSeq, b.head, b.createdAt, b.name ?? null, b.archivedAt ?? null, b.again ? 1 : 0);
            run('INSERT INTO story_current (story_id, branch_id) VALUES (?, ?)', s.id, x.current);
            const insertOccurrences = db.prepare('INSERT INTO occurrences (id, story_id, branch_id, role, author_id, created_seq, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)');
            for (const o of x.occurrences) insertOccurrences.run(o.id, s.id, o.branchId, o.role, o.authorId, o.seq, o.createdAt);
            const insertRevisions = db.prepare('INSERT INTO revisions (id, story_id, occurrence_id, parent_id, text, text_hash, source, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)');
            for (const r of x.revisions) insertRevisions.run(r.id, s.id, r.occurrence, r.parentId, r.text, sha256(r.text), r.source, r.createdAt);
            const insertEvents = db.prepare('INSERT INTO events (branch_id, seq, id, type, version, body, actor_id, created_at) VALUES (?, ?, ?, ?, 1, ?, ?, ?)');
            for (const e of x.events) insertEvents.run(e.branchId, e.seq, e.id, e.body.type, JSON.stringify(e.body), e.actorId, e.createdAt);
            for (const n of x.notes) run('INSERT INTO derivations (work_key, kind, branch_id, of_seq, text, source_revision, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)', `${s.id}:${n.workKey}`, n.kind, n.branchId, n.ofSeq, n.text, n.sourceRevision, s.createdAt);
            for (const { traceKey: _local, ...r } of x.reviews as unknown as ReviewRecord[]) { addReview(r); if (r.closedAt) run('UPDATE reviews SET closed_at = ? WHERE id = ?', r.closedAt, r.id); }
            for (const m of x.identities) run('INSERT INTO identity_map (story_id, namespace, source_id, target_id) VALUES (?, ?, ?, ?)', s.id, m.namespace, m.sourceId, m.targetId);
            if (x.settings) direction.saveSettings(s.id, x.settings as StorySettings);
            for (const n of x.journal ?? []) notes.save({ ...n, storyId: s.id, accountId: s.ownerId }, 0);
            if (x.watching) watching.save(s.id, s.ownerId, x.watching);
            return { kind: 'created' as const, story: s };
        }),
    };

    // ---- model connections, limits and calls (P08.1) ----
    const setting = <T>(key: string, none: T): T => { const r = one('SELECT value FROM model_settings WHERE key = ?', key); return r ? JSON.parse(String(r['value'])) as T : none; };
    const putSetting = (key: string, value: unknown) => { run('INSERT INTO model_settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', key, JSON.stringify(value)); };
    const spentOn = (day: string, storyId: string | null, lane: string | null): Spending => {
        const r = one(`SELECT COUNT(*) AS calls, COALESCE(SUM(CASE WHEN state = 'settled' THEN cost_micros END), 0) AS cost,
            COALESCE(SUM(CASE WHEN state <> 'reserved' AND cost_micros IS NULL THEN 1 ELSE 0 END), 0) AS unknown,
            COALESCE(SUM(CASE WHEN state = 'reserved' OR cost_micros IS NULL THEN estimate_micros END), 0) AS reserved
            FROM model_calls WHERE day = ? AND (? IS NULL OR story_id = ?) AND (? IS NULL OR lane = ?)`, day, storyId, storyId, lane, lane)!;
        return { calls: Number(r['calls']), costMicros: Number(r['cost']), unknownCost: Number(r['unknown']), reservedMicros: Number(r['reserved']) };
    };
    const routing = () => setting<ModelRouting>('routing', { mode: 'legacy', local: [] });
    const routingRevision = () => setting('routingRevision', 0);
    const advanceRouting = () => putSetting('routingRevision', routingRevision() + 1);
    const revoke = (id:string) => {
        const policy = routing();
        if (policy.local.includes(id)) putSetting('routing', { ...policy, local: policy.local.filter(x => x !== id) });
    };
    const models: ModelStore = {
        connections: () => all('SELECT body FROM model_connections ORDER BY id').map(r => JSON.parse(String(r['body'])) as Connection),
        putConnection: c => tx(() => {
            const prev = one('SELECT body FROM model_connections WHERE id = ?', c.id);
            const was: Connection | undefined = prev && JSON.parse(String(prev['body']));
            if (was?.baseUrl !== c.baseUrl || was.kind !== c.kind || was.adapter !== c.adapter) revoke(c.id);
            advanceRouting();
            run('INSERT INTO model_connections (id, body) VALUES (?, ?) ON CONFLICT(id) DO UPDATE SET body = excluded.body', c.id, JSON.stringify(c));
        }),
        deleteConnection: id => tx(() => {
            revoke(id);
            advanceRouting();
            putSetting('assignments', setting<Assignment[]>('assignments', []).filter(a => a.connectionId !== id));
            return run('DELETE FROM model_connections WHERE id = ?', id).changes === 1;
        }),
        assignments: () => setting<Assignment[]>('assignments', []),
        routing, routingRevision,
        setAssignments: (list, policy, expectedRevision) => tx(() => {
            if (expectedRevision !== undefined && expectedRevision !== routingRevision()) return false;
            advanceRouting();
            putSetting('assignments', list);
            if (policy) putSetting('routing', policy);
            return true;
        }),
        limits: () => setting<Limit[]>('limits', []),
        setLimits: list => putSetting('limits', list),
        paused: () => setting<Pause>('paused', 'off'),
        setPaused: x => putSetting('paused', x),
        reserve: r => tx(() => {
            for (const l of setting<Limit[]>('limits', [])) {
                if (l.scope !== 'all' && l.scope !== r.storyId) continue;
                if (l.lane === 'background' && r.lane !== 'background') continue;
                const why = limitProblem(l, spentOn(r.day, l.scope === 'all' ? null : l.scope, l.lane === 'all' ? null : l.lane), r.estimateMicros);
                if (why) return { ok: false as const, limit: l, why };
            }
            run("INSERT INTO model_calls (id, day, story_id, attempt_id, purpose, lane, connection, model, started_at, state, estimate_micros) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'reserved', ?)",
                r.id, r.day, r.storyId, r.attemptId, r.purpose, r.lane, r.connection, r.model, r.startedAt, r.estimateMicros);
            return { ok: true as const };
        }),
        settle: c => { run("UPDATE model_calls SET state = 'settled', cost_micros = ?, receipt = ? WHERE id = ? AND state = 'reserved'", c.costMicros, JSON.stringify(c), c.id); },
        recover: () => Number(run("UPDATE model_calls SET state = 'lost' WHERE state = 'reserved'").changes),
        receipts: (storyId, limit) => all('SELECT receipt FROM model_calls WHERE receipt IS NOT NULL AND (? IS NULL OR story_id = ?) ORDER BY started_at DESC, rowid DESC LIMIT ?', storyId, storyId, limit).map(r => JSON.parse(String(r['receipt'])) as CallReceipt),
        spent: (day, storyId) => ({ all: spentOn(day, storyId, null), background: spentOn(day, storyId, 'background') }),
    };
    const admins: Store['admins'] = {
        isAdmin: id => one('SELECT admin FROM accounts WHERE id = ? AND disabled = 0', id)?.['admin'] === 1,
        set: (id, admin) => run('UPDATE accounts SET admin = ? WHERE id = ?', admin ? 1 : 0, id).changes === 1,
    };

    return {
        file, assets, parties, preferences, library, notes, watching, archive, accounts, sessions, stories, history, turns, jobs, direction, admins, models, worlds, version,
        migrate(now) {
            db.exec('BEGIN IMMEDIATE');
            try {
                const have = version();
                if (have > expected) throw new NewerSchemaError(have, expected);
                const applied: number[] = [];
                for (const m of migrations.filter(x => x.id > have)) {
                    if (m.sql) db.exec(m.sql);
                    m.run?.(db, now.toISOString());
                    run('INSERT INTO schema_migrations (id, name, applied_at) VALUES (?, ?, ?)', m.id, m.name, now.toISOString());
                    applied.push(m.id);
                }
                const fk = all('PRAGMA foreign_key_check');
                if (fk.length) throw new Error(`migration left ${fk.length} broken references`);
                db.exec('COMMIT');
                return applied;
            } catch (e) {
                db.exec('ROLLBACK');
                throw e;
            }
        },
        backup(target) {
            mkdirSync(dirname(target), { recursive: true });
            if (existsSync(target)) throw new Error('backup target exists');
            db.prepare('VACUUM INTO ?').run(target);
            const copy = new DatabaseSync(target, { readOnly: true });
            try {
                const ok = (copy.prepare('PRAGMA integrity_check').get() as { integrity_check: string }).integrity_check === 'ok';
                const same = (copy.prepare('SELECT COALESCE(MAX(id), 0) AS v FROM schema_migrations').get() as { v: number }).v === version();
                if (!ok || !same) throw new Error('backup failed its check');
            } catch (e) {
                copy.close();
                rmSync(target, { force: true });
                throw e;
            }
            copy.close();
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
        expireDrafts: now => tx(() => expire(now)),
        close() { db.close(); },
    };
}

/** The application's ports, backed by this store. */
export function portsOf(store: Store, ids: Ids, clock: Clock): Ports {
    return { assets: store.assets, parties: store.parties, preferences: store.preferences, library: store.library, watching: store.watching, notes: store.notes, archive: store.archive, accounts: store.accounts, sessions: store.sessions, stories: store.stories, history: store.history, turns: store.turns, jobs: store.jobs, direction: store.direction, admins: store.admins, models: store.models, worlds: store.worlds, ids, clock };
}

import { cleanPicture } from './picture.ts';
export { cleanPicture, digest, decoded } from './picture.ts';
