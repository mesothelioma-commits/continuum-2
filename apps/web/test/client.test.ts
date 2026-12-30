// The page's protocol client without a browser (P10.1-1, docs/UX-INTEGRATION.md): a turn or a draft is never lost,
// repeated, put on another branch or shown to another account. The server here is scripted, so an answer can be held
// back, lost or put out of order; the browser tests (story.spec.ts) use the real one.
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createStoryClient, type StoryClient } from '../src/protocol/story.ts';

const A = randomUUID(), B = randomUUID(), STORY = randomUUID(), MAIN = randomUUID(), FORK = randomUUID();
const tick = (ms = 0) => new Promise<void>(r => setTimeout(r, ms));
async function until(what: () => unknown, why: string) { for (let i = 0; i < 300; i++) { if (what()) return; await tick(10); } assert.fail(`never happened: ${why}`); }

class Store {
    m = new Map<string, string>();
    full = false;
    get length() { return this.m.size; }
    key(i: number) { return [...this.m.keys()][i] ?? null; }
    getItem(k: string) { return this.m.get(k) ?? null; }
    setItem(k: string, v: string) { if (this.full) throw new DOMException('full', 'QuotaExceededError'); this.m.set(k, String(v)); }
    removeItem(k: string) { this.m.delete(k); }
    clear() { this.m.clear(); }
}
class Stream {
    static all: Stream[] = [];
    static CONNECTING = 0; static OPEN = 1; static CLOSED = 2;
    readyState = 1;
    onopen: (() => void) | null = null;
    onerror: (() => void) | null = null;
    on = new Map<string, (e: MessageEvent) => void>();
    url: string;
    constructor(url: string) { this.url = url; Stream.all.push(this); queueMicrotask(() => this.onopen?.()); }
    addEventListener(t: string, f: (e: MessageEvent) => void) { this.on.set(t, f); }
    close() { this.readyState = 2; }
    /** Delivers even after close: a callback already on its way. */
    say(id: number, type: string, data: unknown) { this.on.get(type)?.({ lastEventId: String(id), data: JSON.stringify(data) } as MessageEvent); }
}
const stream = () => Stream.all.at(-1)!;

type Reply = { status: number; body: unknown };
type Sent = { commandId: string; expectedHead: string; text: string };
const LOST = Symbol('lost');
let store: Store, branch: string, seq: number, lines: Array<{ id: string; role: 'player' | 'reply'; text: string; seq: number }>, attempt: unknown, posts: Sent[], asked: string[];
let onTurn: (b: Sent) => Promise<Reply | typeof LOST> | Reply | typeof LOST;
let onAsk: (id: string) => Reply | typeof LOST;
/** Every other change: what was asked, and the answer. */
let changes: Array<{ path: string; body: Record<string, unknown> }>, onChange: (path: string, b: Record<string, unknown>) => Reply | typeof LOST;
let onView: () => Promise<Reply | typeof LOST> | Reply | typeof LOST;

const error = (status: number, code: string, message = 'No.', extra = {}): Reply => ({ status, body: { code, message, traceId: 't', retryable: false, ...extra } });
const receipt = (status = 'running') => ({ status: 202, body: { attemptId: randomUUID(), duplicate: false, status, reason: null } });
const view = (role = 'owner'): Reply => ({ status: 200, body: {
    story: { id: STORY, title: 'Harbor', role, createdAt: '2026-01-01T00:00:00.000Z' }, branch: { id: branch, parentId: null, forkSeq: null, head: `s${seq}@${branch}` }, head: `s${seq}@${branch}`,
    world: { minute: 0, entities: [], places: [] }, modules: { installed: [], dormant: [], canRollBack: false }, messages: lines, attempt, lastEventId: 0,
} });
const open: StoryClient[] = [];
async function start(account = A, live = true) {
    const c = createStoryClient(STORY, account);
    open.push(c); c.start();
    if (live) await until(() => c.get().status === 'live', 'the story loads');
    return c;
}
/** The stream tells the page its turn began, and later that it is saved. */
const began = (id: number, commandId: string, playerText: string) => { const attemptId = randomUUID(); stream().say(id, 'started', { attemptId, commandId, playerText, head: `s${seq}@${branch}` }); return attemptId; };
const saved = (id: number, attemptId: string, text: string) => {
    seq += 2;
    const messages = [{ id: randomUUID(), role: 'player' as const, text, seq: seq - 1 }, { id: randomUUID(), role: 'reply' as const, text: 'Fine.', seq }];
    lines = [...lines, ...messages];
    stream().say(id, 'committed', { attemptId, head: `s${seq}@${branch}`, messages });
};

beforeEach(() => {
    for (const c of open.splice(0)) c.close();
    Stream.all = []; store = new Store(); branch = MAIN; seq = 0; lines = []; attempt = null; posts = []; asked = []; changes = []; onChange = () => error(404, 'not-found');
    onTurn = () => receipt(); onAsk = () => error(404, 'not-found'); onView = () => view();
    Object.assign(globalThis, {
        localStorage: store, EventSource: Stream,
        fetch: async (url: string, init: { method: string; body?: string }) => {
            const path = url.replace(`/api/v2/stories/${STORY}`, '');
            let r: Reply | typeof LOST;
            if (path.startsWith('/view')) r = await onView();
            else if (path === '/turns') { const b = JSON.parse(init.body!) as Sent; posts.push(b); r = await onTurn(b); }
            else if (path.startsWith('/turns/') && init.method === 'GET') { asked.push(path.slice(7)); r = onAsk(path.slice(7)); }
            else if (init.method === 'POST') { const b = JSON.parse(init.body!) as Record<string, unknown>; changes.push({ path, body: b }); r = onChange(path, b); }
            else r = error(404, 'not-found');
            if (r === LOST) throw new TypeError('network');
            return new Response(JSON.stringify(r.body), { status: r.status, headers: { 'content-type': 'application/json' } });
        },
    });
});

test('INT-02: what is typed while a turn is on its way stays, whichever answer comes first', async () => {
    const c = await start();
    let answer!: (r: Reply) => void;
    onTurn = () => new Promise<Reply>(r => { answer = r; });
    c.setDraft('First.');
    const sending = c.send();
    await until(() => posts.length === 1, 'the turn is posted');
    assert.equal(c.get().draft, '', 'the box is free for the next one');
    c.setDraft('Second.');
    const at = began(1, posts[0]!.commandId, 'First.');
    saved(2, at, 'First.');
    answer(receipt('committed'));
    await sending;
    assert.equal(c.get().draft, 'Second.');
    assert.equal(c.get().messages.filter(m => m.text === 'First.').length, 1);
    assert.equal(c.get().sent, null, 'nothing is left waiting');
    c.close();
    assert.equal((await start()).get().draft, 'Second.', 'and after a reload');
    assert.equal(posts.length, 1);
});

test('a turn is sent exactly as typed, and refused text comes back exactly', async () => {
    const c = await start(), text = '  "Wait,"\n\n*Robin turns.*  \n';
    onTurn = () => error(422, 'refused', 'Not now.');
    c.setDraft(text);
    await c.send();
    assert.equal(posts[0]!.text, text);
    assert.equal(c.get().draft, text);
    assert.match(c.get().notice!, /^Not now\. Your text is back/);
});

test('refused text never replaces what was typed since: both are kept', async () => {
    const c = await start();
    let answer!: (r: Reply) => void;
    onTurn = () => new Promise<Reply>(r => { answer = r; });
    c.setDraft('First.');
    const sending = c.send();
    await until(() => posts.length === 1, 'the turn is posted');
    c.setDraft('Second.');
    answer(error(422, 'refused'));
    await sending;
    assert.equal(c.get().draft, 'Second.');
    assert.equal(c.get().spare?.text, 'First.');
    c.close();
    const again = await start();
    assert.equal(again.get().spare?.text, 'First.', 'still there after a reload');
    again.takeSpare();
    assert.equal(again.get().draft, 'First.\n\nSecond.');
    assert.equal(again.get().spare, null);
});

test('INT-03: the answer is lost after the server took the turn: asked about, never sent twice', async () => {
    const c = await start();
    onTurn = () => LOST;
    onAsk = () => {
        seq = 2; lines = [{ id: randomUUID(), role: 'player', text: 'Once.', seq: 1 }, { id: randomUUID(), role: 'reply', text: 'Fine.', seq: 2 }];
        return { status: 200, body: { attemptId: randomUUID(), status: 'committed', reason: null, playerText: 'Once.', text: '', message: null } };
    };
    c.setDraft('Once.');
    await c.send();
    await until(() => c.get().sent === null && c.get().messages.length === 2, 'the page learns it was saved');
    assert.equal(posts.length, 1);
    assert.equal(asked[0], posts[0]!.commandId);
    assert.equal(c.get().draft, '');
});

test('a turn the server never got comes back, and the same words go out under the same id', async () => {
    const c = await start();
    onTurn = () => LOST;
    c.setDraft('Hello.');
    await c.send();
    await until(() => c.get().draft === 'Hello.', 'the text comes back');
    onTurn = () => receipt();
    await c.send();
    assert.deepEqual(posts[1], posts[0], 'the frozen request, unchanged');
});

test('changed words are a new turn with a new id', async () => {
    const c = await start();
    onTurn = () => LOST;
    c.setDraft('Hello.');
    await c.send();
    await until(() => c.get().draft === 'Hello.', 'the text comes back');
    onTurn = () => receipt();
    c.setDraft('Hello there.');
    await c.send();
    assert.notEqual(posts[1]!.commandId, posts[0]!.commandId);
});

test('while it is not known what became of a turn, no second one goes out', async () => {
    const c = await start();
    onTurn = () => LOST; onAsk = () => LOST;
    c.setDraft('One.');
    await c.send();
    c.setDraft('Two.');
    await c.send();
    assert.equal(posts.length, 1);
    assert.equal(c.get().sent?.unsure, true);
    assert.equal(c.get().draft, 'Two.');
});

test('an out of date page reads the story again before the text may go', async () => {
    const c = await start();
    onTurn = () => { seq = 4; lines = [{ id: randomUUID(), role: 'reply', text: 'Something else happened.', seq: 4 }]; return error(412, 'stale', 'Old.', { head: `s4@${branch}` }); };
    c.setDraft('Mine.');
    await c.send();
    assert.equal(c.get().draft, 'Mine.');
    await until(() => c.get().messages.length === 1, 'the newer line is on the page');
    onTurn = () => receipt();
    await c.send();
    assert.equal(posts[1]!.expectedHead, `s4@${branch}`);
    assert.notEqual(posts[1]!.commandId, posts[0]!.commandId);
});

test('INT-01: a draft and a sent turn belong to one account', async () => {
    const a = await start(A);
    a.setDraft('Only mine.');
    a.close();
    const b = await start(B);
    assert.equal(b.get().draft, '');
    b.setDraft('B writes.');
    b.close();
    assert.equal((await start(A)).get().draft, 'Only mine.');
});

test('INT-01: a page that was closed stays silent whatever still arrives', async () => {
    let answer!: (r: Reply) => void;
    onView = () => new Promise<Reply>(r => { answer = r; });
    const c = createStoryClient(STORY, A);
    const seen: string[] = [];
    c.subscribe(s => seen.push(s.status));
    c.start();
    await until(() => answer, 'the view is asked for');
    c.close();
    const n = seen.length;
    answer(view());
    await tick(20);
    assert.equal(seen.length, n);
    assert.equal(Stream.all.length, 0, 'no stream is opened for it');
    assert.equal(c.get().story, null);

    onView = () => view();
    const d = await start(), old = stream();
    d.close();
    old.say(1, 'started', { attemptId: randomUUID(), commandId: randomUUID(), playerText: 'secret', head: `s0@${MAIN}` });
    assert.equal(d.get().pending, null);
});

test('a draft stays with its branch, and is offered when the story moves to another', async () => {
    const c = await start();
    c.setDraft('For the first branch.');
    branch = FORK;
    stream().say(1, 'changed', { branchId: FORK, head: `s0@${FORK}` });
    await until(() => c.get().branch === FORK, 'the page follows');
    assert.equal(c.get().draft, '');
    assert.equal(c.get().spare?.text, 'For the first branch.');
    c.dropSpare();
    branch = MAIN;
    stream().say(2, 'changed', { branchId: MAIN, head: `s0@${MAIN}` });
    await until(() => c.get().branch === MAIN, 'and back');
    assert.equal(c.get().draft, 'For the first branch.');
});

test('11-T10: a full device is said, the text stays on the page, and the turn still goes', async () => {
    const c = await start();
    store.full = true;
    c.setDraft('No room.');
    assert.equal(c.get().draft, 'No room.');
    assert.equal(c.get().kept, false);
    await c.send();
    assert.equal(posts[0]!.text, 'No room.');
    store.full = false;
    c.setDraft('Room again.');
    assert.equal(c.get().kept, true);
});

test('INT-05: a repeated event is applied once, and an older view never replaces a newer one', async () => {
    const c = await start(), at = began(1, randomUUID(), 'Hi.');
    stream().say(2, 'token', { attemptId: at, text: 'One ' });
    stream().say(2, 'token', { attemptId: at, text: 'One ' });
    assert.equal(c.get().pending?.text, 'One ');
    const held: Array<(r: Reply) => void> = [];
    onView = () => new Promise<Reply>(r => held.push(r));
    const old = view();
    stream().say(3, 'changed', { branchId: MAIN, head: 's1@x' });
    await until(() => held.length === 1, 'first read');
    seq = 6;
    c.reload();
    await until(() => held.length === 2, 'second read');
    held[1]!(view()); await tick(20);
    held[0]!(old); await tick(20);
    assert.equal(c.get().head, `s6@${MAIN}`);
});

test('a stream the browser gave up on is opened again', async () => {
    const c = await start(), n = Stream.all.length;
    stream().readyState = 2;
    stream().onerror!();
    assert.equal(c.get().status, 'offline');
    await until(() => Stream.all.length > n && c.get().status === 'live', 'it reconnects');
});

test('an ended session keeps the draft and says so, not "story not found"', async () => {
    const c = await start();
    c.setDraft('Unsent.');
    onTurn = () => error(401, 'unauthenticated');
    await c.send();
    assert.equal(c.get().status, 'signed-out');
    c.close();
    assert.equal((await start()).get().draft, 'Unsent.');
});

const around = (minute: number, reviews: number | null = null): Reply => { const v = view(); return { status: 200, body: { ...(v.body as object), world: { minute, entities: [], places: [] }, reviews } }; };

test('after a reply, time, place and people are read again, without a new stream or a change to the lines', async () => {
    const c = await start(), streams = Stream.all.length;
    c.setDraft('We wait.'); await c.send();
    onView = () => around(60);
    saved(2, began(1, posts[0]!.commandId, 'We wait.'), 'We wait.');
    await until(() => c.get().world.minute === 60, 'the page shows the new time');
    assert.equal(Stream.all.length, streams); assert.equal(c.get().messages.length, 2); assert.equal(c.get().status, 'live'); assert.equal(c.get().saved, true);
});

test('told that something else changed, the page looks again; an answer that comes too late does not win; a closed page takes none', async () => {
    const c = await start(), head = c.get().head, held: Array<(r: Reply) => void> = [];
    onView = () => new Promise<Reply>(r => { held.push(r); });
    stream().say(1, 'changed', { branchId: MAIN, head });
    await tick(20);
    assert.equal(held.length, 0, 'the same head and nothing said: nothing to read');
    stream().say(2, 'changed', { branchId: MAIN, head, refresh: true });
    stream().say(3, 'changed', { branchId: MAIN, head, refresh: true });
    await until(() => held.length === 2, 'both are asked');
    held[1]!(around(0, 2)); await until(() => c.get().reviews === 2, 'the newer answer shows');
    held[0]!(around(0, 1)); await tick(20);
    assert.equal(c.get().reviews, 2);
    stream().say(4, 'changed', { branchId: MAIN, head, refresh: true });
    await until(() => held.length === 3, 'asked');
    c.close(); held[2]!(around(0, 5)); await tick(20);
    assert.equal(c.get().reviews, 2);
});

/** A server with so many lines, answering for the part asked for, as the real one does. */
function longServer(count: number) {
    lines = Array.from({ length: count }, (_, i) => ({ id: randomUUID(), role: i % 2 ? 'reply' as const : 'player' as const, text: `Line ${i}`, seq: 1 + Math.floor(i / 2) }));
    seq = Math.floor(count / 2);
    const asks: string[] = [], real = globalThis.fetch;
    globalThis.fetch = (async (url: string, init: RequestInit) => {
        const u = new URL(url, 'http://x'), q = Object.fromEntries(u.searchParams), n = Number(q['lines']);
        if (!/\/(view|lines)$/.test(u.pathname)) return real(url, init);
        if (q['lines'] !== '1') asks.push(u.pathname.split('/').at(-1) + u.search);
        const at = lines.findIndex(l => l.id === (q['from'] ?? q['around'] ?? q['before'] ?? q['after'])), newest = Math.max(0, lines.length - n);
        const start = at < 0 ? newest : q['from'] ? at : q['around'] ? Math.max(0, Math.min(newest, at - Math.floor(n / 2))) : q['before'] ? Math.max(0, at - n) : at + 1, end = q['before'] && at >= 0 ? at : Math.min(lines.length, start + n);
        const page = { messages: lines.slice(start, end), earlier: start, later: lines.length - end };
        return new Response(JSON.stringify(u.pathname.endsWith('/lines') ? { head: `s${seq}@${branch}`, ...page } : { ...(view().body as object), ...page }), { status: 200 });
    }) as typeof fetch;
    return { asks, now: (c: StoryClient) => c.get().messages.map(m => Number(m.text.slice(5))) };
}
const run = (a: number, b: number) => Array.from({ length: b - a }, (_, i) => a + i);

test('a long story opens at its end and is paged both ways; what is far away is let go; the counts always add up', async () => {
    const srv = longServer(1000), c = await start();
    assert.deepEqual(srv.now(c), run(940, 1000));
    c.keepPlace({ id: lines[945]!.id, part: 0 });
    for (let i = 0; i < 6; i++) { await c.page('before'); const s = c.get(); assert.equal(s.earlier + s.messages.length + s.later, 1000); }
    assert.deepEqual(srv.now(c), run(580, 880), 'no more than is kept');
    await c.page('after');
    assert.deepEqual(srv.now(c), run(640, 940));
    // A reply arrives while the end is not on the page: counted, not shown out of place.
    saved(5, began(4, randomUUID(), 'x'), 'x');
    assert.deepEqual(srv.now(c), run(640, 940)); assert.equal(c.get().later, 62);
    await c.latest();
    assert.equal(c.get().later, 0); assert.equal(c.get().messages.at(-1)!.text, 'Fine.');
});

test('the story changed while someone reads further back: they keep the same part; two pages at once are one', async () => {
    const srv = longServer(400), c = await start();
    c.keepPlace({ id: lines[350]!.id, part: 0.5 });
    await Promise.all([c.page('before'), c.page('before')]);
    assert.deepEqual(srv.now(c), run(280, 400)); assert.equal(srv.asks.filter(a => a.startsWith('lines')).length, 1);
    lines[300] = { ...lines[300]!, text: 'Line 9999' }; seq++;
    stream().say(9, 'changed', { branchId: MAIN, head: `s${seq}@${branch}` });
    await until(() => srv.now(c).includes(9999), 'the edit shows');
    assert.equal(srv.now(c)[0], 280); assert.equal(c.get().messages.length, 120); assert.equal(c.get().later, 0);
});

test('the reading place is kept for the next visit, for this account alone, and forgotten at the end of the story', async () => {
    const srv = longServer(1000), c = await start();
    c.keepPlace({ id: lines[200]!.id, part: 0.25 }); c.close();
    const open2 = async (account: string) => { const d = createStoryClient(STORY, account); open.push(d); d.start(true); await until(() => d.get().status === 'live', 'open'); return d; };
    const d = await open2(A);
    assert.deepEqual(d.get().at, { id: lines[200]!.id, part: 0.25 }); assert.deepEqual(srv.now(d), run(170, 230));
    d.close();
    assert.equal((await open2(B)).get().at, null);
    const gone = lines[200]!.id; lines = lines.filter(l => l.id !== gone);
    const e = await open2(A);
    assert.equal(e.get().at, null); assert.equal(e.get().later, 0, 'the line is gone: the end of the story');
    e.keepPlace(null); e.close();
    assert.equal((await open2(A)).get().at, null);
});

// ---- P10.2-1: other replies, branches, stopping and keeping ----
const two = (n = 1) => { seq = n; lines = [{ id: randomUUID(), role: 'player', text: 'Hello.', seq: n }, { id: randomUUID(), role: 'reply', text: 'Fine.', seq: n }]; };
const made = () => ({ status: 200, body: { head: `s${seq}@${branch}`, duplicate: false } });

test('another reply that does not come: the page is back on the branch it was asked from, with its draft, and says so once', async () => {
    two(); const c = await start(), reply = lines[1]!.id;
    c.setDraft('Next.');
    onChange = () => receipt();
    onView = () => { attempt = branch === FORK ? { attemptId: randomUUID(), commandId: changes[0]!.body['commandId'], playerText: 'Hello.', text: '' } : null; return view(); };
    const was = lines, asking = c.again(reply);
    branch = FORK; seq = 0; lines = [];
    await asking;
    assert.equal(changes[0]!.path, `/lines/${reply}/again`); assert.equal(changes[0]!.body['expectedHead'], `s1@${MAIN}`);
    await until(() => c.get().branch === FORK && c.get().pending, 'the reply is being written'); assert.equal(c.get().draft, ''); assert.equal(c.get().spare?.text, 'Next.');
    branch = MAIN; seq = 1; lines = was;
    stream().say(9, 'discarded', { attemptId: c.get().pending!.attemptId, commandId: changes[0]!.body['commandId'], playerText: 'Hello.', reason: 'failed', message: 'The AI did not answer.', head: `s1@${MAIN}` });
    await until(() => c.get().branch === MAIN && c.get().notice, 'back where it was');
    assert.equal(c.get().notice, 'The AI did not answer. The story is as it was.'); assert.equal(c.get().draft, 'Next.', 'not the old words'); assert.equal(c.get().spare, null); assert.equal(c.get().pending, null); assert.equal(c.get().messages.length, 2);
});

test('a turn taken back: its words are in the new branch\'s box and never replace a draft; if it is refused nothing moves', async () => {
    two(); const c = await start(), m = c.get().messages[1]!;
    c.setDraft('Half a thought');
    onChange = () => error(422, 'refused', 'Not now.');
    assert.equal(await c.takeBack(m), null); assert.equal(c.get().draft, 'Half a thought'); assert.equal(c.get().branch, MAIN);
    onChange = () => { branch = FORK; seq = 0; lines = []; return made(); };
    await c.takeBack(m);
    assert.deepEqual([changes[1]!.path, changes[1]!.body['atSeq']], ['/forks', 0]);
    assert.equal(c.get().branch, FORK); assert.equal(c.get().draft, 'Hello.'); assert.equal(c.get().spare?.text, 'Half a thought');
    c.close(); assert.equal((await start()).get().draft, 'Hello.', 'kept on this device');
});

test('new words on a new branch name the head of that branch; a lost answer is asked again with the same id', async () => {
    two(); const c = await start(), m = c.get().messages[1]!; let lost = true;
    onChange = path => { if (path === '/forks') { branch = FORK; return made(); } if (lost) { lost = false; return LOST; } seq = 2; return made(); };
    await c.edit(m, 'Better.', true);
    assert.deepEqual(changes.map(x => x.path), ['/forks', `/lines/${m.id}/revisions`, `/lines/${m.id}/revisions`]);
    assert.equal(changes[1]!.body['expectedHead'], `s1@${FORK}`); assert.deepEqual(changes[2]!.body, changes[1]!.body);
    onChange = () => error(500, 'internal');
    assert.equal(await c.edit(m, 'Again.', true), null); assert.equal(changes.length, 4, 'no new words without their branch');
});

test('Early-T06: a stopped reply is offered with what was written, after a reload too, until the story goes on; kept, its words leave the box', async () => {
    const c = await start(); c.setDraft('Hello.'); await c.send();
    const cmd = posts[0]!.commandId, at = began(1, cmd, 'Hello.');
    const st = { status: 200, body: { attemptId: at, status: 'discarded', reason: 'interrupted', playerText: 'Hello.', text: 'Robin turns and', message: 'Stopped.' } };
    onAsk = () => st;
    stream().say(2, 'discarded', { attemptId: at, commandId: cmd, playerText: 'Hello.', reason: 'interrupted', message: 'Stopped.' });
    await until(() => c.get().stopped, 'it is offered'); assert.equal(c.get().stopped!.text, 'Robin turns and'); assert.equal(c.get().draft, 'Hello.');
    c.close(); const d = await start(); await until(() => d.get().stopped, 'still offered');
    onChange = () => { two(); return made(); };
    await d.keep();
    assert.equal(changes[0]!.path, `/turns/${cmd}/keep`); assert.equal(d.get().draft, ''); assert.equal(d.get().stopped, null); assert.equal(d.get().messages.length, 2);
    // The story went on elsewhere: nothing is offered any more.
    d.close(); store.setItem([...store.m.keys()].find(k => k.includes(':draft:'))?.replace(':draft:', ':stopped:') ?? `cn2.10:stopped:${JSON.stringify([A, STORY, MAIN, 'story'])}`, JSON.stringify({ commandId: cmd, head: `s0@${MAIN}` }));
    const e = await start(); await tick(30); assert.equal(e.get().stopped, null); assert.ok(![...store.m.keys()].some(k => k.includes(':stopped:')));
});

test('11-T15: becoming a viewer leaves the local draft intact and cannot post it', async () => {
    const c = await start();
    c.setDraft('Keep this.');
    onView = () => view('viewer');
    c.reload();
    await until(() => c.get().story?.role === 'viewer', 'viewer projection');
    c.setDraft('Replace it.');
    await c.send();
    assert.equal(posts.length, 0);
    assert.equal(c.get().draft, 'Keep this.');
});

test('11-T15: a full device cannot discard either draft on a failed merge', async () => {
    const c = await start();
    let answer!: (r: Reply) => void;
    onTurn = () => new Promise<Reply>(r => { answer = r; });
    c.setDraft('Before.');
    const sending = c.send();
    await until(() => posts.length === 1, 'pending');
    c.setDraft('After.');
    answer(error(422, 'refused'));
    await sending;
    store.full = true;
    c.takeSpare();
    assert.match(c.get().notice!, /combine/);
    assert.equal(c.get().spare?.text, 'Before.');
    c.close();
    const restored = await start();
    assert.equal(restored.get().draft, 'After.');
    assert.equal(restored.get().spare?.text, 'Before.');
    store.full = false;
    restored.takeSpare();
    assert.equal(restored.get().draft, 'Before.\n\nAfter.');
});

test('a missing source preserves distant pages, the anchor and the draft, even offline', async () => {
    const srv = longServer(500), c = await start(), id = lines[80]!.id;
    c.setDraft('Do not send.');
    await c.goTo(id);
    assert.equal(c.get().source?.status, 'found');
    const before = srv.now(c);
    assert.ok(before.includes(80));
    await c.goTo(randomUUID());
    assert.equal(c.get().source?.status, 'missing');
    assert.deepEqual(srv.now(c), before);
    assert.equal(c.get().at?.id, id);
    stream().readyState = Stream.CONNECTING; stream().onerror?.();
    const count = srv.asks.length;
    await c.goTo(lines[499]!.id);
    assert.equal(c.get().source?.status, 'offline');
    await c.goTo(id);
    assert.equal(c.get().source?.status, 'cached');
    assert.equal(c.get().draft, 'Do not send.');
    assert.equal(srv.asks.length, count);
});

test('a superseded or dismissed source answer cannot interrupt the current visit', async () => {
    const c = await start();
    const first = Promise.withResolvers<Reply>(), last = Promise.withResolvers<Reply>();
    onView = () => first.promise;
    const a = c.goTo(randomUUID());
    onView = () => last.promise;
    const b = c.goTo(randomUUID());
    first.resolve(error(404, 'not-found')); await a;
    assert.equal(c.get().status, 'live');
    assert.equal(c.get().source?.status, 'looking');
    c.dismissSource(); last.resolve(view()); await b;
    assert.equal(c.get().source, null);
    assert.equal(c.get().at, null);
});

test('a changed draft on disk blocks send and a stale merge before the storage event arrives', async () => {
    const c = await start();
    c.setDraft('My words.');
    const key = [...store.m.keys()].find(k => k.includes(':draft:'))!;
    const remote = (text: string) => store.setItem(key, JSON.stringify({ text }));
    remote('A newer draft.');
    c.setCaret(0, 1);
    await c.send();
    assert.equal(posts.length, 0);
    assert.equal(c.get().competing, 'A newer draft.');
    remote('Latest words.');
    c.resolveDraft('both');
    assert.equal(c.get().draft, 'My words.');
    assert.equal(c.get().competing, 'Latest words.');
    store.full = true;
    c.resolveDraft('both');
    assert.equal(c.get().kept, false);
    assert.equal(c.get().competing, 'Latest words.');
    store.full = false;
    c.resolveDraft('both');
    assert.equal(c.get().draft, 'Latest words.\n\nMy words.');
    assert.equal(c.get().competing, null);
    assert.equal(c.get().kept, true);
});

test('an unavailable stopped reply never exposes refused text or replays the turn', async () => {
    const c = await start();
    c.setDraft('At dawn.'); await c.send();
    const commandId = posts[0]!.commandId, attemptId = began(1, commandId, 'At dawn.');
    onAsk = () => LOST;
    stream().say(2, 'discarded', { attemptId, commandId, playerText: 'At dawn.', reason: 'interrupted' });
    await until(() => c.get().recovery?.status === 'failed', 'lost receipt');
    onAsk = () => error(403, 'forbidden', 'Hidden words.');
    await c.retryRecovery();
    assert.equal(c.get().recovery?.status, 'unavailable');
    assert.equal(c.get().stopped, null);
    assert.ok(!JSON.stringify(c.get()).includes('Hidden words.'));
    assert.equal(c.get().draft, 'At dawn.');
    assert.equal(posts.length, 1);
    assert.ok(![...store.m.keys()].some(k => k.includes(':stopped:')));
});

test('a role downgrade closes owner tools even if the next full read fails', async () => {
    const c = await start();
    let reads = 0;
    onView = () => ++reads === 1 ? view('viewer') : LOST;
    stream().say(1, 'changed', { branchId: MAIN, head: c.get().head, refresh: true });
    await until(() => c.get().status === 'offline', 'full read failed');
    assert.equal(c.get().story?.role, 'viewer');
    assert.equal(c.get().reviews, null);
    assert.equal(c.get().tools, 'stale');
    c.close();
});

test('a lost response recovered as withheld exposes neither fragment nor explanation', async () => {
    const c = await start();
    onTurn = () => LOST;
    onAsk = () => ({ status: 200, body: { attemptId: randomUUID(), status: 'discarded', reason: 'withheld', playerText: 'At dusk.', text: 'Hidden fragment.', message: 'Hidden message.' } });
    c.setDraft('At dusk.'); await c.send();
    await until(() => c.get().receipt?.outcome === 'withheld', 'privacy receipt');
    assert.equal(c.get().draft, 'At dusk.');
    assert.equal(c.get().stopped, null);
    assert.ok(!JSON.stringify(c.get()).includes('Hidden'));
    c.close();
});

test('a withheld fragment is never requested or offered for keeping', async () => {
    const c = await start();
    c.setDraft('At dusk.'); await c.send();
    const commandId = posts[0]!.commandId, attemptId = began(1, commandId, 'At dusk.');
    onAsk = () => ({ status: 200, body: { attemptId, status: 'discarded', reason: 'withheld', playerText: 'At dusk.', text: 'Hidden fragment.' } });
    stream().say(2, 'discarded', { attemptId, commandId, playerText: 'At dusk.', reason: 'withheld' });
    assert.equal(c.get().receipt?.outcome, 'withheld');
    assert.equal(asked.length, 0, 'no need to fetch withheld words');
    assert.equal(c.get().stopped, null);
    assert.ok(!JSON.stringify(c.get()).includes('Hidden fragment.'));
    await c.keep();
    assert.equal(changes.length, 0);
});

test('P13.2 duplicate tokens and commits apply once and a missing token reloads the snapshot', async () => {
    const c = await start(), key = randomUUID(), attemptId = began(1,key,'First');
    const part = { attemptId,text:'Once' };
    stream().say(2,'token',part); stream().say(2,'token',part);
    assert.equal(c.get().pending?.text,'Once');
    saved(3,attemptId,'First');
    stream().say(3,'committed',{ attemptId,head:'wrong',messages:[] });
    assert.equal(c.get().messages.length,2);
    assert.notEqual(c.get().head,'wrong');
    const next = began(4,randomUUID(),'Next'), old = stream();
    old.say(6,'token',{ attemptId:next,text:'Out of order' });
    await until(() => stream() !== old && c.get().pending === null,'reconcile from authorized view');
    assert.equal(c.get().messages.length,2);
    assert.equal(posts.length,0);
});
