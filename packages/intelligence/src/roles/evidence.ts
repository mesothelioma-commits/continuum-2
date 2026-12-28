// What a reply may be checked against (P08.3): the state's own lines and the story's facts, each with a permanent id,
// a fingerprint of its words and who may know it. A reviewer may cite only these; a citation whose words have changed
// since, or that the reader may not see, proves nothing. Also the operations held because the text only plans, asks for
// or remembers what they would record.
import type { Operation } from '@cn2/core';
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
/**
 * A change of hands or a payment the text nowhere shows done. `text` is all that was read; the words around every
 * mention of the thing decide, so a tracker's own claim that it happened is not taken alone.
 */
export function notShown(op: Operation, quote: string, text: string, things: readonly Known[], people: readonly Known[]): string | null {
    const p = op.payload as Record<string, unknown>, ref = String(p['item'] ?? '').toLowerCase();
    if (HANDOVER.has(op.kind)) {
        const thing = things.find(t => t.id.toLowerCase() === ref || t.name.toLowerCase() === ref);
        if (!thing) return null;
        const about = readMessage(text, things, people).parts.filter(x => x.object === thing.name && (x.act === 'give' || x.act === 'take'));
        if (!about.length || about.some(x => x.mode === 'does')) return null;
        const w = about.map(x => NOT_DONE[x.mode]).find(Boolean);
        return w ? `The text ${w}: "${about[0]!.quote.slice(0, 160)}". If the ${thing.name} did change hands, approve this.` : null;
    }
    const cents = Number(p['cents'] ?? 0);
    if (/^money\./.test(op.kind) && cents < 0) {
        const parts = readMessage(quote, things, people).parts.filter(x => x.act === 'buy');
        const w = parts.length && !parts.some(x => x.mode === 'does') ? parts.map(x => NOT_DONE[x.mode]).find(Boolean) : null;
        return w ? `The text ${w}: "${quote.slice(0, 160)}". Nothing was paid yet. If it was, approve this.` : null;
    }
    return null;
}

/** Two candidates that are one event told twice, or read twice. */
export function onceOnly(list: readonly Candidate[]): { keep: Candidate[]; dropped: string[] } {
    const keep: Candidate[] = [], dropped: string[] = [], seen = new Set<string>();
    const same = (c: Candidate) => `${c.op.kind} ${JSON.stringify(c.op.payload)}${c.op.kind.startsWith('clock.') ? '' : ` ${plain(c.quote).toLowerCase()}`}`;
    for (const c of list) { const k = same(c); if (seen.has(k)) dropped.push(`${c.op.kind}: the same change twice`); else { seen.add(k); keep.push(c); } }
    return { keep, dropped };
}
const CLOCK = /\b(?:(?:it(?:'s| is| was)|the time (?:is|was)|(?:clock|watch|phone|display)\s+(?:reads?|says?|said|shows?|showed))\s+(?:now |almost |already |just |exactly )?)(\d{1,2}):(\d{2})(\s*(?:[ap]\.?m\.?))?/gi;
const PAST = /\b(?:remember\w*|recall\w*|earlier|yesterday|last (?:night|week)|had been|back then|when it was)\b/i;
/**
 * The time a reply gives as the time now, where it is still the time the reply began though time has passed in it
 * since: the words are put right by the clock itself, without a model. A time named as past, or any other time, is
 * left alone.
 */
export function timeEdits(reply: string, began: string, candidates: readonly Candidate[]): Edit[] {
    const moves = candidates.filter(c => c.op.kind === 'clock.advance').map(c => ({ at: placesOf(reply, c.quote)[0]?.start ?? -1, minutes: Number((c.op.payload as { minutes?: number }).minutes ?? 0) }));
    const out: Edit[] = [], start = Date.parse(`${began.slice(0, 16)}:00Z`), text = plain(reply);
    for (const m of text.matchAll(CLOCK)) {
        const s = sentences(reply).filter(x => x.at <= m.index).at(-1);
        if (s && PAST.test(plain(s.text))) continue;
        const passed = moves.filter(x => x.at < m.index).reduce((n, x) => n + x.minutes, 0);
        if (passed <= 0) continue;
        const then = new Date(start), now = new Date(start + passed * 60000), h = Number(m[1]), half = m[3] !== undefined || h > 12 ? null : h;
        const is = (d: Date) => Number(m[2]) === d.getUTCMinutes() && (m[3] === undefined && half === null ? h === d.getUTCHours() : h % 12 === d.getUTCHours() % 12);
        if (!is(then)) continue;
        const clock = `${m[1]}:${m[2]}${m[3] ?? ''}`, at = m.index + m[0].length - clock.length;
        const twelve = m[3] !== undefined || (h <= 12 && then.getUTCHours() > 12), hour = twelve ? now.getUTCHours() % 12 || 12 : now.getUTCHours();
        const half2 = m[3] ? m[3].replace(/[ap]/i, c => (now.getUTCHours() >= 12 ? (c === c.toUpperCase() ? 'P' : 'p') : c === c.toUpperCase() ? 'A' : 'a')) : '';
        out.push({ start: at, end: at + clock.length, before: reply.slice(at, at + clock.length), after: `${m[1]!.length === 2 && !twelve ? String(hour).padStart(2, '0') : hour}:${String(now.getUTCMinutes()).padStart(2, '0')}${half2}`, cite: 'now/time' });
    }
    return out;
}
export const heldFinding = (c: Candidate, why: string): Finding => ({ kind: 'held', why, quote: c.quote, ops: [c.op], cites: [] });
export type { Reading };
