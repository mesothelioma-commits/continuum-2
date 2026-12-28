// P02 spike (ADR-0002): one native turn per docs/TURN-CONTRACT.md. Accept a command, record an attempt, stage the
// reply beat by beat at each beat's own time, check its claims, commit the selected revision, its operations and the
// new head in one transaction, recover after a crash, undo. SQLite (node:sqlite) for the spike; P02.1 compares it with
// PostgreSQL. The world model is deliberately tiny: clock, where people are, events, threads, plans.
import { DatabaseSync } from 'node:sqlite';
import { randomUUID } from 'node:crypto';
import { applyVerdicts, type Diff, type Fact, type Verdict } from './checker.ts';

export type World = {
    clock: string; // naive local time, YYYY-MM-DDTHH:MM
    where: Record<string, string>;
    events: Record<string, { at: string; done: boolean }>;
    threads: Record<string, { resolved: boolean }>;
    plans: Record<string, { at: string; note: string }>;
};
export type Op =
    | { op: 'clock.advance'; minutes: number }
    | { op: 'clock.set'; to: string }
    | { op: 'move'; who: string; to: string }
    | { op: 'event.done'; id: string }
    | { op: 'thread.resolve'; id: string }
    | { op: 'plan.add'; id: string; at: string; note: string };
export type Claim =
    | { kind: 'now'; time: string; match: string }
    | { kind: 'past'; time: string; match: string }
    | { kind: 'present'; who: string; where: string; match: string }
    | { kind: 'due'; event: string; match: string };
export type Beat = { text: string; ops: Op[]; claims: Claim[] };
export type Provider = { reply(input: { text: string; world: World }): Beat[] };
export type Command = { commandId: string; branchId: string; expectedHead: string; text: string };
export type Receipt = { commandId: string; attemptId: string; revisionId: string; head: string };
export type CommittedOp = Op & { opId: string; beat: number };
export type Revision = { revisionId: string; branchId: string; messageId: string; parent: string | null; text: string; original: string; diffs: Diff[]; world: World; ops: CommittedOp[] };

export class Stale extends Error { code = 412; head: string; constructor(head: string) { super(`stale: the branch head is ${head}`); this.head = head; } }
export class Crash extends Error { constructor(at: string) { super(`simulated crash ${at}`); } }

const addMinutes = (t: string, m: number) => new Date(Date.parse(`${t}:00Z`) + m * 60_000).toISOString().slice(0, 16);
const hhmm = (t: string) => t.slice(11, 16);

function apply(w: World, op: Op): World {
    const n = structuredClone(w);
    switch (op.op) {
        case 'clock.advance': if (!(op.minutes > 0)) throw new Error('an advance moves forward'); n.clock = addMinutes(n.clock, op.minutes); break;
        case 'clock.set': if (op.to < n.clock) throw new Error('the clock does not go back'); n.clock = op.to; break;
        case 'move': n.where[op.who] = op.to; break;
        case 'event.done': if (!n.events[op.id] || n.events[op.id].done) throw new Error(`no open event ${op.id}`); if (n.events[op.id].at > n.clock) throw new Error(`event ${op.id} is not due`); n.events[op.id].done = true; break;
        case 'thread.resolve': if (!n.threads[op.id] || n.threads[op.id].resolved) throw new Error(`no open thread ${op.id}`); n.threads[op.id].resolved = true; break;
        case 'plan.add': n.plans[op.id] = { at: op.at, note: op.note }; break; // a plan moves no clock
    }
    return n;
}

/** Judge one claim against the world at its beat's time. Only a contradicted current time proposes an edit. */
function judge(c: Claim, w: World, base: string, span: Verdict['span'], claimId: string): Verdict {
    const cite = (fact: string, value: string) => ({ fact, value, at: w.clock, audience: 'all', revision: base });
    switch (c.kind) {
        case 'now': return hhmm(w.clock) === c.time ? { claimId, verdict: 'consistent', span }
            : { claimId, verdict: 'contradicted', citation: cite('clock', w.clock), span, replacement: hhmm(w.clock) };
        case 'past': return { claimId, verdict: 'consistent', span }; // a time named as past is not checked as current
        case 'present': return w.where[c.who] === undefined ? { claimId, verdict: 'unknown', span }
            : { claimId, verdict: w.where[c.who] === c.where ? 'consistent' : 'contradicted', span, citation: cite(`where.${c.who}`, w.where[c.who]) };
        case 'due': { const e = w.events[c.event];
            return !e ? { claimId, verdict: 'unknown', span } : { claimId, verdict: e.at <= w.clock ? 'consistent' : 'contradicted', span, citation: cite(`event.${c.event}`, e.at) }; }
    }
}

export class Engine {
    db: DatabaseSync;
    provider: Provider;
    crashAt: string | null;

    constructor(file: string, { provider, crashAt = null }: { provider: Provider; crashAt?: 'afterGenerate' | 'beforeCommit' | 'afterCommit' | null }) {
        this.db = new DatabaseSync(file);
        this.provider = provider;
        this.crashAt = crashAt;
        this.db.exec(`PRAGMA journal_mode = WAL;
            CREATE TABLE IF NOT EXISTS branches (branch_id TEXT PRIMARY KEY, conversation_id TEXT NOT NULL, head TEXT NOT NULL);
            CREATE TABLE IF NOT EXISTS revisions (revision_id TEXT PRIMARY KEY, branch_id TEXT NOT NULL, message_id TEXT NOT NULL, parent TEXT,
                seq INTEGER NOT NULL, text TEXT NOT NULL, original TEXT NOT NULL, diffs TEXT NOT NULL, world TEXT NOT NULL, ops TEXT NOT NULL);
            CREATE TABLE IF NOT EXISTS attempts (attempt_id TEXT PRIMARY KEY, command_id TEXT NOT NULL UNIQUE, branch_id TEXT NOT NULL,
                base TEXT NOT NULL, status TEXT NOT NULL, input TEXT NOT NULL, beats TEXT);
            CREATE TABLE IF NOT EXISTS commands (command_id TEXT PRIMARY KEY, receipt TEXT NOT NULL);
            CREATE TABLE IF NOT EXISTS outbox (job_id TEXT PRIMARY KEY, attempt_id TEXT NOT NULL, kind TEXT NOT NULL, status TEXT NOT NULL);
            CREATE TABLE IF NOT EXISTS trace (attempt_id TEXT NOT NULL, seq INTEGER NOT NULL, stage TEXT NOT NULL, detail TEXT NOT NULL);`);
    }

    close() { this.db.close(); }
    private crash(at: string) { if (this.crashAt === at) { this.crashAt = null; throw new Crash(at); } }
    private log(attemptId: string, stage: string, detail: object) {
        const seq = (this.db.prepare('SELECT count(*) AS n FROM trace WHERE attempt_id = ?').get(attemptId) as { n: number }).n;
        this.db.prepare('INSERT INTO trace VALUES (?, ?, ?, ?)').run(attemptId, seq, stage, JSON.stringify(detail));
    }

    start(conversationId: string, world: World): string {
        const branchId = randomUUID(), revisionId = randomUUID();
        this.db.exec('BEGIN IMMEDIATE');
        this.db.prepare('INSERT INTO revisions VALUES (?, ?, ?, NULL, 0, ?, ?, ?, ?, ?)').run(revisionId, branchId, randomUUID(), '', '', '[]', JSON.stringify(world), '[]');
        this.db.prepare('INSERT INTO branches VALUES (?, ?, ?)').run(branchId, conversationId, revisionId);
        this.db.exec('COMMIT');
        return branchId;
    }

    head(branchId: string): string {
        const r = this.db.prepare('SELECT head FROM branches WHERE branch_id = ?').get(branchId) as { head: string } | undefined;
        if (!r) throw new Error('no such branch');
        return r.head;
    }
    revision(id: string): Revision {
        const r = this.db.prepare('SELECT * FROM revisions WHERE revision_id = ?').get(id) as Record<string, string>;
        if (!r) throw new Error('no such revision');
        return { revisionId: r.revision_id, branchId: r.branch_id, messageId: r.message_id, parent: r.parent, text: r.text, original: r.original,
            diffs: JSON.parse(r.diffs), world: JSON.parse(r.world), ops: JSON.parse(r.ops) };
    }
    revisions(branchId: string): Revision[] {
        return (this.db.prepare('SELECT revision_id FROM revisions WHERE branch_id = ? ORDER BY seq').all(branchId) as { revision_id: string }[]).map(r => this.revision(r.revision_id));
    }
    world(branchId: string): World { return this.revision(this.head(branchId)).world; }
    /** The operations of the selected history, oldest first. */
    operations(branchId: string): CommittedOp[] {
        const chain: Revision[] = [];
        for (let id: string | null = this.head(branchId); id; id = chain[chain.length - 1].parent) chain.push(this.revision(id));
        return chain.reverse().flatMap(r => r.ops);
    }
    trace(attemptId: string): { stage: string; detail: Record<string, string> }[] {
        return (this.db.prepare('SELECT stage, detail FROM trace WHERE attempt_id = ? ORDER BY seq').all(attemptId) as { stage: string; detail: string }[])
            .map(r => ({ stage: r.stage, detail: JSON.parse(r.detail) }));
    }

    send(cmd: Command): Receipt {
        const done = this.db.prepare('SELECT receipt FROM commands WHERE command_id = ?').get(cmd.commandId) as { receipt: string } | undefined;
        if (done) return JSON.parse(done.receipt);
        let a = this.db.prepare('SELECT * FROM attempts WHERE command_id = ?').get(cmd.commandId) as Record<string, string> | undefined;
        if (!a) {
            const head = this.head(cmd.branchId);
            if (cmd.expectedHead !== head) throw new Stale(head);
            const attemptId = randomUUID();
            this.db.prepare('INSERT INTO attempts VALUES (?, ?, ?, ?, ?, ?, NULL)').run(attemptId, cmd.commandId, cmd.branchId, head, 'planned', cmd.text);
            this.log(attemptId, 'accept', { commandId: cmd.commandId, base: head });
            a = this.db.prepare('SELECT * FROM attempts WHERE attempt_id = ?').get(attemptId) as Record<string, string>;
        }
        const attemptId = a.attempt_id, base = a.base;
        if (a.status === 'discarded') throw new Stale(this.head(cmd.branchId));
        const baseWorld = this.revision(base).world;
        let beats: Beat[];
        if (a.status === 'planned') {
            beats = this.provider.reply({ text: a.input, world: baseWorld });
            this.db.prepare("UPDATE attempts SET beats = ?, status = 'generated' WHERE attempt_id = ?").run(JSON.stringify(beats), attemptId);
            this.log(attemptId, 'generate', { beats: String(beats.length) });
            this.crash('afterGenerate');
        } else beats = JSON.parse(a.beats);

        // Stage: each beat at its own time; operation ids come from the attempt, so a retry reuses them.
        this.db.prepare("DELETE FROM trace WHERE attempt_id = ? AND stage IN ('stage', 'check', 'refuse', 'repair', 'veto')").run(attemptId);
        let w = baseWorld, offset = 0, n = 0;
        const ops: CommittedOp[] = [], verdicts: Verdict[] = [];
        // The facts as staged at each beat's time, which a citation must resolve to (all are public in this spike).
        const facts = new Map<string, Fact>();
        const record = (world: World) => {
            const at = world.clock, fact = (name: string, value: string) => facts.set(`${name}@${at}`, { value, revision: base, audience: ['all'] });
            fact('clock', world.clock);
            for (const [who, where] of Object.entries(world.where)) fact(`where.${who}`, where);
            for (const [id, e] of Object.entries(world.events)) fact(`event.${id}`, e.at);
        };
        beats.forEach((beat, i) => {
            for (const op of beat.ops) {
                const opId = `${attemptId}:${n++}`;
                try { w = apply(w, op); ops.push({ ...op, opId, beat: i }); }
                catch (e) { this.log(attemptId, 'refuse', { opId, op: op.op, reason: (e as Error).message }); }
            }
            record(w);
            this.log(attemptId, 'stage', { beat: String(i), at: w.clock });
            beat.claims.forEach((c, k) => {
                const at = beat.text.indexOf(c.match);
                const span = at < 0 ? undefined : { start: offset + at, end: offset + at + c.match.length, text: c.match };
                const v = judge(c, w, base, span, `b${i}c${k}`);
                verdicts.push(v);
                this.log(attemptId, 'check', { claimId: v.claimId, kind: c.kind, verdict: v.verdict, at: w.clock });
            });
            offset += beat.text.length + 1;
        });
        const original = beats.map(b => b.text).join(' ');
        const checked = applyVerdicts(original, verdicts, { reader: 'player', facts: c => facts.get(`${c.fact}@${c.at}`) ?? null });
        for (const d of checked.applied) this.log(attemptId, 'repair', { claimId: d.claimId, before: d.before, after: d.after, cites: d.citation.fact });
        for (const v of checked.vetoed) this.log(attemptId, 'veto', v);
        this.crash('beforeCommit');

        // Commit: the selected revision, its operations, the events they consume and the new head, together.
        this.db.exec('BEGIN IMMEDIATE');
        try {
            const head = this.head(a.branch_id);
            if (head !== base) {
                this.db.prepare("UPDATE attempts SET status = 'discarded' WHERE attempt_id = ?").run(attemptId);
                this.db.exec('COMMIT');
                throw new Stale(head);
            }
            const revisionId = randomUUID();
            const seq = (this.db.prepare('SELECT max(seq) AS s FROM revisions WHERE branch_id = ?').get(a.branch_id) as { s: number }).s + 1;
            this.db.prepare('INSERT INTO revisions VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
                .run(revisionId, a.branch_id, randomUUID(), base, seq, checked.text, original, JSON.stringify(checked.applied), JSON.stringify(w), JSON.stringify(ops));
            this.db.prepare('UPDATE branches SET head = ? WHERE branch_id = ?').run(revisionId, a.branch_id);
            this.db.prepare("UPDATE attempts SET status = 'committed' WHERE attempt_id = ?").run(attemptId);
            const receipt: Receipt = { commandId: cmd.commandId, attemptId, revisionId, head: revisionId };
            this.db.prepare('INSERT INTO commands VALUES (?, ?)').run(cmd.commandId, JSON.stringify(receipt));
            this.db.prepare("INSERT INTO outbox VALUES (?, ?, 'enrich', 'pending')").run(`${attemptId}:enrich`, attemptId);
            this.log(attemptId, 'commit', { revisionId });
            this.db.exec('COMMIT');
            this.crash('afterCommit');
            return receipt;
        } catch (e) {
            if (this.db.isTransaction) this.db.exec('ROLLBACK');
            throw e;
        }
    }

    /** Back to the previous head: the state and the selected text together. The undone revision is kept. */
    undo(branchId: string, expectedHead: string) {
        this.db.exec('BEGIN IMMEDIATE');
        try {
            const head = this.head(branchId);
            if (head !== expectedHead) throw new Stale(head);
            const parent = this.revision(head).parent;
            if (!parent) throw new Error('nothing to undo');
            this.db.prepare('UPDATE branches SET head = ? WHERE branch_id = ?').run(parent, branchId);
            this.db.exec('COMMIT');
        } catch (e) {
            if (this.db.isTransaction) this.db.exec('ROLLBACK');
            throw e;
        }
    }
}
