// P04.2 over HTTP and the P04.5 gate on the real server process: transfer a mug, advance time, restart (cleanly and
// by a kill mid-reply), and recover one exact state seen the same way by two concurrent tabs. Made-up data only.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, type ChildProcess } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { stateAt, worldView } from '@cn2/application';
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
const seen = (v: any) => canonical({ head: v.head, world: v.world, messages: v.messages.map((m: any) => [m.id, m.role, m.text]), attempt: v.attempt });
async function settled(t: Tab, id: string) {
    for (let i = 0; i < 400; i++) { const v = await view(t, id); if (!v.attempt) return v; await new Promise(r => setTimeout(r, 25)); }
    throw new Error('the reply never finished');
}

test('P04.2 over HTTP: a resent command answers with the first result; the same id with another body is 409', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'cn2-hist-'));
    await createAccount(dir, 'Alex');
    let b = await boot(dir);
    try {
        const s = await signIn(b.base, 'Alex');
        const tab: Tab = { base: () => b.base, ...s };
        const story = (await api(tab, 'POST', '/stories', { title: 'Receipts', template: 'mug' })).body;
        const v = await view(tab, story.id);
        const at = (n: number) => `s${n}@${v.branch.id}`;
        assert.equal(v.head, at(1));
        const mug = v.world.entities.find((e: any) => e.name === 'mug'), sam = v.world.entities.find((e: any) => e.name === 'Sam');
        const cmd = { commandId: crypto.randomUUID(), expectedHead: at(1), op: 'transfer', item: mug.id, to: sam.id };
        const [one, two] = await Promise.all([api(tab, 'POST', `/stories/${story.id}/world`, cmd), api(tab, 'POST', `/stories/${story.id}/world`, cmd)]);
        assert.deepEqual([one.status, two.status], [200, 200]);
        assert.deepEqual([one.body.head, two.body.head], [at(2), at(2)]);
        assert.deepEqual([one.body.duplicate, two.body.duplicate].sort(), [false, true]);
        const clash = await api(tab, 'POST', `/stories/${story.id}/world`, { ...cmd, to: null });
        assert.equal(clash.status, 409); assert.equal(clash.body.code, 'conflict');
        const stale = await api(tab, 'POST', `/stories/${story.id}/world`, { ...cmd, commandId: crypto.randomUUID() });
        assert.equal(stale.status, 412); assert.equal(stale.body.head, at(2));
        assert.equal((await api(tab, 'POST', `/stories/${story.id}/world`, { ...cmd, op: 'juggle' })).status, 400);
        // After a restart the receipt still answers.
        await stop(b);
        b = await boot(dir);
        const again = await api(tab, 'POST', `/stories/${story.id}/world`, cmd);
        assert.equal(again.status, 200); assert.deepEqual(again.body, { head: at(2), duplicate: true });
        // Another account cannot see or change it.
        await createAccount(dir, 'Blair');
        const other: Tab = { base: () => b.base, ...await signIn(b.base, 'Blair') };
        assert.equal((await api(other, 'POST', `/stories/${story.id}/world`, { ...cmd, commandId: crypto.randomUUID(), expectedHead: at(2) })).status, 404);
    } finally { await stop(b); }
});

test('P04.5 gate: transfer a mug, advance time, restart cleanly and after a kill mid-reply, and recover one exact state in two tabs', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'cn2-gate-'));
    await createAccount(dir, 'Alex');
    let b = await boot(dir);
    const s = await signIn(b.base, 'Alex');
    const A: Tab = { base: () => b.base, ...s }, B: Tab = { base: () => b.base, ...s };
    const story = (await api(A, 'POST', '/stories', { title: 'The mug', template: 'mug' })).body;
    const v0 = await view(A, story.id);
    const at = (n: number) => `s${n}@${v0.branch.id}`;
    const id = (name: string) => v0.world.entities.find((e: any) => e.name === name).id;
    const [robin, sam, mug] = [id('Robin'), id('Sam'), id('mug')];
    const holder = (v: any) => v.world.entities.find((e: any) => e.id === mug).holder;
    assert.equal(holder(v0), robin);

    // Both tabs act on the same head at once: exactly one wins; the loser is told the new head and changes nothing.
    const [ra, rb] = await Promise.all([
        api(A, 'POST', `/stories/${story.id}/world`, { commandId: crypto.randomUUID(), expectedHead: at(1), op: 'transfer', item: mug, to: sam }),
        api(B, 'POST', `/stories/${story.id}/world`, { commandId: crypto.randomUUID(), expectedHead: at(1), op: 'advance', minutes: 30 }),
    ]);
    assert.deepEqual([ra.status, rb.status].sort(), [200, 412]);
    const loser = ra.status === 412 ? 'A' : 'B';
    // The loser reloads and does its change again on the new head.
    const v1 = await view(B, story.id);
    assert.equal(v1.head, at(2));
    const redo = loser === 'A'
        ? await api(A, 'POST', `/stories/${story.id}/world`, { commandId: crypto.randomUUID(), expectedHead: at(2), op: 'transfer', item: mug, to: sam })
        : await api(B, 'POST', `/stories/${story.id}/world`, { commandId: crypto.randomUUID(), expectedHead: at(2), op: 'advance', minutes: 30 });
    assert.equal(redo.status, 200);
    // A turn from tab A; while it is being written, tab B's world command waits its turn (busy, nothing changed).
    const turn = await api(A, 'POST', `/stories/${story.id}/turns`, { commandId: crypto.randomUUID(), expectedHead: at(3), text: 'Robin, where is the mug?' });
    assert.equal(turn.status, 202);
    const busy = await api(B, 'POST', `/stories/${story.id}/world`, { commandId: crypto.randomUUID(), expectedHead: at(3), op: 'advance', minutes: 5 });
    assert.equal(busy.body.code, 'busy');
    const v2 = await settled(B, story.id);
    assert.equal(v2.head, at(4));
    const advance = { commandId: crypto.randomUUID(), expectedHead: at(4), op: 'advance', minutes: 15 };
    assert.equal((await api(B, 'POST', `/stories/${story.id}/world`, advance)).status, 200);
    const before = await view(A, story.id);
    assert.equal(holder(before), sam);
    assert.equal(before.world.minute, 45);
    assert.equal(seen(before), seen(await view(B, story.id)));

    // A clean restart: the same state.
    await stop(b);
    b = await boot(dir);
    const afterStop = await view(A, story.id);
    assert.equal(seen(afterStop), seen(before));

    // A kill while a reply is being written: the unfinished reply is discarded, everything committed is kept.
    const t2 = await api(B, 'POST', `/stories/${story.id}/turns`, { commandId: crypto.randomUUID(), expectedHead: at(5), text: 'Sam, keep it safe.' });
    assert.equal(t2.status, 202);
    await new Promise(r => setTimeout(r, 120));
    assert.ok((await view(A, story.id)).attempt, 'the reply was mid-stream when the server was killed');
    await kill(b);
    b = await boot(dir);
    const [afterKillA, afterKillB] = await Promise.all([view(A, story.id), view(B, story.id)]);
    assert.equal(afterKillA.attempt, null);
    assert.equal(seen(afterKillA), seen(before), 'one exact state: the committed history, nothing from the killed reply');
    assert.equal(seen(afterKillA), seen(afterKillB));
    // Old commands still answer from their receipts, and a stale tab is refused.
    assert.deepEqual((await api(A, 'POST', `/stories/${story.id}/world`, advance)).body, { head: at(5), duplicate: true });
    assert.equal((await api(B, 'POST', `/stories/${story.id}/world`, { commandId: crypto.randomUUID(), expectedHead: at(4), op: 'advance', minutes: 1 })).status, 412);
    // The turn's background note was written once, by the worker inside the server.
    await stop(b);

    // The files agree with what the tabs saw: a cold replay equals the checkpointed rebuild and the served world.
    const store = openStore(join(dir, 'continuum.sqlite'));
    const p = portsOf(store, { next: () => crypto.randomUUID() }, { now: () => new Date() });
    const branch = p.history.currentBranch(story.id);
    const cold = stateAt(p, branch.id, undefined, 'cold');
    assert.equal(canonical(cold), canonical(stateAt(p, branch.id)));
    assert.equal(worldView(cold).minute, before.world.minute);
    assert.equal(worldView(cold).entities.find(x => x.id === mug)!.holder, sam);
    const notes = p.jobs.derivations(branch.id);
    assert.equal(notes.length, 1, 'one note for the one committed turn');
    store.close();
});
