// Text 1.0.0 (P06.2, legacy text.add, text.read): phone texts between people in the story or people named only (the
// landlord). A text is unread until the one it is to reads it; the sender has seen it. One sent for later (at) arrives
// then. A text from the one someone was waiting on answers the wait (the await module). The newest 200 are kept.
// Follows Continuum Next 0.99.160 (src/state/life.js text.add, text.read, arrivedTexts), except that the engine gives
// the ids, a text over 600 characters is refused (v1 cut it), and a first name two people share is refused.
import { z } from 'zod';
import type { ModuleDef, PlanCtx, Reader } from '@cn2/core';
import { Party, Text, no, op, party, sameParty } from './shared.ts';
import { STAMP, diffMinutes, stamp } from './when.ts';

const Msg = z.strictObject({ id: z.string(), from: Party, to: Party, text: z.string().min(1).max(600), at: z.string().regex(STAMP), read: z.boolean() });
type Msg = z.infer<typeof Msg>;
const State = z.strictObject({ texts: z.array(Msg).max(200) });
type State = z.infer<typeof State>;
type Ctx = PlanCtx<State>;
export const MAX_TEXTS = 200;
const nowOf = (read: Reader) => read.select<string>('clock', 'at');
const Who = Text(80).min(1);

export const text: ModuleDef<State> = {
    id: 'text', version: '1.0.0', engine: '^1.0.0',
    summary: 'Phone texts: who sent what to whom and when, and whether it has been read.',
    requires: { clock: '^2.0.0' }, optional: { actor: '^1.0.0' },
    state: State, initial: { texts: [] },
    commands: {
        'text.add': {
            summary: 'A text from someone to someone (people in the story or named only). at: when it was sent or will arrive (now if not said); read: the one it is to has read it.',
            schema: 1, payload: z.strictObject({ from: Who, to: Who, text: Text(600).min(1), at: Text(40).min(1).optional(), read: z.boolean().optional() }),
            permissions: ['owner', 'player', 'system', 'model'],
            plan: (c: Ctx, p: { from: string; to: string; text: string; at?: string; read?: boolean }) => {
                const f = party(c.read, p.from, 'payload.from'); if ('refuse' in f) return f;
                const t = party(c.read, p.to, 'payload.to'); if ('refuse' in t) return t;
                const body = p.text.trim();
                if (!body) return no('payload.text', 'a text needs text', 'invalid');
                let at = nowOf(c.read);
                if (p.at !== undefined) { const x = stamp(p.at); if (!x) return no('payload.at', 'at must be a time like 2026-10-05T09:15', 'invalid'); at = x; }
                if (c.state.texts.some(x => sameParty(c.read, x.from, f.party) && sameParty(c.read, x.to, t.party) && x.text === body)) return no('payload.text', 'that text is already recorded');
                return { events: [{ type: 'text.sent', data: { id: c.newId(), from: f.party, to: t.party, text: body, at, read: !!p.read } }] };
            },
        },
        'text.read': {
            summary: 'Someone read the texts that have reached them (from: only those from one person).',
            schema: 1, payload: z.strictObject({ who: Who, from: Who.optional() }), permissions: ['owner', 'player', 'system', 'model'],
            plan: (c: Ctx, p: { who: string; from?: string }) => {
                const w = party(c.read, p.who, 'payload.who'); if ('refuse' in w) return w;
                let f: ReturnType<typeof party> | null = null;
                if (p.from) { f = party(c.read, p.from, 'payload.from'); if ('refuse' in f) return f; }
                const now = nowOf(c.read);
                const ids = c.state.texts.filter(x => !x.read && diffMinutes(x.at, now) >= 0 && sameParty(c.read, x.to, w.party) && (!f || !('party' in f) || sameParty(c.read, x.from, f.party))).map(x => x.id);
                return ids.length ? { events: [{ type: 'text.read', data: { ids } }] } : {};
            },
        },
    },
    events: {
        'text.sent': {
            summary: 'A text was sent.', data: Msg,
            reduce: (s, d: Msg) => ({ texts: [...s.texts, d].slice(-MAX_TEXTS) }),
            affected: (d: Msg) => [d.from, d.to].flatMap(x => ('actor' in x ? [x.actor] : [])),
        },
        'text.read': { summary: 'Texts were read.', data: z.strictObject({ ids: z.array(z.string()).min(1) }), reduce: (s, d: { ids: string[] }) => ({ texts: s.texts.map(x => (d.ids.includes(x.id) ? { ...x, read: true } : x)) }) },
    },
    selectors: {
        all: s => s.texts,
        /** Texts that have reached their reader by `now`. */
        arrived: (s, now: string) => s.texts.filter(x => diffMinutes(x.at, now) >= 0),
        unread: (s, now: string) => s.texts.filter(x => !x.read && diffMinutes(x.at, now) >= 0),
    },
    invariants: s => (new Set(s.texts.map(x => x.id)).size === s.texts.length ? [] : ['two texts share an id']),
    modelView: s => s.texts.slice(-20).map(x => ({ from: 'actor' in x.from ? x.from.actor : x.from.name, to: 'actor' in x.to ? x.to.actor : x.to.name, text: x.text, at: x.at, read: x.read })), modelFields: ['from', 'to', 'text', 'at', 'read'],
    examples: [
        { name: 'the landlord texts Sam', ops: [op('text.add', { from: 'the landlord', to: 'Sam', text: 'Rent is due Friday' })], expect: 'ok' },
        { name: 'a text needs text', ops: [op('text.add', { from: 'Jo', to: 'Sam', text: '   ' })], expect: 'invalid' },
        { name: 'the same text twice', setup: [op('text.add', { from: 'Jo', to: 'Sam', text: 'hi' })], ops: [op('text.add', { from: 'jo', to: 'Sam', text: 'hi' })], expect: 'refused' },
        { name: 'Sam reads them', setup: [op('text.add', { from: 'Jo', to: 'Sam', text: 'hi' })], ops: [op('text.read', { who: 'Sam' })], expect: 'ok' },
    ],
};
