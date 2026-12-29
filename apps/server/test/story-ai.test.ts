// P08.3 over HTTP: the Director writes when a connection is set up, a stopped draft can be kept, and who may read or
// decide what. Offline, with scripted models and made-up people.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { CATALOG } from '@cn2/application';
import { director, scripted, type Answers } from '@cn2/intelligence';
import { openStore, portsOf } from '@cn2/persistence';
import { fakeClock } from '@cn2/testkit';
import { buildApp } from '../src/app.ts';
import { hashPassword } from '../src/auth.ts';

async function world(script: Record<string, Answers>, ready = true) {
    const clock = fakeClock(), store = openStore(join(mkdtempSync(join(tmpdir(), 'cn2-sai-')), 'c.sqlite'));
    store.migrate(clock.now());
    for (const name of ['Alex', 'Blair']) store.accounts.create({ id: crypto.randomUUID(), name, passwordHash: await hashPassword(`${name} long password`), authEpoch: 1, disabled: false, createdAt: clock.now().toISOString() });
    const app = buildApp({ build: 'test', storage: store, logLevel: 'silent', ports: portsOf(store, { next: () => crypto.randomUUID() }, clock), director: { writer: director({ models: scripted(script), catalog: CATALOG }), kind: () => (ready ? 'local' : null) } });
    const as = async (name: string) => {
        const r = await app.inject({ method: 'POST', url: '/api/v2/sessions', payload: { name, password: `${name} long password` } });
        const headers = { cookie: String(r.headers['set-cookie']).split(';')[0]!, 'x-cn2-csrf': r.json().csrf as string };
        return async (method: 'GET' | 'PUT' | 'POST', url: string, payload?: object) => { const x = await app.inject({ method, url: `/api/v2${url}`, headers, ...(payload ? { payload } : {}) }); return { status: x.statusCode, body: x.json() }; };
    };
    const alex = await as('Alex'), blair = await as('Blair'), story = `/stories/${(await alex('POST', '/stories', { title: 'Kitchen' })).body.id}`;
    const cmd = async () => ({ commandId: crypto.randomUUID(), expectedHead: (await alex('GET', `${story}/view`)).body.head });
    const send = async (text: string) => {
        const c = await cmd(), r = await alex('POST', `${story}/turns`, { ...c, text });
        assert.equal(r.status, 202, JSON.stringify(r.body));
        for (;;) { const s = (await alex('GET', `${story}/turns/${c.commandId}`)).body; if (s.status !== 'running') return { ...s, commandId: c.commandId }; await new Promise(f => setTimeout(f, 5)); }
    };
    return { app, alex, blair, story, cmd, send };
}
const NO_ONE = { ops: [], nothing: true };

test('P08.3 capabilities name no connection; without one a turn is refused with what to do', async () => {
    const w = await world({}, false), c = await w.cmd();
    assert.equal((await w.alex('POST', `${w.story}/turns`, { ...c, text: 'Hello.' })).status, 503);
    assert.deepEqual((await w.alex('GET', '/capabilities')).body.providers, []);
    const on = await world({});
    assert.deepEqual((await on.alex('GET', '/capabilities')).body.providers, [{ id: 'connection', kind: 'local', available: true }]);
});

test('P08.3 a turn, its account, a draft that broke off and is kept, and reading it again', async () => {
    const w = await world({ narrate: [{ text: 'They wait.' }, { text: 'They wait and', finish: 'length' }], extract: { text: JSON.stringify(NO_ONE) } });
    const a = await w.send('We wait.');
    assert.equal(a.status, 'committed');
    const t = await w.alex('GET', `${w.story}/traces/${a.attemptId}`);
    assert.equal(t.status, 200);
    assert.ok(t.body.trace.manifest.entries.length && t.body.trace.steps.some((s: { role: string }) => s.role === 'narrate'));
    const b = await w.send('We wait on.');
    assert.deepEqual([b.status, b.reason, b.text], ['discarded', 'incomplete', 'They wait and']);
    assert.match(b.message, /kept as a draft/);
    assert.equal((await w.alex('POST', `${w.story}/turns/${b.commandId}/keep`, await w.cmd())).status, 200);
    const v = (await w.alex('GET', `${w.story}/view`)).body;
    assert.equal(v.messages.at(-1).text, 'They wait and');
    assert.equal((await w.alex('GET', `${w.story}/ai`)).body.unread, 1);
    assert.equal((await w.alex('POST', `${w.story}/lines/${v.messages.at(-1).id}/track`)).status, 202);
    assert.deepEqual((await w.alex('GET', `${w.story}/reviews`)).body, { reviews: [] });
    const [job] = (await w.alex('GET', `${w.story}/work`)).body.work;
    assert.deepEqual([job.what, job.state, job.tries, job.account], ['reading', 'waiting', 0, false]);
    assert.deepEqual((await w.alex('GET', `${w.story}/quality`)).body, { trend: null });
    assert.deepEqual((await w.alex('POST', `${w.story}/stop`)).body, { stopped: false });
});

test('P08.3 a story\'s AI does not exist for anyone else, and settings are checked', async () => {
    const w = await world({ narrate: { text: 'They wait.' } }), some = crypto.randomUUID(), c = await w.cmd();
    const tries: Array<['GET' | 'PUT' | 'POST', string, object?]> = [
        ['GET', '/ai'], ['PUT', '/ai', {}], ['GET', '/reviews'], ['GET', '/quality'], ['GET', '/work'], ['GET', `/traces/${some}`], ['POST', '/stop'], ['POST', `/turns/${some}/keep`, c], ['POST', `/lines/${some}/track`],
        ['POST', `/reviews/${some}/apply`, c], ['POST', `/reviews/${some}/dismiss`, c], ['POST', `/reviews/${some}/preview`, { expectedHead: c.expectedHead }],
        ['GET', `/corrections/things/${some}`], ['POST', '/corrections/preview', { expectedHead: c.expectedHead, of: { kind: 'thing', id: some, set: { name: 'cup' } } }],
    ];
    for (const [m, u, b] of tries) assert.equal((await w.blair(m, `${w.story}${u}`, b)).status, 404, `${m} ${u}`);
    const now = (await w.alex('GET', `${w.story}/ai`)).body.settings;
    assert.equal((await w.alex('PUT', `${w.story}/ai`, { ...now, words: [500, 100] })).status, 400);
    assert.equal((await w.alex('PUT', `${w.story}/ai`, { ...now, economy: true })).status, 400, 'there is no such mode');
    assert.deepEqual((await w.alex('PUT', `${w.story}/ai`, { ...now, words: [100, 200], background: false })).body.settings, { ...now, words: [100, 200], background: false });
});

test('P10.2-6 the library, a card into a story and what the storyteller is given, over the wire', async () => {
    const w = await world({ narrate: { text: 'They wait.' } }), some = crypto.randomUUID(), it = crypto.randomUUID(), c = await w.cmd();
    const body = { title: 'Kit', name: 'Kit Marlow', looks: 'A wool cap' }, made = await w.alex('PUT', `/library/${it}`, { kind: 'card', base: 0, body });
    assert.deepEqual([made.status, made.body.version, made.body.body.phrases, 'accountId' in made.body], [200, 1, [], false]);
    assert.equal((await w.alex('PUT', `/library/${it}`, { kind: 'card', base: 0, body: { ...body, looks: 'No cap' } })).status, 409);
    for (const bad of [{ kind: 'card', base: 1, body: { ...body, age: 12 } }, { kind: 'persona', base: 0, body: { ...body, manner: 'x' } }, { kind: 'preset', base: 0, body: { title: 'x', values: { economy: true } } }]) assert.equal((await w.alex('PUT', `/library/${crypto.randomUUID()}`, bad)).status, 400);
    const take = { card: it, version: 1, who: null }, tries: Array<['GET' | 'PUT' | 'POST', string, object?]> = [['GET', '/cast'], ['GET', '/given'], ['PUT', '/ai/preset', { preset: null }], ['POST', '/cast/preview', { ...take, expectedHead: c.expectedHead }], ['POST', '/cast', { ...c, ...take, parts: ['looks'] }]];
    for (const [m, u, b] of tries) assert.equal((await w.blair(m, `${w.story}${u}`, b)).status, 404, `${m} ${u}`);
    assert.equal((await w.blair('GET', `/library/${it}/versions`)).status, 404); assert.deepEqual((await w.blair('GET', '/library')).body, { items: [] });
    assert.equal((await w.alex('GET', `${w.story}/given?line=${some}`)).status, 404); const g = (await w.alex('GET', `${w.story}/given`)).body; assert.deepEqual([g.sent, g.line, g.rules.length > 3], [false, null, true]);
    const ai = (await w.alex('GET', `${w.story}/ai`)).body; assert.deepEqual([ai.models[0].does, ai.models[0].model, ai.preset], ['write', null, null]);
    assert.equal((await w.alex('PUT', `${w.story}/ai/preset`, { preset: { id: some, version: 1 } })).status, 422);
    assert.equal((await w.alex('POST', `${w.story}/cast/preview`, { ...take, expectedHead: 's0' })).status, 412);
});
