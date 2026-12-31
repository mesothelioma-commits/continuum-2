// Posture 1.0.0 (P06.1, legacy pos.set): how someone is positioned (standing, seated, lying down…), their legs, and,
// relative to someone else in the same place, which way they face and how close they are; and the seat they are on,
// checked against how many it seats. Only mobile poses survive a change of place.
// Follows Continuum Next 0.99.160 (src/state/physical.js pos.set, topology.js setSeat), except that a model placing two
// people together while one is elsewhere is refused with the reason instead of the engine moving the player.
import { z } from 'zod';
import type { ModuleDef, Operation, PlanCtx } from '@cn2/core';
import { Ref, no, op } from './shared.ts';

export const POSES = ['standing', 'walking', 'seated', 'seated upright', 'reclining', 'lying down', 'kneeling', 'crouching', 'leaning forward', 'on all fours', 'straddling'] as const;
const LEGS = ['crossed', 'uncrossed', 'tucked', 'spread'] as const;
const FACING = ['toward', 'away', 'side-on'] as const;
const DISTANCE = ['touching', 'close', 'near', 'apart', 'across the room'] as const;
const SEATED = new Set<string>(['seated', 'seated upright', 'reclining', 'straddling']);

const Pos = z.strictObject({
    pose: z.enum(POSES).optional(), legs: z.enum(LEGS).optional(), facing: z.enum(FACING).optional(), distance: z.enum(DISTANCE).optional(),
    to: z.string().optional(), seat: z.string().optional(),
});
type Pos = z.infer<typeof Pos>;
const State = z.strictObject({ pos: z.record(z.string(), Pos) });
type State = z.infer<typeof State>;
type Ctx = PlanCtx<State>;
const orEmpty = <T extends readonly [string, ...string[]]>(xs: T) => z.union([z.enum(xs), z.literal('')]).optional();
type In = { who: string; pose?: string; legs?: string; facing?: string; distance?: string; to?: string; seat?: string };
const nameOf = (c: Ctx, m: 'actor' | 'place', id: string) => c.read.select<{ name: string } | null>(m, 'get', id)?.name ?? id;

export const posture: ModuleDef<State> = {
    id: 'posture', version: '1.0.0', engine: '^1.0.0',
    summary: 'Pose, legs, facing and distance relative to someone in the same place, and the seat someone is on (checked against how many it seats).',
    requires: { actor: '^1.0.0', place: '^1.2.0' },
    state: State, initial: { pos: {} },
    commands: {
        'posture.set': {
            summary: 'Set how someone is positioned. Each field given replaces it; an empty one clears it. Facing and distance need someone to be relative to (to), in the same place. Standing up leaves the seat; taking a seat sits them down.',
            schema: 1,
            payload: z.strictObject({ who: Ref, pose: orEmpty(POSES), legs: orEmpty(LEGS), facing: orEmpty(FACING), distance: orEmpty(DISTANCE), to: z.union([Ref, z.literal('')]).optional(), seat: z.union([Ref, z.literal('')]).optional() }),
            permissions: ['owner', 'player', 'system', 'model'],
            plan: (c: Ctx, p: In) => {
                const w = c.read.select<{ id: string } | { refuse: never }>('actor', 'find', p.who, 'payload.who');
                if ('refuse' in w) return w;
                const who = w.id;
                const at = c.read.select<string | null>('place', 'placeOf', who);
                const pos: { [K in 'pose' | 'legs' | 'facing' | 'distance' | 'to' | 'seat']?: string | undefined } = { ...(c.state.pos[who] ?? {}) };
                for (const k of ['pose', 'legs', 'facing', 'distance'] as const) if (p[k] !== undefined) pos[k] = p[k] || undefined;
                if (p.pose !== undefined && !SEATED.has(pos.pose ?? '')) delete pos.seat;
                if (p.to !== undefined) {
                    if (p.to === '') pos.to = undefined;
                    else { const t = c.read.select<{ id: string } | { refuse: never }>('actor', 'find', p.to, 'payload.to'); if ('refuse' in t) return t; pos.to = t.id; }
                }
                if (pos.to === who) return no('payload.to', 'a position is relative to someone else');
                if (pos.to && c.read.select<string | null>('place', 'placeOf', pos.to) !== at) return no('payload.to', `${nameOf(c, 'actor', pos.to)} is not in the same place`);
                if (!pos.to) { delete pos.facing; delete pos.distance; }
                if (p.seat !== undefined) {
                    if (p.seat && pos.pose && !SEATED.has(pos.pose)) return no('payload.seat', `${nameOf(c, 'actor', who)} is ${pos.pose}, not sitting`);
                    if (!p.seat) delete pos.seat;
                    else {
                        const f = c.read.select<{ id: string } | { refuse: never }>('place', 'find', p.seat, 'payload.seat');
                        if ('refuse' in f) return f;
                        const seat = c.read.select<{ id: string; name: string; parent: string | null; seats?: number }>('place', 'get', f.id);
                        if (seat.parent !== at && seat.id !== at) return no('payload.seat', `${seat.name} is not where ${nameOf(c, 'actor', who)} is`);
                        const on = Object.entries(c.state.pos).filter(([a, x]) => a !== who && x.seat === seat.id).map(([a]) => a);
                        if (seat.seats !== undefined && on.length >= seat.seats) return no('payload.seat', `${seat.name} is full (${seat.seats} seat${seat.seats === 1 ? '' : 's'}: ${on.map(a => nameOf(c, 'actor', a)).join(', ')})`);
                        pos.seat = seat.id;
                        if (!pos.pose) pos.pose = 'seated';
                    }
                }
                const out = Object.fromEntries(Object.entries(pos).filter(([, v]) => v !== undefined)) as Pos;
                return { events: [{ type: 'posture.changed', data: { who, pos: out } }] };
            },
        },
    },
    events: {
        'posture.changed': {
            summary: 'Someone is now positioned as given (an empty position: nothing known).', data: z.strictObject({ who: z.string(), pos: Pos }),
            reduce: (s, d: { who: string; pos: Pos }) => {
                const pos = { ...s.pos };
                if (Object.keys(d.pos).length) pos[d.who] = { ...d.pos }; else delete pos[d.who];
                return { pos };
            },
            affected: (d: { who: string }) => [d.who],
        },
    },
    selectors: {
        get: (s, who: string) => s.pos[who] ?? null,
        seatOf: (s, who: string) => s.pos[who]?.seat ?? null,
        seatedOn: (s, place: string) => Object.entries(s.pos).filter(([, x]) => x.seat === place).map(([a]) => a).sort(),
    },
    hooks: [{
        on: 'place.entered',
        summary: 'Changing rooms clears stationary poses, seats, legs and relative positions.',
        react: (c, d: { actor: string; place: string; from: string | null }): Operation[] => {
            const pos = c.read.select<Pos | null>('posture', 'get', d.actor);
            if (!pos) return [];
            const stationary = d.from && pos.pose && !['standing','walking'].includes(pos.pose);
            if (!stationary && Object.keys(pos).every(k => k === 'pose')) return [];
            return [op('posture.set', { who: d.actor, ...(stationary ? {pose:''} : {}), ...(pos.to ? { to: '' } : {}), ...(pos.seat ? { seat: '' } : {}), ...(pos.legs ? { legs: '' } : {}) })];
        },
    }],
    invariants: (s, read) => {
        const out: string[] = [];
        for (const [who, p] of Object.entries(s.pos)) {
            if (!read.select('actor', 'exists', who)) out.push(`posture for unknown actor ${who}`);
            if (p.to && !read.select('actor', 'exists', p.to)) out.push(`${who} is positioned relative to unknown actor ${p.to}`);
            if (p.seat && !read.select('place', 'exists', p.seat)) out.push(`${who} sits on unknown place ${p.seat}`);
        }
        return out;
    },
    modelView: s => ({ ...s.pos }), modelFields: ['pose', 'legs', 'facing', 'distance', 'to', 'seat'],
    examples: (() => {
        const room = [op('actor.create', { name: 'Robin' }), op('actor.create', { name: 'Sam' }), op('place.create', { name: 'Lounge' }, 2), op('place.create', { name: 'Armchair', parent: 'Lounge', seats: 1 }, 2), op('place.move', { actor: 'Robin', to: 'Lounge' }), op('place.move', { actor: 'Sam', to: 'Lounge' })];
        return [
            { name: 'Robin sits in the armchair, facing Sam', setup: room, ops: [op('posture.set', { who: 'Robin', seat: 'Armchair', to: 'Sam', facing: 'toward' })], expect: 'ok' as const },
            { name: 'the armchair seats one', setup: [...room, op('posture.set', { who: 'Robin', seat: 'Armchair' })], ops: [op('posture.set', { who: 'Sam', seat: 'Armchair' })], expect: 'refused' as const },
            { name: 'not a pose', setup: room, ops: [op('posture.set', { who: 'Robin', pose: 'floating' })], expect: 'invalid' as const },
            { name: 'facing someone in another place', setup: [...room, op('place.create', { name: 'Garden' }, 2), op('place.move', { actor: 'Sam', to: 'Garden' })], ops: [op('posture.set', { who: 'Robin', to: 'Sam', facing: 'toward' })], expect: 'refused' as const },
        ];
    })(),
};

/**
 * Posture 1.1.0 (P06.5, legacy physicalPass): a position relative to someone ends for both sides once the two are no
 * longer in the same place. 1.0.0 ended only the mover's own; whoever faced the one who left kept facing nobody there.
 */
const towardGone = (c: { read: Ctx['read'] }, who: string) => {
    const here = c.read.select<string | null>('place', 'placeOf', who);
    return Object.entries(c.read.select<State>('posture', 'state').pos).filter(([a, p]) => a !== who && p.to === who && c.read.select<string | null>('place', 'placeOf', a) !== here).map(([a]) => op('posture.set', { who: a, to: '' }));
};
export const posture110: ModuleDef<State> = {
    ...posture, version: '1.1.0',
    selectors: { ...posture.selectors, state: s => s },
    hooks: [
        ...(posture.hooks ?? []),
        { on: 'place.entered', summary: 'Whoever was positioned relative to the one who left is no longer.', react: (c, d: { actor: string }) => towardGone(c, d.actor) },
        { on: 'place.left', summary: 'Whoever was positioned relative to the one who left is no longer.', react: (c, d: { actor: string }) => towardGone(c, d.actor) },
    ],
    migration: { summary: 'Up from 1.0.0: the same positions. Down: the same.', up: (prev: unknown) => structuredClone(prev), down: (cur: unknown) => structuredClone(cur) },
};
