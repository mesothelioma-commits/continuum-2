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
import { STAMP, addMinutes, toMs } from './when.ts';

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
