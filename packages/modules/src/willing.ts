// Willingness (helpers, not a module): how willing someone is, right now, to do something with someone, from the
// consent module's stances, limits, agreements and pushes, the relation module's trust, and the meter module's arousal
// and stress. Deterministic: the answer comes from the stance and the moment, never from chance, so a swipe agrees.
// Shared by consent and touch. Follows Continuum Next 0.99.160 (src/state/stances.js willingness, stanceFor).
import type { Reader } from '@cn2/core';
import { diffMinutes } from './when.ts';

export const STANCES = ['hard limit', 'strongly dislikes', 'dislikes', 'neutral', 'enjoys', 'loves', 'favorite'] as const;
export type Stance = (typeof STANCES)[number];
const LEAN: Record<string, number> = { 'strongly dislikes': -65, dislikes: -35, neutral: 0, enjoys: 35, loves: 60, favorite: 80 };
export const PUSH_HOURS = 12;
export const norm = (t: string) => t.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
type Response = { answer: string; impaired: boolean };
type Deal = { id: string; name: string; parties: string[]; closed: string | null; terms: string[]; responses: Record<string, Response> };
type StanceRec = { id: string; what: string; stance: Stance; act: string | null; words: string[] };
type Limit = { who: string; name: string; firm: boolean };
type Push = { who: string; by: string; at: string };
type State = { deals: Record<string, Deal>; limits: Record<string, Limit>; stances: Record<string, Record<string, StanceRec>>; pushes: Push[] };

/** agreed, declined, withdrawn, pending, recheck (a yes given while impaired), done or cancelled. */
export function dealStatus(d: Pick<Deal, 'closed' | 'responses'>): string {
    if (d.closed) return d.closed;
    const r = Object.values(d.responses);
    if (r.some(x => x.answer === 'withdrawn')) return 'withdrawn';
    if (r.some(x => x.answer === 'no')) return 'declined';
    if (r.every(x => x.answer === 'yes')) return r.some(x => x.impaired) ? 'recheck' : 'agreed';
    return 'pending';
}
/** Someone's stance on a thing: by its id, the act it stands for, its words, another name for it, or words around it. */
export function stanceFor<R extends StanceRec>(s: { stances: Record<string, Record<string, R>> }, who: string, key: string): R | null {
    const all = Object.values(s.stances[who] ?? {});
    const k = norm(key);
    if (!k) return null;
    return all.find(x => x.id === key || x.act === key) ?? all.find(x => norm(x.what) === k) ?? all.find(x => x.words.some(w => norm(w) === k))
        ?? all.find(x => k.length >= 3 && (` ${norm(x.what)} `.includes(` ${k} `) || ` ${k} `.includes(` ${norm(x.what)} `))) ?? null;
}
export const limitFor = (s: State, who: string, words: readonly string[]) => {
    const ws = words.map(norm).filter(w => w.length >= 3);
    return Object.values(s.limits).find(l => l.who === who && l.firm && ws.some(w => ` ${norm(l.name)} `.includes(` ${w} `))) ?? null;
};
export const dealFor = (s: State, who: string, by: string, words: readonly string[]) => {
    const ws = words.map(norm).filter(w => w.length >= 3);
    return Object.values(s.deals).find(d => !d.closed && d.parties.includes(who) && d.parties.includes(by) && Object.values(d.responses).every(r => r.answer === 'yes' && !r.impaired)
        && ws.some(w => ` ${norm([d.name, ...d.terms].join(' '))} `.includes(` ${w} `))) ?? null;
};
export const recentPushes = (s: State, who: string, by: string | null, now: string) => s.pushes.filter(p => p.who === who && (!by || p.by === by) && diffMinutes(p.at, now) < PUSH_HOURS * 60);

/**
 * How willing `who` is, right now, to do `key` with `by`: yes, conditions, not now or no, with the score and reasons.
 * how: ask (asked or suggested) or narrate (written as already happening); words: other names for it.
 */
export function willingness(r: Reader, who: string, by: string, key: string, opt: { how?: 'ask' | 'narrate'; words?: readonly string[] } = {}) {
    const s = r.select<State>('consent', 'state');
    const now = r.select<string>('clock', 'at');
    const st = stanceFor(s, who, key);
    const names = [key, st?.what, ...(opt.words ?? [])].filter((x): x is string => !!x);
    const limit = limitFor(s, who, names);
    if (st?.stance === 'hard limit' || limit) return { answer: 'no', score: -100, stance: 'hard limit', reasons: [limit ? `a firm limit: ${limit.name}` : 'a hard limit'] };
    const deal = dealFor(s, who, by, names);
    if (deal) return { answer: 'yes', score: 100, stance: st?.stance ?? 'neutral', reasons: [`they agreed to it: ${deal.name}`] };
    const stance = st?.stance ?? 'neutral';
    let score = LEAN[stance]!;
    const reasons = [st ? stance : 'no recorded stance'];
    const meter = (k: string) => (r.has('meter') ? Number(r.select<number | null>('meter', 'value', who, k) ?? 0) : 0);
    const arousal = meter('arousal'), stress = meter('stress');
    const turnedOn = Math.max(0, Math.min(20, Math.round((arousal - 30) / 3)));
    if (turnedOn) { score += turnedOn; reasons.push('worked up'); }
    if (stress > 50) { const d = Math.min(15, Math.round((stress - 50) / 4)); score -= d; if (d) reasons.push('stressed'); }
    const rel = r.has('relation') ? r.select<{ values: Record<string, number> } | null>('relation', 'tie', who, by)?.values ?? {} : {};
    if (rel['trust'] != null || rel['emotional safety'] != null) {
        const t = ((rel['trust'] ?? rel['emotional safety']!) + (rel['emotional safety'] ?? rel['trust']!)) / 2;
        const d = Math.max(-10, Math.min(10, Math.round((t - 50) / 5)));
        if (d) { score += d; reasons.push(d > 0 ? 'trusts them' : 'does not trust them'); }
    }
    if ((rel['resentment'] ?? 0) > 0) { score -= Math.round(rel['resentment']! / 4); reasons.push('resentful'); }
    if (opt.how === 'narrate') { score -= 10; reasons.push('it was presumed, not asked'); } else { score += 10; reasons.push('asked'); }
    const pushed = recentPushes(s, who, by, now).length;
    if (pushed) { score -= 25 * pushed; reasons.push(`pushed ${pushed} time${pushed > 1 ? 's' : ''} already`); }
    let answer = score >= 30 ? 'yes' : score >= 5 ? 'conditions' : score >= -25 ? 'not now' : 'no';
    if (stance === 'strongly dislikes') answer = 'no';
    return { answer, score, stance, reasons };
}
