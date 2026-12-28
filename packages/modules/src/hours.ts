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
import { addMinutes, toMs } from './when.ts';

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
