// Order 1.0.0 (P06.3, legacy order.add, order.set): things ordered from a shop that arrive at a time (in 48 hours if not
// said), at a place (the scene's if not said), paid from an account if one is named. When the clock reaches an order's
// time it arrives, once: its things appear at the place, through the item module. Follows Continuum Next 0.99.160
// (src/state/life.js order.add, order.set, runDeliveries), except that the engine gives the ids; an order is found by
// its id or its first thing's name.
//
// Order 1.1.0 (P06.4): the same, and deliveries that arrived where the player was are taken in when the player leaves
// (legacy moveTo).
import { z } from 'zod';
import type { ModuleDef, Operation, PlanCtx, Reader, Refusal } from '@cn2/core';
import { Ref, Text, findOne, no, op } from './shared.ts';
import { STAMP, addMinutes, diffMinutes, stamp } from './when.ts';

const Time = z.string().regex(STAMP);
const STATUS = ['ordered', 'arrived', 'received', 'cancelled'] as const;
const Order = z.strictObject({
    id: z.string(), name: z.string().min(1), items: z.array(z.string().min(1)).min(1).max(30), from: z.string().max(80), cents: z.number().int().min(0),
    arrives: Time, to: z.string().nullable(), status: z.enum(STATUS), at: Time,
});
type Order = z.infer<typeof Order>;
const State = z.strictObject({ orders: z.record(z.string(), Order) });
type State = z.infer<typeof State>;
type Ctx = PlanCtx<State>;

const nowOf = (r: Reader) => r.select<string>('clock', 'at');
const ANY = ['owner', 'player', 'system', 'model'] as const;
const dueBy = (s: State, now: string) => Object.values(s.orders).filter(o => o.status === 'ordered' && diffMinutes(o.arrives, now) >= 0).map(o => o.id);

function orderModule(version: '1.0.0' | '1.1.0'): ModuleDef<State> {
    const collects = version === '1.1.0';
    return {
    id: 'order', version, engine: '^1.0.0',
    summary: 'Things ordered from a shop that arrive at their time, at a place, once; paid from an account if one is named.',
    requires: { clock: '^2.0.0', item: '^2.0.0', place: '^1.2.0' }, optional: { scene: '^1.0.0', money: '^1.0.0' },
    state: State, initial: { orders: {} },
    commands: {
        ...(collects ? {
            'order.collect': {
                summary: 'The player left a place: deliveries that arrived there were taken in (the engine, when the player moves).',
                schema: 1, payload: z.strictObject({ place: z.string().min(1) }), permissions: ['system'],
                plan: (c: Ctx, p: { place: string }) => {
                    const ids = Object.values(c.state.orders).filter(o => o.status === 'arrived' && o.to === p.place).map(o => o.id);
                    return ids.length ? { events: [{ type: 'order.collected', data: { ids } }] } : {};
                },
            },
        } : {}),
        'order.add': {
            summary: 'Order things (items, or one item) from a shop: they arrive at a time or in so many hours (48), at a place (the scene\'s); cents paid from an account if one is named.',
            schema: 1,
            payload: z.strictObject({
                items: z.array(Text(120)).max(60).optional(), item: Text(120).optional(), arrives: z.union([z.number().min(0), z.string().trim().min(1).max(40)]).optional(),
                to: Ref.optional(), cents: z.number().min(-1e9).max(1e9).optional(), account: Ref.optional(), from: Text(200).optional(),
            }),
            permissions: [...ANY],
            plan: (c: Ctx, p: { items?: string[]; item?: string; arrives?: number | string; to?: string; cents?: number; account?: string; from?: string }) => {
                const items = (p.items ?? (p.item !== undefined ? [p.item] : [])).filter(Boolean).slice(0, 30);
                if (!items.length) return no('payload.items', 'an order needs items', 'invalid');
                const now = nowOf(c.read);
                let arrives: string;
                if (typeof p.arrives === 'number' || /^\d+$/.test(p.arrives ?? '')) arrives = addMinutes(now, Number(p.arrives) * 60);
                else if (p.arrives !== undefined) { const t = stamp(p.arrives); if (!t) return no('payload.arrives', 'arrives must be a time (YYYY-MM-DDTHH:MM) or hours from now', 'invalid'); arrives = t; }
                else arrives = addMinutes(now, 48 * 60);
                if (diffMinutes(now, arrives) < 0) return no('payload.arrives', 'a delivery cannot arrive in the past');
                let to: string | null;
                if (p.to) { const f = c.read.select<{ id: string } | { refuse: Refusal }>('place', 'find', p.to, 'payload.to'); if ('refuse' in f) return f; to = f.id; }
                else to = c.read.has('scene') ? c.read.select<string | null>('scene', 'place') : null;
                const cents = Math.round(p.cents ?? 0);
                const from = (p.from ?? '').slice(0, 80);
                const proposals: Operation[] = [];
                if (cents && p.account) {
                    if (!c.read.has('money')) return no('payload.account', 'paying needs the money module');
                    proposals.push(op('money.pay', { account: p.account, cents: -Math.abs(cents), memo: `Order from ${p.from || 'a shop'}: ${items.join(', ')}`.slice(0, 200) }));
                }
                const id = c.newId();
                const o: Order = { id, name: items[0]!, items, from, cents: Math.abs(cents), arrives, to, status: 'ordered', at: now };
                return { events: [{ type: 'order.added', data: o }], proposals };
            },
        },
        'order.update': {
            summary: 'An order received or cancelled (or back to ordered), or a new arrival time while it is still on its way. It arrives on its own at its time.',
            schema: 1, payload: z.strictObject({ order: Ref, status: z.enum(STATUS).optional(), arrives: z.string().trim().min(1).max(40).optional() }), permissions: [...ANY],
            plan: (c: Ctx, p: { order: string; status?: Order['status']; arrives?: string }) => {
                const f = findOne(c.state.orders, p.order, 'order', 'payload.order');
                if ('refuse' in f) return f;
                const o: Order = { ...c.state.orders[f.id]! };
                if (p.status !== undefined) {
                    if (p.status === 'arrived' && o.status === 'ordered') return no('payload.status', 'deliveries arrive on their own at the delivery time; change "arrives" instead');
                    o.status = p.status;
                }
                if (p.arrives !== undefined) {
                    if (o.status !== 'ordered') return no('payload.arrives', 'already arrived');
                    const t = stamp(p.arrives);
                    if (!t) return no('payload.arrives', 'arrives must be a time like 2026-10-05T09:15', 'invalid');
                    o.arrives = t;
                }
                return { events: [{ type: 'order.changed', data: o }] };
            },
        },
        'order.deliver': {
            summary: 'Orders whose time has come arrive, and their things appear at their place (the engine, when the clock moves).',
            schema: 1, payload: z.strictObject({}), permissions: ['system'],
            plan: (c: Ctx) => {
                const ids = dueBy(c.state, nowOf(c.read));
                if (!ids.length) return {};
                const proposals: Operation[] = [];
                for (const id of ids) {
                    const o = c.state.orders[id]!;
                    const at = o.to && c.read.select<unknown>('place', 'get', o.to) ? o.to : null;
                    for (const name of o.items) proposals.push(op('item.create', { name, sort: 'delivery', detail: `Delivered from ${o.from || 'an order'}`, ...(at ? { holder: { kind: 'place', ref: at } } : {}) }, 2));
                }
                return { events: [{ type: 'order.arrived', data: { ids } }], proposals };
            },
        },
    },
    events: {
        ...(collects ? {
            'order.collected': {
                summary: 'These deliveries were taken in.', data: z.strictObject({ ids: z.array(z.string()).min(1) }),
                reduce: (s: State, d: { ids: string[] }) => ({ orders: { ...s.orders, ...Object.fromEntries(d.ids.map(id => [id, { ...s.orders[id]!, status: 'received' as const }])) } }),
            },
        } : {}),
        'order.added': { summary: 'Something was ordered.', data: Order, reduce: (s, d: Order) => ({ orders: { ...s.orders, [d.id]: d } }) },
        'order.changed': { summary: 'An order changed.', data: Order, reduce: (s, d: Order) => ({ orders: { ...s.orders, [d.id]: d } }) },
        'order.arrived': {
            summary: 'These orders arrived (once each).', data: z.strictObject({ ids: z.array(z.string()).min(1) }),
            reduce: (s, d: { ids: string[] }) => ({ orders: { ...s.orders, ...Object.fromEntries(d.ids.map(id => [id, { ...s.orders[id]!, status: 'arrived' as const }])) } }),
        },
    },
    selectors: {
        state: s => s,
        all: s => Object.values(s.orders),
        get: (s, id: string) => s.orders[id] ?? null,
        dueBy: (s, now: string) => dueBy(s, now),
    },
    hooks: [
        ...(collects ? [{
            on: 'place.entered', summary: 'The player leaving a place takes in the deliveries that arrived there.',
            react: (c: { read: Reader }, d: { actor: string; from: string | null }) => (d.from && c.read.has('scene') && c.read.select<string | null>('scene', 'player') === d.actor
                && c.read.select<Order[]>('order', 'all').some(o => o.status === 'arrived' && o.to === d.from) ? [op('order.collect', { place: d.from })] : []),
        }] : []),
        { on: 'clock.advanced', summary: 'Orders arrive at their time.', react: c => (dueBy(c.read.select<State>('order', 'state'), nowOf(c.read)).length ? [op('order.deliver', {})] : []) },
        { on: 'clock.set', summary: 'Orders arrive at their time.', react: c => (dueBy(c.read.select<State>('order', 'state'), nowOf(c.read)).length ? [op('order.deliver', {})] : []) },
    ],
    invariants: s => Object.entries(s.orders).filter(([k, x]) => k !== x.id).map(([k]) => `order ${k} is filed under the wrong id`),
    modelView: s => Object.values(s.orders).filter(o => o.status === 'ordered').map(o => ({ id: o.id, items: o.items, arrives: o.arrives })), modelFields: ['id', 'items', 'arrives'],
    examples: [
        { name: 'a pizza in an hour', setup: [op('place.create', { name: 'Kitchen' }, 2)], ops: [op('order.add', { item: 'Pizza', arrives: 1, to: 'Kitchen', from: 'Luigi\'s' })], expect: 'ok' },
        { name: 'an order needs things', ops: [op('order.add', { items: [] })], expect: 'invalid' },
        { name: 'not yesterday', ops: [op('order.add', { item: 'Pizza', arrives: '2025-12-31T09:00' })], expect: 'refused' },
        { name: 'it came', setup: [op('place.create', { name: 'Kitchen' }, 2), op('order.add', { item: 'Pizza', arrives: 1, to: 'Kitchen' }), op('clock.advance', { minutes: 60 })], ops: [op('order.update', { order: 'Pizza', status: 'received' })], expect: 'ok' },
        { name: 'only the engine delivers', ops: [op('order.deliver', {})], expect: 'forbidden' },
        ...(collects ? [{ name: 'only the engine takes deliveries in', ops: [op('order.collect', { place: 'x1' })], expect: 'forbidden' as const }] : []),
    ],
    ...(collects ? { migration: { summary: 'Up from 1.0.0: the same orders; deliveries are taken in when the player leaves. Down: the same orders.', up: (prev: unknown) => structuredClone(prev), down: (cur: unknown) => structuredClone(cur) } } : {}),
    };
}

export const order = orderModule('1.0.0');
export const order110 = orderModule('1.1.0');
