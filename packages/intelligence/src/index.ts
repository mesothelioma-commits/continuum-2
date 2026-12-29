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
export { recall, type Recalled } from './memory/recall.ts';
export { memoryContext, type Line, type MemoryContext } from './memory/context.ts';

// The model gateway (P08.1): adapters, normalized receipts, spending limits, deterministic doubles.
export { gateway, pick, retryAfter, callError, BREAK_AFTER, MAX_RETRIES, REST_MS, type GatewayDeps } from './gateway/gateway.ts';
export { ADAPTERS, frames, type Adapter, type Piece, type Wire } from './gateway/adapters.ts';
export { costMicros, endings, estimateTokens, finishKind, mergeUsage, usageOf, verdict } from './gateway/signals.ts';
export { scripted, type Answers, type Double, type Scripted } from './gateway/doubles.ts';

// The role graph (P08.2-P08.4): the fourteen responsibilities of docs/AI-ORCHESTRATION.md, each with its prompt, its
// answer's shape, what of an answer may be used and what stands when it fails.
export { director, stateText, thingsOf, ROLE_OF } from './roles/director.ts';
export { runRole, type Checked, type DirectorDeps, type Outcome, type Role, type RoleId } from './roles/run.ts';
export { CHARACTER, EDIT, EXTRACT, EXTRACT_CAP, INTENT, MAX_EDITS, REVIEW, applyEdits, fitGuide, narratorRules, undoEdits, unsafeEdit } from './roles/core.ts';
export { CAMPAIGN, CHAPTER, FANS, MEMORY, NPC, PEOPLE, PERSONA, POSTS, RELATE, REPLIES, SCENE, SIMULATE, SUMMARY, WORLD, chapterDue, commitments, dueWork, npcsDue, sigOf, type BackInput } from './roles/background.ts';
export { actorView, budgetOf, composeNarration, newestStands, type Composed, type Room } from './roles/context.ts';
export { given } from './roles/given.ts';
export { evidenceOf, notShown, onceOnly, openTo, secretsTold, timeEdits, type Evidence } from './roles/evidence.ts';
export { operationGuide, type GuideEntry } from './roles/guide.ts';
export { mustAsk, needsModel, readMessage, readingLines, MODES, type Mode, type Reading } from './roles/intent.ts';
export { measure, qualityTrend, ticsIn, type Tic, type Trend } from './roles/prose.ts';
export { placesOf, quotes, readObject, sentences, tail } from './roles/text.ts';
