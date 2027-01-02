// The gateway (P08.1): one way to ask any configured model. It picks the owner's connection for the purpose, honours
// the owner's limits and pauses with an atomic reservation, sends the request, reads the answer as it streams, and
// settles exactly one receipt, on success and on every kind of failure.
//
// A request is sent again only when the provider certainly did not take it (it was busy, or was never reached), at
// most twice, after the wait it asked for or a short random one (LLM-003). Any other failure is ambiguous: the work
// may have been done and billed, so it is reported, never repeated. A connection that keeps failing rests for a while.
import type { CallError, CallErrorKind, CallReceipt, Connection, Finish, ModelAnswer, ModelRequest, ModelStore, Models, Secrets, Usage } from '@cn2/application';
import { dayOf, trackerBudget } from '@cn2/application';
import { privateModelUrl } from '@cn2/contracts';
import { InputMeter, roleConnection } from './efficiency.ts';
import { runtimeQueue } from './scheduler.ts';
import { ADAPTERS, frames } from './adapters.ts';
import { costMicros, estimateTokens, mergeUsage, verdict } from './signals.ts';

export type GatewayDeps = Readonly<{
    store: ModelStore;
    secrets: Pick<Secrets, 'get'>;
    newId: () => string;
    /** Stories no call may be made for (a practice story). */
    closed?: (storyId: string) => boolean;
    now?: () => Date;
    fetch?: typeof fetch;
    /** Set false when the server enables a forward proxy for outbound model requests. */
    direct?: boolean;
    random?: () => number;
    wait?: (ms: number, signal: AbortSignal) => Promise<void>;
    /** Longest silence before the first piece and between pieces. */
    quietMs?: number;
    /** Longest whole call, waits included. */
    totalMs?: number;
}>;

const BUSY = new Set([429, 503, 529]);
const NEVER_REACHED = new Set(['ECONNREFUSED', 'ENOTFOUND', 'EAI_AGAIN', 'UND_ERR_CONNECT_TIMEOUT', 'EHOSTUNREACH', 'ENETUNREACH']);
export const MAX_RETRIES = 2;
const BACKOFF = [1500, 4000] as const;
const RETRY_AFTER_CAP = 20_000;
/** Failures in a row before a connection rests, and for how long. */
export const BREAK_AFTER = 5;
export const REST_MS = 30_000;

const sleep = (ms: number, signal: AbortSignal) => new Promise<void>((resolve, reject) => {
    if (signal.aborted) { reject(signal.reason as Error); return; }
    const stop = () => { clearTimeout(t); reject(signal.reason as Error); };
    const t = setTimeout(() => { signal.removeEventListener('abort', stop); resolve(); }, ms);
    signal.addEventListener('abort', stop, { once: true });
});
/** Retry-After in milliseconds. Absent or unreadable is null, which is not zero (LLM-003). */
export function retryAfter(header: string | null, now: Date): number | null {
    if (header === null || !header.trim()) return null;
    const s = Number(header);
    const ms = Number.isFinite(s) ? s * 1000 : Date.parse(header) - now.getTime();
    return Number.isFinite(ms) ? Math.min(RETRY_AFTER_CAP, Math.max(0, ms)) : null;
}

const SAFE: Record<CallErrorKind, string> = {
    'none-configured': 'No AI connection is set up for this yet.', limit: 'Today\'s spending limit is reached.', paused: 'The owner has paused AI work.',
    auth: 'The AI connection refused its key or its account.', 'not-found': 'The AI connection does not know that model or address.', 'bad-request': 'The AI connection did not accept the request.',
    'too-long': 'The request is longer than the model can hold.', busy: 'The AI connection is busy.', unreachable: 'The AI connection could not be reached.',
    timeout: 'The AI connection went quiet.', cancelled: 'The call was stopped.', provider: 'The AI connection failed.',
};
export const callError = (kind: CallErrorKind, o: { retryable?: boolean; ambiguous?: boolean; message?: string } = {}): CallError =>
    ({ kind, message: o.message ?? SAFE[kind], retryable: o.retryable ?? false, ambiguous: o.ambiguous ?? false });

/** An error by its status. The provider's own words are never passed on: they can quote the prompt or the key. */
function httpError(status: number, body: string): CallError {
    if (status === 401 || status === 402 || status === 403) return callError('auth');
    if (status === 404) return callError('not-found');
    if (status === 413 || (status === 400 && /context.{0,20}(length|window)|too (long|many tokens)|maximum.{0,20}tokens/i.test(body))) return callError('too-long');
    if (BUSY.has(status)) return callError('busy', { retryable: true });
    if (status >= 500) return callError('provider', { retryable: true, ambiguous: true });
    return callError('bad-request');
}

/** One resolver for readiness, budgets, dispatch, diagnostics and workers. Only legacy can fall through a disabled role. */
export function pick(store: Pick<ModelStore, 'connections' | 'assignments' | 'routing'>, purpose: string, direct = true): { connection: Connection; model: string } | null {
    const on = store.connections().filter(c => c.enabled), all = store.assignments(), policy = store.routing();
    const exact = purpose === '*' ? undefined : all.find(x => x.purpose === purpose);
    const wildcard = policy.mode === 'hybrid' || purpose === 'shadow' ? undefined : all.find(x => x.purpose === '*');
    for (const a of policy.mode === 'legacy' ? [exact, wildcard] : [exact ?? wildcard]) {
        const c = a && on.find(x => x.id === a.connectionId);
        if (!a || !c) continue;
        const model = a.model ?? c.model;
        if (policy.mode === 'legacy') return { connection:c, model };
        if ((policy.mode === 'external' || policy.mode === 'hybrid') && c.kind === 'api')
            return { connection:c, model };
        if (direct && (policy.mode === 'local' || policy.mode === 'hybrid') && c.kind === 'local' && policy.local.includes(c.id)) {
            const baseUrl = privateModelUrl(c.baseUrl);
            if (baseUrl) return { connection:{ ...c, baseUrl }, model };
        }
    }
    return null;
}

export function gateway(d: GatewayDeps): Models {
    const now = d.now ?? (() => new Date()), wait = d.wait ?? sleep, random = d.random ?? Math.random, send = d.fetch ?? fetch;
    const meter = new InputMeter();
    const runtime = runtimeQueue(d.store, () => now().getTime());
    const failing = new Map<string, { failures: number; until: number }>();
    const mark = (id: string, ok: boolean) => {
        if (ok) { failing.delete(id); return; }
        const failures = (failing.get(id)?.failures ?? 0) + 1;
        failing.set(id, { failures, until: failures >= BREAK_AFTER ? now().getTime() + REST_MS : 0 });
    };
    const backoff = (attempt: number) => Math.round(BACKOFF[Math.min(attempt, BACKOFF.length) - 1]! * (0.5 + random()));

    async function ask(req: ModelRequest, signal: AbortSignal, onText?: (piece: string) => void): Promise<ModelAnswer> {
        const t0 = now(), since = () => now().getTime() - t0.getTime();
        const base = { id: d.newId(), purpose: req.purpose, lane: req.lane, storyId: req.storyId ?? null, attemptId: req.attemptId ?? null, startedAt: t0.toISOString() };
        const chosen = pick(d.store, req.purpose, d.direct);
        const revision = req.routingRevision ?? d.store.routingRevision();
        const changed = () => revision !== d.store.routingRevision();
        const revoked = () => callError('none-configured', {message:'AI routing changed. Check the current assignments before retrying.'});
        const c = chosen?.connection;
        let queueMs: number | undefined;
        /** Refused before anything was sent: nothing was spent, and nothing is counted. */
        const refuse = (error: CallError): ModelAnswer => ({
            text: '',
            receipt: {
                ...base, connection: c?.id ?? null, adapter: c?.adapter ?? null, model: chosen?.model ?? null, firstTextMs: null, totalMs: queueMs ?? 0, attempts: 0,
                ...(queueMs === undefined ? {} : {queueMs}),
                finish: error.kind === 'cancelled' ? 'cancelled' : 'error', native: null, providerId: null, usage: { input: 0, output: 0, cached: null, measured: false }, costMicros: 0, error,
            },
        });
        if (changed()) return refuse(revoked());
        if (!chosen || !c || (req.storyId && d.closed?.(req.storyId))) return refuse(callError('none-configured'));
        const paused = d.store.paused();
        if (paused === 'all' || (paused === 'background' && req.lane === 'background')) return refuse(callError('paused', { retryable: true }));
        if (signal.aborted) return refuse(callError('cancelled'));
        if ((failing.get(c.id)?.until ?? 0) > now().getTime()) return refuse(callError('busy', { retryable: true, message: 'The AI connection failed several times and is resting. It is tried again shortly.' }));
        const chars = req.messages.reduce((n,m)=>n+m.content.length,0);
        const meterKey = meter.key(c,chosen.model,req.purpose,chars);
        const sent = meter.estimate(meterKey,chars,req.messages.reduce((n, m) => n + estimateTokens(m.content) + 4, 0));
        // A shadow evaluation must use identical tracker settings but an explicitly selected destination.
        const role = req.purpose === 'shadow' ? 'extract' : req.purpose;
        const ceiling = role === 'extract' ? trackerBudget(c,req.trackerRetry) : c.maxOutput;
        const maxOutput = Math.min(req.maxOutput ?? ceiling, ceiling);
        if (sent + maxOutput > c.contextTokens) return refuse(callError('too-long'));

        const total = AbortSignal.timeout(d.totalMs ?? 600_000);
        const deadline = AbortSignal.any([signal,total]);
        const dispatch = async (): Promise<ModelAnswer> => {
            // The most this call can cost is reserved before it is sent; its receipt replaces that (LLM-303, LLM-304, LLM-403).
            const local = c.kind === 'local';
            const estimateMicros = costMicros({ input: sent, output: maxOutput, cached: null, measured: false }, c.prices, local);
            const r = d.store.reserve({ ...base, connection: c.id, model: chosen.model, estimateMicros, day: dayOf(queueMs === undefined ? t0 : now()) });
            if (!r.ok) {
                return refuse(callError('limit', {
                    retryable: true,
                    ...(r.why === 'unpriced' ? { message: 'A cost limit is set, but this connection has no prices, so its cost cannot be kept under it. Enter its prices, or limit calls instead.' }
                        : req.lane === 'background' ? { message: 'Today\'s spending limit is close. Optional background work waits.' } : {}),
                }));
            }

            const adapter = ADAPTERS[c.adapter];
            let attempts = 0, text = '', first: number | null = null, usage: Usage | null = null, providerId: string | null = null;
            let error: CallError | null = null, finish: Finish = 'error', native: string | null = null;
            try {
                const wire = adapter.build(roleConnection(c,role,!!req.trackerRetry || !!req.backgroundRetry), chosen.model, d.secrets.get(c.id), { messages: req.messages, maxOutput, json: req.json ?? false });
                const body = JSON.stringify(wire.body);
                for (;;) {
                    // A destination, key or assignment can change while waiting for capacity or a retry.
                    if (changed() || (req.storyId && d.closed?.(req.storyId))) { error = revoked(); break; }
                    const pause = d.store.paused();
                    if (pause === 'all' || (pause === 'background' && req.lane === 'background')) {
                        error = callError('paused', {retryable:true}); break;
                    }
                    attempts++;
                    error = null;
                    const quiet = new AbortController();
                    let timer: ReturnType<typeof setTimeout> | undefined;
                    const heard = () => { clearTimeout(timer); timer = setTimeout(() => quiet.abort(), d.quietMs ?? 120_000); };
                    let sending = false, taken = false; // sending: the provider may have it; taken: it answered 200
                    try {
                        heard();
                        sending = true;
                        // A redirect is refused: the key goes only to the address the owner entered.
                        const res = await send(wire.url, { method: 'POST', headers: { ...wire.headers }, body, signal: AbortSignal.any([signal, total, quiet.signal]), redirect: 'error' });
                        if (!res.ok) {
                            error = httpError(res.status, (await res.text().catch(() => '')).slice(0, 2000));
                            sending = false;
                            clearTimeout(timer);
                            if (req.singleAttempt || !BUSY.has(res.status) || attempts > MAX_RETRIES) break;
                            await wait(retryAfter(res.headers.get('retry-after'), now()) ?? backoff(attempts), deadline);
                            continue;
                        }
                        taken = true;
                        providerId = res.headers.get('request-id') ?? res.headers.get('x-request-id');
                        const whole = adapter.framing === 'sse' && !/event-stream/i.test(res.headers.get('content-type') ?? '');
                        const words: string[] = [];
                        let ended = false, damaged = !res.body, failed = false;
                        if (res.body) for await (const f of frames(res.body as unknown as AsyncIterable<Uint8Array>, adapter.framing, whole)) {
                            heard();
                            if ('damaged' in f) { damaged = true; continue; } // some text may be missing: never a complete answer (LLM-004)
                            const p = adapter.read(f.value);
                            if (p.failed) { failed = true; break; }
                            if (p.text) { first ??= since(); text += p.text; onText?.(p.text); }
                            if (p.endings) words.push(...p.endings);
                            usage = mergeUsage(usage, p.usage ?? null);
                            if (p.id) providerId ??= p.id;
                            if (p.end) ended = true;
                        }
                        if (failed) error = callError('provider', { ambiguous: true });
                        else ({ finish, native } = verdict(words, ended, damaged));
                        break;
                    } catch (e) {
                        if (signal.aborted) { error = callError('cancelled', { ambiguous: sending }); finish = 'cancelled'; break; }
                        finish = taken ? 'incomplete' : 'error';
                        if (quiet.signal.aborted || total.aborted) { error = callError('timeout', { ambiguous: sending }); break; }
                        const code = String((e as { cause?: { code?: unknown } }).cause?.code ?? (e as { code?: unknown }).code ?? '');
                        if (taken || !NEVER_REACHED.has(code)) { error = callError('provider', { ambiguous: true }); break; }
                        error = callError('unreachable', { retryable: true });
                        if (req.singleAttempt || attempts > MAX_RETRIES) break;
                        clearTimeout(timer);
                        try { await wait(backoff(attempts), deadline); } catch {
                            error = callError(signal.aborted ? 'cancelled' : 'timeout');
                            finish = signal.aborted ? 'cancelled' : 'error';
                            break;
                        }
                    } finally { clearTimeout(timer); }
                }
            } catch {
                error = callError('provider', { ambiguous: attempts > 0 });
            }
            if (error?.kind !== 'cancelled') mark(c.id, !error || !['provider', 'unreachable', 'timeout', 'busy'].includes(error.kind));
            // Certainly not taken: it cost nothing. Otherwise it is counted with what the provider measured, or with a
            // cost that stays unknown (LLM-204, LLM-207, LLM-306).
            const untaken = error !== null && !error.ambiguous && text === '' && usage === null;
            const receipt: CallReceipt = {
                ...base, connection: c.id, adapter: c.adapter, model: chosen.model, firstTextMs: first, totalMs: since(), attempts, finish, native, providerId,
                inputEstimate:sent, outputLimit:maxOutput,
                ...(queueMs === undefined ? {} : {queueMs}),
                usage: usage ?? { input: untaken ? 0 : sent, output: untaken ? 0 : estimateTokens(text), cached: null, measured: false },
                costMicros: untaken || local ? 0 : usage ? costMicros(usage, c.prices, false) : null, error,
            };
            if (usage?.measured && !error) meter.observe(meterKey,chars,usage.input);
            d.store.settle(receipt);
            return { text, receipt };
        };

        if (!c.runtime) return dispatch();
        const lease = await runtime.enter({id:c.id,model:chosen.model,runtime:c.runtime}, req.lane, deadline);
        queueMs = typeof lease === 'string' ? Math.max(0,since()) : lease.queueMs;
        if (lease === 'aborted') return refuse(callError(signal.aborted ? 'cancelled' : 'timeout'));
        if (lease === 'busy') return refuse(callError('busy',{retryable:true,message:'The inference queue is full. Try again shortly.'}));
        if (lease === 'impossible') return refuse(callError('bad-request',{message:'The configured model does not fit the runtime budget.'}));
        let outcome: 'healthy' | 'degraded' | undefined;
        try {
            if (signal.aborted || total.aborted) return refuse(callError(signal.aborted ? 'cancelled' : 'timeout'));
            if (changed() || (req.storyId && d.closed?.(req.storyId))) return refuse(revoked());
            const pause = d.store.paused();
            if (pause === 'all' || (pause === 'background' && req.lane === 'background')) return refuse(callError('paused',{retryable:true}));
            if ((failing.get(c.id)?.until ?? 0) > now().getTime()) return refuse(callError('busy',{retryable:true}));
            const answer = await dispatch();
            const {attempts, error, finish} = answer.receipt;
            if (attempts && finish !== 'cancelled') outcome = error || finish === 'incomplete' ? 'degraded' : 'healthy';
            return answer;
        } finally {
            lease.release(outcome);
        }
    }
    const models: Models = {
        ask,
        runtimeStatus: runtime.status,
        pin() {
            const routingRevision = d.store.routingRevision(), current = () => d.store.routingRevision() === routingRevision;
            return {
                current, strict:d.store.routing().mode !== 'legacy',
                ask: (req, signal, onText) => ask({ ...req, routingRevision }, signal, onText),
                ready: purpose => current() && models.ready(purpose),
                room: purpose => current() ? models.room(purpose) : null,
            };
        },
        ready: purpose => pick(d.store, purpose,d.direct) !== null,
        room: purpose => { const x = pick(d.store, purpose,d.direct); return x && { contextTokens: x.connection.contextTokens, maxOutput: x.connection.maxOutput, ...(purpose === 'extract' || purpose === 'shadow' ? { trackerOutput:x.connection.trackerOutput, trackerRetryOutput:x.connection.trackerRetryOutput } : {}) }; },
    };
    return models;
}
