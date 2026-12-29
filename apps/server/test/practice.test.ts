// P10.4-1, Early-T01: the practice story works with no AI set up, and asks none when one is. Offline, made-up people.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { CATALOG, directorHandlers, handlers, isPractice, workOnce } from '@cn2/application';
import { director, scripted, type Answers } from '@cn2/intelligence';
import { openStore, portsOf } from '@cn2/persistence';
import { fakeClock } from '@cn2/testkit';
import { buildApp } from '../src/app.ts';
import { hashPassword } from '../src/auth.ts';

async function world(script: Record<string, Answers> | null) {
    const clock = fakeClock(), store = openStore(join(mkdtempSync(join(tmpdir(), 'cn2-pr-')), 'c.sqlite')); store.migrate(clock.now());
    store.accounts.create({ id: crypto.randomUUID(), name: 'Alex', passwordHash: await hashPassword('Alex long password'), authEpoch: 1, disabled: false, createdAt: clock.now().toISOString() });
    const p = portsOf(store, { next: () => crypto.randomUUID() }, clock), models = scripted(script ?? {}), writer = director({ models, catalog: CATALOG });
    const app = buildApp({ build: 'test', storage: store, logLevel: 'silent', ports: p, ...(script ? { director: { writer, kind: () => 'api' as const } } : {}) });
    const r = await app.inject({ method: 'POST', url: '/api/v2/sessions', payload: { name: 'Alex', password: 'Alex long password' } }), headers = { cookie: String(r.headers['set-cookie']).split(';')[0]!, 'x-cn2-csrf': r.json().csrf as string };
    const call = async (method: 'GET' | 'PUT' | 'POST', url: string, payload?: object) => { const x = await app.inject({ method, url: `/api/v2${url}`, headers, ...(payload ? { payload } : {}) }); return { status: x.statusCode, body: x.json() }; };
    const make = async (template: string) => `/stories/${(await call('POST', '/stories', { title: 'Try it', template })).body.id}`;
    const cmd = async (at: string) => ({ commandId: crypto.randomUUID(), expectedHead: (await call('GET', `${at}/view`)).body.head });
    const send = async (at: string, text: string) => { const c = await cmd(at), s = await call('POST', `${at}/turns`, { ...c, text }); assert.equal(s.status, 202, JSON.stringify(s.body)); for (;;) { const t = (await call('GET', `${at}/turns/${c.commandId}`)).body; if (t.status !== 'running') return t; await new Promise(f => setTimeout(f, 5)); } };
    const work = async () => { for (let i = 0; i < 20; i++) { await workOnce(p, 'w', { leaseMs: 60_000, handlers: { ...handlers, ...directorHandlers(writer, () => () => undefined) } }); clock.advance(60_000); } };
    return { p, models, call, make, cmd, send, work };
}

test('with no AI set up the practice story answers, says that no AI wrote it, and holds what the guide needs', async () => {
    const w = await world(null), at = await w.make('practice'), v = (await w.call('GET', `${at}/view`)).body;
    assert.deepEqual([v.practice?.done.length === 0, v.scene.you.name, v.scene.people.map((x: { name: string }) => x.name), v.scene.at], [true, 'Sam', ['Robin'], '2026-03-02T15:00:00']); assert.equal(v.undo, null, 'what it was started with is not offered to be undone');
    assert.equal((await w.send(at, 'Hello, Robin.')).status, 'committed');
    const after = (await w.call('GET', `${at}/view`)).body, reply = after.messages.at(-1); assert.match(reply.text, /script|practice/i); assert.equal(after.messages.length, 2); assert.deepEqual(after.practice.done, ['turn']);
    assert.equal((await w.call('POST', `${at}/lines/${reply.id}/again`, await w.cmd(at))).status, 202);
    const plain = await w.make('full'); assert.equal((await w.call('GET', `${plain}/view`)).body.practice, null);
    assert.equal((await w.call('POST', `${plain}/turns`, { ...await w.cmd(plain), text: 'Hello.' })).status, 503);
});

test('Sam knows the secret, and nothing Robin is known to know has it', async () => {
    const w = await world(null), at = await w.make('practice'), v = (await w.call('GET', `${at}/view`)).body;
    assert.match(JSON.stringify((await w.call('GET', `${at}/journal/entries?part=known`)).body), /blue flowerpot/); assert.doesNotMatch(JSON.stringify((await w.call('GET', `${at}/people/${v.scene.people[0].id}`)).body), /flowerpot/);
});

test('with an AI set up and everything asked for, the practice story still asks it nothing; another story does', async () => {
    const w = await world({ narrate: { text: 'They wait.' }, extract: { text: JSON.stringify({ ops: [], nothing: true }) } }), at = await w.make('practice'), id = at.split('/')[2]!;
    const ai = (await w.call('GET', `${at}/ai`)).body;
    await w.call('PUT', `${at}/ai`, { ...await w.cmd(at), settings: { ...ai.settings, track: true, review: true, edit: true, background: true } });
    assert.ok(isPractice(w.p, id), 'saving how it is told keeps it a practice story');
    await w.send(at, 'I look at the brass key.'); const line = (await w.call('GET', `${at}/view`)).body.messages.at(-1);
    await w.call('PUT', `${at}/lines/${line.id}`, { ...await w.cmd(at), text: 'Robin hands over the umbrella.' });
    assert.equal((await w.call('POST', `${at}/lines/${line.id}/track`)).status, 422);
    assert.equal((await w.call('POST', `${at}/skip`, { ...await w.cmd(at), minutes: 600 })).status, 202);
    await w.work(); assert.deepEqual(w.models.calls, []);
    const plain = await w.make('full'); await w.send(plain, 'Hello.'); assert.ok(w.models.calls.length > 0);
});
