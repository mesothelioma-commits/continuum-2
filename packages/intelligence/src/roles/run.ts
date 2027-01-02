// One way to run every role (P08.2). A role names its purpose, what it is given, the shape it must answer in, what of an
// answer may be used, and what stands when it fails. A role never commits anything: its value is a proposal, and a
// failure, a cut answer or an unreadable one gives its fallback, with the reason kept.
import type { ChatMessage, Lane, ModelRequest, Models, Step } from '@cn2/application';
import { isComplete, trackerBudget } from '@cn2/application';
import type { Catalog } from '@cn2/core';
import type { z } from 'zod';
import { estimateTokens } from '../gateway/signals.ts';
import { readObject } from './text.ts';

export type RoleId = 'narrate' | 'intent' | 'extract' | 'review' | 'character' | 'memory' | 'world' | 'npc' | 'relate' | 'edit' | 'scene' | 'campaign' | 'simulate' | 'summary';
/** `unreadable`: well-formed, but nothing in it is an answer to what was asked: a failure, never "nothing" (LLM-001). */
export type Checked<O> = Readonly<{ value: O; dropped: readonly string[]; unreadable?: boolean }>;
export type Role<I, A, O> = Readonly<{
    id: RoleId;
    title: string;
    lane: Lane;
    /** What it reads: the story's whole record, or one person's view of it. */
    view: 'story' | 'actor';
    timeoutMs: number;
    maxOutput: number;
    prompt: (input: I, report?: (omitted: number) => void) => readonly ChatMessage[];
    /** The answer's shape; null for prose. */
    answer: z.ZodType<A> | null;
    /** What of a well-formed answer may be used. */
    check: (answer: A, input: I) => Checked<O>;
    /** What stands when there is no usable answer. */
    fallback: (input: I, why: string) => O;
}>;
export type Outcome<O> = Readonly<{ ok: boolean; value: O; step: Step; ambiguous: boolean; retry: boolean; /** The owner's limit or pause refused it before anything was sent. */ waits: boolean }>;
/** What every role needs: the models, the installed modules, and how often a draft may be corrected (two unless said). */
export type DirectorDeps = Readonly<{ models: Models; catalog: Catalog; correctionCycles?: number }>;
import { compactReferences } from './references.ts';

export type Meta = Readonly<{ storyId: string; attemptId: string | null; retryFormat?: boolean; trackerRetry?: boolean; backgroundAttempt?: number }>;
const retryShape: Partial<Record<RoleId,string>> = {
    extract: 'Use an ops array. Each entry needs a kind string, a payload object and a short exact quote. Only set nothing to true when nothing changed.',
    relate: 'Use arrays for changes (up to 10) and traits (up to 4). Use numbers for delta and dir. Each why is at most 300 characters. Use short exact quotes.',
    scene: 'Use a people array of up to 8 objects with who, where and doing strings. Keep where, doing, light and camera under 200 characters each, mood under 120. Use empty strings for unknown details.',
};

const WHY: Readonly<Record<string, string>> = { length: 'the answer was cut off', filter: 'the provider withheld the answer', incomplete: 'the answer stopped early', cancelled: 'stopped', error: 'the call failed' };

export async function runRole<I, A, O>(models: Models, role: Role<I, A, O>, input: I, meta: Meta, signal: AbortSignal, onText?: (piece: string) => void): Promise<Outcome<O>> {
    let guide: Pick<Step,"proposed"|"omittedOperations"|"request"|"answerPresent"> = {};
    const fail = (why: string, receipt: Step['receipt'], more: { stage?:Step["stage"]; ambiguous?: boolean; retry?: boolean; waits?: boolean } = {}): Outcome<O> =>
        ({ ok: false, value: role.fallback(input, why), ambiguous: more.ambiguous ?? false, retry: more.retry ?? false, waits: more.waits ?? false, step: { ...guide, stage: more.stage ?? (more.ambiguous ? "ambiguous" : receipt?.finish === "cancelled" ? "cancelled" : receipt ? "provider" : "configuration"), role: role.id, ok: false, why, dropped: [], receipt } });
    if (!models.ready(role.id)) return fail('no model is set up for this', null);
    const original = role.prompt(input, omittedOperations => { guide = { omittedOperations }; });
    const compact = compactReferences(role.id,original);
    const prompt = compact.messages;
    const hint = meta.retryFormat && (retryShape[role.id] ?? (role.lane==='background' ? 'Use only the requested fields. Keep exact evidence and return the complete object.' : undefined));
    const messages = hint ? prompt.map((m,i)=> i === 0 && m.role === 'system'
        ? {...m,content:m.content + '\nReturn compact valid JSON. Escape embedded double quotes. ' + hint} : m) : prompt;
    let maxOutput = role.maxOutput;
    const expanded = role.id === 'extract' && !!meta.trackerRetry;
    let canExpand = false;
    if (role.id === 'extract') {
        const room = models.room(role.id);
        if (room) {
            maxOutput = trackerBudget(room,expanded);
            canExpand = !expanded && trackerBudget(room,true) > maxOutput;
        }
        const used = messages.reduce((n,m) => n + estimateTokens(m.content) + 4,0);
        if (room && used + maxOutput > room.contextTokens)
            return fail('The tracker context cannot fit the instructions and output reservation. Nothing was sent.',null,{stage:"context_fit"});
    }
    const background = role.lane === 'background';
    const attempt = meta.backgroundAttempt ?? 1;
    const room = background ? models.room(role.id) : null;
    const capacity = room ? Math.min(room.maxOutput,room.contextTokens-messages.reduce((n,m)=>n+estimateTokens(m.content)+4,0)) : maxOutput;
    if (background && attempt>1) maxOutput = Math.max(maxOutput,Math.min(capacity,maxOutput * (attempt===2 ? 3 : 6)));
    const req: ModelRequest = { purpose: role.id, lane: role.lane, messages, maxOutput, ...(background && attempt>1 ? {backgroundRetry:true} : {}), ...(expanded ? {trackerRetry:true,singleAttempt:true} : {}), storyId: meta.storyId, attemptId: meta.attemptId, ...(role.answer ? { json: true } : {}) };
    const size = (rows:readonly ChatMessage[]) => rows.reduce((n,m)=>n+estimateTokens(m.content)+4,0);
    guide = {...guide,request:{messages:messages.length,before:size(original),final:size(messages),
        system:size(messages.filter(m=>m.role==='system')),output:maxOutput,attempt:expanded?'expanded':hint?'format':'ordinary'}};
    const limit = AbortSignal.timeout(role.timeoutMs);
    const a = await models.ask(req, AbortSignal.any([signal, limit]), onText);
    guide = {...guide,answerPresent:a.text.length>0};
    const r = a.receipt, receipt: Step['receipt'] = { id: r.id, model: r.model, finish: r.finish, totalMs: r.totalMs,
            ...(r.queueMs===undefined?{}:{queueMs:r.queueMs}), attempts: r.attempts, firstTextMs: r.firstTextMs,
            ...(r.error ? { failure: r.error.kind, uncertain: r.error.ambiguous } : {}), ...(r.inputEstimate!==undefined ? {inputEstimate:r.inputEstimate} : {}), ...(r.outputLimit!==undefined ? {outputLimit:r.outputLimit} : {}), usage: r.usage, costMicros: r.costMicros };
    if (!isComplete(a)) {
        if (role.id === 'extract' && r.finish === 'length' && !r.error)
            return fail(!a.text.length ? 'The tracker reached its output limit before returning text.' : 'The tracker answer was cut off.',
                receipt,{ stage:a.text.length?'length_partial':'length_no_text', retry: canExpand && !signal.aborted && !limit.aborted });
        if (background && r.finish==='length' && !r.error) {
            const retry = capacity>maxOutput && attempt<3 && !signal.aborted && !limit.aborted;
            return fail('Background output limit reached at '+Math.min(capacity,maxOutput)+' tokens'+
                (retry ? '. Retry with more output room.' : '. Check the model output limit.'),receipt,{retry});
        }
        const late = limit.aborted && !signal.aborted;
        const stop = r.finish==='cancelled' || !!r.error?.ambiguous || signal.aborted || late;
        return fail(late ? 'it took too long' : r.error?.message ?? WHY[r.finish] ?? r.finish, receipt, { ambiguous: !!r.error?.ambiguous || late, retry: !stop && (r.error ? r.error.retryable : true), waits: r.error?.kind === 'limit' || r.error?.kind === 'paused' });
    }
    if (!role.answer) {
        const c = role.check(a.text as A, input);
        return { ok: true, value: c.value, ambiguous: false, retry: false, waits: false, step: { ...guide, role: role.id, ok: true, why: null, dropped: c.dropped, receipt } };
    }
    const obj = readObject(a.text,role.id==='extract'), parsed = obj === null ? null : role.answer.safeParse(compact.decode(obj));
    if (!parsed) return fail('the answer did not contain a readable JSON object', receipt, { stage:'json_object',retry: true });
    if (!parsed.success) {
        // Report only schema codes, never provider text, keys or values.
        const code = parsed.error.issues[0]?.code ?? 'invalid';
        return fail(`the JSON object did not match the expected fields (${code})`, receipt, { stage:"answer_schema",retry: true });
    }
    if(role.id==='extract' && obj) {
        const ops=obj['ops'], activities=obj['activities'];
        guide={...guide,proposed:(Array.isArray(ops)?ops.length:0)+(obj['elapsed']?1:0)+(Array.isArray(activities)?activities.length:0)};
    }
    const c = role.check(parsed.data, input);
    if (c.unreadable) {
        const failed = fail('nothing in the answer could be used', receipt, { retry: true });
        // The provider controls operation names. Keep only fixed categories on failure.
        const dropped = c.dropped.map(reason => reason.endsWith(': its quote is not in the text') ? 'quote is not in the text' : 'unsupported operation');
        return { ...failed, step: { ...failed.step, stage:dropped.includes("quote is not in the text")?"missing_quote":"unsupported_operation", dropped } };
    }
    return { ok: true, value: c.value, ambiguous: false, retry: false, waits: false, step: { ...guide, role: role.id, ok: true, why: null, dropped: c.dropped, receipt } };
}
