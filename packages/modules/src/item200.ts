// Item 2.0.0 (P06.1, legacy inventory): things carried, worn, lying in a place, or in or on another thing; how many
// (a stack splits and merges), what unit they are counted in and how many a container holds; in hand or put away (two
// hands are all anyone has); lent and returned; and pieces an outfit writer chose that the story has not shown yet
// (tentative). An owner is separate from the holder: moving a thing never changes who owns it. Nothing can end up
// inside itself or more than eight deep. Follows Continuum Next 0.99.160 (src/state/ops.js, topology.js), except that
// a name two things share never picks one (refused with both as candidates), and a model that names a thing the story
// already has is told to move that one instead of the engine guessing.
import { z } from 'zod';
import type { ModuleDef, Operation, PlanCtx, PlanOutcome } from '@cn2/core';
import { Ref, STAYS_ON, Text, findOne, no, op, same } from './shared.ts';
import { canReach } from './space.ts';

const MAX_NEST = 8;
const HANDS = 2;
const KINDS = ['carried', 'worn', 'in', 'on', 'place'] as const;
const Holder = z.strictObject({ kind: z.enum(KINDS), id: z.string() });
type Holder = z.infer<typeof Holder>;
const Lent = z.strictObject({ to: z.string(), by: z.string(), since: z.number().int().nullable(), until: z.number().int().optional() });
type Lent = z.infer<typeof Lent>;
const ItemRec = z.strictObject({
    id: z.string(), name: z.string(), sort: z.string(), detail: z.string(), condition: z.string(), owner: z.string().nullable(),
    qty: z.number().min(0), unit: z.string().optional(), capacity: z.number().min(0).optional(), open: z.boolean().optional(),
    holder: Holder.nullable(), inHand: z.union([z.literal(1), z.literal(2)]).optional(), pocketed: z.literal(true).optional(),
    lent: Lent.optional(), tentative: z.strictObject({ from: Holder.nullable() }).optional(),
});
type ItemRec = z.infer<typeof ItemRec>;
const State = z.strictObject({ items: z.record(z.string(), ItemRec) });
type State = z.infer<typeof State>;
type Ctx = PlanCtx<State>;
type Refused = { refuse: NonNullable<ReturnType<typeof no>['refuse']> };

/** Where a thing goes: someone carries or wears it, it is in or on another thing, in a place, or nowhere. */
const To = z.strictObject({ kind: z.enum([...KINDS, 'nowhere']), ref: Ref.optional() });
type To = z.infer<typeof To>;
const ItemName = z.string().trim().min(1).max(120);
const Qty = z.number().min(0).max(1e6);
const Amount = z.number().int().min(1).max(1e6);

const findItem = (c: Ctx, ref: string, field: string) => findOne(c.state.items, ref, 'item', field);
const findActor = (c: Ctx, ref: string, field: string) => c.read.select<{ id: string } | Refused>('actor', 'find', ref, field);
const aname = (c: Ctx, id: string) => c.read.select<{ name: string } | null>('actor', 'get', id)?.name ?? id;
const now = (c: Ctx): number | null => (c.read.has('clock') ? c.read.select<number>('clock', 'now') : null);

/** The containers above an item, innermost first, and the holder the chain ends in (cycle-safe). */
function chain(items: State['items'], id: string): { chain: Array<{ rel: 'in' | 'on'; id: string }>; outer: Holder | null; broken?: true } {
    const out: Array<{ rel: 'in' | 'on'; id: string }> = [];
    const seen = new Set([id]);
    let h = items[id]?.holder ?? null;
    while (h && (h.kind === 'in' || h.kind === 'on')) {
        const box = items[h.id];
        if (!box || seen.has(box.id) || out.length > MAX_NEST) return { chain: out, outer: null, broken: true };
        out.push({ rel: h.kind, id: box.id });
        seen.add(box.id);
        h = box.holder;
    }
    return { chain: out, outer: h };
}
function depthBelow(items: State['items'], id: string, n = 0): number {
    if (n > MAX_NEST) return n;
    let most = 0;
    for (const c of Object.values(items)) if ((c.holder?.kind === 'in' || c.holder?.kind === 'on') && c.holder.id === id) most = Math.max(most, 1 + depthBelow(items, c.id, n + 1));
    return most;
}
const inside = (items: State['items'], box: string, except: readonly string[] = []) =>
    Object.values(items).filter(x => !except.includes(x.id) && x.holder?.kind === 'in' && x.holder.id === box).reduce((n, x) => n + x.qty, 0);
const handsUsed = (items: State['items'], who: string, except?: string) =>
    Object.values(items).filter(i => i.id !== except && i.holder?.kind === 'carried' && i.holder.id === who).reduce((n, i) => n + (i.inHand ?? 0), 0);

/**
 * Before item `id` goes in or on another: never inside itself, however deep, never too deep, and only if it fits.
 * `leaving` is a count taken out of a thing already in the same box by this change (a split), so the box is checked
 * with its contents as they will be (ce9ebc9 audit A12).
 */
function checkContainer(items: State['items'], id: string, h: Holder | null, qty: number | null, field: string, leaving?: { from: string; qty: number }): Refused | null {
    if (h?.kind !== 'in' && h?.kind !== 'on') return null;
    const box = items[h.id]!;
    if (h.kind === 'in' && box.capacity !== undefined) {
        const src = leaving && items[leaving.from];
        const freed = src && src.holder?.kind === 'in' && src.holder.id === box.id ? leaving.qty : 0;
        const has = inside(items, box.id, [id]) - freed, adding = qty ?? items[id]?.qty ?? 1;
        if (has + adding > box.capacity) return no(field, `the ${box.name} holds ${box.capacity} and has ${has} in it: there is no room for ${adding} more`);
    }
    if (h.id === id) return no(field, `the ${box.name} cannot be ${h.kind} itself`);
    const up = chain(items, box.id).chain;
    if (up.some(x => x.id === id)) return no(field, `the ${box.name} is already ${up.find(x => x.id === id)!.rel} the ${items[id]!.name}: that would put it inside itself`);
    if (up.length + 1 + (items[id] ? depthBelow(items, id) : 0) > MAX_NEST) return no(field, `too deep: at most ${MAX_NEST} things inside one another`);
    return null;
}

function resolveTo(c: Ctx, to: To, field: string): { holder: Holder | null } | Refused {
    if (to.kind === 'nowhere') return to.ref === undefined ? { holder: null } : no(`${field}.ref`, 'nowhere takes no ref', 'invalid');
    if (to.ref === undefined) return no(`${field}.ref`, `say which ${to.kind === 'place' ? 'place' : to.kind === 'in' || to.kind === 'on' ? 'thing' : 'person'}`, 'invalid');
    const f = to.kind === 'carried' || to.kind === 'worn' ? findActor(c, to.ref, `${field}.ref`)
        : to.kind === 'place' ? c.read.select<{ id: string } | Refused>('place', 'find', to.ref, `${field}.ref`)
            : findItem(c, to.ref, `${field}.ref`);
    if ('refuse' in f) return f;
    return { holder: { kind: to.kind, id: f.id } };
}

type Moved = { item: string; from: Holder | null; to: Holder | null; hands?: 0 | 1 | 2; story?: true; tentative?: { from: Holder | null } | false; lent?: Lent | false };
const moved = (d: Moved): PlanOutcome => ({ events: [{ type: 'item.moved', data: d }] });
/**
 * A model moving or lending a thing into the hands of someone who definitely cannot reach it: beyond the reach of the
 * seat they are on (legacy spaceBlock), or somewhere else altogether. The decision is the answer alone; the plan, when
 * there is one, only says how to get there. An unknown answer is allowed (the story may know more), and so is a
 * change by hand (ce9ebc9 audit A06).
 */
function reachBlock(c: Ctx, who: string, item: string, field: string): Refused | null {
    if (c.role !== 'model') return null;
    const r = canReach(c.read, who, item);
    if (r.answer !== 'no') return null;
    const first = aname(c, who).split(' ')[0];
    return no(field, r.plan ? `${r.why}. If ${first} got up for it, say so first (${r.plan.join(', then ')})` : `${r.why}: ${first} cannot reach it from there. If ${first} went to it, say so first`);
}
/** A count without its number or plural, so "two beers" and "Beer" are the same thing (legacy thingKey). */
const COUNT = /^(?:\d+|a|an|the|some|one|two|three|four|five|six|seven|eight|nine|ten|dozen|few|couple of|pair of)\s+/;
function thingKey(name: string): string {
    let k = name.trim().toLowerCase().replace(/\s+/g, ' ');
    for (let i = 0; i < 3 && COUNT.test(k); i++) k = k.replace(COUNT, '');
    return /(?:s|x|z|ch|sh)es$/.test(k) ? k.slice(0, -2) : /[^s]s$/.test(k) && k.length > 3 ? k.slice(0, -1) : k;
}

const CreatePayload = z.strictObject({
    name: ItemName, holder: To.optional(), owner: Ref.optional(), sort: Text(60).optional(), detail: Text(2000).optional(), condition: Text(200).optional(),
    qty: Qty.optional(), unit: Text(20).optional(), capacity: Qty.optional(), tentative: z.literal(true).optional(),
});
type CreateIn = z.infer<typeof CreatePayload>;

export const item200: ModuleDef<State> = {
    id: 'item', version: '2.0.0', engine: '^1.0.0',
    summary: 'Things carried, worn, in a place or in or on another thing; counts, units and capacity; hands; lending; tentative outfit picks. Moving never changes the owner.',
    requires: { actor: '^1.0.0', place: '^1.2.0' },
    optional: { clock: '>=1.0.0 <3.0.0', posture: '^1.0.0' },
    state: State, initial: { items: {} },
    commands: {
        'item.create': {
            summary: 'Add a thing: where it is (carried, worn, in or on a thing, in a place, or nowhere), its owner, sort, description, condition, how many, the unit they are counted in, and how many it holds.',
            schema: 2, payload: CreatePayload, permissions: ['owner', 'system', 'model'],
            plan: (c: Ctx, p: CreateIn) => {
                if (p.tentative && c.role === 'model') return no('payload.tentative', 'an outfit pick comes from the outfit writer or by hand');
                if (c.role === 'model') {
                    const twins = Object.values(c.state.items).filter(i => same(i.name, p.name.replace(/\s*\[[^\]]*\]\s*$/, '') || p.name));
                    if (twins.length) return no('payload.name', `the story already has ${twins.length === 1 ? 'a' : twins.length} ${p.name}: move ${twins.length === 1 ? 'it' : 'one of them'} instead`, 'refused', twins.map(t => ({ id: t.id, name: t.name })));
                }
                const to = p.holder ? resolveTo(c, p.holder, 'payload.holder') : { holder: null };
                if ('refuse' in to) return to;
                let owner: string | null = null;
                if (p.owner) { const o = findActor(c, p.owner, 'payload.owner'); if ('refuse' in o) return o; owner = o.id; }
                const id = c.newId();
                const bad = checkContainer(c.state.items, id, to.holder, p.qty ?? 1, 'payload.holder');
                if (bad) return bad;
                const rec: ItemRec = {
                    id, name: p.name, sort: p.sort ?? '', detail: p.detail ?? '', condition: p.condition ?? '', owner, qty: p.qty ?? 1, holder: to.holder,
                    ...(p.unit ? { unit: p.unit } : {}), ...(p.capacity !== undefined ? { capacity: p.capacity } : {}), ...(p.tentative ? { tentative: { from: null } } : {}),
                };
                return { events: [{ type: 'item.created', data: rec }] };
            },
        },
        'item.move': {
            summary: 'Move a thing (never changes its owner). hands: carried in one or two hands, or 0 for put away (a pocket, a bag). tentative: true marks an outfit pick (where it came from is kept), false confirms one; a model\'s move confirms it.',
            schema: 1,
            payload: z.strictObject({ item: Ref, to: To, hands: z.union([z.literal(0), z.literal(1), z.literal(2)]).optional(), tentative: z.boolean().optional() }),
            permissions: ['owner', 'player', 'system', 'model'],
            plan: (c: Ctx, p: { item: string; to: To; hands?: 0 | 1 | 2; tentative?: boolean }) => {
                const it = findItem(c, p.item, 'payload.item');
                if ('refuse' in it) return it;
                const to = resolveTo(c, p.to, 'payload.to');
                if ('refuse' in to) return to;
                if (p.tentative !== undefined && c.role === 'model') return no('payload.tentative', 'an outfit pick comes from the outfit writer or by hand');
                const bad = checkContainer(c.state.items, it.id, to.holder, null, 'payload.to');
                if (bad) return bad;
                if (to.holder?.kind === 'carried') { const far = reachBlock(c, to.holder.id, it.id, 'payload.to'); if (far) return far; }
                const rec = c.state.items[it.id]!;
                if (p.hands !== undefined) {
                    if (to.holder?.kind !== 'carried') { if (p.hands) return no('payload.hands', 'hands: only for something carried'); }
                    else if (p.hands && handsUsed(c.state.items, to.holder.id, it.id) + p.hands > HANDS) return no('payload.hands', `${aname(c, to.holder.id)}'s hands are full: put something down first`);
                }
                const d: Moved = { item: it.id, from: rec.holder, to: to.holder };
                if (p.hands !== undefined && to.holder?.kind === 'carried') d.hands = p.hands;
                if (p.tentative === true) d.tentative = { from: rec.tentative ? rec.tentative.from : rec.holder };
                else if (p.tentative === false || c.role === 'model') { if (rec.tentative) d.tentative = false; }
                if (c.role === 'model') d.story = true;
                return moved(d);
            },
        },
        'item.update': {
            summary: 'Change a thing: name, sort, description, condition, owner (empty: nobody), how many, unit (empty: none), how many it holds (empty: no limit), open or shut, or confirm an outfit pick (tentative: false).',
            schema: 1,
            payload: z.strictObject({
                item: Ref, name: ItemName.optional(), sort: Text(60).optional(), detail: Text(2000).optional(), condition: Text(200).optional(),
                owner: z.union([Ref, z.literal('')]).optional(), qty: Qty.optional(), unit: Text(20).optional(), capacity: z.union([Qty, z.literal('')]).optional(),
                open: z.boolean().optional(), tentative: z.literal(false).optional(),
            }),
            permissions: ['owner', 'system', 'model'],
            plan: (c: Ctx, p: { item: string; name?: string; sort?: string; detail?: string; condition?: string; owner?: string; qty?: number; unit?: string; capacity?: number | ''; open?: boolean; tentative?: false }) => {
                const it = findItem(c, p.item, 'payload.item');
                if ('refuse' in it) return it;
                const rec: ItemRec = { ...c.state.items[it.id]! };
                for (const k of ['name', 'sort', 'detail', 'condition'] as const) if (p[k] !== undefined) rec[k] = p[k];
                if (p.owner !== undefined) {
                    if (p.owner === '') rec.owner = null;
                    else { const o = findActor(c, p.owner, 'payload.owner'); if ('refuse' in o) return o; rec.owner = o.id; }
                    if (rec.lent && rec.owner !== rec.lent.by) delete rec.lent;
                }
                if (p.qty !== undefined) {
                    if (p.qty > rec.qty && rec.holder?.kind === 'in') { const bad = checkContainer(c.state.items, rec.id, rec.holder, p.qty, 'payload.qty'); if (bad) return bad; }
                    rec.qty = p.qty;
                }
                if (p.unit !== undefined) { if (p.unit) rec.unit = p.unit; else delete rec.unit; }
                if (p.capacity !== undefined) {
                    if (p.capacity === '') delete rec.capacity;
                    else {
                        const has = inside(c.state.items, rec.id);
                        if (has > p.capacity) return no('payload.capacity', `the ${rec.name} already has ${has} in it: take some out before making it hold ${p.capacity}`);
                        rec.capacity = p.capacity;
                    }
                }
                if (p.open !== undefined) rec.open = p.open;
                if (p.tentative === false) delete rec.tentative;
                return { events: [{ type: 'item.changed', data: rec }] };
            },
        },
        'item.lend': {
            summary: 'Someone lends a thing (by: the lender, else its owner) to someone else, who now carries it; it stays the owner\'s. until: the story minute it is due back.',
            schema: 1, payload: z.strictObject({ item: Ref, to: Ref, by: Ref.optional(), until: z.number().int().min(0).optional() }),
            permissions: ['owner', 'player', 'system', 'model'],
            plan: (c: Ctx, p: { item: string; to: string; by?: string; until?: number }) => {
                const it = findItem(c, p.item, 'payload.item');
                if ('refuse' in it) return it;
                const to = findActor(c, p.to, 'payload.to');
                if ('refuse' in to) return to;
                const rec = c.state.items[it.id]!;
                let by = rec.owner;
                if (p.by) { const b = findActor(c, p.by, 'payload.by'); if ('refuse' in b) return b; by = b.id; }
                if (!by) return no('payload.by', `the ${rec.name} has no owner to lend it: say who lends it (by)`);
                if (by === to.id) return no('payload.to', `${aname(c, to.id)} cannot borrow their own ${rec.name}`);
                const t = now(c);
                if (p.until !== undefined && p.until <= (t ?? 0)) return no('payload.until', 'until must be later than now');
                const far = reachBlock(c, to.id, it.id, 'payload.to');
                if (far) return far;
                return moved({ item: it.id, from: rec.holder, to: { kind: 'carried', id: to.id }, lent: { to: to.id, by, since: t, ...(p.until !== undefined ? { until: p.until } : {}) } });
            },
        },
        'item.return': {
            summary: 'A borrowed thing goes back to whoever lent it (carried by them, or left at a place).',
            schema: 1, payload: z.strictObject({ item: Ref, at: Ref.optional() }), permissions: ['owner', 'player', 'system', 'model'],
            plan: (c: Ctx, p: { item: string; at?: string }) => {
                const it = findItem(c, p.item, 'payload.item');
                if ('refuse' in it) return it;
                const rec = c.state.items[it.id]!;
                if (!rec.lent) return no('payload.item', `the ${rec.name} is not lent to anyone`);
                let to: Holder = { kind: 'carried', id: rec.lent.by };
                if (p.at) { const f = c.read.select<{ id: string } | Refused>('place', 'find', p.at, 'payload.at'); if ('refuse' in f) return f; to = { kind: 'place', id: f.id }; }
                return moved({ item: it.id, from: rec.holder, to, lent: false });
            },
        },
        'item.split': {
            summary: 'Some of a stack goes elsewhere (two of the six beers): a new thing with that many, where it goes; the rest stays.',
            schema: 1, payload: z.strictObject({ item: Ref, qty: Amount, name: ItemName.optional(), to: To }), permissions: ['owner', 'player', 'system', 'model'],
            plan: (c: Ctx, p: { item: string; qty: number; name?: string; to: To }) => {
                const it = findItem(c, p.item, 'payload.item');
                if ('refuse' in it) return it;
                const rec = c.state.items[it.id]!;
                if (!(rec.qty > p.qty)) return no('payload.qty', `there ${rec.qty === 1 ? 'is' : 'are'} ${rec.qty} ${rec.name}: a split leaves some behind (to take all of it, move it)`);
                const to = resolveTo(c, p.to, 'payload.to');
                if ('refuse' in to) return to;
                const id = c.newId();
                const bad = checkContainer(c.state.items, id, to.holder, p.qty, 'payload.to', { from: it.id, qty: p.qty });
                if (bad) return bad;
                const part: ItemRec = { id, name: p.name ?? rec.name, sort: rec.sort, detail: rec.detail, condition: rec.condition, owner: rec.owner, qty: p.qty, holder: to.holder, ...(rec.unit ? { unit: rec.unit } : {}) };
                return { events: [{ type: 'item.changed', data: { ...rec, qty: rec.qty - p.qty } }, { type: 'item.created', data: part }] };
            },
        },
        'item.merge': {
            summary: 'Two stacks of the same thing, counted in the same unit, owned by the same person and lent to nobody, become one.',
            schema: 1, payload: z.strictObject({ item: Ref, into: Ref }), permissions: ['owner', 'player', 'system', 'model'],
            plan: (c: Ctx, p: { item: string; into: string }) => {
                const fa = findItem(c, p.item, 'payload.item');
                if ('refuse' in fa) return fa;
                const fb = findItem(c, p.into, 'payload.into');
                if ('refuse' in fb) return fb;
                if (fa.id === fb.id) return no('payload.into', 'a thing cannot be merged into itself');
                const a = c.state.items[fa.id]!, b = c.state.items[fb.id]!;
                if (thingKey(a.name) !== thingKey(b.name)) return no('payload.into', `${a.name} and ${b.name} are not the same thing`);
                if (a.owner !== b.owner) return no('payload.into', `${a.name} and ${b.name} belong to different people`);
                if (a.lent || b.lent) return no('payload.item', 'something lent is not merged with something else');
                if ((a.unit ?? '').toLowerCase() !== (b.unit ?? '').toLowerCase()) return no('payload.into', `${a.name} is counted in ${a.unit || 'pieces'} and ${b.name} in ${b.unit || 'pieces'}: they are not added up`);
                if (Object.values(c.state.items).some(x => (x.holder?.kind === 'in' || x.holder?.kind === 'on') && x.holder.id === a.id)) return no('payload.item', `something is in or on the ${a.name}: move it first`);
                const qty = a.qty + b.qty;
                const box = b.holder?.kind === 'in' ? c.state.items[b.holder.id] : undefined;
                if (box?.capacity !== undefined && inside(c.state.items, box.id, [a.id, b.id]) + qty > box.capacity) return no('payload.into', `the ${box.name} holds ${box.capacity}: ${qty} ${b.name} would not fit`);
                return { events: [{ type: 'item.changed', data: { ...b, qty } }, { type: 'item.removed', data: { id: a.id, from: a.holder, contents: [], to: null } }] };
            },
        },
        'item.remove': {
            summary: 'A thing leaves the story. What was in or on it stays where it was (a worn jacket\'s pockets go to the wearer\'s hands); it must fit there.',
            schema: 1, payload: z.strictObject({ item: Ref }), permissions: ['owner', 'system', 'model'],
            plan: (c: Ctx, p: { item: string }) => {
                const it = findItem(c, p.item, 'payload.item');
                if ('refuse' in it) return it;
                const rec = c.state.items[it.id]!;
                const spill: Holder | null = rec.holder?.kind === 'worn' ? { kind: 'carried', id: rec.holder.id } : rec.holder;
                const contents = Object.values(c.state.items).filter(x => (x.holder?.kind === 'in' || x.holder?.kind === 'on') && x.holder.id === it.id);
                if (spill?.kind === 'in' && contents.length) {
                    const box = c.state.items[spill.id]!;
                    if (box.capacity !== undefined && inside(c.state.items, box.id, [it.id]) + contents.reduce((n, x) => n + x.qty, 0) > box.capacity) {
                        return no('payload.item', `the ${box.name} holds ${box.capacity}: what is in the ${rec.name} would not fit. Take it out first`);
                    }
                }
                return { events: [{ type: 'item.removed', data: { id: it.id, from: rec.holder, contents: contents.map(x => x.id).sort(), to: spill } }] };
            },
        },
        'item.give': {
            summary: 'Someone carrying or wearing a thing hands it to another person in the same place (carried). The owner does not change.',
            schema: 1, payload: z.strictObject({ item: Ref, to: Ref }), permissions: ['owner', 'player', 'system', 'model'],
            plan: (c: Ctx, p: { item: string; to: string }) => {
                const it = findItem(c, p.item, 'payload.item');
                if ('refuse' in it) return it;
                const to = findActor(c, p.to, 'payload.to');
                if ('refuse' in to) return to;
                const h = c.state.items[it.id]!.holder;
                if (h?.kind !== 'carried' && h?.kind !== 'worn') return no('payload.item', 'nobody is holding that item');
                if (h.id === to.id) return no('payload.to', 'they already hold it');
                const [a, b] = [c.read.select<string | null>('place', 'placeOf', h.id), c.read.select<string | null>('place', 'placeOf', to.id)];
                if (a !== null && b !== null && a !== b) return no('payload.to', `out of reach: ${aname(c, h.id)} is in ${c.read.select<{ name: string }>('place', 'get', a).name} and ${aname(c, to.id)} is in ${c.read.select<{ name: string }>('place', 'get', b).name}`);
                return moved({ item: it.id, from: h, to: { kind: 'carried', id: to.id }, ...(c.role === 'model' ? { story: true as const } : {}) });
            },
        },
        'item.put': {
            summary: 'Put a thing inside another thing (a container), if it fits. Refused if the container is inside the thing.',
            schema: 1, payload: z.strictObject({ item: Ref, into: Ref }), permissions: ['owner', 'player', 'system', 'model'],
            plan: (c: Ctx, p: { item: string; into: string }) => {
                const it = findItem(c, p.item, 'payload.item');
                if ('refuse' in it) return it;
                const into = findItem(c, p.into, 'payload.into');
                if ('refuse' in into) return into;
                const h: Holder = { kind: 'in', id: into.id };
                const bad = checkContainer(c.state.items, it.id, h, null, 'payload.into');
                if (bad) return bad;
                return moved({ item: it.id, from: c.state.items[it.id]!.holder, to: h });
            },
        },
        'item.drop': {
            summary: 'Whoever carries or wears a thing puts it down in the place they are in.',
            schema: 1, payload: z.strictObject({ item: Ref }), permissions: ['owner', 'player', 'system', 'model'],
            plan: (c: Ctx, p: { item: string }) => {
                const it = findItem(c, p.item, 'payload.item');
                if ('refuse' in it) return it;
                const h = c.state.items[it.id]!.holder;
                if (h?.kind !== 'carried' && h?.kind !== 'worn') return no('payload.item', 'nobody is holding that item');
                const where = c.read.select<string | null>('place', 'placeOf', h.id);
                if (where === null) return no('payload.item', `${aname(c, h.id)} is not in any place`);
                return moved({ item: it.id, from: h, to: { kind: 'place', id: where } });
            },
        },
        'item.take': {
            summary: 'Someone picks up a thing lying in the place they are in.',
            schema: 1, payload: z.strictObject({ item: Ref, actor: Ref }), permissions: ['owner', 'player', 'system', 'model'],
            plan: (c: Ctx, p: { item: string; actor: string }) => {
                const it = findItem(c, p.item, 'payload.item');
                if ('refuse' in it) return it;
                const who = findActor(c, p.actor, 'payload.actor');
                if ('refuse' in who) return who;
                const h = c.state.items[it.id]!.holder;
                if (h?.kind !== 'place') return no('payload.item', 'that item is not lying anywhere');
                if (c.read.select<string | null>('place', 'placeOf', who.id) !== h.id) return no('payload.actor', `out of reach: it is in ${c.read.select<{ name: string }>('place', 'get', h.id).name}`);
                return moved({ item: it.id, from: h, to: { kind: 'carried', id: who.id }, ...(c.role === 'model' ? { story: true as const } : {}) });
            },
        },
    },
    events: {
        'item.created': { summary: 'A thing exists.', data: ItemRec, reduce: (s, d: ItemRec) => ({ items: { ...s.items, [d.id]: { ...d } } }), affected: (d: ItemRec) => [d.id] },
        'item.changed': { summary: 'A thing is now as given (where it is does not change).', data: ItemRec, reduce: (s, d: ItemRec) => ({ items: { ...s.items, [d.id]: { ...d } } }), affected: (d: ItemRec) => [d.id] },
        'item.moved': {
            summary: 'A thing has a new holder (or none). Out of anyone\'s hand unless hands says; no longer lent once back with the lender; story: a model moved it.',
            data: z.strictObject({
                item: z.string(), from: Holder.nullable(), to: Holder.nullable(), hands: z.union([z.literal(0), z.literal(1), z.literal(2)]).optional(),
                story: z.literal(true).optional(), tentative: z.union([z.strictObject({ from: Holder.nullable() }), z.literal(false)]).optional(), lent: z.union([Lent, z.literal(false)]).optional(),
            }),
            reduce: (s, d: Moved) => {
                const it: ItemRec = { ...s.items[d.item]!, holder: d.to };
                delete it.inHand; delete it.pocketed;
                if (d.lent === false) delete it.lent; else if (d.lent) it.lent = d.lent;
                if (it.lent && d.to && (d.to.kind === 'carried' || d.to.kind === 'worn') && d.to.id === it.lent.by) delete it.lent;
                if (d.hands === 0) it.pocketed = true; else if (d.hands) it.inHand = d.hands;
                if (d.tentative === false) delete it.tentative; else if (d.tentative) it.tentative = d.tentative;
                return { items: { ...s.items, [d.item]: it } };
            },
            affected: (d: Moved) => [d.item, ...(d.to ? [d.to.id] : [])],
        },
        'item.removed': {
            summary: 'A thing is gone; what was in or on it now has its holder.',
            data: z.strictObject({ id: z.string(), from: Holder.nullable(), contents: z.array(z.string()), to: Holder.nullable() }),
            reduce: (s, d: { id: string; contents: string[]; to: Holder | null }) => {
                const items = { ...s.items };
                delete items[d.id];
                for (const k of d.contents) items[k] = { ...items[k]!, holder: d.to ? { ...d.to } : null };
                return { items };
            },
            affected: (d: { id: string; contents: string[] }) => [d.id, ...d.contents],
        },
    },
    selectors: {
        exists: (s, id: string) => Object.hasOwn(s.items, id),
        get: (s, id: string) => s.items[id] ?? null,
        all: s => Object.values(s.items),
        find: (s, ref: string, field: string) => findOne(s.items, ref, 'item', field),
        heldBy: (s, id: string) => Object.values(s.items).filter(i => i.holder?.id === id).map(i => i.id),
        carriedBy: (s, who: string) => Object.values(s.items).filter(i => i.holder?.kind === 'carried' && i.holder.id === who),
        wornBy: (s, who: string) => Object.values(s.items).filter(i => i.holder?.kind === 'worn' && i.holder.id === who),
        at: (s, place: string) => Object.values(s.items).filter(i => i.holder?.kind === 'place' && i.holder.id === place),
        chain: (s, id: string) => chain(s.items, id),
    },
    hooks: [{
        on: 'place.removed',
        summary: 'Things lying in a place that is removed are nowhere now.',
        react: (c, d: { id: string }): Operation[] => c.read.select<ItemRec[]>('item', 'at', d.id).map(i => op('item.move', { item: i.id, to: { kind: 'nowhere' } })),
    }],
    invariants: (s, read) => {
        const out: string[] = [];
        const hands = new Map<string, number>();
        for (const i of Object.values(s.items)) {
            const h = i.holder;
            const exists = !h || (h.kind === 'in' || h.kind === 'on' ? Object.hasOwn(s.items, h.id) : read.select(h.kind === 'place' ? 'place' : 'actor', 'exists', h.id));
            if (!exists) out.push(`item ${i.id} is held by unknown ${h!.kind} ${h!.id}`);
            else if ((h?.kind === 'in' || h?.kind === 'on') && chain(s.items, i.id).broken) out.push(`item ${i.id} is inside itself or more than ${MAX_NEST} deep`);
            if (i.capacity !== undefined && inside(s.items, i.id) > i.capacity) out.push(`item ${i.id} holds more than its capacity`);
            if (i.inHand && h?.kind === 'carried') hands.set(h.id, (hands.get(h.id) ?? 0) + i.inHand);
            if ((i.inHand || i.pocketed) && h?.kind !== 'carried') out.push(`item ${i.id} is in hand or pocketed but not carried`);
            if (i.owner !== null && !read.select('actor', 'exists', i.owner)) out.push(`item ${i.id} is owned by unknown actor ${i.owner}`);
            if (i.lent && (!read.select('actor', 'exists', i.lent.to) || !read.select('actor', 'exists', i.lent.by))) out.push(`item ${i.id} is lent between unknown actors`);
        }
        for (const [who, n] of hands) if (n > HANDS) out.push(`actor ${who} holds things in ${n} hands`);
        return out;
    },
    modelView: s => Object.values(s.items).map(i => ({ id: i.id, name: i.name, holder: i.holder, qty: i.qty, ...(i.unit ? { unit: i.unit } : {}), ...(i.sort ? { sort: i.sort } : {}), ...(i.condition ? { condition: i.condition } : {}) })),
    modelFields: ['id', 'name', 'holder', 'qty', 'unit', 'sort', 'condition'],
    migration: {
        summary: 'Up: held by an actor becomes carried, held by an item becomes in it; every thing gets no sort, description or condition and a count of one. Down: carried or worn becomes held by the actor, in or on becomes held by the item; everything else is dropped.',
        up: (prev: unknown) => {
            const s = prev as { items: Record<string, { id: string; name: string; holder: { kind: 'actor' | 'place' | 'item'; id: string } | null; owner: string | null }> };
            const kind = { actor: 'carried', place: 'place', item: 'in' } as const;
            return { items: Object.fromEntries(Object.entries(s.items).map(([k, i]) => [k, { id: i.id, name: i.name, sort: '', detail: '', condition: '', owner: i.owner, qty: 1, holder: i.holder ? { kind: kind[i.holder.kind], id: i.holder.id } : null }])) };
        },
        down: (cur: unknown) => {
            const s = cur as State;
            const kind = { carried: 'actor', worn: 'actor', place: 'place', in: 'item', on: 'item' } as const;
            return { items: Object.fromEntries(Object.entries(s.items).map(([k, i]) => [k, { id: i.id, name: i.name, holder: i.holder ? { kind: kind[i.holder.kind], id: i.holder.id } : null, owner: i.owner }])) };
        },
    },
    examples: (() => {
        const robin = [op('actor.create', { name: 'Robin' }), op('place.create', { name: 'Kitchen' }, 2), op('place.move', { actor: 'Robin', to: 'Kitchen' })];
        const two = [...robin, op('actor.create', { name: 'Sam' }), op('place.move', { actor: 'Sam', to: 'Kitchen' })];
        const mug = op('item.create', { name: 'mug', holder: { kind: 'carried', ref: 'Robin' }, owner: 'Robin' }, 2);
        return [
            { name: 'a mug in Robin\'s hand', setup: robin, ops: [mug], expect: 'ok' as const },
            { name: 'a model naming a mug the story has is told to move it', role: 'model' as const, setup: [...robin, mug], ops: [op('item.create', { name: 'Mug', holder: { kind: 'place', ref: 'Kitchen' } }, 2)], expect: 'refused' as const },
            { name: 'golden handoff: Robin gives Sam the mug in the kitchen; Robin still owns it', setup: [...two, mug], ops: [op('item.give', { item: 'mug', to: 'Sam' })], expect: 'ok' as const },
            { name: 'no handoff through a wall', setup: [...two, op('place.create', { name: 'Garden' }, 2), op('place.move', { actor: 'Sam', to: 'Garden' }), mug], ops: [op('item.give', { item: 'mug', to: 'Sam' })], expect: 'refused' as const },
            { name: 'ambiguous item: two mugs, refused with both as candidates', setup: [...two, mug, op('item.create', { name: 'Mug', holder: { kind: 'carried', ref: 'Robin' } }, 2)], ops: [op('item.give', { item: 'mug', to: 'Sam' })], expect: 'ambiguous' as const },
            { name: 'a box goes in a bag; the bag cannot then go in the box', setup: [...robin, op('item.create', { name: 'bag', holder: { kind: 'carried', ref: 'Robin' } }, 2), op('item.create', { name: 'box' }, 2), op('item.put', { item: 'box', into: 'bag' })], ops: [op('item.put', { item: 'bag', into: 'box' })], expect: 'refused' as const },
            { name: 'put a box in a bag', setup: [...robin, op('item.create', { name: 'bag' }, 2), op('item.create', { name: 'box' }, 2)], ops: [op('item.put', { item: 'box', into: 'bag' })], expect: 'ok' as const },
            { name: 'drop the keys, then pick them up', setup: [...robin, op('item.create', { name: 'keys', holder: { kind: 'carried', ref: 'Robin' } }, 2)], ops: [op('item.drop', { item: 'keys' }), op('item.take', { item: 'keys', actor: 'Robin' })], expect: 'ok' as const },
            { name: 'no pickup from another room', setup: [...robin, op('place.create', { name: 'Hall' }, 2), op('item.create', { name: 'keys', holder: { kind: 'place', ref: 'Hall' } }, 2)], ops: [op('item.take', { item: 'keys', actor: 'Robin' })], expect: 'refused' as const },
            { name: 'the mug in both hands', setup: [...robin, mug], ops: [op('item.move', { item: 'mug', to: { kind: 'carried', ref: 'Robin' }, hands: 2 })], expect: 'ok' as const },
            { name: 'two hands are all anyone has', setup: [...robin, mug, op('item.create', { name: 'tray', holder: { kind: 'carried', ref: 'Robin' } }, 2), op('item.move', { item: 'tray', to: { kind: 'carried', ref: 'Robin' }, hands: 2 })], ops: [op('item.move', { item: 'mug', to: { kind: 'carried', ref: 'Robin' }, hands: 1 })], expect: 'refused' as const },
            { name: 'the mug is chipped now', setup: [...robin, mug], ops: [op('item.update', { item: 'mug', condition: 'chipped' })], expect: 'ok' as const },
            { name: 'Robin lends Sam the mug, and Sam gives it back', setup: [...two, mug], ops: [op('item.lend', { item: 'mug', to: 'Sam' }), op('item.return', { item: 'mug' })], expect: 'ok' as const },
            { name: 'nothing to return', setup: [...robin, mug], ops: [op('item.return', { item: 'mug' })], expect: 'refused' as const },
            { name: 'two of the six beers', setup: [...robin, op('item.create', { name: 'beer', qty: 6, holder: { kind: 'place', ref: 'Kitchen' } }, 2)], ops: [op('item.split', { item: 'beer', qty: 2, to: { kind: 'carried', ref: 'Robin' } })], expect: 'ok' as const },
            { name: 'a split leaves some behind', setup: [...robin, op('item.create', { name: 'beer', qty: 2 }, 2)], ops: [op('item.split', { item: 'beer', qty: 2, to: { kind: 'carried', ref: 'Robin' } })], expect: 'refused' as const },
            { name: 'the beers go back with the others', setup: [...robin, op('item.create', { name: 'beer', qty: 4 }, 2), op('item.create', { name: 'two beers', qty: 2 }, 2)], ops: [op('item.merge', { item: 'two beers', into: 'beer' })], expect: 'ok' as const },
            { name: 'a mug and a beer are not the same thing', setup: [...robin, mug, op('item.create', { name: 'beer', owner: 'Robin' }, 2)], ops: [op('item.merge', { item: 'mug', into: 'beer' })], expect: 'refused' as const },
            { name: 'the bin bag goes; what was in it stays', setup: [...robin, op('item.create', { name: 'bin bag', holder: { kind: 'place', ref: 'Kitchen' } }, 2), op('item.create', { name: 'peel', holder: { kind: 'in', ref: 'bin bag' } }, 2)], ops: [op('item.remove', { item: 'bin bag' })], expect: 'ok' as const },
            { name: 'a jar that holds one', setup: [...robin, op('item.create', { name: 'jar', capacity: 1 }, 2), op('item.create', { name: 'coin', qty: 2 }, 2)], ops: [op('item.put', { item: 'coin', into: 'jar' })], expect: 'refused' as const },
        ];
    })(),
};

/**
 * Item 2.1.0 (P06.5, legacy settleHands, setDownHeld, offscreenUpkeep): what time does to things people hold. Something
 * carried (not put away) for 12 story hours is set down where its holder is; cups, food and the like within 30 minutes
 * of being picked up (phones, bags and keys stay in hand). After a night or most of a day, yesterday's clothes go back to
 * the person's bedroom (the meter module's upkeep decides when; glasses and jewelry stay on). Each move is stamped with
 * its story time, so every module's moves count.
 */
const Time = z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}$/);
const Since = z.strictObject({ movedAt: Time, heldAt: Time.optional() });
const State210 = z.strictObject({ items: z.record(z.string(), ItemRec), since: z.record(z.string(), Since) });
type State210 = z.infer<typeof State210>;
const PUT_DOWN = /\b(soap|shampoo|conditioner|sponge|loofah|washcloth|lotion|lighter|tea|coffee|mug|cup|glass|drink|beer|wine|whiskey|vodka|shot|bottle|can|soda|water|juice|plate|bowl|sandwich|snack|toast|food|cushion|pillow|cards?|deck|pen|remote|towel|book|magazine)\b/i;
const KEEP = /\b(phone|bag|purse|wallet|keys?|backpack|watch|vape|camera)\b/i;
const mins = (a: string, b: string) => (Date.parse(`${b}Z`) - Date.parse(`${a}Z`)) / 60000;
const placeOf = (read: PlanCtx<State>['read'], who: string): string | null => (read.has('place') ? read.select<string | null>('place', 'placeOf', who) : null);
/** What the time pass sets down at `to`: carried for 12 hours, then cups and the like after 30 minutes. */
function settling(s: State210, read: PlanCtx<State>['read'], to: string): Moved[] {
    const out: Moved[] = [];
    const gone = new Set<string>();
    for (const it of Object.values(s.items)) {
        const t = s.since[it.id];
        if (it.holder?.kind !== 'carried' || it.pocketed || !t || mins(t.movedAt, to) < 12 * 60) continue;
        const where = placeOf(read, it.holder.id);
        out.push({ item: it.id, from: it.holder, to: where ? { kind: 'place', id: where } : null });
        gone.add(it.id);
    }
    for (const it of Object.values(s.items)) {
        // Put away (a pocket, a bag) stays, as for the 12 hours: v1 set it down too and left it marked put away.
        if (gone.has(it.id) || it.holder?.kind !== 'carried' || it.pocketed || !PUT_DOWN.test(it.name) || KEEP.test(it.name)) continue;
        const t = s.since[it.id];
        if (t?.heldAt && mins(t.heldAt, to) < 30) continue;
        const where = placeOf(read, it.holder.id);
        if (where) out.push({ item: it.id, from: it.holder, to: { kind: 'place', id: where } });
    }
    return out;
}
/** Yesterday's clothes: each person's worn things (not glasses or jewelry) go to their bedroom, else where they are. */
export function changingClothes(items: readonly ItemRec[], read: PlanCtx<State>['read']): Moved[] {
    const places = read.has('place') ? read.select<Array<{ id: string; name: string }>>('place', 'all') : [];
    const nm = (p: { name: string }) => p.name.toLowerCase().replace(/[’']/g, "'");
    const beds = places.filter(p => /bedroom/i.test(p.name));
    const out: Moved[] = [];
    for (const a of read.select<Array<{ id: string; name: string }>>('actor', 'all')) {
        const first = a.name.split(' ')[0]!.toLowerCase();
        const bed = beds.find(p => nm(p).startsWith(`${first}'s`)) ?? beds.find(p => new RegExp(`\\b${first.replace(/[^a-z0-9]/g, '')}\\b`).test(nm(p)) && /'s bedroom/.test(nm(p)));
        const where = bed?.id ?? placeOf(read, a.id);
        for (const it of items) {
            if (it.holder?.kind !== 'worn' || it.holder.id !== a.id || STAYS_ON.test(`${it.name} ${it.sort}`)) continue;
            out.push({ item: it.id, from: it.holder, to: where ? { kind: 'place', id: where } : null });
        }
    }
    return out;
}
const wrapReduce = <D>(r: (s: State, d: D) => State) => (s: State210, d: D): State210 => ({ ...r(s, d), since: s.since });
const nowAt = (read: PlanCtx<State>['read']) => read.select<string>('clock', 'at');

export const item210: ModuleDef<State210> = {
    ...(item200 as unknown as ModuleDef<State210>), version: '2.1.0',
    summary: 'Things carried, worn, in a place or in or on another thing; counts, units and capacity; hands; lending; tentative outfit picks; set down when held too long. Moving never changes the owner.',
    requires: { ...item200.requires, clock: '^2.0.0' },
    state: State210, initial: { items: {}, since: {} },
    commands: {
        ...(item200.commands as unknown as ModuleDef<State210>['commands']),
        'item.stamp': {
            summary: 'When things last moved, and when something carried was picked up (the engine, after each move).',
            schema: 1, payload: z.strictObject({ items: z.array(z.string()).min(1).max(500) }), permissions: ['system'],
            plan: (c: PlanCtx<State210>, p: { items: string[] }) => {
                const at = nowAt(c.read);
                const list = p.items.filter(id => c.state.items[id]).map(id => ({ id, held: c.state.items[id]!.holder?.kind === 'carried' }));
                return list.length ? { events: [{ type: 'item.stamped', data: { at, items: list } }] } : {};
            },
        },
        'item.settle': {
            summary: 'Time passed: what was carried for 12 hours, and cups, food and the like after 30 minutes, are set down where their holder is (the engine).',
            schema: 1, payload: z.strictObject({}), permissions: ['system'],
            plan: (c: PlanCtx<State210>) => ({ events: settling(c.state, c.read, nowAt(c.read)).map(d => ({ type: 'item.moved', data: d })) }),
        },
        'item.changeClothes': {
            summary: 'After a night or most of a day, yesterday\'s clothes go back to each person\'s bedroom (the engine, from the meter module\'s upkeep).',
            schema: 1, payload: z.strictObject({}), permissions: ['system'],
            plan: (c: PlanCtx<State210>) => ({ events: changingClothes(Object.values(c.state.items), c.read).map(d => ({ type: 'item.moved', data: d })) }),
        },
    },
    events: {
        ...Object.fromEntries(Object.entries(item200.events).map(([k, e]) => [k, { ...e, reduce: wrapReduce(e.reduce as (s: State, d: unknown) => State) }])),
        'item.removed': { ...item200.events['item.removed']!, reduce: (s: State210, d: { id: string; contents: string[]; to: Holder | null }) => {
            const next = (item200.events['item.removed']!.reduce as (s: State, d: unknown) => State)(s, d);
            const since = { ...s.since }; delete since[d.id];
            return { ...next, since };
        } },
        'item.stamped': {
            summary: 'When things last moved.',
            data: z.strictObject({ at: Time, items: z.array(z.strictObject({ id: z.string(), held: z.boolean() })) }),
            reduce: (s: State210, d: { at: string; items: Array<{ id: string; held: boolean }> }) => ({ ...s, since: { ...s.since, ...Object.fromEntries(d.items.map(x => [x.id, x.held ? { movedAt: d.at, heldAt: d.at } : { movedAt: d.at }])) } }),
            affected: (d: { items: Array<{ id: string }> }) => d.items.map(x => x.id),
        },
    } as unknown as ModuleDef<State210>['events'],
    selectors: { ...(item200.selectors as unknown as ModuleDef<State210>['selectors']), state: (s: State210) => s, since: (s: State210, id: string) => s.since[id] ?? null },
    hooks: [
        ...(item200.hooks ?? []),
        { on: 'item.created', summary: 'A new thing is stamped with the story time.', react: (_c, d: ItemRec) => [op('item.stamp', { items: [d.id] })] },
        { on: 'item.moved', summary: 'A move is stamped with the story time.', react: (c, d: Moved) => (c.read.select('item', 'exists', d.item) ? [op('item.stamp', { items: [d.item] })] : []) },
        { on: 'clock.advanced', summary: 'Things held too long are set down.', react: c => (settling(c.read.select<State210>('item', 'state'), c.read, nowAt(c.read)).length ? [op('item.settle', {})] : []) },
    ],
    modelView: item200.modelView as unknown as ModuleDef<State210>['modelView'],
    migration: {
        summary: 'Up from 2.0.0: the same things, none stamped yet (set down only once moved again). Down: the stamps are dropped.',
        up: (prev: unknown) => ({ ...(structuredClone(prev) as State), since: {} }),
        down: (cur: unknown) => { const { since: _s, ...rest } = structuredClone(cur) as State210; return rest; },
    },
    examples: [
        ...(item200.examples as unknown as ModuleDef<State210>['examples']),
        { name: 'only the engine sets things down', ops: [op('item.settle', {})], expect: 'forbidden' },
        { name: 'only the engine stamps moves', ops: [op('item.stamp', { items: ['x1'] })], expect: 'forbidden' },
        { name: 'only the engine changes their clothes', ops: [op('item.changeClothes', {})], expect: 'forbidden' },
    ],
};
