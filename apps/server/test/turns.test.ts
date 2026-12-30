// P03.4: a turn streams a provisional reply and commits once; a reconnecting stream resumes from its last event and
// shows the reply exactly once; duplicates, a busy story, a stale head, other accounts and a server stop are handled.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { FastifyInstance } from 'fastify';
import type { Provider } from '@cn2/application';
import { openStore, portsOf, type Store } from '@cn2/persistence';
import { fakeClock } from '@cn2/testkit';
import { buildApp } from '../src/app.ts';
import { hashPassword } from '../src/auth.ts';

const WORDS = ['One ', 'two ', 'three ', 'four ', 'five.'];
/** A provider that yields one word each time the test calls step(), so the tests choose where a reply is. */
function steppedProvider() {
    let release: (() => void) | null = null;
    const provider: Provider = {
        id: 'mock', kind: 'mock',
        async *stream(_p, signal) {
            for (const w of WORDS) {
                await new Promise<void>((res, rej) => { release = res; signal.addEventListener('abort', () => rej(signal.reason), { once: true }); });
                yield w;
            }
        },
    };
    const step = async (n = 1) => { for (let i = 0; i < n; i++) { while (!release) await new Promise(r => setTimeout(r, 1)); const r = release; release = null; r(); await new Promise(r => setTimeout(r, 5)); } };
    return { provider, step };
}
type W = { app: FastifyInstance; store: Store; file: string; base: string; step: (n?: number) => Promise<void> };
async function world(file = join(mkdtempSync(join(tmpdir(), 'cn2-turn-')), 'continuum.sqlite'), seed = true): Promise<W> {
    const store = openStore(file);
    const clock = fakeClock('2026-06-01T09:00:00.000Z');
    store.migrate(clock.now());
    if (seed) for (const [id, name] of [['00000000-0000-4000-8000-0000000000a1', 'Alex'], ['00000000-0000-4000-8000-0000000000b1', 'Blair']] as const) {
        store.accounts.create({ id, name, passwordHash: await hashPassword(`${name} long password`), authEpoch: 1, disabled: false, createdAt: clock.now().toISOString() });
    }
    const { provider, step } = steppedProvider();
    const app = buildApp({ build: 't', storage: store, logLevel: 'silent', providers: [provider], heartbeatSeconds: 60, ports: portsOf(store, { next: () => crypto.randomUUID() }, clock) });
    const base = await app.listen({ host: '127.0.0.1', port: 0 });
    return { app, store, file, base, step };
}
type S = { cookie: string; csrf: string };
async function signIn(w: W, name: string): Promise<S> {
    const r = await fetch(`${w.base}/api/v2/sessions`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name, password: `${name} long password` }) });
    return { cookie: r.headers.get('set-cookie')!.split(';')[0]!, csrf: (await r.json() as { csrf: string }).csrf };
}
const api = async (w: W, s: S, method: string, path: string, body?: object) => {
    const r = await fetch(`${w.base}/api/v2${path}`, { method, headers: { cookie: s.cookie, 'x-cn2-csrf': s.csrf, ...(body ? { 'content-type': 'application/json' } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) });
    return { status: r.status, body: await r.json() as any };
};
type Ev = { id: number; type: string; data: any };
/** Heads on a story's current branch: `s<n>@<branch>` (ce9ebc9 audit A01). */
async function headsOf(w: W, s: S, storyId: string) {
    const branch = (await api(w, s, 'GET', `/stories/${storyId}/view`)).body.branch.id as string;
    return (n: number) => `s${n}@${branch}`;
}
/** Reads an event stream until `until` says stop or the stream ends. */
async function listen(w: W, s: S, storyId: string, after: number, until: (evs: Ev[]) => boolean, onOpen?: () => Promise<void>): Promise<Ev[]> {
    const ac = new AbortController();
    const r = await fetch(`${w.base}/api/v2/stories/${storyId}/events`, { headers: { cookie: s.cookie, 'last-event-id': String(after) }, signal: ac.signal });
    assert.equal(r.status, 200);
    const evs: Ev[] = [];
    const reader = r.body!.pipeThrough(new TextDecoderStream()).getReader();
    let buf = '';
    const opened = onOpen?.();
    try {
        while (!until(evs)) {
            const { value, done } = await reader.read();
            if (done) break;
            buf += value;
            for (let i; (i = buf.indexOf('\n\n')) >= 0;) {
                const block = buf.slice(0, i); buf = buf.slice(i + 2);
                const f = Object.fromEntries(block.split('\n').filter(l => /^(id|event|data):/.test(l)).map(l => [l.slice(0, l.indexOf(':')), l.slice(l.indexOf(':') + 1).trim()]));
                if (f['event']) evs.push({ id: Number(f['id']), type: f['event'], data: JSON.parse(f['data']!) });
            }
        }
    } finally { ac.abort(); await opened; }
    return evs;
}
const text = (evs: Ev[]) => evs.filter(e => e.type === 'token').map(e => e.data.text).join('');

test('a turn streams provisional words, then commits the player line and the reply together, once', async () => {
    const w = await world();
    const alex = await signIn(w, 'Alex');
    const story = (await api(w, alex, 'POST', '/stories', { title: 'Harbor' })).body;
    const at = await headsOf(w, alex, story.id);
    const view0 = (await api(w, alex, 'GET', `/stories/${story.id}/view`)).body;
    assert.deepEqual([view0.head, view0.messages, view0.attempt], [at(0), [], null]);
    const commandId = crypto.randomUUID();
    const evs = await listen(w, alex, story.id, view0.lastEventId, e => e.some(x => x.type === 'committed'), async () => {
        const sent = await api(w, alex, 'POST', `/stories/${story.id}/turns`, { commandId, expectedHead: at(0), text: 'I take the mug.' });
        assert.equal(sent.status, 202);
        await w.step(2);
        const mid = (await api(w, alex, 'GET', `/stories/${story.id}/view`)).body;
        assert.deepEqual([mid.head, mid.messages.length, mid.attempt.text, mid.attempt.playerText], [at(0), 0, 'One two ', 'I take the mug.'], 'provisional: nothing committed while it streams');
        await w.step(3);
    });
    assert.deepEqual(evs.map(e => e.type), ['started', 'token', 'token', 'token', 'token', 'token', 'committed']);
    assert.equal(text(evs), WORDS.join(''));
    const view = (await api(w, alex, 'GET', `/stories/${story.id}/view`)).body;
    assert.deepEqual([view.head, view.attempt, view.messages.map((m: any) => [m.role, m.text])], [at(1), null, [['player', 'I take the mug.'], ['reply', WORDS.join('')]]]);
    await w.app.close(); w.store.close();
});

test('reconnecting from the last event seen shows the rest of the reply exactly once; after the commit, only the commit', async () => {
    const w = await world();
    const alex = await signIn(w, 'Alex');
    const story = (await api(w, alex, 'POST', '/stories', { title: 'Harbor' })).body;
    const at = await headsOf(w, alex, story.id);
    let first: Ev[] = [];
    first = await listen(w, alex, story.id, 0, e => e.filter(x => x.type === 'token').length === 2, async () => {
        await api(w, alex, 'POST', `/stories/${story.id}/turns`, { commandId: crypto.randomUUID(), expectedHead: at(0), text: 'Go.' });
        await w.step(2);
    }); // the connection drops here, two words in
    const last = first.at(-1)!.id;
    await w.step(1); // a word arrives while disconnected
    const second = await listen(w, alex, story.id, last, e => e.some(x => x.type === 'committed'), async () => { await w.step(2); });
    assert.equal(text(first) + text(second), WORDS.join(''), 'every word once, in order');
    assert.ok(second.every(e => e.id > last));
    assert.equal(new Set([...first, ...second].map(e => e.id)).size, first.length + second.length, 'no event delivered twice');
    // After the commit the attempt's word events are gone; a tab that saw only the first words gets the committed reply.
    const late = await listen(w, alex, story.id, last, e => e.some(x => x.type === 'committed'));
    assert.deepEqual(late.map(e => e.type), ['committed']);
    assert.equal(late[0]!.data.messages[1].text, WORDS.join(''));
    await w.app.close(); w.store.close();
});

test('a repeated command returns the same attempt; a second command while a reply runs is busy; a stale head is refused', async () => {
    const w = await world();
    const alex = await signIn(w, 'Alex');
    const story = (await api(w, alex, 'POST', '/stories', { title: 'Harbor' })).body;
    const at = await headsOf(w, alex, story.id);
    const commandId = crypto.randomUUID();
    const a = await api(w, alex, 'POST', `/stories/${story.id}/turns`, { commandId, expectedHead: at(0), text: 'Go.' });
    const again = await api(w, alex, 'POST', `/stories/${story.id}/turns`, { commandId, expectedHead: at(0), text: 'Go.' });
    assert.deepEqual([again.status, again.body.attemptId, again.body.duplicate], [202, a.body.attemptId, true]);
    const busy = await api(w, alex, 'POST', `/stories/${story.id}/turns`, { commandId: crypto.randomUUID(), expectedHead: at(0), text: 'Again.' });
    assert.deepEqual([busy.status, busy.body.code, busy.body.attemptId], [409, 'busy', a.body.attemptId]);
    await w.step(5);
    await new Promise(r => setTimeout(r, 20));
    const stale = await api(w, alex, 'POST', `/stories/${story.id}/turns`, { commandId: crypto.randomUUID(), expectedHead: at(0), text: 'Late.' });
    assert.deepEqual([stale.status, stale.body.code, stale.body.head], [412, 'stale', at(1)]);
    const db = new DatabaseSync(w.file);
    assert.equal((db.prepare('SELECT COUNT(*) AS n FROM attempts').get() as { n: number }).n, 1);
    db.close();
    await w.app.close(); w.store.close();
});

test('another account can neither follow nor write to the story; a viewer can follow but not write', async () => {
    const w = await world();
    const alex = await signIn(w, 'Alex'), blair = await signIn(w, 'Blair');
    const story = (await api(w, alex, 'POST', '/stories', { title: 'Harbor' })).body;
    const at = await headsOf(w, alex, story.id);
    assert.equal((await fetch(`${w.base}/api/v2/stories/${story.id}/events`, { headers: { cookie: blair.cookie } })).status, 404);
    assert.equal((await api(w, blair, 'GET', `/stories/${story.id}/view`)).status, 404);
    assert.equal((await api(w, blair, 'POST', `/stories/${story.id}/turns`, { commandId: crypto.randomUUID(), expectedHead: at(0), text: 'Hi' })).status, 404);
    const db = new DatabaseSync(w.file);
    db.prepare("INSERT INTO story_members (story_id, account_id, role) VALUES (?, '00000000-0000-4000-8000-0000000000b1', 'viewer')").run(story.id);
    db.close();
    assert.equal((await api(w, blair, 'GET', `/stories/${story.id}/view`)).status, 200);
    const refused = await api(w, blair, 'POST', `/stories/${story.id}/turns`, { commandId: crypto.randomUUID(), expectedHead: at(0), text: 'Hi' });
    assert.deepEqual([refused.status, refused.body.code], [422, 'refused']);
    await w.app.close(); w.store.close();
});

test('a server stopped mid-reply discards the attempt on its next start and hands the player\'s text back', async () => {
    const w = await world();
    const alex = await signIn(w, 'Alex');
    const story = (await api(w, alex, 'POST', '/stories', { title: 'Harbor' })).body;
    const at = await headsOf(w, alex, story.id);
    await api(w, alex, 'POST', `/stories/${story.id}/turns`, { commandId: crypto.randomUUID(), expectedHead: at(0), text: 'Keep this text.' });
    await w.step(2);
    const crashed = new DatabaseSync(w.file); // a crash: the attempt is still planned on disk
    assert.equal((crashed.prepare("SELECT status FROM attempts").get() as { status: string }).status, 'planned');
    crashed.close();
    w.store.close(); // no clean shutdown: the app's abort never ran against this store
    const again = await world(w.file, false);
    const alex2 = await signIn(again, 'Alex');
    const view = (await api(again, alex2, 'GET', `/stories/${story.id}/view`)).body;
    assert.deepEqual([view.head, view.messages, view.attempt], [at(0), [], null]);
    const evs = await listen(again, alex2, story.id, 0, e => e.some(x => x.type === 'discarded'));
    const d = evs.find(e => e.type === 'discarded')!;
    assert.deepEqual([d.data.reason, d.data.playerText], ['interrupted', 'Keep this text.']);
    assert.equal(evs.filter(e => e.type === 'token').length, 0, 'the discarded attempt\'s words are gone');
    const next = await api(again, alex2, 'POST', `/stories/${story.id}/turns`, { commandId: crypto.randomUUID(), expectedHead: at(0), text: 'Keep this text.' });
    assert.equal(next.status, 202, 'the story is free again');
    await again.app.close(); again.store.close();
    await w.app.close(); // the crashed server's own cancel finds its storage closed and logs it, without throwing
});

test('shutdown ends every open story stream without waiting for clients or the next heartbeat', async () => {
    const w = await world();
    const alex = await signIn(w, 'Alex');
    const story = (await api(w, alex, 'POST', '/stories', { title: 'Harbor' })).body;
    const signal = AbortSignal.timeout(5000);
    const connect = async () => {
        const r = await fetch(`${w.base}/api/v2/stories/${story.id}/events`, { headers: { cookie: alex.cookie }, signal });
        assert.equal(r.status, 200);
        const reader = r.body!.getReader();
        assert.match(new TextDecoder().decode((await reader.read()).value), /retry: 1000/);
        return reader;
    };
    try {
        const [left, first, second] = await Promise.all([connect(), connect(), connect()]);
        await left.cancel();
        await Promise.all([w.app.close(), ...[first, second].map(async reader => {
            while (!(await reader.read()).done) { /* drain any queued events to normal EOF */ }
        })]);
        assert.equal(signal.aborted, false);
    } finally { await w.app.close(); w.store.close(); }
});

test('a clean stop records a running reply as interrupted before storage closes', async () => {
    const w = await world();
    const alex = await signIn(w, 'Alex');
    const story = (await api(w, alex, 'POST', '/stories', { title: 'Harbor' })).body;
    const at = await headsOf(w, alex, story.id);
    await api(w, alex, 'POST', `/stories/${story.id}/turns`, { commandId: crypto.randomUUID(), expectedHead: at(0), text: 'Go.' });
    await w.step(1);
    const stream = await fetch(`${w.base}/api/v2/stories/${story.id}/events`, {
        headers: { cookie: alex.cookie }, signal: AbortSignal.timeout(5000),
    });
    assert.equal(stream.status, 200);
    await w.app.close();
    assert.match(await stream.text(), /event: token/);
    w.store.close();
    const db = new DatabaseSync(w.file);
    assert.deepEqual({ ...db.prepare('SELECT status, reason FROM attempts').get() }, { status: 'discarded', reason: 'interrupted' });
    db.close();
});
