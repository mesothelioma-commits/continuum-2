// What a reply may be checked against (P08.3): the state's own lines and the story's facts, each with a permanent id,
// a fingerprint of its words and who may know it. A reviewer may cite only these; a citation whose words have changed
// since, or that the reader may not see, proves nothing. Also the operations held because the text only plans, asks for
// or remembers what they would record.
import type { Operation } from '@cn2/core';
import type { Candidate, Edit, Finding, PromptSection, SceneFrame } from '@cn2/application';
import { hash64, type RecordStore } from '../memory/records.ts';
import { contentWords, outsideSpeech, placesOf, plain, sentences } from './text.ts';
import type { Known, Reading } from './intent.ts';
import { mentionsTimeFilled, timeFilled } from './timing.ts';
import { readMessage } from './intent.ts';

export type Evidence = Readonly<{ id: string; text: string; fingerprint: string; for: 'all' | 'narrator' | readonly string[] }>;
const SKIP = new Set(['rules', 'closing', 'voices', 'slips', 'threads', 'routine', 'elsewhere', 'city']);

export function evidenceOf(sections: readonly PromptSection[], store: RecordStore, player: string | null, present: readonly string[]): Evidence[] {
    const out: Evidence[] = [];
    for (const s of sections) if (!SKIP.has(s.id)) for (const l of s.lines) out.push({ id: `${s.id}/${l.id}`, text: l.text, fingerprint: hash64(l.text), for: l.for });
    for (const r of store.records.values()) {
        if (r.kind !== 'fact' || r.status === 'outdated' || r.archived) continue;
        if (r.audience === 'story') continue;
        // A fact nobody here knows cannot be contradicted by what they say, and must not reach the check.
        if (r.audience !== 'all' && !r.audience.some(a => a === player || present.includes(a))) continue;
        out.push({ id: r.id, text: r.text, fingerprint: r.fingerprint, for: r.audience });
    }
    return out;
}
/** May the player's character know this? An edit seen by the player may rest only on what they may know. */
export const openTo = (e: Evidence, who: string | null) => e.for === 'all' || e.for === 'narrator' || (who !== null && e.for.includes(who));

/** A private fact told outside speech: most of its telling words stand in one sentence of narration. */
export function secretsTold(reply: string, secrets: ReadonlyArray<{ id: string; text: string }>, frame: SceneFrame): Array<{ id: string; quote: string }> {
    const out: Array<{ id: string; quote: string }> = [], names = new Set(Object.values(frame.names).flatMap(n => contentWords(n)));
    const told = outsideSpeech(reply);
    for (const x of secrets) {
        const words = [...new Set(contentWords(x.text))].filter(w => !names.has(w));
        if (words.length < 3) continue;
        for (const s of sentences(reply)) {
            const have = new Set(contentWords(told.slice(s.at, s.at + s.text.length)));
            if (words.filter(w => have.has(w)).length / words.length >= 0.8) { out.push({ id: x.id, quote: s.text }); break; }
        }
    }
    return out;
}

const HANDOVER = new Set(['item.give', 'item.move', 'item.take', 'item.lend']);
export const uncertain = /\b(?:not|never|no|without|might|would|could|should|will|if|maybe|plans?|going to|wants? to|tries|remember\w*|imagin\w*|tomorrow|yesterday)\b|n't\b|\?/i;
const clock = (k: string) => k === 'clock.advance' || k === 'clock.set';
const normalized = (q: string) => plain(q).toLowerCase().trim().replace(/\s+/g, ' ').replace(/[.!?]+$/, '');

/** Require a unique source and inspect surrounding speech, negation and plans even for a short quote. */
export function notShown(op: Operation, quote: string, text: string, things: readonly Known[], people: readonly Known[], player: string, playerName: string | null, owner?: string | null): string | null {
    if (op.kind !== 'clothing.wear' && !HANDOVER.has(op.kind) && op.kind !== 'money.pay' && !clock(op.kind)) return null;
    const p = op.payload as Record<string, unknown>, hits = placesOf(text, quote);
    const reason = 'Check this change. The words do not clearly show it happened: "' + quote.slice(0, 160) + '".';
    if (hits.length !== 1) return 'The source action is ambiguous. ' + reason;
    const { start, end } = hits[0]!;
    const sentence = sentences(text).find(s => s.at <= start && s.at+s.text.length > start)?.text ?? quote;
    const action = outsideSpeech(text).slice(start,end).trim();
    if (!action || uncertain.test(plain(sentence)) || uncertain.test(action)) return reason;
    if (op.kind === 'clothing.wear') {
        // A description is not an action. Check each attribute independently.
        const garment = things.find(t => t.id === p['item'] || t.name.toLowerCase() === String(p['item']).toLowerCase());
        const words = garment?.name.toLowerCase().match(/[\p{L}]{3,}/gu);
        if (words?.length && !words.some(w=>placesOf(action,w).length)) return reason;
        const opens = /\b(?:opens|opening|unbuttons?|unzips?|unties?|unfastens?|(?:falls?|slips?|swings?|pulls?|pulled|tugs?|tugged|fell|slipped)\b[^.!?\n]{0,50}\bopen)\b/i;
        const closes = /\b(?:closes|closing|fastens?|buttons?|zips?|ties?|(?:pulls?|pulled|tugs?|tugged)\b[^.!?\n]{0,50}\b(?:closed|shut|together))\b/i;
        if (p['open'] !== undefined && !(p['open'] ? opens : closes).test(action)) return reason;
        if (p['covers'] !== undefined && !/\b(?:covers?|uncovers?|reveals?|exposes?|rolls?|slides?|lifts?|lowers?|raises?|adjusts?|pulls?|slips?)\b/i.test(action)) return reason;
        if (p['sheer'] !== undefined && !/\b(?:becomes?|turns?|goes?)\b[^.!?\n]{0,30}\b(?:sheer|opaque|transparent|see-through)\b/i.test(action)) return reason;
        return null;
    }
    if (clock(op.kind)) {
        if (/\b(?:planned|planning|intended?|intends?|intending|considered|considering|expected|hoping|hoped|wanted)\b/i.test(outsideSpeech(sentence))) return reason;
        if (op.kind === 'clock.advance' && mentionsTimeFilled(action))
            return timeFilled(sentence)===p['minutes'] ? null : reason;
        const directive = /^(?:(?:please|we|i)\s+)?(?:skip|advance|fast[- ]forward|jump|set (?:the )?clock)\b/i;
        const dated = /^(?:monday|tuesday|wednesday|thursday|friday|saturday|sunday)\b/i;
        if (directive.test(player.trim()) && (start < player.length || directive.test(action))) return null;
        if (dated.test(player.trim()) && dated.test(action) && !/\b(?:phone|screen|clock reads|display|watch)\b/i.test(action)) return null;
        if (/\b(?:display\w*|reads?|shows?|timestamp|alarm|timer|message|appointment|schedule\w*|countdown)\b/i.test(action) && !/\b(?:pass(?:es|ed)?|elaps\w*)\b/i.test(action)) return reason;
        if (/^(?:I|we|they|you) walk(?:ed)? (?:for )?(?:\d+|one|two|three|four|five|six|seven|eight|nine|ten) (?:minutes?|hours?)\.?$/i.test(action)) return null;
        return /\b(?:wait(?:s|ed)?|slept|sleep\w*|(?:minutes?|hours?|days?|seconds?)\s+(?:pass(?:es|ed)?|elaps\w*|later)|(?:for|after|spent|spends?|took|lasted)\s+[\w -]+(?:minutes?|hours?|days?|seconds?))\b/i.test(action) ? null : reason;
    }
    const names = (ref: unknown) => people.find(t => [t.id,t.name].some(n => n.toLowerCase() === String(ref).toLowerCase()));
    const named = (line: string, who: Known) => [who.name,who.name.split(' ')[0]!].some(n =>
        placesOf(line,n).some(h => !/\p{L}/u.test(line[h.start-1] ?? '') && !/\p{L}/u.test(line[h.end] ?? '')));
    if (HANDOVER.has(op.kind)) {
        const thing = things.find(t => [t.id,t.name].some(n => n.toLowerCase() === String(p['item']).toLowerCase()));
        if (!thing) return null; // The engine reports an unresolved reference with its precise validation error.
        if (op.kind === 'item.move' && thing && (p['to'] as {kind?:string}|undefined)?.kind === 'worn') {
            // A worn destination requires evidence of dressing, not a static description.
            return placesOf(action,thing.name).length && /\b(?:put[s]? on|pull[s]? on|slip[s]? (?:on|into)|change[sd]? into|don[s]?|dress(?:es|ed)? in)\b/i.test(action) ? null : reason;
        }
        // A result can show a placement without the verb "put". Require
        // both ends of a literal transfer. Capacity alone proves nothing.
        if(op.kind==='item.move' && (p['to'] as {kind?:string}|undefined)?.kind==='in'){
            const ref=String((p['to'] as {ref:unknown}).ref).toLowerCase();
            const target=things.find(t=>t.id===ref || t.name.toLowerCase()===ref);
            const parts=plain(action).toLowerCase().replace(/^[*_ ]+|[.*_ ]+$/g,'').split(/\s+(?:land(?:s|ed)?|slid(?:e|es)?|settle[sd]?|fall[s]?|fell)\s+(?:in|into|inside)\s+/);
            const noun=(s:string)=>s.replace(/^(?:a|an|the) /,'');
            if(target && parts.length===2 && noun(parts[0]!)===thing.name.toLowerCase() &&
                noun(parts[1]!)===target.name.toLowerCase() && [thing,target].every(obj=>
                    things.filter(t=>t.name.toLowerCase()===obj.name.toLowerCase()).length===1))return null;
        }
        const part = readMessage(action, things, people).parts.find(x => x.object === thing.name && x.mode === 'does');
        const to = names(p['to'] ?? p['actor']);
        if (op.kind === 'item.move') return part && /\b(?:put|puts|move[sd]?|place[sd]?|drop(?:s|ped)?|take[s]?|pick[s]? up|hand[s]?)\b/i.test(action) ? null : reason;
        if (!part || !to) return reason;
        if (op.kind === 'item.take') return part.act === 'take' && named(action,to) ? null : reason;
        const verb = /\b(?:giv(?:e|es)|gave|hand(?:s|ed)?|pass(?:es|ed)?|toss(?:es|ed)?|lend[s]?|lent|return(?:s|ed)?|slide[s]?|slid)\b/i.exec(action);
        if (part.act !== 'give' || !verb) return reason;
        const recipient = action.slice(verb.index+verb[0].length);
        return named(recipient,to) || (to.name === playerName && /\b(?:you|me)\b/i.test(recipient)) ? null : reason;
    }
    const cents = Number(p['cents']);
    const small = ['zero','one','two','three','four','five','six','seven','eight','nine','ten'];
    const priced = action.replace(/\b(pays?|paid|spent|spends?|tipped|tips?)\s+(one|two|three|four|five|six|seven|eight|nine|ten)(?=\s+(?:dollars?|bucks?|cents?)\b)/gi,
        (_, verb: string, value: string) => verb + ' ' + small.indexOf(value.toLowerCase()));
    const amount = [...priced.matchAll(/(?:\$\s*|USD\s*)(\d+(?:\.\d{1,2})?)(?![\d.]\d)|(\d+(?:\.\d{1,2})?)\s*(dollars?|bucks?|cents?)\b/gi)];
    if (amount.length !== 1 || Math.round(Number(amount[0]![1] ?? amount[0]![2]) * (/^cent/i.test(amount[0]![3] ?? '') ? 1 : 100)) !== Math.abs(cents)) return reason;
    const verb = cents < 0 ? /\b(?:pays?|paid|spent|spends?|buys?|bought|tipped|tips?|donated|donates?)\b/i : /\b(?:received?|receives|earns?|earned|collected|deposited|refunded)\b/i;
    const actor = owner ? names(owner) : undefined;
    const subject = action.split(verb)[0]!;
    if (actor && !named(subject,actor) && !(actor.name === playerName && /\b(?:I|you)\b/i.test(subject))) return reason;
    return verb.test(action) && !/\b(?:was|is|gets?) paid\b/i.test(action) ? null : reason;
}

function canonical(value: unknown): unknown {
    if (Array.isArray(value)) return value.map(canonical);
    if (!value || typeof value !== 'object') return value;
    return Object.fromEntries(Object.entries(value).sort(([a],[b]) => a < b ? -1 : a > b ? 1 : 0).map(([k,v]) => [k,canonical(v)]));
}
export const identity = (c: Candidate) => c.op.kind + ' ' + JSON.stringify(canonical(c.op.payload)) + ' ' + normalized(c.quote);

/** Only overlapping citations can describe the same clock beat or payment. */
export function onceOnly(list: readonly Candidate[], text: string) {
    const keep: Candidate[] = [], dropped: string[] = [], held: Finding[] = [], seen = new Set<string>();
    const groups: { key:string; start:number; end:number; first:Candidate; conflict:boolean }[] = [];
    for (const c of list) {
        const k = c.op.kind;
        if (!clock(k) && k !== 'money.pay') {
            const key = identity(c);
            if (seen.has(key)) dropped.push(k + ': the same change twice');
            else { seen.add(key); keep.push(c); }
            continue;
        }
        const hit = placesOf(text,c.quote)[0]!;
        const key = clock(k) ? 'time' : 'payment';
        const group = groups.find(g => g.key === key && hit.start < g.end && hit.end > g.start);
        if (!group) { groups.push({ key, ...hit, first:c, conflict:false }); keep.push(c); continue; }
        const payload = (x: Candidate) => {
            const p = x.op.payload as Record<string,unknown>;
            return x.op.kind === 'money.pay' ? [String(p['account']).trim().toLowerCase(), p['cents'],p['income'] ?? false] : canonical(p);
        };
        if (group.first.op.kind === k && JSON.stringify(payload(group.first)) === JSON.stringify(payload(c))) dropped.push(k + ': the same change twice');
        else {
            const why = 'Different changes cite the same action. Check which is correct.';
            if (!group.conflict) { keep.splice(keep.indexOf(group.first),1); held.push(heldFinding(group.first,why)); }
            group.conflict = true;
            held.push(heldFinding(c,why));
        }
    }
    return {keep,dropped,held};
}
// A present clock reading is evidence about the displayed time, not elapsed time.
// Keep offsets in the original string (plain and outsideSpeech preserve length).
const CLOCK = /\b(it(?:'s| is| was)|the time (?:is|was)|(?:clock|watch|phone|display)\s+(?:displays?|reads?|says?|said|shows?|showed)|(?:glances? at|checks?) (?:her |his |their |my |your |the )?(?:phone|watch|clock)(?: screen)?\s*[:\u2014\u2013-]|(?:the )?time(?: (?:glowing|shown|displayed|lit up))? on (?:[a-z]+ )?(?:phone|watch|clock|display|screen)(?: screen)?\s*[-:,])\s*(?:now |almost |already |just |exactly )?(\d{1,2}):(\d{2})(?![\d:])([ \t]*[ap]\.?m\b\.?)?/gi;
const PAST = /\b(?:remember\w*|recall\w*|earlier|yesterday|last (?:night|week)|had been|back then|when it was)\b/i;
const OTHER = /\b(?:alarm|appointment|meeting|tomorrow|scheduled|timer|countdown|message|timestamp|photo|recording|broken|stopped|wrong|slow|fast|ahead|behind|zone|local time|if|would|could|will|later|ago|minutes? (?:pass|elapse)|hours? (?:pass|elapse))\b/i;
const device = (phrase: string) => /\b(?:phone|clock|watch|display|screen)\b/i.test(phrase) && !/\b(?:showed|said)\b/i.test(phrase);

/** Correct only a contradicted current reading, using elapsed beats before its exact span. */
export function timeEdits(reply: string, began: string, candidates: readonly Candidate[], source?: { revision: string; audience: string }, speech?:(at:number)=>number): Edit[] {
    const moves: { at: number; minutes: number; beat: number }[] = [];
    for (const c of candidates) {
        if (!clock(c.op.kind)) continue;
        const spans = placesOf(reply,c.quote);
        if (spans.length !== 1 || c.op.kind !== 'clock.advance') return [];
        moves.push({ at: spans[0]!.end, minutes: Number((c.op.payload as { minutes?: number }).minutes), beat: c.beat });
    }
    const start = Date.parse(began.slice(0, 16) + ':00Z');
    if (!Number.isFinite(start) || moves.some(x => !Number.isSafeInteger(x.minutes) || x.minutes < 0)) return [];
    const out: Edit[] = [], text = plain(reply), narration = outsideSpeech(reply), parts = sentences(reply);
    let index = 0;
    for (const m of text.matchAll(CLOCK)) {
        while (parts[index + 1] && parts[index + 1]!.at <= m.index) index++;
        const sentence = plain(parts[index]?.text ?? '');
        if (PAST.test(sentence)) continue;
        const passed = (speech?.(m.index) ?? 0) + moves.filter(x => x.at < m.index).reduce((n, x) => n + x.minutes, 0);
        const now = new Date(start + passed * 60000);
        const h = Number(m[2]), minute = Number(m[3]), suffix = m[4] ?? '';
        if (h > 23 || minute > 59 || (suffix && (h < 1 || h > 12)) || !Number.isFinite(now.getTime())) continue;
        const matches = (d: Date) => minute === d.getUTCMinutes() && (suffix
            ? h % 12 + (/p/i.test(suffix) ? 12 : 0) === d.getUTCHours()
            : h === d.getUTCHours() || (h >= 1 && h <= 12 && h % 12 === d.getUTCHours() % 12));
        if (matches(now)) continue;
        if (device(m[1]!)) {
            // "Later" in a validated preceding beat is elapsed time, not a future reading.
            const context = sentence.replace(/\bminutes? later\b/gi, (phrase:string, offset:number) => {
                const end = parts[index]!.at + offset + phrase.length;
                return moves.some(x=>x.at >= end && x.at < m.index && x.minutes > 0) ? '' : phrase;
            });
            if (!narration.slice(m.index, m.index + m[0].length).trim() || OTHER.test(context) || /\balmost\b/i.test(m[0])) continue;
        } else if (!passed || !matches(new Date(start))) continue;
        const at = m.index + m[0].indexOf(':', m[1]!.length) - m[2]!.length;
        const end = m.index + m[0].length;
        const twelve = !!suffix || (h <= 12 && !m[2]!.startsWith('0') && new Date(start).getUTCHours() > 12);
        const hour = twelve ? now.getUTCHours() % 12 || 12 : now.getUTCHours();
        const half = reply.slice(at + m[2]!.length + 3, end).replace(/[ap]/i, c => {
            const letter = now.getUTCHours() >= 12 ? 'p' : 'a';
            return c === c.toUpperCase() ? letter.toUpperCase() : letter;
        });
        const after = String(hour).padStart(!twelve && m[2]!.length === 2 ? 2 : 1, '0') + ':' + String(now.getUTCMinutes()).padStart(2, '0') + half;
        out.push({ start: at, end, before: reply.slice(at, end), after, cite: 'now/time', ...(source ? { clock: { ...source, verdict: 'contradicted', at: now.toISOString(), beat: moves.filter(x => x.at < m.index).at(-1)?.beat ?? -1 } } : {}) });
    }
    return out;
}
export const heldFinding = (c: Candidate, why: string): Finding => ({ kind: 'held', why, quote: c.quote, ops: [c.op], cites: [] });
export type { Reading };
