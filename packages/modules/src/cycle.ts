// Cycle 1.0.0 (P06.2, legacy cycle.set, cycle.start): repeating calendars on a person, such as a menstrual cycle: a
// length in days, the day it began (day 1), and named phases with what they mean. The day and phase follow from the
// story clock. The campaign or a hand sets one up; the story says when day 1 begins again ("her period started").
// Follows Continuum Next 0.99.160 (src/state/body.js cycle.set, cycle.start, cycleDay, cyclePhase), except that the
// engine gives the ids, day1 must be a time, and naming a cycle that does not exist is refused (v1 made a new one).
import { z } from 'zod';
import type { ModuleDef, PlanCtx, Reader } from '@cn2/core';
import { Ref, Text, findPerson, no, op } from './shared.ts';
import { STAMP, diffMinutes, stamp } from './when.ts';

const Phase = z.strictObject({ from: z.number().int().min(1), to: z.number().int(), text: z.string().max(200), name: z.string().max(40) });
type Phase = z.infer<typeof Phase>;
const Cycle = z.strictObject({ id: z.string(), owner: z.string(), name: z.string().min(1).max(60), length: z.number().int().min(2).max(400), day1: z.string().regex(STAMP).nullable(), phases: z.array(Phase).max(12), private: z.boolean() });
type Cycle = z.infer<typeof Cycle>;
const State = z.strictObject({ cycles: z.record(z.string(), Cycle) });
type State = z.infer<typeof State>;
type Ctx = PlanCtx<State>;

/** Day of the cycle (1 to length) at `now`, or null before day 1 is known. */
export function cycleDay(c: Cycle, now: string): number | null {
    if (!c.day1) return null;
    const days = Math.floor(diffMinutes(c.day1, now) / 1440);
    return (((days % c.length) + c.length) % c.length) + 1;
}
function cycleOf(s: State, read: Reader, ref: string): Cycle | null {
    if (s.cycles[ref]) return s.cycles[ref];
    const hits = Object.values(s.cycles).filter(c => c.name.toLowerCase() === ref.trim().toLowerCase());
    if (hits.length === 1) return hits[0]!;
    // "Sam's period", or the cycle of one person with a cycle of that name.
    const owned = Object.values(s.cycles).filter(c => `${read.select<{ name: string } | null>('actor', 'get', c.owner)?.name.split(' ')[0] ?? ''} ${c.name}`.toLowerCase() === ref.trim().toLowerCase().replace(/'s\b/, ''));
    return owned.length === 1 ? owned[0]! : null;
}
const PhaseIn = z.strictObject({ from: z.number(), to: z.number(), text: Text(200).optional(), name: Text(40).optional() });

export const cycle: ModuleDef<State> = {
    id: 'cycle', version: '1.0.0', engine: '^1.0.0',
    summary: 'Repeating calendars on a person, such as a menstrual cycle: its length, day 1, and phases.',
    requires: { actor: '^1.0.0', clock: '^2.0.0' },
    state: State, initial: { cycles: {} },
    commands: {
        'cycle.set': {
            summary: 'A new cycle (owner, name, length in days, 28 if not said; day1; phases with from and to days; private), or a change to one (cycle: its length, day1 ("" not known), private). By the campaign or by hand.',
            schema: 1,
            payload: z.strictObject({ cycle: Ref.optional(), owner: Ref.optional(), name: Text(60).optional(), length: z.number().optional(), day1: z.union([Text(40).min(1), z.literal('')]).optional(), phases: z.array(PhaseIn).max(40).optional(), private: z.boolean().optional() }),
            permissions: ['owner', 'player', 'system'],
            plan: (c: Ctx, p: { cycle?: string; owner?: string; name?: string; length?: number; day1?: string; phases?: Array<z.infer<typeof PhaseIn>>; private?: boolean }) => {
                const length = p.length === undefined ? undefined : Math.round(p.length);
                if (length !== undefined && !(length >= 2 && length <= 400)) return no('payload.length', 'length must be 2–400 days', 'invalid');
                let day1: string | null | undefined;
                if (p.day1 !== undefined) { day1 = p.day1 === '' ? null : stamp(p.day1); if (day1 === undefined || (p.day1 !== '' && !day1)) return no('payload.day1', 'day1 must be a time like 2026-10-05T00:00, or "" when it is not known', 'invalid'); }
                if (p.cycle) {
                    const had = cycleOf(c.state, c.read, p.cycle);
                    if (!had) return no('payload.cycle', `unknown cycle "${p.cycle}"`, 'not_found');
                    if (length !== undefined) { const past = had.phases.find(x => x.to > length); if (past) return no('payload.length', `a phase runs to day ${past.to}: the cycle must be at least that long`); }
                    return { events: [{ type: 'cycle.set', data: { ...had, ...(length !== undefined ? { length } : {}), ...(day1 !== undefined ? { day1 } : {}), ...(p.private !== undefined ? { private: p.private } : {}) } }] };
                }
                if (!p.owner) return no('payload.owner', 'a new cycle needs its owner', 'invalid');
                const w = findPerson(c.read, p.owner, 'payload.owner');
                if ('refuse' in w) return w;
                if (!p.name) return no('payload.name', 'a new cycle needs a name', 'invalid');
                const len = length ?? 28;
                const phases: Phase[] = [];
                for (const [i, x] of (p.phases ?? []).slice(0, 12).entries()) {
                    const from = Math.round(x.from), to = Math.round(x.to);
                    if (!(from >= 1 && to >= from && to <= len)) return no(`payload.phases.${i}`, 'each phase needs from/to days within the cycle', 'invalid');
                    phases.push({ from, to, text: x.text ?? '', name: x.name ?? '' });
                }
                return { events: [{ type: 'cycle.set', data: { id: c.newId(), owner: w.id, name: p.name, length: len, day1: day1 ?? null, phases, private: !!p.private } }] };
            },
        },
        'cycle.start': {
            summary: 'Day 1 of a cycle begins today (the cycle, or its owner\'s).',
            schema: 1, payload: z.strictObject({ cycle: Ref.optional(), owner: Ref.optional() }), permissions: ['owner', 'player', 'system', 'model'],
            plan: (c: Ctx, p: { cycle?: string; owner?: string }) => {
                let hit = p.cycle ? cycleOf(c.state, c.read, p.cycle) : null;
                if (!hit && p.owner) { const w = findPerson(c.read, p.owner, 'payload.owner'); if ('id' in w) hit = Object.values(c.state.cycles).find(x => x.owner === w.id) ?? null; }
                if (!hit) return no('payload.cycle', `unknown cycle "${p.cycle ?? p.owner ?? ''}"`, 'not_found');
                return { events: [{ type: 'cycle.set', data: { ...hit, day1: `${c.read.select<string>('clock', 'at').slice(0, 10)}T00:00:00` } }] };
            },
        },
    },
    events: { 'cycle.set': { summary: 'A cycle, as it now is.', data: Cycle, reduce: (s, d: Cycle) => ({ cycles: { ...s.cycles, [d.id]: d } }), affected: (d: Cycle) => [d.owner] } },
    selectors: {
        all: s => Object.values(s.cycles),
        /** Day and phase of a cycle at `now`. */
        phase: (s, id: string, now: string) => { const c = s.cycles[id]; const day = c ? cycleDay(c, now) : null; return day == null ? null : { day, phase: c!.phases.find(x => day >= x.from && day <= x.to) ?? null }; },
    },
    invariants: s => Object.values(s.cycles).flatMap(c => [...(c.phases.some(x => x.to > c.length) ? [`cycle ${c.id} has a phase past its length`] : [])]),
    modelView: s => Object.values(s.cycles).map(c => ({ id: c.id, owner: c.owner, name: c.name, private: c.private })), modelFields: ['id', 'owner', 'name', 'private'],
    examples: [
        { name: 'Robin\'s cycle', setup: [op('actor.create', { name: 'Robin' })], ops: [op('cycle.set', { owner: 'Robin', name: 'Period', day1: '2025-12-20T00:00', phases: [{ from: 1, to: 5, name: 'period', text: 'cramps' }] })], expect: 'ok' },
        { name: 'a phase past the end', setup: [op('actor.create', { name: 'Robin' })], ops: [op('cycle.set', { owner: 'Robin', name: 'Period', length: 10, phases: [{ from: 1, to: 12 }] })], expect: 'invalid' },
        { name: 'set up by the campaign or by hand', role: 'model', setup: [op('actor.create', { name: 'Robin' })], ops: [op('cycle.set', { owner: 'Robin', name: 'Period' })], expect: 'forbidden' },
        { name: 'it started today', setup: [op('actor.create', { name: 'Robin' }), op('cycle.set', { owner: 'Robin', name: 'Period' })], ops: [op('cycle.start', { owner: 'Robin' })], expect: 'ok' },
        { name: 'no such cycle', ops: [op('cycle.start', { cycle: 'moon' })], expect: 'not_found' },
    ],
};
