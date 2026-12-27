// Clock: the story's time, in whole minutes since it began. Time moves only through a validated cause.
import { z } from 'zod';
import type { ModuleDef } from '@cn2/core';
import { op } from './shared.ts';

const State = z.strictObject({ minute: z.number().int().min(0) });
type State = z.infer<typeof State>;

export const clock: ModuleDef<State> = {
    id: 'clock', version: '1.0.0', engine: '^1.0.0',
    summary: 'Story time in whole minutes. Time only moves forward, and only by a command.',
    state: State, initial: { minute: 0 },
    commands: {
        'clock.advance': {
            summary: 'Move the clock forward by a number of minutes (1 to 525 600, one year).',
            schema: 1, payload: z.strictObject({ minutes: z.number().int().min(1).max(525_600) }),
            permissions: ['owner', 'player', 'system'],
            plan: (_c, p: { minutes: number }) => ({ events: [{ type: 'clock.advanced', data: { minutes: p.minutes } }] }),
        },
    },
    events: {
        'clock.advanced': {
            summary: 'The clock moved forward.',
            data: z.strictObject({ minutes: z.number().int().min(1) }),
            reduce: (s, d: { minutes: number }) => ({ minute: s.minute + d.minutes }),
        },
    },
    selectors: { now: s => s.minute },
    modelView: s => ({ minute: s.minute }), modelFields: ['minute'],
    examples: [
        { name: 'half an hour passes', ops: [op('clock.advance', { minutes: 30 })], expect: 'ok' },
        { name: 'time cannot stand still', ops: [op('clock.advance', { minutes: 0 })], expect: 'invalid' },
        { name: 'time cannot run backwards', ops: [op('clock.advance', { minutes: -5 })], expect: 'invalid' },
        { name: 'an explicit null is refused', ops: [op('clock.advance', { minutes: null })], expect: 'null' },
        { name: 'viewers cannot move time', role: 'viewer', ops: [op('clock.advance', { minutes: 5 })], expect: 'forbidden' },
    ],
};
