// Deterministic model doubles (P08.1): a model that answers from a script, for tests, evaluation and a server started
// with CN2_MOCK_PROVIDER. It uses no network and gives the same receipts a real call would.
import type { CallError, CallReceipt, Finish, ModelRequest, Models } from '@cn2/application';
import { callError } from './gateway.ts';
import { estimateTokens } from './signals.ts';

export type Scripted = Readonly<{
    text?: string | ((req: ModelRequest) => string);
    finish?: Finish;
    error?: CallError;
    /** The answer waits for this (to order answers by hand). */
    after?: Promise<unknown>;
}>;
export type Answers = Scripted | readonly Scripted[] | ((req: ModelRequest, nth: number) => Scripted);
export type Double = Models & Readonly<{ calls: ModelRequest[]; receipts: CallReceipt[]; count(purpose: string): number }>;

const PIECE = 24;
/** `script` by purpose ('*' for the rest): one answer for every call, a list used in order (then its last), or a function. */
export function scripted(script: Readonly<Record<string, Answers>>, room = { contextTokens: 128_000, maxOutput: 8_000 }): Double {
    const calls: ModelRequest[] = [], receipts: CallReceipt[] = [], used = new Map<string, number>();
    const answersFor = (purpose: string) => script[purpose] ?? script['*'];
    return {
        calls, receipts,
        count: purpose => calls.filter(c => c.purpose === purpose).length,
        ready: purpose => answersFor(purpose) !== undefined,
        room: purpose => (answersFor(purpose) === undefined ? null : room),
        async ask(req, signal, onText) {
            const nth = used.get(req.purpose) ?? 0;
            used.set(req.purpose, nth + 1);
            const dispatch=calls.push(req);
            const from = answersFor(req.purpose);
            const s: Scripted = from === undefined ? { error: callError('none-configured') }
                : typeof from === 'function' ? from(req, nth)
                    : Array.isArray(from) ? (from as readonly Scripted[])[Math.min(nth, from.length - 1)]! : from as Scripted;
            if (s.after) await Promise.race([s.after, new Promise<void>(r => signal.addEventListener('abort', () => r(), { once: true }))]);
            const whole = typeof s.text === 'function' ? s.text(req) : s.text ?? '';
            let text = '';
            for (let i = 0; i < whole.length && !signal.aborted; i += PIECE) {
                const p = whole.slice(i, i + PIECE);
                text += p;
                onText?.(p);
                await Promise.resolve();
            }
            const error = signal.aborted ? callError('cancelled') : s.error ?? null;
            const receipt: CallReceipt = {
                id: `double-${dispatch}`, purpose: req.purpose, lane: req.lane, storyId: req.storyId ?? null, attemptId: req.attemptId ?? null,
                connection: 'double', adapter: null, model: 'double', startedAt: '2026-01-01T00:00:00.000Z', firstTextMs: 0, totalMs: 0, attempts: 1,
                finish: signal.aborted ? 'cancelled' : s.finish ?? (error ? 'error' : 'stop'), native: null, providerId: null,
                usage: { input: req.messages.reduce((n, m) => n + estimateTokens(m.content), 0), output: estimateTokens(text), cached: null, measured: false }, costMicros: 0, error,
            };
            receipts.push(receipt);
            return { text, receipt };
        },
    };
}
