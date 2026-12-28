// Game 1.0.0 (P06.4, legacy game.hand): hands of cards or dice dealt with the table's button, fixed before the story
// tells them, and a running tally of hands won this evening (a hand more than six hours after the last starts a new
// tally). Never from the story. Follows Continuum Next 0.99.160 (src/state/games.js), except that dealing stays with
// the button (P10) and only the result is recorded here.
import { z } from 'zod';
import type { ModuleDef, PlanCtx, Reader } from '@cn2/core';
import { Ref, findPerson, no, op } from './shared.ts';
import { STAMP, toMs } from './when.ts';

export const GAMES = { draw: 'Five-card draw poker', holdem: 'Texas hold\'em', 'high-card': 'High card', dice: 'Dice (two each, high total wins)' } as const;
const Hand = z.strictObject({ at: z.string().regex(STAMP), game: z.enum(Object.keys(GAMES) as [keyof typeof GAMES]), summary: z.string().min(1).max(600), winners: z.array(z.string()).max(12), stake: z.string().max(120) });
type Hand = z.infer<typeof Hand>;
const State = z.strictObject({ hands: z.array(Hand).max(20), tally: z.record(z.string(), z.number().int().min(0)) });
type State = z.infer<typeof State>;
const nowOf = (r: Reader) => r.select<string>('clock', 'at');

export const game: ModuleDef<State> = {
    id: 'game', version: '1.0.0', engine: '^1.0.0',
    summary: 'Hands dealt with the table\'s button, fixed before the story tells them, and the tally of hands won tonight.',
    requires: { actor: '^1.0.0', clock: '^2.0.0' },
    state: State, initial: { hands: [], tally: {} },
    commands: {
        'game.hand': {
            summary: 'A hand the button dealt: the game (draw, holdem, high-card, dice), what happened, who won, and the stake.',
            schema: 1, payload: z.strictObject({ game: z.string().max(40), summary: z.string().max(4000), winners: z.union([Ref, z.array(Ref).max(12)]).optional(), stake: z.string().max(4000).optional() }),
            permissions: ['owner', 'player', 'system'],
            plan: (c: PlanCtx<State>, p: { game: string; summary: string; winners?: string | string[]; stake?: string }) => {
                if (!(p.game in GAMES)) return no('payload.game', 'Unknown game');
                const summary = p.summary.slice(0, 600);
                if (!summary) return no('payload.summary', 'Missing summary');
                const winners: string[] = [];
                for (const w of ([] as string[]).concat(p.winners ?? [])) { const f = findPerson(c.read, w, 'payload.winners'); if ('refuse' in f) return f; winners.push(f.id); }
                const at = nowOf(c.read), prev = c.state.hands.at(-1);
                const fresh = !prev || Math.abs(toMs(prev.at) - toMs(at)) > 360 * 60_000;
                return { events: [{ type: 'game.dealt', data: { hand: { at, game: p.game, summary, winners, stake: p.stake ? p.stake.slice(0, 120) : '' }, fresh } }] };
            },
        },
    },
    events: {
        'game.dealt': {
            summary: 'A hand was dealt (fresh: it starts a new evening\'s tally).', data: z.strictObject({ hand: Hand, fresh: z.boolean() }),
            reduce: (s, d: { hand: Hand; fresh: boolean }) => {
                const tally = d.fresh ? {} : { ...s.tally };
                for (const w of d.hand.winners) tally[w] = (tally[w] ?? 0) + 1;
                return { hands: [...s.hands, d.hand].slice(-20), tally };
            },
            affected: (d: { hand: Hand }) => d.hand.winners,
        },
    },
    selectors: { last: s => s.hands.at(-1) ?? null, tally: s => s.tally },
    invariants: (s, read) => Object.keys(s.tally).filter(k => !read.select<boolean>('actor', 'exists', k)).map(k => `a tally for unknown actor ${k}`),
    modelView: s => ({ last: s.hands.at(-1)?.summary ?? null }), modelFields: ['last'],
    examples: (() => {
        const two = [op('actor.create', { name: 'Robin' }), op('actor.create', { name: 'Sam' })];
        return [
            { name: 'Robin wins a hand of high card', setup: two, ops: [op('game.hand', { game: 'high-card', summary: 'Robin K, Sam 9. Robin wins the hand.', winners: ['Robin'], stake: 'the dishes' })], expect: 'ok' as const },
            { name: 'the story does not deal', role: 'model' as const, setup: two, ops: [op('game.hand', { game: 'dice', summary: 'x', winners: 'Sam' })], expect: 'forbidden' as const },
            { name: 'no such game', setup: two, ops: [op('game.hand', { game: 'bridge', summary: 'x' })], expect: 'refused' as const },
        ];
    })(),
};
