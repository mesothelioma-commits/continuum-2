// P08.1: AI connections over HTTP. Only an administrator sees or changes them; a key goes in and never comes out.
import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openStore, portsOf } from '@cn2/persistence';
import { fakeClock } from '@cn2/testkit';
import { buildApp } from '../src/app.ts';
import { hashPassword } from '../src/auth.ts';
import { fileSecrets } from '../src/secrets.ts';

const KEY = 'sk-CANARY-9d1f';
import { scripted, type Double } from '@cn2/intelligence';
import { NOTHING, read, wait } from './play.ts';
async function world(models?:Double) {
    const dir = mkdtempSync(join(tmpdir(), 'cn2-mod-')), clock = fakeClock();
    const store = openStore(join(dir, 'c.sqlite'));
    store.migrate(clock.now());
    for (const name of ['Alex', 'Blair']) store.accounts.create({ id: crypto.randomUUID(), name, passwordHash: await hashPassword(`${name} long password`), authEpoch: 1, disabled: false, createdAt: clock.now().toISOString() });
    const logs: string[] = [];
    const secrets = fileSecrets(join(dir, 'model-keys.json'));
    const app = buildApp({ ...(models?{partyModels:models}:{}), build: 'test', storage: store, logStream: { write: l => { logs.push(l); } }, ports: portsOf(store, { next: () => crypto.randomUUID() }, clock), secrets });
    const as = async (name: string) => {
        const r = await app.inject({ method: 'POST', url: '/api/v2/sessions', payload: { name, password: `${name} long password` } });
        const headers = { cookie: String(r.headers['set-cookie']).split(';')[0]!, 'x-cn2-csrf': r.json().csrf as string };
        return (method: 'GET' | 'PUT' | 'POST' | 'DELETE', url: string, payload?: object, payloadAsStream = false) =>
            app.inject({ method, url: `/api/v2${url}`, headers, payloadAsStream, ...(payload ? { payload } : {}) });
    };
    return { app, store, logs, secrets, dir, alex: await as('Alex'), blair: await as('Blair') };
}
const CONN = { id: 'main', name: 'Main', adapter: 'openai', kind: 'api', baseUrl: 'https://ai.example/v1', model: 'm-1', contextTokens: 32000, maxOutput: 2000, prices: null };

test('a confirmed synthetic comparison checks actual staged changes and never switches a tracker', async()=>{
    const give={kind:'item.give',payload:{item:'blue mug',to:'Sam Reed'},quote:'Robin gives the blue mug to Sam Reed.'};
    const models=scripted({extract:NOTHING,shadow:[NOTHING,read(wait(7,'They wait seven minutes.')),NOTHING,read(give),NOTHING,
        read(wait(3,'They wait three minutes.'),give)]});
    const w=await world(models);
    try {
        const path='/admin/models/trial';
        await w.alex('PUT','/admin/models/connections',{connection:CONN});
        await w.alex('PUT','/admin/models/assignments',{assignments:[{purpose:'shadow',connectionId:'main'}]});
        const before=w.store.models.assignments();
        const body={confirm:'synthetic-only',routingRevision:w.store.models.routingRevision()};
        assert.equal((await w.blair('POST',path,body)).statusCode,403);
        assert.equal((await w.alex('POST',path,{...body,story:'private'})).statusCode,400);
        assert.equal((await w.alex('POST',path,{...body,routingRevision:body.routingRevision+1})).statusCode,409);
        assert.equal(models.calls.length,0);
        const result=await w.alex('POST',path,body);
        assert.equal(result.statusCode,200,result.body);
        assert.equal(result.json().passed,true,result.body);
        assert.equal(result.json().cases[1].current.proposed,0);
        assert.equal(result.json().cases[1].current.matched,1);
        assert.equal(result.json().cases[3].current.missed,1);
        assert.equal(models.count('shadow'),6);
        assert.equal(models.count('extract'),6);
        assert.ok(models.calls.every(r=>r.singleAttempt && r.storyId===null && r.lane==='background'));
        assert.doesNotMatch(result.body,/Robin|Sam Reed|Kitchen/);
        assert.deepEqual(w.store.models.assignments(),before);
    } finally {await w.app.close();w.store.close();}
});

async function slowTrial(t: TestContext, callMs: number, stream = false) {
    const started = Promise.withResolvers<void>();
    const models = scripted({ '*': () => {
        started.resolve();
        return callMs ? { ...NOTHING, after: new Promise<void>(resolve => setTimeout(resolve, callMs)) } : NOTHING;
    } });
    const w = await world(models);
    t.after(async () => { await w.app.close(); w.store.close(); });
    await w.alex('PUT', '/admin/models/connections', { connection: CONN });
    await w.alex('PUT', '/admin/models/assignments', { assignments: [{ purpose: 'shadow', connectionId: 'main' }] });
    const body = { confirm: 'synthetic-only', routingRevision: w.store.models.routingRevision() };
    // AbortSignal.timeout uses an internal timer outside the test clock.
    t.mock.timers.enable({ apis: ['setTimeout', 'setInterval'] });
    t.mock.method(AbortSignal, 'timeout', (ms: number) => {
        const controller = new AbortController();
        setTimeout(() => controller.abort(), ms);
        return controller.signal;
    });
    const run = () => w.alex('POST', '/admin/models/trial', body, stream);
    const pending = Promise.resolve(run());
    await started.promise;
    const tick = async (ms: number) => {
        t.mock.timers.tick(ms);
        await new Promise<void>(resolve => setImmediate(resolve));
    };
    return { w, models, run, pending, tick, finishQuickly: () => { callMs = 0; } };
}

test('the comparison survives a minute with JSON whitespace and stays exclusive until the last case', async t => {
    const { models, run, pending, tick } = await slowTrial(t, 10_000);
    for (let i = 0; i < 7; i++) await tick(10_000);
    assert.equal((await run()).json().code, 'busy');
    assert.equal(models.calls.length, 8);
    for (let i = 0; i < 5; i++) await tick(10_000);
    const r = await pending;
    assert.equal(r.statusCode, 200);
    assert.equal(r.headers['x-accel-buffering'], 'no');
    assert.equal(r.headers['cache-control'], 'no-store');
    assert.match(String(r.headers['content-type']), /^application\/json/);
    assert.match(r.body, /^\n{8}\{/);
    assert.equal(r.json().cases.length, 6);
    assert.equal(models.calls.length, 12);
});

test('the full comparison expires at ten minutes, cancels the active call and releases its slot', async t => {
    const { models, run, pending, tick, finishQuickly } = await slowTrial(t, 55_000);
    for (let i = 0; i < 10; i++) await tick(55_000);
    await tick(49_999);
    assert.equal(models.calls.length, 11);
    assert.equal(models.receipts.length, 10);
    await tick(1);
    const r = await pending;
    assert.equal(r.statusCode, 200); // Already streaming whitespace.
    assert.equal(r.json().code, 'refused');
    assert.equal(r.json().traceId, r.headers['x-trace-id']);
    assert.match(r.json().message, /ten-minute limit/);
    assert.equal(models.receipts.at(-1)?.finish, 'cancelled');
    assert.equal(models.calls.length, 11);
    finishQuickly();
    assert.equal((await run()).json().cases.length, 6);
    assert.equal(models.calls.length, 23);
});

test('signing out during a slow trial stops further dispatch and withholds results', async t => {
    const { w, models, pending, tick } = await slowTrial(t, 40_000);
    await tick(15_000);
    await w.alex('DELETE', '/sessions/current');
    await tick(15_000);
    const r = await pending;
    assert.equal(r.json().code, 'refused');
    assert.equal(models.calls.length, 1);
    assert.equal(models.receipts[0]?.finish, 'cancelled');
    assert.doesNotMatch(r.body, /cases|Robin|Kitchen/);
});

test('the browser receives a heartbeat before results and disconnect cancels the active tracker', async t => {
    const { models, pending, tick } = await slowTrial(t, 40_000, true);
    await tick(15_000);
    const r = await pending;
    assert.equal(r.stream().read().toString(), '\n');
    assert.equal(models.receipts.length, 0);
    r.raw.res.destroy();
    await tick(0);
    assert.equal(models.calls.length, 1);
    assert.equal(models.receipts[0]?.finish, 'cancelled');
});

test('shutdown cancels a trial before its first heartbeat and retains the normal HTTP error', async t => {
    const { w, models, pending } = await slowTrial(t, 40_000);
    await w.app.close();
    const r = await pending;
    assert.equal(r.statusCode, 422);
    assert.equal(r.json().code, 'refused');
    assert.equal(models.receipts[0]?.finish, 'cancelled');
});

test('routing and assignments change together only for administrators and survive older client writes', async () => {
    const w = await world();
    try {
        const path='/admin/models/assignments', assignments=[{purpose:'narrate',connectionId:'main'}], routing={mode:'local',local:['main']};
        const settings=async()=> (await w.alex('GET','/admin/models')).json();
        assert.deepEqual((await settings()).routing,{mode:'legacy',local:[]});
        assert.equal((await w.alex('PUT','/admin/models/connections',{connection:CONN})).statusCode,200);
        const stale=(await settings()).routingRevision;
        assert.equal((await w.alex('PUT',path,{assignments,routing,routingRevision:stale})).statusCode,422);
        assert.deepEqual((await settings()).assignments,[]);
        const connection={...CONN,kind:'local',baseUrl:'http://127.0.0.1:7799'};
        assert.equal((await w.alex('PUT','/admin/models/connections',{connection})).statusCode,200);
        assert.equal((await w.blair('PUT',path,{assignments,routing})).statusCode,403);
        assert.equal((await w.alex('PUT',path,{assignments,routing})).statusCode,409);
        assert.equal((await w.alex('PUT',path,{assignments,routing,routingRevision:stale})).statusCode,409);
        assert.equal((await w.alex('PUT',path,{assignments,routing,routingRevision:(await settings()).routingRevision})).statusCode,200);
        assert.deepEqual((await settings()).routing,routing);
        assert.equal((await w.alex('PUT',path,{assignments:[]})).statusCode,200);
        assert.deepEqual((await settings()).routing,routing);
        await w.alex('DELETE','/admin/models/connections/main');
        assert.deepEqual((await settings()).routing,{mode:'local',local:[]});
    } finally { await w.app.close(); w.store.close(); }
});

test('P08.1 connections: the first account is the administrator; anyone else gets 403 and changes nothing', async () => {
    const w = await world();
    const tries: Array<['PUT' | 'DELETE' | 'GET', string, object?]> = [
        ['GET', '/admin/models'], ['GET', '/admin/models/calls'], ['PUT', '/admin/models/connections', { connection: CONN, key: KEY }], ['PUT', '/admin/models/assignments', { assignments: [] }],
        ['PUT', '/admin/models/limits', { limits: [] }], ['PUT', '/admin/models/pause', { paused: 'off' }], ['PUT', '/admin/models/limits', { nonsense: 1 }], ['DELETE', '/admin/models/connections/main'],
    ];
    await w.alex('PUT', '/admin/models/limits', { limits: [{ id: 'day', scope: 'all', lane: 'all', calls: 5, costMicros: null }] });
    for (const [m, u, b] of tries) assert.equal((await w.blair(m, u, b)).statusCode, 403, `${m} ${u}`);
    assert.equal((await w.app.inject({ method: 'GET', url: '/api/v2/admin/models' })).statusCode, 401);
    const s = (await w.alex('GET', '/admin/models')).json();
    assert.deepEqual([s.connections, s.limits.length], [[], 1], 'the limit was not lifted');
});

test('P08.1 a key is kept in its own file and appears in no answer, log or database', async () => {
    const w = await world();
    const bodies: string[] = [];
    const go = async (...a: Parameters<typeof w.alex>) => { const r = await w.alex(...a); bodies.push(r.body); return r; };
    const saved = await go('PUT', '/admin/models/connections', { connection: CONN, key: KEY });
    assert.equal(saved.statusCode, 200, saved.body);
    assert.equal(saved.json().hasKey, true);
    assert.equal(w.secrets.get('main'), KEY);
    await go('PUT', '/admin/models/assignments', { assignments: [{ purpose: '*', connectionId: 'main' }] });
    await go('PUT', '/admin/models/connections', { connection: { ...CONN, name: 'Renamed' } });
    assert.equal(w.secrets.get('main'), KEY, 'leaving the key out keeps it');
    const moved = await go('PUT', '/admin/models/connections', { connection: { ...CONN, baseUrl: 'https://elsewhere.example/v1' } });
    assert.equal(moved.statusCode, 422, 'a key does not follow a connection to another address');
    assert.equal((await go('PUT', '/admin/models/connections', { connection: { ...CONN, extra: { api_key: KEY } } })).statusCode, 422);
    await go('GET', '/admin/models');
    await go('GET', '/admin/models/calls');
    bodies.push((await w.app.inject({ method: 'GET', url: '/api/v2/capabilities' })).body, w.logs.join('\n'), readFileSync(join(w.dir, 'c.sqlite')).toString('latin1'), readFileSync(join(w.dir, 'c.sqlite-wal')).toString('latin1'));
    for (const b of bodies) assert.equal(b.includes('CANARY'), false);
    assert.equal((await go('DELETE', '/admin/models/connections/main')).statusCode, 200);
    assert.equal(fileSecrets(join(w.dir, 'model-keys.json')).has('main'), false, 'the key goes with its connection');
    assert.deepEqual((await go('GET', '/admin/models')).json().assignments, []);
    assert.equal((await go('DELETE', '/admin/models/connections/main')).statusCode, 404);
});

test('P08.1 what a connection may be', async () => {
    const w = await world();
    const status = async (c: object, key?: string) => (await w.alex('PUT', '/admin/models/connections', { connection: { ...CONN, ...c }, ...(key ? { key } : {}) })).statusCode;
    assert.equal(await status({ baseUrl: 'file:///etc/passwd' }), 422);
    assert.equal(await status({ baseUrl: 'http://ai.example/v1' }), 422, 'a provider over plain http');
    assert.equal(await status({ baseUrl: 'http://192.168.1.5:11434', kind: 'local', adapter: 'ollama' }), 200);
    assert.equal(await status({ baseUrl: 'https://user:pass@ai.example' }), 422);
    assert.equal(await status({ baseUrl: 'https://ai.example/v1?key=1' }), 422);
    assert.equal(await status({ maxOutput: 32000 }), 422);
    assert.equal(await status({}, 'a\nb'), 422);
    assert.equal(await status({ adapter: 'other' }), 400);
    assert.equal((await w.alex('PUT', '/admin/models/assignments', { assignments: [{ purpose: '*', connectionId: 'nope' }] })).statusCode, 422);
    assert.equal((await w.alex('PUT', '/admin/models/limits', { limits: [{ id: 'a', scope: 'all', lane: 'all', calls: null, costMicros: null }] })).statusCode, 422);
});

test('P08.1 a story\'s calls are shown to its members only', async () => {
    const w = await world();
    const id = (await w.alex('POST', '/stories', { title: 'Tea' })).json().id;
    assert.deepEqual((await w.alex('GET', `/stories/${id}/calls`)).json(), { calls: [] });
    assert.equal((await w.blair('GET', `/stories/${id}/calls`)).statusCode, 404);
});

test('P10 administration: successful actions only, with no connection details and no nested credentials', async () => {
    const w = await world();
    const save = (extra: object) => w.alex('PUT', '/admin/models/connections', { connection: { ...CONN, extra } });
    assert.equal((await save({ options: [{ authorization: null }] })).statusCode, 422);
    assert.equal((await save({ options: { temperature: 0.6 } })).statusCode, 200);
    const activity = (await w.alex('GET', '/admin/server')).json().activity;
    assert.equal(activity.length, 1);
    assert.deepEqual(Object.keys(activity[0]).sort(), ['action', 'at', 'you']);
    assert.equal(activity[0].action, 'connection');
    assert.equal(activity[0].you, true);
    assert.equal((await w.blair('GET', '/admin/server')).statusCode, 403);
});
