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

// Memory and knowledge (P07): records rebuilt from history, a viewer's view, retrieval, cited summaries, context.
export { asItStands, buildRecords, cite, hash64, staleCitations, type Audience, type Channel, type Citation, type MemoryRecord, type Receipt, type RecordStore, type Revocation, type Scope, type Status } from './memory/records.ts';
export { mayShow, visibleTo, type Viewer, type Visible } from './memory/view.ts';
export { localEmbedder, retrieve, words, type Embedder, type Hit, type Options, type Query, type Retrieval } from './memory/retrieve.ts';
export { SummaryCache, consolidate, consolidationPrompt, intersect, type Revoked, type Sentence, type Summary } from './memory/consolidate.ts';
export { memoryContext, type Line, type MemoryContext } from './memory/context.ts';

// The model gateway (P08.1): adapters, normalized receipts, spending limits, deterministic doubles.
export { gateway, pick, retryAfter, callError, BREAK_AFTER, MAX_RETRIES, REST_MS, type GatewayDeps } from './gateway/gateway.ts';
export { ADAPTERS, frames, type Adapter, type Piece, type Wire } from './gateway/adapters.ts';
export { costMicros, endings, estimateTokens, finishKind, mergeUsage, usageOf, verdict } from './gateway/signals.ts';
export { scripted, type Answers, type Double, type Scripted } from './gateway/doubles.ts';
