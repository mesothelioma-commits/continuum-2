// One adapter per way of talking to a model (ADR-0001): the OpenAI-compatible chat API most providers and local
// servers speak, Anthropic's own Messages API, and Ollama's own chat API. An adapter only translates: it builds the
// request and reads the pieces of the answer. Timing, retries, limits and receipts are the gateway's.
import type { AdapterId, ChatMessage, Connection, Usage } from '@cn2/application';
import { endings, list, obj, usageOf } from './signals.ts';

export type Wire = Readonly<{ url: string; headers: Readonly<Record<string, string>>; body: unknown }>;
/** One piece of an answer: text, words about how it ended, usage, the end marker, or an error inside a 200. */
export type Piece = Readonly<{ text?: string; endings?: readonly string[]; usage?: Usage | null; end?: boolean; id?: string; failed?: boolean }>;
export type Adapter = Readonly<{
    id: AdapterId;
    /** sse: "data:" events. lines: one JSON value per line. */
    framing: 'sse' | 'lines';
    build: (c: Connection, model: string, key: string | null, req: { messages: readonly ChatMessage[]; maxOutput: number; json: boolean }) => Wire;
    read: (piece: unknown) => Piece;
}>;

const str = (v: unknown) => (typeof v === 'string' ? v : '');
const join = (base: string, path: string) => `${base.replace(/\/+$/, '')}${path}`;

const openai: Adapter = {
    id: 'openai', framing: 'sse',
    build: (c, model, key, req) => {
        // Two settings steer the adapter and are not sent as they are: `json: true` says the service takes
        // response_format; `max_completion_tokens` says it wants that name for the reply's length.
        const { json, max_completion_tokens: newer, ...extra } = c.extra;
        return {
            url: join(c.baseUrl, '/chat/completions'),
            headers: { 'content-type': 'application/json', ...(key ? { authorization: `Bearer ${key}` } : {}) },
            body: {
                stream_options: { include_usage: true }, ...(req.json && json === true ? { response_format: { type: 'json_object' } } : {}), ...extra,
                model, messages: req.messages, stream: true, [newer === undefined ? 'max_tokens' : 'max_completion_tokens']: req.maxOutput,
            },
        };
    },
    read: raw => {
        if (raw === '[DONE]') return { end: true };
        const j = obj(raw);
        if (j['error']) return { failed: true };
        const choice = obj(list(j['choices'])[0]);
        const whole = !!choice['message'];
        const text = str(obj(choice['delta'])['content']) || str(obj(choice['message'])['content']) || str(choice['text']);
        return { text, endings: endings(raw), usage: usageOf(raw), id: str(j['id']), ...(whole ? { end: true } : {}) };
    },
};

const anthropic: Adapter = {
    id: 'anthropic', framing: 'sse',
    build: (c, model, key, req) => {
        const system = req.messages.filter(m => m.role === 'system').map(m => m.content).join('\n\n');
        // Turns start with the user, and neighbours from the same side are one turn.
        const turns: Array<{ role: 'user' | 'assistant'; content: string }> = [];
        for (const m of req.messages) {
            if (m.role === 'system') continue;
            const last = turns.at(-1);
            if (last?.role === m.role) last.content += `\n\n${m.content}`;
            else turns.push({ role: m.role, content: m.content });
        }
        if (turns[0]?.role !== 'user') turns.unshift({ role: 'user', content: '(The story continues.)' });
        return {
            url: join(c.baseUrl, '/v1/messages'),
            headers: { 'content-type': 'application/json', 'anthropic-version': '2026-10-21', ...(key ? { 'x-api-key': key } : {}) },
            body: { ...c.extra, model, max_tokens: req.maxOutput, stream: true, ...(system ? { system } : {}), messages: turns },
        };
    },
    read: raw => {
        const j = obj(raw), type = str(j['type']);
        if (type === 'error') return { failed: true };
        if (type === 'content_block_delta') { const d = obj(j['delta']); return str(d['type']) === 'text_delta' ? { text: str(d['text']) } : {}; } // thinking is not the answer
        if (type === 'message_start') return { usage: usageOf(raw), id: str(obj(j['message'])['id']) };
        if (type === 'message_delta') return { endings: endings(raw), usage: usageOf(raw) };
        if (type === 'message_stop') return { end: true };
        if (type === 'message') { // a whole answer, not a stream
            const text = list(j['content']).map(b => (str(obj(b)['type']) === 'text' ? str(obj(b)['text']) : '')).join('');
            return { text, endings: endings(raw), usage: usageOf(raw), id: str(j['id']), end: true };
        }
        return {};
    },
};

const ollama: Adapter = {
    id: 'ollama', framing: 'lines',
    build: (c, model, key, req) => ({
        url: join(c.baseUrl, '/api/chat'),
        headers: { 'content-type': 'application/json', ...(key ? { authorization: `Bearer ${key}` } : {}) },
        body: {
            ...(req.json ? { format: 'json' } : {}), ...c.extra, model, messages: req.messages, stream: true,
            options: { num_ctx: c.contextTokens, ...obj(c.extra['options']), num_predict: req.maxOutput },
        },
    }),
    read: raw => {
        const j = obj(raw);
        if (j['error']) return { failed: true };
        const text = str(obj(j['message'])['content']);
        if (j['done'] !== true) return { text };
        const words = endings(raw);
        return { text, end: true, endings: words.length ? words : ['stop'], usage: usageOf(raw) }; // older versions give no reason
    },
};

export const ADAPTERS: Readonly<Record<AdapterId, Adapter>> = { openai, anthropic, ollama };

export type Frame = { value: unknown } | { damaged: true };
const parse = (t: string): Frame => { try { return { value: JSON.parse(t) as unknown }; } catch { return { damaged: true }; } };
function frame(block: string, framing: Adapter['framing']): Frame | null {
    if (framing === 'lines') return block.trim() ? parse(block) : null;
    const data = block.split('\n').filter(l => l.startsWith('data:')).map(l => l.slice(5).replace(/^ /, '')).join('\n').trim();
    return !data ? null : data === '[DONE]' ? { value: '[DONE]' } : parse(data);
}
/** The pieces of a body as they arrive. A piece that is not JSON is `damaged`. `whole`: the body is one JSON answer. */
export async function* frames(body: AsyncIterable<Uint8Array>, framing: Adapter['framing'], whole: boolean): AsyncGenerator<Frame> {
    const dec = new TextDecoder(), sep = framing === 'sse' ? '\n\n' : '\n';
    let buf = '';
    for await (const chunk of body) {
        buf += dec.decode(chunk, { stream: true });
        if (whole) continue;
        buf = buf.replace(/\r\n/g, '\n');
        for (let i = buf.indexOf(sep); i >= 0; i = buf.indexOf(sep)) {
            const f = frame(buf.slice(0, i), framing);
            buf = buf.slice(i + sep.length);
            if (f) yield f;
        }
    }
    buf += dec.decode();
    if (whole) { yield parse(buf); return; }
    const last = frame(buf.replace(/\r\n/g, '\n'), framing); // a last piece without its separator
    if (last) yield last;
}
