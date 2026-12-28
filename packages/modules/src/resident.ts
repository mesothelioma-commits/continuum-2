// Resident 1.0.0 (P06.4, legacy resident.add, resident.set, resident.note, population.set, population.meet): the people
// who live in the world, whether or not they are in the scene, with their age, job, looks, manner, home, work, weekly
// routine, ties and notes of what noticeably happened to them (with its story time; another story's notes say which).
// A resident who walks into a scene (someone added with their name who is not the player) starts with the record's
// looks and who they are. And the general population: a count and a seed; nobody in it has a name until the story
// meets them, and then the same seed and number always give the same person, who becomes a resident (names from fixed
// made-up lists; nobody's pronouns are guessed). Follows Continuum Next 0.99.160 (src/state/residents.js,
// src/state/population.js), except that the engine gives the ids, and that what the story writes about someone's looks
// in the same answer that brings them in replaces the record's (v1 kept the record's), and that the player added under a
// resident's name also starts with the record's looks where none are given (v1 left the player's empty).
import { z } from 'zod';
import type { ModuleDef, PlanCtx, Reader, Refusal } from '@cn2/core';
import { no, op } from './shared.ts';
import { STAMP, hash, toMs } from './when.ts';

const NOTE_MAX = 40;
const DAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
const HM = /^([01]\d|2[0-3]):[0-5]\d$/;
const Routine = z.strictObject({ days: z.array(z.number().int().min(0).max(6)).max(7), from: z.string().regex(HM), to: z.string().regex(HM), place: z.string().nullable(), doing: z.string().max(80) });
const Tie = z.strictObject({ to: z.string().max(80), text: z.string().max(160) });
const Note = z.strictObject({ at: z.string().regex(STAMP), text: z.string().max(300), from: z.string().max(120).optional() });
const Resident = z.strictObject({
    id: z.string(), name: z.string().min(1).max(80), age: z.number().int().min(0).max(120).nullable(), about: z.string().max(500), look: z.string().max(200), manner: z.string().max(200), job: z.string().max(120),
    home: z.string().nullable(), work: z.string().nullable(), routine: z.array(Routine).max(12), ties: z.array(Tie).max(12), notes: z.array(Note).max(NOTE_MAX), at: z.string().regex(STAMP),
    inWorld: z.literal(true).optional(), story: z.literal(true).optional(), from: z.strictObject({ population: z.number().int().min(0) }).optional(),
});
type Resident = z.infer<typeof Resident>;
export const MAX_POPULATION = 10_000_000;
const Population = z.strictObject({ count: z.number().int().min(0).max(MAX_POPULATION), seed: z.string().max(120), met: z.record(z.string(), z.string()) });
type Population = z.infer<typeof Population>;
const State = z.strictObject({ residents: z.record(z.string(), Resident), population: Population.nullable() });
type State = z.infer<typeof State>;
type Ctx = PlanCtx<State>;
const nowOf = (r: Reader) => r.select<string>('clock', 'at');
const norm = (t: string) => t.normalize('NFKC').replace(/\s+/g, ' ').trim().toLowerCase();
/** A record's name as it is compared; worked out once for each record (records never change in place). */
const keys = new WeakMap<object, string>();
const keyOf = (r: { name: string }): string => { let k = keys.get(r); if (k === undefined) keys.set(r, k = norm(r.name)); return k; };

// ---------- the population ----------
const FIRST = ['Avery', 'Blake', 'Casey', 'Dana', 'Eden', 'Finley', 'Gray', 'Harper', 'Indy', 'Jules', 'Kai', 'Lane', 'Morgan', 'Noel', 'Oakley', 'Parker',
    'Quinn', 'Reese', 'Sage', 'Tatum', 'Umber', 'Vale', 'Wren', 'Yael', 'Zion', 'Arden', 'Bellamy', 'Cove', 'Dale', 'Emery', 'Frankie', 'Hollis'];
const LAST = ['Abbot', 'Bramble', 'Cask', 'Dunmore', 'Elder', 'Fenwick', 'Garnet', 'Hollow', 'Ives', 'Jessop', 'Kettle', 'Larch', 'Marlow', 'Nettle', 'Orme',
    'Pell', 'Quarry', 'Rook', 'Sorrel', 'Thorne', 'Upton', 'Vesper', 'Wick', 'Yarrow', 'Ashby', 'Birch', 'Colter', 'Drake', 'Esk', 'Flint', 'Gale', 'Hart'];
const JOBS = ['nurse', 'barista', 'bus driver', 'teacher', 'electrician', 'student', 'line cook', 'accountant', 'shop clerk', 'mail carrier', 'plumber',
    'paralegal', 'retiree', 'graphic designer', 'warehouse worker', 'dental hygienist', 'librarian', 'courier', 'bartender', 'software tester'];
const rnd = (key: string) => parseInt(hash(key), 36) / 2 ** 53;
const pick = (list: readonly string[], key: string) => list[Math.floor(rnd(key) * list.length) % list.length]!;
/** Stranger number n of a population (0-based): the same seed and number always give the same person. */
export function stranger(pop: { seed: string }, n: number) {
    const k = `${pop.seed}|${n}`;
    return { n, name: `${pick(FIRST, `${k}|f`)} ${pick(LAST, `${k}|l`)}`, age: 18 + Math.floor(rnd(`${k}|a`) * 62), job: pick(JOBS, `${k}|j`) };
}

// ---------- input ----------
/** By id, full name, or a first name only one resident has ("Nina"). */
function residentOf(s: State, ref: string): Resident | { refuse: Refusal } {
    const key = norm(ref), all = Object.values(s.residents);
    const hit = s.residents[ref] ?? all.find(r => keyOf(r) === key);
    if (hit) return hit;
    const first = all.filter(r => r.name.split(' ')[0]!.toLowerCase() === key);
    return first.length === 1 ? first[0]! : no('payload.resident', `Unknown resident "${ref}"`, 'not_found');
}
function dayList(v: string | undefined): number[] | null {
    const t = String(v ?? 'daily').toLowerCase().replace(/\s+/g, '');
    if (!t || t === 'daily' || t === 'every') return [0, 1, 2, 3, 4, 5, 6];
    const out = new Set<number>();
    for (const part of t.split(',')) {
        const [a, b] = part.split('-').map(x => DAYS.indexOf(x.slice(0, 3)));
        if (a! < 0 || (b !== undefined && b < 0)) return null;
        if (b === undefined) out.add(a!);
        else for (let d = a!; ; d = (d + 1) % 7) { out.add(d); if (d === b) break; }
    }
    return [...out].sort();
}
const placeRef = (r: Reader, ref: string | undefined, field: string): { id: string | null } | { refuse: Refusal } => {
    if (!ref) return { id: null };
    const f = r.select<{ id: string } | { refuse: Refusal }>('place', 'find', ref, field);
    return 'refuse' in f ? no(field, `Unknown place "${ref}"`, 'not_found') : f;
};
type Fields = { about?: string; look?: string; manner?: string; job?: string; age?: number; home?: string; work?: string; routine?: Array<{ days?: string; from: string; to: string; place?: string; doing?: string }>; ties?: Array<{ to: string; text: string }> };
/** The fields given, onto r (a copy); or why not. */
function setFields(r: Reader, rec: Resident, p: Fields): Resident | { refuse: Refusal } {
    const out = { ...rec };
    for (const [k, max] of [['about', 500], ['look', 200], ['manner', 200], ['job', 120]] as const) if (p[k] !== undefined) out[k] = p[k]!.trim().slice(0, max);
    if (p.age !== undefined) out.age = Math.max(0, Math.min(120, Math.round(p.age) || 0));
    for (const k of ['home', 'work'] as const) if (p[k] !== undefined) { const f = placeRef(r, p[k], `payload.${k}`); if ('refuse' in f) return f; out[k] = f.id; }
    if (p.routine !== undefined) {
        const list: Resident['routine'] = [];
        for (const [i, x] of p.routine.slice(0, 12).entries()) {
            if (!HM.test(x.from) || !HM.test(x.to)) return no(`payload.routine.${i}`, 'routine times look like "09:00"');
            const days = dayList(x.days);
            if (!days) return no(`payload.routine.${i}.days`, 'days must look like "mon-fri" or "sat,sun"');
            const pl = placeRef(r, x.place, `payload.routine.${i}.place`);
            if ('refuse' in pl) return pl;
            list.push({ days, from: x.from, to: x.to, place: pl.id, doing: (x.doing ?? '').trim().slice(0, 80) });
        }
        out.routine = list;
    }
    if (p.ties !== undefined) {
        for (const [i, t] of p.ties.entries()) if (!t.to.trim() || !t.text.trim()) return no(`payload.ties.${i}`, `ties.${t.to.trim() ? 'text' : 'to'} is required`);
        out.ties = p.ties.slice(0, 12).map(t => ({ to: t.to.trim().slice(0, 80), text: t.text.trim().slice(0, 160) }));
    }
    return out;
}
const RoutineIn = z.strictObject({ days: z.string().max(80).optional(), from: z.string().max(10), to: z.string().max(10), place: z.string().max(200).optional(), doing: z.string().max(400).optional() });
const FieldsIn = {
    about: z.string().max(4000).optional(), look: z.string().max(4000).optional(), manner: z.string().max(4000).optional(), job: z.string().max(4000).optional(), age: z.number().optional(),
    home: z.string().max(200).optional(), work: z.string().max(200).optional(), routine: z.array(RoutineIn).max(40).optional(), ties: z.array(z.strictObject({ to: z.string().max(400), text: z.string().max(1000) })).max(40).optional(),
};
const blank = (id: string, name: string, at: string): Resident => ({ id, name, age: null, about: '', look: '', manner: '', job: '', home: null, work: null, routine: [], ties: [], notes: [], at });
/** A resident's record as someone's looks and description (what they start with when they walk into a scene). */
export function asPerson(r: Resident) {
    const end = (x: string) => x.trim().replace(/([^.!?])$/, '$1.');
    return {
        appearance: [r.age && `${r.age}.`, r.look && end(r.look)].filter(Boolean).join(' '),
        description: [r.job, r.about, r.manner && `Manner: ${r.manner}`].filter(Boolean).map(x => end(x as string)).join(' '),
    };
}

export const resident: ModuleDef<State> = {
    id: 'resident', version: '1.0.0', engine: '^1.0.0',
    summary: 'The people who live in the world, in the scene or not, and the general population they are met from.',
    requires: { actor: '^1.1.0', clock: '^2.0.0', place: '^1.2.0' },
    optional: { person: '^1.0.0', scene: '^1.0.0' },
    state: State, initial: { residents: {}, population: null },
    commands: {
        'resident.add': {
            summary: 'Someone who lives in the world: name, age, about, looks, manner, job, home, work, routine (days "mon-fri", from–to "09:00", place, doing) and ties. The story adds people it introduces who could be met again.',
            schema: 1, payload: z.strictObject({ name: z.string().max(400), inWorld: z.boolean().optional(), ...FieldsIn }), permissions: ['owner', 'player', 'system', 'model'],
            plan: (c: Ctx, p: Fields & { name: string; inWorld?: boolean }) => {
                const name = p.name.trim().slice(0, 80);
                if (!name) return no('payload.name', 'name is required');
                const key = norm(name);
                if (Object.values(c.state.residents).some(r => keyOf(r) === key)) return no('payload.name', `Resident "${name}" already exists`);
                const rec = setFields(c.read, blank(c.newId(), name, nowOf(c.read)), p);
                if ('refuse' in rec) return rec;
                if (p.inWorld) rec.inWorld = true;
                if (c.role === 'model') rec.story = true;
                return { events: [{ type: 'resident.set', data: rec }] };
            },
        },
        'resident.update': {
            summary: 'Change a resident: name and any field. The story may not change their routine, ties or profile (about).',
            schema: 1, payload: z.strictObject({ resident: z.string().min(1).max(200), name: z.string().max(400).optional(), ...FieldsIn }), permissions: ['owner', 'player', 'system', 'model'],
            plan: (c: Ctx, p: Fields & { resident: string; name?: string }) => {
                const r = residentOf(c.state, p.resident);
                if ('refuse' in r) return r;
                if (c.role === 'model' && (p.routine !== undefined || p.ties !== undefined || p.about !== undefined)) return no('payload', 'A resident\'s routine, ties and profile are set by the world or by hand');
                let rec: Resident = r;
                if (p.name !== undefined) { const n = p.name.trim().slice(0, 80); if (!n) return no('payload.name', 'name is required'); rec = { ...rec, name: n }; }
                const out = setFields(c.read, rec, p);
                if ('refuse' in out) return out;
                return { events: [{ type: 'resident.set', data: out }] };
            },
        },
        'resident.note': {
            summary: 'Something noticeable that happened to or about a resident: they remember it, and so does the world (from: another story, with its time).',
            schema: 1, payload: z.strictObject({ resident: z.string().min(1).max(200), text: z.string().max(4000), at: z.string().regex(STAMP).optional(), from: z.string().max(120).optional() }), permissions: ['owner', 'player', 'system', 'model'],
            plan: (c: Ctx, p: { resident: string; text: string; at?: string; from?: string }) => {
                const r = residentOf(c.state, p.resident);
                if ('refuse' in r) return r;
                const text = p.text.trim().slice(0, 300);
                if (!text) return no('payload.text', 'text is required');
                if (r.notes.some(n => n.text === text)) return {};
                const world = c.role === 'system' && p.from !== undefined;
                const note = { at: world && p.at ? p.at : nowOf(c.read), text, ...(world ? { from: p.from || 'another story' } : {}) };
                const notes = [...r.notes, note].sort((a, b) => toMs(a.at) - toMs(b.at)).slice(-NOTE_MAX);
                return { events: [{ type: 'resident.set', data: { ...r, notes } }] };
            },
        },
        'resident.population': {
            summary: 'How many people live in the city beyond the named residents (0–10,000,000), and the seed they come from. By the world or by hand.',
            schema: 1, payload: z.strictObject({ count: z.number(), seed: z.string().max(120).optional() }), permissions: ['owner', 'system'],
            plan: (c: Ctx, p: { count: number; seed?: string }) => {
                const count = Math.round(p.count);
                if (!(count >= 0 && count <= MAX_POPULATION)) return no('payload.count', `count must be 0 to ${MAX_POPULATION}`, 'invalid');
                const pop = { count, seed: p.seed ?? c.state.population?.seed ?? 'city', met: c.state.population?.met ?? {} };
                return { events: [{ type: 'resident.populated', data: pop }] };
            },
        },
        'resident.meet': {
            summary: 'Someone from the population is met and becomes a resident: n, which stranger (the next not yet met if not given); as, what was seen of them before ("the barista at the cafe"); name, if the story already named them. By the world or by hand.',
            schema: 1, payload: z.strictObject({ n: z.number().optional(), name: z.string().max(400).optional(), as: z.string().max(4000).optional() }), permissions: ['owner', 'system'],
            plan: (c: Ctx, p: { n?: number; name?: string; as?: string }) => {
                const pop = c.state.population;
                if (!pop?.count) return no('payload', 'No population is set (resident.population)');
                let n = p.n != null ? Math.round(p.n) : 0;
                if (p.n == null) while (pop.met[n] !== undefined && n < pop.count) n++;
                if (!(n >= 0 && n < pop.count)) return no('payload.n', `n must be 0 to ${pop.count - 1}`, 'invalid');
                if (pop.met[n] !== undefined && c.state.residents[pop.met[n]!]) return {};
                const x = stranger(pop, n), name = (p.name ?? '').trim().slice(0, 80) || x.name;
                if (Object.values(c.state.residents).some(r => r.name.toLowerCase() === name.toLowerCase())) return no('payload.name', `Resident "${name}" already exists`);
                const at = nowOf(c.read), id = c.newId();
                const rec: Resident = { ...blank(id, name, at), age: x.age, job: x.job, inWorld: true, from: { population: n }, notes: p.as ? [{ at, text: `First seen as ${p.as.slice(0, 200)}` }] : [] };
                return { events: [{ type: 'resident.set', data: rec }, { type: 'resident.populated', data: { ...pop, met: { ...pop.met, [n]: id } } }] };
            },
        },
        'resident.walkIn': {
            summary: 'A resident walked into the scene as someone new: they start with the record\'s looks and who they are (the engine).',
            schema: 1, payload: z.strictObject({ actor: z.string().min(1) }), permissions: ['system'],
            plan: (c: Ctx, p: { actor: string }) => {
                const name = c.read.select<{ name: string } | null>('actor', 'get', p.actor)?.name;
                const r = name ? residentOf(c.state, name) : null;
                if (!r || 'refuse' in r || !c.read.has('person')) return {};
                const from = asPerson(r), have = c.read.select<{ appearance: string; description: string } | null>('person', 'get', p.actor);
                const set = Object.fromEntries((['appearance', 'description'] as const).filter(k => from[k] && !have?.[k]).map(k => [k, from[k]]));
                return Object.keys(set).length ? { proposals: [op('person.set', { who: p.actor, ...set })] } : {};
            },
        },
    },
    events: {
        'resident.set': { summary: 'A resident\'s record is as given.', data: Resident, reduce: (s, d: Resident) => ({ ...s, residents: { ...s.residents, [d.id]: d } }) },
        'resident.populated': { summary: 'The population is as given.', data: Population, reduce: (s, d: Population) => ({ ...s, population: d }) },
    },
    selectors: {
        state: s => s,
        all: s => Object.values(s.residents),
        get: (s, id: string) => s.residents[id] ?? null,
        /** The resident someone is (same full name, or a first name only one resident has). */
        forName: (s, name: string) => { const r = residentOf(s, name); return 'refuse' in r ? null : r; },
    },
    hooks: [{
        on: 'actor.created', summary: 'A resident who walks into the scene keeps their record\'s looks and who they are.',
        react: (c, d: { id: string; name: string }) => (c.read.select<Resident | null>('resident', 'forName', d.name) ? [op('resident.walkIn', { actor: d.id })] : []),
    }],
    invariants: s => Object.values(s.population?.met ?? {}).filter(id => !s.residents[id]).map(id => `population met unknown resident ${id}`),
    modelView: s => ({ residents: Object.values(s.residents).map(r => ({ id: r.id, name: r.name, job: r.job })) }), modelFields: ['residents'],
    examples: (() => {
        const nina = op('resident.add', { name: 'Nina Hale', age: 34, job: 'baker', look: 'flour on her sleeves', routine: [{ days: 'mon-sat', from: '06:00', to: '14:00', doing: 'baking' }] });
        return [
            { name: 'Nina lives in the world', ops: [nina], expect: 'ok' as const },
            { name: 'routine times look like 09:00', ops: [op('resident.add', { name: 'Ola', routine: [{ from: '6am', to: '2pm' }] })], expect: 'refused' as const },
            { name: 'the story may not rewrite a routine', role: 'model' as const, setup: [nina], ops: [op('resident.update', { resident: 'Nina', routine: [] })], expect: 'refused' as const },
            { name: 'something happened to Nina', role: 'model' as const, setup: [nina], ops: [op('resident.note', { resident: 'Nina', text: 'Her shop flooded.' })], expect: 'ok' as const },
            { name: 'a city of thousands', ops: [op('resident.population', { count: 40000, seed: 'harbour' })], expect: 'ok' as const },
            { name: 'the barista, met', setup: [op('resident.population', { count: 40000, seed: 'harbour' })], ops: [op('resident.meet', { as: 'the barista at the cafe' })], expect: 'ok' as const },
            { name: 'the story adds residents, not strangers from the count', role: 'model' as const, setup: [op('resident.population', { count: 400 })], ops: [op('resident.meet', {})], expect: 'forbidden' as const },
            { name: 'only the engine walks a resident in', ops: [op('resident.walkIn', { actor: 'x1' })], expect: 'forbidden' as const },
        ];
    })(),
};

// ---- 1.1.0 (P09.1, P09.4): the city moves many people at once ----
// The city's weekly life gives residents new homes in one operation, however many there are, and what someone reads about
// the population counts nobody twice: whoever has been met is a named resident and no longer one of the crowd.
const Homes = z.strictObject({ moves: z.array(z.strictObject({ resident: z.string().min(1), home: z.string().min(1) })).min(1).max(20_000) });
type Homes = z.infer<typeof Homes>;
/** How many people one operation may bring. */
export const MANY = 20_000;
type Newcomer = Fields & { name: string; inWorld?: boolean };
export const resident110: ModuleDef<State> = {
    ...resident, version: '1.1.0',
    commands: {
        ...resident.commands,
        'resident.many': {
            summary: 'A town\'s people, all at once: each as resident.add takes them. Someone who lives here already is left as they are.',
            schema: 1, payload: z.strictObject({ people: z.array(z.strictObject({ name: z.string().max(400), inWorld: z.boolean().optional(), ...FieldsIn })).min(1).max(MANY) }), permissions: ['owner', 'system'],
            plan: (c: Ctx, p: { people: Newcomer[] }) => {
                const have = new Set(Object.values(c.state.residents).map(keyOf)), now = nowOf(c.read), people: Resident[] = [];
                for (const [i, x] of p.people.entries()) {
                    const name = x.name.trim().slice(0, 80), key = norm(name);
                    if (!name) return no(`payload.people.${i}.name`, 'name is required');
                    if (have.has(key)) continue;
                    const rec = setFields(c.read, blank(c.newId(), name, now), x);
                    if ('refuse' in rec) return rec;
                    have.add(key); people.push(x.inWorld ? { ...rec, inWorld: true } : rec);
                }
                return people.length ? { events: [{ type: 'resident.joined', data: { people } }] } : {};
            },
        },
        'resident.homes': {
            summary: 'People moved house in the city\'s own life. Someone or somewhere no longer there is left out.',
            schema: 1, payload: Homes, permissions: ['system'],
            plan: (c: Ctx, p: Homes) => {
                const moves = p.moves.filter(m => c.state.residents[m.resident] && c.read.select<boolean>('place', 'exists', m.home));
                return moves.length ? { events: [{ type: 'resident.moved', data: { moves } }] } : {};
            },
        },
    },
    events: {
        ...resident.events,
        'resident.joined': {
            summary: 'Many residents\' records are as given.', data: z.strictObject({ people: z.array(Resident).min(1).max(MANY) }),
            reduce: (s, d: { people: Resident[] }) => { const residents = { ...s.residents }; for (const r of d.people) residents[r.id] = r; return { ...s, residents }; },
            affected: (d: { people: Resident[] }) => d.people.map(r => r.id),
        },
        'resident.moved': {
            summary: 'Residents live somewhere else now.', data: Homes,
            reduce: (s, d: Homes) => { const residents = { ...s.residents }; for (const m of d.moves) if (residents[m.resident]) residents[m.resident] = { ...residents[m.resident]!, home: m.home }; return { ...s, residents }; },
            affected: (d: Homes) => d.moves.map(m => m.resident),
        },
    },
    selectors: {
        ...resident.selectors,
        /** The crowd beyond the named: how many there are, and how many of those the story has met (each counted once). */
        crowd: s => (s.population ? { count: s.population.count, met: Object.keys(s.population.met).length, unnamed: Math.max(0, s.population.count - Object.keys(s.population.met).length) } : null),
        /** Where someone's routine has them at t, or null. */
        routineAt: (s, id: string, t: string) => slotAt(s.residents[id]?.routine ?? [], t),
    },
    migration: { summary: 'Up from 1.0.0: the same people. Down: the same people.', up: (prev: unknown) => structuredClone(prev), down: (cur: unknown) => structuredClone(cur) },
    examples: [...resident.examples, { name: 'a street moves in', ops: [op('resident.many', { people: [{ name: 'Nina Hale', job: 'baker' }, { name: 'Tomas Reed' }] })], expect: 'ok' }, { name: 'a town is brought by its world', role: 'model', ops: [op('resident.many', { people: [{ name: 'Nina Hale' }] })], expect: 'forbidden' }, { name: 'only the city moves people house', ops: [op('resident.homes', { moves: [{ resident: 'x1', home: 'x2' }] })], expect: 'forbidden' }],
};
/** The routine slot in force at t (a slot past midnight belongs to the day it began, and to the small hours after). */
function slotAt(routine: Resident['routine'], t: string) {
    const day = new Date(toMs(t)).getUTCDay(), prev = (day + 6) % 7, hm = t.slice(11, 16);
    return routine.find(x => (x.from <= x.to ? x.days.includes(day) && hm >= x.from && hm < x.to : (x.days.includes(day) && hm >= x.from) || (x.days.includes(prev) && hm < x.to))) ?? null;
}
