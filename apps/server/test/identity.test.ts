// P03.3: request identity, authorization, telemetry and the mock provider. Two accounts cannot read each other's
// stories by any route, guess or stale session, and the logs carry traces without story text or credentials.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { FastifyInstance, LightMyRequestResponse } from 'fastify';
import { openStore, portsOf, type Store } from '@cn2/persistence';
import { mockProvider, MOCK_REPLY } from '@cn2/intelligence';
import { fakeClock, seqIds } from '@cn2/testkit';
import { buildApp } from '../src/app.ts';
import { hashPassword, verifyPassword, SignInLimiter } from '../src/auth.ts';

const CANARY = 'CANARY-7f3a the harbor key is under the third stone';
type World = { app: FastifyInstance; store: Store; file: string; logs: string[]; clock: ReturnType<typeof fakeClock> };

async function world(): Promise<World> {
    const file = join(mkdtempSync(join(tmpdir(), 'cn2-id-')), 'continuum.sqlite');
    const store = openStore(file);
    const clock = fakeClock('2026-06-01T09:00:00.000Z');
    store.migrate(clock.now());
    const ids = seqIds();
    for (const name of ['Alex', 'Blair']) {
        store.accounts.create({ id: ids.next(), name, passwordHash: await hashPassword(`${name} long password`), authEpoch: 1, disabled: false, createdAt: clock.now().toISOString() });
    }
    const logs: string[] = [];
    const app = buildApp({
        build: 'test', storage: store, logLevel: 'info', logStream: { write: l => { logs.push(l); } }, providers: [mockProvider({ tokenMs: 0 })],
        ports: portsOf(store, { next: () => crypto.randomUUID() }, clock),
    });
    return { app, store, file, logs, clock };
}
type Session = { cookie: string; csrf: string; accountId: string };
async function signIn(w: World, name: string, password = `${name} long password`): Promise<Session> {
    const r = await w.app.inject({ method: 'POST', url: '/api/v2/sessions', payload: { name, password } });
    assert.equal(r.statusCode, 201, r.body);
    const cookie = String(r.headers['set-cookie']).split(';')[0]!;
    return { cookie, csrf: r.json().csrf, accountId: r.json().accountId };
}
const get = (w: World, url: string, s?: Session) => w.app.inject({ method: 'GET', url, headers: s ? { cookie: s.cookie } : {} });
const post = (w: World, url: string, s: Session, payload: object, headers: Record<string, string> = {}) =>
    w.app.inject({ method: 'POST', url, payload, headers: { cookie: s.cookie, 'x-cn2-csrf': s.csrf, ...headers } });
const strip = (r: LightMyRequestResponse) => { const b = r.json(); delete b.traceId; return { status: r.statusCode, body: b }; };

test('two accounts cannot read each other\'s stories by id, list, guess or a stolen story id', async () => {
    const w = await world();
    const alex = await signIn(w, 'Alex'), blair = await signIn(w, 'Blair');
    const created = await post(w, '/api/v2/stories', alex, { title: CANARY });
    assert.equal(created.statusCode, 201);
    const story = created.json();
    assert.equal(story.role, 'owner');

    assert.equal((await get(w, `/api/v2/stories/${story.id}`, alex)).json().title, CANARY);
    const theirs = await get(w, `/api/v2/stories/${story.id}`, blair);
    const nothing = await get(w, '/api/v2/stories/00000000-0000-4000-8000-00000000ffff', blair);
    assert.deepEqual(strip(theirs), strip(nothing), 'another account\'s story looks exactly like a story that does not exist');
    assert.equal(theirs.statusCode, 404);
    assert.doesNotMatch(theirs.body, /CANARY/);
    assert.deepEqual((await get(w, '/api/v2/stories', blair)).json(), { stories: [], trash: [], resume: null });
    assert.deepEqual((await get(w, '/api/v2/stories', alex)).json().stories.map((s: { id: string }) => s.id), [story.id]);
    assert.equal((await get(w, `/api/v2/stories/${story.id}`)).statusCode, 401, 'signed out');
    assert.equal((await get(w, '/api/v2/stories/not-a-uuid', alex)).statusCode, 404);
    w.store.close();
});

test('the same idempotency key creates one story; writes need the session\'s CSRF token and our own origin', async () => {
    const w = await world();
    const alex = await signIn(w, 'Alex'), blair = await signIn(w, 'Blair');
    const key = '11111111-1111-4111-8111-111111111111';
    const a = await post(w, '/api/v2/stories', alex, { title: 'One' }, { 'idempotency-key': key });
    const b = await post(w, '/api/v2/stories', alex, { title: 'One' }, { 'idempotency-key': key });
    assert.equal(a.json().id, b.json().id);
    assert.equal(b.json().title, 'One');
    const reused = await post(w, '/api/v2/stories', alex, { title: 'One again' }, { 'idempotency-key': key });
    assert.equal(reused.statusCode, 409, 'the same key for another request is a conflict (ce9ebc9 audit A08)');
    assert.equal((await post(w, '/api/v2/stories', alex, { title: 'One' }, { 'idempotency-key': key })).json().title, 'One', 'and the first story is unchanged');
    const c = await post(w, '/api/v2/stories', blair, { title: 'Blair\'s' }, { 'idempotency-key': key });
    assert.notEqual(c.json().id, a.json().id, 'keys are per account');
    assert.equal((await w.app.inject({ method: 'POST', url: '/api/v2/stories', payload: { title: 'x' }, headers: { cookie: alex.cookie } })).statusCode, 403, 'no CSRF token');
    assert.equal((await post(w, '/api/v2/stories', alex, { title: 'x' }, { 'x-cn2-csrf': blair.csrf })).statusCode, 403, 'another session\'s token');
    assert.equal((await post(w, '/api/v2/stories', alex, { title: 'x' }, { origin: 'https://elsewhere.example' })).statusCode, 403, 'another site');
    assert.equal((await post(w, '/api/v2/stories', alex, { title: '' })).statusCode, 400);
    assert.equal((await get(w, '/api/v2/stories', alex)).json().stories.length, 1);
    w.store.close();
});

test('sessions end: sign-out, expiry, a changed sign-in epoch and a disabled account', async () => {
    const w = await world();
    const s1 = await signIn(w, 'Alex');
    assert.equal((await w.app.inject({ method: 'DELETE', url: '/api/v2/sessions/current', headers: { cookie: s1.cookie, 'x-cn2-csrf': s1.csrf } })).statusCode, 204);
    assert.equal((await get(w, '/api/v2/me', s1)).statusCode, 401, 'signed out');

    const s2 = await signIn(w, 'Alex');
    w.clock.advance(31 * 86_400_000);
    assert.equal((await get(w, '/api/v2/me', s2)).statusCode, 401, 'expired after 30 days');

    const s3 = await signIn(w, 'Alex');
    const db = new DatabaseSync(w.file);
    db.prepare("UPDATE accounts SET auth_epoch = auth_epoch + 1 WHERE name = 'Alex'").run();
    assert.equal((await get(w, '/api/v2/me', s3)).statusCode, 401, 'password change or revocation ends old sessions');

    const s4 = await signIn(w, 'Blair');
    db.prepare("UPDATE accounts SET disabled = 1 WHERE name = 'Blair'").run();
    db.close();
    assert.equal((await get(w, '/api/v2/me', s4)).statusCode, 401, 'disabled');
    assert.equal((await w.app.inject({ method: 'POST', url: '/api/v2/sessions', payload: { name: 'Blair', password: 'Blair long password' } })).statusCode, 401);
    w.store.close();
});

test('sign-in: wrong password and unknown name give the same answer; repeated failures are limited', async () => {
    const w = await world();
    const wrong = await w.app.inject({ method: 'POST', url: '/api/v2/sessions', payload: { name: 'Alex', password: 'nope' } });
    const unknown = await w.app.inject({ method: 'POST', url: '/api/v2/sessions', payload: { name: 'Nobody', password: 'nope' } });
    assert.deepEqual(strip(wrong), strip(unknown));
    for (let i = 0; i < SignInLimiter.LIMIT; i++) await w.app.inject({ method: 'POST', url: '/api/v2/sessions', payload: { name: 'Blair', password: 'nope' } });
    const limited = await w.app.inject({ method: 'POST', url: '/api/v2/sessions', payload: { name: 'Blair', password: 'Blair long password' } });
    assert.equal(limited.statusCode, 429);
    w.clock.advance(SignInLimiter.WINDOW_MS);
    assert.equal((await w.app.inject({ method: 'POST', url: '/api/v2/sessions', payload: { name: 'Blair', password: 'Blair long password' } })).statusCode, 201);
    assert.equal(await verifyPassword('x', null), false);
    w.store.close();
});

test('the session cookie is HttpOnly and SameSite=Strict, and the database holds only hashes', async () => {
    const w = await world();
    const r = await w.app.inject({ method: 'POST', url: '/api/v2/sessions', payload: { name: 'Alex', password: 'Alex long password' } });
    assert.match(String(r.headers['set-cookie']), /HttpOnly; SameSite=Strict/);
    const token = String(r.headers['set-cookie']).split(';')[0]!.split('=')[1]!;
    const db = new DatabaseSync(w.file);
    const dump = JSON.stringify([db.prepare('SELECT * FROM sessions').all(), db.prepare('SELECT * FROM accounts').all()]);
    db.close();
    assert.ok(!dump.includes(token), 'the session token is not stored');
    assert.ok(!dump.includes('Alex long password'), 'the password is not stored');
    w.store.close();
});

test('telemetry: every response has a trace id that matches one log line; no story text or credentials in logs', async () => {
    const w = await world();
    const alex = await signIn(w, 'Alex');
    const r = await post(w, '/api/v2/stories', alex, { title: CANARY });
    const trace = String(r.headers['x-trace-id']);
    assert.match(trace, /^[0-9a-f-]{36}$/);
    const lines = w.logs.map(l => JSON.parse(l)).filter(l => l.traceId === trace);
    assert.equal(lines.length, 1);
    assert.deepEqual([lines[0].route, lines[0].status, lines[0].account], ['/api/v2/stories', 201, alex.accountId]);
    const all = w.logs.join('\n');
    for (const secret of [CANARY, 'Alex long password', alex.csrf, alex.cookie.split('=')[1]!]) assert.ok(!all.includes(secret), `logs must not contain ${secret.slice(0, 12)}…`);
    w.store.close();
});

test('the mock provider streams a fixed reply offline, can be cancelled, and is listed in capabilities', async () => {
    const w = await world();
    const caps = (await get(w, '/api/v2/capabilities')).json();
    assert.deepEqual(caps.providers, [{ id: 'mock', kind: 'mock', available: true }]);
    let text = '';
    for await (const t of mockProvider({ tokenMs: 0 }).stream('x', new AbortController().signal)) text += t;
    assert.equal(text, MOCK_REPLY);
    const ac = new AbortController();
    const got: string[] = [];
    await assert.rejects(async () => { for await (const t of mockProvider({ tokenMs: 1 }).stream('x', ac.signal)) { got.push(t); if (got.length === 3) ac.abort(new Error('cancelled')); } }, /cancelled/);
    assert.equal(got.length, 3);
    w.store.close();
});

test('U13: what an account chose follows it to another session, merged by name; it is nobody else\'s, and an older page undoes nothing', async () => {
    const w = await world(), one = await signIn(w, 'Alex'), two = await signIn(w, 'Alex'), blair = await signIn(w, 'Blair'), at = '/api/v2/me/preferences';
    const patch = (s: Session, payload: object, headers: Record<string, string> = { 'x-cn2-csrf': s.csrf }) => w.app.inject({ method: 'PATCH', url: at, payload, headers: { cookie: s.cookie, ...headers } });
    assert.deepEqual((await get(w, at, one)).json(), { rev: 0, chosen: {} });
    assert.equal((await patch(one, { theme: 'Light', leading: 2 })).statusCode, 200);
    // The other session never heard of it and changes something else.
    assert.deepEqual((await patch(two, { voices: { narration: {}, speech: { color: '#aa3300', italic: true }, action: {} } })).json().chosen, { theme: 'Light', leading: 2, voices: { narration: {}, speech: { color: '#aa3300', italic: true }, action: {} } });
    assert.deepEqual((await patch(one, { leading: null, voices: null })).json(), { rev: 3, chosen: { theme: 'Light' } }, 'null is the standard again');
    assert.deepEqual((await get(w, at, two)).json().chosen, { theme: 'Light' });
    assert.deepEqual((await get(w, at, blair)).json(), { rev: 0, chosen: {} });
    for (const bad of [{ size: 20 }, { theme: 3 }, { voices: { speech: { color: 'red;}' } } }, { news: { a: 'x' } }, { strip: Array(11).fill('time') }, []]) assert.equal((await patch(one, bad)).statusCode, 400, JSON.stringify(bad));
    assert.equal((await patch(one, { theme: 'Contrast' }, {})).statusCode, 403, 'no CSRF token'); assert.equal((await get(w, at)).statusCode, 401);
    assert.equal((await get(w, at, one)).json().rev, 3, 'what was refused changed nothing');
    await w.app.close();
});
