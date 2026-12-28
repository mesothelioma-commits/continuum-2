// Love 1.0.0 (P06.2, legacy love.config, love.set): love languages. Each person has the ones they feel most loved by
// (receives) and the ones they show love in (gives), in order, from five: words of affirmation, quality time, acts of
// service, gifts and physical touch. With the pack on, the people present carry them into the story. Set by the
// campaign or by hand, never by a model. Follows Continuum Next 0.99.160 (src/state/love.js).
import { z } from 'zod';
import type { ModuleDef, PlanCtx } from '@cn2/core';
import { Ref, Text, findPerson, no, op } from './shared.ts';

export const LOVE_KINDS = { words: 'words of affirmation', time: 'quality time', service: 'acts of service', gifts: 'gifts', touch: 'physical touch' } as const;
type Kind = keyof typeof LOVE_KINDS;
const KINDS = Object.keys(LOVE_KINDS) as Kind[];
const ALIAS: Array<[RegExp, Kind]> = [
    [/^(words?|affirm|affirmation|words of affirmation|compliments?|praise|verbal)/i, 'words'],
    [/^(quality ?time|time|together)/i, 'time'],
    [/^(acts?( of service)?|service|helping|doing)/i, 'service'],
    [/^(gifts?|receiving gifts|presents?|giving gifts)/i, 'gifts'],
    [/^(physical( touch)?|touch|affection)/i, 'touch'],
];
/** A kind from a word or phrase ("praise", "quality time"), or null. */
export function loveKind(v: string): Kind | null {
    const t = v.trim().toLowerCase().replace(/[_-]+/g, ' ');
    if ((KINDS as string[]).includes(t)) return t as Kind;
    return ALIAS.find(([re]) => re.test(t))?.[1] ?? null;
}
/** A list of kinds (a list, or text: "touch, time", "words then gifts"), in order, no repeats, at most five. */
function loveList(v: string | readonly string[], field: string): { kinds: Kind[] } | { refuse: never } {
    const raw = typeof v === 'string' ? v.split(/[,;>]+|\bthen\b/) : v;
    const out: Kind[] = [];
    for (const x of raw) {
        if (!x.trim()) continue;
        const k = loveKind(x);
        if (!k) return no(field, `"${x.trim()}" is not a love language (${Object.values(LOVE_KINDS).join(', ')})`, 'invalid') as never;
        if (!out.includes(k)) out.push(k);
    }
    return { kinds: out.slice(0, 5) };
}
const Langs = z.strictObject({ receives: z.array(z.enum(KINDS as [Kind, ...Kind[]])).max(5).optional(), gives: z.array(z.enum(KINDS as [Kind, ...Kind[]])).max(5).optional() });
type Langs = z.infer<typeof Langs>;
const State = z.strictObject({ on: z.boolean(), people: z.record(z.string(), Langs) });
type State = z.infer<typeof State>;
type Ctx = PlanCtx<State>;
const List = z.union([Text(200), z.array(Text(40)).max(10)]);

export const love: ModuleDef<State> = {
    id: 'love', version: '1.0.0', engine: '^1.0.0',
    summary: 'Love languages: what makes each person feel loved, and how they show it.',
    requires: { actor: '^1.0.0' },
    state: State, initial: { on: false, people: {} },
    commands: {
        'love.config': {
            summary: 'Turn the love-languages pack on or off.',
            schema: 1, payload: z.strictObject({ on: z.boolean() }), permissions: ['owner', 'system'],
            plan: (_c: Ctx, p: { on: boolean }) => ({ events: [{ type: 'love.switched', data: { on: p.on } }] }),
        },
        'love.set': {
            summary: 'Someone\'s love languages: receives and gives (a list, or text like "touch, time"), or clear them. By the campaign or by hand.',
            schema: 1, payload: z.strictObject({ who: Ref, receives: List.optional(), gives: List.optional(), clear: z.literal(true).optional() }),
            permissions: ['owner', 'player', 'system'],
            plan: (c: Ctx, p: { who: string; receives?: string | string[]; gives?: string | string[]; clear?: true }) => {
                const w = findPerson(c.read, p.who, 'payload.who');
                if ('refuse' in w) return w;
                if (p.clear) return { events: [{ type: 'love.set', data: { who: w.id, langs: null } }] };
                const r = p.receives !== undefined ? loveList(p.receives, 'payload.receives') : null;
                if (r && 'refuse' in r) return r;
                const g = p.gives !== undefined ? loveList(p.gives, 'payload.gives') : null;
                if (g && 'refuse' in g) return g;
                if (!r && !g) return no('payload', 'give receives, gives or both', 'invalid');
                const l: Langs = { ...c.state.people[w.id] };
                if (r) l.receives = r.kinds;
                if (g) l.gives = g.kinds;
                return { events: [{ type: 'love.set', data: { who: w.id, langs: l } }] };
            },
        },
    },
    events: {
        'love.switched': { summary: 'The pack is on or off.', data: z.strictObject({ on: z.boolean() }), reduce: (s, d: { on: boolean }) => ({ ...s, on: d.on }) },
        'love.set': {
            summary: 'Someone\'s love languages (null: cleared).', data: z.strictObject({ who: z.string(), langs: Langs.nullable() }),
            reduce: (s, d: { who: string; langs: Langs | null }) => { const people = { ...s.people }; if (d.langs) people[d.who] = d.langs; else delete people[d.who]; return { ...s, people }; },
            affected: (d: { who: string }) => [d.who],
        },
    },
    selectors: { on: s => s.on, of: (s, who: string) => s.people[who] ?? null, all: s => s.people },
    modelView: s => (s.on ? s.people : {}), modelFields: ['receives', 'gives'],
    examples: [
        { name: 'the pack is on', ops: [op('love.config', { on: true })], expect: 'ok' },
        { name: 'Robin feels loved through touch, then time', setup: [op('actor.create', { name: 'Robin' })], ops: [op('love.set', { who: 'Robin', receives: 'touch, time', gives: ['acts of service'] })], expect: 'ok' },
        { name: 'not a love language', setup: [op('actor.create', { name: 'Robin' })], ops: [op('love.set', { who: 'Robin', receives: 'money' })], expect: 'invalid' },
        { name: 'never from a model', role: 'model', setup: [op('actor.create', { name: 'Robin' })], ops: [op('love.set', { who: 'Robin', gives: 'gifts' })], expect: 'forbidden' },
        { name: 'cleared', setup: [op('actor.create', { name: 'Robin' }), op('love.set', { who: 'Robin', gives: 'gifts' })], ops: [op('love.set', { who: 'Robin', clear: true })], expect: 'ok' },
    ],
};
