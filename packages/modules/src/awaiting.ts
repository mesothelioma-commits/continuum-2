// Await 1.0.0 (P06.2, legacy await.add, await.done): replies people are waiting for ("I messaged the building manager,
// still waiting"). The engine picks when the answer comes, from stable inputs: a person within an hour or a few, in
// waking hours; a business in office hours. The wait ends when the reply comes (await.done, or a text from them,
// when the text module is installed), or when the two are together (the same room, or rooms of the same home): they talk in
// person. Either side is a person in the story or someone named only (the building manager). Follows Continuum Next
// 0.99.160 (src/state/life.js await.add, await.done, closeAwaitsTogether, replyTime), except that the hour chosen comes
// from v2's own record keys, so it is another hour of the same kind than v1 would choose.
import { z } from 'zod';
import type { ModuleDef, Operation, PlanCtx, Reader } from '@cn2/core';
import { Party, Ref, Text, findPerson, nameOf, no, op, party, sameParty } from './shared.ts';
import { STAMP, diffMinutes, replyTime, stamp } from './when.ts';

const KINDS = ['person', 'business'] as const;
const Wait = z.strictObject({
    id: z.string(), who: Party, from: Party, about: z.string().min(1).max(200), kind: z.enum(KINDS), since: z.string().regex(STAMP), at: z.string().regex(STAMP),
    status: z.enum(['waiting', 'answered', 'dropped']), answeredAt: z.string().regex(STAMP).optional(), how: z.literal('in person').optional(),
});
type Wait = z.infer<typeof Wait>;
const State = z.strictObject({ waits: z.record(z.string(), Wait) });
type State = z.infer<typeof State>;
type Ctx = PlanCtx<State>;
type Actor = { id: string; name: string };


export const awaiting: ModuleDef<State> = {
    id: 'await', version: '1.0.0', engine: '^1.0.0',
    summary: 'Replies people are waiting for, and when each will come. A wait ends when the reply comes or the two meet.',
    requires: { clock: '^2.0.0' }, optional: { actor: '^1.0.0', place: '^1.2.0', text: '^1.0.0' },
    state: State, initial: { waits: {} },
    commands: {
        'await.add': {
            summary: 'Someone (who) is waiting to hear back from someone (from) about something; kind person or business (a place in the story is a business); at: when the reply comes, else the engine picks.',
            schema: 1,
            payload: z.strictObject({ who: Ref, from: Ref, about: Text(200).min(1), kind: z.enum(KINDS).optional(), at: z.string().trim().min(1).max(40).optional() }),
            permissions: ['owner', 'player', 'system', 'model'],
            plan: (c: Ctx, p: { who: string; from: string; about: string; kind?: 'person' | 'business'; at?: string }) => {
                const w = party(c.read, p.who, 'payload.who');
                if ('refuse' in w) return w;
                const f = party(c.read, p.from, 'payload.from');
                if ('refuse' in f) return f;
                if (sameParty(c.read, w.party, f.party)) return no('payload.from', 'nobody waits on themselves');
                const kind = p.kind ?? (c.read.has('place') && 'id' in c.read.select<{ id?: string }>('place', 'find', p.from, 'payload.from') ? 'business' : 'person');
                if (Object.values(c.state.waits).some(x => x.status === 'waiting' && sameParty(c.read, x.who, w.party) && sameParty(c.read, x.from, f.party))) return no('payload', 'already waiting on that reply');
                const since = c.read.select<string>('clock', 'at');
                const id = c.newId();
                let at: string;
                if (p.at !== undefined) {
                    const t = stamp(p.at);
                    if (!t) return no('payload.at', 'at must be a time like 2026-10-05T09:15', 'invalid');
                    at = t;
                } else at = replyTime(since, `${id}|${nameOf(c.read, w.party)}|${nameOf(c.read, f.party)}|${p.about}|${since}`, kind);
                if (diffMinutes(since, at) < 0) return no('payload.at', 'a reply cannot come before now');
                const wait: Wait = { id, who: w.party, from: f.party, about: p.about, kind, since, at, status: 'waiting' };
                return { events: [{ type: 'await.added', data: wait }] };
            },
        },
        'await.done': {
            summary: 'A wait is over another way: answered (a call, in person) or dropped (given up). who: only that person\'s wait.',
            schema: 1, payload: z.strictObject({ who: Ref.optional(), from: Ref, how: z.enum(['answered', 'dropped']).optional() }),
            permissions: ['owner', 'player', 'system', 'model'],
            plan: (c: Ctx, p: { who?: string; from: string; how?: 'answered' | 'dropped' }) => {
                const f = party(c.read, p.from, 'payload.from');
                if ('refuse' in f) return f;
                let w: Party | null = null;
                if (p.who) { const x = party(c.read, p.who, 'payload.who'); if ('refuse' in x) return x; w = x.party; }
                const hit = Object.values(c.state.waits).sort((a, b) => a.id.localeCompare(b.id)).find(x => x.status === 'waiting' && sameParty(c.read, x.from, f.party) && (!w || sameParty(c.read, x.who, w)));
                if (!hit) return no('payload.from', `nobody is waiting on a reply from ${p.from}`, 'not_found');
                return { events: [{ type: 'await.closed', data: { id: hit.id, status: p.how ?? 'answered', at: c.read.select<string>('clock', 'at') } }] };
            },
        },
        'await.replied': {
            summary: 'A text came from the one someone was waiting on, to them: the wait is answered (the engine, when a text is sent).',
            schema: 1, payload: z.strictObject({ from: Party, to: Party, at: z.string().regex(STAMP) }), permissions: ['system'],
            plan: (c: Ctx, p: { from: Party; to: Party; at: string }) => ({
                events: Object.values(c.state.waits).sort((a, b) => a.id.localeCompare(b.id)).filter(x => x.status === 'waiting' && sameParty(c.read, x.from, p.from) && sameParty(c.read, x.who, p.to))
                    .map(x => ({ type: 'await.closed', data: { id: x.id, status: 'answered', at: p.at } })),
            }),
        },
        'await.met': {
            summary: 'Two who are together now talk in person: the wait between them is answered (the engine, when someone moves).',
            schema: 1, payload: z.strictObject({ actor: z.string() }), permissions: ['system'],
            plan: (c: Ctx, p: { actor: string }) => {
                const where = (id: string) => c.read.select<string | null>('place', 'placeOf', id);
                const parent = (id: string | null) => (id ? c.read.select<{ parent: string | null } | null>('place', 'get', id)?.parent ?? null : null);
                const near = (a: string, b: string) => { const x = where(a), y = where(b); return !!x && !!y && (x === y || (!!parent(x) && parent(x) === parent(y))); };
                const at = c.read.select<string>('clock', 'at');
                const events = Object.values(c.state.waits).sort((a, b) => a.id.localeCompare(b.id))
                    .filter(x => x.status === 'waiting' && 'actor' in x.who && 'actor' in x.from && (x.who.actor === p.actor || x.from.actor === p.actor) && near(x.who.actor, x.from.actor))
                    .map(x => ({ type: 'await.closed', data: { id: x.id, status: 'answered', at, how: 'in person' } }));
                return { events };
            },
        },
    },
    events: {
        'await.added': { summary: 'Someone is waiting for a reply, due at this time.', data: Wait, reduce: (s, d: Wait) => ({ waits: { ...s.waits, [d.id]: d } }) },
        'await.closed': {
            summary: 'A wait is over: answered (in person, when the two met) or dropped.',
            data: z.strictObject({ id: z.string(), status: z.enum(['answered', 'dropped']), at: z.string().regex(STAMP), how: z.literal('in person').optional() }),
            reduce: (s, d: { id: string; status: 'answered' | 'dropped'; at: string; how?: 'in person' }) => ({ waits: { ...s.waits, [d.id]: { ...s.waits[d.id]!, status: d.status, answeredAt: d.at, ...(d.how ? { how: d.how } : {}) } } }),
        },
    },
    selectors: {
        get: (s, id: string) => s.waits[id] ?? null,
        all: s => Object.values(s.waits),
        /** Open waits, soonest first, each due once its reply time has come by `now`. */
        open: (s, now: string) => Object.values(s.waits).filter(x => x.status === 'waiting').map(x => ({ ...x, due: diffMinutes(x.at, now) >= 0 })).sort((a, b) => a.at.localeCompare(b.at)),
        /** Is anyone waiting on a reply between these two people? */
        between: (s, a: string, b: string) => Object.values(s.waits).some(x => x.status === 'waiting' && 'actor' in x.who && 'actor' in x.from && ((x.who.actor === a && x.from.actor === b) || (x.who.actor === b && x.from.actor === a))),
    },
    hooks: [{
        on: 'text.sent', summary: 'A text from the one someone was waiting on answers the wait.',
        react: (_c, d: { from: Party; to: Party; at: string }): Operation[] => [op('await.replied', { from: d.from, to: d.to, at: d.at })],
    }, {
        on: 'place.entered', summary: 'Someone who goes where the other side of their wait is talks to them in person.',
        react: (c, d: { actor: string }): Operation[] => (c.read.select<Wait[]>('await', 'all').some(x => x.status === 'waiting' && (('actor' in x.who && x.who.actor === d.actor) || ('actor' in x.from && x.from.actor === d.actor))) ? [op('await.met', { actor: d.actor })] : []),
    }],
    invariants: s => Object.entries(s.waits).filter(([k, x]) => k !== x.id).map(([k]) => `wait ${k} is filed under the wrong id`),
    modelView: s => Object.values(s.waits).filter(x => x.status === 'waiting').map(x => ({ id: x.id, about: x.about, at: x.at })), modelFields: ['id', 'about', 'at'],
    examples: [
        { name: 'waiting to hear from the building manager', setup: [op('actor.create', { name: 'Robin' })], ops: [op('await.add', { who: 'Robin', from: 'the building manager', about: 'the broken heater', kind: 'business' })], expect: 'ok' },
        { name: 'nobody waits on themselves', setup: [op('actor.create', { name: 'Robin' })], ops: [op('await.add', { who: 'Robin', from: 'robin', about: 'x' })], expect: 'refused' },
        { name: 'a reply cannot come before now', setup: [op('clock.advance', { minutes: 60 })], ops: [op('await.add', { who: 'Sam', from: 'Jo', about: 'dinner', at: '2026-01-01T09:00' })], expect: 'refused' },
        { name: 'she called instead', setup: [op('await.add', { who: 'Sam', from: 'Jo', about: 'dinner' })], ops: [op('await.done', { from: 'Jo' })], expect: 'ok' },
        { name: 'nobody is waiting on Jo', ops: [op('await.done', { from: 'Jo' })], expect: 'not_found' },
        { name: 'only the engine says a text came', ops: [op('await.replied', { from: { name: 'Jo' }, to: { name: 'Sam' }, at: '2026-01-01T09:00:00' })], expect: 'forbidden' },
        { name: 'only the engine says they met', ops: [op('await.met', { actor: 'x' })], expect: 'forbidden' },
    ],
};

/** Await 1.1.0 (P10.2-3): two who talk on the phone need not wait for each other's reply any more. */
export const awaiting110: ModuleDef<State> = {
    ...awaiting, version: '1.1.0', optional: { ...awaiting.optional, phone: '^1.0.0' },
    hooks: [...awaiting.hooks!, {
        on: 'phone.call_set', summary: 'A call that is answered ends the wait for a reply between the two.',
        react: (_c, d: { from: Party; to: Party; status: string; answered?: string }): Operation[] => (d.status === 'connected' && d.answered
            ? [op('await.replied', { from: d.from, to: d.to, at: d.answered }), op('await.replied', { from: d.to, to: d.from, at: d.answered })] : []),
    }],
    migration: { summary: 'Up from 1.0.0: the same waits. Down: the same.', up: (prev: unknown) => structuredClone(prev), down: (cur: unknown) => structuredClone(cur) },
};
