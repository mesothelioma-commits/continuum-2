// Hours 1.0.0 (P06.4, legacy place.add and place.set hours, life.js openStatus): when a place is open. Opening hours
// are written as people write them: "07:00–17:00", "07–17", "09–17 weekdays", "10–14 weekends", "16–01" (past
// midnight), "mon-fri 9-17; sat 10-14", "24h", "closed" or "private" (not open to the public). Hours that cannot be
// read are refused, with examples. Whether a place is open, and when that next changes ("open now, closes 5:00 PM",
// "closed now, opens 9:00 AM tomorrow"), is read from the story's clock. A place's hours go with the place. Short
// closures (a renovation, the city's weekly life) come with city 1.1.0 (follow-ups). Follows Continuum Next 0.99.160
// (src/state/life.js parseHours, openStatus, isOpenAt; src/state/ops.js checkHours), where hours were a field of
// place.add and place.set.
import { z } from 'zod';
import type { ModuleDef, PlanCtx, Operation } from '@cn2/core';
import { Ref, no, op } from './shared.ts';
import { STAMP, addMinutes, stamp, toMs } from './when.ts';

const State = z.strictObject({ hours: z.record(z.string(), z.string().min(1).max(80)) });
type State = z.infer<typeof State>;
type Ctx = PlanCtx<State>;

const DAY = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
const DAY_NAME = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const ALL = [0, 1, 2, 3, 4, 5, 6];
const weekday = (t: string) => new Date(toMs(t)).getUTCDay();
const minuteOfDay = (t: string) => { const d = new Date(toMs(t)); return d.getUTCHours() * 60 + d.getUTCMinutes(); };
const clockText = (h: number, m: number) => `${h % 12 || 12}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
const fmtMin = (m: number) => clockText(Math.floor(m / 60) % 24, m % 60);

function dayList(txt: string) {
    const t = txt.toLowerCase();
    if (/weekdays?/.test(t)) return [1, 2, 3, 4, 5];
    if (/weekends?/.test(t)) return [0, 6];
    if (/daily|every day/.test(t)) return ALL;
    const range = t.match(/\b(sun|mon|tue|wed|thu|fri|sat)\w*\s*[-–]\s*(sun|mon|tue|wed|thu|fri|sat)\w*/);
    if (range) {
        const a = DAY.indexOf(range[1]!), b = DAY.indexOf(range[2]!);
        const out: number[] = [];
        for (let i = a; ; i = (i + 1) % 7) { out.push(i); if (i === b) break; }
        return out;
    }
    const single = [...t.matchAll(/\b(sun|mon|tue|wed|thu|fri|sat)\w*/g)].map(m => DAY.indexOf(m[1]!));
    return single.length ? single : ALL;
}
type Hours = { kind: 'private' | 'closed' | 'always' } | { kind: 'ranges'; ranges: Array<{ days: number[]; from: number; to: number }> };
/** Hours as written, read; null when they cannot be read. */
export function parseHours(spec: string): Hours | null {
    const raw = spec.trim();
    if (/private/i.test(raw)) return { kind: 'private' };
    if (/^closed$/i.test(raw)) return { kind: 'closed' };
    if (/24\s*h|24 hours|always/i.test(raw)) return { kind: 'always' };
    const ranges: Array<{ days: number[]; from: number; to: number }> = [];
    for (const part of raw.split(/[;,]/)) {
        const m = part.match(/(\d{1,2})(?::(\d{2}))?\s*[-–—]\s*(\d{1,2})(?::(\d{2}))?/);
        if (!m) continue;
        const from = +m[1]! * 60 + +(m[2] ?? 0), to = +m[3]! * 60 + +(m[4] ?? 0);
        if (from > 24 * 60 || to > 24 * 60) continue;
        ranges.push({ days: dayList(part), from, to: to === 0 ? 24 * 60 : to });
    }
    return ranges.length ? { kind: 'ranges', ranges } : null;
}
function openAt(h: Hours, t: string) {
    if (h.kind === 'always') return true;
    if (h.kind !== 'ranges') return false;
    const d = weekday(t), m = minuteOfDay(t), prev = (d + 6) % 7;
    return h.ranges.some(r => (r.to > r.from ? r.days.includes(d) && m >= r.from && m < r.to : (r.days.includes(d) && m >= r.from) || (r.days.includes(prev) && m < r.to)));
}
/** {open, text} for a place with hours at t, or null when it has none (open: null when private). */
function status(spec: string | undefined, t: string): { open: boolean | null; text: string } | null {
    if (!spec) return null;
    const h = parseHours(spec);
    if (!h) return null;
    if (h.kind === 'private') return { open: null, text: 'private (not open to the public)' };
    if (h.kind === 'always') return { open: true, text: 'open 24 hours' };
    if (h.kind === 'closed') return { open: false, text: 'closed' };
    const open = openAt(h, t);
    for (let i = 15; i <= 7 * 24 * 60; i += 15) {
        const u = addMinutes(t, i);
        if (openAt(h, u) !== open) {
            const when = fmtMin(minuteOfDay(u));
            const day = i + minuteOfDay(t) >= 24 * 60 ? (weekday(u) === (weekday(t) + 1) % 7 ? ' tomorrow' : ` ${DAY_NAME[weekday(u)]}`) : '';
            return { open, text: open ? `open now, closes ${when}${day}` : `closed now, opens ${when}${day}` };
        }
    }
    return { open, text: open ? 'open' : 'closed this week' };
}

export const hours: ModuleDef<State> = {
    id: 'hours', version: '1.0.0', engine: '^1.0.0',
    summary: 'When a place is open: opening hours as people write them, and whether it is open now and when that changes.',
    requires: { place: '^1.2.0' },
    state: State, initial: { hours: {} },
    commands: {
        'hours.set': {
            summary: 'A place\'s opening hours ("07:00–17:00", "09–17 weekdays", "16–01", "mon-fri 9-17; sat 10-14", "24h", "closed", "private"); "" takes them away.',
            schema: 1, payload: z.strictObject({ place: Ref, hours: z.string().max(4000) }), permissions: ['owner', 'player', 'system', 'model'],
            plan: (c: Ctx, p: { place: string; hours: string }) => {
                const f = c.read.select<{ id: string } | { refuse: import('@cn2/core').Refusal }>('place', 'find', p.place, 'payload.place');
                if ('refuse' in f) return f;
                if (p.hours === '') return c.state.hours[f.id] ? { events: [{ type: 'hours.cleared', data: { place: f.id } }] } : {};
                if (!parseHours(p.hours)) return no('payload.hours', `Cannot read opening hours "${p.hours.trim()}" (try "07:00–17:00", "09–17 weekdays", "16–01", "24h" or "Private")`);
                return { events: [{ type: 'hours.set', data: { place: f.id, hours: p.hours.slice(0, 80) } }] };
            },
        },
        'hours.drop': {
            summary: 'A place that is gone takes its hours with it (the engine, when a place is removed).',
            schema: 1, payload: z.strictObject({ place: z.string().min(1) }), permissions: ['system'],
            plan: (c: Ctx, p: { place: string }) => (c.state.hours[p.place] ? { events: [{ type: 'hours.cleared', data: { place: p.place } }] } : {}),
        },
    },
    events: {
        'hours.set': { summary: 'A place\'s opening hours are as given.', data: z.strictObject({ place: z.string(), hours: z.string().min(1).max(80) }), reduce: (s, d: { place: string; hours: string }) => ({ ...s, hours: { ...s.hours, [d.place]: d.hours } }) },
        'hours.cleared': { summary: 'A place has no opening hours.', data: z.strictObject({ place: z.string() }), reduce: (s, d: { place: string }) => { const h = { ...s.hours }; delete h[d.place]; return { ...s, hours: h }; } },
    },
    selectors: {
        all: s => s.hours,
        of: (s, place: string) => s.hours[place] ?? null,
        /** {open, text} at t, or null when the place has no hours (open: null when private). */
        status: (s, place: string, t: string) => status(s.hours[place], t),
    },
    hooks: [{ on: 'place.removed', summary: 'Hours go with their place.', react: (c, d: { id: string }): Operation[] => (c.read.select<string | null>('hours', 'of', d.id) ? [op('hours.drop', { place: d.id })] : []) }],
    invariants: (s, read) => Object.keys(s.hours).filter(k => !read.select<boolean>('place', 'exists', k)).map(k => `hours for unknown place ${k}`),
    modelView: () => ({}), modelFields: [],
    examples: [
        { name: 'the cafe opens on weekdays', setup: [op('place.create', { name: 'Cafe' }, 2)], ops: [op('hours.set', { place: 'Cafe', hours: '07:00–17:00 weekdays' })], expect: 'ok' },
        { name: 'hours that cannot be read', setup: [op('place.create', { name: 'Cafe' }, 2)], ops: [op('hours.set', { place: 'Cafe', hours: 'whenever' })], expect: 'refused' },
        { name: 'no such place', ops: [op('hours.set', { place: 'Moon', hours: '24h' })], expect: 'not_found' },
        { name: 'only the engine drops hours', ops: [op('hours.drop', { place: 'x1' })], expect: 'forbidden' },
    ],
};

// ---- 1.1.0 (P09.1): a place can be shut for a while whatever its hours say ----
// A closure has a start, an end (or none: until it opens again) and the reason a notice on the door would give, which
// everyone may read. A reason only some people know is not said here: it is a fact those people know (knowledge), so
// nothing that reads a place's opening can give it away. While a place is shut its status says so, also for a place with
// no hours. The city's weekly life shuts places for short renovations with one operation for all of them, and never over
// a closure the story made. Follows Continuum Next 0.99.160 (citylife.js closedNow, life.js openStatus), except that a
// closure may be open-ended, may be on a place without hours, and is an operation of its own.
const Closure = z.strictObject({ from: z.string().regex(STAMP), until: z.string().regex(STAMP).nullable(), why: z.string().max(120), by: z.enum(['story', 'city']) });
type Closure = z.infer<typeof Closure>;
const State110 = z.strictObject({ hours: State.shape.hours, closed: z.record(z.string(), Closure) });
type State110 = z.infer<typeof State110>;
type Ctx110 = PlanCtx<State110>;
const inForce = (x: Closure | undefined, t: string) => !!x && x.from <= t && (x.until === null || t < x.until);
const overBy = (x: Closure, t: string) => x.until !== null && x.until <= t;
const shutText = (x: Closure) => `closed${x.why ? ` for ${x.why}` : ''}${x.until ? ` until ${x.until.slice(0, 10)}` : ' until further notice'}`;
const base = hours as unknown as ModuleDef<State110>;
const findPlace = (c: Ctx110, ref: string) => c.read.select<{ id: string } | { refuse: import('@cn2/core').Refusal }>('place', 'find', ref, 'payload.place');

export const hours110: ModuleDef<State110> = {
    ...base, version: '1.1.0',
    summary: 'When a place is open: opening hours as people write them, closures for a while (or until it opens again), and whether it is open now and when that changes.',
    requires: { ...hours.requires, clock: '^2.0.0' },
    state: State110, initial: { hours: {}, closed: {} },
    commands: {
        ...base.commands,
        'hours.close': {
            summary: 'A place shuts, whatever its hours say: from (now if not said), until (a time; none: until it opens again) and why, as a notice on the door would say it. A reason only some people know is not said here: it is a fact they know.',
            schema: 1, payload: z.strictObject({ place: Ref, from: z.string().trim().min(1).max(40).optional(), until: z.string().trim().min(1).max(40).optional(), why: z.string().trim().max(120).optional() }), permissions: ['owner', 'player', 'system', 'model'],
            plan: (c: Ctx110, p: { place: string; from?: string; until?: string; why?: string }) => {
                const f = findPlace(c, p.place);
                if ('refuse' in f) return f;
                const now = c.read.select<string>('clock', 'at'), from = p.from ? stamp(p.from) : now, until = p.until ? stamp(p.until) : null;
                if (!from) return no('payload.from', 'from must be a time like 2026-10-05T09:15', 'invalid');
                if (p.until && !until) return no('payload.until', 'until must be a time like 2026-10-05T09:15', 'invalid');
                if (until && until <= from) return no('payload.until', 'until must be after from');
                return { events: [{ type: 'hours.shut', data: { closures: [{ place: f.id, closure: { from, until, why: p.why ?? '', by: 'story' } }] } }] };
            },
        },
        'hours.reopen': {
            summary: 'A place that was shut opens again now: its hours count again.',
            schema: 1, payload: z.strictObject({ place: Ref }), permissions: ['owner', 'player', 'system', 'model'],
            plan: (c: Ctx110, p: { place: string }) => {
                const f = findPlace(c, p.place);
                if ('refuse' in f) return f;
                const x = c.state.closed[f.id];
                return x && !overBy(x, c.read.select<string>('clock', 'at')) ? { events: [{ type: 'hours.reopened', data: { place: f.id } }] } : no('payload.place', 'it is not shut');
            },
        },
        'hours.closures': {
            summary: 'Places shut for a while in the city\'s own life (a renovation). A place the story has shut, or that is gone, is left as it is.',
            schema: 1, payload: z.strictObject({ list: z.array(z.strictObject({ place: z.string().min(1), from: z.string().regex(STAMP), until: z.string().regex(STAMP), why: z.string().max(120) })).min(1).max(20_000) }), permissions: ['system'],
            plan: (c: Ctx110, p: { list: Array<{ place: string; from: string; until: string; why: string }> }) => {
                const last = new Map<string, Closure>();
                for (const x of p.list) {
                    const was = last.get(x.place) ?? c.state.closed[x.place];
                    if (x.until <= x.from || !c.read.select<boolean>('place', 'exists', x.place) || (was?.by === 'story' && !overBy(was, x.from))) continue;
                    last.set(x.place, { from: x.from, until: x.until, why: x.why, by: 'city' });
                }
                return last.size ? { events: [{ type: 'hours.shut', data: { closures: [...last].map(([place, closure]) => ({ place, closure })) } }] } : {};
            },
        },
        'hours.drop': {
            ...base.commands['hours.drop']!,
            plan: (c: Ctx110, p: { place: string }) => ({ events: [...(c.state.hours[p.place] ? [{ type: 'hours.cleared', data: { place: p.place } }] : []), ...(c.state.closed[p.place] ? [{ type: 'hours.reopened', data: { place: p.place } }] : [])] }),
        },
    },
    events: {
        ...base.events,
        'hours.shut': {
            summary: 'Places are shut from a time, until a time or until they open again.', data: z.strictObject({ closures: z.array(z.strictObject({ place: z.string(), closure: Closure })).min(1) }),
            reduce: (s, d: { closures: Array<{ place: string; closure: Closure }> }) => ({ ...s, closed: { ...s.closed, ...Object.fromEntries(d.closures.map(x => [x.place, x.closure])) } }),
        },
        'hours.reopened': { summary: 'A place is no longer shut: its hours count again.', data: z.strictObject({ place: z.string() }), reduce: (s, d: { place: string }) => { const closed = { ...s.closed }; delete closed[d.place]; return { ...s, closed }; } },
    },
    selectors: {
        ...base.selectors,
        /** {open, text} at t: shut while a closure is in force, else by its hours; null when it has neither. */
        status: (s, place: string, t: string) => (inForce(s.closed[place], t) ? { open: false, text: shutText(s.closed[place]!) } : status(s.hours[place], t)),
        closures: s => s.closed,
        /** The closure in force at t, or null. */
        closedAt: (s, place: string, t: string) => (inForce(s.closed[place], t) ? s.closed[place]! : null),
        /** Only whether it is open at t (no words, no look ahead): true, false, or null when private or without hours. */
        openAt: (s, place: string, t: string) => {
            if (inForce(s.closed[place], t)) return false;
            const h = s.hours[place] ? parseHours(s.hours[place]) : null;
            return !h || h.kind === 'private' ? null : openAt(h, t);
        },
    },
    hooks: [{ on: 'place.removed', summary: 'Hours and closures go with their place.', react: (c, d: { id: string }): Operation[] => (c.read.select<string | null>('hours', 'of', d.id) || c.read.select<Record<string, Closure>>('hours', 'closures')[d.id] ? [op('hours.drop', { place: d.id })] : []) }],
    invariants: (s, read) => [...new Set([...Object.keys(s.hours), ...Object.keys(s.closed)])].filter(k => !read.select<boolean>('place', 'exists', k)).map(k => `hours for unknown place ${k}`),
    migration: {
        summary: 'Up from 1.0.0: the same hours, nothing shut. Down: the closures are dropped.',
        up: (prev: unknown) => ({ ...structuredClone(prev as State), closed: {} }),
        down: (cur: unknown) => ({ hours: structuredClone((cur as State110).hours) }),
    },
    examples: [
        ...hours.examples,
        { name: 'the workshop shuts for a week', role: 'model', setup: [op('place.create', { name: 'Workshop' }, 2)], ops: [op('hours.close', { place: 'Workshop', until: '2026-01-08T09:00', why: 'stocktaking' })], expect: 'ok' },
        { name: 'until it opens again', setup: [op('place.create', { name: 'Workshop' }, 2)], ops: [op('hours.close', { place: 'Workshop' })], expect: 'ok' },
        { name: 'it cannot end before it begins', setup: [op('place.create', { name: 'Workshop' }, 2)], ops: [op('hours.close', { place: 'Workshop', until: '2025-12-31T09:00' })], expect: 'refused' },
        { name: 'open again', setup: [op('place.create', { name: 'Workshop' }, 2), op('hours.close', { place: 'Workshop' })], ops: [op('hours.reopen', { place: 'Workshop' })], expect: 'ok' },
        { name: 'it was not shut', setup: [op('place.create', { name: 'Workshop' }, 2)], ops: [op('hours.reopen', { place: 'Workshop' })], expect: 'refused' },
        { name: 'only the city shuts many at once', ops: [op('hours.closures', { list: [{ place: 'x1', from: '2026-01-01T09:00:00', until: '2026-01-02T09:00:00', why: 'renovation' }] })], expect: 'forbidden' },
    ],
};
