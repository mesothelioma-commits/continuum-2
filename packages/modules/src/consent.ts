// Consent 1.0.0 (P06.2, legacy deal.propose, deal.respond, deal.withdraw, deal.terms, deal.close, deal.reopen,
// limit.set, limit.remove, stance.set, stance.shift, push.record, permit.add, permit.use, permit.end): agreements and
// their answers, people's limits, how each person feels about doing something (a stance on a ladder from hard limit to
// favorite) and how willing they are right now, pushing after a no, and standing go-aheads ("photograph me whenever").
//
// An agreement is agreed when everyone has said yes; a no declines it, a withdrawal ends it; changed terms need fresh
// answers from everyone but who changed them. A model marks it done only once everyone has said yes, and never a
// cancelled one (reopen it first). A stance moves one step a day, by what happens in the story; a hard limit moves only
// through an open agreement the person said yes to, and only a person or the campaign makes something a hard limit.
// Willingness is computed, never chosen by chance. Follows Continuum Next 0.99.160 (src/state/ops.js deal.*, limit.*,
// dealOf, dealStatus; src/state/stances.js; src/state/permits.js), except that the engine gives the ids, a yes is not
// yet checked against a capacity rule (rules are rebuilt in P06.4; until then no yes is impaired), and body meters
// (arousal, stress) are read when the health modules are installed.
import { z } from 'zod';
import type { ModuleDef, PlanCtx, Reader } from '@cn2/core';
import { Ref, Text, findPerson, no, op } from './shared.ts';
import { STAMP, diffMinutes } from './when.ts';

export const STANCES = ['hard limit', 'strongly dislikes', 'dislikes', 'neutral', 'enjoys', 'loves', 'favorite'] as const;
type Stance = (typeof STANCES)[number];
const LEAN: Record<string, number> = { 'strongly dislikes': -65, dislikes: -35, neutral: 0, enjoys: 35, loves: 60, favorite: 80 };
export const PUSH_HOURS = 12;
const ANSWERS = ['yes', 'no', 'maybe'] as const;
type Answer = (typeof ANSWERS)[number] | 'pending' | 'withdrawn';
const ENDED = ['done', 'cancelled', 'declined', 'withdrawn'];

const Response = z.strictObject({ answer: z.enum(['pending', 'yes', 'no', 'maybe', 'withdrawn']), at: z.string().regex(STAMP).nullable(), impaired: z.boolean(), note: z.string().max(300) });
const Deal = z.strictObject({
    id: z.string(), name: z.string().min(1).max(200), by: z.string(), parties: z.array(z.string()).min(2), at: z.string().regex(STAMP), closed: z.enum(['done', 'cancelled']).nullable(),
    terms: z.array(z.string().max(200)).max(20), responses: z.record(z.string(), Response), history: z.array(z.strictObject({ at: z.string().regex(STAMP), who: z.string().nullable(), what: z.string() })).max(30),
});
type Deal = z.infer<typeof Deal>;
const Limit = z.strictObject({ id: z.string(), who: z.string(), name: z.string().min(1).max(300), firm: z.boolean(), at: z.string().regex(STAMP) });
type Limit = z.infer<typeof Limit>;
const StanceRec = z.strictObject({
    id: z.string(), what: z.string().min(1).max(80), stance: z.enum(STANCES), act: z.string().max(60).nullable(), words: z.array(z.string().max(40)).max(12), note: z.string().max(200),
    shifts: z.array(z.strictObject({ at: z.string().regex(STAMP), from: z.enum(STANCES), to: z.enum(STANCES), why: z.string().max(200) })),
});
type StanceRec = z.infer<typeof StanceRec>;
const Push = z.strictObject({ who: z.string(), by: z.string(), what: z.string().max(120), at: z.string().regex(STAMP), n: z.number().int().min(1), hard: z.boolean(), ends: z.boolean() });
type Push = z.infer<typeof Push>;
const Permit = z.strictObject({ id: z.string(), who: z.string(), from: z.string(), name: z.string().min(1).max(300), every: z.number().min(1).max(720), at: z.string().regex(STAMP), lastUsed: z.string().regex(STAMP).nullable(), uses: z.number().int().min(0) });
type Permit = z.infer<typeof Permit>;
const State = z.strictObject({
    deals: z.record(z.string(), Deal), limits: z.record(z.string(), Limit), stances: z.record(z.string(), z.record(z.string(), StanceRec)),
    pushes: z.array(Push).max(50), permits: z.record(z.string(), Permit),
});
type State = z.infer<typeof State>;
type Ctx = PlanCtx<State>;
type Actor = { id: string; name: string };

const nowOf = (read: Reader) => read.select<string>('clock', 'at');
const firstName = (read: Reader, id: string) => (read.select<Actor | null>('actor', 'get', id)?.name ?? id).split(' ')[0]!;
const norm = (t: string) => t.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

/** agreed, declined, withdrawn, pending, recheck (a yes given while impaired), done or cancelled. */
export function dealStatus(d: Deal): string {
    if (d.closed) return d.closed;
    const r = Object.values(d.responses);
    if (r.some(x => x.answer === 'withdrawn')) return 'withdrawn';
    if (r.some(x => x.answer === 'no')) return 'declined';
    if (r.every(x => x.answer === 'yes')) return r.some(x => x.impaired) ? 'recheck' : 'agreed';
    return 'pending';
}
const ended = (d: Deal) => ENDED.includes(dealStatus(d));
/**
 * An agreement by its title (the open one with it, else the newest), by its id, or "Title [id]" for an older one. To
 * act on an open agreement (open), one that has ended goes to the open one proposed again with its title.
 */
function dealOf(s: State, ref: string, open: boolean): { deal: Deal } | { refuse: never } {
    const tagged = /\[([^\]]+)\]\s*$/.exec(ref);
    let d: Deal | undefined = tagged ? s.deals[tagged[1]!] : undefined;
    if (!d) {
        const all = Object.values(s.deals).filter(x => x.name.toLowerCase() === ref.trim().toLowerCase());
        if (all.length) {
            const live = all.filter(x => !ended(x));
            if (live.length > 1) return no('payload.deal', `"${ref}" names ${live.length} open proposals (${live.map(x => `${x.name} [${x.id}]`).join(', ')}): say which`, 'ambiguous', live.map(x => ({ id: x.id, name: x.name }))) as never;
            d = live[0] ?? all.at(-1);
        } else d = s.deals[ref];
    }
    if (!d) return no('payload.deal', `no proposal "${ref}"`, 'not_found') as never;
    if (open && ended(d)) {
        const again = Object.values(s.deals).filter(x => x !== d && !ended(x) && x.name.toLowerCase() === d!.name.toLowerCase()).at(-1);
        if (again) return { deal: again };
        if (['done', 'cancelled'].includes(dealStatus(d))) return no('payload.deal', `"${d.name}" is ${dealStatus(d)}: propose it again for a new answer`) as never;
    }
    return { deal: d };
}
function answered(d: Deal, who: string, answer: Answer, note: string, at: string, what?: string): Deal {
    const history = [...d.history, { at, who, what: what ?? `answered ${answer}` }].slice(-30);
    return { ...d, responses: { ...d.responses, [who]: { answer, at, impaired: false, note } }, history };
}
const termList = (v: string | readonly string[] | undefined) => (v === undefined || v === '' ? [] : (typeof v === 'string' ? [v] : v).map(t => t.trim()).filter(Boolean).map(t => t.slice(0, 200)).slice(0, 20));

function stanceOf(v: string): Stance | null {
    const n = norm(v).replace(/ +/g, ' ');
    return (STANCES as readonly string[]).includes(n) ? (n as Stance) : ({ 'strong dislike': 'strongly dislikes', dislike: 'dislikes', 'personal favorite': 'favorite', love: 'loves', enjoy: 'enjoys', limit: 'hard limit' } as Record<string, Stance>)[n] ?? null;
}
/** Someone's stance on a thing: by its id, the act it stands for, its words, another name for it, or words around it. */
export function stanceFor(s: State, who: string, key: string): StanceRec | null {
    const all = Object.values(s.stances[who] ?? {});
    const k = norm(key);
    if (!k) return null;
    return all.find(x => x.id === key || x.act === key) ?? all.find(x => norm(x.what) === k) ?? all.find(x => x.words.some(w => norm(w) === k))
        ?? all.find(x => k.length >= 3 && (` ${norm(x.what)} `.includes(` ${k} `) || ` ${k} `.includes(` ${norm(x.what)} `))) ?? null;
}
const limitFor = (s: State, who: string, words: readonly string[]) => {
    const ws = words.map(norm).filter(w => w.length >= 3);
    return Object.values(s.limits).find(l => l.who === who && l.firm && ws.some(w => ` ${norm(l.name)} `.includes(` ${w} `))) ?? null;
};
const dealFor = (s: State, who: string, by: string, words: readonly string[]) => {
    const ws = words.map(norm).filter(w => w.length >= 3);
    return Object.values(s.deals).find(d => !d.closed && d.parties.includes(who) && d.parties.includes(by) && Object.values(d.responses).every(r => r.answer === 'yes' && !r.impaired)
        && ws.some(w => ` ${norm([d.name, ...d.terms].join(' '))} `.includes(` ${w} `))) ?? null;
};
const recentPushes = (s: State, who: string, by: string | null, now: string) => s.pushes.filter(p => p.who === who && (!by || p.by === by) && diffMinutes(p.at, now) < PUSH_HOURS * 60);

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
function permitOf(s: State, ref: string): Permit | null {
    if (s.permits[ref]) return s.permits[ref];
    const n = ref.toLowerCase();
    const hits = Object.values(s.permits).filter(p => p.id.toLowerCase() === n || p.name.toLowerCase() === n);
    return hits.length === 1 ? hits[0]! : null;
}
const person = (c: Ctx, ref: string, field: string) => findPerson(c.read, ref, field);
const Terms = z.union([Text(200), z.array(Text(200)).max(40)]);

export const consent: ModuleDef<State> = {
    id: 'consent', version: '1.0.0', engine: '^1.0.0',
    summary: 'Agreements and their answers, people\'s limits and stances, pushing after a no, standing go-aheads, and how willing someone is right now.',
    requires: { actor: '^1.0.0', clock: '^2.0.0' }, optional: { place: '^1.2.0', relation: '^1.0.0', meter: '^1.0.0' },
    state: State, initial: { deals: {}, limits: {}, stances: {}, pushes: [], permits: {} },
    commands: {
        'consent.propose': {
            summary: 'Someone (by) proposes something to others (with: names, or "present": those where they are, as when not said), with terms.',
            schema: 1, payload: z.strictObject({ title: Text(200).min(1), by: Ref, with: z.union([z.literal('present'), Ref, z.array(Ref).max(20)]).optional(), terms: Terms.optional() }),
            permissions: ['owner', 'player', 'system', 'model'],
            plan: (c: Ctx, p: { title: string; by: string; with?: string | string[]; terms?: string | string[] }) => {
                const by = person(c, p.by, 'payload.by');
                if ('refuse' in by) return by;
                let others: string[] = [];
                if (p.with === undefined || p.with === 'present') {
                    const at = c.read.has('place') ? c.read.select<string | null>('place', 'placeOf', by.id) : null;
                    others = at ? c.read.select<string[]>('place', 'here', at).filter(a => a !== by.id) : [];
                } else for (const r of typeof p.with === 'string' ? [p.with] : p.with) { const x = person(c, r, 'payload.with'); if ('refuse' in x) return x; others.push(x.id); }
                const parties = [...new Set([by.id, ...others])];
                if (parties.length < 2) return no('payload.with', 'a proposal needs at least two people');
                if (Object.values(c.state.deals).some(d => !ended(d) && d.name.toLowerCase() === p.title.toLowerCase())) return no('payload.title', 'that proposal is already open');
                const at = nowOf(c.read);
                const fresh: Deal = { id: c.newId(), name: p.title, by: by.id, parties, at, closed: null, terms: termList(p.terms), responses: Object.fromEntries(parties.map(x => [x, { answer: 'pending' as const, at: null, impaired: false, note: '' }])), history: [] };
                return { events: [{ type: 'consent.deal_set', data: answered(fresh, by.id, 'yes', '', at, 'proposed') }] };
            },
        },
        'consent.respond': {
            summary: 'Someone answers a proposal: yes, no or maybe, with a note.',
            schema: 1, payload: z.strictObject({ deal: Ref, who: Ref, answer: z.enum(ANSWERS), note: Text(300).optional() }),
            permissions: ['owner', 'player', 'system', 'model'],
            plan: (c: Ctx, p: { deal: string; who: string; answer: Answer; note?: string }) => {
                const f = dealOf(c.state, p.deal, true);
                if ('refuse' in f) return f;
                const w = person(c, p.who, 'payload.who');
                if ('refuse' in w) return w;
                const d = f.deal.parties.includes(w.id) ? f.deal : { ...f.deal, parties: [...f.deal.parties, w.id] };
                return { events: [{ type: 'consent.deal_set', data: answered(d, w.id, p.answer, p.note ?? '', nowOf(c.read)) }] };
            },
        },
        'consent.withdraw': {
            summary: 'Someone who is part of a proposal withdraws from it.',
            schema: 1, payload: z.strictObject({ deal: Ref, who: Ref, note: Text(300).optional() }), permissions: ['owner', 'player', 'system', 'model'],
            plan: (c: Ctx, p: { deal: string; who: string; note?: string }) => {
                const f = dealOf(c.state, p.deal, true);
                if ('refuse' in f) return f;
                const w = person(c, p.who, 'payload.who');
                if ('refuse' in w) return w;
                if (!f.deal.parties.includes(w.id)) return no('payload.who', `${firstName(c.read, w.id)} is not part of "${f.deal.name}"`);
                return { events: [{ type: 'consent.deal_set', data: answered(f.deal, w.id, 'withdrawn', p.note ?? '', nowOf(c.read), 'withdrew') }] };
            },
        },
        'consent.terms': {
            summary: 'Terms added or taken out (by: who changed them, who agrees to them); everyone else answers again.',
            schema: 1, payload: z.strictObject({ deal: Ref, by: Ref.optional(), add: Terms.optional(), remove: Terms.optional() }), permissions: ['owner', 'player', 'system', 'model'],
            plan: (c: Ctx, p: { deal: string; by?: string; add?: string | string[]; remove?: string | string[] }) => {
                const f = dealOf(c.state, p.deal, true);
                if ('refuse' in f) return f;
                let by: string | null = null;
                if (p.by) { const x = person(c, p.by, 'payload.by'); if ('refuse' in x) return x; by = x.id; }
                const add = termList(p.add), remove = termList(p.remove).map(t => t.toLowerCase());
                if (!add.length && !remove.length) return no('payload', 'say what to add or remove', 'invalid');
                const was = f.deal, at = nowOf(c.read);
                const terms = [...was.terms.filter(t => !remove.includes(t.toLowerCase())), ...add.filter(t => !was.terms.some(x => x.toLowerCase() === t.toLowerCase()))].slice(0, 20);
                const responses = { ...was.responses };
                for (const x of was.parties) if (x !== by && responses[x]!.answer !== 'no') responses[x] = { answer: 'pending', at: null, impaired: false, note: '' };
                let d: Deal = { ...was, terms, responses };
                d = by ? answered(d, by, 'yes', '', at, 'changed the terms') : { ...d, history: [...d.history, { at, who: null, what: 'terms changed' }].slice(-30) };
                return { events: [{ type: 'consent.deal_set', data: d }] };
            },
        },
        'consent.close': {
            summary: 'A proposal is done (carried out: a model needs everyone\'s yes first, and never a cancelled one) or cancelled.',
            schema: 1, payload: z.strictObject({ deal: Ref, status: z.enum(['done', 'cancelled']) }), permissions: ['owner', 'player', 'system', 'model'],
            plan: (c: Ctx, p: { deal: string; status: 'done' | 'cancelled' }) => {
                const f = dealOf(c.state, p.deal, false);
                if ('refuse' in f) return f;
                const d = f.deal;
                if (c.role === 'model' && p.status === 'done') {
                    const missing = d.parties.filter(x => d.responses[x]?.answer !== 'yes');
                    if (missing.length) return no('payload.status', `not everyone has agreed yet (${missing.map(x => c.read.select<Actor | null>('actor', 'get', x)?.name ?? x).join(', ')}); an agreement is done only once it has been carried out`);
                    if (Object.values(d.responses).some(x => x.answer === 'yes' && x.impaired)) return no('payload.status', `"${d.name}" has a yes given while impaired: it needs checking again before it is done (by hand)`);
                    if (d.closed === 'cancelled') return no('payload.status', `"${d.name}" was cancelled: reopen it before it can be done`);
                }
                const at = nowOf(c.read);
                return { events: [{ type: 'consent.deal_set', data: { ...d, closed: p.status, history: [...d.history, { at, who: null, what: p.status }].slice(-30) } }] };
            },
        },
        'consent.reopen': {
            summary: 'Open a closed proposal again, by hand (not while another with its title is open).',
            schema: 1, payload: z.strictObject({ deal: Ref }), permissions: ['owner', 'player', 'system'],
            plan: (c: Ctx, p: { deal: string }) => {
                const f = dealOf(c.state, p.deal, false);
                if ('refuse' in f) return f;
                const d = f.deal;
                if (!d.closed) return no('payload.deal', `"${d.name}" is not closed: nothing to reopen`);
                const back = { ...d, closed: null };
                const twin = !ended(back) && Object.values(c.state.deals).find(x => x.id !== d.id && !ended(x) && x.name.toLowerCase() === d.name.toLowerCase());
                if (twin) return no('payload.deal', `"${d.name}" is already open again (${d.name} [${twin.id}]): answer or close that one`);
                return { events: [{ type: 'consent.deal_set', data: back }] };
            },
        },
        'consent.limit': {
            summary: 'One of someone\'s limits, in their words: firm (the default) or soft. The same words again only change firm.',
            schema: 1, payload: z.strictObject({ who: Ref, text: Text(300).min(1), firm: z.boolean().optional() }), permissions: ['owner', 'player', 'system', 'model'],
            plan: (c: Ctx, p: { who: string; text: string; firm?: boolean }) => {
                const w = person(c, p.who, 'payload.who');
                if ('refuse' in w) return w;
                const had = Object.values(c.state.limits).find(l => l.who === w.id && l.name.toLowerCase() === p.text.toLowerCase());
                if (had) return p.firm === undefined ? {} : { events: [{ type: 'consent.limit_set', data: { ...had, firm: p.firm } }] };
                return { events: [{ type: 'consent.limit_set', data: { id: c.newId(), who: w.id, name: p.text, firm: p.firm !== false, at: nowOf(c.read) } }] };
            },
        },
        'consent.unlimit': {
            summary: 'A limit no longer holds (by its id or its words), by hand.',
            schema: 1, payload: z.strictObject({ limit: Ref }), permissions: ['owner', 'player', 'system'],
            plan: (c: Ctx, p: { limit: string }) => {
                const hits = c.state.limits[p.limit] ? [c.state.limits[p.limit]!] : Object.values(c.state.limits).filter(l => l.name.toLowerCase() === p.limit.toLowerCase());
                if (!hits.length) return no('payload.limit', `no limit "${p.limit}"`, 'not_found');
                if (hits.length > 1) return no('payload.limit', `${hits.length} limits say that: name one by id`, 'ambiguous', hits.map(l => ({ id: l.id, name: l.name })));
                return { events: [{ type: 'consent.limit_removed', data: { id: hits[0]!.id } }] };
            },
        },
        'consent.stance': {
            summary: 'How someone feels about doing something (what, up to 80 characters): hard limit, strongly dislikes, dislikes, neutral, enjoys, loves, favorite; the act it stands for, other words for it, a note; or remove one. By the campaign or by hand.',
            schema: 1,
            payload: z.strictObject({ who: Ref, what: Text(80).optional(), stance: Text(40).optional(), act: Text(60).optional(), words: z.array(Text(40).min(1)).max(12).optional(), note: Text(200).optional(), remove: z.union([z.literal(true), Text(80).min(1)]).optional() }),
            permissions: ['owner', 'player', 'system'],
            plan: (c: Ctx, p: { who: string; what?: string; stance?: string; act?: string; words?: string[]; note?: string; remove?: true | string }) => {
                const w = person(c, p.who, 'payload.who');
                if ('refuse' in w) return w;
                if (p.remove !== undefined) {
                    const st = stanceFor(c.state, w.id, p.remove === true ? p.what ?? '' : p.remove);
                    return st ? { events: [{ type: 'consent.stance_removed', data: { who: w.id, id: st.id } }] } : no('payload.remove', `${firstName(c.read, w.id)} has no stance on "${p.remove === true ? p.what ?? '' : p.remove}"`, 'not_found');
                }
                if (!p.what) return no('payload.what', 'what: the act or topic, up to 80 characters', 'invalid');
                const stance = stanceOf(p.stance ?? '');
                if (!stance) return no('payload.stance', `stance must be one of: ${STANCES.join(', ')}`, 'invalid');
                const all = c.state.stances[w.id] ?? {};
                const had = Object.values(all).find(x => norm(x.what) === norm(p.what!) || (p.act && x.act === p.act));
                const rec: StanceRec = { ...(had ?? { shifts: [] }), id: had?.id ?? c.newId(), what: p.what, stance, act: p.act ?? had?.act ?? null, words: p.words ?? had?.words ?? [], note: p.note || had?.note || '' };
                return { events: [{ type: 'consent.stance_set', data: { who: w.id, stance: rec } }] };
            },
        },
        'consent.shift': {
            summary: 'A stance moves one step (toward yes: more willing; no: less), at most once a day, for what happened (why). A hard limit moves only with an open agreement they said yes to (deal); only a person or the campaign makes something a hard limit.',
            schema: 1, payload: z.strictObject({ who: Ref, stance: Ref, toward: z.enum(['yes', 'no']), why: Text(200).min(1), deal: Ref.optional() }), permissions: ['owner', 'player', 'system', 'model'],
            plan: (c: Ctx, p: { who: string; stance: string; toward: 'yes' | 'no'; why: string; deal?: string }) => {
                const w = person(c, p.who, 'payload.who');
                if ('refuse' in w) return w;
                const st = stanceFor(c.state, w.id, p.stance);
                if (!st) return no('payload.stance', `${firstName(c.read, w.id)} has no stance on "${p.stance}"`, 'not_found');
                const i = STANCES.indexOf(st.stance), j = i + (p.toward === 'yes' ? 1 : -1);
                if (j < 0 || j >= STANCES.length) return no('payload.toward', `${firstName(c.read, w.id)} is already at "${st.stance}"`);
                if (st.stance === 'hard limit') {
                    const f = p.deal ? dealOf(c.state, p.deal, false) : null;
                    const d = f && 'deal' in f ? f.deal : null;
                    if (!d || d.closed || !d.parties.includes(w.id) || d.responses[w.id]?.answer !== 'yes' || d.responses[w.id]?.impaired) return no('payload.deal', 'a hard limit changes only with an open agreement they said a sober yes to (deal)');
                }
                if (j === 0) return no('payload.toward', 'only the campaign or the player makes something a hard limit');
                const at = nowOf(c.read), last = st.shifts.at(-1);
                if (last && diffMinutes(last.at, at) < 24 * 60) return no('payload.stance', `${firstName(c.read, w.id)}'s stance on ${st.what} already changed in the last day`);
                const rec: StanceRec = { ...st, stance: STANCES[j]!, shifts: [...st.shifts, { at, from: st.stance, to: STANCES[j]!, why: p.why }] };
                return { events: [{ type: 'consent.stance_set', data: { who: w.id, stance: rec } }] };
            },
        },
        'consent.push': {
            summary: 'Someone (by) pushed again after another (who) said no: trust falls and resentment grows, more with each push in twelve hours and twice as much over a hard limit; at the third they end the scene.',
            schema: 1, payload: z.strictObject({ who: Ref, by: Ref, what: Text(120).min(1) }), permissions: ['owner', 'player', 'system', 'model'],
            plan: (c: Ctx, p: { who: string; by: string; what: string }) => {
                const w = person(c, p.who, 'payload.who'); if ('refuse' in w) return w;
                const b = person(c, p.by, 'payload.by'); if ('refuse' in b) return b;
                if (w.id === b.id) return no('payload.by', 'a push is by one person on another');
                const at = nowOf(c.read);
                const n = recentPushes(c.state, w.id, b.id, at).length + 1;
                const hard = stanceFor(c.state, w.id, p.what)?.stance === 'hard limit' || !!limitFor(c.state, w.id, [p.what]);
                const k = (n >= 2 ? 2 : 1) * (hard ? 2 : 1);
                const changes = [{ key: 'trust', delta: -4 * k, base: 50 }, { key: 'resentment', delta: 5 * k, base: 0 }, ...(n >= 2 ? [{ key: 'emotional safety', delta: -4 * k, base: 50 }] : [])];
                return {
                    events: [{ type: 'consent.pushed', data: { who: w.id, by: b.id, what: p.what, at, n, hard, ends: n >= 3 } }],
                    proposals: c.read.has('relation') ? [op('relation.adjust', { from: w.id, to: b.id, changes })] : [],
                };
            },
        },
        'consent.permit': {
            summary: 'A standing go-ahead: someone (who) may do something (what) without asking the one who gave it (from); every: story hours (1–720, 24 if not said) after which an unused one is brought up; permit: one to reword between the same two.',
            schema: 1, payload: z.strictObject({ who: Ref, from: Ref, what: Text(300).min(1), every: z.number().min(1).max(720).optional(), permit: Ref.optional() }), permissions: ['owner', 'player', 'system', 'model'],
            plan: (c: Ctx, p: { who: string; from: string; what: string; every?: number; permit?: string }) => {
                const a = person(c, p.who, 'payload.who'); if ('refuse' in a) return a;
                const b = person(c, p.from, 'payload.from'); if ('refuse' in b) return b;
                let who = a.id, from = b.id;
                // v1: the tracker sometimes swapped them; "Robin may film Robin" names its own holder and not the giver.
                const names = (id: string) => new RegExp(`\\b${firstName(c.read, id).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i').test(p.what);
                if (who !== from && names(who) && !names(from)) [who, from] = [from, who];
                if (who === from) return no('payload.from', 'a go-ahead is given by one person to another');
                const every = p.every ?? 24;
                if (p.permit) {
                    const had = permitOf(c.state, p.permit);
                    if (!had) return no('payload.permit', `no standing go-ahead "${p.permit}"`, 'not_found');
                    if (had.who !== who || had.from !== from) return no('payload.permit', 'that go-ahead is between other people');
                    return { events: [{ type: 'consent.permit_set', data: { ...had, name: p.what, every } }] };
                }
                if (Object.values(c.state.permits).some(x => x.who === who && x.from === from && x.name.toLowerCase() === p.what.toLowerCase())) return {};
                return { events: [{ type: 'consent.permit_set', data: { id: c.newId(), who, from, name: p.what, every, at: nowOf(c.read), lastUsed: null, uses: 0 } }] };
            },
        },
        'consent.use': {
            summary: 'A standing go-ahead was just used.',
            schema: 1, payload: z.strictObject({ permit: Ref }), permissions: ['owner', 'player', 'system', 'model'],
            plan: (c: Ctx, p: { permit: string }) => {
                const x = permitOf(c.state, p.permit);
                return x ? { events: [{ type: 'consent.permit_set', data: { ...x, lastUsed: nowOf(c.read), uses: x.uses + 1 } }] } : no('payload.permit', `no standing go-ahead "${p.permit}"`, 'not_found');
            },
        },
        'consent.revoke': {
            summary: 'The one who gave a standing go-ahead takes it back.',
            schema: 1, payload: z.strictObject({ permit: Ref }), permissions: ['owner', 'player', 'system', 'model'],
            plan: (c: Ctx, p: { permit: string }) => {
                const x = permitOf(c.state, p.permit);
                return x ? { events: [{ type: 'consent.permit_removed', data: { id: x.id } }] } : no('payload.permit', `no standing go-ahead "${p.permit}"`, 'not_found');
            },
        },
    },
    events: {
        'consent.deal_set': { summary: 'A proposal, as it now stands.', data: Deal, reduce: (s, d: Deal) => ({ ...s, deals: { ...s.deals, [d.id]: d } }), affected: (d: Deal) => d.parties },
        'consent.limit_set': { summary: 'A limit, as it now stands.', data: Limit, reduce: (s, d: Limit) => ({ ...s, limits: { ...s.limits, [d.id]: d } }), affected: (d: Limit) => [d.who] },
        'consent.limit_removed': { summary: 'A limit no longer holds.', data: z.strictObject({ id: z.string() }), reduce: (s, d: { id: string }) => { const limits = { ...s.limits }; delete limits[d.id]; return { ...s, limits }; } },
        'consent.stance_set': {
            summary: 'Someone\'s stance on something, as it now stands.', data: z.strictObject({ who: z.string(), stance: StanceRec }),
            reduce: (s, d: { who: string; stance: StanceRec }) => ({ ...s, stances: { ...s.stances, [d.who]: { ...s.stances[d.who], [d.stance.id]: d.stance } } }), affected: (d: { who: string }) => [d.who],
        },
        'consent.stance_removed': {
            summary: 'A stance was taken away.', data: z.strictObject({ who: z.string(), id: z.string() }),
            reduce: (s, d: { who: string; id: string }) => { const mine = { ...s.stances[d.who] }; delete mine[d.id]; return { ...s, stances: { ...s.stances, [d.who]: mine } }; },
        },
        'consent.pushed': { summary: 'Someone pushed after a no.', data: Push, reduce: (s, d: Push) => ({ ...s, pushes: [...s.pushes, d].slice(-50) }), affected: (d: Push) => [d.who, d.by] },
        'consent.permit_set': { summary: 'A standing go-ahead, as it now stands.', data: Permit, reduce: (s, d: Permit) => ({ ...s, permits: { ...s.permits, [d.id]: d } }), affected: (d: Permit) => [d.who, d.from] },
        'consent.permit_removed': { summary: 'A standing go-ahead was taken back.', data: z.strictObject({ id: z.string() }), reduce: (s, d: { id: string }) => { const permits = { ...s.permits }; delete permits[d.id]; return { ...s, permits }; } },
    },
    selectors: {
        state: s => s,
        deals: s => Object.values(s.deals),
        status: (s, id: string) => (s.deals[id] ? dealStatus(s.deals[id]) : null),
        limits: s => Object.values(s.limits),
        stances: (s, who: string) => Object.values(s.stances[who] ?? {}),
        pushes: s => s.pushes,
        permits: s => Object.values(s.permits),
    },
    invariants: s => [
        ...Object.entries(s.deals).filter(([k, d]) => k !== d.id).map(([k]) => `proposal ${k} is filed under the wrong id`),
        ...Object.values(s.deals).filter(d => d.parties.some(x => !d.responses[x])).map(d => `proposal ${d.id} has a party with no answer`),
    ],
    modelView: s => ({ deals: Object.values(s.deals).map(d => ({ id: d.id, title: d.name, status: dealStatus(d) })) }), modelFields: ['deals'],
    examples: [
        { name: 'Robin proposes a trip to Sam', setup: [op('actor.create', { name: 'Robin' }), op('actor.create', { name: 'Sam' })], ops: [op('consent.propose', { title: 'Road trip', by: 'Robin', with: ['Sam'], terms: ['Sam drives'] })], expect: 'ok' },
        { name: 'a proposal needs two', setup: [op('actor.create', { name: 'Robin' })], ops: [op('consent.propose', { title: 'Road trip', by: 'Robin' })], expect: 'refused' },
        { name: 'Sam says yes', setup: [op('actor.create', { name: 'Robin' }), op('actor.create', { name: 'Sam' }), op('consent.propose', { title: 'Road trip', by: 'Robin', with: 'Sam' })], ops: [op('consent.respond', { deal: 'Road trip', who: 'Sam', answer: 'yes' })], expect: 'ok' },
        { name: 'Sam backs out', setup: [op('actor.create', { name: 'Robin' }), op('actor.create', { name: 'Sam' }), op('consent.propose', { title: 'Road trip', by: 'Robin', with: 'Sam' })], ops: [op('consent.withdraw', { deal: 'Road trip', who: 'Sam' })], expect: 'ok' },
        { name: 'new terms', setup: [op('actor.create', { name: 'Robin' }), op('actor.create', { name: 'Sam' }), op('consent.propose', { title: 'Road trip', by: 'Robin', with: 'Sam' })], ops: [op('consent.terms', { deal: 'Road trip', by: 'Sam', add: 'Robin pays for gas' })], expect: 'ok' },
        { name: 'a model cannot call it done before everyone said yes', role: 'model', setup: [op('actor.create', { name: 'Robin' }), op('actor.create', { name: 'Sam' }), op('consent.propose', { title: 'Road trip', by: 'Robin', with: 'Sam' })], ops: [op('consent.close', { deal: 'Road trip', status: 'done' })], expect: 'refused' },
        { name: 'reopened by hand', setup: [op('actor.create', { name: 'Robin' }), op('actor.create', { name: 'Sam' }), op('consent.propose', { title: 'Road trip', by: 'Robin', with: 'Sam' }), op('consent.close', { deal: 'Road trip', status: 'cancelled' })], ops: [op('consent.reopen', { deal: 'Road trip' })], expect: 'ok' },
        { name: 'a firm limit', setup: [op('actor.create', { name: 'Sam' })], ops: [op('consent.limit', { who: 'Sam', text: 'No filming' })], expect: 'ok' },
        { name: 'the limit is lifted, by hand', setup: [op('actor.create', { name: 'Sam' }), op('consent.limit', { who: 'Sam', text: 'No filming' })], ops: [op('consent.unlimit', { limit: 'no filming' })], expect: 'ok' },
        { name: 'Sam enjoys dancing', setup: [op('actor.create', { name: 'Sam' })], ops: [op('consent.stance', { who: 'Sam', what: 'dancing', stance: 'enjoys', words: ['dance'] })], expect: 'ok' },
        { name: 'it moves a step', setup: [op('actor.create', { name: 'Sam' }), op('consent.stance', { who: 'Sam', what: 'dancing', stance: 'enjoys' })], ops: [op('consent.shift', { who: 'Sam', stance: 'dancing', toward: 'yes', why: 'a great night out' })], expect: 'ok' },
        { name: 'Robin pushed after a no', setup: [op('actor.create', { name: 'Robin' }), op('actor.create', { name: 'Sam' })], ops: [op('consent.push', { who: 'Sam', by: 'Robin', what: 'staying over' })], expect: 'ok' },
        { name: 'Robin may photograph Sam whenever', setup: [op('actor.create', { name: 'Robin' }), op('actor.create', { name: 'Sam' })], ops: [op('consent.permit', { who: 'Robin', from: 'Sam', what: 'photograph Sam whenever' })], expect: 'ok' },
        { name: 'used', setup: [op('actor.create', { name: 'Robin' }), op('actor.create', { name: 'Sam' }), op('consent.permit', { who: 'Robin', from: 'Sam', what: 'photograph Sam' })], ops: [op('consent.use', { permit: 'photograph Sam' })], expect: 'ok' },
        { name: 'taken back', setup: [op('actor.create', { name: 'Robin' }), op('actor.create', { name: 'Sam' }), op('consent.permit', { who: 'Robin', from: 'Sam', what: 'photograph Sam' })], ops: [op('consent.revoke', { permit: 'photograph Sam' })], expect: 'ok' },
    ],
};
