// What a reply may be checked against (P08.3): the state's own lines and the story's facts, each with a permanent id,
// a fingerprint of its words and who may know it. A reviewer may cite only these; a citation whose words have changed
// since, or that the reader may not see, proves nothing. Also the operations held because the text only plans, asks for
// or remembers what they would record.
import { canonical, type Operation } from '@cn2/core';
import type { Candidate, Edit, Finding, PromptSection, SceneFrame } from '@cn2/application';
import { hash64, type RecordStore } from '../memory/records.ts';
import { contentWords, outsideSpeech, placesOf, plain, sentences } from './text.ts';
import type { IntentPart, Known, Reading } from './intent.ts';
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

const NOT_DONE: Readonly<Partial<Record<IntentPart['mode'], string>>> = {
    plans: 'only says it will happen', asks: 'only asks for it', refuses: 'says it does not happen', tries: 'says it was only started', remembers: 'recalls it from before', imagines: 'only imagines it', says: 'only has someone say it',
};
const HANDOVER = new Set(['item.give', 'item.move', 'item.take', 'item.lend']);
// Ambiguous amounts go to Review. Never guess a decimal point or infer a price from a catalog.
function amountShown(words: string, cents: number) {
    const small = ['zero','one','two','three','four','five','six','seven','eight','nine','ten'];
    const amounts = [...words.matchAll(/(?:[$£€]\s*|\b)(\d+(?:\.\d{1,2})?|one|two|three|four|five|six|seven|eight|nine|ten)\b(?:\s*(cents?|dollars?|pounds?|euros?))?/gi)];
    if (amounts.length !== 1) return false;
    const [full, value, unit] = amounts[0]!;
    if (!unit && !/[$£€]/.test(full)) return false;
    const n = Number(value) || small.indexOf(value!.toLowerCase());
    return Math.round(n * (/^cent/i.test(unit ?? '') ? 1 : 100)) === Math.abs(cents);
}

/** Keep the full sentence for negation and speech, but require the quoted action itself. */
export function notShown(op: Operation, quote: string, text: string, things: readonly Known[], people: readonly Known[], player?: string | null): string | null {
    if (!HANDOVER.has(op.kind) && op.kind !== 'money.pay') return null;
    const hits = placesOf(text, quote);
    const hit = hits[0];
    if (!hit || hits.length !== 1) return 'The evidence does not identify a single transaction.';
    const sentence = sentences(text).find(s => s.at <= hit.start && hit.start < s.at + s.text.length);
    if (!sentence || !readMessage(sentence.text, things, people).parts.some(p => p.mode === 'does'))
        return 'The cited action is not shown as completed.';
    const words = outsideSpeech(text).slice(hit.start, hit.end);
    if (!words.trim()) return 'Dialogue alone does not establish this change.';
    const p = op.payload as Record<string, unknown>, ref = String(p['item'] ?? '').toLowerCase();
    if (HANDOVER.has(op.kind)) {
        const thing = things.find(t => t.id.toLowerCase() === ref || t.name.toLowerCase() === ref);
        if (!thing) return null;
        const about = readMessage(words, things, people).parts.filter(x => x.object === thing.name && (x.act === 'give' || x.act === 'take'));
        if (!about.length) return 'The cited words do not show this item changing hands.';
        if (op.kind === 'item.give' || op.kind === 'item.lend') {
            const target = people.find(person => person.id === p['to'] || person.name === p['to']);
            const after = words.split(/\b(?:give|gives|gave|hand|hands|handed|pass|passes|passed|toss|tosses|tossed|lend|lends|lent|return|returns|returned|slide|slides|slid)\b/i)[1];
            if (!after || (target && !placesOf(after, target.name.split(' ')[0]!).length && !(target.name === player && /\b(?:you|me)\b/i.test(after))))
                return 'Check who received the item.';
        }
        if (about.some(x => x.mode === 'does')) return null;
        const w = about.map(x => NOT_DONE[x.mode]).find(Boolean);
        return w ? `The text ${w}: "${about[0]!.quote.slice(0, 160)}". If the ${thing.name} did change hands, approve this.` : null;
    }
    if (op.kind === 'money.pay') {
        const parts = readMessage(quote, things, people).parts.filter(x => x.act === 'buy');
        const credit = Number(p['cents']) > 0;
        const action = credit ? /\b(receives?|received|earns?|earned|deposits?|deposited|paid (?:me|you)|was paid|is paid|refund(?:ed)?)\b/i
            : /\b(pays?|paid|buys?|bought|spends?|spent|charges?|charged|withdraws?|withdrew)\b/i;
        if (!action.test(words) || !amountShown(words, Number(p['cents'])))
            return 'Check the payment and amount. The cited words do not establish this transaction.';
        if (!readMessage(quote, things, people).parts.some(x => x.mode === 'does'))
            return 'The payment is not shown as completed.';
        const w = parts.length && !parts.some(x => x.mode === 'does') ? parts.map(x => NOT_DONE[x.mode]).find(Boolean) : null;
        return w ? `The text ${w}: "${quote.slice(0, 160)}". Nothing was paid yet. If it was, approve this.` : null;
    }
    return null;
}

/** Two candidates that are one event told twice, or read twice. */
export function onceOnly(list: readonly Candidate[]): { keep: Candidate[]; dropped: string[] } {
    const keep: Candidate[] = [], dropped: string[] = [], seen = new Set<string>();
    const same = (c: Candidate) => `${c.op.kind} ${canonical(c.op.payload)} ${plain(c.quote).trim().toLowerCase().replace(/\s+/g, ' ').replace(/[.!?]+$/, '')}`;
    for (const c of list) { const k = same(c); if (seen.has(k)) dropped.push(`${c.op.kind}: the same change twice`); else { seen.add(k); keep.push(c); } }
    return { keep, dropped };
}
// A present clock reading is evidence about the displayed time, not elapsed time.
// Keep offsets in the original string (plain and outsideSpeech preserve length).
const CLOCK = /\b(it(?:'s| is| was)|the time (?:is|was)|(?:clock|watch|phone|display)\s+(?:reads?|displays?|says?|said|shows?|showed)|(?:the )?time(?: (?:glowing|shown|displayed|lit up))? on (?:[a-z]+ )?(?:phone|watch|clock|display|screen)(?: screen)?\s*[-:,])\s*(?:now |almost |already |just |exactly )?(\d{1,2}):(\d{2})(?![\d:])([ \t]*[ap]\.?m\b\.?)?/gi;
const PAST = /\b(?:remember\w*|recall\w*|earlier|yesterday|last (?:night|week)|had been|back then|when it was)\b/i;
const OTHER = /\b(?:alarm|appointment|meeting|tomorrow|scheduled|timer|countdown|message|timestamp|photo|recording|broken|stopped|wrong|slow|fast|ahead|behind|zone|local time|if|would|could|will|later|ago|minutes? (?:pass|elapse)|hours? (?:pass|elapse))\b/i;
const device = (phrase: string) => /\b(?:phone|clock|watch|display|screen)\b/i.test(phrase) && !/\b(?:showed|said)\b/i.test(phrase);

export function displayOnly(quote: string): boolean {
    const text = plain(quote).trim();
    return !/\b(?:pass\w*|elaps\w*|wait\w*|later|minutes?|hours?|until|skip\w*)\b/i.test(text)
        && (/^\d{1,2}:\d\d(?:\s*[ap]\.?m\.?)?$/i.test(text) || /\b(phone|clock|watch|display|screen)\b.*\d{1,2}:\d{2}/i.test(text) || [...text.matchAll(CLOCK)].some(m => device(m[1]!)));
}

/** Look around the quote as well. A model can quote just "wait" inside a suggestion. */
export function elapsedEvidence(quote: string, player: string, reply: string): boolean {
    const source = placesOf(reply, quote).length ? reply : player;
    const hits = placesOf(source, quote);
    if (hits.length !== 1) return false;
    const hit = hits[0]!, bare = outsideSpeech(source);
    const words = bare.slice(hit.start, hit.end).trim();
    if (!words) return false;
    const sentence = sentences(source).find(s => s.at <= hit.start && hit.start < s.at + s.text.length);
    const context = sentence ? bare.slice(sentence.at, sentence.at + sentence.text.length) : words;
    if (/\b(if|could|would|might|will|maybe|tomorrow|plan(?:s|ned)?|imagine\w*|remember\w*|didn't|don't|never|not)\b|\?/i.test(context)) return false;
    if (/\b(skip|advance|jump|fast.forward|wait\w*|slept|sleep\w*|rest\w*|pass(?:es|ed)?|elapse\w*|later|overnight)\b/i.test(words)) return true;
    if (displayOnly(words)) return false;
    return /\b(minutes?|hours?|days?|weeks?|months?|years?|midnight|noon|monday|tuesday|wednesday|thursday|friday|saturday|sunday|arriv\w*|walk\w*|travel\w*|drove|drives?|wakes?|woke)\b/i.test(words);
}

/** Correct only a contradicted current reading, using elapsed beats before its exact span. */
export function timeEdits(reply: string, began: string, candidates: readonly Candidate[]): Edit[] {
    const moves = candidates.filter(c => c.op.kind === 'clock.advance').map(c => {
        const spans = placesOf(reply, c.quote);
        return { at: spans.length === 1 ? spans[0]!.end : -1, minutes: Number((c.op.payload as { minutes?: number }).minutes) };
    });
    if (moves.some(x => x.at < 0)) return [];
    const start = Date.parse(began.slice(0, 16) + ':00Z');
    if (!Number.isFinite(start) || moves.some(x => !Number.isSafeInteger(x.minutes) || x.minutes < 0)) return [];
    const out: Edit[] = [], text = plain(reply), narration = outsideSpeech(reply), parts = sentences(reply);
    let index = 0;
    for (const m of text.matchAll(CLOCK)) {
        while (parts[index + 1] && parts[index + 1]!.at <= m.index) index++;
        const sentence = plain(parts[index]?.text ?? '');
        if (PAST.test(sentence)) continue;
        const passed = moves.filter(x => x.at < m.index).reduce((n, x) => n + x.minutes, 0);
        const now = new Date(start + passed * 60000);
        const h = Number(m[2]), minute = Number(m[3]), suffix = m[4] ?? '';
        if (h > 23 || minute > 59 || (suffix && (h < 1 || h > 12)) || !Number.isFinite(now.getTime())) continue;
        const matches = (d: Date) => minute === d.getUTCMinutes() && (suffix
            ? h % 12 + (/p/i.test(suffix) ? 12 : 0) === d.getUTCHours()
            : h === d.getUTCHours() || (h >= 1 && h <= 12 && h % 12 === d.getUTCHours() % 12));
        if (matches(now)) continue;
        if (device(m[1]!)) {
            if (!narration.slice(m.index, m.index + m[0].length).trim() || OTHER.test(sentence) || /\balmost\b/i.test(m[0])) continue;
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
        out.push({ start: at, end, before: reply.slice(at, end), after, cite: 'now/time', at: now.toISOString().slice(0,19) });
    }
    return out;
}
export const heldFinding = (c: Candidate, why: string): Finding => ({ kind: 'held', why, quote: c.quote, ops: [c.op], cites: [] });
export type { Reading };
