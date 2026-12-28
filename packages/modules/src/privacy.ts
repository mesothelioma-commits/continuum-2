// Privacy 1.0.0 (P06.2, legacy privacy.set): what of someone may be shown or recorded (their face, their tattoos, their
// voice): yes, no, or not decided (and then nobody decides it for them). Set by the campaign, by hand, or by a model
// when someone in the story states it, which needs who decided it and how (because). Follows Continuum Next 0.99.160
// (src/state/media.js privacy.set); camera framing reads it when media is rebuilt (P06.4).
import { z } from 'zod';
import type { ModuleDef, PlanCtx } from '@cn2/core';
import { Ref, Text, findPerson, no, op } from './shared.ts';

export const SHOW = ['yes', 'no', 'undecided'] as const;
const PARTS = ['face', 'tattoos', 'voice'] as const;
type Part = (typeof PARTS)[number];
const Rule = z.strictObject({ face: z.enum(SHOW).optional(), tattoos: z.enum(SHOW).optional(), voice: z.enum(SHOW).optional() });
type Rule = z.infer<typeof Rule>;
const State = z.strictObject({ rules: z.record(z.string(), Rule) });
type State = z.infer<typeof State>;
type Ctx = PlanCtx<State>;
const Show = z.union([z.enum(SHOW), z.literal('')]);

export const privacy: ModuleDef<State> = {
    id: 'privacy', version: '1.0.0', engine: '^1.0.0',
    summary: 'What of someone may be shown or recorded: face, tattoos, voice (yes, no, not decided).',
    requires: { actor: '^1.0.0' },
    state: State, initial: { rules: {} },
    commands: {
        'privacy.set': {
            summary: 'Whether someone\'s face, tattoos or voice may be shown or recorded: yes, no, undecided ("" forgets it). A model says who decided it and how (because).',
            schema: 1, payload: z.strictObject({ who: Ref, face: Show.optional(), tattoos: Show.optional(), voice: Show.optional(), because: Text(300).optional() }),
            permissions: ['owner', 'player', 'system', 'model'],
            plan: (c: Ctx, p: { who: string; face?: string; tattoos?: string; voice?: string; because?: string }) => {
                const w = findPerson(c.read, p.who, 'payload.who');
                if ('refuse' in w) return w;
                if (c.role === 'model' && !p.because) return no('payload.because', 'say who decided it and how ("because")');
                const rule: Rule = { ...c.state.rules[w.id] };
                for (const k of PARTS) {
                    const v = p[k as Part];
                    if (v === undefined) continue;
                    if (v === '') delete rule[k]; else rule[k] = v as Rule[Part];
                }
                return { events: [{ type: 'privacy.set', data: { who: w.id, rule, ...(p.because ? { because: p.because } : {}) } }] };
            },
        },
    },
    events: {
        'privacy.set': {
            summary: 'What of someone may be shown, and why it was decided.', data: z.strictObject({ who: z.string(), rule: Rule, because: z.string().optional() }),
            reduce: (s, d: { who: string; rule: Rule }) => ({ rules: { ...s.rules, [d.who]: d.rule } }),
            affected: (d: { who: string }) => [d.who],
        },
    },
    selectors: {
        of: (s, who: string) => s.rules[who] ?? {},
        all: s => s.rules,
    },
    modelView: s => s.rules, modelFields: ['face', 'tattoos', 'voice'],
    examples: [
        { name: 'no face on camera', setup: [op('actor.create', { name: 'Robin' })], ops: [op('privacy.set', { who: 'Robin', face: 'no', voice: 'yes' })], expect: 'ok' },
        { name: 'a model says why', role: 'model', setup: [op('actor.create', { name: 'Robin' })], ops: [op('privacy.set', { who: 'Robin', tattoos: 'no' })], expect: 'refused' },
        { name: 'not a choice', setup: [op('actor.create', { name: 'Robin' })], ops: [op('privacy.set', { who: 'Robin', face: 'maybe' })], expect: 'invalid' },
        { name: 'nobody by that name', ops: [op('privacy.set', { who: 'Nobody', face: 'no' })], expect: 'not_found' },
    ],
};
