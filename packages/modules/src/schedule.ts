// Schedule 1.0.0 (P06.2, legacy event.add, event.set): things planned for a time in the story (a call at 10, dinner
// at 8). Each becomes due once, when the clock first reaches its time, whether the clock is advanced or set; a plan
// marked done ends it. A model may mark a plan done at most ten minutes early (the clock then catches up to it); later
// than that, it must advance the clock first. Follows Continuum Next 0.99.160 (src/state/ops.js event.add, event.set,
// tick), except that the engine gives the ids.
import { z } from 'zod';
import type { ModuleDef, Operation, PlanCtx } from '@cn2/core';
import { Ref, Text, findOne, no, op } from './shared.ts';
import { STAMP, diffMinutes, stamp } from './when.ts';

const STATUS = ['pending', 'due', 'done', 'missed', 'cancelled'] as const;
type Status = (typeof STATUS)[number];
const Plan = z.strictObject({ id: z.string(), name: z.string().min(1).max(200), at: z.string().regex(STAMP), detail: z.string(), status: z.enum(STATUS) });
type Plan = z.infer<typeof Plan>;
const State = z.strictObject({ plans: z.record(z.string(), Plan) });
type State = z.infer<typeof State>;
type Ctx = PlanCtx<State>;
const nowOf = (c: { read: Ctx['read'] }) => c.read.select<string>('clock', 'at');
const waiting = (st: Status) => st === 'pending' || st === 'due';
const reached = (at: string, now: string) => diffMinutes(at, now) >= 0;

export const schedule: ModuleDef<State> = {
    id: 'schedule', version: '1.0.0', engine: '^1.0.0',
    summary: 'Things planned for a time in the story. Each becomes due once, when the clock reaches its time.',
    requires: { clock: '^2.0.0' },
    state: State, initial: { plans: {} },
    commands: {
        'schedule.add': {
            summary: 'Plan something for a time ("2026-10-05T10:00"). Already due if that time has come.',
            schema: 1, payload: z.strictObject({ title: Text(200).min(1), at: z.string().trim().min(1).max(40), detail: Text(4000).optional() }),
            permissions: ['owner', 'player', 'system', 'model'],
            plan: (c: Ctx, p: { title: string; at: string; detail?: string }) => {
                const at = stamp(p.at);
                if (!at) return no('payload.at', 'at must be a time like 2026-10-05T09:15', 'invalid');
                const plan: Plan = { id: c.newId(), name: p.title, at, detail: p.detail ?? '', status: reached(at, nowOf(c)) ? 'due' : 'pending' };
                return { events: [{ type: 'schedule.added', data: plan }] };
            },
        },
        'schedule.update': {
            summary: 'Change a plan\'s time, title or detail, or say how it went (pending, due, done, missed, cancelled). A model marking it done more than ten minutes before its time is refused; up to then, the clock catches up to it.',
            schema: 1,
            payload: z.strictObject({ event: Ref, at: z.string().trim().min(1).max(40).optional(), status: z.enum(STATUS).optional(), detail: Text(4000).optional(), title: Text(200).min(1).optional() }),
            permissions: ['owner', 'player', 'system', 'model'],
            plan: (c: Ctx, p: { event: string; at?: string; status?: Status; detail?: string; title?: string }) => {
                const f = findOne(c.state.plans, p.event, 'plan', 'payload.event');
                if ('refuse' in f) return f;
                const was = c.state.plans[f.id]!;
                const next: Plan = { ...was };
                if (p.at !== undefined) {
                    const at = stamp(p.at);
                    if (!at) return no('payload.at', 'at must be a time like 2026-10-05T09:15', 'invalid');
                    next.at = at;
                }
                const now = nowOf(c);
                const proposals: Operation[] = [];
                if (p.status !== undefined) {
                    const early = diffMinutes(now, next.at);
                    if (c.role === 'model' && p.status === 'done' && early > 10) {
                        return no('payload.status', `"${next.name}" is planned for ${next.at.slice(11, 16)}, ${Math.round(early)} min after the story clock. If the story has reached that time, advance the clock first; if it really happened early, a person can mark it done.`);
                    }
                    next.status = p.status;
                    if (p.status === 'done' && early > 0 && c.role === 'model' && !c.read.select<boolean>('clock', 'paused')) proposals.push(op('clock.set', { at: next.at }));
                }
                if (waiting(next.status)) next.status = reached(next.at, now) ? 'due' : 'pending';
                if (p.detail !== undefined) next.detail = p.detail;
                if (p.title !== undefined) next.name = p.title;
                return { events: [{ type: 'schedule.changed', data: next }], proposals };
            },
        },
        'schedule.tick': {
            summary: 'Plans whose time has come become due (the engine, when the clock moves).',
            schema: 1, payload: z.strictObject({}), permissions: ['system'],
            plan: (c: Ctx) => {
                const now = nowOf(c);
                const ids = Object.values(c.state.plans).filter(x => x.status === 'pending' && reached(x.at, now)).map(x => x.id).sort();
                return ids.length ? { events: [{ type: 'schedule.due', data: { ids } }] } : {};
            },
        },
    },
    events: {
        'schedule.added': { summary: 'Something was planned.', data: Plan, reduce: (s, d: Plan) => ({ plans: { ...s.plans, [d.id]: d } }) },
        'schedule.changed': { summary: 'A plan changed.', data: Plan, reduce: (s, d: Plan) => ({ plans: { ...s.plans, [d.id]: d } }) },
        'schedule.due': {
            summary: 'These plans\' time has come (once each).', data: z.strictObject({ ids: z.array(z.string()).min(1) }),
            reduce: (s, d: { ids: string[] }) => ({ plans: { ...s.plans, ...Object.fromEntries(d.ids.map(id => [id, { ...s.plans[id]!, status: 'due' as const }])) } }),
        },
    },
    selectors: {
        get: (s, id: string) => s.plans[id] ?? null,
        all: s => Object.values(s.plans),
        /** Plans not yet due whose time is `now` or earlier. */
        reachedBy: (s, now: string) => Object.values(s.plans).filter(x => x.status === 'pending' && reached(x.at, now)).map(x => x.id),
    },
    hooks: [
        { on: 'clock.advanced', summary: 'Plans whose time has come become due.', react: c => (c.read.select<string[]>('schedule', 'reachedBy', c.read.select<string>('clock', 'at')).length ? [op('schedule.tick', {})] : []) },
        { on: 'clock.set', summary: 'Plans whose time has come become due.', react: c => (c.read.select<string[]>('schedule', 'reachedBy', c.read.select<string>('clock', 'at')).length ? [op('schedule.tick', {})] : []) },
    ],
    invariants: s => Object.entries(s.plans).filter(([k, x]) => k !== x.id).map(([k]) => `plan ${k} is filed under the wrong id`),
    modelView: s => Object.values(s.plans).filter(x => waiting(x.status)).map(x => ({ id: x.id, title: x.name, at: x.at, status: x.status })), modelFields: ['id', 'title', 'at', 'status'],
    examples: [
        { name: 'a call at ten', ops: [op('schedule.add', { title: 'Call the landlord', at: '2026-01-01T10:00' })], expect: 'ok' },
        { name: 'a plan needs a real time', ops: [op('schedule.add', { title: 'Call', at: 'soon' })], expect: 'invalid' },
        { name: 'it happened', setup: [op('schedule.add', { title: 'Call', at: '2026-01-01T09:30' }), op('clock.advance', { minutes: 40 })], ops: [op('schedule.update', { event: 'Call', status: 'done' })], expect: 'ok' },
        { name: 'a model cannot finish it an hour early', role: 'model', setup: [op('schedule.add', { title: 'Call', at: '2026-01-01T10:00' })], ops: [op('schedule.update', { event: 'Call', status: 'done' })], expect: 'refused' },
        { name: 'its time comes as the clock moves', setup: [op('schedule.add', { title: 'Call', at: '2026-01-01T09:30' })], ops: [op('clock.advance', { minutes: 30 })], expect: 'ok' },
        { name: 'only the engine ticks', ops: [op('schedule.tick', {})], expect: 'forbidden' },
        { name: 'no such plan', ops: [op('schedule.update', { event: 'Lunch', status: 'done' })], expect: 'not_found' },
    ],
};
