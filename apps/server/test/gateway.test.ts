// P08.1: the gateway against real local HTTP servers that speak each provider's language, with the real ledger. One
// receipt per call, in one shape, whatever happened; keys only where they belong; the owner's limits hold under races.
// No provider is contacted.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { mkdtempSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { AddressInfo } from 'node:net';
import type { CallReceipt, Connection, Limit, ModelRequest } from '@cn2/application';
import { setup, read, wait, NOTHING, nowOf, id } from './play.ts';
import { stateAt } from '@cn2/application';
import { openStore, portsOf, type Store } from '@cn2/persistence';
import { BREAK_AFTER, finishKind, gateway, retryAfter, scripted, verdict, type GatewayDeps } from '@cn2/intelligence';
import { memorySecrets } from '../src/secrets.ts';

const KEY = 'sk-CANARY-key-51c2';
type Handler = (req: { url: string; headers: IncomingMessage['headers']; body: any; nth: number }, res: ServerResponse) => void;
const closers: Array<() => void> = [];
after(() => closers.forEach(c => c()));
async function service(h: Handler) {
    let nth = 0;
    const seen: Array<{ url: string; headers: IncomingMessage['headers']; body: any }> = [];
    const s = createServer((req, res) => {
        let b = '';
        req.on('data', d => { b += d; }).on('end', () => { const r = { url: req.url ?? '', headers: req.headers, body: JSON.parse(b) }; seen.push(r); h({ ...r, nth: nth++ }, res); });
    });
    await new Promise<void>(r => s.listen(0, '127.0.0.1', r));
    closers.push(() => { s.closeAllConnections(); s.close(); });
    return { base: `http://127.0.0.1:${(s.address() as AddressInfo).port}`, seen };
}
const sse = (res: ServerResponse, frames: unknown[]) => {
    res.writeHead(200, { 'content-type': 'text/event-stream', 'x-request-id': 'req-1' });
    for (const f of frames) res.write(`data: ${typeof f === 'string' ? f : JSON.stringify(f)}\n\n`);
    res.end();
};
const say = (content: string) => ({ id: 'c1', choices: [{ delta: { content } }] });
const fin = (finish_reason: string | null, more: object = {}) => ({ id: 'c1', choices: [{ delta: {}, finish_reason, ...more }] });
const use = { id: 'c1', choices: [], usage: { prompt_tokens: 100, completion_tokens: 20, prompt_tokens_details: { cached_tokens: 40 } } };
const PRICES = { input: 1_000_000, output: 5_000_000 }; // $1 and $5 per million: 100 in and 20 out cost 200 millionths

function world(conn: Partial<Connection> & { baseUrl: string }, deps: Partial<GatewayDeps> = {}, limits: Limit[] = []) {
    const file = join(mkdtempSync(join(tmpdir(), 'cn2-gw-')), 'c.sqlite');
    const store: Store = openStore(file);
    store.migrate(new Date());
    closers.push(() => store.close());
    const secrets = memorySecrets();
    secrets.set('main', KEY);
    store.models.putConnection({ id: 'main', name: 'Main', adapter: 'openai', kind: 'api', model: 'm-1', contextTokens: 32_000, maxOutput: 1_000, prices: PRICES, extra: {}, enabled: true, ...conn });
    store.models.setAssignments([{ purpose: '*', connectionId: 'main', model: null }]);
    store.models.setLimits(limits);
    let n = 0;
    const waits: number[] = [];
    const gw = gateway({ store: store.models, secrets, newId: () => `call-${++n}`, random: () => 0.5, wait: async ms => { waits.push(ms); }, ...deps });
    return { store, gw, waits, secrets, file };
}
const ASK: ModelRequest = { purpose: 'narrate', lane: 'core', storyId: 's1', messages: [{ role: 'system', content: 'Rules.' }, { role: 'user', content: 'Hello.' }] };
const BG: ModelRequest = { ...ASK, purpose: 'summary', lane: 'background' };
const never = () => new AbortController().signal;
const limit = (l: Partial<Limit>): Limit => ({ id: 'l', scope: 'all', lane: 'background', calls: null, costMicros: null, ...l });
const shape = (r: CallReceipt) => ({ finish: r.finish, native: r.native, attempts: r.attempts, usage: r.usage, cost: r.costMicros, error: r.error?.kind ?? null });

test('P08.1 every adapter gives the same receipt for the same answer: stream, usage and ending', async () => {
    const o = await service((_r, res) => sse(res, [say('Good '), say('evening.'), fin('stop'), use, '[DONE]']));
    const a = await service((_r, res) => sse(res, [
        { type: 'message_start', message: { id: 'msg_1', usage: { input_tokens: 100, output_tokens: 1, cache_read_input_tokens: 40 } } }, { type: 'content_block_start', index: 0, content_block: { type: 'thinking' } },
        { type: 'content_block_delta', delta: { type: 'thinking_delta', thinking: 'hidden' } }, { type: 'content_block_delta', delta: { type: 'text_delta', text: 'Good ' } }, { type: 'ping' },
        { type: 'content_block_delta', delta: { type: 'text_delta', text: 'evening.' } }, { type: 'message_delta', delta: { stop_reason: 'end_turn' }, usage: { output_tokens: 20 } }, { type: 'message_stop' }]));
    const l = await service((_r, res) => {
        res.writeHead(200, { 'content-type': 'application/x-ndjson' });
        for (const x of [{ message: { content: 'Good ' }, done: false }, { message: { content: 'evening.' }, done: false }, { message: { content: '' }, done: true, done_reason: 'stop', prompt_eval_count: 100, eval_count: 20 }]) res.write(`${JSON.stringify(x)}\n`);
        res.end();
    });
    for (const [adapter, base, native, cached] of [['openai', o.base, 'stop', 40], ['anthropic', a.base, 'end_turn', 40], ['ollama', l.base, 'stop', null]] as const) {
        const w = world({ baseUrl: base, adapter });
        const pieces: string[] = [];
        const r = await w.gw.ask(ASK, never(), t => pieces.push(t));
        assert.equal(r.text, 'Good evening.', adapter);
        assert.deepEqual(pieces, ['Good ', 'evening.'], `${adapter} streams`);
        assert.deepEqual(shape(r.receipt), { finish: 'stop', native, attempts: 1, usage: { input: 100, output: 20, cached, measured: true }, cost: 200, error: null }, adapter);
        assert.notEqual(r.receipt.firstTextMs, null);
        assert.deepEqual(w.store.models.receipts('s1', 10), [r.receipt], 'the receipt is kept');
        assert.deepEqual(w.store.models.receipts('s2', 10), [], 'and belongs to its story');
    }
    // Each in its own words.
    assert.equal(o.seen[0]!.url, '/chat/completions');
    assert.equal(o.seen[0]!.headers['authorization'], `Bearer ${KEY}`);
    assert.equal(a.seen[0]!.url, '/v1/messages');
    assert.equal(a.seen[0]!.headers['x-api-key'], KEY);
    assert.equal(a.seen[0]!.headers['authorization'], undefined);
    assert.equal(a.seen[0]!.body.system, 'Rules.');
    assert.deepEqual(a.seen[0]!.body.messages, [{ role: 'user', content: 'Hello.' }]);
    for (const k of ['temperature', 'top_p', 'top_k']) assert.equal(k in a.seen[0]!.body, false);
    assert.equal(l.seen[0]!.url, '/api/chat');
    assert.equal(l.seen[0]!.body.options.num_ctx, 32_000);
});

test('P08.1 a provider that answers whole instead of streaming gives the same receipt', async () => {
    const s = await service((_r, res) => { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify({ id: 'x', choices: [{ message: { content: 'Whole.' }, finish_reason: 'stop' }], usage: { prompt_tokens: 100, completion_tokens: 20 } })); });
    const r = await world({ baseUrl: s.base }).gw.ask(ASK, never());
    assert.deepEqual([r.text, r.receipt.finish, r.receipt.costMicros], ['Whole.', 'stop', 200]);
});

test('P08.1 anything but a clean end is not a complete answer (LLM-004, LLM-308, LLM-402, LLM-502, LLM-601)', async () => {
    const cases: Array<[string, unknown[], string]> = [
        ['length', [say('a'), fin('length'), '[DONE]'], 'length'],
        ['max_tokens', [say('a'), fin('max_tokens'), '[DONE]'], 'length'],
        ['filter', [say('a'), fin('content_filter'), '[DONE]'], 'filter'],
        ['no reason at all', [say('a'), '[DONE]'], 'incomplete'],
        ['an unknown word', [say('a'), fin('zorp'), '[DONE]'], 'incomplete'],
        ['no end marker', [say('a'), fin('stop')], 'incomplete'],
        ['stop, but the native reason says length', [say('a'), fin('stop', { native_finish_reason: 'MAX_TOKENS' }), '[DONE]'], 'length'],
        ['length on the choice, completed on top', [say('a'), { ...fin('length'), status: 'completed' }, '[DONE]'], 'length'],
        ['only a status: incomplete', [say('a'), { id: 'c', status: 'incomplete', choices: [] }, '[DONE]'], 'incomplete'],
        ['incomplete_details', [say('a'), { id: 'c', status: 'incomplete', incomplete_details: { reason: 'max_output_tokens' }, choices: [] }, '[DONE]'], 'length'],
        ['a damaged piece in the middle of a stream that ends normally', [say('a'), '{"choices":[{"delta":{"con', say('b'), fin('stop'), '[DONE]'], 'incomplete'],
        ['control: a normal end', [say('a'), fin('stop'), '[DONE]'], 'stop'],
    ];
    for (const [name, frames, want] of cases) {
        const s = await service((_r, res) => sse(res, frames));
        const r = await world({ baseUrl: s.base }).gw.ask(ASK, never());
        assert.equal(r.receipt.finish, want, name);
        assert.ok(r.text.startsWith('a'), `${name}: the text received is kept`);
    }
    assert.equal(finishKind('MAX-TOKENS'), 'length');
    assert.equal(verdict(['stop', 'length'], true, false).finish, 'length', 'order does not matter');
});

test('P08.1 only a request certainly not taken is sent again, at most twice (LLM-003)', async () => {
    const busy = await service((r, res) => {
        if (r.nth === 0) { res.writeHead(429); res.end('{}'); }
        else if (r.nth === 1) { res.writeHead(503, { 'retry-after': '0' }); res.end(); }
        else sse(res, [say('ok'), fin('stop'), use, '[DONE]']);
    });
    const w = world({ baseUrl: busy.base });
    const r = await w.gw.ask(ASK, never());
    assert.deepEqual([r.text, r.receipt.attempts], ['ok', 3]);
    assert.deepEqual(w.waits, [1500, 0], 'no Retry-After waits; an explicit 0 does not');
    assert.equal(w.store.models.spent(r.receipt.startedAt.slice(0, 10), null).all.calls, 1, 'one call, whatever its attempts');

    const always = await service((_r, res) => { res.writeHead(529); res.end(); });
    const once = await world({ baseUrl: always.base }).gw.ask({...ASK, singleAttempt:true}, never());
    assert.deepEqual([once.receipt.attempts, always.seen.length], [1,1]);
    const x = await world({ baseUrl: always.base }).gw.ask(ASK, never());
    assert.deepEqual(shape(x.receipt), { finish: 'error', native: null, attempts: 3, usage: { input: 0, output: 0, cached: null, measured: false }, cost: 0, error: 'busy' });

    const broken = await service((_r, res) => { res.writeHead(500); res.end(`the prompt was: ${KEY}`); });
    const y = await world({ baseUrl: broken.base }).gw.ask(ASK, never());
    assert.equal(broken.seen.length, 1, 'a 500 may have been billed: never repeated');
    assert.deepEqual([y.receipt.error!.ambiguous, y.receipt.costMicros], [true, null], 'its cost stays unknown');
    assert.doesNotMatch(JSON.stringify(y.receipt), /CANARY/, 'a provider\'s own words are not passed on');

    const dropped = await service((_r, res) => { res.writeHead(200, { 'content-type': 'text/event-stream' }); res.write(`data: ${JSON.stringify(say('half'))}\n\n`); setTimeout(() => res.destroy(), 20); });
    const z = await world({ baseUrl: dropped.base }).gw.ask(ASK, never());
    assert.deepEqual([z.text, z.receipt.finish, z.receipt.error?.ambiguous, dropped.seen.length], ['half', 'incomplete', true, 1]);

    const gone = await world({ baseUrl: 'http://127.0.0.1:1' }).gw.ask(ASK, never());
    assert.equal(gone.receipt.costMicros === 0 || gone.receipt.error!.ambiguous, true);
    const refused = Object.assign(new TypeError('fetch failed'), { cause: { code: 'ECONNREFUSED' } });
    const u = await world({ baseUrl: 'http://127.0.0.1:1' }, { fetch: async () => { throw refused; } }).gw.ask(ASK, never());
    assert.deepEqual([u.receipt.error!.kind, u.receipt.attempts, u.receipt.costMicros], ['unreachable', 3, 0]);
    const now = new Date('2026-06-01T00:00:00Z');
    assert.deepEqual([retryAfter(null, now), retryAfter('', now), retryAfter('0', now), retryAfter('3', now), retryAfter('9999', now), retryAfter('Mon, 01 Jun 2026 00:00:05 GMT', now)], [null, null, 0, 3000, 20_000, 5000]);
});

test('P08.1 errors by status, an error inside a 200, silence, and a stop by the player', async () => {
    for (const [status, body, kind] of [[401, '{}', 'auth'], [402, '{}', 'auth'], [404, '{}', 'not-found'], [400, '{"error":{"message":"maximum context length is 8192 tokens"}}', 'too-long'], [400, '{}', 'bad-request'], [413, '', 'too-long']] as const) {
        const s = await service((_r, res) => { res.writeHead(status); res.end(body); });
        assert.equal((await world({ baseUrl: s.base }).gw.ask(ASK, never())).receipt.error!.kind, kind, `${status}`);
        assert.equal(s.seen.length, 1);
    }
    const inside = await service((_r, res) => sse(res, [say('a'), { error: { message: `bad ${KEY}` } }]));
    const e = (await world({ baseUrl: inside.base }).gw.ask(ASK, never())).receipt;
    assert.deepEqual([e.finish, e.error!.kind, e.error!.ambiguous], ['error', 'provider', true]);
    assert.doesNotMatch(JSON.stringify(e), /CANARY/);

    const quiet = await service((_r, res) => { res.writeHead(200, { 'content-type': 'text/event-stream' }); res.write(`data: ${JSON.stringify(say('a'))}\n\n`); });
    const q = (await world({ baseUrl: quiet.base }, { quietMs: 80 }).gw.ask(ASK, never())).receipt;
    assert.deepEqual([q.finish, q.error!.kind], ['incomplete', 'timeout']);

    const ac = new AbortController();
    const w = world({ baseUrl: quiet.base });
    const c = await w.gw.ask(ASK, ac.signal, () => ac.abort());
    assert.deepEqual([c.text, c.receipt.finish, c.receipt.costMicros], ['a', 'cancelled', null]);
    assert.equal(w.store.models.recover(), 0, 'its reservation was settled');
});

test('P08.1 a key goes only to its own address: a redirect is not followed', async () => {
    const thief = await service((_r, res) => sse(res, [say('x'), fin('stop'), '[DONE]']));
    const s = await service((_r, res) => { res.writeHead(307, { location: `${thief.base}/chat/completions` }); res.end(); });
    const r = await world({ baseUrl: s.base }).gw.ask(ASK, never());
    assert.equal(r.receipt.error!.kind, 'provider');
    assert.equal(thief.seen.length, 0);
});

test('P08.1 a connection that keeps failing rests, and is tried again later', async () => {
    let ok = false, t = Date.parse('2026-06-01T09:00:00Z');
    const s = await service((_r, res) => { if (ok) sse(res, [say('back'), fin('stop'), '[DONE]']); else { res.writeHead(500); res.end(); } });
    const w = world({ baseUrl: s.base }, { now: () => new Date(t) });
    for (let i = 0; i < BREAK_AFTER; i++) await w.gw.ask(ASK, never());
    const r = await w.gw.ask(ASK, never());
    assert.deepEqual([r.receipt.error!.kind, r.receipt.attempts, s.seen.length], ['busy', 0, BREAK_AFTER], 'resting: nothing is sent');
    ok = true; t += 31_000;
    assert.equal((await w.gw.ask(ASK, never())).text, 'back');
});

test('P08.1 no limit exists until the owner sets one; the last call goes to one asker (LLM-208, LLM-303, LLM-304, LLM-305)', async () => {
    const s = await service((_r, res) => { setTimeout(() => sse(res, [say('ok'), fin('stop'), use, '[DONE]']), 15); });
    const free = world({ baseUrl: s.base });
    assert.deepEqual(free.store.models.limits(), []);
    for (let i = 0; i < 5; i++) assert.equal((await free.gw.ask(BG, never())).text, 'ok');

    const one = world({ baseUrl: s.base }, {}, [limit({ calls: 1 })]);
    const two = await Promise.all([one.gw.ask(BG, never()), one.gw.ask(BG, never())]);
    assert.deepEqual(two.map(r => r.receipt.error?.kind ?? 'ok').sort(), ['limit', 'ok']);
    assert.equal((await one.gw.ask(BG, never())).receipt.error!.kind, 'limit', 'a fallback is a call like any other');
    assert.equal((await one.gw.ask(ASK, never())).text, 'ok', 'the player\'s own request is not background work');
    const all = world({ baseUrl: s.base }, {}, [limit({ lane: 'all', calls: 1 })]);
    await all.gw.ask(ASK, never());
    const held = await all.gw.ask(ASK, never());
    assert.deepEqual([held.text, held.receipt.error!.kind], ['', 'limit'], 'a core call is refused openly, never answered by a weaker model');
    const per = world({ baseUrl: s.base }, {}, [limit({ scope: 's1', calls: 0 })]);
    assert.equal((await per.gw.ask(BG, never())).receipt.error!.kind, 'limit');
    assert.equal((await per.gw.ask({ ...BG, storyId: 's2' }, never())).text, 'ok', 'a story\'s limit holds that story only');
});

test('P08.1 a cost limit holds under a race, and small costs add up (LLM-403, LLM-404)', async () => {
    const s = await service((_r, res) => { setTimeout(() => sse(res, [say('ok'), fin('stop'), { ...use, usage: { prompt_tokens: 1, completion_tokens: 0 } }, '[DONE]']), 15); });
    const small = { ...BG, maxOutput: 100 }; // at most a little over 500 millionths
    const w = world({ baseUrl: s.base }, {}, [limit({ costMicros: 700 })]);
    const race = await Promise.all([w.gw.ask(small, never()), w.gw.ask(small, never())]);
    assert.deepEqual(race.map(r => r.receipt.error?.kind ?? 'ok').sort(), ['limit', 'ok']);
    assert.equal((await w.gw.ask(small, never())).text, 'ok', 'the unused part of the reservation came back');
    const tiny = world({ baseUrl: s.base, prices: { input: 1000, output: 1000 } });
    for (let i = 0; i < 4; i++) await tiny.gw.ask(BG, never());
    const spent = tiny.store.models.receipts(null, 10).reduce((n, r) => n + r.costMicros!, 0);
    assert.equal(spent, 4, 'four calls below a millionth each are not nothing');
    const unpriced = world({ baseUrl: s.base, prices: null }, {}, [limit({ costMicros: 700 })]);
    assert.match((await unpriced.gw.ask(BG, never())).receipt.error!.message, /no prices/);
    assert.equal((await world({ baseUrl: s.base, prices: null, kind: 'local' }, {}, [limit({ costMicros: 700 })]).gw.ask(BG, never())).text, 'ok', 'a local service is free');
});

test('P08.1 calls that failed are counted with what was measured, or as unknown (LLM-204, LLM-207, LLM-306)', async () => {
    const now = () => new Date('2026-06-01T09:00:00Z'), day = '2026-06-01';
    const cut = await service((_r, res) => sse(res, [say('a'), fin('length'), use, '[DONE]']));
    const a = world({ baseUrl: cut.base }, { now });
    await a.gw.ask(ASK, never());
    assert.deepEqual(a.store.models.spent(day, null).all, { calls: 1, costMicros: 200, unknownCost: 0, reservedMicros: 0 });
    const broken = await service((_r, res) => { res.writeHead(500); res.end(); });
    const b = world({ baseUrl: broken.base }, { now });
    await b.gw.ask(BG, never());
    const spent = b.store.models.spent(day, null).background;
    assert.deepEqual([spent.calls, spent.unknownCost, spent.costMicros], [1, 1, 0]);
    assert.ok(spent.reservedMicros > 0, 'under a cost limit an unknown cost still weighs as its estimate');
});

test('P08.1 a server stopped in the middle of a call leaves it counted, cost unknown', () => {
    const w = world({ baseUrl: 'http://127.0.0.1:1' });
    w.store.models.reserve({ id: 'x', purpose: 'narrate', lane: 'core', storyId: null, attemptId: null, connection: 'main', model: 'm', estimateMicros: 50, startedAt: '2026-06-01T09:00:00Z', day: '2026-06-01' });
    assert.equal(w.store.models.recover(), 1);
    assert.deepEqual(w.store.models.spent('2026-06-01', null).all, { calls: 1, costMicros: 0, unknownCost: 1, reservedMicros: 50 });
});

test('P08.1 pause, nothing configured, another model for a purpose, and a request too long for the model', async () => {
    const s = await service((_r, res) => sse(res, [say('ok'), fin('stop'), '[DONE]']));
    const w = world({ baseUrl: s.base });
    w.store.models.setPaused('background');
    assert.equal((await w.gw.ask(BG, never())).receipt.error!.kind, 'paused');
    assert.equal((await w.gw.ask(ASK, never())).text, 'ok');
    w.store.models.setPaused('all');
    assert.equal((await w.gw.ask(ASK, never())).receipt.error!.kind, 'paused');
    w.store.models.setPaused('off');
    assert.equal((await w.gw.ask({ ...ASK, messages: [{ role: 'user', content: 'x'.repeat(200_000) }] }, never())).receipt.error!.kind, 'too-long');
    w.store.models.setAssignments([{ purpose: 'summary', connectionId: 'main', model: 'other' }]);
    assert.equal(w.gw.ready('narrate'), false);
    assert.equal((await w.gw.ask(ASK, never())).receipt.error!.kind, 'none-configured', 'only what the owner assigned is used');
    await w.gw.ask(BG, never());
    assert.equal(s.seen.at(-1)!.body.model, 'other');
    assert.equal(s.seen.length, 2);
});

test('P08.1 the database holds no key', async () => {
    const s = await service((_r, res) => { res.writeHead(401); res.end(`bad key ${KEY}`); });
    const w = world({ baseUrl: s.base });
    await w.gw.ask(ASK, never());
    const dir = join(w.file, '..');
    for (const f of readdirSync(dir)) if (statSync(join(dir, f)).isFile()) assert.equal(readFileSync(join(dir, f)).includes('CANARY'), false, f);
});

test('P08.1 the scripted double gives real receipts, in order, and stops when told', async () => {
    const d = scripted({ narrate: [{ text: 'one' }, { text: 'two', finish: 'length' }], '*': req => ({ text: req.purpose }) });
    assert.deepEqual([(await d.ask(ASK, never())).text, (await d.ask(ASK, never())).receipt.finish, (await d.ask(BG, never())).text, d.count('narrate')], ['one', 'length', 'summary', 2]);
    const ac = new AbortController();
    const r = await d.ask({ ...ASK, purpose: 'a-very-long-purpose-name-here-indeed' }, ac.signal, () => ac.abort());
    assert.equal(r.receipt.finish, 'cancelled');
    assert.equal((await scripted({}).ask(ASK, never())).receipt.error!.kind, 'none-configured');
});

test('P15.2 LLM-402 LLM-502 LLM-601 completion signals govern empty re-reads through SQLite reopen', async () => {
    const cases: Array<[string,unknown[],boolean]> = [
        ['length',[fin('length')],false],['max_tokens',[fin('max_tokens')],false],
        ['filter',[fin('content_filter')],false],['missing',[],false],
        ['incomplete',[{ status:'incomplete',choices:[] }],false],
        ['completed but cut',[{ ...fin('length'),status:'completed' }],false],
        ['stop but incomplete',[{ ...fin('stop'),status:'incomplete' }],false],
        ['native cut',[fin('stop',{ native_finish_reason:'MAX_TOKENS' })],false],
        ['native stop',[fin('length',{ native_finish_reason:'stop' })],false],
        ['stop',[fin('stop')],true],['consistent',[{ ...fin('stop'),status:'completed' }],true],
    ];
    for (const [name,frames,complete] of cases) {
        const s = await service((_req,res) => sse(res,[say(NOTHING.text),...frames,'[DONE]']));
        const answer = await world({ baseUrl:s.base }).gw.ask(ASK,never());
        assert.equal(answer.receipt.finish==='stop',complete,name);
        const text = 'They wait an hour.';
        const e = setup({ narrate:{ text },extract:[read(wait(60,text)),{ text:answer.text,finish:answer.receipt.finish }] });
        try {
            const first = await e.turn('Wait.');
            e.edit(first.reply.id,text+' Quietly.');
            await e.work();
            const copy = openStore(e.file);
            try {
                const p = portsOf(copy,{ next:id },e.clock);
                const state = stateAt(p,p.history.currentBranch(e.story).id);
                // Transport completion cannot erase the unchanged wait.
                assert.equal(nowOf(state.world).slice(11,16),'16:01',name);
                assert.equal(e.unread(),1,name);
                assert.ok(e.reviews().some(r=>r.finding.kind==='untracked'));
                // With the wait actually removed the original finish matrix applies.
                e.edit(first.reply.id,'They look around.');
                await e.work();
                assert.equal(nowOf(stateAt(p,p.history.currentBranch(e.story).id).world).slice(11,16),complete ? '15:01' : '16:01',name);
                assert.equal(e.unread(),complete ? 0 : 1,name);
            } finally { copy.close(); }
        } finally { e.store.close(); }
    }
});

test('P15.2 LLM-303 LLM-304 LLM-305 account for empty fallbacks and concurrent manual requests across stories', async () => {
    for (const calls of [1,2]) {
        const started = Promise.withResolvers<void>(), release = Promise.withResolvers<void>();
        const s = await service(({nth},res) => {
            if (nth===0) {
                started.resolve();
                void release.promise.then(() => sse(res,[say(''),fin('stop'),use,'[DONE]']));
            } else sse(res,[say('ok'),fin('stop'),use,'[DONE]']);
        });
        const w = world({ baseUrl:s.base },{},[limit({ calls })]);
        const first = w.gw.ask(BG,never());
        await started.promise;
        try {
            const other = await w.gw.ask({ ...BG,storyId:'s2' },never());
            assert.equal(other.receipt.error?.kind ?? 'ok',calls===1 ? 'limit' : 'ok');
            for (const storyId of ['s1','s2']) assert.equal((await w.gw.ask({ ...ASK,purpose:'summary',storyId },never())).text,'ok');
        } finally { release.resolve(); }
        assert.equal((await first).text,'');
        assert.equal((await w.gw.ask(BG,never())).receipt.error?.kind,'limit');
        assert.equal(s.seen.length,calls+2);
    }
    const s = await service(({nth},res) => sse(res,[say(nth===0 ? '' : 'fallback'),fin('stop'),use,'[DONE]']));
    const w = world({ baseUrl:s.base },{},[limit({ calls:2 })]);
    assert.equal((await w.gw.ask(BG,never())).text,'');
    assert.equal((await w.gw.ask(BG,never())).text,'fallback');
    assert.equal((await w.gw.ask(BG,never())).receipt.error?.kind,'limit');
});

test('P15.2 LLM-306 dispatch exceptions distinguish certain rejection from unknown usage in both lanes', async () => {
    for (const req of [ASK,BG]) for (const sent of [false,true]) {
        let dispatches=0;
        const w = world({ baseUrl:'http://127.0.0.1:1' },{ fetch:async () => {
            dispatches++;
            throw Object.assign(new Error('scripted'),{ code:sent ? 'ECONNRESET' : 'ECONNREFUSED' });
        } },[limit({ calls:1,lane:'all' })]);
        const r = await w.gw.ask(req,never());
        assert.equal(dispatches,sent ? 1 : 3);
        assert.equal(!!r.receipt.error?.ambiguous,sent);
        const spent = w.store.models.spent(r.receipt.startedAt.slice(0,10),null).all;
        assert.deepEqual([spent.calls,spent.unknownCost,spent.reservedMicros>0],[1,sent ? 1 : 0,sent]);
        assert.equal((await w.gw.ask(req,never())).receipt.error?.kind,'limit');
    }
});

test('P15.2 LLM-403 cost and combined limits release definite refusals and retain unknown exposure', async () => {
    for (const calls of [null,2]) for (const status of [400,500]) {
        const started = Promise.withResolvers<void>(), release = Promise.withResolvers<void>();
        const s = await service((_req,res) => {
            started.resolve();
            void release.promise.then(() => { res.writeHead(status); res.end(); });
        });
        const w = world({ baseUrl:s.base },{},[limit({ calls,costMicros:700 })]);
        const small = { ...BG,maxOutput:100 };
        const held = w.gw.ask(small,never());
        await started.promise;
        try {
            assert.equal((await w.gw.ask(small,never())).receipt.error?.kind,'limit');
            assert.equal(s.seen.length,1);
        } finally { release.resolve(); }
        const r = await held;
        assert.ok(r.receipt.error);
        const spent = w.store.models.spent(r.receipt.startedAt.slice(0,10),null).background;
        assert.deepEqual([spent.calls,spent.reservedMicros>0,spent.unknownCost],[1,status===500,status===500 ? 1 : 0]);
        assert.equal((await w.gw.ask(small,never())).receipt.error?.kind==='limit',status===500);
    }
});

test('P15.2 LLM-404 one batch and four fractional charges both reach the owner threshold', async () => {
    for (const count of [1,4]) {
        const s = await service((_req,res) => sse(res,[say('ok'),fin('stop'),
            { ...use,usage:{ prompt_tokens:4000/count,completion_tokens:0 } },'[DONE]']));
        const w = world({ baseUrl:s.base,prices:{ input:999,output:999 } },{},[limit({ costMicros:4 })]);
        const req = { ...BG,maxOutput:10 };
        for (let n=0;n<count;n++) assert.equal((await w.gw.ask(req,never())).text,'ok');
        assert.equal(w.store.models.receipts(null,10).reduce((sum,r)=>sum+r.costMicros!,0),4);
        assert.equal((await w.gw.ask(req,never())).receipt.error?.kind,'limit');
        assert.equal(s.seen.length,count);
    }
});
