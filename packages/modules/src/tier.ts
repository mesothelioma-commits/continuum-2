// Tier 1.0.0 (P09.1, docs/WORLD-SIMULATION.md "Simulation relevance"): how closely the world follows each person, decided from
// the story alone, with the reason. Six tiers: active (in the scene, and the player's character), important (the story's
// people elsewhere), recurring (residents tied to them, met or introduced lately), background (every other
// resident), population (the crowd, counted and never named until met) and dormant (put away by hand, or by the world,
// until something concerns them).
//
// A tier says how much attention someone gets, never what they have or owe: this module writes only its own notes, so
// going up or down cannot touch anyone's money, things, debts, promises, secrets or appointments, and what is due for
// someone comes up whatever their tier. Going up is at once, before anyone deals with them; going down
// waits an hour from when they stopped qualifying, so stepping out and back changes nothing, and is dated from that
// moment, so one long move of the clock says the same as many short ones. Someone put away keeps everything; they
// wake when they enter the scene, someone texts them, something of theirs comes due (a debt, something in the queue), or by hand, and how long they were
// away is kept, once. A resident who walks into the scene is one person: the link between the two records is made when
// it happens and stays, whatever either is called later. Only people closer than background are kept, so ten thousand residents add nothing.
// Follows Continuum Next 0.99.160 (src/state/tiers.js), except for the names, that places are left to their hours, and dormant.
import { z } from 'zod';
import type { ModuleDef, Operation, PlanCtx, Reader, Refusal } from '@cn2/core';
import { Ref, findPerson, no, op } from './shared.ts';
import { STAMP, addMinutes, diffMinutes } from './when.ts';

/** Closest first. */
export const TIERS = ['active', 'important', 'recurring', 'background', 'population', 'dormant'] as const;
export type Tier = (typeof TIERS)[number];
/** Minutes someone keeps their tier after they stop qualifying for it; and how long a meeting keeps someone recurring. */
export const GRACE = 60, RECENT = 14 * 1440;
const NAPS_MAX = 5;
/** How many lines of someone's recent life a scene that mentions them is given. */
export const DETAIL: Readonly<Record<Tier, number>> = Object.freeze({ active: 3, important: 3, recurring: 3, background: 2, population: 0, dormant: 1 });
const At = z.string().regex(STAMP);
const Rec = z.strictObject({
    tier: z.enum(['active', 'important', 'recurring', 'dormant']), why: z.string().max(160), since: At,
    /** When what they qualify by runs out; when they stopped qualifying (they go down an hour later). */
    until: At.optional(), left: At.optional(),
});
type Rec = z.infer<typeof Rec>;
const Nap = z.strictObject({ from: At, until: At, why: z.string().max(160) });
const Keep = z.strictObject({ tier: z.enum(['important', 'recurring']), why: z.string().max(160) });
const State = z.strictObject({ people: z.record(z.string(), Rec), links: z.record(z.string(), z.string()), keeps: z.record(z.string(), Keep), naps: z.record(z.string(), z.array(Nap).max(NAPS_MAX)) });
type State = z.infer<typeof State>;
type Ctx = PlanCtx<State>;
const nowOf = (r: Reader) => r.select<string>('clock', 'at');
const rank = (t: Tier) => TIERS.indexOf(t);
type Actor = { id: string; name: string };
type Res = { id: string; name: string; at: string; ties: Array<{ to: string; text: string }>; notes: Array<{ at: string; text: string; from?: string }>; story?: true };
const low = (t: string) => t.trim().toLowerCase();
/** Where the scene is: the player's place, else the scene's. */
const herePlace = (r: Reader) => { const me = r.select<string | null>('scene', 'player'); return (me ? r.select<string | null>('place', 'placeOf', me) : null) ?? r.select<string | null>('scene', 'place'); };

type Want = { tier: Tier; why: string; until?: string };
const lasting = (at: string) => addMinutes(at, RECENT);
/** The tier someone qualifies for now, and why. */
function qualifies(r: Reader, a: Actor | null, x: Res | null, now: string, here: string | null, cast: ReadonlySet<string>): Want {
    if (a) {
        if (r.select<string | null>('scene', 'player') === a.id) return { tier: 'active', why: 'the player\'s character' };
        if (here && r.select<string | null>('place', 'placeOf', a.id) === here) return { tier: 'active', why: 'in the scene' };
        return { tier: 'important', why: 'one of the story\'s people, elsewhere' };
    }
    const tie = x!.ties.find(t => cast.has(low(t.to)));
    if (tie) return { tier: 'recurring', why: `${tie.to}'s ${tie.text}`.slice(0, 160) };
    const note = x!.notes.findLast(n => !n.from && n.at <= now);
    if (note && now < lasting(note.at)) return { tier: 'recurring', why: 'in the story lately', until: lasting(note.at) };
    if (x!.story && now < lasting(x!.at)) return { tier: 'recurring', why: 'introduced lately', until: lasting(x!.at) };
    return { tier: 'background', why: 'a resident' };
}
type Change = { set: Record<string, Rec>; drop: string[]; links: Record<string, string>; naps: Record<string, z.infer<typeof Nap>[]> };
/** Everyone whose tier or link is not what it should be at `now`. `wake`: people something concerns; `only`: look at this resident alone. */
function settle(s: State, r: Reader, now: string, wake: ReadonlyMap<string, string> = new Map(), only?: string): Change | null {
    const actors = r.select<Actor[]>('actor', 'all'), all = r.has('resident') ? (only ? [r.select<Res | null>('resident', 'get', only)] : r.select<Array<Res | null>>('resident', 'all')) : [], residents = all.filter(x => x !== null);
    const cast = new Set(actors.map(a => low(a.name))), here = herePlace(r), out: Change = { set: {}, drop: [], links: {}, naps: {} };
    const byName = new Map<string, Res>();
    if (actors.some(a => !s.links[a.id])) for (const x of residents) if (!byName.has(low(x.name))) byName.set(low(x.name), x);
    const linked = new Set(Object.values(s.links)), byId = new Map(residents.map(x => [x.id, x]));
    const one = (id: string, a: Actor | null, x: Res | null) => {
        const was = s.people[id];
        // Nothing here can concern a plain resident nobody follows: the common case, for ten thousand of them.
        if (!a && !was && !s.keeps[id] && !x!.ties.length && !x!.notes.length && !x!.story) return;
        let want = qualifies(r, a, x, now, here, cast);
        const keep = s.keeps[id];
        if (keep && rank(keep.tier) < rank(want.tier)) want = { tier: keep.tier, why: keep.why };
        if (was?.tier === 'dormant') {
            const owed = a && r.has('money') ? r.select<Array<{ owner: string | null; name: string; due: string | null; cents: number }>>('money', 'debts').find(d => d.owner === a.id && d.cents > 0 && d.due && d.due > was.since && d.due <= now) : undefined;
            const why = want.tier === 'active' ? 'entered the scene' : wake.get(id) ?? (owed && `${owed.name} is due`.slice(0, 160));
            if (!why) return;
            out.naps[id] = [...(s.naps[id] ?? []), { from: was.since, until: now, why }].slice(-NAPS_MAX);
        }
        const cur: Tier = !was || was.tier === 'dormant' ? 'background' : was.tier;
        let rec: Rec | null;
        if (rank(want.tier) <= rank(cur)) rec = want.tier === 'background' ? null : { tier: want.tier as Rec['tier'], why: want.why, since: want.tier === cur ? was!.since : now, ...(want.until ? { until: want.until } : {}) };
        else {
            const left = was!.left ?? (was!.until && was!.until < now ? was!.until : now), end = addMinutes(left, GRACE);
            rec = end > now ? { ...was!, left } : want.tier === 'background' ? null : { tier: want.tier as Rec['tier'], why: want.why, since: end, ...(want.until ? { until: want.until } : {}) };
        }
        if (!rec) { if (was) out.drop.push(id); }
        else if (!was || JSON.stringify(rec) !== JSON.stringify(was)) out.set[id] = rec;
    };
    for (const a of actors) {
        let id = s.links[a.id];
        if (!id) {
            const x = byName.get(low(a.name));
            if (x && !linked.has(x.id)) { id = x.id; out.links[a.id] = x.id; linked.add(x.id); }
        }
        if (only && id !== only) continue;
        one(id ?? a.id, a, id ? byId.get(id) ?? null : null);
    }
    for (const x of residents) if (!linked.has(x.id)) one(x.id, null, x);
    return Object.keys(out.set).length || out.drop.length || Object.keys(out.links).length || Object.keys(out.naps).length ? out : null;
}
/** One person, in the scene's cast or among the residents, by the id their tier is kept under. */
function subject(c: Ctx, ref: string): { id: string; actor: string | null } | { refuse: Refusal } {
    const f = findPerson(c.read, ref, 'payload.who');
    if ('id' in f) return { id: c.state.links[f.id] ?? f.id, actor: f.id };
    if (f.refuse.code === 'ambiguous' || !c.read.has('resident')) return f;
    const x = c.read.select<Res | null>('resident', 'forName', ref);
    return x ? { id: x.id, actor: Object.entries(c.state.links).find(([, r]) => r === x.id)?.[0] ?? null } : f;
}
const NOTHING: Change = { set: {}, drop: [], links: {}, naps: {} };
const changed = (d: Change | null) => (d ? { events: [{ type: 'tier.changed', data: d }] } : {});
const look: Operation[] = [op('tier.update', {})];
const wake = (id: string, why: string): Operation[] => [op('tier.wake', { who: id, why })];

export const tier: ModuleDef<State> = {
    id: 'tier', version: '1.0.0', engine: '^1.0.0',
    summary: 'How closely the world follows each person (active, important, recurring, background, the crowd, dormant), and why. It never changes what anyone has or owes.',
    requires: { actor: '^1.0.0', clock: '^2.0.0', place: '^1.2.0', scene: '^1.0.0' },
    optional: { resident: '^1.0.0', queue: '^1.0.0', text: '^1.0.0', money: '^1.0.0' },
    state: State, initial: { people: {}, links: {}, keeps: {}, naps: {} },
    commands: {
        'tier.update': {
            summary: 'Everyone\'s tier as the story now stands (the engine, when time moves or someone comes or goes).',
            schema: 1, payload: z.strictObject({ resident: z.string().optional() }), permissions: ['system'], plan: (c: Ctx, p: { resident?: string }) => changed(settle(c.state, c.read, nowOf(c.read), new Map(), p.resident)),
        },
        'tier.rest': {
            summary: 'Put someone away until something concerns them. They keep everything they have and owe, and what is due for them still comes due. Not someone in the scene.',
            schema: 1, payload: z.strictObject({ who: Ref, why: z.string().trim().max(160).optional() }), permissions: ['owner', 'system'],
            plan: (c: Ctx, p: { who: string; why?: string }) => {
                const w = subject(c, p.who);
                if ('refuse' in w) return w;
                const me = c.read.select<string | null>('scene', 'player'), here = herePlace(c.read);
                if (w.actor && (w.actor === me || (here && c.read.select<string | null>('place', 'placeOf', w.actor) === here))) return no('payload.who', 'they are in the scene now');
                if (c.state.people[w.id]?.tier === 'dormant') return {};
                return changed({ ...NOTHING, set: { [w.id]: { tier: 'dormant', why: p.why || 'put away', since: nowOf(c.read) } } });
            },
        },
        'tier.wake': {
            summary: 'Something concerns someone who was put away: they are followed again from now, and how long they were away is kept.',
            schema: 1, payload: z.strictObject({ who: Ref, why: z.string().trim().max(160).optional() }), permissions: ['owner', 'system'],
            plan: (c: Ctx, p: { who: string; why?: string }) => {
                const known = c.state.people[p.who] ? { id: p.who } : subject(c, p.who);
                if ('refuse' in known) return c.role === 'system' ? {} : known;
                if (c.state.people[known.id]?.tier !== 'dormant') return {};
                return changed(settle(c.state, c.read, nowOf(c.read), new Map([[known.id, p.why || 'by hand']])));
            },
        },
        'tier.keep': {
            summary: 'Someone matters to the story: never followed less closely than this (important or recurring), with why; off: no longer.',
            schema: 1, payload: z.strictObject({ who: Ref, tier: z.enum(['important', 'recurring']).optional(), why: z.string().trim().max(160).optional(), off: z.boolean().optional() }), permissions: ['owner', 'system'],
            plan: (c: Ctx, p: { who: string; tier?: 'important' | 'recurring'; why?: string; off?: boolean }) => {
                const w = subject(c, p.who);
                if ('refuse' in w) return w;
                return { events: [{ type: 'tier.kept', data: { id: w.id, ...(p.off ? {} : { keep: { tier: p.tier ?? 'important', why: p.why || 'matters to the story' } }) } }], proposals: look };
            },
        },
    },
    events: {
        'tier.changed': {
            summary: 'People are followed more or less closely (drop: like any other resident), and which resident someone in the story is.',
            data: z.strictObject({ set: z.record(z.string(), Rec), drop: z.array(z.string()), links: z.record(z.string(), z.string()), naps: z.record(z.string(), z.array(Nap).max(NAPS_MAX)) }),
            reduce: (s, d: Change) => {
                const people = { ...s.people, ...d.set };
                for (const id of d.drop) delete people[id];
                // Until now an actor without a resident was kept under their own id: one person, one record.
                for (const a of Object.keys(d.links)) delete people[a];
                return { ...s, people, links: { ...s.links, ...d.links }, naps: { ...s.naps, ...d.naps } };
            },
            affected: (d: Change) => [...Object.keys(d.set), ...d.drop],
        },
        'tier.kept': {
            summary: 'Someone is always followed at least this closely, or no longer.', data: z.strictObject({ id: z.string(), keep: Keep.optional() }),
            reduce: (s, d: { id: string; keep?: z.infer<typeof Keep> }) => { const keeps = { ...s.keeps }; if (d.keep) keeps[d.id] = d.keep; else delete keeps[d.id]; return { ...s, keeps }; }, affected: (d: { id: string }) => [d.id],
        },
    },
    selectors: {
        state: s => s,
        /** The tier of someone, by the id of their record in the scene's cast or among the residents. */
        of: (s, id: string): Tier => s.people[s.links[id] ?? id]?.tier ?? 'background',
        why: (s, id: string) => s.people[s.links[id] ?? id] ?? null,
        /** The one id someone is kept under. */
        subject: (s, id: string) => s.links[id] ?? id,
        naps: (s, id: string) => s.naps[s.links[id] ?? id] ?? [],
        dormant: s => Object.entries(s.people).filter(([, x]) => x.tier === 'dormant').map(([id]) => id),
    },
    hooks: [
        ...['clock.advanced', 'clock.set'].map(on => ({ on, summary: 'Time moved: who is still followed closely.', react: () => look })),
        ...['place.entered', 'place.left', 'scene.changed', 'scene.player_set', 'actor.created'].map(on => ({ on, summary: 'Someone came or went: whoever is in the scene is followed closely at once.', react: () => look })),
        {
            on: 'resident.set', summary: 'A resident is new, or something happened to them: whether the story now follows them.',
            react: (_c, d: Res) => (d.ties.length || d.notes.length || d.story ? [op('tier.update', { resident: d.id })] : []),
        },
        { on: 'resident.joined', summary: 'Many residents are new: whether the story follows any of them.', react: (_c, d: { people: Res[] }) => (d.people.some(r => r.ties.length) ? look : []) },
        { on: 'queue.due', summary: 'Something of theirs has come due: they are followed again first.', react: (c, d: { subject?: string; what: string }) => (d.subject && c.read.select<Tier>('tier', 'of', d.subject) === 'dormant' ? wake(c.read.select<string>('tier', 'subject', d.subject), d.what.slice(0, 160)) : []) },
        {
            on: 'text.sent', summary: 'Someone texted them, or they texted: they are followed again.',
            react: (c, d: { from: { actor?: string }; to: { actor?: string } }) => [d.from.actor, d.to.actor].filter((x): x is string => !!x && c.read.select<Tier>('tier', 'of', x) === 'dormant').flatMap(x => wake(c.read.select<string>('tier', 'subject', x), 'a text')),
        },
    ],
    invariants: s => [
        ...(new Set(Object.values(s.links)).size === Object.keys(s.links).length ? [] : ['two people in the story are the same resident']),
        ...Object.keys(s.links).filter(a => s.people[a]).map(a => `${a} is followed twice`),
    ],
    modelView: () => ({}), modelFields: [],
    examples: (() => {
        const two = [op('actor.create', { name: 'Robin' }), op('actor.create', { name: 'Sam' }), op('scene.player', { actor: 'Sam' }), op('place.create', { name: 'Cafe' }, 2), op('place.move', { actor: 'Sam', to: 'Cafe' })];
        return [
            { name: 'Robin walks in', setup: two, ops: [op('place.move', { actor: 'Robin', to: 'Cafe' })], expect: 'ok' as const },
            { name: 'Robin is put away for now', setup: two, ops: [op('tier.rest', { who: 'Robin', why: 'moved abroad' })], expect: 'ok' as const },
            { name: 'nobody in the scene is put away', setup: two, ops: [op('tier.rest', { who: 'Sam' })], expect: 'refused' as const },
            { name: 'Robin is back', setup: [...two, op('tier.rest', { who: 'Robin' })], ops: [op('tier.wake', { who: 'Robin' })], expect: 'ok' as const },
            { name: 'Robin matters to the story', setup: two, ops: [op('tier.keep', { who: 'Robin', why: 'the player\'s sister' })], expect: 'ok' as const },
            { name: 'nobody by that name', ops: [op('tier.keep', { who: 'Ola' })], expect: 'not_found' as const },
            { name: 'only the engine looks again', ops: [op('tier.update', {})], expect: 'forbidden' as const },
            { name: 'the story does not put people away', role: 'model' as const, setup: two, ops: [op('tier.rest', { who: 'Robin' })], expect: 'forbidden' as const },
        ];
    })(),
};
