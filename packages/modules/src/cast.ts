// Cast 1.0.0 (P10.2-6, UX02-15): which card or persona someone in the story was written from, and at which version. The
// card itself stays in its owner's library; what was taken from it is in the story like anything else, in the modules it
// belongs to, and goes its own way there. Kept here is only a fingerprint of each part as it was written, so a later
// version of the card can tell its own words from what the story made of them since. By hand, never by the story.
import { z } from 'zod';
import type { ModuleDef, PlanCtx } from '@cn2/core';
import { Ref, findNamed, no, op } from './shared.ts';
import { STAMP } from './when.ts';

/** The parts a card can have (packages/contracts CardBody), as they are named in the story. */
export const CARD_PARTS = ['name', 'age', 'gender', 'pronouns', 'looks', 'about', 'manner', 'phrases', 'never', 'examples', 'traits', 'values', 'belief'] as const;
export type CardPart = (typeof CARD_PARTS)[number];
/** A fingerprint of a part's words; not a secret, only shorter. */
export function castMark(text: string): string {
    let a = 2166136261, b = 5381;
    for (let i = 0; i < text.length; i++) { const c = text.charCodeAt(i); a = Math.imul(a ^ c, 16777619); b = (Math.imul(b, 33) + c) | 0; }
    return (a >>> 0).toString(16).padStart(8, '0') + (b >>> 0).toString(16).padStart(8, '0');
}

const Wrote = z.partialRecord(z.enum(CARD_PARTS), z.string().regex(/^[0-9a-f]{16}$/));
const Used = z.strictObject({ card: z.string(), version: z.number().int().min(1), title: z.string(), kind: z.enum(['card', 'persona']), wrote: Wrote, at: z.string().regex(STAMP).nullable() });
export type CastUsed = z.infer<typeof Used>;
const State = z.strictObject({ used: z.record(z.string(), Used) });
type State = z.infer<typeof State>;
type Ctx = PlanCtx<State>;
type UseIn = { who: string; card: string; version: number; title: string; kind: 'card' | 'persona'; wrote: CastUsed['wrote'] };
const HAND = ['owner', 'player', 'system'] as const;
const CARD = '00000000-0000-4000-8000-00000000ca4d';

export const cast: ModuleDef<State> = {
    id: 'cast', version: '1.0.0', engine: '^1.0.0',
    summary: 'Which card or persona someone was written from, and at which version.',
    requires: { actor: '^1.0.0' }, optional: { clock: '^2.0.0', scene: '^1.0.0' },
    state: State, initial: { used: {} },
    commands: {
        'cast.use': {
            summary: 'Someone was written from this version of a card or persona; wrote: a fingerprint of each part taken from it. Parts taken from the same card before and not named now keep theirs. A persona is for the player\'s character only, a card for anyone else.',
            schema: 1,
            payload: z.strictObject({ who: Ref, card: z.uuid(), version: z.number().int().min(1), title: z.string().trim().min(1).max(120), kind: z.enum(['card', 'persona']), wrote: Wrote }),
            permissions: [...HAND],
            plan: (c: Ctx, p: UseIn) => {
                const w = findNamed(c.read, p.who, 'payload.who');
                if ('refuse' in w) return w;
                const you = c.read.has('scene') ? c.read.select<string | null>('scene', 'player') : null;
                if (p.kind === 'persona' && you !== w.id) return no('payload.who', `A persona is for whom the player plays, not for ${w.name}`);
                if (p.kind === 'card' && you === w.id) return no('payload.who', `${w.name} is the player's: use a persona`);
                const was = c.state.used[w.id], used: CastUsed = { card: p.card, version: p.version, title: p.title, kind: p.kind, wrote: { ...(was?.card === p.card ? was.wrote : {}), ...p.wrote }, at: c.read.has('clock') ? c.read.select<string | null>('clock', 'at') : null };
                return { events: [{ type: 'cast.used', data: { who: w.id, used } }] };
            },
        },
        'cast.drop': {
            summary: 'Someone has nothing to do with their card any more. What is known of them stays as it is.',
            schema: 1, payload: z.strictObject({ who: z.string().min(1) }), permissions: [...HAND],
            plan: (c: Ctx, p: { who: string }) => {
                if (c.state.used[p.who]) return { events: [{ type: 'cast.used', data: { who: p.who, used: null } }] };
                const w = findNamed(c.read, p.who, 'payload.who');
                return 'refuse' in w ? w : c.state.used[w.id] ? { events: [{ type: 'cast.used', data: { who: w.id, used: null } }] } : {};
            },
        },
    },
    events: {
        'cast.used': {
            summary: 'The card someone was written from (null: none).', data: z.strictObject({ who: z.string(), used: Used.nullable() }),
            reduce: (s, d: { who: string; used: CastUsed | null }) => { const used = { ...s.used }; if (d.used) used[d.who] = d.used; else delete used[d.who]; return { used }; },
            affected: (d: { who: string }) => [d.who],
        },
    },
    hooks: [{ on: 'actor.removed', summary: 'Whoever leaves the story leaves their card.', react: (c, d: { id: string }) => (c.read.select<CastUsed | null>('cast', 'of', d.id) ? [op('cast.drop', { who: d.id })] : []) }],
    selectors: { of: (s, who: string) => s.used[who] ?? null, all: s => s.used },
    modelView: () => ({}), modelFields: [],
    examples: (() => {
        const robin = [op('actor.create', { name: 'Robin' })], use = (x: object = {}) => op('cast.use', { who: 'Robin', card: CARD, version: 1, title: 'Robin, a neighbor', kind: 'card', wrote: { looks: castMark('Tall, freckles') }, ...x });
        return [
            { name: 'Robin comes from a card', setup: robin, ops: [use()], expect: 'ok' as const },
            { name: 'a later version keeps what it did not write', setup: [...robin, use()], ops: [use({ version: 2, wrote: { about: castMark('Keeps bees') } })], expect: 'ok' as const },
            { name: 'a persona is the player\'s', setup: robin, ops: [use({ kind: 'persona' })], expect: 'refused' as const },
            { name: 'not the story\'s to say', role: 'model' as const, setup: robin, ops: [use()], expect: 'forbidden' as const },
            { name: 'no card any more', setup: [...robin, use()], ops: [op('cast.drop', { who: 'Robin' })], expect: 'ok' as const },
        ];
    })(),
};
