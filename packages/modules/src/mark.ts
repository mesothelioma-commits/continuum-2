// Mark 1.0.0 (P06.2, legacy mark.add, mark.clear): things on a person, a thing or a place until cleaned off (lipstick
// on a collar, mud on the boots, a stain on the couch), each with where it is, what clears it (wash, if not said) and
// when it fades by itself (hours). Something the story does not track ("the couch") is marked on the room the scene is
// in, with its name in where. Clearing nothing is not an error (a shower with nothing to wash off). Follows Continuum
// Next 0.99.160 (src/state/body.js mark.add, mark.clear, expireMarks), except that the engine gives the ids and a name
// two people or things share is refused.
import { z } from 'zod';
import type { ModuleDef, PlanCtx, Reader } from '@cn2/core';
import { On, Ref, Text, no, op, target } from './shared.ts';
import { STAMP, addMinutes, diffMinutes } from './when.ts';

const Mark = z.strictObject({ id: z.string(), on: On, what: z.string().min(1).max(160), where: z.string().max(200), at: z.string().regex(STAMP), clearedBy: z.array(z.string().max(40)).max(8), expiresAt: z.string().regex(STAMP).nullable(),
    fluid: z.strictObject({ who: z.string(), kind: z.string() }).optional(), drops: z.array(z.strictObject({ at: z.string().regex(STAMP), ml: z.number().positive() })).max(20).optional() });
type Mark = z.infer<typeof Mark>;
const State = z.strictObject({ marks: z.record(z.string(), Mark) });
type State = z.infer<typeof State>;
type Ctx = PlanCtx<State>;
const nowOf = (read: Reader) => read.select<string>('clock', 'at');
const tags = (v: string | readonly string[]) => (typeof v === 'string' ? [v] : v).map(x => x.trim().toLowerCase()).filter(Boolean).slice(0, 8);

const marksOn = (s: State, on: On) => Object.values(s.marks).filter(m => m.on.kind === on.kind && m.on.id === on.id);
const nameOf = (read: Reader, on: On) => read.select<{ name: string } | null>(on.kind, 'get', on.id)?.name ?? on.id;

export const mark: ModuleDef<State> = {
    id: 'mark', version: '1.0.0', engine: '^1.0.0',
    summary: 'Things on a person, a thing or a place until cleaned off or faded: what, where, what clears it.',
    requires: { clock: '^2.0.0' }, optional: { actor: '^1.0.0', item: '^2.0.0', place: '^1.2.0', scene: '^1.0.0' },
    state: State, initial: { marks: {} },
    commands: {
        'mark.add': {
            summary: 'Something on someone or something (on), where on it, what clears it (wash if not said), and hours until it fades (none: until cleared). The same mark again is refreshed.',
            schema: 1,
            payload: z.strictObject({ on: Ref, what: Text(160).min(1), where: Text(80).optional(), clearedBy: z.union([Text(40), z.array(Text(40))]).optional(), hours: z.number().optional() }),
            permissions: ['owner', 'player', 'system', 'model'],
            plan: (c: Ctx, p: { on: string; what: string; where?: string; clearedBy?: string | string[]; hours?: number }) => {
                let where = p.where ?? '';
                let t = target(c.read, p.on);
                if ('refuse' in t) {
                    // Something the story does not track ("the couch"): on the room the scene is in, and say where.
                    const room = c.read.has('scene') ? c.read.select<string | null>('scene', 'place') : null;
                    if (!room || t.refuse.code === 'ambiguous' || p.on.length > 60) return t;
                    t = { on: { kind: 'place', id: room } };
                    where = [p.on.trim(), where].filter(Boolean).join(', ');
                }
                if (p.hours !== undefined && !(p.hours > 0 && p.hours <= 1440)) return no('payload.hours', 'hours must be between 0 and 1440', 'invalid');
                const now = nowOf(c.read);
                const expires = p.hours ? addMinutes(now, p.hours * 60) : null;
                const same = marksOn(c.state, t.on).find(m => m.what.toLowerCase() === p.what.toLowerCase() && m.where.toLowerCase() === where.toLowerCase());
                if (same) return { events: [{ type: 'mark.set', data: { ...same, at: now, expiresAt: expires ?? same.expiresAt } }] };
                const clearedBy = p.clearedBy !== undefined ? tags(p.clearedBy) : ['wash'];
                return { events: [{ type: 'mark.set', data: { id: c.newId(), on: t.on, what: p.what, where, at: now, clearedBy, expiresAt: expires } }] };
            },
        },
        'mark.clear': {
            summary: 'Marks cleaned off: one mark by its id, or those on someone or something, narrowed by what clears them (by), what, and where. Marks on a room that name the thing go too.',
            schema: 1, payload: z.strictObject({ mark: Ref.optional(), on: Ref.optional(), by: Text(40).optional(), what: Text(160).optional(), where: Text(200).optional() }),
            permissions: ['owner', 'player', 'system', 'model'],
            plan: (c: Ctx, p: { mark?: string; on?: string; by?: string; what?: string; where?: string }) => {
                let list: Mark[];
                if (p.mark) {
                    const id = c.state.marks[p.mark] ? p.mark : /\[([^\]]+)\]\s*$/.exec(p.mark)?.[1];
                    if (!id || !c.state.marks[id]) return no('payload.mark', `unknown mark "${p.mark}"`, 'not_found');
                    list = [c.state.marks[id]];
                } else {
                    if (!p.on) return no('payload.on', 'say which mark, or what it is on', 'invalid');
                    const t = target(c.read, p.on);
                    if ('refuse' in t) return t;
                    list = marksOn(c.state, t.on);
                    if (p.by) list = list.filter(m => m.clearedBy.includes(p.by!.toLowerCase()));
                    if (p.what) {
                        // As v1: extra detail is tolerated ("squirt (mouth and chin)" clears "squirt").
                        const w = p.what.toLowerCase().replace(/\s*[([].*$/, '').trim();
                        list = list.filter(m => { const x = m.what.toLowerCase(); return x.includes(w) || (!!w && w.includes(x)); });
                    }
                    if (p.where) list = list.filter(m => m.where.toLowerCase().includes(p.where!.toLowerCase()));
                    // A mark put on a room because the thing was not tracked ("Sam's bed sheets") goes with that thing.
                    const named = (t.on.kind === 'item' ? nameOf(c.read, t.on) : p.on).toLowerCase().replace(/^.*'s\s+/, '').trim();
                    if (named.length >= 4) for (const m of Object.values(c.state.marks)) if (m.on.kind === 'place' && m.where.toLowerCase().includes(named) && !list.includes(m)) list.push(m);
                }
                return list.length ? { events: [{ type: 'mark.cleared', data: { ids: list.map(m => m.id) } }] } : {};
            },
        },
        'mark.fluid': {
            summary: 'A fluid lands on someone or something: a mark that keeps the millilitres and dries (the fluid module, on a release). Inside someone it is gone after about six hours.',
            schema: 1,
            payload: z.strictObject({ on: On, what: z.string().min(1).max(160), where: z.string().max(200), clearedBy: z.array(z.string().max(40)).max(8).optional(), who: z.string(), kind: z.string(), ml: z.number().positive(), inside: z.boolean() }),
            permissions: ['system'],
            plan: (c: Ctx, p: { on: On; what: string; where: string; clearedBy?: string[]; who: string; kind: string; ml: number; inside: boolean }) => {
                const now = nowOf(c.read);
                const had = marksOn(c.state, p.on).find(m => m.what.toLowerCase() === p.what.toLowerCase() && m.where.toLowerCase() === p.where.toLowerCase());
                const base: Mark = had ?? { id: c.newId(), on: p.on, what: p.what, where: p.where, at: now, clearedBy: p.clearedBy ?? ['wash'], expiresAt: null };
                const drops = [...(base.drops ?? []), { at: now, ml: p.ml }].slice(-20);
                return { events: [{ type: 'mark.set', data: { ...base, at: now, fluid: { who: p.who, kind: p.kind }, drops, expiresAt: p.inside ? addMinutes(now, 6 * 60) : null } }] };
            },
        },
        'mark.expire': {
            summary: 'Marks whose time is up fade (the engine, as the clock moves).',
            schema: 1, payload: z.strictObject({}), permissions: ['system'],
            plan: (c: Ctx) => {
                const now = nowOf(c.read);
                const ids = Object.values(c.state.marks).filter(m => m.expiresAt && diffMinutes(m.expiresAt, now) >= 0).map(m => m.id);
                return ids.length ? { events: [{ type: 'mark.cleared', data: { ids } }] } : {};
            },
        },
    },
    events: {
        'mark.set': { summary: 'A mark, as it now is.', data: Mark, reduce: (s, d: Mark) => ({ marks: { ...s.marks, [d.id]: d } }), affected: (d: Mark) => [d.on.id] },
        'mark.cleared': {
            summary: 'Marks are gone.', data: z.strictObject({ ids: z.array(z.string()).min(1) }),
            reduce: (s, d: { ids: string[] }) => { const marks = { ...s.marks }; for (const id of d.ids) delete marks[id]; return { marks }; },
        },
    },
    selectors: {
        all: s => Object.values(s.marks),
        on: (s, kind: On['kind'], id: string) => marksOn(s, { kind, id }),
    },
    hooks: [
        { on: 'clock.advanced', summary: 'Marks whose time is up fade.', react: c => (c.read.select<Mark[]>('mark', 'all').some(m => m.expiresAt && diffMinutes(m.expiresAt, c.read.select<string>('clock', 'at')) >= 0) ? [op('mark.expire', {})] : []) },
        { on: 'clock.set', summary: 'Marks whose time is up fade.', react: c => (c.read.select<Mark[]>('mark', 'all').some(m => m.expiresAt && diffMinutes(m.expiresAt, c.read.select<string>('clock', 'at')) >= 0) ? [op('mark.expire', {})] : []) },
    ],
    invariants: s => Object.entries(s.marks).filter(([k, m]) => k !== m.id).map(([k]) => `mark ${k} is filed under the wrong id`),
    modelView: s => Object.values(s.marks).map(m => ({ id: m.id, on: m.on.id, what: m.what, where: m.where })), modelFields: ['id', 'on', 'what', 'where'],
    examples: [
        { name: 'mud on Sam', setup: [op('actor.create', { name: 'Sam' })], ops: [op('mark.add', { on: 'Sam', what: 'mud', where: 'boots', hours: 12 })], expect: 'ok' },
        { name: 'on nothing known, with no scene', ops: [op('mark.add', { on: 'the couch', what: 'a stain' })], expect: 'not_found' },
        { name: 'fades in at most 60 days', setup: [op('actor.create', { name: 'Sam' })], ops: [op('mark.add', { on: 'Sam', what: 'tan', hours: 5000 })], expect: 'invalid' },
        { name: 'Sam showers', setup: [op('actor.create', { name: 'Sam' }), op('mark.add', { on: 'Sam', what: 'mud' })], ops: [op('mark.clear', { on: 'Sam', by: 'wash' })], expect: 'ok' },
        { name: 'which mark?', ops: [op('mark.clear', { what: 'mud' })], expect: 'invalid' },
        { name: 'only the engine fades marks', ops: [op('mark.expire', {})], expect: 'forbidden' },
        { name: 'only a release lands a fluid', ops: [op('mark.fluid', { on: { kind: 'actor', id: 'x' }, what: 'sweat', where: '', who: 'x', kind: 'sweat', ml: 2, inside: false })], expect: 'forbidden' },
    ],
};
