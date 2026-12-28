// Story 1.0.0 (P06.4, legacy thread.add, thread.set, slip.add): the story's open threads (a mystery, a promise, a
// plan; open, done or dropped), and continuity slips the tracker noticed in a reply: what it claimed and what is true,
// with the exact wrong words and their fix when it has them. A slip changes nothing else; the next reply is corrected.
// Follows Continuum Next 0.99.160 (src/state/ops.js thread.*, slip.add), except that the engine gives the ids.
import { z } from 'zod';
import type { ModuleDef, PlanCtx, Reader, Refusal } from '@cn2/core';
import { no, op } from './shared.ts';
import { STAMP, diffMinutes } from './when.ts';

/** A thread nobody touched in 30 story days is dropped; missions and goals are long by nature and stay until the story ends them. */
const stale = (s: State, now: string) => Object.values(s.threads).filter(t => t.status === 'open' && !['mission', 'goal'].includes(t.kind) && diffMinutes(t.touched ?? t.at, now) >= 30 * 1440);

const STATUS = ['open', 'done', 'dropped'] as const;
const Thread = z.strictObject({ id: z.string(), title: z.string().min(1).max(200), detail: z.string().max(2000), status: z.enum(STATUS), kind: z.string().max(30), at: z.string().regex(STAMP), touched: z.string().regex(STAMP).optional(), droppedBy: z.literal('age').optional() });
type Thread = z.infer<typeof Thread>;
const Slip = z.strictObject({ said: z.string().max(200), truth: z.string().max(240), at: z.string().regex(STAMP), find: z.string().max(200).optional(), fix: z.string().max(240).optional(), fixed: z.boolean().optional(), whole: z.literal(true).optional() });
type Slip = z.infer<typeof Slip>;
const State = z.strictObject({ threads: z.record(z.string(), Thread), slips: z.array(Slip).max(20) });
type State = z.infer<typeof State>;
type Ctx = PlanCtx<State>;
const nowOf = (r: Reader) => r.select<string>('clock', 'at');
const norm = (t: string) => t.normalize('NFKC').replace(/[\u2018\u2019]/g, "'").replace(/\s+/g, ' ').trim().toLowerCase();
/** A text field as v1 read it: trimmed, cut to max; "" when missing and optional; or why not. */
function text(v: string | number | undefined, field: string, max: number, optional = false): string | { refuse: Refusal } {
    const t = v == null ? '' : String(v).trim();
    if (!t && !optional) return no(field, `Missing ${field.replace('payload.', '')}`);
    return t.slice(0, max);
}
const isNo = (x: unknown): x is { refuse: Refusal } => typeof x === 'object' && x !== null && 'refuse' in x;
function threadOf(s: State, ref: string): Thread | { refuse: Refusal } {
    const t = s.threads[ref];
    if (t) return t;
    const hits = Object.values(s.threads).filter(x => norm(x.title) === norm(ref));
    if (hits.length === 1) return hits[0]!;
    if (hits.length > 1) return no('payload.thread', `${hits.length} threads are called ${ref}; name one`, 'ambiguous', hits.map(x => ({ id: x.id, name: x.title })));
    return no('payload.thread', `Unknown thread "${ref}"`, 'not_found');
}
const Str = z.union([z.string().max(10_000), z.number()]);

export const story: ModuleDef<State> = {
    id: 'story', version: '1.0.0', engine: '^1.0.0',
    summary: 'The story\'s open threads, and continuity slips noticed in replies.',
    requires: { clock: '^2.0.0' },
    state: State, initial: { threads: {}, slips: [] },
    commands: {
        'story.thread': {
            summary: 'A new open thread: title, detail, kind (thread if not said). One with the same title may not be open already.',
            schema: 1, payload: z.strictObject({ title: Str, detail: Str.optional(), kind: Str.optional() }), permissions: ['owner', 'player', 'system', 'model'],
            plan: (c: Ctx, p: { title: string | number; detail?: string | number; kind?: string | number }) => {
                const title = text(p.title, 'payload.title', 200); if (isNo(title)) return title;
                if (Object.values(c.state.threads).some(t => t.status === 'open' && t.title.toLowerCase() === title.toLowerCase())) return no('payload.title', 'That thread is already open');
                const detail = text(p.detail, 'payload.detail', 2000, true) as string, kind = (text(p.kind, 'payload.kind', 30, true) as string) || 'thread';
                return { events: [{ type: 'story.threadSet', data: { id: c.newId(), title, detail, status: 'open', kind, at: nowOf(c.read) } }] };
            },
        },
        'story.update': {
            summary: 'Change a thread (by its id or title): status (open, done, dropped), detail ("" clears it), title.',
            schema: 1, payload: z.strictObject({ thread: z.string().min(1).max(400), status: z.string().max(40).optional(), detail: Str.optional(), title: Str.optional() }), permissions: ['owner', 'player', 'system', 'model'],
            plan: (c: Ctx, p: { thread: string; status?: string; detail?: string | number; title?: string | number }) => {
                const t = threadOf(c.state, p.thread);
                if ('refuse' in t) return t;
                const n: Thread = { ...t, touched: nowOf(c.read) };
                if (p.status !== undefined) { if (!(STATUS as readonly string[]).includes(p.status)) return no('payload.status', 'status must be open, done or dropped'); n.status = p.status as Thread['status']; }
                if (p.detail !== undefined) n.detail = text(p.detail, 'payload.detail', 2000, true) as string;
                if (p.title !== undefined) { const x = text(p.title, 'payload.title', 200); if (isNo(x)) return x; n.title = x; }
                return { events: [{ type: 'story.threadSet', data: n }] };
            },
        },
        'story.slip': {
            summary: 'A continuity slip in a reply: what it said and what is true; find: the exact wrong words, fix: what replaces them (fixed: already fixed); whole: the reply as a whole. The same slip once; the latest twenty are kept.',
            schema: 1, payload: z.strictObject({ said: Str, truth: Str, find: Str.optional(), fix: Str.optional(), fixed: z.boolean().optional(), whole: z.boolean().optional() }), permissions: ['owner', 'player', 'system', 'model'],
            plan: (c: Ctx, p: { said: string | number; truth: string | number; find?: string | number; fix?: string | number; fixed?: boolean; whole?: boolean }) => {
                const said = text(p.said, 'payload.said', 200); if (isNo(said)) return said;
                const truth = text(p.truth, 'payload.truth', 240); if (isNo(truth)) return truth;
                if (c.state.slips.some(x => x.said.toLowerCase() === said.toLowerCase())) return no('payload.said', 'That slip is already noted');
                const find = text(p.find, 'payload.find', 200, true) as string;
                const slip: Slip = { said, truth, at: nowOf(c.read), ...(find ? { find, fix: p.fix == null ? '' : String(p.fix).slice(0, 240), fixed: !!p.fixed } : {}), ...(p.whole ? { whole: true as const } : {}) };
                return { events: [{ type: 'story.slipped', data: slip }] };
            },
        },
        'story.age': {
            summary: 'Time passed: open threads nobody touched in 30 story days are dropped (missions and goals stay). The engine.',
            schema: 1, payload: z.strictObject({}), permissions: ['system'],
            plan: (c: Ctx) => ({ events: stale(c.state, nowOf(c.read)).map(t => ({ type: 'story.threadSet', data: { ...t, status: 'dropped' as const, droppedBy: 'age' as const } })) }),
        },
    },
    events: {
        'story.threadSet': { summary: 'A thread is as given.', data: Thread, reduce: (s, d: Thread) => ({ ...s, threads: { ...s.threads, [d.id]: d } }) },
        'story.slipped': { summary: 'A continuity slip was noted.', data: Slip, reduce: (s, d: Slip) => ({ ...s, slips: [...s.slips, d].slice(-20) }) },
    },
    selectors: { state: s => s, threads: s => Object.values(s.threads), slips: s => s.slips },
    hooks: [{ on: 'clock.advanced', summary: 'Threads nobody touched in 30 story days are dropped.', react: c => (stale(c.read.select<State>('story', 'state'), nowOf(c.read)).length ? [op('story.age', {})] : []) }],
    modelView: s => ({ threads: Object.values(s.threads).filter(t => t.status === 'open').map(t => ({ id: t.id, title: t.title, detail: t.detail })) }), modelFields: ['threads'],
    examples: [
        { name: 'a new thread: who sent the letter', role: 'model', ops: [op('story.thread', { title: 'Who sent the letter', detail: 'no return address', kind: 'mystery' })], expect: 'ok' },
        { name: 'it is already open', setup: [op('story.thread', { title: 'Who sent the letter' })], ops: [op('story.thread', { title: 'who sent the letter' })], expect: 'refused' },
        { name: 'solved', setup: [op('story.thread', { title: 'Who sent the letter' })], ops: [op('story.update', { thread: 'Who sent the letter', status: 'done' })], expect: 'ok' },
        { name: 'only the engine drops old threads', ops: [op('story.age', {})], expect: 'forbidden' },
        { name: 'no such thread', ops: [op('story.update', { thread: 'nope', status: 'done' })], expect: 'not_found' },
        { name: 'a slip: the kettle is not broken', role: 'model', ops: [op('story.slip', { said: 'the kettle is broken', truth: 'the kettle works', find: 'broken kettle', fix: 'kettle' })], expect: 'ok' },
    ],
};
