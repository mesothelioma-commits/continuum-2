// The P05.5 gate on the real server process: install, update, disable and roll back a dependency chain (actor,
// place, item) atomically over HTTP, with two tabs acting at once, previews applied once, broken steps refused
// whole, a clean restart and a kill mid-reply, and the files replaying to what the tabs saw. Made-up data only.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, type ChildProcess } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { moduleCatalog, stateAt, worldView } from '@cn2/application';
import { openStore, portsOf } from '@cn2/persistence';

/** Sorted-key JSON, so two states compare equal exactly when their contents do. */
const canonical = (v: unknown): string => JSON.stringify(v, (_k, x) => x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => a < b ? -1 : 1)) : x);

const MAIN = join(import.meta.dirname, '..', 'src', 'main.ts');
const ADMIN = join(import.meta.dirname, '..', 'src', 'admin.ts');
function bareEnv(extra: Record<string, string>): Record<string, string> {
    const keep = ['PATH', 'Path', 'SystemRoot', 'SYSTEMROOT', 'TEMP', 'TMP', 'HOME', 'USERPROFILE', 'windir', 'WINDIR', 'ComSpec'];
    return { ...Object.fromEntries(keep.flatMap(k => (process.env[k] ? [[k, process.env[k]!]] : []))), ...extra };
}
type Booted = { child: ChildProcess; base: string; lines: string[] };
function boot(dir: string): Promise<Booted> {
    const child = spawn(process.execPath, [MAIN], { env: bareEnv({ CN2_DATA_DIR: dir, CN2_PORT: '0', CN2_LOG_LEVEL: 'info', CN2_MOCK_PROVIDER: 'true', CN2_MOCK_TOKEN_MS: '25' }), stdio: ['pipe', 'pipe', 'pipe'] });
    const lines: string[] = [];
    return new Promise((resolve, reject) => {
        let buf = '';
        child.stdout.on('data', (d: Buffer) => {
            buf += d;
            for (let i; (i = buf.indexOf('\n')) >= 0;) {
                const line = buf.slice(0, i); buf = buf.slice(i + 1); lines.push(line);
                try { const j = JSON.parse(line); if (j.msg === 'ready') resolve({ child, base: j.address, lines }); } catch { /* not JSON */ }
            }
        });
        child.stderr.on('data', d => lines.push(String(d)));
        child.on('exit', code => reject(new Error(`exited ${code}: ${lines.join('\n')}`)));
    });
}
const stop = (b: Booted) => new Promise<number | null>(r => { b.child.removeAllListeners('exit'); b.child.on('exit', code => r(code)); b.child.stdin!.write('stop\n'); });
const kill = (b: Booted) => new Promise<void>(r => { b.child.removeAllListeners('exit'); b.child.on('exit', () => r()); b.child.kill('SIGKILL'); });
function createAccount(dir: string, name: string) {
    return new Promise<void>((resolve, reject) => {
        const c = spawn(process.execPath, [ADMIN, 'create-account', name], { env: bareEnv({ CN2_DATA_DIR: dir }), stdio: ['pipe', 'pipe', 'pipe'] });
        c.on('exit', code => code === 0 ? resolve() : reject(new Error(`admin exited ${code}`)));
        c.stdin.end(`${name} long password\n`);
    });
}

/** A browser tab: shares the signed-in session (one cookie) with other tabs of the same browser. */
type Tab = { base: () => string; cookie: string; csrf: string };
async function signIn(base: string, name: string) {
    const r = await fetch(`${base}/api/v2/sessions`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name, password: `${name} long password` }) });
    assert.equal(r.status, 201);
    return { cookie: r.headers.get('set-cookie')!.split(';')[0]!, csrf: (await r.json() as { csrf: string }).csrf };
}
async function api(t: Tab, method: string, path: string, body?: object) {
    const r = await fetch(`${t.base()}/api/v2${path}`, { method, headers: { cookie: t.cookie, 'x-cn2-csrf': t.csrf, ...(body ? { 'content-type': 'application/json' } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) });
    return { status: r.status, body: await r.json() as any };
}
const view = async (t: Tab, id: string) => { const r = await api(t, 'GET', `/stories/${id}/view`); assert.equal(r.status, 200); return r.body; };
/** What a reader sees: the world and the saved lines (not delivery numbering, which only pages use). */
const seen = (v: any) => canonical({ head: v.head, world: v.world, modules: v.modules, messages: v.messages.map((m: any) => [m.id, m.role, m.text]), attempt: v.attempt });
async function settled(t: Tab, id: string) {
    for (let i = 0; i < 400; i++) { const v = await view(t, id); if (!v.attempt) return v; await new Promise(r => setTimeout(r, 25)); }
    throw new Error('the reply never finished');
}

const op = (kind: string, payload: unknown) => ({ kind, schema: 1, payload });
const installed = (v: any) => v.modules.installed.map((m: any) => `${m.id}@${m.version}`).join(' ');

test('P05.5 gate: install, update, disable and roll back a dependency chain atomically, in two tabs, through a restart and a kill', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'cn2-p05-'));
    await createAccount(dir, 'Alex');
    let b = await boot(dir);
    try {
        const s = await signIn(b.base, 'Alex');
        const A: Tab = { base: () => b.base, ...s }, B: Tab = { base: () => b.base, ...s };
        const cat = (await api(A, 'GET', '/modules')).body;
        const listed = cat.modules.map((m: any) => `${m.id}@${m.version}`).sort();
        assert.deepEqual(listed, moduleCatalog().modules.map(m => `${m.id}@${m.version}`).sort(), 'the server offers this build\'s catalog');
        for (const m of ['actor@1.0.0', 'clock@1.0.0', 'item@1.0.0', 'place@1.0.0', 'place@1.1.0']) assert.ok(listed.includes(m), `${m} stays available`);
        const story = (await api(A, 'POST', '/stories', { title: 'Chain', template: 'bare' })).body;
        const mods = (t: Tab, body: object) => api(t, 'POST', `/stories/${story.id}/modules`, { commandId: crypto.randomUUID(), ...body });
        const cmd = (t: Tab, expectedHead: string, ops: unknown[]) => api(t, 'POST', `/stories/${story.id}/commands`, { commandId: crypto.randomUUID(), expectedHead, ops });
        let v = await view(A, story.id);
        assert.equal(installed(v), 'clock@1.0.0');
        const at = (n: number) => `s${n}@${v.branch.id}`;

        // Broken requests: refused whole with reasons; nothing changes in either tab.
        const start = seen(v);
        const lonely = await mods(A, { expectedHead: at(1), action: 'install', modules: [{ id: 'item' }] });
        assert.equal(lonely.status, 422);
        assert.deepEqual(lonely.body.problems.map((p: any) => p.code), ['missing_dependency', 'missing_dependency']);
        assert.equal((await mods(A, { expectedHead: at(1), action: 'install', modules: [{ id: 'place', version: '7.0.0' }, { id: 'actor' }] })).status, 422);
        assert.equal((await mods(A, { expectedHead: at(1), action: 'juggle', modules: [] })).status, 400);
        assert.equal((await cmd(A, at(1), [op('actor.create', { name: 'Robin' })])).body.problems[0].code, 'not_installed');
        assert.equal(seen(await view(B, story.id)), start);

        // Both tabs change the modules on the same head: exactly one wins; the other is told the new head.
        const [ra, rb] = await Promise.all([
            mods(A, { expectedHead: at(1), action: 'install', modules: [{ id: 'actor' }, { id: 'place' }, { id: 'item' }] }),
            mods(B, { expectedHead: at(1), action: 'install', modules: [{ id: 'actor' }] }),
        ]);
        assert.deepEqual([ra.status, rb.status].sort(), [200, 412]);
        v = await view(B, story.id);
        if (ra.status === 200) {
            assert.equal(installed(v), 'actor@1.0.0 clock@1.0.0 item@1.0.0 place@1.0.0', 'the whole chain in one event');
            assert.match((await mods(B, { expectedHead: v.head, action: 'install', modules: [{ id: 'actor' }] })).body.message, /already installed/);
        } else {
            assert.equal(installed(v), 'actor@1.0.0 clock@1.0.0');
            assert.equal((await mods(A, { expectedHead: v.head, action: 'install', modules: [{ id: 'place' }, { id: 'item' }] })).status, 200);
        }
        v = await view(A, story.id);
        assert.equal(installed(v), 'actor@1.0.0 clock@1.0.0 item@1.0.0 place@1.0.0');

        // A world in the new modules; tab B previews a handoff and applies it once.
        assert.equal((await cmd(A, v.head, [op('actor.create', { name: 'Robin' }), op('actor.create', { name: 'Sam' }), op('place.create', { name: 'Kitchen' }), op('place.move', { actor: 'Robin', to: 'Kitchen' }), op('place.move', { actor: 'Sam', to: 'Kitchen' }), op('item.create', { name: 'mug', holder: { kind: 'actor', ref: 'Robin' }, owner: 'Robin' })])).status, 200);
        v = await view(B, story.id);
        const pv = await api(B, 'POST', `/stories/${story.id}/commands/preview`, { expectedHead: v.head, ops: [op('item.give', { item: 'mug', to: 'Sam' })] });
        assert.equal(pv.status, 200);
        assert.equal(seen(await view(A, story.id)), seen(v), 'a preview changes nothing');
        const apply = { commandId: crypto.randomUUID(), token: pv.body.token };
        assert.equal((await api(B, 'POST', `/stories/${story.id}/commands/apply`, apply)).status, 200);
        assert.deepEqual((await api(B, 'POST', `/stories/${story.id}/commands/apply`, apply)).body.duplicate, true);
        assert.equal((await api(A, 'POST', `/stories/${story.id}/commands/apply`, { ...apply, commandId: crypto.randomUUID() })).status, 422, 'a used preview cannot commit again');
        v = await view(A, story.id);
        const ent = (name: string) => v.world.entities.find((e: any) => e.name === name);
        assert.equal(ent('mug').holder, ent('Sam').id);

        // Update place inside the chain; the dependent item still resolves. Disabling place alone is refused.
        assert.equal((await mods(A, { expectedHead: v.head, action: 'update', modules: [{ id: 'place', version: '1.1.0' }] })).status, 200);
        v = await view(B, story.id);
        assert.equal(installed(v), 'actor@1.0.0 clock@1.0.0 item@1.0.0 place@1.1.0');
        assert.deepEqual(v.world.places.map((p: any) => p.kind), ['indoor']);
        const keep = seen(v);
        const orphan = await mods(B, { expectedHead: v.head, action: 'disable', modules: [{ id: 'place' }] });
        assert.equal(orphan.status, 422);
        assert.match(orphan.body.message, /item requires place/);
        assert.equal(seen(await view(A, story.id)), keep);

        // A clean restart keeps everything.
        await stop(b);
        b = await boot(dir);
        assert.equal(seen(await view(A, story.id)), keep);

        // Roll back the update from tab B; then disable the chain's top two together from tab A.
        assert.equal((await mods(B, { expectedHead: v.head, action: 'rollback', modules: [] })).status, 200);
        v = await view(A, story.id);
        assert.equal(installed(v), 'actor@1.0.0 clock@1.0.0 item@1.0.0 place@1.0.0');
        assert.equal(v.world.places[0].kind, undefined);
        assert.equal((await mods(A, { expectedHead: v.head, action: 'disable', modules: [{ id: 'item' }, { id: 'place' }] })).status, 200);
        v = await view(B, story.id);
        assert.equal(installed(v), 'actor@1.0.0 clock@1.0.0');
        assert.deepEqual(v.modules.dormant.map((m: any) => m.id), ['item', 'place']);
        assert.equal(v.world.entities.some((e: any) => e.kind === 'item'), false);

        // A kill while a reply is being written: the reply is dropped, the module changes are kept.
        const before = seen(v);
        assert.equal((await api(A, 'POST', `/stories/${story.id}/turns`, { commandId: crypto.randomUUID(), expectedHead: v.head, text: 'Where did the mug go?' })).status, 202);
        await new Promise(r => setTimeout(r, 120));
        assert.ok((await view(B, story.id)).attempt, 'mid-reply');
        await kill(b);
        b = await boot(dir);
        const [ka, kb] = await Promise.all([view(A, story.id), view(B, story.id)]);
        assert.equal(seen(ka), before);
        assert.equal(seen(kb), before);

        // Roll back the disable: the chain returns with its records, the mug still with Sam.
        assert.equal((await mods(B, { expectedHead: ka.head, action: 'rollback', modules: [] })).status, 200);
        v = await view(A, story.id);
        assert.equal(installed(v), 'actor@1.0.0 clock@1.0.0 item@1.0.0 place@1.0.0');
        assert.equal(v.world.entities.find((e: any) => e.name === 'mug').holder, v.world.entities.find((e: any) => e.name === 'Sam').id);
        assert.equal(seen(v), seen(await view(B, story.id)));
        await stop(b);

        // The file replays, cold, to what the tabs saw.
        const store = openStore(join(dir, 'continuum.sqlite'));
        const p = portsOf(store, { next: () => crypto.randomUUID() }, { now: () => new Date() });
        const branch = p.history.currentBranch(story.id);
        const cold = stateAt(p, branch.id, undefined, 'cold');
        assert.equal(canonical(cold), canonical(stateAt(p, branch.id)));
        assert.equal(canonical(worldView(cold)), canonical(v.world));
        store.close();
    } finally { if (b.child.exitCode === null) await stop(b); }
});
