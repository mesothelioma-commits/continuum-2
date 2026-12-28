// Regression tests for the independent audit of ce9ebc9 (evidence/audit-ce9ebc9) over HTTP: what a page sees and
// sends. A head names its branch (A01), a fork is a command (A02), a retried turn reports what became of it and a
// fresh page can ask (A04), and a creation key is bound to its request (A08). Made-up data.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { FastifyInstance } from 'fastify';
import type { Provider } from '@cn2/application';
import { openStore, portsOf, type Store } from '@cn2/persistence';
import { fakeClock } from '@cn2/testkit';
import { buildApp } from '../src/app.ts';
import { hashPassword } from '../src/auth.ts';

/** A provider that never finishes until aborted, so a turn stays running. */
const hanging: Provider = { id: 'mock', kind: 'mock', async *stream(_p, signal) { yield 'Hm'; await new Promise((_r, rej) => signal.addEventListener('abort', () => rej(signal.reason), { once: true })); } };
type W = { app: FastifyInstance; store: Store; base: string };
async function world(): Promise<W> {
    const store = openStore(join(mkdtempSync(join(tmpdir(), 'cn2-audit-http-')), 'continuum.sqlite'));
    const clock = fakeClock('2026-06-01T09:00:00.000Z');
    store.migrate(clock.now());
    for (const [id, name] of [['00000000-0000-4000-8000-0000000000a1', 'Alex'], ['00000000-0000-4000-8000-0000000000b1', 'Blair']] as const) {
        store.accounts.create({ id, name, passwordHash: await hashPassword(`${name} long password`), authEpoch: 1, disabled: false, createdAt: clock.now().toISOString() });
    }
    const app = buildApp({ build: 't', storage: store, logLevel: 'silent', providers: [hanging], heartbeatSeconds: 60, ports: portsOf(store, { next: () => crypto.randomUUID() }, clock) });
    return { app, store, base: await app.listen({ host: '127.0.0.1', port: 0 }) };
}
type S = { cookie: string; csrf: string };
async function signIn(w: W, name: string): Promise<S> {
    const r = await fetch(`${w.base}/api/v2/sessions`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name, password: `${name} long password` }) });
    return { cookie: r.headers.get('set-cookie')!.split(';')[0]!, csrf: (await r.json() as { csrf: string }).csrf };
}
const api = async (w: W, s: S, method: string, path: string, body?: object, headers: Record<string, string> = {}) => {
    const r = await fetch(`${w.base}/api/v2${path}`, { method, headers: { cookie: s.cookie, 'x-cn2-csrf': s.csrf, ...headers, ...(body ? { 'content-type': 'application/json' } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) });
    return { status: r.status, body: await r.json().catch(() => null) as any };
};
const id = () => crypto.randomUUID();

test('A01 A02 over HTTP: after a fork at the same sequence, the parent\'s page is told the story changed, and a retried fork returns its branch', async () => {
    const w = await world();
    try {
        const alex = await signIn(w, 'Alex');
        const story = (await api(w, alex, 'POST', '/stories', { title: 'Branches', template: 'mug' })).body.id;
        const before = (await api(w, alex, 'GET', `/stories/${story}/view`)).body;
        assert.match(before.head, /^s1@[0-9a-f-]{36}$/, 'a head names its sequence and its branch');
        const fork = { commandId: id(), expectedHead: before.head, atSeq: 1, makeCurrent: true };
        const f1 = await api(w, alex, 'POST', `/stories/${story}/forks`, fork);
        const f2 = await api(w, alex, 'POST', `/stories/${story}/forks`, fork);
        assert.equal(f1.status, 201);
        assert.equal(f2.body.branchId, f1.body.branchId, 'the retry names the same branch');
        assert.equal(f2.body.duplicate, true);
        const after = (await api(w, alex, 'GET', `/stories/${story}/view`)).body;
        assert.equal(after.branch.id, f1.body.branchId);
        assert.notEqual(after.head, before.head, 'a branch-only change is a change a page can see');
        const late = await api(w, alex, 'POST', `/stories/${story}/world`, { commandId: id(), expectedHead: before.head, op: 'advance', minutes: 5 });
        assert.equal(late.status, 412);
        assert.equal(late.body.head, after.head, 'the answer names the version to reload');
        const ok = await api(w, alex, 'POST', `/stories/${story}/world`, { commandId: id(), expectedHead: after.head, op: 'advance', minutes: 5 });
        assert.equal(ok.status, 200);
        const missing = await api(w, alex, 'POST', `/stories/${story}/forks`, { atSeq: 1, makeCurrent: true });
        assert.equal(missing.status, 400, 'a fork without its command id and head is not understood');
    } finally { await w.app.close(); w.store.close(); }
});

test('A04 over HTTP: a turn\'s receipt says whether it runs, and a fresh page can ask what became of a command', async () => {
    const w = await world();
    try {
        const alex = await signIn(w, 'Alex');
        const blair = await signIn(w, 'Blair');
        const story = (await api(w, alex, 'POST', '/stories', { title: 'Turns' })).body.id;
        const head = (await api(w, alex, 'GET', `/stories/${story}/view`)).body.head;
        const turn = { commandId: id(), expectedHead: head, text: 'Hello there' };
        const sent = await api(w, alex, 'POST', `/stories/${story}/turns`, turn);
        assert.equal(sent.status, 202);
        assert.equal(sent.body.status, 'running');
        const asked = await api(w, alex, 'GET', `/stories/${story}/turns/${turn.commandId}`);
        assert.deepEqual({ status: asked.body.status, playerText: asked.body.playerText }, { status: 'running', playerText: 'Hello there' });
        assert.equal((await api(w, blair, 'GET', `/stories/${story}/turns/${turn.commandId}`)).status, 404, 'others learn nothing');
        assert.equal((await api(w, alex, 'GET', `/stories/${story}/turns/${id()}`)).status, 404);
    } finally { await w.app.close(); w.store.close(); } // closing interrupts the reply
});

test('A08 over HTTP: reusing a creation key for another request is a conflict', async () => {
    const w = await world();
    try {
        const alex = await signIn(w, 'Alex');
        const key = { 'idempotency-key': id() };
        const a = await api(w, alex, 'POST', '/stories', { title: 'Example' }, key);
        const b = await api(w, alex, 'POST', '/stories', { title: 'Example', template: 'mug' }, key);
        assert.equal(a.status, 201);
        assert.equal(b.status, 409);
        const c = await api(w, alex, 'POST', '/stories', { title: 'Example' }, key);
        assert.equal(c.body.id, a.body.id, 'control: the same request returns the first story');
        const v = (await api(w, alex, 'GET', `/stories/${a.body.id}/view`)).body;
        assert.match(v.head, /^s0@/);
    } finally { await w.app.close(); w.store.close(); }
});
