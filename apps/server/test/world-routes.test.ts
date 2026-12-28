// P09.3 over HTTP: worlds, a story's place in one, merging, and the city and plans it shows. Made-up people.
import test from 'node:test';
import assert from 'node:assert/strict';
import { CATALOG, runCommand, setWorld, viewStory } from '@cn2/application';
import { buildApp } from '../src/app.ts';
import { hashPassword } from '../src/auth.ts';
import { testContext } from '@cn2/testkit';
import { id, op, setup } from './play.ts';

test('P09.3 routes: a world is its owner\'s alone, the story joins, is shown, and leaves; plans are the owner\'s', async () => {
    const e = setup({}), hash = await hashPassword('a long password');
    const people = ['Casey', 'Drew'].map(name => ({ id: id(), name, passwordHash: hash, authEpoch: 1, disabled: false, createdAt: '2026-06-01T09:00:00.000Z' }));
    for (const x of people) e.store.accounts.create(x);
    let woke = 0;
    const app = buildApp({ build: 'test', storage: e.store, logLevel: 'silent', ports: e.p, onCommitted: () => { woke++; } });
    const as = async (name: string) => {
        const r = await app.inject({ method: 'POST', url: '/api/v2/sessions', payload: { name, password: 'a long password' } }), headers = { cookie: String(r.headers['set-cookie']).split(';')[0]!, 'x-cn2-csrf': r.json().csrf as string };
        return async (method: 'GET' | 'PUT' | 'POST', url: string, payload?: object) => { const x = await app.inject({ method, url: `/api/v2${url}`, headers, ...(payload ? { payload } : {}) }); return { status: x.statusCode, body: x.body ? x.json() : null }; };
    };
    const casey = await as('Casey'), drew = await as('Drew'), out = await app.inject({ method: 'GET', url: '/api/v2/worlds' });
    assert.equal(out.statusCode, 401);
    assert.equal((await casey('POST', '/worlds', { name: '  ' })).status, 400);
    const w = await casey('POST', '/worlds', { name: 'Tidewater' }); assert.equal(w.status, 201);
    assert.deepEqual((await casey('GET', '/worlds')).body.worlds.map((x: { name: string }) => x.name), ['Tidewater']); assert.deepEqual((await drew('GET', '/worlds')).body, { worlds: [] });
    const story = (await casey('POST', '/stories', { title: 'Pier' })).body.id as string, at = `/stories/${story}`;
    const join = { worldId: w.body.id, mode: 'shared', writer: 'Pier' };
    const bare = await casey('PUT', `${at}/world`, join); assert.equal(bare.status, 422); assert.match(bare.body.message, /clock/);
    const cmd = async () => ({ commandId: id(), expectedHead: (await casey('GET', `${at}/view`)).body.head }), have = new Set((await casey('GET', `${at}/view`)).body.modules.installed.map((m: { id: string }) => m.id));
    const latest = [...new Set(CATALOG.modules.map(m => m.id))].map(m => ({ id: m, version: CATALOG.versions(m).at(-1)! })), ctx = testContext(people[0]!.id, e.clock);
    const { changeModules } = await import('@cn2/application');
    for (const [action, modules] of [['update', latest.filter(m => have.has(m.id))], ['install', latest.filter(m => !have.has(m.id))]] as const) for (let i = 0; i < modules.length; i += 60) assert.equal(changeModules(ctx, e.p, story, { ...await cmd(), action, modules: modules.slice(i, i + 60) }, e.publish).kind, 'committed');
    assert.equal(runCommand(ctx, e.p, story, { ...await cmd(), ops: [op('actor.create', { name: 'Ro' }), op('scene.player', { actor: 'Ro' }), op('actor.create', { name: 'Kit' }), op('clock.begin', { at: '2026-03-02T09:00' }), op('city.event', { text: 'A regatta' }), op('goal.set', { who: 'Kit', title: 'see the regatta' })] }, e.publish).kind, 'committed');
    assert.equal((await casey('PUT', `${at}/world`, { ...join, extra: 1 })).status, 400);
    const joined = await casey('PUT', `${at}/world`, { ...join, from: 'start' }); assert.equal(joined.status, 200); assert.equal(joined.body.world.mode, 'shared'); assert.ok(woke > 0);
    const { syncWorlds } = await import('@cn2/application'); await syncWorlds(e.p, e.publish, new AbortController().signal);
    assert.deepEqual((await casey('GET', `/worlds/${w.body.id}`)).body.facts.map((f: { text: string }) => f.text), ['A regatta']);
    assert.deepEqual((await casey('GET', `/worlds/${w.body.id}?rev=0`)).body.facts, []); assert.equal((await casey('GET', `/worlds/${w.body.id}?rev=x`)).status, 400);
    assert.deepEqual((await casey('GET', `${at}/world`)).body.world.own.published.map((f: { text: string }) => f.text), ['A regatta']);
    assert.deepEqual((await casey('GET', `${at}/city`)).body.happened.map((f: { text: string }) => f.text), ['A regatta']);
    const plans = (await casey('GET', `${at}/plans`)).body; assert.deepEqual(plans.people.map((x: { who: string; goals: Array<{ title: string }> }) => [x.who, x.goals[0]!.title]), [['Kit', 'see the regatta']]);
    assert.equal((await casey('GET', `${at}/world/merge`)).status, 422); assert.equal((await casey('POST', `${at}/world/merge`, { expectedHead: 's1', revision: 1 })).status, 422);
    for (const [m, u, b] of [['GET', `/worlds/${w.body.id}`], ['POST', `/worlds/${w.body.id}/pause`, { paused: true }], ['GET', `${at}/world`], ['PUT', `${at}/world`, join], ['POST', `${at}/world/leave`, {}], ['GET', `${at}/world/merge`], ['GET', `${at}/city`], ['GET', `${at}/plans`], ['GET', '/stories/nope/city']] as const) assert.equal((await drew(m, u, b)).status, 404, `${m} ${u}`);
    assert.equal(setWorld(testContext(people[1]!.id, e.clock), e.p, story, { worldId: w.body.id, mode: 'shared', writer: null, from: 'now' }).kind, 'not-found');
    assert.equal((await casey('POST', `/worlds/${w.body.id}/pause`, { paused: true })).body.paused, true); assert.equal((await casey('POST', `${at}/world/leave`, { takeBack: true })).status, 422, 'paused: nothing is written');
    await casey('POST', `/worlds/${w.body.id}/pause`, { paused: false });
    assert.equal((await casey('POST', `${at}/world/leave`, { takeBack: true })).status, 200); assert.deepEqual((await casey('GET', `${at}/world`)).body, { world: null }); assert.deepEqual((await casey('GET', `/worlds/${w.body.id}`)).body.facts, []);
    assert.ok(viewStory(ctx, e.p, story));
    await app.close();
});
