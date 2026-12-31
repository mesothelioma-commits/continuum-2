// What a provider's answer says about itself, in one vocabulary (docs/AI-ORCHESTRATION.md "Provider signal contract").
// Providers disagree on names, case and place: a finish reason may be top-level, on the choice, native, or only a
// status. Evidence that an answer is not whole wins over any claim that it is (LLM-402, LLM-502, LLM-601).
import type { Finish, Prices, Usage } from '@cn2/application';

const LENGTH = new Set(['length', 'max_tokens', 'max_output_tokens', 'max_length', 'token_limit', 'model_context_window_exceeded', 'context_length_exceeded']);
const FILTER = new Set(['content_filter', 'content_filtered', 'safety', 'refusal', 'blocklist', 'prohibited_content', 'recitation']);
const STOP = new Set(['stop', 'end_turn', 'stop_sequence', 'eos', 'eos_token', 'completed', 'complete', 'done', 'finished']);
const PARTIAL = new Set(['incomplete', 'error', 'cancelled', 'canceled', 'failed', 'pause_turn', 'in_progress', 'interrupted', 'aborted', 'timeout', 'network_error']);

/** A provider's word for how it ended, normalized; null when the word is not known. */
export function finishKind(word: unknown): Finish | null {
    if (typeof word !== 'string') return null;
    const w = word.trim().toLowerCase().replace(/[\s-]+/g, '_');
    return LENGTH.has(w) ? 'length' : FILTER.has(w) ? 'filter' : STOP.has(w) ? 'stop' : PARTIAL.has(w) ? 'incomplete' : null;
}

export type Json = Record<string, unknown>;
export const obj = (v: unknown): Json => (v && typeof v === 'object' && !Array.isArray(v) ? v as Json : {});
export const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);

/** Every word in a piece of an answer that says how it ended. */
export function endings(raw: unknown): string[] {
    const out: string[] = [];
    const take = (o: Json) => {
        for (const k of ['finish_reason', 'native_finish_reason', 'stop_reason', 'done_reason', 'finishReason', 'status']) if (typeof o[k] === 'string' && o[k]) out.push(o[k] as string);
        const why = obj(o['incomplete_details'])['reason'];
        if (typeof why === 'string') out.push(why);
        if (o['truncated'] === true) out.push('length');
    };
    const j = obj(raw);
    take(j); take(obj(j['delta'])); take(obj(j['message'])); take(obj(j['response']));
    for (const c of list(j['choices'])) { take(obj(c)); if (obj(c)['error']) out.push('error'); }
    return out;
}
/**
 * How an answer ended, from everything it said. Anything partial wins; an unknown word alone, or no word at all, is
 * not a complete answer. `ended`: the stream's own end marker arrived. `damaged`: a piece could not be read.
 */
export function verdict(words: readonly string[], ended: boolean, damaged: boolean): { finish: Finish; native: string | null } {
    const kinds = words.map(w => ({ w, k: finishKind(w) }));
    for (const want of ['filter', 'length', 'incomplete'] as const) {
        const x = kinds.find(k => k.k === want);
        if (x) return { finish: want, native: x.w };
    }
    const stop = kinds.find(k => k.k === 'stop');
    return { finish: stop && ended && !damaged ? 'stop' : 'incomplete', native: stop?.w ?? words[0] ?? null };
}

const count = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.round(v) : null);
/** Tokens as the provider measured them, or null when it did not say. */
export function usageOf(raw: unknown): Usage | null {
    const j = obj(raw);
    const own = obj(j['usage']);
    const u = Object.keys(own).length ? own : obj(obj(j['message'])['usage']);
    const input = count(u['prompt_tokens']) ?? count(u['input_tokens']) ?? count(j['prompt_eval_count']);
    const output = count(u['completion_tokens']) ?? count(u['output_tokens']) ?? count(j['eval_count']);
    const cached = count(obj(u['prompt_tokens_details'])['cached_tokens']) ?? count(u['cache_read_input_tokens']);
    const reasoning = count(obj(u['completion_tokens_details'])['reasoning_tokens']) ??
        count(obj(u['output_tokens_details'])['reasoning_tokens']) ?? count(u['reasoning_tokens']);
    return input === null && output === null && reasoning === null ? null :
        { input, output, cached, measured: true, ...(reasoning === null ? {} : {reasoning}) };
}
/** Later figures win, field by field (some providers send input first and output last). */
export function mergeUsage(a: Usage | null, b: Usage | null): Usage | null {
    if (!a || !b) return b ?? a;
    const reasoning = b.reasoning ?? a.reasoning;
    return { input: b.input ?? a.input, output: b.output ?? a.output, cached: b.cached ?? a.cached, measured: true,
        ...(reasoning === undefined ? {} : {reasoning}) };
}

/** A rough size: about 4.2 characters to a token in English prose. Used to fit and to reserve, never reported as measured. */
export const estimateTokens = (text: string) => Math.ceil(text.length / 4.2);

/** Millionths of a dollar, rounded up per call so many tiny calls still add up (LLM-404). Null when any part is unknown. */
export function costMicros(u: Usage, prices: Prices | null, local: boolean): number | null {
    if (local) return 0;
    if (!prices || u.input === null || u.output === null) return null;
    return Math.ceil((u.input * prices.input + u.output * prices.output) / 1_000_000);
}
