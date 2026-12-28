// Floorplan 1.0.0 (P06.4, legacy plan.set): a building's plan, drawn by the world or by hand. Levels; room outlines on
// a level (private, capacity); furniture spots placed in their room (seat, storage, surface, bed, light); portals
// between rooms (doors and windows must be the place module's own doors; stairs join levels, openings may); the room
// you come in by; and a picture underneath only with an explicit calibration (a picture alone is never the geometry).
// The whole plan is replaced each time, and refused, with what is wrong, when it does not check out: an outline that
// crosses itself or has no area, a spot drawn outside its room or not in it in the story, a room with no way in.
// What a viewer sees on the plan (planView, the drawing) is the client's (P11). Follows Continuum Next 0.99.160
// (src/state/floorplan.js plan.set, validatePlan).
import { z } from 'zod';
import type { ModuleDef, PlanCtx, Reader, Refusal } from '@cn2/core';
import { Ref, no, op } from './shared.ts';

const P = z.tuple([z.number(), z.number()]);
type Pt = [number, number];
const PORTALS = ['door', 'window', 'stairs', 'opening'] as const;
const ANCHORS = ['seat', 'storage', 'surface', 'bed', 'light'] as const;
const Level = z.strictObject({ id: z.string(), name: z.string(), z: z.number() });
const Room = z.strictObject({ level: z.string(), polygon: z.array(P).min(3).max(64), private: z.literal(true).optional(), capacity: z.number().int().optional() });
const Anchor = z.strictObject({ room: z.string(), at: P, kind: z.enum(ANCHORS) });
const Portal = z.strictObject({ kind: z.enum(PORTALS), between: z.tuple([z.string(), z.string()]), at: P, private: z.literal(true).optional() });
const Underlay = z.strictObject({ url: z.string(), calibration: z.strictObject({ scale: z.number(), offset: P, rotation: z.number() }).optional() });
const Plan = z.strictObject({ levels: z.array(Level).max(12), rooms: z.record(z.string(), Room), anchors: z.record(z.string(), Anchor), portals: z.array(Portal).max(80), entrance: z.string().optional(), underlay: Underlay.optional() });
type Plan = z.infer<typeof Plan>;
const State = z.strictObject({ plans: z.record(z.string(), Plan) });
type State = z.infer<typeof State>;
type Ctx = PlanCtx<State>;
type PlaceRec = { id: string; name: string; parent: string | null };

// ---------- geometry ----------
function inside([x, y]: Pt, polygon: Pt[]) {
    let hit = false;
    for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
        const [xi, yi] = polygon[i]!, [xj, yj] = polygon[j]!;
        if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) hit = !hit;
    }
    return hit;
}
const cross = (a: Pt, b: Pt, c: Pt) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
function segmentsCross(p1: Pt, p2: Pt, p3: Pt, p4: Pt) {
    const d1 = cross(p3, p4, p1), d2 = cross(p3, p4, p2), d3 = cross(p1, p2, p3), d4 = cross(p1, p2, p4);
    return ((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0));
}
function selfIntersects(polygon: Pt[]) {
    const n = polygon.length;
    for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
        if (Math.abs(i - j) <= 1 || (i === 0 && j === n - 1)) continue;
        if (segmentsCross(polygon[i]!, polygon[(i + 1) % n]!, polygon[j]!, polygon[(j + 1) % n]!)) return true;
    }
    return false;
}
function area(polygon: Pt[]) {
    let a = 0;
    for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) a += (polygon[j]![0] + polygon[i]![0]) * (polygon[j]![1] - polygon[i]![1]);
    return Math.abs(a / 2);
}
const pt = (v: Pt): Pt => [Math.round(v[0] * 100) / 100, Math.round(v[1] * 100) / 100];

/** Problems with a plan, in words (empty: fine). */
function validate(r: Reader, plan: Plan) {
    const out: string[] = [];
    const place = (id: string) => r.select<PlaceRec | null>('place', 'get', id);
    const nm = (id: string) => place(id)?.name ?? id;
    const levels = new Set(plan.levels.map(l => l.id));
    if (!levels.size) out.push('no levels');
    for (const [room, x] of Object.entries(plan.rooms)) {
        if (!levels.has(x.level)) out.push(`${nm(room)}: level ${x.level} is not in the plan`);
        if (selfIntersects(x.polygon)) out.push(`${nm(room)}: its outline crosses itself`);
        if (area(x.polygon) < 0.01) out.push(`${nm(room)}: its outline has no area`);
    }
    for (const [spot, a] of Object.entries(plan.anchors)) {
        const room = plan.rooms[a.room];
        if (!room) { out.push(`${nm(spot)}: its room ${a.room} is not drawn`); continue; }
        if (!inside(a.at, room.polygon)) out.push(`${nm(spot)}: it is drawn outside ${nm(a.room)}`);
        if (place(spot)?.parent !== a.room) out.push(`${nm(spot)}: in the story it is not in ${nm(a.room)}`);
    }
    for (const p of plan.portals) {
        const [a, b] = p.between;
        const ra = plan.rooms[a], rb = plan.rooms[b];
        if (!ra || !rb) { out.push(`a ${p.kind} joins ${a} and ${b}, which are not both drawn`); continue; }
        if (p.kind === 'stairs' ? ra.level === rb.level : ra.level !== rb.level && p.kind !== 'opening') out.push(`the ${p.kind} between ${nm(a)} and ${nm(b)}: ${p.kind === 'stairs' ? 'stairs join different levels' : 'they are on different levels'}`);
        if ((p.kind === 'door' || p.kind === 'window') && !r.select<unknown>('place', 'doorOn', a, b)) out.push(`the ${p.kind} between ${nm(a)} and ${nm(b)} is not a door in the story (place.door)`);
    }
    const rooms = Object.keys(plan.rooms);
    if (rooms.length) {
        const start = plan.entrance ?? rooms[0]!;
        const seen = new Set([start]);
        for (let grew = true; grew;) {
            grew = false;
            for (const p of plan.portals) {
                if (p.kind === 'window') continue;
                const [a, b] = p.between;
                if (seen.has(a) && !seen.has(b)) { seen.add(b); grew = true; }
                if (seen.has(b) && !seen.has(a)) { seen.add(a); grew = true; }
            }
        }
        for (const x of rooms) if (!seen.has(x)) out.push(`${nm(x)}: no way in from ${nm(start)}`);
    }
    if (plan.underlay && !plan.underlay.calibration) out.push('the picture underneath has no calibration: a picture alone does not give the geometry');
    return out;
}

const RoomIn = z.strictObject({ level: z.union([z.string().max(40), z.number()]).optional(), polygon: z.array(P).min(3).max(64), private: z.boolean().optional(), capacity: z.number().optional() });
const AnchorIn = z.strictObject({ room: Ref, at: P, kind: z.string().max(20).optional() });
const PortalIn = z.strictObject({ kind: z.string().max(20), between: z.tuple([Ref, Ref]), at: P, private: z.boolean().optional() });
type In = {
    building: string; remove?: boolean; levels?: Array<{ id?: string | number; name?: string; z?: number }>; entrance?: string;
    rooms?: Record<string, z.infer<typeof RoomIn>>; anchors?: Record<string, z.infer<typeof AnchorIn>>; portals?: Array<z.infer<typeof PortalIn>>;
    underlay?: { url?: string; calibration?: { scale?: number; offset?: [number, number]; rotation?: number } };
};

export const floorplan: ModuleDef<State> = {
    id: 'floorplan', version: '1.0.0', engine: '^1.0.0',
    summary: 'A building\'s plan: levels, room outlines, furniture spots, doors, windows, stairs and openings, checked against the story.',
    requires: { place: '^1.2.0' },
    state: State, initial: { plans: {} },
    commands: {
        'floorplan.set': {
            summary: 'A building\'s plan (replaces the whole plan; remove: true takes it away): levels, rooms (a place: level, polygon, private, capacity), anchors (a spot: room, at, kind), portals (kind, between, at, private), entrance, underlay (url, calibration). Refused, with what is wrong, when it does not check out. By the world or by hand.',
            schema: 1,
            payload: z.strictObject({
                building: Ref, remove: z.boolean().optional(), levels: z.array(z.strictObject({ id: z.union([z.string().max(40), z.number()]).optional(), name: z.string().max(400).optional(), z: z.number().optional() })).max(100).optional(),
                entrance: Ref.optional(), rooms: z.record(z.string(), RoomIn).optional(), anchors: z.record(z.string(), AnchorIn).optional(), portals: z.array(PortalIn).max(400).optional(),
                underlay: z.strictObject({ url: z.string().max(4000).optional(), calibration: z.strictObject({ scale: z.number().optional(), offset: P.optional(), rotation: z.number().optional() }).optional() }).optional(),
            }),
            permissions: ['owner', 'player', 'system'],
            plan: (c: Ctx, p: In) => {
                const find = (ref: string, field: string) => c.read.select<{ id: string } | { refuse: Refusal }>('place', 'find', ref, field);
                const b = find(p.building, 'payload.building');
                if ('refuse' in b) return b;
                if (p.remove) return c.state.plans[b.id] ? { events: [{ type: 'floorplan.removed', data: { building: b.id } }] } : {};
                const levels = (p.levels ?? []).slice(0, 12).map((l, i) => ({ id: String(l.id ?? i), name: String(l.name ?? `Level ${i + 1}`).slice(0, 40), z: l.z ?? i }));
                const plan: Plan = { levels, rooms: {}, anchors: {}, portals: [] };
                if (p.entrance) { const e = find(p.entrance, 'payload.entrance'); if ('refuse' in e) return e; plan.entrance = e.id; }
                for (const [ref, x] of Object.entries(p.rooms ?? {})) {
                    const f = find(ref, `payload.rooms.${ref}`); if ('refuse' in f) return f;
                    plan.rooms[f.id] = { level: String(x.level ?? levels[0]?.id ?? '0'), polygon: x.polygon.map(pt), ...(x.private ? { private: true as const } : {}), ...(x.capacity != null ? { capacity: Math.max(1, Math.min(500, Math.round(x.capacity) || 1)) } : {}) };
                }
                for (const [ref, a] of Object.entries(p.anchors ?? {})) {
                    const f = find(ref, `payload.anchors.${ref}`); if ('refuse' in f) return f;
                    const room = find(a.room, `payload.anchors.${ref}.room`); if ('refuse' in room) return room;
                    plan.anchors[f.id] = { room: room.id, at: pt(a.at), kind: (ANCHORS as readonly string[]).includes(a.kind ?? '') ? a.kind as typeof ANCHORS[number] : 'surface' };
                }
                for (const x of (p.portals ?? []).slice(0, 80)) {
                    if (!(PORTALS as readonly string[]).includes(x.kind)) return no('payload.portals', `portal kind must be one of ${PORTALS.join(', ')}`);
                    const a = find(x.between[0], 'payload.portals'); if ('refuse' in a) return a;
                    const bb = find(x.between[1], 'payload.portals'); if ('refuse' in bb) return bb;
                    plan.portals.push({ kind: x.kind as typeof PORTALS[number], between: [a.id, bb.id], at: pt(x.at), ...(x.private ? { private: true as const } : {}) });
                }
                if (p.underlay) {
                    const u = p.underlay, k = u.calibration;
                    plan.underlay = { url: (u.url ?? '').slice(0, 300), ...(k ? { calibration: { scale: k.scale || 1, offset: pt(k.offset ?? [0, 0]), rotation: k.rotation || 0 } } : {}) };
                }
                const problems = validate(c.read, plan);
                if (problems.length) return no('payload', `The plan does not check out: ${problems.slice(0, 6).join('; ')}${problems.length > 6 ? `; and ${problems.length - 6} more` : ''}`);
                return { events: [{ type: 'floorplan.drawn', data: { building: b.id, plan } }] };
            },
        },
    },
    events: {
        'floorplan.drawn': { summary: 'A building\'s plan is as given.', data: z.strictObject({ building: z.string(), plan: Plan }), reduce: (s, d: { building: string; plan: Plan }) => ({ ...s, plans: { ...s.plans, [d.building]: d.plan } }) },
        'floorplan.removed': { summary: 'A building\'s plan was taken away.', data: z.strictObject({ building: z.string() }), reduce: (s, d: { building: string }) => { const plans = { ...s.plans }; delete plans[d.building]; return { ...s, plans }; } },
    },
    selectors: {
        plans: s => s.plans,
        plan: (s, building: string) => s.plans[building] ?? null,
    },
    invariants: (s, read) => Object.keys(s.plans).filter(k => !read.select<boolean>('place', 'exists', k)).map(k => `a plan for unknown place ${k}`),
    modelView: () => ({}), modelFields: [],
    examples: (() => {
        const flat = [op('place.create', { name: 'Flat' }, 2), op('place.create', { name: 'Hall', parent: 'Flat' }, 2), op('place.create', { name: 'Kitchen', parent: 'Flat' }, 2)];
        const sq = (x: number) => [[x, 0], [x + 4, 0], [x + 4, 4], [x, 4]];
        return [
            { name: 'a flat with a hall and an open kitchen', setup: flat, ops: [op('floorplan.set', { building: 'Flat', levels: [{ id: 'g', name: 'Ground' }], rooms: { Hall: { polygon: sq(0) }, Kitchen: { polygon: sq(4) } }, portals: [{ kind: 'opening', between: ['Hall', 'Kitchen'], at: [4, 2] }] })], expect: 'ok' as const },
            { name: 'the kitchen has no way in', setup: flat, ops: [op('floorplan.set', { building: 'Flat', levels: [{ id: 'g' }], rooms: { Hall: { polygon: sq(0) }, Kitchen: { polygon: sq(4) } } })], expect: 'refused' as const },
            { name: 'drawn by the world or by hand', role: 'model' as const, setup: flat, ops: [op('floorplan.set', { building: 'Flat', remove: true })], expect: 'forbidden' as const },
        ];
    })(),
};
