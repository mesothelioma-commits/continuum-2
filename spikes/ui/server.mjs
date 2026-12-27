// P02.2 spike: a mock story server for the two panels, following ADR-0003 and docs/TURN-CONTRACT.md. One story;
// turns are commands with an expected head; a reply streams as numbered server-sent events and commits at the end;
// a reconnecting client sends Last-Event-ID and gets only what it missed. Test switches: drop every stream, go
// offline, commit from "another device". Serves the React build at /react/ and the Svelte build at /svelte/.
//
//   node server.mjs [port]
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { randomUUID } from 'node:crypto';

const PORT = Number(process.argv[2] ?? 5180);
const DIST = join(import.meta.dirname, 'dist');
const REPLY = 'Robin sets the mug down, glances at the clock and smiles. "Five minutes, then we go," she says, already reaching for her coat.';
const KEEP = 500;

let story, log, seq, streams, offline, commands, running, tokenMs = 30, timer = null;
function reset(ms = 30) {
    clearInterval(timer); tokenMs = ms;
    story = { head: 'h0', messages: [{ id: 'm0', role: 'narrator', text: 'Morning at the Harbor Cafe. Robin is behind the counter.' }] };
    log = []; seq = 0; offline = false; commands = new Map(); running = null;
    for (const s of streams ?? []) s.end();
    streams = new Set();
}
reset();

function emit(type, data) {
    const e = { id: ++seq, type, data };
    log.push(e);
    if (log.length > KEEP) log.shift();
    for (const res of streams) res.write(`id: ${e.id}\nevent: ${type}\ndata: ${JSON.stringify(data)}\n\n`);
}
function view() { return { head: story.head, messages: story.messages, attempt: running ? { attemptId: running.attemptId, text: running.text } : null, lastEventId: seq }; }

function startTurn(text, commandId) {
    const attemptId = randomUUID();
    const player = { id: randomUUID(), role: 'player', text };
    story.messages.push(player);
    running = { attemptId, text: '' };
    commands.set(commandId, { attemptId });
    emit('started', { attemptId, commandId, player, head: story.head });
    const words = REPLY.split(/(?<= )/);
    let i = 0;
    const tick = timer = setInterval(() => {
        if (running?.attemptId !== attemptId) return clearInterval(tick); // reset meanwhile
        if (i < words.length) { running.text += words[i]; emit('token', { attemptId, text: words[i++] }); return; }
        clearInterval(tick);
        const reply = { id: randomUUID(), role: 'reply', text: running.text };
        story.messages.push(reply);
        story.head = `h${story.messages.length}`;
        running = null;
        emit('committed', { attemptId, head: story.head, message: reply });
    }, tokenMs);
    return attemptId;
}

const json = (res, code, body) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(body)); };
const body = req => new Promise(r => { let b = ''; req.on('data', d => { b += d; }); req.on('end', () => r(b ? JSON.parse(b) : {})); });

http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://x');
    const p = url.pathname;
    if (p.startsWith('/test/')) {
        const b = await body(req);
        if (p === '/test/reset') reset(Number(b.tokenMs) || 30);
        if (p === '/test/drop') { for (const s of streams) s.destroy(); streams.clear(); }
        if (p === '/test/offline') { offline = !!b.on; if (offline) { for (const s of streams) s.destroy(); streams.clear(); } }
        // Another device commits a turn. silent: its event has not reached this page yet (the page's head is stale).
        if (p === '/test/other-device') { const m = { id: randomUUID(), role: 'reply', text: 'Meanwhile, on another device, the story moved on.' }; story.messages.push(m); story.head = `h${story.messages.length}`; if (!b.silent) emit('committed', { attemptId: null, head: story.head, message: m }); }
        return json(res, 200, { ok: true, head: story.head, seq });
    }
    if (p.startsWith('/api/')) {
        if (offline) { req.socket.destroy(); return; } // unreachable, as a dropped network looks
        if (p === '/api/v2/capabilities') return json(res, 200, { protocol: [2, 2] });
        if (p === '/api/v2/stories/s1/view') return json(res, 200, view());
        if (p === '/api/v2/stories/s1/events') {
            const last = Number(req.headers['last-event-id'] ?? url.searchParams.get('after') ?? 0);
            res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache', connection: 'keep-alive' });
            res.write('retry: 300\n\n');
            if (last && log.length && last < log[0].id - 1) res.write(`event: reset\ndata: {}\n\n`); // a gap past what is kept: reload the snapshot
            else for (const e of log) if (e.id > last) res.write(`id: ${e.id}\nevent: ${e.type}\ndata: ${JSON.stringify(e.data)}\n\n`);
            streams.add(res);
            req.on('close', () => streams.delete(res));
            return;
        }
        if (p === '/api/v2/stories/s1/turns' && req.method === 'POST') {
            const b = await body(req);
            if (commands.has(b.commandId)) return json(res, 202, { ...commands.get(b.commandId), duplicate: true });
            if (running) return json(res, 409, { code: 'busy', attemptId: running.attemptId, message: 'A reply is being written.' });
            if (b.expectedHead !== story.head) return json(res, 412, { code: 'stale', head: story.head, message: 'The story changed since this page was drawn.' });
            return json(res, 202, { attemptId: startTurn(String(b.text), b.commandId) });
        }
        return json(res, 404, { code: 'not-found' });
    }
    // Static builds.
    const rel = normalize(p.endsWith('/') ? `${p}index.html` : p).replace(/^([/\\])+/, '');
    if (rel.includes('..')) return json(res, 400, {});
    try {
        const data = await readFile(join(DIST, rel));
        res.writeHead(200, { 'content-type': { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' }[extname(rel)] ?? 'application/octet-stream' });
        res.end(data);
    } catch { json(res, 404, { code: 'not-found' }); }
}).listen(PORT, '127.0.0.1', () => console.log(`ready ${PORT}`));
