// Queue 1.0.0 (P09.1, docs/WORLD-SIMULATION.md "Clock and schedule"): what is due in the world, and when. Any module may
// ask for something to come up at a story time; when the clock reaches it the queue says so once ("queue.due"), and
// the module that asked acts on it. The queue itself changes nothing else in the world.
//
// Order: by the story instant, then by what it concerns (DOMAINS), then by when it was asked for. Something that comes up while
// the clock moves is taken in its own place among what was already waiting, so one long move of the clock takes things in
// the same order as many short ones. Each time something comes up has a key that never comes again ("rent@2026-…"): asked
// for twice, run twice, or the clock set back and moved forward again, it comes up once. Something due exactly when the clock
// stops is due. What is asked for can wait for other things to have happened (after), lapse (expires), come round
// again (every), and concern a person and be for certain readers only (subject, audience). Whatever ends is
// kept with why: done, refused, expired, cancelled, or stopped (it kept causing itself without time passing).
// A very long move takes at most RUN_MAX at a time and says how far it got; the rest comes at the next move of the
// clock, or when the engine carries on (queue.run), with nothing repeated.
import { z } from 'zod';
import type { ModuleDef, PlanCtx } from '@cn2/core';
import { no, op } from './shared.ts';
import { STAMP, addMinutes, isTime, stamp } from './when.ts';

/** What something concerns, in the order things at the same instant are taken. */
export const DOMAINS = ['calendar', 'place', 'work', 'money', 'person', 'message', 'other'] as const;
export const ENDINGS = ['done', 'refused', 'expired', 'cancelled', 'stopped'] as const;
/** At most this many in one go; and a run may be taken up again this often inside one move of the clock. */
export const RUN_MAX = 500, PASSES = 1;
/** Something that causes itself this many times at one instant is stopped. */
export const CHAIN_MAX = 8;
const ENDED_MAX = 1000, WAITING_MAX = 5000;
const Stamp = z.string().regex(STAMP).refine(isTime);
const Key = z.string().min(1).max(160);
const Data = z.record(z.string().max(40), z.union([z.string().max(400), z.number(), z.boolean()]));
const Task = z.strictObject({
    key: Key, at: Stamp, seq: z.number().int(), domain: z.enum(DOMAINS), what: z.string().max(200), subject: z.string().max(120).optional(), audience: z.union([z.literal('all'), z.array(z.string()).max(20)]),
    after: z.array(Key).max(10).optional(), expires: Stamp.optional(), every: z.number().int().min(1).optional(), chain: z.number().int().min(0), data: Data.optional(),
});
export type Task = z.infer<typeof Task>;
const Ended = z.strictObject({ key: Key, at: Stamp, status: z.enum(ENDINGS), why: z.string().max(200), chain: z.number().int().optional() });
type Ended = z.infer<typeof Ended>;
const Due = Task.pick({ key: true, at: true, domain: true, what: true, subject: true, audience: true, data: true });
export type Due = z.infer<typeof Due>;
const State = z.strictObject({ waiting: z.record(z.string(), Task), ended: z.array(Ended).max(ENDED_MAX), seq: z.number().int().min(0), through: Stamp.nullable() });
type State = z.infer<typeof State>;
type Ctx = PlanCtx<State>;
const nowOf = (r: Ctx['read']) => r.select<string>('clock', 'at');
const rank = (t: Pick<Task, 'domain'>) => DOMAINS.indexOf(t.domain);
const order = (a: Task, b: Task) => (a.at < b.at ? -1 : a.at > b.at ? 1 : rank(a) - rank(b) || a.seq - b.seq);
const endOf = (s: State, key: string) => s.ended.findLast(e => e.key === key);

/** What comes up by `to`, in order; what it was waiting for decides whether it can, and something too late lapses. */
function comingUp(s: State, to: string): { due: Task[]; lapsed: Ended[]; more: boolean } {
    const due: Task[] = [], lapsed: Ended[] = [];
    for (const t of Object.values(s.waiting)) {
        const ends = (t.after ?? []).map(k => (s.waiting[k] ? null : endOf(s, k)));
        const failed = ends.find(e => e && e.status !== 'done');
        if (failed) { lapsed.push({ key: t.key, at: t.at, status: 'refused', why: `${failed.key} did not happen (${failed.status})` }); continue; }
        if (ends.some(e => !e)) { if (t.expires && t.expires <= to) lapsed.push({ key: t.key, at: t.at, status: 'expired', why: 'what it waited for did not happen in time' }); continue; }
        // It can come up when its time has come and everything it waited for is over, whichever is later.
        const ready = ends.reduce((m, e) => (e!.at > m ? e!.at : m), t.at);
        if (ready > to) continue;
        if (t.expires && ready > t.expires) { lapsed.push({ key: t.key, at: t.at, status: 'expired', why: 'its time had passed' }); continue; }
        for (let at = ready, n = 0; at <= to && n <= RUN_MAX; n++) { due.push({ ...t, at }); if (!t.every || t.expires && addMinutes(at, t.every) > t.expires) break; at = addMinutes(at, t.every); }
    }
    due.sort(order);
    return { due: due.slice(0, RUN_MAX), lapsed: lapsed.sort((a, b) => (a.key < b.key ? -1 : 1)), more: due.length > RUN_MAX };
}

export const queue: ModuleDef<State> = {
    id: 'queue', version: '1.0.0', engine: '^1.0.0',
    summary: 'What is due in the world and when: each thing comes up once, in order, when the clock reaches it, and whoever asked for it acts on it.',
    // Read by nothing here: declared so that what time itself does to money and the city comes before whatever is due.
    requires: { clock: '^2.0.0' }, optional: { money: '^1.0.0', city: '^1.0.0' },
    state: State, initial: { waiting: {}, ended: [], seq: 0, through: null },
    commands: {
        'queue.add': {
            summary: 'Ask for something to come up at a story time: key (its name for good; the same key again changes nothing), what, at, domain (what it concerns), subject (whom), audience, after (keys that must be done first), expires, every (minutes: comes round again), cause (the key of what led to it), data (for whoever asked).',
            schema: 1,
            payload: z.strictObject({
                key: Key.optional(), what: z.string().trim().min(1).max(200), at: z.string().trim().min(1).max(40), domain: z.enum(DOMAINS).optional(), subject: z.string().max(120).optional(), audience: z.union([z.literal('all'), z.array(z.string().max(120)).max(20)]).optional(),
                after: z.array(Key).max(10).optional(), expires: z.string().trim().min(1).max(40).optional(), every: z.number().int().min(5).max(527_040).optional(), cause: Key.optional(), data: Data.optional(),
            }),
            permissions: ['owner', 'system'],
            plan: (c: Ctx, p: { key?: string; what: string; at: string; domain?: Task['domain']; subject?: string; audience?: Task['audience']; after?: string[]; expires?: string; every?: number; cause?: string; data?: z.infer<typeof Data> }) => {
                const at = stamp(p.at), expires = p.expires ? stamp(p.expires) : undefined, key = p.key ?? c.newId();
                if (!at) return no('payload.at', 'at must be a time like 2026-10-05T09:15', 'invalid');
                if (expires === null) return no('payload.expires', 'expires must be a time like 2026-10-05T09:15', 'invalid');
                if (expires && expires < at) return no('payload.expires', 'it cannot lapse before its time');
                if (c.state.waiting[key] || endOf(c.state, key)) return {};
                if (p.after?.includes(key)) return no('payload.after', 'it cannot wait for itself');
                for (const k of p.after ?? []) if (!c.state.waiting[k] && !endOf(c.state, k)) return no('payload.after', `nothing called ${k} is waiting or done`, 'not_found');
                if (Object.keys(c.state.waiting).length >= WAITING_MAX) return no('payload', `at most ${WAITING_MAX} things can wait at once`);
                const from = p.cause ? c.state.waiting[p.cause] ?? endOf(c.state, p.cause) : undefined;
                const chain = from && at <= from.at ? (from.chain ?? 0) + 1 : 0;
                const t: Task = {
                    key, at, seq: c.state.seq + 1, domain: p.domain ?? 'other', what: p.what, audience: p.audience ?? 'all', chain, ...(p.subject ? { subject: p.subject } : {}),
                    ...(p.after?.length ? { after: [...new Set(p.after)] } : {}), ...(expires ? { expires } : {}), ...(p.every ? { every: p.every } : {}), ...(p.data ? { data: p.data } : {}),
                };
                if (chain > CHAIN_MAX) return { events: [{ type: 'queue.ended', data: { ended: [{ key, at, status: 'stopped', why: `it kept causing itself without time passing (${p.cause})`.slice(0, 200) }] } }] };
                return { events: [{ type: 'queue.added', data: t }] };
            },
        },
        'queue.cancel': {
            summary: 'Something waiting is called off, with why.',
            schema: 1, payload: z.strictObject({ key: Key, why: z.string().trim().max(200).optional() }), permissions: ['owner', 'system'],
            plan: (c: Ctx, p: { key: string; why?: string }) => {
                const t = c.state.waiting[p.key];
                if (!t) return c.role === 'system' ? {} : no('payload.key', `nothing called ${p.key} is waiting`, 'not_found');
                return { events: [{ type: 'queue.ended', data: { ended: [{ key: t.key, at: t.at, status: 'cancelled', why: p.why || 'called off' }] } }] };
            },
        },
        'queue.settle': {
            summary: 'How something that came up ended, from the module that acted on it, when it was not simply done.',
            schema: 1, payload: z.strictObject({ key: Key, at: Stamp, status: z.enum(['done', 'refused']), why: z.string().max(200) }), permissions: ['system'],
            plan: (c: Ctx, p: Ended) => (c.state.ended.some(e => e.key === p.key && e.at === p.at) ? { events: [{ type: 'queue.settled', data: p }] } : {}),
        },
        'queue.run': {
            summary: 'Everything whose time has come comes up, in order, each once (the engine, when the clock moves; by hand, to carry on after a very long move).',
            schema: 1, payload: z.strictObject({ to: Stamp.optional(), pass: z.number().int().min(0).max(PASSES).optional() }), permissions: ['owner', 'system'],
            plan: (c: Ctx, p: { to?: string; pass?: number }) => {
                const now = nowOf(c.read), to = p.to && p.to < now ? p.to : now, pass = p.pass ?? 0, x = comingUp(c.state, to);
                if (!x.due.length && !x.lapsed.length) return {};
                const through = x.more ? x.due.at(-1)!.at : to;
                return {
                    events: [
                        ...(x.lapsed.length ? [{ type: 'queue.ended', data: { ended: x.lapsed } }] : []),
                        // Between two instants, whatever was asked for since and is due before the next comes up first (the hook on queue.reached).
                        ...x.due.flatMap(({ key, at, domain, what, subject, audience, data }, i) => [
                            ...(i && x.due[i - 1]!.at < at ? [{ type: 'queue.reached', data: { through: addMinutes(at, -1 / 60), between: true } }] : []),
                            { type: 'queue.due', data: { key, at, domain, what, audience, ...(subject ? { subject } : {}), ...(data ? { data } : {}) } },
                        ]),
                        { type: 'queue.reached', data: { through } },
                    ],
                    // What came up may have led to more that is due by now, and a very long run has more to take.
                    proposals: pass < PASSES ? [op('queue.run', { to, pass: pass + 1 })] : [],
                };
            },
        },
    },
    events: {
        'queue.added': { summary: 'Something is to come up at a time.', data: Task, reduce: (s, d: Task) => ({ ...s, waiting: { ...s.waiting, [d.key]: d }, seq: Math.max(s.seq, d.seq) }), affected: (d: Task) => (d.subject ? [d.subject] : []) },
        'queue.due': {
            summary: 'Its time has come (once): whoever asked for it acts on it now.', data: Due,
            reduce: (s, d: Due) => {
                const t = s.waiting[d.key];
                if (!t) return s;
                const waiting = { ...s.waiting }, next = t.every ? addMinutes(d.at, t.every) : null;
                if (next && !(t.expires && next > t.expires)) waiting[d.key] = { ...t, at: next }; else delete waiting[d.key];
                return { ...s, waiting, ended: [...s.ended, { key: d.key, at: d.at, status: 'done' as const, why: '', ...(t.chain ? { chain: t.chain } : {}) }].slice(-ENDED_MAX) };
            },
            affected: (d: Due) => (d.subject ? [d.subject] : []),
        },
        'queue.settled': { summary: 'How it ended.', data: Ended, reduce: (s, d: Ended) => ({ ...s, ended: s.ended.map(e => (e.key === d.key && e.at === d.at ? { ...e, ...d } : e)) }) },
        'queue.ended': {
            summary: 'These will not come up (any more), with why.', data: z.strictObject({ ended: z.array(Ended).min(1) }),
            reduce: (s, d: { ended: Ended[] }) => { const waiting = { ...s.waiting }; for (const e of d.ended) delete waiting[e.key]; return { ...s, waiting, ended: [...s.ended, ...d.ended].slice(-ENDED_MAX) }; },
        },
        'queue.reached': { summary: 'Everything up to this time has come up.', data: z.strictObject({ through: Stamp, between: z.literal(true).optional() }), reduce: (s, d: { through: string }) => ({ ...s, through: s.through && s.through > d.through ? s.through : d.through }) },
    },
    selectors: {
        state: s => s,
        waiting: s => Object.values(s.waiting).sort(order),
        ended: s => s.ended,
        get: (s, key: string) => s.waiting[key] ?? null,
        /** How something ended, or null while it waits (or was never asked for). */
        endOf: (s, key: string) => endOf(s, key) ?? null,
        through: s => s.through,
        /** Is anything due by t that has not come up? */
        behind: (s, t: string) => { const x = comingUp(s, t); return x.due.length + x.lapsed.length > 0; },
        /** What is waiting that this reader may see. */
        seenBy: (s, who: string) => Object.values(s.waiting).filter(t => t.audience === 'all' || t.audience.includes(who)).sort(order),
    },
    hooks: [
        { on: 'clock.advanced', summary: 'What is due comes up.', react: c => (c.read.select<boolean>('queue', 'behind', nowOf(c.read)) ? [op('queue.run', {})] : []) },
        { on: 'clock.set', summary: 'What is due comes up.', react: c => (c.read.select<boolean>('queue', 'behind', nowOf(c.read)) ? [op('queue.run', {})] : []) },
        {
            on: 'queue.reached', summary: 'Something asked for since, and due before the next thing, comes up first.',
            react: (c, d: { through: string; between?: true }) => (d.between && c.read.select<boolean>('queue', 'behind', d.through) ? [op('queue.run', { to: d.through, pass: PASSES })] : []),
        },
    ],
    invariants: s => Object.entries(s.waiting).filter(([k, t]) => k !== t.key).map(([k]) => `${k} waits under the wrong key`),
    modelView: () => ({}), modelFields: [],
    examples: [
        { name: 'the rent is due on the fifth', ops: [op('queue.add', { key: 'rent', what: 'the rent is due', at: '2026-01-05T09:00', domain: 'money' })], expect: 'ok' },
        { name: 'its time comes, exactly on the hour', setup: [op('queue.add', { key: 'rent', what: 'the rent is due', at: '2026-01-01T10:00' })], ops: [op('clock.advance', { minutes: 60 })], expect: 'ok' },
        { name: 'every day at noon, over a long weekend', setup: [op('queue.add', { key: 'noon', what: 'the bell rings', at: '2026-01-01T12:00', every: 1440 })], ops: [op('clock.advance', { minutes: 4320 })], expect: 'ok' },
        { name: 'called off', setup: [op('queue.add', { key: 'rent', what: 'the rent is due', at: '2026-01-05T09:00' })], ops: [op('queue.cancel', { key: 'rent', why: 'paid early' })], expect: 'ok' },
        { name: 'nothing by that name', ops: [op('queue.cancel', { key: 'rent' })], expect: 'not_found' },
        { name: 'a real time is needed', ops: [op('queue.add', { what: 'x', at: 'soon' })], expect: 'invalid' },
        { name: 'nothing is due yet', ops: [op('queue.run', {})], expect: 'ok' },
        { name: 'the story does not write the queue', role: 'model', ops: [op('queue.add', { what: 'x', at: '2026-01-05T09:00' })], expect: 'forbidden' },
        { name: 'only the module that asked says how it ended', ops: [op('queue.settle', { key: 'rent', at: '2026-01-01T10:00:00', status: 'refused', why: 'x' })], expect: 'forbidden' },
    ],
};
