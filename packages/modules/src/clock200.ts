// Clock 2.0.0 (P06.2, legacy clock.advance, clock.set, clock.pause): the story's date and time. It is kept as the
// moment the story began and whole minutes since, so modules that count minutes (clothing) keep counting them; the
// date is what calendars, plans and replies read. Follows Continuum Next 0.99.160 (src/state/ops.js), except that the
// clock never goes back before the story began, and time cannot stand still (advancing nought minutes is refused).
// A model moves time at most a day at once, and not while the clock is paused.
import { z } from 'zod';
import type { ModuleDef, PlanCtx } from '@cn2/core';
import { Text, no, op } from './shared.ts';
import { STAMP, addMinutes, clockTarget, diffMinutes, isTime } from './when.ts';

export const STORY_START = '2026-01-01T09:00:00';
const MODEL_LIMIT = 24 * 60;
const State = z.strictObject({ start: z.string().regex(STAMP).refine(isTime), minute: z.number().int().min(0), paused: z.boolean() });
type State = z.infer<typeof State>;
type Ctx = PlanCtx<State>;
const nowOf = (s: State) => addMinutes(s.start, s.minute);

export const clock200: ModuleDef<State> = {
    id: 'clock', version: '2.0.0', engine: '^1.0.0',
    summary: 'The story\'s date and time. Time moves forward by a command; a model moves it at most a day at once, and not while it is paused.',
    state: State, initial: { start: STORY_START, minute: 0, paused: false },
    commands: {
        'clock.advance': {
            summary: 'Move the clock forward by a number of minutes (1 to 527 040, a leap year; a model at most 1 440, a day).',
            schema: 1, payload: z.strictObject({ minutes: z.number().int().min(1).max(527_040) }),
            permissions: ['owner', 'player', 'system', 'model'],
            plan: (c: Ctx, p: { minutes: number }) => {
                if (c.role === 'model' && p.minutes > MODEL_LIMIT) return no('payload.minutes', `an advance of ${p.minutes} min is more than the ${MODEL_LIMIT} min a model may move the clock at once`);
                if (c.role === 'model' && c.state.paused) return no('payload', 'the clock is paused');
                return { events: [{ type: 'clock.advanced', data: { minutes: p.minutes } }] };
            },
        },
        'clock.set': {
            summary: 'Set the clock to a time ("2026-10-05T09:15", "2026-10-05 09:15") or a time of day ("15:00", "3 PM": the next time the clock reaches it). A model only moves it forward, at most a day, and not while it is paused.',
            schema: 1, payload: z.strictObject({ at: z.string().trim().min(1).max(40) }),
            permissions: ['owner', 'player', 'system', 'model'],
            plan: (c: Ctx, p: { at: string }) => {
                const now = nowOf(c.state);
                const t = clockTarget(now, p.at);
                if (!t) return no('payload.at', 'at must be a time like 2026-10-05T09:15 or a time of day like 15:00', 'invalid');
                const d = diffMinutes(now, t);
                if (c.role === 'model') {
                    if (d < 0) return no('payload.at', 'a model cannot move the clock backward');
                    if (d > MODEL_LIMIT) return no('payload.at', `a jump of ${Math.round(d)} min is more than a model may make`);
                    if (c.state.paused) return no('payload', 'the clock is paused');
                }
                const minute = diffMinutes(c.state.start, t);
                if (minute < 0) return no('payload.at', `the story begins at ${c.state.start}`);
                return { events: [{ type: 'clock.set', data: { minute: Math.round(minute), from: c.state.minute } }] };
            },
        },
        'clock.pause': {
            summary: 'Pause the clock (a model then cannot move it) or let it run. By hand or by the campaign.',
            schema: 1, payload: z.strictObject({ paused: z.boolean() }), permissions: ['owner', 'system'],
            plan: (_c: Ctx, p: { paused: boolean }) => ({ events: [{ type: 'clock.paused', data: { paused: p.paused } }] }),
        },
        'clock.begin': {
            summary: 'Say when the story begins (before anything has happened: the clock still at its first minute).',
            schema: 1, payload: z.strictObject({ at: Text(40).min(1) }), permissions: ['owner', 'system'],
            plan: (c: Ctx, p: { at: string }) => {
                const t = clockTarget(c.state.start, p.at);
                if (!t || !/^\d{4}/.test(p.at)) return no('payload.at', 'at must be a date and time like 2026-10-05T09:15', 'invalid');
                if (c.state.minute !== 0) return no('payload.at', 'the story has begun; set the clock instead');
                return { events: [{ type: 'clock.began', data: { at: t } }] };
            },
        },
    },
    events: {
        'clock.advanced': { summary: 'The clock moved forward.', data: z.strictObject({ minutes: z.number().int().min(1) }), reduce: (s, d: { minutes: number }) => ({ ...s, minute: s.minute + d.minutes }) },
        'clock.set': { summary: 'The clock was set to this many minutes after the story began (from: where it was).', data: z.strictObject({ minute: z.number().int().min(0), from: z.number().int().min(0) }), reduce: (s, d: { minute: number }) => ({ ...s, minute: d.minute }) },
        'clock.paused': { summary: 'The clock was paused or let run.', data: z.strictObject({ paused: z.boolean() }), reduce: (s, d: { paused: boolean }) => ({ ...s, paused: d.paused }) },
        'clock.began': { summary: 'The story begins at this time.', data: z.strictObject({ at: z.string().regex(STAMP) }), reduce: (s, d: { at: string }) => ({ ...s, start: d.at }) },
    },
    selectors: {
        /** Minutes since the story began. */
        now: s => s.minute,
        /** The date and time now. */
        at: s => nowOf(s),
        start: s => s.start,
        paused: s => s.paused,
        /** The date and time of a minute of the story. */
        timeOf: (s, minute: number) => addMinutes(s.start, minute),
        /** Minutes from now until a time (negative when it is past). */
        until: (s, t: string) => diffMinutes(nowOf(s), t),
    },
    modelView: s => ({ now: nowOf(s), paused: s.paused }), modelFields: ['now', 'paused'],
    migration: {
        summary: 'Up: the story began on 1 January 2026 at 9 AM (as Continuum Next\'s stories did) and the clock runs. Down: only the minutes are kept.',
        up: (prev: unknown) => ({ start: STORY_START, minute: (prev as { minute: number }).minute, paused: false }),
        down: (cur: unknown) => ({ minute: (cur as State).minute }),
    },
    examples: [
        { name: 'half an hour passes', ops: [op('clock.advance', { minutes: 30 })], expect: 'ok' },
        { name: 'time cannot stand still', ops: [op('clock.advance', { minutes: 0 })], expect: 'invalid' },
        { name: 'a model moves time at most a day at once', role: 'model', ops: [op('clock.advance', { minutes: 1500 })], expect: 'refused' },
        { name: 'a model cannot move a paused clock', role: 'model', setup: [op('clock.pause', { paused: true })], ops: [op('clock.advance', { minutes: 5 })], expect: 'refused' },
        { name: 'later that day, by the time of day', ops: [op('clock.set', { at: '6:30 PM' })], expect: 'ok' },
        { name: 'a model cannot turn the clock back', role: 'model', setup: [op('clock.advance', { minutes: 120 })], ops: [op('clock.set', { at: '2026-01-01T10:00' })], expect: 'refused' },
        { name: 'not before the story began', ops: [op('clock.set', { at: '2025-12-31T23:00' })], expect: 'refused' },
        { name: 'February has no 30th', ops: [op('clock.set', { at: '2026-02-30T09:00' })], expect: 'invalid' },
        { name: 'only by hand or the campaign: pause', role: 'model', ops: [op('clock.pause', { paused: true })], expect: 'forbidden' },
        { name: 'a story that begins on a Friday evening', ops: [op('clock.begin', { at: '2026-10-02T19:00' })], expect: 'ok' },
        { name: 'once begun, the beginning stays', setup: [op('clock.advance', { minutes: 5 })], ops: [op('clock.begin', { at: '2026-10-02T19:00' })], expect: 'refused' },
        { name: 'an explicit null is refused', ops: [op('clock.advance', { minutes: null })], expect: 'null' },
        { name: 'viewers cannot move time', role: 'viewer', ops: [op('clock.advance', { minutes: 5 })], expect: 'forbidden' },
    ],
};
