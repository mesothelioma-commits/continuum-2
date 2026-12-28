// Place 1.2.0 (P06.1, legacy geography): places inside places (a nightstand in a bedroom in a flat in a city), what
// sort of place each is, seats and arm's reach, places the player has not found yet, doors between places, and the
// city map. Each actor is in at most one place. How two places relate (same, near or apart) follows the legacy rules
// (Continuum Next 0.99.160, src/state/space.js): a spot right in a room is that room; two rooms of one building are
// near; places that share only a city are apart.
//
// Place 1.3.0 (ce9ebc9 audit A07, gameplay obligation G07): the same, except that a name is unique among the places in
// one parent, not across the whole map, so two homes can each have a Kitchen. A place is named by its id, its name, or
// a path of names ("South/Kitchen"); a name two places share is refused with each as a candidate, named by its path.
// 1.2.0 keeps its rule for the histories recorded with it; updating migrates the places unchanged, and rolling back
// is refused while two places share a name.
//
// Place 1.2.1 and 1.3.1 (P06.4): the same as 1.2.0 and 1.3.0, and someone can be nowhere again (place.leave), so a
// person who leaves the story takes their place in it with them. The state is unchanged both ways.
import { z } from 'zod';
import type { ModuleDef, Operation, PlanCtx } from '@cn2/core';
import { Ref, Text, findOne, no, op, same } from './shared.ts';

const PlaceName = z.string().trim().min(1).max(120);
const Kind = z.enum(['indoor', 'outdoor']);
const DOOR_KINDS = ['door', 'window', 'archway', 'gate', 'hatch'] as const;
const DOOR_STATES = ['open', 'closed', 'locked'] as const;
const Point = z.tuple([z.number().finite(), z.number().finite()]);
const Polygon = z.array(Point).min(3).max(64);
const Street = z.strictObject({ name: Text(60).optional(), path: z.array(Point).max(200), kind: z.enum(['street', 'avenue', 'alley', 'highway', 'path']).optional() });

const PlaceRec = z.strictObject({
    id: z.string(), name: z.string(), kind: Kind, parent: z.string().nullable(), sort: z.string(), detail: z.string(),
    seats: z.number().int().min(0).max(50).optional(), reach: z.array(z.string()).optional(), hidden: z.literal(true).optional(),
});
type PlaceRec = z.infer<typeof PlaceRec>;
const DoorRec = z.strictObject({
    id: z.string(), a: z.string(), b: z.string(), name: z.string(), kind: z.enum(DOOR_KINDS), state: z.enum(DOOR_STATES),
    see: z.enum(['clear', 'opaque']), sound: z.enum(['open', 'muffled', 'blocks']),
});
type DoorRec = z.infer<typeof DoorRec>;
const CityMap = z.strictObject({
    districts: z.record(z.string(), z.array(Point)), streets: z.array(z.strictObject({ name: z.string(), path: z.array(Point), kind: z.string() })),
    traffic: z.enum(['light', 'normal', 'heavy']).optional(),
});
type CityMap = z.infer<typeof CityMap>;
const State = z.strictObject({ places: z.record(z.string(), PlaceRec), at: z.record(z.string(), z.string()), doors: z.record(z.string(), DoorRec), map: CityMap.nullable() });
type State = z.infer<typeof State>;
type Ctx = PlanCtx<State>;
const Settings = z.strictObject({ arrivalPlace: PlaceName.optional() });

/** Kinds of place that hold many homes: sharing one of them does not make two rooms the same home's. */
const WIDE = new Set(['city', 'town', 'district', 'region', 'neighborhood', 'country']);
const DWELLING = /apartment|house|home|flat|building|cabin|condo|studio/i;

/** A place and its parents, innermost first (bounded, so a damaged record cannot hang it). */
export function up(s: State, id: string | null): string[] {
    const out: string[] = [];
    for (let x = id, n = 0; x && s.places[x] && n < 20; x = s.places[x]!.parent, n++) out.push(x);
    return out;
}
/** 'same', 'near', 'apart' or 'unknown' (legacy placeRelation). */
export function relation(s: State, a: string | null, b: string | null): 'same' | 'near' | 'apart' | 'unknown' {
    if (!a || !b) return 'unknown';
    if (a === b) return 'same';
    const ua = up(s, a), ub = up(s, b), ia = ua.indexOf(b), ib = ub.indexOf(a);
    if (ia === 1 || ib === 1) {
        const outer = ia === 1 ? b : a;
        return DWELLING.test(s.places[outer]?.sort ?? '') ? 'near' : 'same';
    }
    if (ia > 1 || ib > 1) return 'near';
    const building = new Set(ua.filter(x => s.places[x]!.parent && !WIDE.has(s.places[x]!.sort)));
    return ub.some(x => building.has(x)) ? 'near' : 'apart';
}
const doorBetween = (s: State, a: string, b: string): DoorRec | null => Object.values(s.doors).find(d => (d.a === a && d.b === b) || (d.a === b && d.b === a)) ?? null;
/** The door that stands between two nearby places (their rooms or the spots in them), or null. */
function doorOn(s: State, a: string, b: string): DoorRec | null {
    for (const x of up(s, a).slice(0, 3)) for (const y of up(s, b).slice(0, 3)) { const d = doorBetween(s, x, y); if (d) return d; }
    return null;
}
const slug = (name: string) => name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 48) || 'door';
type Found = { id: string } | { refuse: ReturnType<typeof no>['refuse'] };
type Rules = {
    /** The place a reference names, or why not. */
    find: (s: State, ref: string, field: string) => Found;
    /** Another place (not `except`) already uses this name where a place in `parent` would go. */
    taken: (s: State, name: string, parent: string | null, except?: string) => boolean;
};
/** A place's path of names from the outermost place in ("Bayside/Harbor View 804/Kitchen"). */
export const pathOf = (s: State, id: string) => up(s, id).reverse().map(x => s.places[x]!.name).join('/');
/** 1.2.0: names are unique across the map. */
const GLOBAL: Rules = {
    find: (s, ref, field) => findOne(s.places, ref, 'place', field),
    taken: (s, name, _parent, except) => Object.values(s.places).some(p => p.id !== except && same(p.name, name)),
};
/** 1.3.0: names are unique among the places in one parent; a path of names picks one of several. */
const SCOPED: Rules = {
    find: (s, ref, field) => {
        if (Object.hasOwn(s.places, ref)) return { id: ref };
        const named = Object.values(s.places).filter(p => same(p.name, ref));
        const parts = ref.split('/').map(x => x.trim()).filter(Boolean);
        const hits = named.length || parts.length < 2 ? named : Object.values(s.places).filter(p => {
            const chain = up(s, p.id);
            return chain.length >= parts.length && parts.every((part, i) => same(s.places[chain[parts.length - 1 - i]!]!.name, part));
        });
        if (hits.length === 1) return { id: hits[0]!.id };
        if (!hits.length) return { refuse: { code: 'not_found' as const, field, message: `no place called ${ref}` } };
        const candidates = hits.map(h => ({ id: h.id, name: pathOf(s, h.id) })).sort((a, b) => a.name.localeCompare(b.name));
        return { refuse: { code: 'ambiguous' as const, field, message: `${hits.length} places are called ${ref}: name one by its path (${candidates.map(x => x.name).join(', ')})`, candidates } };
    },
    taken: (s, name, parent, except) => Object.values(s.places).some(p => p.id !== except && p.parent === parent && same(p.name, name)),
};

function resolveAll(c: Ctx, rules: Rules, refs: readonly string[], field: string): { ids: string[] } | { refuse: ReturnType<typeof no>['refuse'] } {
    const ids: string[] = [];
    for (const [i, r] of refs.entries()) { const f = rules.find(c.state, r, `${field}.${i}`); if ('refuse' in f) return f; ids.push(f.id); }
    return { ids: [...new Set(ids)] };
}

const Extras = { seats: z.union([z.number().int().min(0).max(50), z.literal('')]).optional(), reach: z.array(Ref).max(20).optional(), hidden: z.boolean().optional() };
type ExtrasIn = { seats?: number | ''; reach?: string[]; hidden?: boolean };
/** Seats, reach and hidden, from a payload onto a record (legacy placeExtras). */
function extras(c: Ctx, rules: Rules, rec: PlaceRec, p: ExtrasIn): PlaceRec | { refuse: ReturnType<typeof no>['refuse'] } {
    const out: PlaceRec = { ...rec };
    if (p.hidden !== undefined) { if (p.hidden) out.hidden = true; else delete out.hidden; }
    if (p.seats !== undefined) { if (p.seats === '') delete out.seats; else out.seats = p.seats; }
    if (p.reach !== undefined) {
        const r = resolveAll(c, rules, p.reach, 'payload.reach');
        if ('refuse' in r) return r;
        if (r.ids.includes(rec.id)) return no('payload.reach', 'a place is within reach of itself already');
        if (r.ids.length) out.reach = r.ids; else delete out.reach;
    }
    return out;
}

function placeModule(version: '1.2.0' | '1.2.1' | '1.3.0' | '1.3.1'): ModuleDef<State> {
    const scoped = version.startsWith('1.3.');
    const leaves = version.endsWith('.1');
    const rules = scoped ? SCOPED : GLOBAL;
    const findPlace = (c: Ctx, ref: string, field: string) => rules.find(c.state, ref, field);
    const nameTaken = (s: State, name: string, parent: string | null, except?: string) => rules.taken(s, name, parent, except);
    const unique = scoped ? 'a name no other place in the same parent has' : 'a name no other place has';
    return {
    id: 'place', version, engine: '^1.0.0',
    summary: scoped
        ? 'Places inside places, with a sort, seats, arm\'s reach and doors; which place each actor is in; the city map. A name is unique within its parent; a path ("South/Kitchen") names one.'
        : 'Places inside places, with a sort, seats, arm\'s reach and doors; which place each actor is in; the city map.',
    requires: { actor: '^1.0.0' },
    state: State, initial: { places: {}, at: {}, doors: {}, map: null },
    settings: { schema: Settings, defaults: {} },
    commands: {
        'place.create': {
            summary: `Add a place: ${unique}, and optionally the place it is in, its sort (room, apartment, city…), a description, seats, the places within arm's reach of it, and whether the player has yet to find it.`,
            schema: 2,
            payload: z.strictObject({ name: PlaceName, kind: Kind.optional(), parent: Ref.optional(), sort: Text(60).optional(), detail: Text(2000).optional(), ...Extras }),
            permissions: ['owner', 'system', 'model'],
            plan: (c: Ctx, p: { name: string; kind?: 'indoor' | 'outdoor'; parent?: string; sort?: string; detail?: string } & ExtrasIn) => {
                let parent: string | null = null;
                if (p.parent) { const f = findPlace(c, p.parent, 'payload.parent'); if ('refuse' in f) return f; parent = f.id; }
                if (nameTaken(c.state, p.name, parent)) return no('payload.name', scoped ? `a place called ${p.name} already exists ${parent ? `in ${c.state.places[parent]!.name}` : 'outside every place'}` : `a place called ${p.name} already exists`);
                const rec = extras(c, rules, { id: c.newId(), name: p.name, kind: p.kind ?? 'indoor', parent, sort: p.sort ?? '', detail: p.detail ?? '' }, p);
                if ('refuse' in rec) return rec;
                return { events: [{ type: 'place.created', data: rec }] };
            },
        },
        'place.update': {
            summary: 'Change a place: name, kind, sort, description, the place it is in (never inside itself; empty: none), seats (empty: not set), reach, hidden.',
            schema: 1,
            payload: z.strictObject({ place: Ref, name: PlaceName.optional(), kind: Kind.optional(), parent: z.union([Ref, z.literal('')]).optional(), sort: Text(60).optional(), detail: Text(2000).optional(), ...Extras }),
            permissions: ['owner', 'system', 'model'],
            plan: (c: Ctx, p: { place: string; name?: string; kind?: 'indoor' | 'outdoor'; parent?: string; sort?: string; detail?: string } & ExtrasIn) => {
                const f = findPlace(c, p.place, 'payload.place');
                if ('refuse' in f) return f;
                let rec: PlaceRec = { ...c.state.places[f.id]! };
                if (p.name !== undefined) rec.name = p.name;
                if (p.kind !== undefined) rec.kind = p.kind;
                if (p.sort !== undefined) rec.sort = p.sort;
                if (p.detail !== undefined) rec.detail = p.detail;
                if (p.parent !== undefined) {
                    let parent: string | null = null;
                    if (p.parent) { const g = findPlace(c, p.parent, 'payload.parent'); if ('refuse' in g) return g; parent = g.id; }
                    if (parent && up(c.state, parent).includes(f.id)) return no('payload.parent', 'a place cannot be inside itself');
                    rec.parent = parent;
                }
                if ((p.name !== undefined || p.parent !== undefined) && nameTaken(c.state, rec.name, rec.parent, f.id)) {
                    return no(p.name !== undefined ? 'payload.name' : 'payload.parent', scoped && rec.parent ? `a place called ${rec.name} already exists in ${c.state.places[rec.parent]!.name}` : `a place called ${rec.name} already exists`);
                }
                const out = extras(c, rules, rec, p);
                if ('refuse' in out) return out;
                rec = out;
                return { events: [{ type: 'place.changed', data: rec }] };
            },
        },
        'place.remove': {
            summary: 'Remove a place nobody is in. The places in it move up to its parent; its doors go with it.',
            schema: 1, payload: z.strictObject({ place: Ref }), permissions: ['owner', 'system'],
            plan: (c: Ctx, p: { place: string }) => {
                const f = findPlace(c, p.place, 'payload.place');
                if ('refuse' in f) return f;
                if (Object.values(c.state.at).includes(f.id)) return no('payload.place', 'someone is still there');
                if (scoped) {
                    // The places in it move up to its parent: none may land beside a place of the same name.
                    const gone = c.state.places[f.id]!;
                    const clash = Object.values(c.state.places).find(k => k.parent === f.id && nameTaken({ ...c.state, places: Object.fromEntries(Object.entries(c.state.places).filter(([id]) => id !== f.id)) }, k.name, gone.parent, k.id));
                    if (clash) return no('payload.place', `the ${clash.name} in it would move up beside another place called ${clash.name}: rename one first`);
                }
                return { events: [{ type: 'place.removed', data: { id: f.id } }] };
            },
        },
        'place.move': {
            summary: 'Move an actor to a place. A model cannot walk someone through a locked door or a window.',
            schema: 1, payload: z.strictObject({ actor: Ref, to: Ref }), permissions: ['owner', 'player', 'system', 'model'],
            plan: (c: Ctx, p: { actor: string; to: string }) => {
                const who = c.read.select<{ id: string } | { refuse: never }>('actor', 'find', p.actor, 'payload.actor');
                if ('refuse' in who) return who;
                const where = findPlace(c, p.to, 'payload.to');
                if ('refuse' in where) return where;
                const from = c.state.at[who.id] ?? null;
                if (from === where.id) return { events: [] };
                // A model walking someone through a locked door, or a window, is refused with the reason (legacy spaceBlock).
                if (c.role === 'model' && from && relation(c.state, from, where.id) === 'near') {
                    const d = doorOn(c.state, from, where.id);
                    if (d?.state === 'locked' || d?.kind === 'window') return no('payload.to', `${d.kind === 'window' ? 'only a window joins them' : `the ${d.kind} is locked`}: they cannot simply walk to the ${c.state.places[where.id]!.name}. If it was unlocked or they went another way, say so first`);
                }
                return { events: [{ type: 'place.entered', data: { actor: who.id, place: where.id, from } }] };
            },
        },
        ...(leaves ? {
            'place.leave': {
                summary: 'Someone is in no place now (they left the story, or nobody knows where they are). By hand or the engine.',
                schema: 1, payload: z.strictObject({ actor: Ref }), permissions: ['owner', 'system'],
                plan: (c: Ctx, p: { actor: string }) => {
                    const who = c.read.select<{ id: string } | { refuse: never }>('actor', 'find', p.actor, 'payload.actor');
                    if ('refuse' in who) return who;
                    const from = c.state.at[who.id];
                    return from ? { events: [{ type: 'place.left', data: { actor: who.id, from } }] } : { events: [] };
                },
            },
        } : {}),
        'place.door': {
            summary: 'The door (or window, archway, gate, hatch) between two places: made when there is none, changed when there is, or removed. A model may open, shut or lock a door that exists, nothing more.',
            schema: 1,
            payload: z.strictObject({
                place: Ref, to: Ref, state: z.enum(DOOR_STATES).optional(), kind: z.enum(DOOR_KINDS).optional(), name: Text(80).optional(),
                see: z.enum(['clear', 'opaque']).optional(), sound: z.enum(['open', 'muffled', 'blocks']).optional(), remove: z.literal(true).optional(),
            }),
            permissions: ['owner', 'system', 'model'],
            plan: (c: Ctx, p: { place: string; to: string; state?: DoorRec['state']; kind?: DoorRec['kind']; name?: string; see?: DoorRec['see']; sound?: DoorRec['sound']; remove?: true }) => {
                const fa = findPlace(c, p.place, 'payload.place');
                if ('refuse' in fa) return fa;
                const fb = findPlace(c, p.to, 'payload.to');
                if ('refuse' in fb) return fb;
                if (fa.id === fb.id) return no('payload.to', 'a door joins two different places');
                const model = c.role === 'model';
                const had = doorBetween(c.state, fa.id, fb.id);
                if (p.remove) {
                    if (model) return no('payload.remove', 'tracking cannot take a door away');
                    if (!had) return no('payload.to', 'there is no door there');
                    return { events: [{ type: 'place.door_removed', data: { id: had.id } }] };
                }
                let d: DoorRec;
                if (had) d = { ...had };
                else {
                    if (model) return no('payload.to', 'there is no door between those places on the map; tracking cannot add one');
                    const name = p.name || `${c.state.places[fa.id]!.name} – ${c.state.places[fb.id]!.name}`;
                    let id = slug(name);
                    for (let n = 2; c.state.doors[id]; n++) id = `${slug(name)}-${n}`;
                    d = { id, a: fa.id, b: fb.id, name, kind: 'door', state: 'closed', see: 'opaque', sound: 'muffled' };
                    if (p.kind === 'archway') Object.assign(d, { kind: 'archway', state: 'open', see: 'clear', sound: 'open' });
                }
                if (p.kind !== undefined && p.kind !== d.kind) {
                    if (model) return no('payload.kind', 'tracking can open, shut or lock a door, not rebuild it');
                    d.kind = p.kind;
                    if (d.kind === 'archway' && p.state === undefined) d.state = 'open';
                }
                if (p.name !== undefined && !model) d.name = p.name || d.name;
                if (p.see !== undefined) { if (model) return no('payload.see', 'tracking can open, shut or lock a door, not rebuild it'); d.see = p.see; }
                if (p.sound !== undefined) { if (model) return no('payload.sound', 'tracking can open, shut or lock a door, not rebuild it'); d.sound = p.sound; }
                if (p.state !== undefined) {
                    if (d.kind === 'archway' && p.state !== 'open') return no('payload.state', 'an archway has nothing to shut');
                    d.state = p.state;
                }
                return { events: [{ type: 'place.door_set', data: d }] };
            },
        },
        'place.map': {
            summary: 'The city map: district outlines (by place), streets and traffic, in fictional coordinates. Each part given replaces that part.',
            schema: 1,
            payload: z.strictObject({ districts: z.record(z.string(), Polygon).optional(), streets: z.array(Street).max(200).optional(), traffic: z.enum(['light', 'normal', 'heavy']).optional() }),
            permissions: ['owner', 'system'],
            plan: (c: Ctx, p: { districts?: Record<string, Array<[number, number]>>; streets?: Array<z.infer<typeof Street>>; traffic?: 'light' | 'normal' | 'heavy' }) => {
                const round = (q: [number, number]): [number, number] => [Math.round(q[0] * 100) / 100, Math.round(q[1] * 100) / 100];
                const m: CityMap = c.state.map ? structuredClone(c.state.map) : { districts: {}, streets: [] };
                if (p.districts) {
                    m.districts = {};
                    for (const [ref, poly] of Object.entries(p.districts)) { const f = findPlace(c, ref, `payload.districts.${ref}`); if ('refuse' in f) return f; m.districts[f.id] = poly.map(round); }
                }
                if (p.streets) m.streets = p.streets.map((x, i) => ({ name: x.name || `Street ${i + 1}`, path: x.path.map(round), kind: x.kind ?? 'street' }));
                if (p.traffic) m.traffic = p.traffic;
                return { events: [{ type: 'place.mapped', data: m }] };
            },
        },
    },
    events: {
        'place.created': { summary: 'A place exists.', data: PlaceRec, reduce: (s, d: PlaceRec) => ({ ...s, places: { ...s.places, [d.id]: { ...d } } }), affected: (d: PlaceRec) => [d.id] },
        'place.changed': { summary: 'A place is now as given.', data: PlaceRec, reduce: (s, d: PlaceRec) => ({ ...s, places: { ...s.places, [d.id]: { ...d } } }), affected: (d: PlaceRec) => [d.id] },
        'place.removed': {
            summary: 'A place is gone: the places in it move up to its parent, and its doors and district outline go with it.',
            data: z.strictObject({ id: z.string() }),
            reduce: (s, d: { id: string }) => {
                const gone = s.places[d.id]!;
                const places = Object.fromEntries(Object.entries(s.places).filter(([k]) => k !== d.id).map(([k, p]) => [k, p.parent === d.id ? { ...p, parent: gone.parent } : p]));
                const doors = Object.fromEntries(Object.entries(s.doors).filter(([, x]) => x.a !== d.id && x.b !== d.id));
                const map = s.map ? { ...s.map, districts: Object.fromEntries(Object.entries(s.map.districts).filter(([k]) => k !== d.id)) } : null;
                return { ...s, places, doors, map };
            },
            affected: (d: { id: string }) => [d.id],
        },
        'place.entered': {
            summary: 'An actor is now in a place.', data: z.strictObject({ actor: z.string(), place: z.string(), from: z.string().nullable() }),
            reduce: (s, d: { actor: string; place: string }) => ({ ...s, at: { ...s.at, [d.actor]: d.place } }),
            affected: (d: { actor: string; place: string }) => [d.actor, d.place],
        },
        ...(leaves ? {
            'place.left': {
                summary: 'Someone is in no place now.', data: z.strictObject({ actor: z.string(), from: z.string() }),
                reduce: (s: State, d: { actor: string }) => { const at = { ...s.at }; delete at[d.actor]; return { ...s, at }; },
                affected: (d: { actor: string; from: string }) => [d.actor, d.from],
            },
        } : {}),
        'place.door_set': { summary: 'A door is now as given.', data: DoorRec, reduce: (s, d: DoorRec) => ({ ...s, doors: { ...s.doors, [d.id]: { ...d } } }), affected: (d: DoorRec) => [d.a, d.b] },
        'place.door_removed': { summary: 'A door is gone.', data: z.strictObject({ id: z.string() }), reduce: (s, d: { id: string }) => ({ ...s, doors: Object.fromEntries(Object.entries(s.doors).filter(([k]) => k !== d.id)) }) },
        'place.mapped': { summary: 'The city map is now as given.', data: CityMap, reduce: (s, d: CityMap) => ({ ...s, map: structuredClone(d) }) },
    },
    selectors: {
        exists: (s, id: string) => Object.hasOwn(s.places, id),
        get: (s, id: string) => s.places[id] ?? null,
        all: s => Object.values(s.places),
        placeOf: (s, actorId: string) => s.at[actorId] ?? null,
        here: (s, placeId: string) => Object.entries(s.at).filter(([, p]) => p === placeId).map(([a]) => a).sort(),
        find: (s, ref: string, field: string) => rules.find(s, ref, field),
        up: (s, id: string) => up(s, id),
        /** Is `id` the place `outer` or inside it? */
        within: (s, id: string, outer: string) => up(s, id).includes(outer),
        relation: (s, a: string | null, b: string | null) => relation(s, a, b),
        doorOn: (s, a: string, b: string) => doorOn(s, a, b),
        doors: s => Object.values(s.doors),
        map: s => s.map,
        /** The path of names that picks a place out ("South/Kitchen"); 1.3.0 on. */
        ...(scoped ? { pathOf: (s: State, id: string) => (s.places[id] ? pathOf(s, id) : null) } : {}),
    },
    hooks: [{
        on: 'actor.created',
        summary: 'With the arrivalPlace setting, a new actor starts in that place.',
        react: (c, d: { id: string }): Operation[] => {
            const name = (c.settings as z.infer<typeof Settings>).arrivalPlace;
            return name ? [op('place.move', { actor: d.id, to: name })] : [];
        },
    }],
    invariants: (s, read) => [
        ...Object.entries(s.at).filter(([a]) => !read.select('actor', 'exists', a)).map(([a]) => `actor ${a} is placed but does not exist`),
        ...Object.entries(s.at).filter(([, p]) => !Object.hasOwn(s.places, p)).map(([a, p]) => `actor ${a} is in unknown place ${p}`),
        ...Object.values(s.places).filter(p => p.parent !== null && !Object.hasOwn(s.places, p.parent)).map(p => `place ${p.id} is in unknown place ${p.parent}`),
        ...Object.values(s.places).filter(p => p.parent !== null && up(s, p.parent).includes(p.id)).map(p => `place ${p.id} is inside itself`),
        ...Object.values(s.places).flatMap(p => (p.reach ?? []).filter(r => !Object.hasOwn(s.places, r)).map(r => `place ${p.id} reaches unknown place ${r}`)),
        ...Object.values(s.doors).filter(d => !Object.hasOwn(s.places, d.a) || !Object.hasOwn(s.places, d.b)).map(d => `door ${d.id} joins an unknown place`),
        ...(scoped ? Object.values(s.places).filter(p => rules.taken(s, p.name, p.parent, p.id)).map(p => `two places in ${p.parent ? s.places[p.parent]?.name ?? p.parent : 'no place'} are called ${p.name}`) : []),
    ],
    modelView: s => ({
        places: Object.values(s.places).filter(p => !p.hidden).map(p => ({ id: p.id, name: p.name, kind: p.kind, parent: p.parent, sort: p.sort, ...(p.seats !== undefined ? { seats: p.seats } : {}) })),
        at: { ...s.at },
        doors: Object.values(s.doors).map(d => ({ id: d.id, a: d.a, b: d.b, name: d.name, kind: d.kind, state: d.state })),
    }),
    modelFields: ['places.id', 'places.name', 'places.kind', 'places.parent', 'places.sort', 'places.seats', 'at', 'doors.id', 'doors.a', 'doors.b', 'doors.name', 'doors.kind', 'doors.state'],
    migration: leaves ? {
        summary: `Up from ${version.replace(/1$/, '0')}: the places as they are; place.leave is new. Down: the same places.`,
        up: (prev: unknown) => structuredClone(prev),
        down: (cur: unknown) => structuredClone(cur),
    } : scoped ? {
        summary: 'Up: the places as they are (1.2.0 names are unique across the map, so unique in each parent too). Down: refused while two places share a name, which 1.2.0 does not allow.',
        up: (prev: unknown) => structuredClone(prev),
        down: (cur: unknown) => {
            const s = cur as State;
            const dup = Object.values(s.places).find(p => GLOBAL.taken(s, p.name, null, p.id));
            if (dup) throw new Error(`two places are called ${dup.name}; place 1.2.0 needs every name to be different: rename one first`);
            return structuredClone(cur);
        },
    } : {
        summary: 'Up: every place has no parent, no sort and no description; there are no doors and no map. Down: those are dropped.',
        up: (prev: unknown) => {
            const s = prev as { places: Record<string, { id: string; name: string; kind: 'indoor' | 'outdoor' }>; at: Record<string, string> };
            return { places: Object.fromEntries(Object.entries(s.places).map(([k, p]) => [k, { ...p, parent: null, sort: '', detail: '' }])), at: { ...s.at }, doors: {}, map: null };
        },
        down: (cur: unknown) => {
            const s = cur as State;
            return { places: Object.fromEntries(Object.entries(s.places).map(([k, p]) => [k, { id: p.id, name: p.name, kind: p.kind }])), at: { ...s.at } };
        },
    },
    examples: [
        { name: 'a bedroom in a flat', setup: [op('place.create', { name: 'Flat 4', sort: 'apartment' }, 2)], ops: [op('place.create', { name: 'Bedroom', parent: 'Flat 4', sort: 'room' }, 2)], expect: 'ok' },
        scoped
            ? { name: 'two places in one parent cannot share a name', setup: [op('place.create', { name: 'Kitchen' }, 2)], ops: [op('place.create', { name: 'kitchen' }, 2)], expect: 'refused' as const }
            : { name: 'two places cannot share a name', setup: [op('place.create', { name: 'Kitchen' }, 2)], ops: [op('place.create', { name: 'kitchen' }, 2)], expect: 'refused' as const },
        { name: 'a flat cannot go inside its own room', setup: [op('place.create', { name: 'Flat 4' }, 2), op('place.create', { name: 'Bedroom', parent: 'Flat 4' }, 2)], ops: [op('place.update', { place: 'Flat 4', parent: 'Bedroom' })], expect: 'refused' },
        { name: 'a sofa that seats three, within reach of the coffee table', setup: [op('place.create', { name: 'Lounge' }, 2), op('place.create', { name: 'Coffee table', parent: 'Lounge' }, 2), op('place.create', { name: 'Sofa', parent: 'Lounge' }, 2)], ops: [op('place.update', { place: 'Sofa', seats: 3, reach: ['Coffee table'] })], expect: 'ok' },
        { name: 'remove a place nobody is in', setup: [op('place.create', { name: 'Shed' }, 2)], ops: [op('place.remove', { place: 'Shed' })], expect: 'ok' },
        { name: 'not while someone is there', setup: [op('actor.create', { name: 'Robin' }), op('place.create', { name: 'Shed' }, 2), op('place.move', { actor: 'Robin', to: 'Shed' })], ops: [op('place.remove', { place: 'Shed' })], expect: 'refused' },
        { name: 'walk into the kitchen', setup: [op('actor.create', { name: 'Robin' }), op('place.create', { name: 'Kitchen' }, 2)], ops: [op('place.move', { actor: 'Robin', to: 'Kitchen' })], expect: 'ok' },
        { name: 'a bedroom door, then locked', setup: [op('place.create', { name: 'Hall' }, 2), op('place.create', { name: 'Bedroom' }, 2)], ops: [op('place.door', { place: 'Hall', to: 'Bedroom' }), op('place.door', { place: 'Hall', to: 'Bedroom', state: 'locked' })], expect: 'ok' },
        { name: 'a model cannot add a door', role: 'model', setup: [op('place.create', { name: 'Hall' }, 2), op('place.create', { name: 'Bedroom' }, 2)], ops: [op('place.door', { place: 'Hall', to: 'Bedroom', state: 'open' })], expect: 'refused' },
        { name: 'an archway has nothing to shut', setup: [op('place.create', { name: 'Hall' }, 2), op('place.create', { name: 'Lounge' }, 2)], ops: [op('place.door', { place: 'Hall', to: 'Lounge', kind: 'archway', state: 'closed' })], expect: 'refused' },
        { name: 'draw a district and a street', setup: [op('place.create', { name: 'Old Town', sort: 'district' }, 2)], ops: [op('place.map', { districts: { 'Old Town': [[0, 0], [10, 0], [10, 10]] }, streets: [{ name: 'High Street', path: [[0, 5], [10, 5]] }], traffic: 'light' })], expect: 'ok' },
        { name: 'a district needs three points', setup: [op('place.create', { name: 'Old Town' }, 2)], ops: [op('place.map', { districts: { 'Old Town': [[0, 0], [1, 1]] } })], expect: 'invalid' },
        ...(leaves ? [
            { name: 'Robin leaves the story', setup: [op('actor.create', { name: 'Robin' }), op('place.create', { name: 'Kitchen' }, 2), op('place.move', { actor: 'Robin', to: 'Kitchen' })], ops: [op('place.leave', { actor: 'Robin' })], expect: 'ok' as const },
            { name: 'only by hand or the engine', role: 'model' as const, setup: [op('actor.create', { name: 'Robin' }), op('place.create', { name: 'Kitchen' }, 2), op('place.move', { actor: 'Robin', to: 'Kitchen' })], ops: [op('place.leave', { actor: 'Robin' })], expect: 'forbidden' as const },
        ] : []),
        ...(scoped ? [
            { name: 'a kitchen in each of two houses', setup: [op('place.create', { name: 'North', sort: 'house' }, 2), op('place.create', { name: 'South', sort: 'house' }, 2), op('place.create', { name: 'Kitchen', parent: 'North' }, 2)], ops: [op('place.create', { name: 'Kitchen', parent: 'South' }, 2)], expect: 'ok' as const },
            { name: 'two kitchens in one house cannot share a name', setup: [op('place.create', { name: 'North' }, 2), op('place.create', { name: 'Kitchen', parent: 'North' }, 2)], ops: [op('place.create', { name: 'kitchen', parent: 'North' }, 2)], expect: 'refused' as const },
            { name: 'a path names one of two kitchens', setup: [op('actor.create', { name: 'Robin' }), op('place.create', { name: 'North' }, 2), op('place.create', { name: 'South' }, 2), op('place.create', { name: 'Kitchen', parent: 'North' }, 2), op('place.create', { name: 'Kitchen', parent: 'South' }, 2)], ops: [op('place.move', { actor: 'Robin', to: 'South/Kitchen' })], expect: 'ok' as const },
            { name: 'a name two places share asks which', setup: [op('actor.create', { name: 'Robin' }), op('place.create', { name: 'North' }, 2), op('place.create', { name: 'South' }, 2), op('place.create', { name: 'Kitchen', parent: 'North' }, 2), op('place.create', { name: 'Kitchen', parent: 'South' }, 2)], ops: [op('place.move', { actor: 'Robin', to: 'Kitchen' })], expect: 'ambiguous' as const },
        ] : []),
    ],
    };
}

export const place120 = placeModule('1.2.0');
export const place121 = placeModule('1.2.1');
export const place130 = placeModule('1.3.0');
export const place131 = placeModule('1.3.1');
