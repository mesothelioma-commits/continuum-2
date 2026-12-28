// Habit 1.0.0 (P06.4, legacy habit.set, habit.done, and skipHabits in src/state/life.js): what people do most weeks
// (run three times a week, weekdays 6–8 PM at the gym), and when they did it. A time skip is ordinary life: a habit
// whose hours passed whole inside a skip of 12 hours or more, on one of its days, happened (up to its times a week);
// a skip of an hour or more counts so only for someone away from the player. A skilled job counts toward the habits it
// names. Follows Continuum Next 0.99.160, except that the engine gives the ids.
import { z } from 'zod';
import type { ModuleDef, Operation, PlanCtx, Reader } from '@cn2/core';
import { Ref, findNamed, findPerson, no, op } from './shared.ts';
import { STAMP, addMinutes, fromMs, toMs } from './when.ts';

const Habit = z.strictObject({
    id: z.string(), who: z.string(), what: z.string().min(1).max(200), perWeek: z.number().int().min(0).max(21).nullable(), when: z.string().max(80), place: z.string().nullable(), private: z.boolean(),
    days: z.array(z.number().int().min(1).max(7)).max(7).optional(), hours: z.strictObject({ from: z.number().min(0).max(24), to: z.number().min(0).max(24) }).optional(),
});
type Habit = z.infer<typeof Habit>;
const State = z.strictObject({ habits: z.record(z.string(), Habit), log: z.record(z.string(), z.array(z.string().regex(STAMP)).max(60)) });
type State = z.infer<typeof State>;
type Ctx = PlanCtx<State>;
const LOG_MAX = 60;
const nowOf = (r: Reader) => r.select<string>('clock', 'at');

/** Week key: the Monday that starts the week, "2026-10-05". */
export function weekOf(t: string) {
    const d = new Date(toMs(t)), back = (d.getUTCDay() + 6) % 7;
    return fromMs(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - back)).slice(0, 10);
}
const countIn = (log: readonly string[], t: string) => log.filter(at => weekOf(at) === weekOf(t)).length;
const isoDay = (t: string) => ((new Date(toMs(t)).getUTCDay() + 6) % 7) + 1;
const two = (n: number) => String(n).padStart(2, '0');
const find = (s: State, ref: string) => s.habits[ref] ?? Object.values(s.habits).find(h => h.id.toLowerCase() === ref.trim().toLowerCase());
const slug = (t: string) => t.toLowerCase().normalize('NFKD').replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-+|-+$/g, '').slice(0, 48) || 'x';

type SetIn = { who: string; what: string; id?: string; remove?: boolean; perWeek?: number | null; when?: string; place?: string; private?: boolean; days?: number[]; hours?: { from: number; to: number } };

export const habit: ModuleDef<State> = {
    id: 'habit', version: '1.0.0', engine: '^1.0.0',
    summary: 'What people do most weeks, and when they did it; a time skip counts as ordinary life.',
    requires: { actor: '^1.0.0', clock: '^2.0.0', place: '^1.2.0' },
    optional: { scene: '^1.0.0', skill: '^1.0.0' },
    state: State, initial: { habits: {}, log: {} },
    commands: {
        'habit.set': {
            summary: 'A habit: who, what, times a week (0–21), when in words, where, private, its usual days (1 = Monday … 7 = Sunday) and hours (from–to, 0–24). remove: true takes it out. By the campaign or by hand.',
            schema: 1,
            payload: z.strictObject({
                who: Ref, what: z.string().max(200), id: z.string().max(80).optional(), remove: z.boolean().optional(), perWeek: z.number().nullable().optional(), when: z.string().max(400).optional(),
                place: Ref.optional(), private: z.boolean().optional(), days: z.array(z.number()).max(20).optional(), hours: z.strictObject({ from: z.number(), to: z.number() }).optional(),
            }),
            permissions: ['owner', 'player', 'system'],
            plan: (c: Ctx, p: SetIn) => {
                const w = findNamed(c.read, p.who, 'payload.who');
                if ('refuse' in w) return w;
                const what = p.what.trim();
                if (!what) return no('payload.what', 'Missing what');
                const existing = p.id ? find(c.state, p.id) : undefined;
                if (p.remove) return existing ? { events: [{ type: 'habit.removed', data: { id: existing.id } }] } : {};
                let place: string | null = null;
                if (p.place) { const f = c.read.select<{ id: string } | { refuse: never }>('place', 'find', p.place, 'payload.place'); if ('refuse' in f) return f; place = f.id; }
                let id = existing?.id;
                if (!id) { const base = slug(`${w.name.split(' ')[0]}-${what}`); id = base; for (let i = 2; c.state.habits[id]; i++) id = `${base}-${i}`; }
                const days = p.days?.length ? [...new Set(p.days.map(Number).filter(d => d >= 1 && d <= 7))].sort() : [];
                const h: Habit = {
                    id, who: w.id, what, perWeek: p.perWeek != null ? Math.max(0, Math.min(21, Math.trunc(p.perWeek) || 0)) : null, when: (p.when ?? '').slice(0, 80), place, private: !!p.private,
                    ...(days.length ? { days } : {}),
                    ...(p.hours && Number.isFinite(p.hours.from) && Number.isFinite(p.hours.to) ? { hours: { from: Math.max(0, Math.min(24, p.hours.from)), to: Math.max(0, Math.min(24, p.hours.to)) } } : {}),
                };
                return { events: [{ type: 'habit.set', data: h }] };
            },
        },
        'habit.done': {
            summary: 'Someone did their habit now (once an hour at most).',
            schema: 1, payload: z.strictObject({ habit: z.string().min(1).max(200) }), permissions: ['owner', 'player', 'system', 'model'],
            plan: (c: Ctx, p: { habit: string }) => {
                const h = find(c.state, p.habit);
                if (!h) return no('payload.habit', `Unknown habit "${p.habit}"`, 'not_found');
                const now = nowOf(c.read);
                if ((c.state.log[h.id] ?? []).some(at => Math.abs(toMs(at) - toMs(now)) < 3_600_000)) return no('payload.habit', 'Already counted within the hour');
                return { events: [{ type: 'habit.logged', data: { id: h.id, at: [now] } }] };
            },
        },
        'habit.count': {
            summary: 'A skilled job counts toward the doer\'s habits it names, unless counted within the hour (the engine, after a try).',
            schema: 1, payload: z.strictObject({ who: z.string().min(1), words: z.array(z.string().max(60)).min(1).max(6) }), permissions: ['system'],
            plan: (c: Ctx, p: { who: string; words: string[] }) => {
                const want = p.words.map(x => x.toLowerCase()), now = nowOf(c.read);
                const h = Object.values(c.state.habits).find(x => x.who === p.who && want.includes(x.what.toLowerCase()));
                if (!h || (c.state.log[h.id] ?? []).some(at => Math.abs(toMs(at) - toMs(now)) < 3_600_000)) return {};
                return { events: [{ type: 'habit.logged', data: { id: h.id, at: [now] } }] };
            },
        },
        'habit.skip': {
            summary: 'A time skip passed (the engine, when the clock moves an hour or more): habits whose hours fell inside it, on their days, happened.',
            schema: 1, payload: z.strictObject({ from: z.string().regex(STAMP), to: z.string().regex(STAMP), away: z.boolean() }), permissions: ['system'],
            plan: (c: Ctx, p: { from: string; to: string; away: boolean }) => {
                const r = c.read, me = r.has('scene') ? r.select<string | null>('scene', 'player') : null, meAt = me ? r.select<string | null>('place', 'placeOf', me) : null;
                const events: Array<{ type: string; data: unknown }> = [];
                for (const h of Object.values(c.state.habits)) {
                    if (!h.days?.length || !h.hours || h.hours.from >= h.hours.to || !r.select<boolean>('actor', 'exists', h.who)) continue;
                    if (p.away) { const at = r.select<string | null>('place', 'placeOf', h.who); if (h.who === me || (meAt && at === meAt)) continue; }
                    const log = [...(c.state.log[h.id] ?? [])], add: string[] = [];
                    for (let d = toMs(`${p.from.slice(0, 10)}T00:00:00`); d <= toMs(p.to); d += 86_400_000) {
                        const day = fromMs(d).slice(0, 10);
                        const start = `${day}T${two(Math.floor(h.hours.from))}:${two(Math.round((h.hours.from % 1) * 60))}:00`;
                        const end = toMs(`${day}T00:00:00`) + h.hours.to * 3_600_000;
                        if (toMs(start) < toMs(p.from) || end > toMs(p.to) || !h.days.includes(isoDay(start))) continue;
                        if (log.some(at => at.slice(0, 10) === day)) continue;
                        if (h.perWeek != null && countIn(log, start) >= h.perWeek) continue;
                        log.push(start); add.push(start);
                    }
                    if (add.length) events.push({ type: 'habit.logged', data: { id: h.id, at: add } });
                }
                return { events };
            },
        },
    },
    events: {
        'habit.set': { summary: 'A habit is as given.', data: Habit, reduce: (s, d: Habit) => ({ ...s, habits: { ...s.habits, [d.id]: d } }), affected: (d: Habit) => [d.who] },
        'habit.removed': {
            summary: 'A habit was taken out.', data: z.strictObject({ id: z.string() }),
            reduce: (s, d: { id: string }) => { const habits = { ...s.habits }, log = { ...s.log }; delete habits[d.id]; delete log[d.id]; return { habits, log }; },
        },
        'habit.logged': {
            summary: 'A habit was done at these times.', data: z.strictObject({ id: z.string(), at: z.array(z.string().regex(STAMP)).min(1) }),
            reduce: (s, d: { id: string; at: string[] }) => ({ ...s, log: { ...s.log, [d.id]: [...(s.log[d.id] ?? []), ...d.at].sort().slice(-LOG_MAX) } }),
        },
    },
    selectors: {
        state: s => s,
        all: s => Object.values(s.habits),
        /** Times done in the week of t. */
        count: (s, id: string, t: string) => countIn(s.log[id] ?? [], t),
    },
    hooks: [
        { on: 'skill.tried', summary: 'A skilled job counts toward the habits it names.', react: (c, d: { task: string; who: string }) => {
            const words = d.who !== 'shop' && c.read.has('skill') ? c.read.select<{ habit?: string[] } | null>('skill', 'task', d.task)?.habit : undefined;
            return words?.length ? [op('habit.count', { who: d.who, words })] : [];
        } },
        { on: 'clock.advanced', summary: 'A time skip is ordinary life.', react: (c, d: { minutes: number }): Operation[] => {
            if (d.minutes < 60 || !Object.keys(c.read.select<State>('habit', 'state').habits).length) return [];
            const to = nowOf(c.read);
            return [op('habit.skip', { from: addMinutes(to, -d.minutes), to, away: d.minutes < 720 })];
        } },
        { on: 'clock.set', summary: 'A time skip is ordinary life.', react: (c, d: { minute: number; from: number }): Operation[] => {
            const mins = d.minute - d.from;
            if (mins < 60 || !Object.keys(c.read.select<State>('habit', 'state').habits).length) return [];
            return [op('habit.skip', { from: addMinutes(c.read.select<string>('clock', 'start'), d.from), to: nowOf(c.read), away: mins < 720 })];
        } },
    ],
    invariants: (s, read) => Object.values(s.habits).filter(h => !read.select<boolean>('actor', 'exists', h.who)).map(h => `habit ${h.id} of unknown actor ${h.who}`),
    modelView: s => ({ habits: Object.values(s.habits).filter(h => !h.private).map(h => ({ id: h.id, who: h.who, what: h.what })) }), modelFields: ['habits'],
    examples: (() => {
        const robin = [op('actor.create', { name: 'Robin' })];
        const run = op('habit.set', { who: 'Robin', what: 'run', perWeek: 3, days: [1, 3, 5], hours: { from: 7, to: 8 } });
        return [
            { name: 'Robin runs three mornings a week', setup: robin, ops: [run], expect: 'ok' as const },
            { name: 'not the story\'s to set', role: 'model' as const, setup: robin, ops: [run], expect: 'forbidden' as const },
            { name: 'Robin went running', role: 'model' as const, setup: [...robin, run], ops: [op('habit.done', { habit: 'robin-run' })], expect: 'ok' as const },
            { name: 'counted once an hour', setup: [...robin, run, op('habit.done', { habit: 'robin-run' })], ops: [op('habit.done', { habit: 'robin-run' })], expect: 'refused' as const },
            { name: 'only the engine counts a job', ops: [op('habit.count', { who: 'x1', words: ['run'] })], expect: 'forbidden' as const },
            { name: 'only the engine skips time', ops: [op('habit.skip', { from: '2026-01-01T09:00:00', to: '2026-01-02T09:00:00', away: false })], expect: 'forbidden' as const },
        ];
    })(),
};
