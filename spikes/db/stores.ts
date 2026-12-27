// P02.1 spike: the staged turn's commit (docs/TURN-CONTRACT.md step 5) on SQLite and on PostgreSQL, the same logic
// and the same rows. A commit names the head it expects; a known command id returns as a duplicate; a moved head is
// refused as stale. Lock wait is the time to get the branch's write lock.
import { DatabaseSync } from 'node:sqlite';
import { randomUUID } from 'node:crypto';
import pg from 'pg';

export type Outcome = { result: 'committed' | 'stale' | 'duplicate'; lockWaitMs: number; totalMs: number; head: string };
export type Check = { ok: boolean; problems: string[]; branches: number; revisions: number; commands: number };
export interface Store {
    init(): Promise<void>;
    start(branchId: string): Promise<string>;
    head(branchId: string): Promise<string>;
    commit(branchId: string, commandId: string, expectedHead: string): Promise<Outcome>;
    read(branchId: string): Promise<number>; // the projection a page reads: head revision and its world; returns bytes
    verify(): Promise<Check>;
    close(): Promise<void>;
}

// A turn's rows at a realistic size: about 2 KB of text and 6 KB of world.
const TEXT = 'She sets the mug down and looks at the clock. '.repeat(44);
const WORLD = JSON.stringify({ clock: '2026-10-05T10:20', where: Object.fromEntries(Array.from({ length: 60 }, (_, i) => [`person-${i}`, `place-${i % 9}`])),
    facts: Array.from({ length: 40 }, (_, i) => ({ id: `fact-${i}`, text: 'A fact that the story keeps about someone.', knownBy: ['a', 'b'] })) });
const now = () => performance.now();

const SCHEMA = (blob: string) => `
CREATE TABLE IF NOT EXISTS branches (branch_id TEXT PRIMARY KEY, head TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS revisions (revision_id TEXT PRIMARY KEY, branch_id TEXT NOT NULL, parent TEXT, seq INTEGER NOT NULL,
    text TEXT NOT NULL, world ${blob} NOT NULL, UNIQUE (branch_id, seq));
CREATE TABLE IF NOT EXISTS commands (command_id TEXT PRIMARY KEY, branch_id TEXT NOT NULL, revision_id TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS outbox (job_id TEXT PRIMARY KEY, revision_id TEXT NOT NULL, status TEXT NOT NULL);`;

const VERIFY = [
    ['a branch head that is not one of its revisions', `SELECT count(*) AS n FROM branches b WHERE NOT EXISTS (SELECT 1 FROM revisions r WHERE r.revision_id = b.head AND r.branch_id = b.branch_id)`],
    ['a revision whose parent is missing', `SELECT count(*) AS n FROM revisions r WHERE r.parent IS NOT NULL AND NOT EXISTS (SELECT 1 FROM revisions p WHERE p.revision_id = r.parent)`],
    ['a turn without its command receipt', `SELECT count(*) AS n FROM revisions r WHERE r.parent IS NOT NULL AND NOT EXISTS (SELECT 1 FROM commands c WHERE c.revision_id = r.revision_id)`],
    ['a receipt without its turn', `SELECT count(*) AS n FROM commands c WHERE NOT EXISTS (SELECT 1 FROM revisions r WHERE r.revision_id = c.revision_id)`],
    ['a turn without its outbox job', `SELECT count(*) AS n FROM revisions r WHERE r.parent IS NOT NULL AND NOT EXISTS (SELECT 1 FROM outbox o WHERE o.revision_id = r.revision_id)`],
    ['a head that is not the latest revision of its branch', `SELECT count(*) AS n FROM branches b JOIN revisions r ON r.revision_id = b.head WHERE r.seq <> (SELECT max(seq) FROM revisions x WHERE x.branch_id = b.branch_id)`],
    ['two revisions with the same parent (a fork no one asked for)', `SELECT count(*) AS n FROM (SELECT parent FROM revisions WHERE parent IS NOT NULL GROUP BY parent HAVING count(*) > 1) d`],
] as const;

export class SqliteStore implements Store {
    db: DatabaseSync;
    constructor(file: string) {
        this.db = new DatabaseSync(file);
        this.db.exec('PRAGMA journal_mode = WAL; PRAGMA synchronous = FULL; PRAGMA busy_timeout = 30000;');
    }
    async init() { this.db.exec(SCHEMA('TEXT')); }
    async start(branchId: string) {
        const r = randomUUID();
        this.db.exec('BEGIN IMMEDIATE');
        this.db.prepare('INSERT INTO revisions VALUES (?, ?, NULL, 0, ?, ?)').run(r, branchId, '', WORLD);
        this.db.prepare('INSERT INTO branches VALUES (?, ?)').run(branchId, r);
        this.db.exec('COMMIT');
        return r;
    }
    async head(branchId: string) { return (this.db.prepare('SELECT head FROM branches WHERE branch_id = ?').get(branchId) as { head: string }).head; }
    async commit(branchId: string, commandId: string, expectedHead: string): Promise<Outcome> {
        const t0 = now();
        this.db.exec('BEGIN IMMEDIATE'); // waits (busy_timeout) for the one write lock
        const lockWaitMs = now() - t0;
        try {
            const head = (this.db.prepare('SELECT head FROM branches WHERE branch_id = ?').get(branchId) as { head: string }).head;
            if (this.db.prepare('SELECT 1 FROM commands WHERE command_id = ?').get(commandId)) { this.db.exec('COMMIT'); return { result: 'duplicate', lockWaitMs, totalMs: now() - t0, head }; }
            if (head !== expectedHead) { this.db.exec('COMMIT'); return { result: 'stale', lockWaitMs, totalMs: now() - t0, head }; }
            const seq = (this.db.prepare('SELECT max(seq) AS s FROM revisions WHERE branch_id = ?').get(branchId) as { s: number }).s + 1;
            const r = randomUUID();
            this.db.prepare('INSERT INTO revisions VALUES (?, ?, ?, ?, ?, ?)').run(r, branchId, head, seq, TEXT, WORLD);
            this.db.prepare('UPDATE branches SET head = ? WHERE branch_id = ?').run(r, branchId);
            this.db.prepare('INSERT INTO commands VALUES (?, ?, ?)').run(commandId, branchId, r);
            this.db.prepare("INSERT INTO outbox VALUES (?, ?, 'pending')").run(`${r}:enrich`, r);
            this.db.exec('COMMIT');
            return { result: 'committed', lockWaitMs, totalMs: now() - t0, head: r };
        } catch (e) { if (this.db.isTransaction) this.db.exec('ROLLBACK'); throw e; }
    }
    async read(branchId: string) {
        const r = this.db.prepare('SELECT r.text, r.world FROM branches b JOIN revisions r ON r.revision_id = b.head WHERE b.branch_id = ?').get(branchId) as { text: string; world: string };
        return r.text.length + r.world.length;
    }
    async verify(): Promise<Check> {
        const problems: string[] = [];
        const ic = (this.db.prepare('PRAGMA integrity_check').get() as { integrity_check: string }).integrity_check;
        if (ic !== 'ok') problems.push(`integrity_check: ${ic}`);
        for (const [what, sql] of VERIFY) { const n = Number((this.db.prepare(sql).get() as { n: number }).n); if (n) problems.push(`${n} × ${what}`); }
        const count = (t: string) => Number((this.db.prepare(`SELECT count(*) AS n FROM ${t}`).get() as { n: number }).n);
        return { ok: !problems.length, problems, branches: count('branches'), revisions: count('revisions'), commands: count('commands') };
    }
    async close() { this.db.close(); }
}

export class PgStore implements Store {
    c: pg.Client;
    constructor(url: string) { this.c = new pg.Client({ connectionString: url }); }
    async connect() { await this.c.connect(); return this; }
    async init() { await this.c.query(SCHEMA('JSONB')); }
    async start(branchId: string) {
        const r = randomUUID();
        await this.c.query('BEGIN');
        await this.c.query('INSERT INTO revisions VALUES ($1, $2, NULL, 0, $3, $4)', [r, branchId, '', WORLD]);
        await this.c.query('INSERT INTO branches VALUES ($1, $2)', [branchId, r]);
        await this.c.query('COMMIT');
        return r;
    }
    async head(branchId: string) { return (await this.c.query('SELECT head FROM branches WHERE branch_id = $1', [branchId])).rows[0].head; }
    async commit(branchId: string, commandId: string, expectedHead: string): Promise<Outcome> {
        const t0 = now();
        await this.c.query('BEGIN');
        try {
            const head = (await this.c.query('SELECT head FROM branches WHERE branch_id = $1 FOR UPDATE', [branchId])).rows[0].head as string; // the branch's write lock
            const lockWaitMs = now() - t0;
            if ((await this.c.query('SELECT 1 FROM commands WHERE command_id = $1', [commandId])).rowCount) { await this.c.query('COMMIT'); return { result: 'duplicate', lockWaitMs, totalMs: now() - t0, head }; }
            if (head !== expectedHead) { await this.c.query('COMMIT'); return { result: 'stale', lockWaitMs, totalMs: now() - t0, head }; }
            const seq = (await this.c.query('SELECT max(seq) AS s FROM revisions WHERE branch_id = $1', [branchId])).rows[0].s + 1;
            const r = randomUUID();
            await this.c.query('INSERT INTO revisions VALUES ($1, $2, $3, $4, $5, $6)', [r, branchId, head, seq, TEXT, WORLD]);
            await this.c.query('UPDATE branches SET head = $1 WHERE branch_id = $2', [r, branchId]);
            await this.c.query('INSERT INTO commands VALUES ($1, $2, $3)', [commandId, branchId, r]);
            await this.c.query("INSERT INTO outbox VALUES ($1, $2, 'pending')", [`${r}:enrich`, r]);
            await this.c.query('COMMIT');
            return { result: 'committed', lockWaitMs, totalMs: now() - t0, head: r };
        } catch (e) { await this.c.query('ROLLBACK').catch(() => {}); throw e; }
    }
    async read(branchId: string) {
        const r = (await this.c.query('SELECT r.text, r.world::text AS world FROM branches b JOIN revisions r ON r.revision_id = b.head WHERE b.branch_id = $1', [branchId])).rows[0];
        return r.text.length + r.world.length;
    }
    async verify(): Promise<Check> {
        const problems: string[] = [];
        for (const [what, sql] of VERIFY) { const n = Number((await this.c.query(sql)).rows[0].n); if (n) problems.push(`${n} × ${what}`); }
        const count = async (t: string) => Number((await this.c.query(`SELECT count(*) AS n FROM ${t}`)).rows[0].n);
        return { ok: !problems.length, problems, branches: await count('branches'), revisions: await count('revisions'), commands: await count('commands') };
    }
    async close() { await this.c.end(); }
}

export async function open(kind: string, spec: string): Promise<Store> {
    return kind === 'sqlite' ? new SqliteStore(spec) : await new PgStore(spec).connect();
}
