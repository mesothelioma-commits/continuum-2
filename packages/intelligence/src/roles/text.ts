// Small, deterministic readings of text that every role shares: sentences, exact quotes, JSON answers, names and numbers.
import { estimateTokens } from '../gateway/signals.ts';

const QUOTE_MARKS: Readonly<Record<string, string>> = { '\u201c': '"', '\u201d': '"', '\u00ab': '"', '\u00bb': '"', '\u2018': "'", '\u2019': "'", '\u2013': '-', '\u2014': '-', '\u00a0': ' ' };
/** The same length as the text, with one form for each kind of quote mark and dash, so places in it are places in the text. */
export const plain = (t: string): string => t.replace(/[\u201c\u201d\u00ab\u00bb\u2018\u2019\u2013\u2014\u00a0]/g, c => QUOTE_MARKS[c]!);

/** Every place `quote` stands in `text`, ignoring letter case, quote marks and runs of space. */
export function placesOf(text: string, quote: string): Array<{ start: number; end: number }> {
    const q = plain(quote).trim();
    if (!q) return [];
    const re = new RegExp(q.split(/\s+/).map(w => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('\\s+'), 'gi');
    return [...plain(text).matchAll(re)].map(m => ({ start: m.index, end: m.index + m[0].length }));
}
export const quotes = (text: string, quote: string) => placesOf(text, quote).length > 0;

/** Sentences, with where each begins. */
export function sentences(text: string): Array<{ text: string; at: number }> {
    const out: Array<{ text: string; at: number }> = [];
    let from = 0;
    for (const m of text.matchAll(/[.!?…]+["'”’)\]*_]*(?=\s|$)|\n+/g)) {
        const end = m.index + (m[0].startsWith('\n') ? 0 : m[0].length), s = text.slice(from, end);
        if (s.trim()) out.push({ text: s.trim(), at: from + s.length - s.trimStart().length });
        from = m.index + m[0].length;
    }
    const s = text.slice(from);
    if (s.trim()) out.push({ text: s.trim(), at: from + s.length - s.trimStart().length });
    return out;
}

/** Speech taken out: what the text tells, not what someone in it says. */
export const outsideSpeech = (text: string) => plain(text).replace(/"[^"\n]*("|$)/g, m => ' '.repeat(m.length));

/** The object a model answered with, or null when there is none to read. Prose, fences and thinking around it are ignored. */
export function readObject(answer: string, single=false): Record<string, unknown> | null {
    const t = answer.replace(/<think(ing)?>[\s\S]*?<\/think(ing)?>/gi, ' ');
    // An incomplete outer response must not turn a nested object into a retraction.
    if(single){
        const value=t.trim().replace(/^```(?:json)?\s*/i,'').replace(/\s*```$/,'');
        try {
            const obj:unknown=JSON.parse(value);
            return obj && typeof obj==='object' && !Array.isArray(obj)?obj as Record<string,unknown>:null;
        } catch { return null; }
    }
    for (let at = t.indexOf('{'); at >= 0; at = t.indexOf('{', at + 1)) {
        let depth = 0, str = false;
        for (let i = at; i < t.length; i++) {
            const c = t[i];
            if (str) { if (c === '\\') i++; else if (c === '"') str = false; continue; }
            if (c === '"') str = true;
            else if (c === '{') depth++;
            else if (c === '}' && --depth === 0) {
                try { const v: unknown = JSON.parse(t.slice(at, i + 1)); if (v && typeof v === 'object' && !Array.isArray(v)) return v as Record<string, unknown>; } catch { /* the next brace may open the answer */ }
                break;
            }
        }
    }
    return null;
}

export const numbersIn = (t: string): string[] => (plain(t).match(/\d+(?:[.,:]\d+)*/g) ?? []).map(n => n.replace(/,(?=\d{3})/g, ''));
/** Words that begin with a capital inside a sentence: names, mostly. */
export const namesIn = (t: string): string[] => [...plain(t).matchAll(/(?<![.!?…"'*]\s*|^\s*|\n\s*)\b\p{Lu}[\p{L}'-]+/gu)].map(m => m[0].replace(/'s$/, ''));

const OPENERS = new Set(('the a an this that these those it he she they we you i his her their its our my your who what when where why how which there here now then '
    + 'after before while until since because although though during between once as if but and or so with without from to by of for in on at over under above below inside outside '
    + 'one two three both each all some someone somebody something no nobody nothing not never neither everyone everything any another other only just even still yet soon again '
    + 'instead meanwhile eventually finally later today tomorrow yesterday maybe perhaps').split(' '));
/** Names in a text, one that opens a sentence among them unless the word is an everyday one there. */
export const properNames = (t: string): string[] =>
    [...namesIn(t), ...sentences(t).flatMap(s => { const w = /^["'*_(]*(\p{Lu}[\p{L}'-]+)/u.exec(plain(s.text))?.[1]?.replace(/'s$/, ''); return w && !OPENERS.has(w.toLowerCase()) ? [w] : []; })];

/** The end of a text, within so many tokens: what happened last matters most. */
export function tail(text: string, tokens: number): string {
    if (tokens < 2) return '';
    if (estimateTokens(text) <= tokens) return text;
    let t = text.slice(-Math.max(0, Math.floor(tokens * 4)));
    const cut = t.search(/[.!?…]["”’)]*\s|\n/);
    if (cut >= 0 && cut < t.length / 2) t = t.slice(cut + 1).trimStart();
    return `… ${t}`;
}

const STOP = new Set('a an the and or but of to in on at for from by with about into is are was were be been has have had do does did not it its this that they them their she her he his you your i my me we our as so if then than there here who what when where'.split(' '));
export const contentWords = (t: string): string[] => (plain(t).toLowerCase().match(/[\p{L}\p{N}']+/gu) ?? []).map(w => w.replace(/'s$|s$/, '')).filter(w => w.length > 2 && !STOP.has(w));
