// Notes 1.0.0 (P06.4, legacy notes.set): the player's own notes for this story (at most 4000 characters), kept with it
// and never sent to the story. Follows Continuum Next 0.99.160 (src/state/ops.js notes.set).
import { z } from 'zod';
import type { ModuleDef } from '@cn2/core';
import { op } from './shared.ts';

const State = z.strictObject({ text: z.string().max(4000) });
type State = z.infer<typeof State>;

export const notes: ModuleDef<State> = {
    id: 'notes', version: '1.0.0', engine: '^1.0.0',
    summary: 'The player\'s own notes for this story.',
    state: State, initial: { text: '' },
    commands: {
        'notes.set': {
            summary: 'The notes, as given (longer than 4000 characters is cut; "" clears them).',
            schema: 1, payload: z.strictObject({ text: z.string().max(100_000) }), permissions: ['owner', 'player', 'system'],
            plan: (c, p: { text: string }) => ({ events: [{ type: 'notes.changed', data: { text: p.text.trim().slice(0, 4000) } }] }),
        },
    },
    events: {
        'notes.changed': { summary: 'The notes are now as given.', data: State, reduce: (_s, d: State) => ({ text: d.text }) },
    },
    selectors: { text: s => s.text },
    modelView: () => ({}), modelFields: [],
    examples: [
        { name: 'a note to self', ops: [op('notes.set', { text: 'Ask about the key on Friday.' })], expect: 'ok' },
        { name: 'not the story\'s to write', role: 'model', ops: [op('notes.set', { text: 'x' })], expect: 'forbidden' },
    ],
};
