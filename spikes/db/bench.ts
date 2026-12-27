// P02.1: PostgreSQL against SQLite with identical concurrent updates and recovery. Same commit logic and rows
// (stores.ts), same client processes (worker.ts). A throwaway PostgreSQL cluster lives in the work folder on its own
// port and is stopped at the end; no existing service is touched. Synthetic data only.
//
//   node --experimental-strip-types spikes/db/bench.ts <work dir> <out.json> [postgres bin dir]
import { spawn, execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, rmSync, statSync, writeFileSync, copyFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import os from 'node:os';
import { open, SqliteStore } from './stores.ts';

const [work, out, bin = 'C:/Program Files/PostgreSQL/17/bin'] = process.argv.slice(2).map((p, i) => (i < 2 ? resolve(p) : p));
const PORT = 55432;
const pgbin = (n: string) => join(bin, process.platform === 'win32' ? `${n}.exe` : n);
const WORKER = resolve(import.meta.dirname, 'worker.ts');
mkdirSync(work, { recursive: true });

const pct = (xs: number[], p: number) => { if (!xs.length) return null; const s = [...xs].sort((a, b) => a - b); return +s[Math.min(s.length - 1, Math.ceil((p / 100) * s.length) - 1)].toFixed(2); };
const stats = (xs: number[]) => ({ n: xs.length, p50: pct(xs, 50), p95: pct(xs, 95), p99: pct(xs, 99), max: xs.length ? +Math.max(...xs).toFixed(2) : null });

type Run = { acks: Set<string>; summary: any; code: number | null; stderr: string };
function client(args: object): { done: Promise<Run>; kill: () => void; ready: Promise<void> } {
    const p = spawn(process.execPath, ['--experimental-strip-types', '--no-warnings', WORKER, JSON.stringify(args)], { stdio: ['ignore', 'pipe', 'pipe'] });
    const acks = new Set<string>();
    let buf = '', stderr = '', summary: any = null, onReady = () => {};
    const ready = new Promise<void>(r => { onReady = r; });
    p.stdout.on('data', d => {
        buf += d;
        let i;
        while ((i = buf.indexOf('\n')) >= 0) {
            const line = buf.slice(0, i); buf = buf.slice(i + 1);
            if (line.startsWith('ACK ')) acks.add(line.slice(4)); else if (line === 'READY') onReady(); else if (line.startsWith('{')) summary = JSON.parse(line);
        }
    });
    p.stderr.on('data', d => { stderr += d; });
    return { done: new Promise(res => p.on('close', code => { onReady(); res({ acks, summary, code, stderr: stderr.slice(-400) }); })), kill: () => p.kill('SIGKILL'), ready };
}

// PostgreSQL: a fresh cluster in the work folder.
const pgdata = join(work, 'pgdata');
const pgctl = (...a: string[]) => execFileSync(pgctlPath(), a, { stdio: 'pipe' }).toString();
const pgctlPath = () => pgbin('pg_ctl');
// stdio 'ignore': on Windows the server inherits pg_ctl's pipes and would hold them open, so a piped call never returns.
function pgStart() { const t = performance.now(); execFileSync(pgctlPath(), ['start', '-w', '-D', pgdata, '-l', join(work, 'pg.log'), '-o', `-p ${PORT} -c max_connections=50`], { stdio: 'ignore' }); return performance.now() - t; }
function pgStop(mode = 'fast') { try { pgctl('stop', '-w', '-D', pgdata, '-m', mode); } catch { /* already stopped */ } }
const pgUrl = (db: string) => `postgres://postgres@127.0.0.1:${PORT}/${db}`;
async function pgFresh(db: string) {
    const admin = await open('pg', pgUrl('postgres')) as any;
    await admin.c.query(`DROP DATABASE IF EXISTS ${db} WITH (FORCE)`);
    await admin.c.query(`CREATE DATABASE ${db}`);
    await admin.close();
    const s = await open('pg', pgUrl(db)); await s.init(); return s;
}
function sqliteFresh(name: string) {
    const file = join(work, `${name}.sqlite`);
    for (const f of [file, `${file}-wal`, `${file}-shm`]) rmSync(f, { force: true });
    const s = new SqliteStore(file); return { s, file };
}

async function scenario(kind: 'sqlite' | 'pg', name: string, writers: number, perWriter: number, sameBranch: boolean) {
    const { s, spec } = kind === 'sqlite' ? (() => { const x = sqliteFresh(name); return { s: x.s, spec: x.file }; })() : { s: await pgFresh(name), spec: pgUrl(name) };
    await s.init();
    const branches = sameBranch ? [randomUUID()] : Array.from({ length: writers }, () => randomUUID());
    for (const b of branches) await s.start(b);
    await s.close();
    const stop = join(work, `${name}.stop`); rmSync(stop, { force: true });
    const go = join(work, `${name}.go`); rmSync(go, { force: true });
    const reader = client({ kind, spec, role: 'reader', branches, count: 0, prefix: 'r', stop, go });
    const ws = Array.from({ length: writers }, (_, w) => client({ kind, spec, role: 'writer', branches: sameBranch ? branches : [branches[w]], count: perWriter, prefix: `${name}-w${w}`, go }));
    await Promise.all([reader, ...ws].map(c => c.ready));
    const t = performance.now();
    writeFileSync(go, '');
    const runs = await Promise.all(ws.map(c => c.done));
    const ms = performance.now() - t;
    writeFileSync(stop, '');
    const r = await reader.done;
    const v = await open(kind, spec); const check = await v.verify(); await v.close();
    const all = runs.flatMap(x => x.summary?.lat ?? []), waits = runs.flatMap(x => x.summary?.waits ?? []);
    const errorKinds: Record<string, number> = {};
    for (const x of runs) for (const [k, n] of Object.entries(x.summary?.errorKinds ?? {})) errorKinds[k] = (errorKinds[k] ?? 0) + (n as number);
    return {
        kind, name, writers, perWriter, sameBranch, wallMs: +ms.toFixed(0), commitsPerSecond: +((all.length / ms) * 1000).toFixed(1),
        committed: all.length, expected: writers * perWriter, stale: runs.reduce((n, x) => n + (x.summary?.stale ?? 0), 0),
        errors: runs.reduce((n, x) => n + (x.summary?.errors ?? 0), 0), errorKinds, crashedClients: runs.filter(x => x.code !== 0).map(x => x.stderr),
        commitMs: stats(all), lockWaitMs: stats(waits), headReadMs: stats(runs.flatMap(x => x.summary?.heads ?? [])), turnLoopMs: stats(runs.flatMap(x => x.summary?.loops ?? [])), readMs: stats(r.summary?.lat ?? []), check,
    };
}

async function crash(kind: 'sqlite' | 'pg', name: string, how: 'kill-clients' | 'kill-server') {
    const { s, spec } = kind === 'sqlite' ? (() => { const x = sqliteFresh(name); return { s: x.s, spec: x.file }; })() : { s: await pgFresh(name), spec: pgUrl(name) };
    await s.init();
    const branches = Array.from({ length: 4 }, () => randomUUID());
    for (const b of branches) await s.start(b);
    await s.close();
    const cs = branches.map((b, w) => client({ kind, spec, role: 'writer', branches: [b], count: 1_000_000, prefix: `${name}-w${w}`, ack: true }));
    await new Promise(r => setTimeout(r, 2000));
    let restartMs: number | null = null;
    if (how === 'kill-clients') cs.forEach(c => c.kill());
    else { pgStop('immediate'); }
    const runs = await Promise.all(cs.map(c => c.done));
    if (how === 'kill-server') restartMs = +pgStart().toFixed(0);
    const v = await open(kind, spec);
    const check = await v.verify();
    const acked = runs.flatMap(r => [...r.acks]);
    const present = new Set<string>();
    if (kind === 'sqlite') for (const r of (v as SqliteStore).db.prepare('SELECT command_id FROM commands').all() as { command_id: string }[]) present.add(r.command_id);
    else for (const r of (await (v as any).c.query('SELECT command_id FROM commands')).rows) present.add(r.command_id);
    await v.close();
    const lost = acked.filter(c => !present.has(c));
    return { kind, name, how, acknowledged: acked.length, committed: present.size, acknowledgedButLost: lost.length, restartMs, check };
}

async function backup(kind: 'sqlite' | 'pg', name: string) {
    if (kind === 'sqlite') {
        const file = join(work, `${name}.sqlite`), dump = join(work, `${name}.backup.sqlite`), restored = join(work, `${name}.restored.sqlite`);
        rmSync(dump, { force: true });
        const s = new SqliteStore(file);
        let t = performance.now(); s.db.exec(`VACUUM INTO '${dump.replace(/'/g, "''")}'`); const backupMs = performance.now() - t; await s.close();
        t = performance.now(); copyFileSync(dump, restored); const r = new SqliteStore(restored); const check = await r.verify(); await r.close(); const restoreMs = performance.now() - t;
        return { kind, name, backupMs: +backupMs.toFixed(0), backupBytes: statSync(dump).size, liveBytes: statSync(file).size, restoreAndCheckMs: +restoreMs.toFixed(0), check };
    }
    const dump = join(work, `${name}.dump`);
    let t = performance.now(); execFileSync(pgbin('pg_dump'), ['-Fc', '-f', dump, pgUrl(name)]); const backupMs = performance.now() - t;
    const admin = await open('pg', pgUrl('postgres')) as any;
    const size = Number((await admin.c.query(`SELECT pg_database_size('${name}') AS n`)).rows[0].n);
    await admin.c.query(`DROP DATABASE IF EXISTS ${name}_r WITH (FORCE)`); await admin.c.query(`CREATE DATABASE ${name}_r`); await admin.close();
    t = performance.now(); execFileSync(pgbin('pg_restore'), ['-d', pgUrl(`${name}_r`), dump]); const v = await open('pg', pgUrl(`${name}_r`)); const check = await v.verify(); await v.close(); const restoreMs = performance.now() - t;
    return { kind, name, backupMs: +backupMs.toFixed(0), backupBytes: statSync(dump).size, liveBytes: size, restoreAndCheckMs: +restoreMs.toFixed(0), check };
}

const results: any = { date: new Date().toISOString().slice(0, 10), machine: { platform: `${os.platform()} ${os.release()}`, cpus: os.cpus().length, cpu: os.cpus()[0].model, memoryGB: Math.round(os.totalmem() / 2 ** 30) },
    node: process.version, sqlite: '', postgres: '', durability: 'SQLite WAL with synchronous=FULL; PostgreSQL defaults (fsync on, synchronous_commit on)', scenarios: [], crashes: [], backups: [] };
try {
    if (!existsSync(join(pgdata, 'PG_VERSION'))) execFileSync(pgbin('initdb'), ['-D', pgdata, '-U', 'postgres', '-A', 'trust', '-E', 'UTF8', '--no-locale'], { stdio: 'pipe' });
    pgStop('fast');
    pgStart();
    results.postgres = execFileSync(pgbin('postgres'), ['--version']).toString().trim();
    { const s = new SqliteStore(':memory:'); results.sqlite = (s.db.prepare('SELECT sqlite_version() AS v').get() as { v: string }).v; await s.close(); }
    const kinds = (process.env.BENCH_ONLY ? [process.env.BENCH_ONLY] : ['sqlite', 'pg']) as ('sqlite' | 'pg')[];
    for (const kind of kinds) {
        results.scenarios.push(await scenario(kind, `${kind}_single`, 1, 300, false));
        results.scenarios.push(await scenario(kind, `${kind}_own8`, 8, 300, false));
        results.scenarios.push(await scenario(kind, `${kind}_same8`, 8, 300, true));
        results.scenarios.push(await scenario(kind, `${kind}_own32`, 32, 100, false));
        results.crashes.push(await crash(kind, `${kind}_killclients`, 'kill-clients'));
        results.backups.push(await backup(kind, `${kind}_own8`));
    }
    if (kinds.includes('pg')) results.crashes.push(await crash('pg', 'pg_killserver', 'kill-server'));
} finally {
    pgStop('fast');
}
writeFileSync(out, JSON.stringify(results, null, 2) + '\n');
for (const s of results.scenarios) console.log(`${s.name.padEnd(13)} ${String(s.commitsPerSecond).padStart(7)}/s committed ${s.committed}/${s.expected} stale ${s.stale} errors ${s.errors} commit p50/p95 ${s.commitMs.p50}/${s.commitMs.p95} wait p95 ${s.lockWaitMs.p95} read p95 ${s.readMs.p95} check ${s.check.ok}`);
for (const c of results.crashes) console.log(`${c.name.padEnd(16)} acked ${c.acknowledged} committed ${c.committed} lost ${c.acknowledgedButLost} restart ${c.restartMs} check ${c.check.ok} ${c.check.problems.join('; ')}`);
for (const b of results.backups) console.log(`${b.name.padEnd(13)} backup ${b.backupMs} ms ${b.backupBytes} B (live ${b.liveBytes} B) restore+check ${b.restoreAndCheckMs} ms check ${b.check.ok}`);
