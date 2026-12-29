// Goal 1.0.0 (P06.4, legacy goal.set, offscreen.add, offscreen.reveal): what people want (an ambition, a need, a
// promise, an appointment, a social plan, money, a private project, a reason to get in touch), with motive, priority,
// deadline, what it takes, alternatives and when to give it up; and the off-screen ledger: what someone did while away,
// with whom, where, what it cost and what they bought or changed into, and what anyone can see afterwards (the rest is
// known only to those who are told). The story never sets the player's character's goals, and the player's character is
// never off-screen. Follows Continuum Next 0.99.160 (src/state/goals.js), except that the engine gives the ids, and that
// the planner that acts on a goal off-screen (decide, runGoals) is not here yet (follow-ups).
import { z } from 'zod';
import type { ModuleDef, Operation, PlanCtx, Reader, Refusal } from '@cn2/core';
import { Ref, findNamed, findPerson, no, op } from './shared.ts';
import { STAMP, addMinutes, diffMinutes, fromMs, toMs } from './when.ts';
import { coldTowards, commitments, dayText, firstName, freeTime, lacks, minutesOf, overlap as crosses, parties, payFrom, takenAt, toFetch, travelMinutes, type Needs as PlanNeeds, type Span } from './planning.ts';

export const GOAL_KINDS = ['ambition', 'need', 'promise', 'appointment', 'social', 'money', 'project', 'contact'] as const;
const STATUSES = ['open', 'done', 'abandoned', 'postponed'] as const;
const OFFSCREEN_MAX = 300;
const Needs = z.strictObject({
    cents: z.number().int().min(0).optional(), minutes: z.number().int().min(5).max(1440).optional(), place: z.string().optional(), items: z.array(z.string()).max(8).optional(),
    with: z.array(z.string()).max(8).optional(), buys: z.array(z.string()).max(8).optional(), visible: z.array(z.string()).max(6).optional(), private: z.literal(true).optional(),
});
type Needs = z.infer<typeof Needs>;
const Goal = z.strictObject({
    id: z.string(), who: z.string(), title: z.string().min(1).max(160), kind: z.enum(GOAL_KINDS), priority: z.number().int().min(1).max(5), status: z.enum(['open', 'done', 'abandoned']),
    at: z.string().regex(STAMP).nullable(), history: z.array(z.strictObject({ at: z.string().regex(STAMP), from: z.string(), to: z.string(), why: z.string() })).max(100),
    motive: z.string().max(200).optional(), deadline: z.string().regex(STAMP).nullable().optional(), needs: Needs.optional(),
    alternatives: z.array(z.strictObject({ title: z.string().max(160), needs: z.record(z.string(), z.unknown()) })).max(4).optional(), auto: z.boolean().optional(),
    abandonIf: z.strictObject({ after: z.string().regex(STAMP).nullable(), text: z.string().max(160) }).nullable().optional(), lastWhy: z.string().max(200).optional(), postponed: z.number().int().optional(),
});
type Goal = z.infer<typeof Goal>;
const Entry = z.strictObject({
    id: z.string(), who: z.string(), from: z.string().regex(STAMP), to: z.string().regex(STAMP), what: z.string().max(160), where: z.string().nullable(), with: z.array(z.string()).max(8),
    cents: z.number().int().optional(), account: z.string().optional(), items: z.array(z.string()).optional(), wears: z.array(z.string()).optional(),
    visible: z.array(z.string()).max(6), private: z.boolean(), knownBy: z.array(z.string()), goal: z.string().optional(),
});
type Entry = z.infer<typeof Entry>;
const State = z.strictObject({ goals: z.record(z.string(), Goal), away: z.array(Entry).max(OFFSCREEN_MAX) });
type State = z.infer<typeof State>;
type Ctx = PlanCtx<State>;
const nowOf = (r: Reader) => r.select<string>('clock', 'at');
const after = (a: string, b: string) => toMs(b) - toMs(a) > 0;
const overlap = (a0: string, a1: string, b0: string, b1: string) => after(b0, a1) && after(a0, b1);
const clock = (t: string) => { const d = new Date(toMs(t)), h = d.getUTCHours(), m = d.getUTCMinutes(); return `${h % 12 || 12}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`; };
const player = (r: Reader) => r.select<string | null>('scene', 'player');
/** Where the scene is: the player's place, else the scene's. */
const herePlace = (r: Reader) => { const me = player(r); return (me ? r.select<string | null>('place', 'placeOf', me) : null) ?? r.select<string | null>('scene', 'place'); };
/** "2026-10-05T18:00" or a date (the end of that day); null if not given; or why not. */
function when(v: string | undefined, field: string): string | null | { refuse: Refusal } {
    if (v == null || v === '') return null;
    if (!/^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2}(:\d{2})?)?$/.test(v)) return no(field, `${field.replace('payload.', '')} must look like 2026-10-05T18:00`);
    return v.length === 10 ? `${v}T23:59:00` : v.length === 16 ? `${v}:00` : v;
}
const isNo = (x: unknown): x is { refuse: Refusal } => !!x && typeof x === 'object' && 'refuse' in x;
function people(r: Reader, list: string | string[] | undefined, field: string): string[] | { refuse: Refusal } {
    const out: string[] = [];
    for (const n of ([] as string[]).concat(list ?? []).filter(Boolean).slice(0, 8)) { const f = findPerson(r, n, field); if ('refuse' in f) return f; out.push(f.id); }
    return out;
}
const placeOf = (r: Reader, ref: string, field: string): { id: string } | { refuse: Refusal } => {
    const f = r.select<{ id: string } | { refuse: Refusal }>('place', 'find', ref, field);
    return 'refuse' in f ? no(field, `Unknown place "${ref}"`, 'not_found') : f;
};
/** When someone is busy between from and to: off-screen entries and appointments. */
export function busy(s: State, who: string, from: string, to: string, except: string | null): string[] {
    const out: string[] = [];
    for (const e of s.away) if (e.who === who && e.id !== except && overlap(e.from, e.to, from, to)) out.push(`already ${e.what} (${clock(e.from)}-${clock(e.to)})`);
    for (const g of Object.values(s.goals)) {
        if (g.who !== who || g.status !== 'open' || g.kind !== 'appointment' || !g.at || g.id === except) continue;
        if (overlap(g.at, addMinutes(g.at, g.needs?.minutes ?? 60), from, to)) out.push(`has ${g.title} at ${clock(g.at)}`);
    }
    return out;
}
const goalOf = (s: State, ref: string) => s.goals[ref] ?? Object.values(s.goals).find(g => g.id.toLowerCase() === ref.trim().toLowerCase() || g.title.toLowerCase() === ref.trim().toLowerCase());

type NeedsIn = { cents?: number; minutes?: number; place?: string; items?: string | string[]; with?: string | string[]; buys?: string | string[]; visible?: string | string[]; private?: boolean };
type GoalIn = {
    goal?: string; who?: string; title?: string; kind?: string; motive?: string; priority?: number; deadline?: string; at?: string; needs?: NeedsIn; alternatives?: Array<{ title: string; needs?: NeedsIn }>;
    auto?: boolean; abandonIf?: { after?: string; text?: string } | false; status?: string; why?: string;
};
const NeedsP = z.strictObject({
    cents: z.number().optional(), minutes: z.number().optional(), place: z.string().max(200).optional(), items: z.union([z.string(), z.array(z.string())]).optional(), with: z.union([z.string(), z.array(z.string())]).optional(),
    buys: z.union([z.string(), z.array(z.string())]).optional(), visible: z.union([z.string(), z.array(z.string())]).optional(), private: z.boolean().optional(),
});

export const goal: ModuleDef<State> = {
    id: 'goal', version: '1.0.0', engine: '^1.0.0',
    summary: 'What people want, and what they did off-screen (with what anyone can see afterwards).',
    requires: { actor: '^1.0.0', clock: '^2.0.0', place: '^1.2.0', scene: '^1.0.0' },
    optional: { item: '^2.0.0', money: '^1.0.0' },
    state: State, initial: { goals: {}, away: [] },
    commands: {
        'goal.set': {
            summary: 'Set or change a goal (goal: its id or title; or who and title for a new one): kind, motive, priority 1–5, deadline, at (an appointment\'s time), needs (cents, minutes, place, items, with, buys, visible, private), alternatives, auto (the world or a hand only), abandonIf, status (open, done, abandoned, postponed) and why. The story never sets the player\'s character\'s goals.',
            schema: 1,
            payload: z.strictObject({
                goal: z.string().max(200).optional(), who: Ref.optional(), title: z.string().max(4000).optional(), kind: z.string().max(40).optional(), motive: z.string().max(4000).optional(), priority: z.number().optional(),
                deadline: z.string().max(40).optional(), at: z.string().max(40).optional(), needs: NeedsP.optional(), alternatives: z.array(z.strictObject({ title: z.string().max(4000), needs: NeedsP.optional() })).max(20).optional(),
                auto: z.boolean().optional(), abandonIf: z.union([z.literal(false), z.strictObject({ after: z.string().max(40).optional(), text: z.string().max(4000).optional() })]).optional(),
                status: z.string().max(40).optional(), why: z.string().max(4000).optional(),
            }),
            permissions: ['owner', 'player', 'system', 'model'],
            plan: (c: Ctx, p: GoalIn) => {
                const me = player(c.read), now = nowOf(c.read);
                let g: Goal | undefined = p.goal ? goalOf(c.state, p.goal) : undefined;
                if (p.goal && !g && !p.title) return no('payload.goal', `Unknown goal "${p.goal}"`, 'not_found');
                if (!g) {
                    const w = findNamed(c.read, p.who ?? '', 'payload.who');
                    if ('refuse' in w) return w;
                    if (c.role === 'model' && w.id === me) return no('payload.who', 'The player\'s character\'s goals are the player\'s');
                    const title = (p.title ?? '').trim().slice(0, 160);
                    if (!title) return no('payload.title', 'title is required');
                    g = Object.values(c.state.goals).find(x => x.who === w.id && x.status === 'open' && x.title.toLowerCase() === title.toLowerCase())
                        ?? { id: c.newId(), who: w.id, title, kind: 'need', priority: 3, status: 'open', at: now, history: [] };
                }
                if (c.role === 'model' && g.who === me) return no('payload.goal', 'The player\'s character\'s goals are the player\'s');
                const n: Goal = structuredClone(g);
                if (p.kind !== undefined) { if (!(GOAL_KINDS as readonly string[]).includes(p.kind)) return no('payload.kind', `kind must be one of ${GOAL_KINDS.join(', ')}`); n.kind = p.kind as Goal['kind']; }
                if (p.motive !== undefined) n.motive = p.motive.trim().slice(0, 200);
                if (p.priority !== undefined) n.priority = Math.max(1, Math.min(5, Math.round(p.priority) || 3));
                if (p.deadline !== undefined) { const t = when(p.deadline, 'payload.deadline'); if (isNo(t)) return t; n.deadline = t; }
                if (p.at !== undefined) { const t = when(p.at, 'payload.at'); if (isNo(t)) return t; n.at = t; }
                const needsOf = (x: NeedsIn, field: string): Needs | { refuse: Refusal } => {
                    const out: Needs = {};
                    if (x.cents != null) out.cents = Math.max(0, Math.round(x.cents) || 0);
                    if (x.minutes != null) out.minutes = Math.max(5, Math.min(1440, Math.round(x.minutes) || 60));
                    if (x.place) { const f = placeOf(c.read, x.place, `${field}.place`); if ('refuse' in f) return f; out.place = f.id; }
                    if (x.items) out.items = ([] as string[]).concat(x.items).slice(0, 8);
                    if (x.with) { const w = people(c.read, x.with, `${field}.with`); if (isNo(w)) return w; out.with = w; }
                    if (x.buys) out.buys = ([] as string[]).concat(x.buys).slice(0, 8);
                    if (x.visible) out.visible = ([] as string[]).concat(x.visible).slice(0, 6);
                    if (x.private) out.private = true;
                    return out;
                };
                if (p.needs !== undefined) { const x = needsOf(p.needs, 'payload.needs'); if (isNo(x)) return x; n.needs = x; }
                if (p.alternatives !== undefined) {
                    const alts = [];
                    for (const [i, a] of p.alternatives.slice(0, 4).entries()) {
                        const title = a.title.trim().slice(0, 160);
                        if (!title) return no(`payload.alternatives.${i}.title`, 'alternatives.title is required');
                        const x = needsOf(a.needs ?? {}, `payload.alternatives.${i}.needs`);
                        if (isNo(x)) return x;
                        alts.push({ title, needs: x });
                    }
                    n.alternatives = alts;
                }
                if (p.auto !== undefined) { if (c.role === 'model') return no('payload.auto', 'Only the world or a hand lets the engine act on a goal'); n.auto = p.auto; }
                if (p.abandonIf !== undefined) {
                    if (!p.abandonIf) n.abandonIf = null;
                    else { const t = when(p.abandonIf.after, 'payload.abandonIf.after'); if (isNo(t)) return t; n.abandonIf = { after: t, text: (p.abandonIf.text ?? '').trim().slice(0, 160) }; }
                }
                if (p.status !== undefined) {
                    if (!(STATUSES as readonly string[]).includes(p.status)) return no('payload.status', `status must be one of ${STATUSES.join(', ')}`);
                    const why = (p.why ?? '').trim().slice(0, 200);
                    if (n.status !== p.status) n.history.push({ at: now, from: n.status, to: p.status, why });
                    n.status = p.status === 'postponed' ? 'open' : p.status as Goal['status'];
                    if (p.status === 'postponed') { n.lastWhy = why; n.postponed = (n.postponed ?? 0) + 1; }
                }
                return { events: [{ type: 'goal.set', data: n }] };
            },
        },
        'goal.offscreen': {
            summary: 'Something someone did off-screen (from–to): what, where, with whom, what it cost (checked against their own accounts), what they bought (they carry it back) or changed into, what anyone can see afterwards, private. Never the player\'s character, someone in the scene now, or someone busy then.',
            schema: 1,
            payload: z.strictObject({
                who: Ref, from: z.string().max(40), to: z.string().max(40), what: z.string().max(4000), where: z.string().max(200).optional(), with: z.union([z.string(), z.array(z.string())]).optional(),
                cents: z.number().optional(), buys: z.union([z.string(), z.array(z.string())]).optional(), wears: z.union([z.string(), z.array(z.string())]).optional(),
                visible: z.union([z.string(), z.array(z.string())]).optional(), private: z.boolean().optional(), goal: z.string().max(200).optional(),
            }),
            permissions: ['owner', 'player', 'system'],
            plan: (c: Ctx, p: { who: string; from: string; to: string; what: string; where?: string; with?: string | string[]; cents?: number; buys?: string | string[]; wears?: string | string[]; visible?: string | string[]; private?: boolean; goal?: string }) => {
                const w = findNamed(c.read, p.who, 'payload.who');
                if ('refuse' in w) return w;
                const from = when(p.from, 'payload.from'); if (isNo(from)) return from; if (!from) return no('payload.from', 'from is required');
                const to = when(p.to, 'payload.to'); if (isNo(to)) return to; if (!to) return no('payload.to', 'to is required');
                if (!after(from, to)) return no('payload.to', 'to must be after from');
                if (w.id === player(c.read)) return no('payload.who', 'The player\'s character is never off-screen: the player plays them');
                const now = nowOf(c.read), here = herePlace(c.read), at = c.read.select<string | null>('place', 'placeOf', w.id);
                if (here && at === here && !after(now, from) && !after(to, now)) return no('payload.who', `${w.name} is in the scene now`);
                const clash = busy(c.state, w.id, from, to, p.goal ?? null);
                if (clash.length) return no('payload.from', `${w.name} ${clash[0]}`);
                let where: string | null = null;
                if (p.where) { const f = placeOf(c.read, p.where, 'payload.where'); if ('refuse' in f) return f; where = f.id; }
                const withWho = people(c.read, p.with, 'payload.with'); if (isNo(withWho)) return withWho;
                const cents = Math.max(0, Math.round(p.cents ?? 0) || 0);
                const account = cents && c.read.has('money') ? c.read.select<Array<{ id: string; owner: string | null; cents: number }>>('money', 'accounts').filter(a => a.owner === w.id && a.cents >= cents).sort((a, b) => b.cents - a.cents)[0] : undefined;
                if (cents && !account) return no('payload.cents', `${w.name} cannot pay ${(cents / 100).toFixed(2)} (not enough in their own accounts)`);
                const proposals: Operation[] = [];
                const buys = ([] as string[]).concat(p.buys ?? []).slice(0, 8), wears = ([] as string[]).concat(p.wears ?? []).slice(0, 8);
                if ((buys.length || wears.length) && !c.read.has('item')) return no('payload.buys', 'things bought need the item module');
                for (const name of buys) proposals.push(op('item.create', { name: name.slice(0, 80), holder: { kind: 'carried', ref: w.id }, owner: w.id }, 2));
                if (wears.length) {
                    const dest = where ?? at;
                    for (const i of c.read.select<Array<{ id: string }>>('item', 'wornBy', w.id)) proposals.push(op('item.move', { item: i.id, to: dest ? { kind: 'place', ref: dest } : { kind: 'nowhere' } }));
                    for (const name of wears) proposals.push(op('item.create', { name: name.slice(0, 80), holder: { kind: 'worn', ref: w.id }, owner: w.id }, 2));
                }
                let visible = ([] as string[]).concat(p.visible ?? []).slice(0, 6);
                if (!p.private && !visible.length) visible = [...buys.map(n => `${n.slice(0, 80)} (new)`), ...(wears.length ? [`now wearing ${wears.map(n => n.slice(0, 80)).join(' and ')}`] : [])];
                const what = p.what.trim().slice(0, 160);
                if (!what) return no('payload.what', 'what is required');
                const e: Entry = { id: c.newId(), who: w.id, from, to, what, where, with: withWho, ...(cents ? { cents, account: account!.id } : {}), visible, private: !!p.private, knownBy: [], ...(p.goal ? { goal: p.goal } : {}) };
                return { events: [{ type: 'goal.away', data: e }], proposals };
            },
        },
        'goal.reveal': {
            summary: 'Someone is told (or finds out) what happened off-screen (entry: its id; or who: their latest time away): they know it all from now on (to: who learns it; the player\'s character if not said).',
            schema: 1, payload: z.strictObject({ entry: z.string().max(80).optional(), who: Ref.optional(), to: Ref.optional() }), permissions: ['owner', 'player', 'system', 'model'],
            plan: (c: Ctx, p: { entry?: string; who?: string; to?: string }) => {
                let e: Entry | undefined;
                if (p.entry) { e = c.state.away.find(x => x.id === p.entry); if (!e) return no('payload.entry', `Unknown off-screen entry "${p.entry}"`, 'not_found'); }
                else {
                    const w = findPerson(c.read, p.who ?? '', 'payload.who');
                    if ('refuse' in w) return w;
                    const now = nowOf(c.read);
                    e = c.state.away.filter(x => x.who === w.id && !after(now, x.to)).at(-1);
                    if (!e) return no('payload.who', 'Nothing off-screen to tell');
                }
                let to = player(c.read);
                if (p.to) { const t = findPerson(c.read, p.to, 'payload.to'); if ('refuse' in t) return t; to = t.id; }
                if (!to || e.knownBy.includes(to)) return {};
                return { events: [{ type: 'goal.away', data: { ...e, knownBy: [...e.knownBy, to] } }] };
            },
        },
    },
    events: {
        'goal.set': { summary: 'A goal is as given.', data: Goal, reduce: (s, d: Goal) => ({ ...s, goals: { ...s.goals, [d.id]: d } }), affected: (d: Goal) => [d.who] },
        'goal.away': {
            summary: 'An off-screen entry is as given (new, or someone learned it).', data: Entry,
            reduce: (s, d: Entry) => { const i = s.away.findIndex(x => x.id === d.id); const away = i >= 0 ? s.away.map(x => (x.id === d.id ? d : x)) : [...s.away, d].sort((a, b) => toMs(a.from) - toMs(b.from)).slice(-OFFSCREEN_MAX); return { ...s, away }; },
            affected: (d: Entry) => [d.who],
        },
    },
    selectors: { state: s => s, goals: s => Object.values(s.goals), away: s => s.away },
    invariants: (s, read) => Object.values(s.goals).filter(g => !read.select<boolean>('actor', 'exists', g.who)).map(g => `goal ${g.id} of unknown actor ${g.who}`),
    modelView: s => ({ goals: Object.values(s.goals).filter(g => g.status === 'open').map(g => ({ id: g.id, who: g.who, title: g.title })) }), modelFields: ['goals'],
    examples: (() => {
        const two = [op('actor.create', { name: 'Robin' }), op('actor.create', { name: 'Sam' }), op('scene.player', { actor: 'Sam' })];
        return [
            { name: 'Robin wants to open a bakery', role: 'model' as const, setup: two, ops: [op('goal.set', { who: 'Robin', title: 'open a bakery', kind: 'ambition', priority: 4 })], expect: 'ok' as const },
            { name: 'the player\'s goals are the player\'s', role: 'model' as const, setup: two, ops: [op('goal.set', { who: 'Sam', title: 'win the race' })], expect: 'refused' as const },
            { name: 'Robin went to the market off-screen', setup: two, ops: [op('goal.offscreen', { who: 'Robin', from: '2026-01-01T07:00', to: '2026-01-01T08:00', what: 'went to the market', buys: ['basket of plums'] })], expect: 'ok' as const },
            { name: 'not the story\'s to write', role: 'model' as const, setup: two, ops: [op('goal.offscreen', { who: 'Robin', from: '2026-01-01T07:00', to: '2026-01-01T08:00', what: 'x' })], expect: 'forbidden' as const },
            { name: 'Robin tells Sam', role: 'model' as const, setup: [...two, op('goal.offscreen', { who: 'Robin', from: '2026-01-01T07:00', to: '2026-01-01T08:00', what: 'went to the market', private: true })], ops: [op('goal.reveal', { who: 'Robin' })], expect: 'ok' as const },
        ];
    })(),
};

// ---- 1.1.0 ----
// Goal 1.1.0 (P09.2, docs/CHARACTER-AUTONOMY.md): people act on their goals. Someone whose goal the world or a hand let the
// engine act on (auto) decides at fixed times of the story day (midnight, 6, noon, 6), looking back over the six hours
// before: what they could do alone they did, if they had the time, the money, the things, the place was open and they
// knew what it takes; it goes in the off-screen record and what it took is taken. What needs someone else is asked, never
// assumed: someone the engine plays answers an hour later from their own calendar and feelings, and may say no or name
// another time; the player is asked (by text when they are apart) and only the player answers; an ask nobody answers
// lapses. An agreed time is an appointment for everyone who agreed, and nobody is in two places: when two clash, the less
// important one is moved and the others are asked again. Deciding at fixed times, from each moment's own calendar and
// money, one long move of the clock comes out as many short ones do. People in the scene are the story's: they act on
// nothing while the player is with them, and only on the time since they left. Follows Continuum Next 0.99.160 (goals.js decide, runGoals) in the order of goals
// and what stops them; the fixed times, asks and answers, things to fetch and things to know are new, as is that a goal not
// marked auto is left alone (v1 carried out all goals of someone who had one marked).
const TURN = 360, ASK_MAX = 3, ASKS_KEPT = 200, NOTICE = 180, AHEAD = 3 * 1440, THINK = 60;
const Stamp = z.string().regex(STAMP);
const Needs110 = Needs.extend({ takes: z.array(z.string()).max(8).optional(), knows: z.array(z.string()).max(8).optional() });
const Goal110 = Goal.extend({
    needs: Needs110.optional(),
    /** From when it stands as it is (nobody acted on it before that); who agreed to come; what was agreed, when it was an alternative. */
    since: Stamp.optional(), agreed: z.array(z.string()).max(8).optional(), doing: z.string().max(160).optional(),
});
type Goal110 = z.infer<typeof Goal110>;
const Ask = z.strictObject({
    id: z.string(), goal: z.string(), who: z.string(), to: z.string(), kind: z.enum(['join', 'move']), at: Stamp, minutes: z.number().int(), asked: Stamp, status: z.enum(['open', 'yes', 'no', 'lapsed', 'dropped']),
    alt: z.number().int().optional(), answered: Stamp.optional(), why: z.string().max(200).optional(), suggest: Stamp.optional(),
});
type Ask = z.infer<typeof Ask>;
const State110 = z.strictObject({
    goals: z.record(z.string(), Goal110), away: z.array(Entry).max(OFFSCREEN_MAX), asks: z.record(z.string(), Ask),
    /** People with goals of their own who are with the player now, and when the others last were. */
    here: z.array(z.string()), left: z.record(z.string(), Stamp),
});
type State110 = z.infer<typeof State110>;
type Ctx110 = PlanCtx<State110>;
type Event = { type: string; data: unknown };
const stateOf = (r: Reader) => r.select<State110>('goal', 'state');
const acting = (g: Goal110) => g.status === 'open' && !!g.auto;
const nameOf = (r: Reader, id: string) => r.select<{ name: string } | null>('actor', 'get', id)?.name ?? id;
const byName = (r: Reader, ids: Iterable<string>) => [...new Set(ids)].sort((a, b) => { const x = nameOf(r, a), y = nameOf(r, b); return x < y ? -1 : x > y ? 1 : a < b ? -1 : 1; });
/** People with goals to act on who are where the player is. */
function presentNow(s: State110, r: Reader): string[] {
    const here = herePlace(r), me = player(r);
    return here ? [...new Set(Object.values(s.goals).filter(acting).map(g => g.who))].filter(w => w !== me && r.select<string | null>('place', 'placeOf', w) === here).sort() : [];
}
const order = (a: Goal110, b: Goal110) => b.priority - a.priority || (a.deadline ?? '9999').localeCompare(b.deadline ?? '9999') || (a.title < b.title ? -1 : a.title > b.title ? 1 : a.id < b.id ? -1 : 1);
/** The goal with a new status or reason; null when nothing about it is new. */
function settled(g: Goal110, status: Goal['status'] | 'postponed', why: string, at: string): Goal110 | null {
    if (status === 'postponed' && g.lastWhy === why) return null;
    const n = structuredClone(g);
    n.history = [...n.history, { at, from: g.status, to: status, why }].slice(-100);
    if (status === 'postponed') { n.lastWhy = why; n.postponed = (n.postponed ?? 0) + 1; } else n.status = status;
    return n;
}
/** An agreed time that did not hold: no longer an appointment anywhere, with why. */
const loosened = (g: Goal110, why: string, at: string): Goal110 => ({ ...(settled(g, 'postponed', why, at) ?? structuredClone(g)), at: null, agreed: [], since: at });
const waysOf = (g: Goal110) => [{ title: g.title, needs: (g.needs ?? {}) as PlanNeeds }, ...((g.alternatives ?? []) as Array<{ title: string; needs: PlanNeeds }>)];
const without = (list: readonly string[] | undefined, who: string) => (list ?? []).filter(x => x !== who);
/** A morning hour, for answers that would otherwise come at night. */
const awake = (t: string) => { const h = +t.slice(11, 13); return h >= 23 ? fromMs(toMs(`${t.slice(0, 10)}T07:30:00`) + 86_400_000) : h < 7 ? `${t.slice(0, 10)}T07:30:00` : t; };

/** What someone did about their goals between two times, and whom they now ask. */
function decide(c: Ctx110, who: string, from: string, to: string): { events: Event[]; proposals: Operation[] } {
    const r = c.read, s = c.state, events: Event[] = [], proposals: Operation[] = [], did: Span[] = [], spent: Record<string, number> = {}, gone = new Set<string>(), me = player(r);
    const goals = Object.values(s.goals).filter(g => g.who === who && acting(g)).sort(order), left = s.left[who], lo = left && left > from ? left : from;
    const set = (g: Goal110 | null) => { if (g) events.push({ type: 'goal.set', data: g }); };
    const act = (g: Goal110, n: PlanNeeds, title: string, a: string, b: string, coming: string[]) => {
        const acct = n.cents ? payFrom(r, who, n.cents, a, spent) : null, buys = (n.buys ?? []).map(x => x.slice(0, 80));
        if (acct) { spent[acct.id] = (spent[acct.id] ?? 0) + n.cents!; proposals.push(op('money.post', { account: acct.id, cents: -n.cents!, memo: title.slice(0, 200), at: a })); }
        if (r.has('item')) for (const name of buys) proposals.push(op('item.create', { name, holder: { kind: 'carried', ref: who }, owner: who }, 2));
        for (const id of toFetch(r, who, n, coming)) { gone.add(id); proposals.push(op('item.move', { item: id, to: { kind: 'carried', ref: who }, hands: 0 })); }
        const e: Entry = { id: c.newId(), who, from: a, to: b, what: title.slice(0, 160), where: n.place ?? null, with: coming, ...(acct ? { cents: n.cents!, account: acct.id } : {}), visible: n.visible?.length || n.private ? n.visible ?? [] : buys.map(x => `${x} (new)`).slice(0, 6), private: !!n.private, knownBy: [], goal: g.id };
        did.push({ from: a, to: b, why: `already ${title}` });
        events.push({ type: 'goal.away', data: e });
        set(settled(g, 'done', `did it: ${title}`.slice(0, 200), b));
    };
    // What was agreed for a time first: it is not theirs to move about.
    for (const g of goals) {
        if (g.kind !== 'appointment' || !g.at) continue;
        const a = g.at, b = addMinutes(a, minutesOf(g)), n = (g.needs ?? {}) as PlanNeeds, others = without(g.agreed, who);
        if (b > to || b <= from) continue;
        const withPlayer = (x: string) => s.here.includes(x) || (s.left[x] ?? '') > a;
        if (withPlayer(who)) {
            const met = me && others.includes(me) && (!n.place || [herePlace(r)].includes(n.place));
            set(met ? settled(g, 'done', 'met as agreed', b) : loosened(g, 'was in company then and did not get to it', to));
            continue;
        }
        const missing = others.find(x => x === me || withPlayer(x));
        if (missing) {
            const e: Entry = { id: c.newId(), who, from: a, to: addMinutes(a, Math.min(30, minutesOf(g))), what: `waited for ${nameOf(r, missing)}`, where: n.place ?? null, with: without(others, missing), visible: [], private: false, knownBy: [], goal: g.id };
            did.push({ from: e.from, to: e.to, why: 'already waiting' });
            events.push({ type: 'goal.away', data: e });
            set(loosened(g, `${firstName(r, missing)} did not come`, to));
            continue;
        }
        const why = lacks(r, who, n, a, others, spent, gone) ?? (n.place && r.has('hours') && r.select<{ open: boolean | null } | null>('hours', 'status', n.place, a)?.open === false ? `${r.select<{ name: string }>('place', 'get', n.place).name} is closed then` : null);
        if (why) set(loosened(g, why, to)); else act(g, n, g.doing ?? g.title, a, b, others);
    }
    let asking = Object.values(s.asks).some(a => a.who === who && a.status === 'open');
    for (const g of goals) {
        if (g.kind === 'appointment' && g.at) continue;
        if (g.abandonIf?.after && g.abandonIf.after <= to) { set(settled(g, 'abandoned', g.abandonIf.text || 'its time ran out', to)); continue; }
        const mine = Object.values(s.asks).filter(a => a.goal === g.id);
        if (mine.some(a => a.status === 'open') || s.here.includes(who)) continue;
        const start = g.since && g.since > lo ? g.since : lo;
        let why: string | null = null, timing = false, ask: { alt: number; at: string } | null = null, acted = false;
        const late = (x: string) => { if (why === null) { why = x; timing = true; } };
        for (const [alt, w] of waysOf(g).entries()) {
            const n = w.needs, others = without(n.with, who), bad = lacks(r, who, n, to, others, spent, gone);
            if (bad) { why ??= bad; continue; }
            if (others.length) {
                const f = freeTime(r, who, addMinutes(to, NOTICE), addMinutes(to, AHEAD), n.minutes ?? 60, n.place, g.id, did);
                if ('why' in f) late(f.why); else ask ??= { alt, at: f.at };
                continue;
            }
            const f = freeTime(r, who, addMinutes(start, travelMinutesFor(r, who, n.place)), to, n.minutes ?? 60, n.place, g.id, did);
            if ('why' in f) { late(f.why); continue; }
            const early = lacks(r, who, n, f.at, others, spent, gone);
            if (early) { why ??= early; continue; }
            act(g, n, w.title, f.at, addMinutes(f.at, n.minutes ?? 60), []);
            acted = true;
            break;
        }
        if (acted) continue;
        if (ask) {
            const rounds = new Set(mine.map(a => a.asked)), last = [...rounds].sort().at(-1), hour = +to.slice(11, 13);
            if (rounds.size >= ASK_MAX) { set(settled(g, 'postponed', 'asked, and nobody could make it', to)); continue; }
            // One question at a time, by day, and not again the same day.
            if (asking || hour < 8 || hour >= 22 || (last && diffMinutes(last, to) < 1440)) continue;
            asking = true;
            proposals.push(op('goal.ask', { goal: g.id, at: ask.at, by: who, on: to, ...(ask.alt ? { alt: ask.alt } : {}) }));
        // The hour itself (shut, busy, asleep) is a different reason every time they look: said once a day at most.
        } else if (!timing || (why !== 'not enough time' || !g.lastWhy) && !g.history.some(h => h.to === 'postponed' && diffMinutes(h.at, to) < 1440)) set(settled(g, 'postponed', (why ?? 'no option fits').slice(0, 200), to));
    }
    return { events, proposals };
}
const travelMinutesFor = (r: Reader, who: string, place: string | undefined) => travelMinutes(r, r.select<string | null>('place', 'placeOf', who), place);

/** An answer, and what follows from it: everyone agreed and it is an appointment, or the time they named instead suits whoever asked. */
function answered(c: Ctx110, a: Ask, status: 'yes' | 'no' | 'lapsed', on: string, why = '', suggest?: string): { events: Event[] } {
    const r = c.read, done: Ask = { ...a, status, answered: on, ...(why ? { why: why.slice(0, 200) } : {}), ...(suggest ? { suggest } : {}) }, events: Event[] = [{ type: 'goal.asked', data: done }], g = c.state.goals[a.goal];
    if (!g || g.status !== 'open') return { events };
    const round = Object.values(c.state.asks).filter(x => x.goal === a.goal && x.asked === a.asked && x.who === a.who).map(x => (x.id === a.id ? done : x));
    const way = waysOf(g)[a.alt ?? 0] ?? waysOf(g)[0]!;
    const agree = (at: string) => {
        const everyone = [a.who, ...round.map(x => x.to)];
        const n: Goal110 = { ...structuredClone(g), kind: 'appointment', at, agreed: [...new Set([...(a.kind === 'move' ? g.agreed ?? [] : []), ...everyone])].filter(x => x !== g.who), since: on, ...(a.alt ? { needs: way.needs as Goal110['needs'], doing: way.title } : {}) };
        n.history = [...n.history, { at: on, from: g.status, to: 'open', why: `agreed: ${dayText(at)}` }].slice(-100);
        delete n.lastWhy;
        events.push({ type: 'goal.set', data: n });
    };
    if (status === 'yes') { if (round.every(x => x.status === 'yes')) agree(a.at); return { events }; }
    // They named another time: it holds at once when only they were asked and it suits the one who asked (never the player, who says so).
    if (suggest && round.length === 1 && a.who !== player(r) && !takenAt(r, a.who, suggest, a.minutes, a.goal) && !lacks(r, a.who, way.needs, on, [a.to])) { agree(suggest); return { events }; }
    if (a.who !== player(r)) { const n = settled(g, 'postponed', status === 'lapsed' ? `${firstName(r, a.to)} did not answer` : `${firstName(r, a.to)} ${why || 'said no'}`, on); if (n) events.push({ type: 'goal.set', data: n }); }
    return { events };
}
/** Two appointments of one person at once: the one to move, if either can be (auto, and the less important; the newer when equal). */
function clash(s: State110, r: Reader, d: Goal110): { goal: string; by: string } | null {
    if (d.status !== 'open' || d.kind !== 'appointment' || !d.at) return null;
    const end = addMinutes(d.at, minutesOf(d)), me = player(r);
    for (const who of byName(r, parties(d as never))) {
        if (who === me) continue;
        for (const x of Object.values(s.goals).filter(g => g.id !== d.id && g.status === 'open' && g.kind === 'appointment' && g.at && parties(g as never).includes(who)).sort(order)) {
            if (!crosses(x.at!, addMinutes(x.at!, minutesOf(x)), d.at, end)) continue;
            const loser = [d, x].filter(g => g.auto).sort((a, b) => a.priority - b.priority || ((b.since ?? '') < (a.since ?? '') ? -1 : 1))[0];
            if (loser) return { goal: loser.id, by: who };
        }
    }
    return null;
}
const nextTurn = (t: string) => fromMs((Math.floor(toMs(t) / (TURN * 60_000)) + 1) * TURN * 60_000);
type Task = { key: string; data?: Record<string, unknown> };
const Extra = { takes: z.union([z.string(), z.array(z.string())]).optional(), knows: z.union([z.string(), z.array(z.string())]).optional() };
const NeedsP110 = NeedsP.extend(Extra);
type NeedsIn110 = NeedsIn & { takes?: string | string[]; knows?: string | string[] };
const strip = (n: NeedsIn110 | undefined): NeedsIn | undefined => { if (!n) return n; const { takes: _t, knows: _k, ...rest } = n; return rest; };
const setCmd = goal.commands['goal.set']!, offCmd = goal.commands['goal.offscreen']!;
const setPayload = (setCmd.payload as z.ZodObject).extend({ needs: NeedsP110.optional(), alternatives: z.array(z.strictObject({ title: z.string().max(4000), needs: NeedsP110.optional() })).max(20).optional() });
const At = z.string().trim().min(1).max(40);
const looking = (c: { read: Reader }): Operation[] => { const s = stateOf(c.read), now = presentNow(s, c.read); return now.join() === [...s.here].sort().join() ? [] : [op('goal.presence', {})]; };

export const goal110: ModuleDef<State110> = {
    ...(goal as unknown as ModuleDef<State110>), version: '1.1.0',
    summary: 'What people want, what they do about it when the player is not there (from their own time, money, things and knowledge), whom they ask and what is answered.',
    optional: { item: '^2.0.0', money: '^1.0.0', hours: '^1.0.0', habit: '^1.0.0', resident: '^1.0.0', tier: '^1.0.0', text: '^1.0.0', knowledge: '^1.0.0', relation: '^1.0.0', queue: '^1.0.0' },
    state: State110, initial: { goals: {}, away: [], asks: {}, here: [], left: {} },
    commands: {
        ...(goal.commands as unknown as ModuleDef<State110>['commands']),
        'goal.set': {
            ...(setCmd as unknown as ModuleDef<State110>['commands'][string]),
            summary: `${setCmd.summary} needs also: takes (things to fetch there), knows (facts they must know). An appointment set with someone (needs.with) is one they agreed to.`,
            payload: setPayload,
            plan: (c: Ctx110, p: GoalIn & { needs?: NeedsIn110; alternatives?: Array<{ title: string; needs?: NeedsIn110 }> }) => {
                const out = setCmd.plan(c as never, { ...p, ...(p.needs ? { needs: strip(p.needs) } : {}), ...(p.alternatives ? { alternatives: p.alternatives.map(a => ({ title: a.title, ...(a.needs ? { needs: strip(a.needs) } : {}) })) } : {}) } as never);
                if ('refuse' in out) return out;
                const n = out.events![0]!.data as Goal110, was = c.state.goals[n.id];
                const more = (x: NeedsIn110 | undefined, field: string): Partial<Goal110['needs']> | { refuse: Refusal } => {
                    const takes = ([] as string[]).concat(x?.takes ?? []).slice(0, 8), knows: string[] = [];
                    if (takes.length && !c.read.has('item')) return no(`${field}.takes`, 'things to fetch need the item module');
                    for (const k of ([] as string[]).concat(x?.knows ?? []).slice(0, 8)) {
                        const f = c.read.has('knowledge') ? c.read.select<Array<{ id: string; name: string }>>('knowledge', 'facts').find(y => y.id === k || y.name.toLowerCase() === k.trim().toLowerCase()) : undefined;
                        if (!f) return no(`${field}.knows`, 'no such fact', 'not_found');
                        knows.push(f.id);
                    }
                    return { ...(takes.length ? { takes } : {}), ...(knows.length ? { knows } : {}) };
                };
                if (p.needs) { const x = more(p.needs, 'payload.needs'); if (isNo(x)) return x; n.needs = { ...n.needs, ...x }; }
                for (const [i, a] of (p.alternatives ?? []).slice(0, 4).entries()) { const x = more(a.needs, `payload.alternatives.${i}.needs`); if (isNo(x)) return x; n.alternatives![i]!.needs = { ...n.alternatives![i]!.needs, ...x }; }
                if (!was || p.needs || p.at !== undefined || p.kind !== undefined || p.auto !== undefined || p.alternatives) n.since = nowOf(c.read);
                // Set by a hand or told in the story, an appointment with someone is one they made together.
                if (n.kind === 'appointment' && n.at && (!was || p.at !== undefined || p.needs || p.kind !== undefined)) { const w = without(n.needs?.with, n.who); if (w.length) n.agreed = w; else delete n.agreed; delete n.doing; }
                return { events: [{ type: 'goal.set', data: n }] };
            },
        },
        'goal.offscreen': {
            ...(offCmd as unknown as ModuleDef<State110>['commands'][string]),
            plan: (c: Ctx110, p: unknown) => {
                const out = offCmd.plan(c as never, p as never);
                if ('refuse' in out) return out;
                const e = out.events![0]!.data as Entry, x = commitments(c.read, e.who, e.from, e.to, e.goal ?? null)[0];
                return x ? no('payload.from', `${nameOf(c.read, e.who)} ${x.why}`) : out;
            },
        },
        'goal.decide': {
            summary: 'What someone did about their own goals between two times, and whom they now ask (the engine, four times a story day).',
            schema: 1, payload: z.strictObject({ who: z.string(), from: Stamp, to: Stamp }), permissions: ['system'],
            plan: (c: Ctx110, p: { who: string; from: string; to: string }) => {
                if (p.who === player(c.read) || !c.read.select<boolean>('actor', 'exists', p.who) || (c.read.has('tier') && c.read.select<string>('tier', 'of', p.who) === 'dormant')) return {};
                return decide(c, p.who, p.from, p.to);
            },
        },
        'goal.ask': {
            summary: 'Someone asks the others a goal needs (needs.with) for a time (at; their own next free time if not said). People the engine plays answer for themselves about an hour later; the player answers for the player\'s character.',
            schema: 1, payload: z.strictObject({ goal: z.string().max(200), at: At.optional(), by: Ref.optional(), on: Stamp.optional(), alt: z.number().int().min(0).max(4).optional() }), permissions: ['owner', 'player', 'system'],
            plan: (c: Ctx110, p: { goal: string; at?: string; by?: string; on?: string; alt?: number }) => {
                const g = goalOf(c.state as never, p.goal) as Goal110 | undefined;
                if (!g || g.status !== 'open') return no('payload.goal', g ? 'that goal is no longer open' : `Unknown goal "${p.goal}"`, g ? 'refused' : 'not_found');
                const by = p.by ? findPerson(c.read, p.by, 'payload.by') : { id: g.who };
                if ('refuse' in by) return by;
                if (c.role === 'player' && by.id !== player(c.read)) return no('payload.by', 'you ask only as your own character');
                const way = waysOf(g)[p.alt ?? 0], on = (c.role === 'system' ? p.on : undefined) ?? nowOf(c.read), minutes = way?.needs.minutes ?? 60;
                if (!way) return no('payload.alt', 'no such alternative', 'not_found');
                const to = [g.who, ...without(way.needs.with, g.who)].filter(x => x !== by.id);
                if (by.id !== g.who && !(way.needs.with ?? []).includes(by.id)) return no('payload.by', 'it does not concern them');
                if (!to.length) return no('payload.goal', 'it needs nobody else');
                if (Object.values(c.state.asks).some(a => a.goal === g.id && a.status === 'open')) return no('payload.goal', 'they have asked and are waiting for an answer');
                let at: string;
                if (p.at) {
                    const t = when(p.at, 'payload.at'); if (isNo(t)) return t;
                    at = t!;
                    if (at <= on) return no('payload.at', 'that time has passed');
                    const x = takenAt(c.read, by.id, at, minutes, g.id, false);
                    if (x) return no('payload.at', `${nameOf(c.read, by.id)} ${x.why}`);
                } else { const f = freeTime(c.read, by.id, addMinutes(on, NOTICE), addMinutes(on, AHEAD), minutes, way.needs.place, g.id); if ('why' in f) return no('payload.at', f.why); at = f.at; }
                return { events: to.map(x => ({ type: 'goal.asked', data: { id: c.newId(), goal: g.id, who: by.id, to: x, kind: g.agreed?.length || by.id !== g.who ? 'move' as const : 'join' as const, at, minutes, asked: on, status: 'open' as const, ...(p.alt ? { alt: p.alt } : {}) } })) };
            },
        },
        'goal.answer': {
            summary: 'What someone answers when asked to join in or move something (who: who answers, the player\'s character if not said; from: who asked; or ask: its id; the latest if neither): yes, no, or later with another time (at). The story may record the player\'s character\'s answer only when the player gave it.',
            schema: 1, payload: z.strictObject({ ask: z.string().max(80).optional(), who: Ref.optional(), from: Ref.optional(), answer: z.enum(['yes', 'no', 'later']), at: At.optional(), why: z.string().trim().max(200).optional() }), permissions: ['owner', 'player', 'system', 'model'],
            plan: (c: Ctx110, p: { ask?: string; who?: string; from?: string; answer: 'yes' | 'no' | 'later'; at?: string; why?: string }) => {
                const me = player(c.read), from = p.from ? findPerson(c.read, p.from, 'payload.from') : null;
                if (from && 'refuse' in from) return from;
                const by = p.who ? findPerson(c.read, p.who, 'payload.who') : { id: me };
                if ('refuse' in by) return by;
                const a = p.ask ? c.state.asks[p.ask] : Object.values(c.state.asks).filter(x => x.status === 'open' && x.to === by.id && (!from || x.who === from.id)).sort((x, y) => (x.asked < y.asked ? -1 : 1)).at(-1);
                if (!a) return no('payload.ask', 'nobody is waiting for that answer', 'not_found');
                if (a.status !== 'open') return no('payload.ask', 'that was answered already');
                if ((p.who || c.role === 'model') && a.to !== by.id) return no('payload.who', `it was ${nameOf(c.read, a.to)} who was asked`);
                if (c.role === 'player' && a.to !== me) return no('payload.ask', 'only the one who was asked answers');
                const now = nowOf(c.read);
                if (p.answer === 'yes' && a.at <= now) return no('payload.answer', 'that time has passed');
                let suggest: string | undefined;
                if (p.answer === 'later' && p.at) { const t = when(p.at, 'payload.at'); if (isNo(t)) return t; if (t! <= now) return no('payload.at', 'that time has passed'); suggest = t!; }
                return answered(c, a, p.answer === 'yes' ? 'yes' : 'no', now, p.why || (suggest ? `would rather ${dayText(suggest)}` : p.answer === 'later' ? 'would rather another time' : ''), suggest);
            },
        },
        'goal.consider': {
            summary: 'Someone the engine plays answers what they were asked, from their own calendar and feelings; for the player, the ask lapses at its time (the engine).',
            schema: 1, payload: z.strictObject({ ask: z.string(), on: Stamp }), permissions: ['system'],
            plan: (c: Ctx110, p: { ask: string; on: string }) => {
                const a = c.state.asks[p.ask], r = c.read;
                if (!a || a.status !== 'open') return {};
                if (a.to === player(r) || p.on >= a.at) return answered(c, a, 'lapsed', p.on);
                if (coldTowards(r, a.to, a.who)) return answered(c, a, 'no', p.on, 'would rather not');
                const x = takenAt(r, a.to, a.at, a.minutes, a.goal);
                if (!x) return answered(c, a, 'yes', p.on);
                // Busy: they say so, not with what, and name the first time that suits them.
                const place = waysOf(c.state.goals[a.goal]!)[a.alt ?? 0]?.needs.place, f = freeTime(r, a.to, addMinutes(p.on, NOTICE), addMinutes(a.at, AHEAD), a.minutes, place, a.goal, [{ from: a.at, to: addMinutes(a.at, a.minutes), why: '' }]);
                return 'at' in f ? answered(c, a, 'no', p.on, `cannot make ${dayText(a.at)}; ${dayText(f.at)} instead`, f.at) : answered(c, a, 'no', p.on, `cannot make ${dayText(a.at)}`);
            },
        },
        'goal.move': {
            summary: 'Someone cannot keep an appointment: it is moved to their next free time, and the others are asked (the engine, when two clash).',
            schema: 1, payload: z.strictObject({ goal: z.string(), by: z.string(), on: Stamp }), permissions: ['system'],
            plan: (c: Ctx110, p: { goal: string; by: string; on: string }) => {
                const g = c.state.goals[p.goal];
                if (!g || g.status !== 'open' || !g.at) return {};
                const r = c.read, m = minutesOf(g), x = takenAt(r, p.by, g.at, m, g.id, false), others = parties(g as never).filter(y => y !== p.by), me = player(r);
                const f = freeTime(r, p.by, addMinutes(p.on, NOTICE), addMinutes(g.at > p.on ? g.at : p.on, AHEAD), m, g.needs?.place, g.id);
                const why = `${p.by === g.who ? '' : `${firstName(r, p.by)} `}${x?.why ?? 'cannot make it'}`.slice(0, 200);
                if (!others.length) return { events: [{ type: 'goal.set', data: 'at' in f ? { ...settled(g, 'postponed', why, p.on) ?? g, at: f.at, since: p.on } : loosened(g, why, p.on) }] };
                // The player's own plan stays where the player put it; the one who cannot come drops out until it is settled.
                const n: Goal110 = g.who === me ? { ...(settled(g, 'postponed', why, p.on) ?? g), agreed: without(g.agreed, p.by), since: p.on } : loosened(g, why, p.on);
                const asks = 'at' in f ? others.map(to => ({ type: 'goal.asked', data: { id: c.newId(), goal: g.id, who: p.by, to, kind: 'move' as const, at: f.at, minutes: m, asked: p.on, status: 'open' as const, why } })) : [];
                return { events: [{ type: 'goal.set', data: n }, ...asks] };
            },
        },
        'goal.meet': {
            summary: 'The time of something agreed with the player has come: those who agreed go there, unless they are with the player already (the engine).',
            schema: 1, payload: z.strictObject({ goal: z.string(), at: Stamp }), permissions: ['system'],
            plan: (c: Ctx110, p: { goal: string; at: string }) => {
                const g = c.state.goals[p.goal], r = c.read, me = player(r), here = herePlace(r), now = nowOf(r);
                if (!g || g.status !== 'open' || g.at !== p.at || !g.needs?.place || !me || !parties(g as never).includes(me) || now >= addMinutes(p.at, minutesOf(g))) return {};
                const go = parties(g as never).filter(x => x !== me && r.select<string | null>('place', 'placeOf', x) !== g.needs!.place && r.select<string | null>('place', 'placeOf', x) !== here);
                return { proposals: go.map(x => op('place.move', { actor: x, to: g.needs!.place })) };
            },
        },
        'goal.presence': {
            summary: 'Who, of the people with goals of their own, is with the player now (the engine).', schema: 1, payload: z.strictObject({}), permissions: ['system'],
            plan: (c: Ctx110) => { const here = presentNow(c.state, c.read); return { events: [{ type: 'goal.with', data: { here, left: c.state.here.filter(x => !here.includes(x)), at: nowOf(c.read) } }] }; },
        },
    },
    events: {
        'goal.set': {
            summary: 'A goal is as given.', data: Goal110, affected: (d: Goal110) => [d.who],
            // What was asked for a goal that is over, or whose time was set anew, no longer waits for an answer.
            reduce: (s, d: Goal110) => ({ ...s, goals: { ...s.goals, [d.id]: d }, ...(d.status !== 'open' && Object.values(s.asks).some(a => a.goal === d.id && a.status === 'open') ? { asks: Object.fromEntries(Object.entries(s.asks).map(([k, a]) => [k, a.goal === d.id && a.status === 'open' ? { ...a, status: 'dropped' as const } : a])) } : {}) }),
        },
        'goal.away': goal.events['goal.away'] as unknown as ModuleDef<State110>['events'][string],
        'goal.asked': {
            summary: 'Someone asked someone, or was answered.', data: Ask, affected: (d: Ask) => [d.who, d.to],
            reduce: (s, d: Ask) => { const all = Object.entries({ ...s.asks, [d.id]: d }), over = all.length - ASKS_KEPT, old = new Set(over > 0 ? all.filter(([, a]) => a.status !== 'open').sort((a, b) => (a[1].asked < b[1].asked ? -1 : 1)).slice(0, over).map(([k]) => k) : []); return { ...s, asks: Object.fromEntries(all.filter(([k]) => !old.has(k))) }; },
        },
        'goal.with': {
            summary: 'Who is with the player now, and who no longer is.', data: z.strictObject({ here: z.array(z.string()), left: z.array(z.string()), at: Stamp }),
            reduce: (s, d: { here: string[]; left: string[]; at: string }) => ({ ...s, here: d.here, left: { ...s.left, ...Object.fromEntries(d.left.map(x => [x, d.at])) } }),
        },
    },
    selectors: {
        ...(goal.selectors as unknown as ModuleDef<State110>['selectors']),
        asks: s => Object.values(s.asks),
        /** What someone was asked and has not answered. */
        askedOf: (s, who: string) => Object.values(s.asks).filter(a => a.to === who && a.status === 'open'),
    },
    hooks: [
        {
            on: 'queue.due', summary: 'Four times a day people decide; an ask is answered; an agreed time comes.',
            react: (c, d: Task & { at: string }): Operation[] => {
                const s = stateOf(c.read);
                if (d.data?.['goal'] === 'turn') return byName(c.read, Object.values(s.goals).filter(acting).map(g => g.who)).map(who => op('goal.decide', { who, from: addMinutes(d.at, -TURN), to: d.at }));
                if (typeof d.data?.['ask'] === 'string') return [op('goal.consider', { ask: d.data['ask'], on: d.at })];
                return typeof d.data?.['meet'] === 'string' ? [op('goal.meet', { goal: d.data['meet'], at: d.at })] : [];
            },
        },
        {
            on: 'goal.set', summary: 'The engine looks at goals four times a day while anyone has one to act on; two appointments at once are untangled; those who agreed are there when the time comes.',
            react: (c, d: Goal110): Operation[] => {
                const r = c.read, s = stateOf(r), out: Operation[] = [...looking(c)];
                const x = clash(s, r, d);
                if (x) out.push(op('goal.move', { ...x, on: d.since ?? nowOf(r) }));
                if (!r.has('queue')) return out;
                const turn = r.select<Task[]>('queue', 'waiting').find(t => t.data?.['goal'] === 'turn'), any = Object.values(s.goals).some(acting);
                if (any && !turn) {
                    const at = nextTurn(nowOf(r));
                    let key = `goals@${at}`;
                    while (r.select('queue', 'endOf', key)) key += '+';
                    out.push(op('queue.add', { key, what: 'people see to what they want', at, domain: 'person', every: TURN, data: { goal: 'turn' } }));
                } else if (!any && turn) out.push(op('queue.cancel', { key: turn.key, why: 'nobody has anything to see to' }));
                const me = player(r);
                if (me && d.status === 'open' && d.kind === 'appointment' && d.at && d.needs?.place && parties(d as never).includes(me) && d.at > (d.since ?? '')) out.push(op('queue.add', { key: `meet:${d.id}@${d.at}`, what: d.title, at: d.at, domain: 'person', subject: d.who, audience: parties(d as never), data: { meet: d.id } }));
                return out;
            },
        },
        {
            on: 'goal.asked', summary: 'An answer comes in its time; the player is asked by text when they are apart.',
            react: (c, d: Ask): Operation[] => {
                if (d.status !== 'open') return [];
                const r = c.read, me = player(r), out: Operation[] = [], think = awake(addMinutes(d.asked, THINK));
                if (r.has('queue')) out.push(op('queue.add', { key: `ask:${d.id}`, what: 'an answer', at: d.to === me ? d.at : think < d.at ? think : d.at, domain: 'person', subject: d.to, audience: [d.who, d.to], data: { ask: d.id } }));
                const g = stateOf(r).goals[d.goal], here = herePlace(r);
                if (d.to === me && r.has('text') && g && !(here && r.select<string | null>('place', 'placeOf', d.who) === here)) {
                    const what = waysOf(g)[d.alt ?? 0]?.title ?? g.title;
                    const text = (d.kind === 'move' ? `I can't make it as planned: ${what}. Could we do ${dayText(d.at)} instead?` : `Are you free ${dayText(d.at)}? It's about this: ${what}.`).slice(0, 600);
                    // The same words from the same person are never sent twice.
                    if (!r.select<Array<{ from: { actor?: string }; text: string }>>('text', 'all').some(t => t.from.actor === d.who && t.text === text)) out.push(op('text.add', { from: d.who, to: d.to, text, at: d.asked }));
                }
                return out;
            },
        },
        ...(['place.entered', 'place.left', 'scene.changed', 'scene.player_set'] as const).map(on => ({ on, summary: 'Who is with the player.', react: looking })),
    ],
    migration: {
        summary: 'Up from 1.0.0: the same goals and time away; nobody has asked anything yet, and an appointment set with someone is one they agreed to. Down: asks, who agreed, things to fetch and things to know are dropped.',
        up: (prev: unknown) => {
            const s = structuredClone(prev as State110);
            for (const g of Object.values(s.goals)) if (g.kind === 'appointment' && g.status === 'open' && without(g.needs?.with, g.who).length) g.agreed = without(g.needs?.with, g.who);
            return { goals: s.goals, away: s.away, asks: {}, here: [], left: {} };
        },
        down: (cur: unknown) => {
            const { goals, away } = structuredClone(cur as State110), bare = (n: Record<string, unknown> | undefined) => { delete n?.['takes']; delete n?.['knows']; };
            for (const g of Object.values(goals)) { delete g.since; delete g.agreed; delete g.doing; bare(g.needs); for (const a of g.alternatives ?? []) bare(a.needs); }
            return { goals, away };
        },
    },
    examples: (() => {
        const two = [op('actor.create', { name: 'Robin' }), op('actor.create', { name: 'Sam' }), op('scene.player', { actor: 'Sam' })];
        const walk = op('goal.set', { who: 'Robin', title: 'walk the pier', kind: 'social', auto: true, needs: { with: ['Sam'] } });
        return [
            ...goal.examples!,
            { name: 'Robin asks Sam along', setup: [...two, walk], ops: [op('goal.ask', { goal: 'walk the pier', at: '2026-01-02T15:00' })], expect: 'ok' as const },
            { name: 'a time that has passed', setup: [...two, walk], ops: [op('goal.ask', { goal: 'walk the pier', at: '2025-12-31T15:00' })], expect: 'refused' as const },
            { name: 'Sam says yes', setup: [...two, walk, op('goal.ask', { goal: 'walk the pier', at: '2026-01-02T15:00' })], ops: [op('goal.answer', { from: 'Robin', answer: 'yes' })], expect: 'ok' as const },
            { name: 'Robin is asked, and Robin answers', role: 'model' as const, setup: [...two, op('goal.set', { who: 'Sam', title: 'go sailing', needs: { with: ['Robin'] } }), op('goal.ask', { goal: 'go sailing', at: '2026-01-02T15:00' })], ops: [op('goal.answer', { who: 'Robin', answer: 'no', why: 'hates boats' })], expect: 'ok' as const },
            { name: 'nobody asked', setup: two, ops: [op('goal.answer', { answer: 'yes' })], expect: 'not_found' as const },
            { name: 'the engine decides, not the story', role: 'model' as const, setup: two, ops: [op('goal.decide', { who: 'x1', from: '2026-01-01T06:00:00', to: '2026-01-01T12:00:00' })], expect: 'forbidden' as const },
            { name: 'nor answers for others', ops: [op('goal.consider', { ask: 'x1', on: '2026-01-01T12:00:00' })], expect: 'forbidden' as const },
            { name: 'nor moves what was agreed', ops: [op('goal.move', { goal: 'x1', by: 'x2', on: '2026-01-01T12:00:00' })], expect: 'forbidden' as const },
            { name: 'nor walks people to it', ops: [op('goal.meet', { goal: 'x1', at: '2026-01-01T12:00:00' })], expect: 'forbidden' as const },
            { name: 'nor says who is there', ops: [op('goal.presence', {})], expect: 'forbidden' as const },
        ];
    })(),
};

// ---- 1.2.0 ----
// Goal 1.2.0 (P10.2-4): a goal that was put off can be taken up again (status "open"), and its history says so. In 1.1.0
// "open" on a goal that was open but put off changed nothing, so it read as put off for ever.
export const goal120: ModuleDef<State110> = {
    ...goal110, version: '1.2.0',
    commands: {
        ...goal110.commands,
        'goal.set': {
            ...goal110.commands['goal.set']!, summary: `${goal110.commands['goal.set']!.summary} "open" takes up again a goal that was put off.`,
            plan: (c: Ctx110, p: GoalIn) => {
                const out = goal110.commands['goal.set']!.plan(c, p as never);
                if ('refuse' in out || p.status !== 'open') return out;
                const n = out.events![0]!.data as Goal110;
                if (n.status === 'open' && n.history.at(-1)?.to === 'postponed') { n.history = [...n.history, { at: nowOf(c.read), from: 'postponed', to: 'open', why: (p.why ?? '').trim().slice(0, 200) }].slice(-100); delete n.lastWhy; }
                return out;
            },
        },
    },
    migration: { summary: 'Up from 1.1.0 and down: the same.', up: (prev: unknown) => structuredClone(prev), down: (cur: unknown) => structuredClone(cur) },
    examples: [
        ...goal110.examples!,
        { name: 'taken up again', setup: [op('actor.create', { name: 'Sam' }), op('scene.player', { actor: 'Sam' }), op('goal.set', { who: 'Sam', title: 'learn to sail' }), op('goal.set', { goal: 'learn to sail', status: 'postponed' })], ops: [op('goal.set', { goal: 'learn to sail', status: 'open' })], expect: 'ok' },
    ],
};
