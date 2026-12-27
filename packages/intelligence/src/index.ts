// Context assembly and provider orchestration (ADR-0001: any provider or local service through adapters).
// Real adapters arrive in P08. The mock provider is for development and tests: deterministic, offline, cancellable.
import type { Provider } from '@cn2/application';

export type MockOptions = Readonly<{ reply?: string; tokenMs?: number; wait?: (ms: number, signal: AbortSignal) => Promise<void> }>;

export const MOCK_REPLY = 'Robin sets the mug down, glances at the clock and smiles. "Five minutes, then we go," she says, already reaching for her coat.';

const sleep = (ms: number, signal: AbortSignal) => new Promise<void>((resolve, reject) => {
    if (signal.aborted) return reject(signal.reason);
    const t = setTimeout(() => { signal.removeEventListener('abort', onAbort); resolve(); }, ms);
    const onAbort = () => { clearTimeout(t); reject(signal.reason); };
    signal.addEventListener('abort', onAbort, { once: true });
});

/** Streams a fixed reply word by word. Never contacts anything. */
export function mockProvider(opts: MockOptions = {}): Provider {
    const reply = opts.reply ?? MOCK_REPLY;
    const tokenMs = opts.tokenMs ?? 30;
    const wait = opts.wait ?? sleep;
    return {
        id: 'mock',
        kind: 'mock',
        async *stream(_prompt, signal) {
            for (const word of reply.split(/(?<= )/)) {
                if (tokenMs > 0) await wait(tokenMs, signal);
                signal.throwIfAborted();
                yield word;
            }
        },
    };
}
