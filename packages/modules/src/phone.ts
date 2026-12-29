// Phone 1.0.0 (P10.2-3, UX-INTEGRATION.md U07; no counterpart in v1): phone calls as records, and where a phone works.
// A call rings, and is then answered, declined or missed; an answered one ends. Each step happens once, at the story's
// time: a call makes no time pass, so how long it lasted is what the clock says between answering and ending. One nobody
// answers within a minute is missed. A place without reception, or a phone that is off, neither makes nor takes calls:
// whoever calls such a phone only hears that nobody answers (reached: false says why, for the engine). A reply may move
// the clock before it says the call was taken: the story can still answer one missed in the last half hour, as of its ring. An answered call
// drops when one of the two goes where there is no reception.
// Answering also ends the wait for a reply between the two (the await module, 1.1.0).
import { z } from 'zod';
import type { ModuleDef, Operation, PlanCtx, Reader } from '@cn2/core';
import { Party, Ref, findPerson, no, op, party, sameParty } from './shared.ts';
import { STAMP, addMinutes, diffMinutes } from './when.ts';

const Call = z.strictObject({
    id: z.string(), from: Party, to: Party, at: z.string().regex(STAMP), status: z.enum(['ringing', 'connected', 'missed', 'declined', 'ended']),
    /** The other phone rang; false when it was off, without reception, or in use. */
    reached: z.boolean(), answered: z.string().regex(STAMP).optional(), over: z.string().regex(STAMP).optional(), dropped: z.literal(true).optional(),
});
export type Call = z.infer<typeof Call>;
const State = z.strictObject({ calls: z.array(Call).max(200), dark: z.array(z.string()), off: z.array(z.string()) });
type State = z.infer<typeof State>;
type Ctx = PlanCtx<State>;
/** How long a phone rings, in story minutes. */
export const RINGS = 1;
export const MAX_CALLS = 200;
const LATE = 30;
const nowOf = (r: Reader) => r.select<string>('clock', 'at');
const player = (r: Reader) => (r.has('scene') ? r.select<string | null>('scene', 'player') : null);
const open = (x: Call) => x.status === 'ringing' || x.status === 'connected';
const has = (r: Reader, x: Call, p: Party) => sameParty(r, x.from, p) || sameParty(r, x.to, p);

/** Does this side's phone work where it is? Someone named only is somewhere the story does not say: it does. */
function works(r: Reader, s: Pick<State, 'dark' | 'off'>, p: Party): boolean {
    if (!('actor' in p)) return true;
    if (s.off.includes(p.actor)) return false;
    const at = r.has('place') ? r.select<string | null>('place', 'placeOf', p.actor) : null;
    return !at || !r.select<string[]>('place', 'up', at).some(x => s.dark.includes(x));
}
const gone = (r: Reader, p: Party) => 'actor' in p && !r.select<boolean>('actor', 'exists', p.actor);
const set = (x: Call) => ({ type: 'phone.call_set', data: x });

/** The open call a side means: the one with `with`, else the latest in the given state. */
function callOf(c: Ctx, p: { who: string; with?: string }, status: Call['status'], called: boolean): { call: Call; who: Party } | { refuse: never } {
    const w = party(c.read, p.who, 'payload.who'); if ('refuse' in w) return w;
    if (c.role === 'player' && !('actor' in w.party && w.party.actor === player(c.read))) return no('payload.who', 'you use only your own character\'s phone') as never;
    let o: Party | null = null;
    if (p.with) { const x = party(c.read, p.with, 'payload.with'); if ('refuse' in x) return x; o = x.party; }
    const theirs = c.state.calls.filter(x => (called ? sameParty(c.read, x.to, w.party) && x.reached : has(c.read, x, w.party)) && (!o || has(c.read, x, o)));
    const hit = theirs.filter(x => x.status === status).at(-1) ?? (called && c.role === 'model' && !c.state.calls.some(x => open(x) && has(c.read, x, w.party)) ? theirs.filter(x => x.status === 'missed' && diffMinutes(x.at, nowOf(c.read)) <= LATE).at(-1) : undefined);
    return hit ? { call: hit, who: w.party } : no('payload.who', status === 'ringing' ? 'nobody is calling them' : 'they are not on the phone', 'not_found') as never;
}
const Side = z.strictObject({ who: Ref, with: Ref.optional() });

export const phone: ModuleDef<State> = {
    id: 'phone', version: '1.0.0', engine: '^1.0.0',
    summary: 'Phone calls (ringing, answered, declined, missed, ended), and where and whose phone works.',
    requires: { actor: '^1.0.0', clock: '^2.0.0' }, optional: { place: '^1.2.0', scene: '^1.0.0' },
    state: State, initial: { calls: [], dark: [], off: [] },
    commands: {
        'phone.call': {
            summary: 'Someone (from) calls someone (to; in the story or named only): it rings until it is answered or declined, and is missed after a minute.',
            schema: 1, payload: z.strictObject({ from: Ref, to: Ref }), permissions: ['owner', 'player', 'system', 'model'],
            plan: (c: Ctx, p: { from: string; to: string }) => {
                const f = party(c.read, p.from, 'payload.from'); if ('refuse' in f) return f;
                const t = party(c.read, p.to, 'payload.to'); if ('refuse' in t) return t;
                if (c.role === 'player' && !('actor' in f.party && f.party.actor === player(c.read))) return no('payload.from', 'you call only as your own character');
                if (sameParty(c.read, f.party, t.party)) return no('payload.to', 'nobody calls themselves');
                if (!works(c.read, c.state, f.party)) return no('payload.from', 'their phone is off or has no reception');
                if (c.state.calls.some(x => open(x) && (x.status === 'connected' || x.reached || sameParty(c.read, x.from, f.party)) && has(c.read, x, f.party))) return no('payload.from', 'they are on the phone already');
                const busy = c.state.calls.some(x => open(x) && has(c.read, x, t.party));
                return { events: [set({ id: c.newId(), from: f.party, to: t.party, at: nowOf(c.read), status: 'ringing', reached: !busy && works(c.read, c.state, t.party) })] };
            },
        },
        'phone.answer': {
            summary: 'The one whose phone rings (who) answers (with: who is calling, if not the latest).',
            schema: 1, payload: Side, permissions: ['owner', 'player', 'system', 'model'],
            plan: (c: Ctx, p: { who: string; with?: string }) => {
                const f = callOf(c, p, 'ringing', true); if ('refuse' in f) return f;
                const { over, ...call } = f.call;
                return { events: [set({ ...call, status: 'connected', answered: over ? call.at : nowOf(c.read) })] };
            },
        },
        'phone.decline': {
            summary: 'The one whose phone rings (who) turns the call down.',
            schema: 1, payload: Side, permissions: ['owner', 'player', 'system', 'model'],
            plan: (c: Ctx, p: { who: string; with?: string }) => {
                const f = callOf(c, p, 'ringing', true); if ('refuse' in f) return f;
                return { events: [set({ ...f.call, status: 'declined', over: nowOf(c.read) })] };
            },
        },
        'phone.hangup': {
            summary: 'Someone (who) hangs up: the call has ended, or, when nobody had answered, it is missed.',
            schema: 1, payload: Side, permissions: ['owner', 'player', 'system', 'model'],
            plan: (c: Ctx, p: { who: string; with?: string }) => {
                const on = callOf(c, p, 'connected', false);
                if ('call' in on) return { events: [set({ ...on.call, status: 'ended', over: nowOf(c.read) })] };
                const f = callOf(c, p, 'ringing', false);
                if ('refuse' in f || !sameParty(c.read, f.call.from, f.who)) return on;
                return { events: [set({ ...f.call, status: 'missed', over: nowOf(c.read) })] };
            },
        },
        'phone.signal': {
            summary: 'Whether phones have reception in a place and everything in it (on: false for none).',
            schema: 1, payload: z.strictObject({ place: Ref, on: z.boolean() }), permissions: ['owner', 'system', 'model'],
            plan: (c: Ctx, p: { place: string; on: boolean }) => {
                if (!c.read.has('place')) return no('payload.place', 'this story has no places');
                const f = c.read.select<{ id: string } | { refuse: never }>('place', 'find', p.place, 'payload.place'); if ('refuse' in f) return f;
                if (c.state.dark.includes(f.id) !== p.on) return {};
                return { events: [{ type: 'phone.reception', data: { place: f.id, on: p.on } }], proposals: [op('phone.check', {})] };
            },
        },
        'phone.power': {
            summary: 'Someone\'s phone is switched off (on: false; also an empty battery, or left behind) or on again.',
            schema: 1, payload: z.strictObject({ who: Ref, on: z.boolean() }), permissions: ['owner', 'player', 'system', 'model'],
            plan: (c: Ctx, p: { who: string; on: boolean }) => {
                const w = findPerson(c.read, p.who, 'payload.who'); if ('refuse' in w) return w;
                if (c.role === 'player' && w.id !== player(c.read)) return no('payload.who', 'you use only your own character\'s phone');
                if (c.state.off.includes(w.id) !== p.on) return {};
                return { events: [{ type: 'phone.power', data: { who: w.id, on: p.on } }], proposals: [op('phone.check', {})] };
            },
        },
        'phone.check': {
            summary: 'Calls that cannot go on (a phone out of reception or off, someone gone from the story) and ones nobody answered in time are over (the engine).',
            schema: 1, payload: z.strictObject({}), permissions: ['system'],
            plan: (c: Ctx) => {
                const now = nowOf(c.read);
                return { events: c.state.calls.filter(open).flatMap(x => {
                    if (x.status === 'connected') return [x.from, x.to].every(p => !gone(c.read, p) && works(c.read, c.state, p)) ? [] : [set({ ...x, status: 'ended', over: now, dropped: true })];
                    const until = addMinutes(x.at, RINGS), late = diffMinutes(until, now) >= 0;
                    return late || [x.from, x.to].some(p => gone(c.read, p)) || !works(c.read, c.state, x.from) ? [set({ ...x, status: 'missed', over: late ? until : now })] : [];
                }) };
            },
        },
    },
    events: {
        'phone.call_set': {
            summary: 'A call, as it now stands.', data: Call,
            reduce: (s, d: Call) => ({ ...s, calls: s.calls.some(x => x.id === d.id) ? s.calls.map(x => (x.id === d.id ? d : x)) : [...s.calls, d].slice(-MAX_CALLS) }),
            affected: (d: Call) => [d.from, d.to].flatMap(x => ('actor' in x ? [x.actor] : [])),
        },
        'phone.reception': { summary: 'Phones have reception in a place, or none.', data: z.strictObject({ place: z.string(), on: z.boolean() }), reduce: (s, d: { place: string; on: boolean }) => ({ ...s, dark: d.on ? s.dark.filter(x => x !== d.place) : [...s.dark, d.place] }) },
        'phone.power': { summary: 'Someone\'s phone is on or off.', data: z.strictObject({ who: z.string(), on: z.boolean() }), reduce: (s, d: { who: string; on: boolean }) => ({ ...s, off: d.on ? s.off.filter(x => x !== d.who) : [...s.off, d.who] }), affected: (d: { who: string }) => [d.who] },
    },
    selectors: {
        state: s => s, calls: s => s.calls, open: s => s.calls.filter(open), busy: s => s.calls.some(open),
    },
    hooks: [
        ...(['clock.advanced', 'clock.set', 'place.entered', 'actor.removed'] as const).map(on => ({
            on, summary: on === 'place.entered' ? 'A call drops where there is no reception.' : on === 'actor.removed' ? 'Calls with someone who left the story are over.' : 'A call nobody answered is missed.',
            react: (c: { read: Reader }): Operation[] => (c.read.select<boolean>('phone', 'busy') ? [op('phone.check', {})] : []),
        })),
    ],
    invariants: s => [
        ...(new Set(s.calls.map(x => x.id)).size === s.calls.length ? [] : ['two calls share an id']),
        ...s.calls.filter(x => (x.status === 'ringing' || x.status === 'connected') === (x.over !== undefined)).map(x => `call ${x.id} is ${x.status} and ${x.over ? 'over' : 'not over'}`),
    ],
    modelView: s => s.calls.slice(-10).map(x => ({ from: 'actor' in x.from ? x.from.actor : x.from.name, to: 'actor' in x.to ? x.to.actor : x.to.name, status: x.status, at: x.at })), modelFields: ['from', 'to', 'status', 'at'],
    examples: (() => {
        const sam = [op('actor.create', { name: 'Sam' })], ringing = [...sam, op('phone.call', { from: 'Jo', to: 'Sam' })];
        return [
            { name: 'Jo calls Sam', setup: sam, ops: [op('phone.call', { from: 'Jo', to: 'Sam' })], expect: 'ok' as const },
            { name: 'one call at a time', setup: ringing, ops: [op('phone.call', { from: 'Sam', to: 'the landlord' })], expect: 'refused' as const },
            { name: 'Sam picks up', setup: ringing, ops: [op('phone.answer', { who: 'Sam' })], expect: 'ok' as const },
            { name: 'nobody is calling Jo', setup: ringing, ops: [op('phone.answer', { who: 'Jo' })], expect: 'not_found' as const },
            { name: 'the story says later that Sam took it', role: 'model' as const, setup: [...ringing, op('clock.advance', { minutes: 5 })], ops: [op('phone.answer', { who: 'Sam' })], expect: 'ok' as const },
            { name: 'too late by hand', setup: [...ringing, op('clock.advance', { minutes: 5 })], ops: [op('phone.answer', { who: 'Sam' })], expect: 'not_found' as const },
            { name: 'not now', setup: ringing, ops: [op('phone.decline', { who: 'Sam' })], expect: 'ok' as const },
            { name: 'they talk, and hang up', setup: [...ringing, op('phone.answer', { who: 'Sam' }), op('clock.advance', { minutes: 12 })], ops: [op('phone.hangup', { who: 'Sam' })], expect: 'ok' as const },
            { name: 'a call ends once', setup: [...ringing, op('phone.answer', { who: 'Sam' }), op('phone.hangup', { who: 'Sam' })], ops: [op('phone.hangup', { who: 'Sam' })], expect: 'not_found' as const },
            { name: 'no reception in the cellar', setup: [op('place.create', { name: 'Cellar' }, 2)], ops: [op('phone.signal', { place: 'Cellar', on: false })], expect: 'ok' as const },
            { name: 'Sam\'s phone is off', setup: sam, ops: [op('phone.power', { who: 'Sam', on: false })], expect: 'ok' as const },
            { name: 'only the engine ends calls that cannot go on', ops: [op('phone.check', {})], expect: 'forbidden' as const },
        ];
    })(),
};
