// Touch 1.0.0 (P06.2, legacy contact.set, contact.end, act.set, act.end): who is touching whom and how (a hug, holding
// hands, a lap, sex), for how long, and the sex acts two people are in, with their position and props. Each kind of
// contact lasts at least its usual length when the story records it (the tracker tends to give the minutes that just
// passed); it ends early by contact.end, when its time is up, or when the two are no longer in the same place (moving
// to another room ends it, except held hands, which go along). Oral sex and intercourse bare the hips (clothing). An
// act is checked against the bodies (a blowjob needs a penis; the roles swap if the bodies only fit the other way)
// and, from a model, against hard and firm limits; it sets the contact and both people's poses.
//
// Follows Continuum Next 0.99.160 (src/state/physical.js contact.*, expireContacts, physicalPass; src/state/acts.js),
// except that two people a model puts in contact while apart are refused with the reason (v1 moved the player), a
// number of minutes out of range is refused, and what touch teaches (body facts felt, the notes from measurements) is
// knowledge's (see evidence/P06/follow-ups.md). The act's catalog entry comes in the operation (spec), as in v1.
import { z } from 'zod';
import type { ModuleDef, Operation, PlanCtx, Reader } from '@cn2/core';
import { Ref, findPerson, no, op } from './shared.ts';
import { STAMP, addMinutes, diffMinutes } from './when.ts';
import { lacks } from './anatomy.ts';
import { willingness } from './willing.ts';

export const CONTACT_KINDS: Record<string, number> = {
    hug: 5, kiss: 3, 'hold-hands': 20, 'hand-waist': 15, 'hand-breast': 10, 'hand-penis': 15,
    lap: 60, 'side-by-side': 120, cuddle: 90, touch: 10, oral: 10, intercourse: 15, 'hand-pussy': 10,
};
const KINDS = Object.keys(CONTACT_KINDS) as [string, ...string[]];
const BARES: Record<string, 'a' | 'b' | 'both'> = { oral: 'b', intercourse: 'both' };
export const FAMILIES = ['penetration', 'oral', 'hands', 'rub', 'breasts', 'mutual', 'watch'] as const;
const PARTS = ['penis', 'vulva', 'breasts'] as const;
const POSES = ['standing', 'walking', 'seated', 'seated upright', 'reclining', 'lying down', 'kneeling', 'crouching', 'leaning forward', 'on all fours', 'straddling'] as const;
const FACING = ['toward', 'away', 'side-on'] as const;

const Contact = z.strictObject({ a: z.string(), b: z.string(), kind: z.enum(KINDS), at: z.string().regex(STAMP), until: z.string().regex(STAMP), place: z.string().nullable() });
type Contact = z.infer<typeof Contact>;
const Named = z.strictObject({ id: z.string().min(1).max(64), label: z.string().min(1).max(80) });
const Act = z.strictObject({
    a: z.string(), b: z.string(), act: z.string(), label: z.string(), family: z.enum(FAMILIES), contact: z.enum(KINDS).nullable(), position: Named.nullable(), mods: z.array(Named).max(12),
    at: z.string().regex(STAMP), until: z.string().regex(STAMP),
});
type Act = z.infer<typeof Act>;
const State = z.strictObject({ contacts: z.record(z.string(), Contact), acts: z.record(z.string(), Act) });
type State = z.infer<typeof State>;
type Ctx = PlanCtx<State>;

const Needs = z.strictObject({ a: z.array(z.enum(PARTS)).max(3).optional(), b: z.array(z.enum(PARTS)).max(3).optional() });
const Side = z.strictObject({ pose: z.enum(POSES).optional(), facing: z.enum(FACING).optional() });
const Spec = z.strictObject({
    act: z.strictObject({ id: z.string().min(1).max(64), label: z.string().min(1).max(80), family: z.enum(FAMILIES), contact: z.enum(KINDS).optional(), needs: Needs.optional() }),
    position: z.strictObject({ id: z.string().min(1).max(64), label: z.string().min(1).max(80), fits: z.array(z.enum(FAMILIES)).min(1), a: Side.optional(), b: Side.optional() }).optional(),
    mods: z.array(z.strictObject({ id: z.string().min(1).max(64), label: z.string().min(1).max(80), gives: z.enum(PARTS).optional() })).max(12).optional(),
});
type Spec = z.infer<typeof Spec>;

export const contactKey = (a: string, b: string, kind: string) => `${[a, b].sort().join('+')}:${kind}`;
const pairKey = (a: string, b: string) => [a, b].sort().join('+');
const nowOf = (read: Reader) => read.select<string>('clock', 'at');
const placeOf = (read: Reader, id: string) => read.select<string | null>('place', 'placeOf', id);
const first = (read: Reader, id: string) => (read.select<{ name: string } | null>('actor', 'get', id)?.name ?? id).split(' ')[0]!;
const involves = (x: { a: string; b: string }, a: string, b: string | null) => (x.a === a || x.b === a) && (!b || x.a === b || x.b === b);

/** Which needed parts each side lacks, by what the story says about their bodies (a strap-on does for the one who penetrates). */
function missing(read: Reader, a: string, b: string, act: Spec['act'], mods: NonNullable<Spec['mods']>) {
    if (!read.has('physique')) return [];
    const out: Array<{ who: string; part: string }> = [];
    for (const [r, who] of [['a', a], ['b', b]] as const) for (const part of act.needs?.[r] ?? []) {
        if (!lacks(read, who, part)) continue;
        if (part === 'penis' && r === 'a' && mods.some(m => m.gives === 'penis')) continue;
        out.push({ who, part });
    }
    return out;
}
/** The minutes a contact lasts: as asked, but from a model at least its usual length. */
const lasting = (role: string, asked: number | undefined, usual: number) => (asked === undefined ? usual : role === 'model' ? Math.max(asked, usual) : asked);
/** Contact between two in the same place, and what it bares. */
function contactPlan(c: Ctx, a: string, b: string, kind: string, mins: number): { events: Array<{ type: string; data: unknown }>; proposals: Operation[] } | { refuse: never } {
    const la = placeOf(c.read, a), lb = placeOf(c.read, b);
    if (!la || la !== lb) return no('payload.b', c.role === 'model' && la !== lb ? `${first(c.read, a)} and ${first(c.read, b)} are not in the same place: say who moves first` : 'they are not in the same place') as never;
    const now = nowOf(c.read);
    const who = BARES[kind] === 'both' ? [a, b] : BARES[kind] === 'b' ? [b] : [];
    return {
        events: [{ type: 'touch.contact_set', data: { a, b, kind, at: now, until: addMinutes(now, mins), place: null } }],
        proposals: c.read.has('clothing') ? who.map(w => op('clothing.bare', { who: w, zone: 'hips' })) : [],
    };
}

export const touch: ModuleDef<State> = {
    id: 'touch', version: '1.0.0', engine: '^1.0.0',
    summary: 'Who is touching whom and how, for how long, and the sex acts two people are in, with position and props.',
    requires: { actor: '^1.0.0', clock: '^2.0.0', place: '^1.2.0' }, optional: { clothing: '^1.0.0', posture: '^1.0.0', physique: '^1.0.0', consent: '^1.0.0', relation: '^1.0.0', meter: '^1.0.0' },
    state: State, initial: { contacts: {}, acts: {} },
    commands: {
        'touch.set': {
            summary: `Two people in contact (a: the one doing it, whose hand it is, who sits on the lap): ${KINDS.join(', ')}. minutes: how long (its usual length if not said; from a model, at least that).`,
            schema: 1, payload: z.strictObject({ a: Ref, b: Ref, kind: z.enum(KINDS), minutes: z.number().min(1).max(600).optional() }),
            permissions: ['owner', 'player', 'system', 'model'],
            plan: (c: Ctx, p: { a: string; b: string; kind: string; minutes?: number }) => {
                const a = findPerson(c.read, p.a, 'payload.a'); if ('refuse' in a) return a;
                const b = findPerson(c.read, p.b, 'payload.b'); if ('refuse' in b) return b;
                if (a.id === b.id) return no('payload.b', 'contact needs two people');
                return contactPlan(c, a.id, b.id, p.kind, lasting(c.role, p.minutes, CONTACT_KINDS[p.kind]!));
            },
        },
        'touch.end': {
            summary: 'Contact ends: a\'s with b (with anyone if b is not given), of one kind or all; the act it belonged to ends too.',
            schema: 1, payload: z.strictObject({ a: Ref, b: Ref.optional(), kind: z.enum(KINDS).optional() }), permissions: ['owner', 'player', 'system', 'model'],
            plan: (c: Ctx, p: { a: string; b?: string; kind?: string }) => {
                const a = findPerson(c.read, p.a, 'payload.a'); if ('refuse' in a) return a;
                let b: string | null = null;
                if (p.b) { const x = findPerson(c.read, p.b, 'payload.b'); if ('refuse' in x) return x; b = x.id; }
                const contacts = Object.entries(c.state.contacts).filter(([, x]) => involves(x, a.id, b) && (!p.kind || x.kind === p.kind)).map(([k]) => k);
                const acts = Object.entries(c.state.acts).filter(([, x]) => involves(x, a.id, b) && (!p.kind || x.contact === p.kind)).map(([k]) => k);
                return contacts.length || acts.length ? { events: [{ type: 'touch.ended', data: { contacts, acts } }] } : {};
            },
        },
        'touch.act': {
            summary: 'Two people are in a sex act (a: the one penetrating, using the mouth or the hands; b: the one receiving; swapped if the bodies only fit the other way), from the catalog entry (spec: act, position, mods); minutes as for contact. A new act between the same two replaces the old one.',
            schema: 1, payload: z.strictObject({ a: Ref, b: Ref, spec: Spec, minutes: z.number().min(1).max(600).optional() }), permissions: ['owner', 'player', 'system', 'model'],
            plan: (c: Ctx, p: { a: string; b: string; spec: Spec; minutes?: number }) => {
                const fa = findPerson(c.read, p.a, 'payload.a'); if ('refuse' in fa) return fa;
                const fb = findPerson(c.read, p.b, 'payload.b'); if ('refuse' in fb) return fb;
                let a = fa.id, b = fb.id;
                if (a === b) return no('payload.b', 'an act needs two people (someone alone: no act)');
                const { act, position } = p.spec;
                const mods = p.spec.mods ?? [];
                if (position && !position.fits.includes(act.family)) return no('payload.spec.position', `${position.label} is not a position for ${act.label}`, 'invalid');
                let lack = missing(c.read, a, b, act, mods);
                if (lack.length && !missing(c.read, b, a, act, mods).length) { [a, b] = [b, a]; lack = []; }
                if (lack.length) return no('payload.spec', `${act.label} needs ${lack.map(l => `${first(c.read, l.who)} to have a ${l.part}`).join(' and ')}, and the story says otherwise`);
                if (!placeOf(c.read, a) && !placeOf(c.read, b)) return no('payload.a', 'they are nowhere');
                if (c.role === 'model' && c.read.has('consent')) {
                    for (const [who, other] of [[a, b], [b, a]] as const) for (const [key, label] of [[act.id, act.label], ...(position ? [[position.id, position.label]] : []), ...mods.map(m => [m.id, m.label])] as Array<[string, string]>) {
                        if (willingness(c.read, who, other, key, { words: [label] }).stance === 'hard limit') return no('payload.spec', `${label} is over ${first(c.read, who)}'s limit; it did not happen (only the player can record it by hand)`);
                    }
                }
                const mins = lasting(c.role, p.minutes, act.contact ? CONTACT_KINDS[act.contact]! : 15);
                const events: Array<{ type: string; data: unknown }> = [];
                const proposals: Operation[] = [];
                if (act.contact) {
                    const r = contactPlan(c, a, b, act.contact, mins);
                    if ('refuse' in r) return r;
                    events.push(...r.events); proposals.push(...r.proposals);
                } else if (placeOf(c.read, a) !== placeOf(c.read, b)) return no('payload.b', 'they are not in the same place');
                if (position && c.read.has('posture')) for (const [who, other, r] of [[a, b, 'a'], [b, a, 'b']] as const) {
                    const side = position[r] ?? {};
                    proposals.push(op('posture.set', { who, to: other, distance: 'touching', ...(side.pose ? { pose: side.pose } : {}), ...(side.facing ? { facing: side.facing } : {}) }));
                }
                const now = nowOf(c.read);
                events.push({ type: 'touch.act_set', data: { a, b, act: act.id, label: act.label, family: act.family, contact: act.contact ?? null, position: position ? { id: position.id, label: position.label } : null, mods: mods.map(m => ({ id: m.id, label: m.label })), at: now, until: addMinutes(now, mins) } });
                return { events, proposals };
            },
        },
        'touch.stop': {
            summary: 'They stop the act (b left out: everything a is doing with anyone), and its contact ends.',
            schema: 1, payload: z.strictObject({ a: Ref, b: Ref.optional() }), permissions: ['owner', 'player', 'system', 'model'],
            plan: (c: Ctx, p: { a: string; b?: string }) => {
                const a = findPerson(c.read, p.a, 'payload.a'); if ('refuse' in a) return a;
                let b: string | null = null;
                if (p.b) { const x = findPerson(c.read, p.b, 'payload.b'); if ('refuse' in x) return x; b = x.id; }
                const acts = Object.entries(c.state.acts).filter(([, x]) => involves(x, a.id, b));
                const contacts = Object.entries(c.state.contacts).filter(([, k]) => acts.some(([, x]) => x.contact === k.kind && involves(k, x.a, x.b))).map(([k]) => k);
                // As v1: ending the act's contact also ends any other act between them on that contact.
                const more = Object.entries(c.state.acts).filter(([, y]) => acts.some(([, x]) => x.contact && y.contact === x.contact && involves(y, x.a, x.b))).map(([k]) => k);
                const ids = [...new Set([...acts.map(([k]) => k), ...more])];
                return ids.length ? { events: [{ type: 'touch.ended', data: { contacts, acts: ids } }] } : {};
            },
        },
        'touch.expire': {
            summary: 'Contact and acts whose time is up end (the engine, as the clock moves).',
            schema: 1, payload: z.strictObject({}), permissions: ['system'],
            plan: (c: Ctx) => {
                const now = nowOf(c.read);
                const contacts = Object.entries(c.state.contacts).filter(([, x]) => diffMinutes(x.until, now) >= 0).map(([k]) => k);
                const acts = Object.entries(c.state.acts).filter(([, x]) => diffMinutes(x.until, now) >= 0).map(([k]) => k);
                return contacts.length || acts.length ? { events: [{ type: 'touch.ended', data: { contacts, acts } }] } : {};
            },
        },
        'touch.settle': {
            summary: 'After a turn: contact and acts need both people in the same place; moving to another room ends contact, except held hands (the engine).',
            schema: 1, payload: z.strictObject({}), permissions: ['system'],
            plan: (c: Ctx) => {
                const contacts: string[] = [], placed: Array<{ key: string; place: string }> = [];
                for (const [k, x] of Object.entries(c.state.contacts)) {
                    const pa = placeOf(c.read, x.a), pb = placeOf(c.read, x.b);
                    if (!pa || pa !== pb) { contacts.push(k); continue; }
                    const at = x.place ?? pa;
                    if (at !== pa && x.kind !== 'hold-hands') contacts.push(k);
                    else if (x.place === null) placed.push({ key: k, place: pa });
                }
                const acts = Object.entries(c.state.acts).filter(([, x]) => { const pa = placeOf(c.read, x.a); return !pa || pa !== placeOf(c.read, x.b); }).map(([k]) => k);
                const events = [];
                if (placed.length) events.push({ type: 'touch.placed', data: { placed } });
                if (contacts.length || acts.length) events.push({ type: 'touch.ended', data: { contacts, acts } });
                return { events };
            },
        },
    },
    events: {
        'touch.contact_set': { summary: 'Two people are in contact until a time.', data: Contact, reduce: (s, d: Contact) => ({ ...s, contacts: { ...s.contacts, [contactKey(d.a, d.b, d.kind)]: d } }), affected: (d: Contact) => [d.a, d.b] },
        'touch.act_set': { summary: 'Two people are in an act until a time.', data: Act, reduce: (s, d: Act) => ({ ...s, acts: { ...s.acts, [pairKey(d.a, d.b)]: d } }), affected: (d: Act) => [d.a, d.b] },
        'touch.placed': {
            summary: 'Where contact is happening, as first seen after a turn.', data: z.strictObject({ placed: z.array(z.strictObject({ key: z.string(), place: z.string() })) }),
            reduce: (s, d: { placed: Array<{ key: string; place: string }> }) => { const contacts = { ...s.contacts }; for (const x of d.placed) if (contacts[x.key]) contacts[x.key] = { ...contacts[x.key]!, place: x.place }; return { ...s, contacts }; },
        },
        'touch.ended': {
            summary: 'Contact and acts ended.', data: z.strictObject({ contacts: z.array(z.string()), acts: z.array(z.string()) }),
            reduce: (s, d: { contacts: string[]; acts: string[] }) => { const contacts = { ...s.contacts }, acts = { ...s.acts }; for (const k of d.contacts) delete contacts[k]; for (const k of d.acts) delete acts[k]; return { contacts, acts }; },
        },
    },
    selectors: {
        contacts: s => Object.values(s.contacts),
        acts: s => Object.values(s.acts).sort((x, y) => (x.at < y.at ? 1 : -1)),
        /** Is this person in any of these kinds of contact? */
        inAny: (s, who: string, kinds: readonly string[]) => Object.values(s.contacts).some(c => (c.a === who || c.b === who) && kinds.includes(c.kind)),
    },
    hooks: [
        { on: 'clock.advanced', summary: 'Contact and acts whose time is up end.', react: () => [op('touch.expire', {})] },
        { on: 'clock.set', summary: 'Contact and acts whose time is up end.', react: () => [op('touch.expire', {})] },
    ],
    invariants: s => [
        ...Object.entries(s.contacts).filter(([k, c]) => k !== contactKey(c.a, c.b, c.kind)).map(([k]) => `contact ${k} is filed under the wrong key`),
        ...Object.entries(s.acts).filter(([k, x]) => k !== pairKey(x.a, x.b)).map(([k]) => `act ${k} is filed under the wrong pair`),
    ],
    modelView: s => ({ contacts: Object.values(s.contacts).map(c => ({ a: c.a, b: c.b, kind: c.kind })), acts: Object.values(s.acts).map(x => ({ a: x.a, b: x.b, act: x.label })) }), modelFields: ['contacts', 'acts'],
    examples: [
        { name: 'a hug', setup: [op('place.create', { name: 'Lounge' }, 2), op('actor.create', { name: 'Sam' }), op('actor.create', { name: 'Robin' }), op('place.move', { actor: 'Sam', to: 'Lounge' }), op('place.move', { actor: 'Robin', to: 'Lounge' })], ops: [op('touch.set', { a: 'Sam', b: 'Robin', kind: 'hug' })], expect: 'ok' },
        { name: 'not when apart', setup: [op('place.create', { name: 'Lounge' }, 2), op('actor.create', { name: 'Sam' }), op('actor.create', { name: 'Robin' }), op('place.move', { actor: 'Sam', to: 'Lounge' })], ops: [op('touch.set', { a: 'Sam', b: 'Robin', kind: 'hug' })], expect: 'refused' },
        { name: 'the hug ends', setup: [op('actor.create', { name: 'Sam' })], ops: [op('touch.end', { a: 'Sam' })], expect: 'ok' },
        { name: 'an act needs two', setup: [op('actor.create', { name: 'Sam' })], ops: [op('touch.act', { a: 'Sam', b: 'Sam', spec: { act: { id: 'kissing', label: 'Kissing', family: 'mutual' } } })], expect: 'refused' },
        { name: 'they stop', setup: [op('actor.create', { name: 'Sam' })], ops: [op('touch.stop', { a: 'Sam' })], expect: 'ok' },
        { name: 'only the engine ends what has run out', ops: [op('touch.expire', {})], expect: 'forbidden' },
        { name: 'only the engine settles a turn', ops: [op('touch.settle', {})], expect: 'forbidden' },
    ],
};
