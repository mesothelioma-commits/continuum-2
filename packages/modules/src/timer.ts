// Timer 1.0.0 (P06.2, legacy timer.start, timer.stop): kitchen timers (the oven, the laundry, a face mask). A timer runs
// until its time, is then done, and is left too long once it has been done longer than it may wait (overAfter). Starting
// a timer for something already timed starts it again; at most twelve run at once (the oldest goes). Follows Continuum
// Next 0.99.160 (src/state/gear.js timerDef, startTimer, timer.stop, timerLines).
import { z } from 'zod';
import type { ModuleDef, PlanCtx } from '@cn2/core';
import { Ref, Text, no, op, same } from './shared.ts';
import { STAMP, addMinutes, diffMinutes } from './when.ts';

const MAX = 12;
const Timer = z.strictObject({
    what: z.string().min(1).max(60), minutes: z.number().int().min(1).max(20_160), overAfter: z.number().int().min(0).max(1440).optional(),
    done: z.string().max(120), over: z.string().max(120), who: z.string().nullable(), from: z.string().regex(STAMP), until: z.string().regex(STAMP),
});
type Timer = z.infer<typeof Timer>;
const State = z.strictObject({ timers: z.array(Timer).max(MAX) });
type State = z.infer<typeof State>;
type Ctx = PlanCtx<State>;
type Found = { id: string } | { refuse: never };

/** running, done, or over (left too long); left: minutes until it is done (negative: done that long ago). */
export function timerState(t: Timer, now: string): { status: 'running' | 'done' | 'over'; left: number } {
    const left = diffMinutes(now, t.until);
    return { status: left > 0 ? 'running' : t.overAfter !== undefined && -left > t.overAfter ? 'over' : 'done', left };
}

export const timer: ModuleDef<State> = {
    id: 'timer', version: '1.0.0', engine: '^1.0.0',
    summary: 'Kitchen timers: running, done, or left too long.',
    requires: { clock: '^2.0.0' }, optional: { actor: '^1.0.0' },
    state: State, initial: { timers: [] },
    commands: {
        'timer.start': {
            summary: 'Start a timer: what (the lasagna), minutes, how long it may wait once done (overAfter), what done and left-too-long mean, and whose it is.',
            schema: 1,
            payload: z.strictObject({ what: Text(60).min(1), minutes: z.number().int().min(1).max(20_160), overAfter: z.number().int().min(0).max(1440).optional(), done: Text(120).optional(), over: Text(120).optional(), who: Ref.optional() }),
            permissions: ['owner', 'player', 'system', 'model'],
            plan: (c: Ctx, p: { what: string; minutes: number; overAfter?: number; done?: string; over?: string; who?: string }) => {
                let who: string | null = null;
                if (p.who) {
                    if (!c.read.has('actor')) return no('payload.who', 'this story has no people');
                    const f = c.read.select<Found>('actor', 'find', p.who, 'payload.who');
                    if ('refuse' in f) return f;
                    who = f.id;
                }
                const from = c.read.select<string>('clock', 'at');
                const t: Timer = { what: p.what, minutes: p.minutes, ...(p.overAfter !== undefined ? { overAfter: p.overAfter } : {}), done: p.done ?? '', over: p.over ?? '', who, from, until: addMinutes(from, p.minutes) };
                return { events: [{ type: 'timer.started', data: t }] };
            },
        },
        'timer.stop': {
            summary: 'Take a timer away: what it was for (the whole name, or a part of it longer than two letters).',
            schema: 1, payload: z.strictObject({ what: Text(60).min(1) }), permissions: ['owner', 'player', 'system', 'model'],
            plan: (c: Ctx, p: { what: string }) => {
                const w = p.what.toLowerCase();
                const t = c.state.timers.find(x => same(x.what, w)) ?? (w.length > 2 ? c.state.timers.find(x => x.what.toLowerCase().includes(w)) : undefined);
                if (!t) return no('payload.what', `no timer "${p.what}"${c.state.timers.length ? ` (running: ${c.state.timers.map(x => x.what).join(', ')})` : ''}`, 'not_found');
                return { events: [{ type: 'timer.stopped', data: { what: t.what } }] };
            },
        },
    },
    events: {
        'timer.started': {
            summary: 'A timer started (again, if one was running for the same thing).', data: Timer,
            reduce: (s, d: Timer) => ({ timers: [...s.timers.filter(x => !same(x.what, d.what)), d].slice(-MAX) }),
        },
        'timer.stopped': { summary: 'A timer was taken away.', data: z.strictObject({ what: z.string() }), reduce: (s, d: { what: string }) => ({ timers: s.timers.filter(x => x.what !== d.what) }) },
    },
    selectors: {
        all: s => s.timers,
        /** Each timer with its state at `now`. */
        at: (s, now: string) => s.timers.map(t => ({ ...t, ...timerState(t, now) })),
    },
    modelView: s => s.timers.map(t => ({ what: t.what, until: t.until })), modelFields: ['what', 'until'],
    examples: [
        { name: 'lasagna for forty minutes', ops: [op('timer.start', { what: 'lasagna', minutes: 40, overAfter: 15, done: 'bubbling and golden', over: 'burnt at the edges' })], expect: 'ok' },
        { name: 'a timer needs minutes', ops: [op('timer.start', { what: 'tea', minutes: 0 })], expect: 'invalid' },
        { name: 'taken out of the oven', setup: [op('timer.start', { what: 'lasagna', minutes: 40 })], ops: [op('timer.stop', { what: 'Lasagna' })], expect: 'ok' },
        { name: 'no such timer', ops: [op('timer.stop', { what: 'rice' })], expect: 'not_found' },
    ],
};
