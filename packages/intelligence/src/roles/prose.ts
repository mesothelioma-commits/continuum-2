// What makes prose go stale, measured without a model (P08.3): openings and phrases used again, a needless question at
// the end, words the story's narration avoids. The Narrative Editor is asked only when this finds something, and only
// about what it found. Style never outranks what happened: an edit that touches a name, a number or speech is refused.
import { contentWords, outsideSpeech, placesOf, plain, sentences } from './text.ts';

export type Tic = Readonly<{ kind: 'opening' | 'phrase' | 'ending' | 'avoid' | 'recap'; quote: string; why: string }>;
const grams = (t: string, n: number) => { const w = plain(t).toLowerCase().match(/[\p{L}']+/gu) ?? []; return w.slice(0, Math.max(0, w.length - n + 1)).map((_, i) => w.slice(i, i + n).join(' ')); };
const FILLER_END = /(?:what (?:do|would|will) you (?:do|say|think|want)|what(?:'s| is) (?:next|your (?:move|answer|plan))|so\b.{0,40}|(?:ready|shall we|sound good|deal|okay|your (?:call|move)))\s*\?["*_)]*$/i;

/** What in `reply` repeats the replies before it (newest last), or ends on a question nobody needed. */
export function ticsIn(reply: string, before: readonly string[], opts: { avoid?: readonly string[]; allowed?: readonly string[] } = {}): Tic[] {
    const out: Tic[] = [], recent = before.slice(-6), all = sentences(reply);
    const open = (t: string) => (sentences(t)[0]?.text ?? '').split(/\s+/).slice(0, 3).join(' ').toLowerCase();
    if (all[0] && recent.filter(t => open(t) === open(reply)).length >= 2) out.push({ kind: 'opening', quote: all[0].text, why: 'the last replies opened with the same words' });
    const seen = new Map<string, number>();
    for (const t of recent) for (const g of new Set(grams(t, 5))) seen.set(g, (seen.get(g) ?? 0) + 1);
    for (const s of all) {
        const again = grams(s.text, 5).find(g => (seen.get(g) ?? 0) >= 2 && contentWords(g).length >= 2 && !(opts.allowed ?? []).some(a => plain(a).toLowerCase().includes(g)));
        if (again && !out.some(t => t.quote === s.text)) out.push({ kind: 'phrase', quote: s.text, why: `"${again}" was used in earlier replies` });
    }
    const last = all.at(-1), asked = recent.slice(-4).filter(t => /\?["”*_)\s]*$/.test(t)).length;
    if (last && FILLER_END.test(plain(last.text)) && asked >= 2) out.push({ kind: 'ending', quote: last.text, why: 'reply after reply ends by asking the player what to do' });
    for (const a of opts.avoid ?? []) { const at = placesOf(reply, a)[0]; if (at && !out.some(t => t.kind === 'avoid' && t.quote === a)) out.push({ kind: 'avoid', quote: all.filter(s => s.at <= at.start).at(-1)?.text ?? a, why: `this story's narration avoids "${a}"` }); }
    return out.slice(0, 4);
}

/** How a reply measures up, for the quality record: plain counts, never a judgement. */
export function measure(reply: string): { words: number; paragraphs: number; speech: number; question: boolean } {
    const n = reply.match(/[\p{L}\p{N}]+(?:['’-][\p{L}\p{N}]+)*/gu)?.length ?? 0, told = outsideSpeech(reply).match(/[\p{L}\p{N}]+(?:['-][\p{L}\p{N}]+)*/gu)?.length ?? 0;
    return { words: n, paragraphs: reply.split(/\n\s*\n/).filter(p => p.trim()).length, speech: n ? Math.round((100 * (n - told)) / n) : 0, question: /\?["”*_)\s]*$/.test(reply) };
}
