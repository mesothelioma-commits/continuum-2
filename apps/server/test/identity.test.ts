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
    assert.deepEqual((await get(w, '/api/v2/stories', blair)).json(), { stories: [], trash: [], resume: null, trashDays: null });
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

test('AUD-15 startup emits no request logging deprecation and a request produces one sanitized record', async t => {
    const warnings: string[] = [];
    const capture = (w: Error & { code?: string }) => { if (w.code) warnings.push(w.code); };
    process.on('warning', capture);
    t.after(() => { process.off('warning', capture); });
    const w = await world();
    t.after(async () => { await w.app.close(); w.store.close(); });
    const r = await w.app.inject({ method: 'POST', url: '/api/v2/stories', payload: { title: CANARY } });
    await new Promise<void>(resolve => setImmediate(resolve));
    assert.ok(!warnings.includes('FSTDEP023'));
    assert.equal(w.logs.length, 1);
    assert.equal(JSON.parse(w.logs[0]!).traceId, r.headers['x-trace-id']);
    assert.ok(!w.logs.join('').includes(CANARY));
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

const send = (w: World, method: 'PATCH' | 'PUT' | 'DELETE' | 'POST', url: string, s: Session, payload?: object) => w.app.inject({ method, url: `/api/v2${url}`, ...(payload ? { payload } : {}), headers: { cookie: s.cookie, 'x-cn2-csrf': s.csrf } });
const PASS = 'a new long password';

test('U14, INT-12: accounts are an administrator\'s; to anyone else every address says no, whatever they send, and tells nothing', async () => {
    const w = await world(), alex = await signIn(w, 'Alex'), blair = await signIn(w, 'Blair');
    assert.deepEqual([(await get(w, '/api/v2/me', alex)).json().admin, (await get(w, '/api/v2/me', blair)).json().admin], [true, false]);
    for (const [m, url, body] of ([['GET', '/admin/accounts'], ['GET', '/admin/server'], ['GET', '/admin/models'], ['GET', '/admin/models/calls'], ['GET', '/admin/backups'], ['POST', '/admin/accounts', { name: 'Kit', password: PASS }], ['POST', '/admin/accounts', { bad: 1 }], ['PATCH', `/admin/accounts/${alex.accountId}`, { closed: true }], ['PATCH', `/admin/accounts/${blair.accountId}`, { admin: true }], ['PATCH', '/admin/accounts/nonsense', {}]] as Array<['GET' | 'POST' | 'PATCH', string, object?]>)) {
        const r = m === 'GET' ? await get(w, `/api/v2${url}`, blair) : await send(w, m, url, blair, body);
        assert.equal(r.statusCode, 403, `${m} ${url}`); assert.deepEqual({ ...r.json<object>(), traceId: '' }, { code: 'forbidden', message: 'Only an administrator can do that.', traceId: '', retryable: false }, url);
        if (m === 'GET') assert.equal((await get(w, `/api/v2${url}`)).statusCode, 401);
    }
    const list = (await get(w, '/api/v2/admin/accounts', alex)).json().accounts; assert.deepEqual(list.map((a: { name: string; admin: boolean; you: boolean }) => [a.name, a.admin, a.you]), [['Alex', true, true], ['Blair', false, false]]);
    assert.ok(!/password|scrypt|title|csrf/i.test(JSON.stringify(list)));
    const s = (await get(w, '/api/v2/admin/server', alex)).json(); assert.deepEqual([s.build, s.storage.ok, s.work], ['test', true, []]);
    await w.app.close();
});

test('U14: made, given a new password, made an administrator, closed and opened again; what takes rights away ends the sessions at once', async () => {
    const w = await world(), alex = await signIn(w, 'Alex'), at = (id: string) => `/admin/accounts/${id}`;
    const made = await send(w, 'POST', '/admin/accounts', alex, { name: 'Kit', password: PASS }); assert.equal(made.statusCode, 201, made.body); const kit = made.json().id as string;
    assert.equal((await send(w, 'POST', '/admin/accounts', alex, { name: 'kit', password: PASS })).statusCode, 422, 'the name is taken, whatever its capitals'); assert.equal((await send(w, 'POST', '/admin/accounts', alex, { name: 'Lou', password: 'short' })).statusCode, 400);
    let k = await signIn(w, 'Kit', PASS);
    assert.equal((await send(w, 'PATCH', at(kit), alex, { admin: true })).json().admin, true); assert.equal((await get(w, '/api/v2/admin/accounts', k)).statusCode, 200, 'from the next request on');
    assert.equal((await send(w, 'PATCH', at(kit), alex, { admin: false })).statusCode, 200); assert.equal((await get(w, '/api/v2/admin/accounts', k)).statusCode, 403, 'and no longer');
    assert.equal((await send(w, 'PATCH', at(kit), alex, { password: `${PASS} 2` })).statusCode, 200); assert.equal((await get(w, '/api/v2/me', k)).statusCode, 401); k = await signIn(w, 'Kit', `${PASS} 2`);
    assert.equal((await send(w, 'PATCH', at(kit), alex, { closed: true })).json().closed, true); assert.equal((await get(w, '/api/v2/me', k)).statusCode, 401); assert.equal((await post(w, '/api/v2/sessions', k, { name: 'Kit', password: `${PASS} 2` })).statusCode, 401);
    assert.equal((await send(w, 'PATCH', at(kit), alex, { closed: false })).json().closed, false); assert.equal((await get(w, '/api/v2/me', k)).statusCode, 401, 'opening it again brings no old session back'); await signIn(w, 'Kit', `${PASS} 2`);
    // Someone always looks after the server: a closed administrator does not count.
    assert.equal((await send(w, 'PATCH', at(alex.accountId), alex, { closed: true })).statusCode, 422); assert.equal((await send(w, 'PATCH', at(alex.accountId), alex, { admin: false })).statusCode, 422);
    await send(w, 'PATCH', at(kit), alex, { admin: true, closed: true }); assert.equal((await send(w, 'PATCH', at(alex.accountId), alex, { admin: false })).statusCode, 422);
    await send(w, 'PATCH', at(kit), alex, { closed: false }); assert.equal((await send(w, 'PATCH', at(alex.accountId), alex, { admin: false })).statusCode, 200); assert.equal((await get(w, '/api/v2/admin/accounts', alex)).statusCode, 403);
    assert.equal((await send(w, 'PATCH', at(crypto.randomUUID()), await signIn(w, 'Kit', `${PASS} 2`), { admin: true })).statusCode, 404);
    assert.ok(!w.logs.join('').includes(PASS), 'no password in the log');
    await w.app.close();
});

test('one\'s own password: the old one is asked for, guesses are counted, this session goes on and the others end', async () => {
    const w = await world(), here = await signIn(w, 'Blair'), there = await signIn(w, 'Blair'), put = (current: string, password = PASS) => send(w, 'PUT', '/me/password', here, { current, password });
    assert.equal((await put('not it at all')).statusCode, 422); assert.equal((await put('Blair long password', 'short')).statusCode, 400); assert.equal((await get(w, '/api/v2/me', there)).statusCode, 200);
    assert.equal((await put('Blair long password')).statusCode, 200); assert.equal((await get(w, '/api/v2/me', here)).statusCode, 200); assert.equal((await get(w, '/api/v2/me', there)).statusCode, 401);
    const other = await signIn(w, 'Blair', PASS); assert.equal((await send(w, 'DELETE', '/sessions/others', here)).statusCode, 200); assert.deepEqual([(await get(w, '/api/v2/me', here)).statusCode, (await get(w, '/api/v2/me', other)).statusCode], [200, 401]);
    for (let i = 0; i < SignInLimiter.LIMIT; i++) await put('nope'); assert.equal((await put(PASS)).statusCode, 429);
    await w.app.close();
});

test('Early-T21: an open story page hears nothing more once its session has ended', async () => {
    const w = await world(), alex = await signIn(w, 'Alex'), id = (await post(w, '/api/v2/stories', alex, { title: 'Quiet' })).json().id as string;
    const base = await w.app.listen({ port: 0, host: '127.0.0.1' }), r = await fetch(`${base}/api/v2/stories/${id}/events`, { headers: { cookie: alex.cookie } }), read = r.body!.getReader();
    assert.match(new TextDecoder().decode((await read.read()).value), /retry/);
    const head = (await get(w, `/api/v2/stories/${id}/view`, alex)).json().head as string;
    const second = await signIn(w, 'Alex'); assert.equal((await send(w, 'DELETE', '/sessions/current', alex)).statusCode, 204);
    assert.equal((await post(w, `/api/v2/stories/${id}/turns`, second, { commandId: crypto.randomUUID(), expectedHead: head, text: 'SECRET-turn' })).statusCode, 202);
    let heard = ''; for (;;) { const x = await read.read(); if (x.done) break; heard += new TextDecoder().decode(x.value); }
    assert.ok(!heard.includes('data:'), heard);
    await w.app.close();
});

test('P15.3 ordinary accounts cannot use administration, setup or retired host routes', async () => {
    const w = await world();
    try {
        const user = await signIn(w,'Blair');
        for (const path of ['/admin/accounts','/admin/server','/admin/models','/admin/backups']) {
            assert.equal((await get(w,'/api/v2'+path,user)).statusCode,403,path);
            assert.equal((await get(w,'/api/v2'+path)).statusCode,401,path);
        }
        for (const path of ['/api/setup','/api/v2/setup','/api/import/sillytavern','/api/v2/import/sillytavern','/api/campaign-library/sillytavern']) {
            assert.equal((await post(w,path,user,{})).statusCode,404,path);
        }
    } finally { await w.app.close(); w.store.close(); }
});
