// P03.2: configuration is validated, and a fresh boot reaches readiness with no AI secrets and nothing from
// SillyTavern in the environment; each installation's database is its own.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, type ChildProcess } from 'node:child_process';
import { mkdtempSync, existsSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { loadConfig } from '../src/config.ts';
import { buildApp } from '../src/app.ts';
import { ErrorBody, Me } from '@cn2/contracts';
import { openStore, portsOf, MIGRATIONS, SCHEMA_VERSION } from '@cn2/persistence';

const MAIN = join(import.meta.dirname, '..', 'src', 'main.ts');
const tmp = () => mkdtempSync(join(tmpdir(), 'cn2-boot-'));

/** Only what an operating system needs to start a process: no AI keys, no SillyTavern, no CN2 settings but ours. */
function bareEnv(extra: Record<string, string>): Record<string, string> {
    const keep = ['PATH', 'Path', 'SystemRoot', 'SYSTEMROOT', 'TEMP', 'TMP', 'HOME', 'USERPROFILE', 'windir', 'WINDIR', 'ComSpec'];
    return { ...Object.fromEntries(keep.flatMap(k => (process.env[k] ? [[k, process.env[k]!]] : []))), ...extra };
}
type Booted = { child: ChildProcess; base: string; lines: string[] };
function boot(env: Record<string, string>): Promise<Booted> {
    const child = spawn(process.execPath, [MAIN], { env: bareEnv({ CN2_PORT: '0', CN2_LOG_LEVEL: 'info', ...env }), stdio: ['pipe', 'pipe', 'pipe'] });
    const lines: string[] = [];
    return new Promise((resolve, reject) => {
        let buf = '';
        const onData = (d: Buffer) => {
            buf += d;
            for (let i; (i = buf.indexOf('\n')) >= 0;) {
                const line = buf.slice(0, i); buf = buf.slice(i + 1); lines.push(line);
                try { const j = JSON.parse(line); if (j.msg === 'ready') resolve({ child, base: j.address, lines }); } catch { /* not JSON */ }
            }
        };
        child.stdout.on('data', onData);
        child.stderr.on('data', d => lines.push(String(d)));
        child.on('exit', code => reject(Object.assign(new Error(`exited ${code}: ${lines.join('\n')}`), { code, lines })));
    });
}
function stop(b: Booted): Promise<number | null> {
    return new Promise(r => { b.child.on('exit', code => r(code)); b.child.stdin!.write('stop\n'); });
}
function exitOf(env: Record<string, string>): Promise<{ code: number | null; out: string }> {
    const child = spawn(process.execPath, [MAIN], { env: bareEnv(env), stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '';
    child.stdout.on('data', d => { out += d; }); child.stderr.on('data', d => { out += d; });
    return new Promise(r => child.on('exit', code => r({ code, out })));
}

test('configuration: a missing data folder, a bad port and an unknown setting are all reported at once', () => {
    const r = loadConfig({ CN2_PORT: 'eighty', CN2_PROT: '1', OPENAI_API_KEY: 'ignored' });
    assert.equal(r.ok, false);
    if (r.ok) return;
    assert.ok(r.problems.some(p => p.startsWith('CN2_DATA_DIR')), r.problems.join('; '));
    assert.ok(r.problems.some(p => p.startsWith('CN2_PORT')), r.problems.join('; '));
    assert.ok(r.problems.some(p => p.startsWith('CN2_PROT: not a setting')), r.problems.join('; '));
});
test('configuration: a relative data folder is refused; defaults fill the rest', () => {
    assert.equal(loadConfig({ CN2_DATA_DIR: 'data' }).ok, false);
    const r = loadConfig({ CN2_DATA_DIR: tmp() });
    assert.ok(r.ok);
    if (r.ok) assert.deepEqual([r.config.host, r.config.port, r.config.trustProxy, r.config.publicOrigin], ['127.0.0.1', 5280, false, null]);
});

test('a bad configuration stops the server before it opens anything (exit 2)', async () => {
    const r = await exitOf({ CN2_PORT: 'x' });
    assert.equal(r.code, 2);
    assert.match(r.out, /CN2_DATA_DIR/);
});

test('fresh boot: an empty data folder, no AI secrets, no SillyTavern: ready, migrated, capabilities without secrets', async () => {
    const dir = join(tmp(), 'data');
    const b = await boot({ CN2_DATA_DIR: dir });
    try {
        const env = Object.keys(bareEnv({}));
        assert.ok(!env.some(k => /KEY|TOKEN|SECRET|OPENAI|VENICE|ANTHROPIC|SILLY|ST_/i.test(k)), env.join(','));
        const ready = await fetch(`${b.base}/health/ready`);
        assert.equal(ready.status, 200);
        assert.deepEqual(await ready.json(), { status: 'ok', checks: { storage: { ok: true, detail: `schema version ${SCHEMA_VERSION}` } } });
        assert.equal((await fetch(`${b.base}/health/live`)).status, 200);
        const caps = await (await fetch(`${b.base}/api/v2/capabilities`)).text();
        assert.deepEqual(JSON.parse(caps), { protocol: { major: 2, minor: 1, minMinor: 1 }, build: 'dev', providers: [] });
        assert.doesNotMatch(caps, /key|secret|token|password/i);
        const missing = await fetch(`${b.base}/api/v2/nothing`);
        assert.equal(missing.status, 404);
        const body = ErrorBody.parse(await missing.json());
        assert.equal(body.code, 'not-found');
        assert.match(body.traceId, /^[0-9a-f-]{36}$/);
        assert.ok(existsSync(join(dir, 'continuum.sqlite')));
    } finally {
        assert.equal(await stop(b), 0, 'graceful stop');
    }
});

test('a second boot on the same data folder applies nothing again and is ready', async () => {
    const dir = tmp();
    await stop(await boot({ CN2_DATA_DIR: dir }));
    const b = await boot({ CN2_DATA_DIR: dir });
    try {
        assert.equal((await fetch(`${b.base}/health/ready`)).status, 200);
    } finally { await stop(b); }
    const db = new DatabaseSync(join(dir, 'continuum.sqlite'));
    assert.deepEqual(db.prepare('SELECT id, name FROM schema_migrations').all().map(r => ({ ...r })), MIGRATIONS.map(m => ({ id: m.id, name: m.name })));
    db.close();
});

test('a database from a newer build is refused at startup (exit 3) and left unchanged', async () => {
    const dir = tmp();
    await stop(await boot({ CN2_DATA_DIR: dir }));
    const file = join(dir, 'continuum.sqlite');
    let db = new DatabaseSync(file);
    db.prepare("INSERT INTO schema_migrations VALUES (99, 'from the future', '2030-01-01T00:00:00Z')").run();
    db.close();
    const r = await exitOf({ CN2_DATA_DIR: dir, CN2_PORT: '0' });
    assert.equal(r.code, 3);
    assert.match(r.out, new RegExp(`schema version 99, newer than this build's ${SCHEMA_VERSION}`));
    db = new DatabaseSync(file);
    assert.equal((db.prepare('SELECT MAX(id) AS v FROM schema_migrations').get() as { v: number }).v, 99);
    db.close();
});

test('two installations keep separate databases', async () => {
    const [d1, d2] = [tmp(), tmp()];
    const [a, b] = await Promise.all([boot({ CN2_DATA_DIR: d1 }), boot({ CN2_DATA_DIR: d2 })]);
    try {
        assert.notEqual(a.base, b.base);
        assert.ok(existsSync(join(d1, 'continuum.sqlite')) && existsSync(join(d2, 'continuum.sqlite')));
    } finally { await Promise.all([stop(a), stop(b)]); }
    rmSync(d1, { recursive: true, force: true });
});

test('readiness reports storage trouble as 503, and an old page is told to reload (426)', async () => {
    const store = openStore(join(tmp(), 'c.sqlite'));
    store.migrate(new Date());
    const ports = portsOf(store, { next: () => 'x' }, { now: () => new Date() });
    const app = buildApp({ build: 't', logLevel: 'silent', ports, storage: { check: async () => ({ ok: false, detail: 'storage unavailable' }) } });
    const r = await app.inject('/health/ready');
    assert.equal(r.statusCode, 503);
    assert.equal(r.json().status, 'not-ready');
    const old = await app.inject({ url: '/api/v2/capabilities', headers: { 'x-cn2-protocol': '1.4' } });
    assert.equal(old.statusCode, 426);
    assert.equal(old.json().code, 'upgrade-required');
    const same = await app.inject({ url: '/api/v2/capabilities', headers: { 'x-cn2-protocol': '2.7' } });
    assert.equal(same.statusCode, 200);
    // A 2.0 page cannot read heads that name their branch (ce9ebc9 audit A01): it is told to reload.
    const before = await app.inject({ url: '/api/v2/capabilities', headers: { 'x-cn2-protocol': '2.0' } });
    assert.equal(before.statusCode, 426);
    assert.equal((await app.inject({ url: '/api/v2/capabilities', headers: { 'x-cn2-protocol': '2.1' } })).statusCode, 200);
    await app.close();
});

test('the owner creates an account with the admin tool, then signs in to the running server', async () => {
    const dir = tmp();
    const ADMIN = join(import.meta.dirname, '..', 'src', 'admin.ts');
    const run = (name: string, password: string) => new Promise<{ code: number | null; out: string }>(r => {
        const c = spawn(process.execPath, [ADMIN, 'create-account', name], { env: bareEnv({ CN2_DATA_DIR: dir }), stdio: ['pipe', 'pipe', 'pipe'] });
        let out = '';
        c.stdout.on('data', d => { out += d; }); c.stderr.on('data', d => { out += d; });
        c.on('exit', code => r({ code, out }));
        c.stdin.end(`${password}\n`);
    });
    assert.equal((await run('Owner', 'short')).code, 2, 'password too short');
    const made = await run('Owner', 'a long enough password');
    assert.equal(made.code, 0, made.out);
    assert.equal((await run('owner', 'another long password')).code, 1, 'names are unique regardless of case');
    const b = await boot({ CN2_DATA_DIR: dir });
    try {
        const r = await fetch(`${b.base}/api/v2/sessions`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: 'Owner', password: 'a long enough password' }) });
        assert.equal(r.status, 201);
        const cookie = r.headers.get('set-cookie')!.split(';')[0]!;
        const me = Me.parse(await (await fetch(`${b.base}/api/v2/me`, { headers: { cookie } })).json());
        assert.equal(me.name, 'Owner');
        assert.ok(!b.lines.join('\n').includes('a long enough password'));
    } finally { await stop(b); }
});
