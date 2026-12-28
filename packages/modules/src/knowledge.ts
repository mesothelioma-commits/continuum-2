// Knowledge 1.0.0 (P06.2, legacy fact.add, fact.reveal, fact.set, fact.remove, fact.change, belief.set, belief.drop,
// belief.confirm): what is true in the story and who knows it, and what people believe. A fact is known by everyone or
// by the people named; telling someone (or saying it aloud, so whoever can hear learns it too, overheard) adds them,
// with who told them and how. A fact that changes is learned anew only by those told (by default those present; a
// correction by hand, everyone); the others keep the old version as an out-of-date belief. A belief has a certainty
// (suspects, believes, sure) and a source, may be marked wrong, and when confirmed becomes knowledge. A fact for one
// scene ends when the scene moves on, or six story hours later. Follows Continuum Next 0.99.160 (src/state/ops.js
// fact.*, knownBy, nearTwin, endSceneFacts, factLive; src/state/knowledge.js), except that the engine gives the ids,
// a fact or belief is found by its id or its words, and words two beliefs share never pick one.
import { z } from 'zod';
import type { ModuleDef, Operation, PlanCtx, Reader } from '@cn2/core';
import { Ref, Text, findOne, findPerson, no, op, same } from './shared.ts';
import { canHear } from './space.ts';
import { STAMP, diffMinutes, stamp } from './when.ts';
import { nearlySame } from './words.ts';
import { Gone, Prints, addGone, dropGone, goneMatch, guarded, MAX_GONE } from './forgotten.ts';

export const ZONES = ['head', 'chest', 'waist', 'hips', 'back', 'arms', 'hands', 'legs', 'feet'] as const;
export const LEARN_HOW = ['told', 'overheard', 'saw', 'read', 'guessed'] as const;
export const CERTAINTY = ['suspects', 'believes', 'sure'] as const;
export const SOURCES = ['saw', 'told', 'heard', 'guess', 'assumes', 'remembers'] as const;
/** A fact for one scene also ends this many story minutes after it was stated. */
export const SCENE_FACT_MINUTES = 6 * 60;

const Known = z.union([z.literal('all'), z.array(z.string())]);
type Known = z.infer<typeof Known>;
const Learned = z.strictObject({ from: z.string().optional(), how: z.enum(LEARN_HOW).optional(), at: z.string().regex(STAMP) });
const Fact = z.strictObject({
    id: z.string(), name: z.string().min(1).max(1500), knownBy: Known, at: z.string().regex(STAMP), tags: z.array(z.string()).max(8), keys: z.array(z.string()).max(12), played: z.boolean(),
    about: z.string().optional(), zone: z.enum([...ZONES, 'any']).optional(), until: z.union([z.literal('scene'), z.string().regex(STAMP)]).optional(), scene: z.string().nullable().optional(),
    learned: z.record(z.string(), Learned).optional(),
});
type Fact = z.infer<typeof Fact>;
const Belief = z.strictObject({
    id: z.string(), who: z.string(), name: z.string().min(1).max(400), certainty: z.enum(CERTAINTY), source: z.union([z.enum(SOURCES), z.literal('')]), wrong: z.boolean().nullable(),
    truth: z.string().max(300), fact: z.string().nullable(), at: z.string().regex(STAMP), from: z.string().optional(), outdated: z.literal(true).optional(),
});
type Belief = z.infer<typeof Belief>;
const State = z.strictObject({ facts: z.record(z.string(), Fact), beliefs: z.record(z.string(), Belief) });
type State = z.infer<typeof State>;
type Ctx = PlanCtx<State>;
type R<T> = T | { refuse: never };

const nowOf = (read: Reader) => read.select<string>('clock', 'at');
const sceneOf = (read: Reader) => (read.has('scene') ? read.select<string | null>('scene', 'place') : null);
/** Is a fact in force: not past its time, and a scene's fact only while the scene stays and for six hours. */
export function live(f: Fact, scene: string | null, now: string): boolean {
    if (!f.until) return true;
    if (f.until === 'scene') return (f.scene ?? null) === scene && !(diffMinutes(f.at, now) > SCENE_FACT_MINUTES);
    return diffMinutes(f.until, now) < 0;
}
function people(read: Reader, refs: string | readonly string[] | undefined, field: string): R<{ ids: Known }> {
    if (refs === undefined || refs === 'all') return { ids: 'all' };
    const list = typeof refs === 'string' ? [refs] : refs;
    if (!list.length || list.includes('all')) return { ids: 'all' };
    const ids: string[] = [];
    for (const r of list) { const f = findPerson(read, r, field); if ('refuse' in f) return f as never; if (!ids.includes(f.id)) ids.push(f.id); }
    return { ids };
}
const keyList = (v: string | readonly string[] | undefined) => (v === undefined || v === '' ? [] : [...new Set((typeof v === 'string' ? v.split(',') : v).map(k => k.trim().toLowerCase()).filter(k => k.length >= 2 && k.length <= 40))].slice(0, 12));
const findFact = (c: Ctx, ref: string, field = 'payload.fact') => findOne(c.state.facts, ref, 'fact', field);
/** A belief by id, else by its words (someone's own, when who is given). */
function findBelief(s: State, who: string | null, ref: string, field: string): { id: string } | { refuse: never } | null {
    if (Object.hasOwn(s.beliefs, ref)) return { id: ref };
    const hits = Object.values(s.beliefs).filter(b => (!who || b.who === who) && same(b.name, ref)).sort((a, b) => a.id.localeCompare(b.id));
    if (hits.length > 1) return no(field, `${hits.length} beliefs say that; name one by id or say whose`, 'ambiguous', hits.map(h => ({ id: h.id, name: h.name }))) as never;
    return hits[0] ? { id: hits[0].id } : null;
}
const SCENE_WORDS = /\s*It(?:'|’)?s for this scene\.?/i;

const Who = z.union([Ref, z.array(Ref).max(40)]);
const Keys = z.union([Text(600), z.array(Text(40)).max(40)]);

export const knowledge: ModuleDef<State> = {
    id: 'knowledge', version: '1.0.0', engine: '^1.0.0',
    summary: 'What is true in the story and who knows it, and what people believe (with certainty, source, and whether they are wrong).',
    requires: { actor: '^1.0.0', clock: '^2.0.0' }, optional: { place: '^1.2.0', scene: '^1.0.0' },
    state: State, initial: { facts: {}, beliefs: {} },
    commands: {
        'knowledge.add': {
            summary: 'Record a fact: who knows it (everyone if not said), whom it is about, a body zone, tags and search keys, and until when it holds ("scene", or a time). A model restating a fact in nearly the same words updates it.',
            schema: 1,
            payload: z.strictObject({ text: Text(1500).min(1), knownBy: Who.optional(), about: Ref.optional(), zone: z.enum([...ZONES, 'any']).optional(), tags: z.array(Text(80).min(1)).max(8).optional(), keys: Keys.optional(), until: Text(40).min(1).optional() }),
            permissions: ['owner', 'player', 'system', 'model'],
            plan: (c: Ctx, p: { text: string; knownBy?: string | string[]; about?: string; zone?: Fact['zone']; tags?: string[]; keys?: string | string[]; until?: string }) => {
                // v1: the tracker wrote "It's for this scene." (and an id in brackets) into the text instead of until.
                const words = SCENE_WORDS.test(p.text);
                const text = (words ? p.text.replace(new RegExp(SCENE_WORDS.source, 'gi'), ' ').replace(/\s*\[[a-z0-9-]{8,}\]\s*$/, '').replace(/\s{2,}/g, ' ').trim() : p.text.replace(/\s*\[[a-z0-9-]{8,}\]\s*$/, '').trim()) || p.text;
                const scene = sceneOf(c.read), now = nowOf(c.read);
                if (Object.values(c.state.facts).some(f => live(f, scene, now) && same(f.name, text))) return no('payload.text', 'that fact is already recorded');
                let until: 'scene' | string | undefined = words && p.until === undefined ? 'scene' : undefined;
                if (p.until !== undefined) { const t = p.until === 'scene' ? 'scene' : stamp(p.until); if (!t) return no('payload.until', 'until must be "scene" or a time', 'invalid'); until = t; }
                const kb = people(c.read, p.knownBy, 'payload.knownBy');
                if ('refuse' in kb) return kb;
                if (c.role === 'model' && !until) {
                    const twin = Object.values(c.state.facts).find(f => live(f, scene, now) && nearlySame(text, f.name));
                    if (twin) {
                        const knownBy: Known = twin.knownBy === 'all' ? 'all' : kb.ids === 'all' ? 'all' : [...new Set([...twin.knownBy, ...kb.ids])];
                        return { events: [{ type: 'knowledge.fact_set', data: { ...twin, name: text, at: now, played: true, knownBy } }] };
                    }
                }
                let about: string | undefined;
                if (p.about !== undefined) { const f = findPerson(c.read, p.about, 'payload.about'); if ('refuse' in f) return f; about = f.id; }
                if (c.role === 'model' && p.tags?.includes('core')) return no('payload.tags', 'the core tag is the campaign\'s or a person\'s to give');
                const fact: Fact = {
                    id: c.newId(), name: text, knownBy: kb.ids, at: now, tags: p.tags ?? [], keys: keyList(p.keys), played: c.role !== 'system',
                    ...(about ? { about } : {}), ...(p.zone ? { zone: p.zone } : {}), ...(until === 'scene' ? { until, scene } : until ? { until } : {}),
                };
                return { events: [{ type: 'knowledge.fact_set', data: fact }] };
            },
        },
        'knowledge.reveal': {
            summary: 'Someone learns a fact: to whom (everyone if not said), from whom and how (told, overheard, saw, read, guessed). Said aloud (aloud, with from), whoever can hear the speaker learns it too, as overheard.',
            schema: 1, payload: z.strictObject({ fact: Ref, to: Who.optional(), from: Ref.optional(), how: z.enum(LEARN_HOW).optional(), aloud: z.boolean().optional() }),
            permissions: ['owner', 'player', 'system', 'model'],
            plan: (c: Ctx, p: { fact: string; to?: string | string[]; from?: string; how?: (typeof LEARN_HOW)[number]; aloud?: boolean }) => {
                const ff = findFact(c, p.fact);
                if ('refuse' in ff) return ff;
                const f = c.state.facts[ff.id]!;
                const how = p.how ?? (p.from !== undefined ? 'told' : undefined);
                let from: string | null = null;
                if (p.from !== undefined) { const x = findPerson(c.read, p.from, 'payload.from'); if ('refuse' in x) return x; from = x.id; }
                if (p.aloud && !from) return no('payload.from', 'aloud needs from: who said it');
                if (f.knownBy === 'all') return {};
                let to: Known = [];
                if (p.to !== undefined || !p.aloud) { const kb = people(c.read, p.to, 'payload.to'); if ('refuse' in kb) return kb; to = kb.ids; }
                const at = nowOf(c.read);
                let knownBy: Known = [...f.knownBy];
                const learned = { ...f.learned };
                const learn = (who: string | 'all', way: string | undefined) => {
                    if (who === 'all') { knownBy = 'all'; return; }
                    if (knownBy === 'all' || knownBy.includes(who) || who === from) return;
                    knownBy.push(who);
                    if (from || way) learned[who] = { ...(from ? { from } : {}), ...(way ? { how: way as (typeof LEARN_HOW)[number] } : {}), at };
                };
                for (const who of to === 'all' ? ['all'] : to) learn(who, how);
                if (p.aloud && from && c.read.has('place')) {
                    for (const a of c.read.select<Array<{ id: string }>>('actor', 'all')) {
                        if (a.id !== from && canHear(c.read, a.id, from).answer === 'yes') learn(a.id, to !== 'all' && to.includes(a.id) ? how : 'overheard');
                    }
                }
                const next: Fact = { ...f, knownBy };
                if (Object.keys(learned).length) next.learned = learned;
                return { events: [{ type: 'knowledge.fact_set', data: next }] };
            },
        },
        'knowledge.update': {
            summary: 'Change a fact by hand: its words, who knows it, tags, search keys.',
            schema: 1, payload: z.strictObject({ fact: Ref, text: Text(1500).min(1).optional(), knownBy: Who.optional(), tags: z.array(Text(80).min(1)).max(8).optional(), keys: Keys.optional() }),
            permissions: ['owner', 'player', 'system'],
            plan: (c: Ctx, p: { fact: string; text?: string; knownBy?: string | string[]; tags?: string[]; keys?: string | string[] }) => {
                const ff = findFact(c, p.fact);
                if ('refuse' in ff) return ff;
                const next: Fact = { ...c.state.facts[ff.id]! };
                if (p.tags !== undefined) next.tags = p.tags;
                if (p.text !== undefined) next.name = p.text;
                if (p.knownBy !== undefined) { const kb = people(c.read, p.knownBy, 'payload.knownBy'); if ('refuse' in kb) return kb; next.knownBy = kb.ids; }
                if (p.keys !== undefined) next.keys = keyList(p.keys);
                return { events: [{ type: 'knowledge.fact_set', data: next }] };
            },
        },
        'knowledge.remove': {
            summary: 'Take a fact out of the story, by hand.',
            schema: 1, payload: z.strictObject({ fact: Ref }), permissions: ['owner', 'player', 'system'],
            plan: (c: Ctx, p: { fact: string }) => { const ff = findFact(c, p.fact); return 'refuse' in ff ? ff : { events: [{ type: 'knowledge.fact_removed', data: { id: ff.id } }] }; },
        },
        'knowledge.change': {
            summary: 'A fact changed. Those told (toldTo; by default those in the scene, or everyone for a change by hand) learn the new words; the others who knew it keep the old as an out-of-date belief.',
            schema: 1, payload: z.strictObject({ fact: Ref, text: Text(1500).min(1), toldTo: Who.optional() }),
            permissions: ['owner', 'player', 'system', 'model'],
            plan: (c: Ctx, p: { fact: string; text: string; toldTo?: string | string[] }) => {
                const ff = findFact(c, p.fact);
                if ('refuse' in ff) return ff;
                const f = c.state.facts[ff.id]!;
                if (p.text === f.name) return no('payload.text', 'nothing changed');
                const actors = c.read.select<Array<{ id: string }>>('actor', 'all').map(a => a.id);
                let told: string[];
                if (p.toldTo !== undefined) {
                    told = [];
                    for (const r of typeof p.toldTo === 'string' ? [p.toldTo] : p.toldTo) { const x = findPerson(c.read, r, 'payload.toldTo'); if ('refuse' in x) return x; told.push(x.id); }
                } else if (c.role === 'owner' || c.role === 'player') told = actors;
                else { const here = sceneOf(c.read); told = here && c.read.has('place') ? actors.filter(a => c.read.select<string | null>('place', 'placeOf', a) === here) : []; }
                const at = nowOf(c.read);
                const learners = new Set(told);
                let knownBy: string[] = f.knownBy === 'all' ? [...actors] : [...f.knownBy];
                const events: Array<{ type: string; data: unknown }> = [];
                for (const who of [...knownBy]) {
                    if (learners.has(who)) continue;
                    const b: Belief = { id: c.newId(), who, name: f.name.slice(0, 400), certainty: 'sure', source: 'remembers', wrong: true, truth: p.text.slice(0, 300), fact: f.id, at, outdated: true };
                    events.push({ type: 'knowledge.believed', data: b });
                    knownBy = knownBy.filter(x => x !== who);
                }
                for (const who of learners) if (!knownBy.includes(who)) knownBy.push(who);
                events.unshift({ type: 'knowledge.fact_set', data: { ...f, name: p.text, knownBy } });
                return { events };
            },
        },
        'knowledge.believe': {
            summary: 'What someone believes: new words, or a belief named (belief) to change; certainty (suspects, believes, sure), source (saw, told, heard, guess, assumes, remembers; "" clears), from whom ("" clears), whether it is wrong ("" not known), the truth, the fact it is about ("" none).',
            schema: 1,
            payload: z.strictObject({
                who: Ref, text: Text(400).min(1).optional(), belief: Ref.optional(), certainty: z.enum(CERTAINTY).optional(), source: z.union([z.enum(SOURCES), z.literal('')]).optional(),
                from: z.union([Ref, z.literal('')]).optional(), wrong: z.union([z.boolean(), z.literal('')]).optional(), truth: Text(300).optional(), fact: z.union([Ref, z.literal('')]).optional(),
            }),
            permissions: ['owner', 'player', 'system', 'model'],
            plan: (c: Ctx, p: { who: string; text?: string; belief?: string; certainty?: Belief['certainty']; source?: Belief['source']; from?: string; wrong?: boolean | ''; truth?: string; fact?: string }) => {
                const w = findPerson(c.read, p.who, 'payload.who');
                if ('refuse' in w) return w;
                const at = nowOf(c.read);
                let found = p.belief !== undefined ? findBelief(c.state, null, p.belief, 'payload.belief') : p.text !== undefined ? findBelief(c.state, w.id, p.text, 'payload.text') : null;
                if (found && 'refuse' in found) return found;
                if (p.belief !== undefined && !found) return no('payload.belief', `no belief "${p.belief}"`, 'not_found');
                let b: Belief;
                if (found) b = { ...c.state.beliefs[found.id]! };
                else {
                    if (p.text === undefined) return no('payload.text', 'a belief needs text', 'invalid');
                    b = { id: c.newId(), who: w.id, name: p.text, certainty: 'believes', source: '', wrong: null, truth: '', fact: null, at };
                }
                if (p.text !== undefined) b.name = p.text;
                if (p.certainty !== undefined) b.certainty = p.certainty;
                if (p.source !== undefined) b.source = p.source;
                if (p.from !== undefined) { if (p.from) { const x = findPerson(c.read, p.from, 'payload.from'); if ('refuse' in x) return x; b.from = x.id; } else delete b.from; }
                if (p.wrong !== undefined) b.wrong = p.wrong === '' ? null : p.wrong;
                if (p.truth !== undefined) b.truth = p.truth;
                if (p.fact !== undefined) { if (p.fact) { const x = findFact(c, p.fact, 'payload.fact'); if ('refuse' in x) return x; b.fact = x.id; } else b.fact = null; }
                b.at = at;
                return { events: [{ type: 'knowledge.believed', data: b }] };
            },
        },
        'knowledge.drop': {
            summary: 'Someone no longer believes something (who: only theirs).',
            schema: 1, payload: z.strictObject({ belief: Ref, who: Ref.optional() }), permissions: ['owner', 'player', 'system', 'model'],
            plan: (c: Ctx, p: { belief: string; who?: string }) => {
                let who: string | null = null;
                if (p.who) { const x = findPerson(c.read, p.who, 'payload.who'); if ('refuse' in x) return x; who = x.id; }
                const b = findBelief(c.state, who, p.belief, 'payload.belief');
                if (!b) return no('payload.belief', `no belief "${p.belief}"`, 'not_found');
                return 'refuse' in b ? b : { events: [{ type: 'knowledge.dropped', data: { id: b.id } }] };
            },
        },
        'knowledge.confirm': {
            summary: 'A belief turns out true: it becomes knowledge of the believer (the fact it is about, or a new one) and is no longer a belief.',
            schema: 1, payload: z.strictObject({ belief: Ref, who: Ref.optional() }), permissions: ['owner', 'player', 'system', 'model'],
            plan: (c: Ctx, p: { belief: string; who?: string }) => {
                let who: string | null = null;
                if (p.who) { const x = findPerson(c.read, p.who, 'payload.who'); if ('refuse' in x) return x; who = x.id; }
                const found = findBelief(c.state, who, p.belief, 'payload.belief');
                if (!found) return no('payload.belief', `no belief "${p.belief}"`, 'not_found');
                if ('refuse' in found) return found;
                const b = c.state.beliefs[found.id]!;
                if (b.wrong) return no('payload.belief', 'that belief is marked wrong; drop it instead');
                const f = b.fact ? c.state.facts[b.fact] : undefined;
                const fact: Fact = f
                    ? { ...f, knownBy: f.knownBy === 'all' || f.knownBy.includes(b.who) ? f.knownBy : [...f.knownBy, b.who] }
                    : { id: c.newId(), name: b.name, knownBy: [b.who], at: nowOf(c.read), tags: [], keys: [], played: false };
                return { events: [{ type: 'knowledge.fact_set', data: fact }, { type: 'knowledge.dropped', data: { id: b.id } }] };
            },
        },
        'knowledge.scene': {
            summary: 'The scene moved: facts for the scene it left end now (the engine).',
            schema: 1, payload: z.strictObject({ place: z.string() }), permissions: ['system'],
            plan: (c: Ctx, p: { place: string }) => {
                const here = p.place || null, at = nowOf(c.read);
                const ids = Object.values(c.state.facts).filter(f => f.until === 'scene' && (f.scene ?? null) !== here).map(f => f.id).sort();
                return ids.length ? { events: [{ type: 'knowledge.ended', data: { ids, at } }] } : {};
            },
        },
    },
    events: {
        'knowledge.fact_set': { summary: 'A fact, as it now stands.', data: Fact, reduce: (s, d: Fact) => ({ ...s, facts: { ...s.facts, [d.id]: d } }) },
        'knowledge.fact_removed': { summary: 'A fact was taken out.', data: z.strictObject({ id: z.string() }), reduce: (s, d: { id: string }) => { const facts = { ...s.facts }; delete facts[d.id]; return { ...s, facts }; } },
        'knowledge.ended': {
            summary: 'Facts for a scene the story has left end at this time.', data: z.strictObject({ ids: z.array(z.string()).min(1), at: z.string().regex(STAMP) }),
            reduce: (s, d: { ids: string[]; at: string }) => ({ ...s, facts: { ...s.facts, ...Object.fromEntries(d.ids.map(id => [id, { ...s.facts[id]!, until: d.at }])) } }),
        },
        'knowledge.believed': { summary: 'A belief, as it now stands.', data: Belief, reduce: (s, d: Belief) => ({ ...s, beliefs: { ...s.beliefs, [d.id]: d } }) },
        'knowledge.dropped': { summary: 'A belief is no more.', data: z.strictObject({ id: z.string() }), reduce: (s, d: { id: string }) => { const beliefs = { ...s.beliefs }; delete beliefs[d.id]; return { ...s, beliefs }; } },
    },
    selectors: {
        fact: (s, id: string) => s.facts[id] ?? null,
        facts: s => Object.values(s.facts),
        beliefs: s => Object.values(s.beliefs),
        /** Is this fact in force, with the scene in `scene` at `now`? */
        live: (s, id: string, scene: string | null, now: string) => (s.facts[id] ? live(s.facts[id], scene, now) : false),
        /** Does this person know this fact? */
        knows: (s, who: string, id: string) => { const f = s.facts[id]; return !!f && (f.knownBy === 'all' || f.knownBy.includes(who)); },
    },
    hooks: [{
        on: 'scene.changed', summary: 'Facts for a scene the story has left end.',
        react: (c, d: { place: string | null }): Operation[] => (c.read.select<Fact[]>('knowledge', 'facts').some(f => f.until === 'scene' && (f.scene ?? null) !== d.place) ? [op('knowledge.scene', { place: d.place ?? '' })] : []),
    }],
    invariants: s => [
        ...Object.entries(s.facts).filter(([k, f]) => k !== f.id).map(([k]) => `fact ${k} is filed under the wrong id`),
        ...Object.entries(s.beliefs).filter(([k, b]) => k !== b.id).map(([k]) => `belief ${k} is filed under the wrong id`),
    ],
    modelView: s => Object.values(s.facts).map(f => ({ id: f.id, text: f.name, knownBy: f.knownBy })), modelFields: ['id', 'text', 'knownBy'],
    examples: [
        { name: 'only Robin knows', setup: [op('actor.create', { name: 'Robin' })], ops: [op('knowledge.add', { text: 'The spare key is under the mat', knownBy: ['Robin'] })], expect: 'ok' },
        { name: 'already recorded', setup: [op('knowledge.add', { text: 'It is raining' })], ops: [op('knowledge.add', { text: 'it is raining' })], expect: 'refused' },
        { name: 'Robin tells Sam', setup: [op('actor.create', { name: 'Robin' }), op('actor.create', { name: 'Sam' }), op('knowledge.add', { text: 'The key is under the mat', knownBy: 'Robin' })], ops: [op('knowledge.reveal', { fact: 'The key is under the mat', to: 'Sam', from: 'Robin' })], expect: 'ok' },
        { name: 'said aloud needs a speaker', setup: [op('actor.create', { name: 'Robin' }), op('knowledge.add', { text: 'The key is under the mat', knownBy: 'Robin' })], ops: [op('knowledge.reveal', { fact: 'The key is under the mat', aloud: true })], expect: 'refused' },
        { name: 'reworded by hand', setup: [op('knowledge.add', { text: 'Rent is due Friday' })], ops: [op('knowledge.update', { fact: 'Rent is due Friday', text: 'Rent is due on the first', tags: ['core'] })], expect: 'ok' },
        { name: 'taken out by hand', setup: [op('knowledge.add', { text: 'Rent is due Friday' })], ops: [op('knowledge.remove', { fact: 'Rent is due Friday' })], expect: 'ok' },
        { name: 'a model cannot take a fact out', role: 'model', setup: [op('knowledge.add', { text: 'Rent is due Friday' })], ops: [op('knowledge.remove', { fact: 'Rent is due Friday' })], expect: 'forbidden' },
        { name: 'the party moved; Sam was not told', setup: [op('actor.create', { name: 'Robin' }), op('actor.create', { name: 'Sam' }), op('knowledge.add', { text: 'The party is at Jo\'s', knownBy: ['Robin', 'Sam'] })], ops: [op('knowledge.change', { fact: 'The party is at Jo\'s', text: 'The party is at Lee\'s', toldTo: ['Robin'] })], expect: 'ok' },
        { name: 'Sam suspects it', setup: [op('actor.create', { name: 'Sam' })], ops: [op('knowledge.believe', { who: 'Sam', text: 'Robin is hiding something', certainty: 'suspects', source: 'guess' })], expect: 'ok' },
        { name: 'no such belief', setup: [op('actor.create', { name: 'Sam' })], ops: [op('knowledge.believe', { who: 'Sam', belief: 'The moon is cheese', certainty: 'sure' })], expect: 'not_found' },
        { name: 'Sam stops believing it', setup: [op('actor.create', { name: 'Sam' }), op('knowledge.believe', { who: 'Sam', text: 'Robin is hiding something' })], ops: [op('knowledge.drop', { belief: 'Robin is hiding something', who: 'Sam' })], expect: 'ok' },
        { name: 'it was true', setup: [op('actor.create', { name: 'Sam' }), op('knowledge.believe', { who: 'Sam', text: 'Robin is planning a party' })], ops: [op('knowledge.confirm', { belief: 'Robin is planning a party' })], expect: 'ok' },
        { name: 'a wrong belief is not confirmed', setup: [op('actor.create', { name: 'Sam' }), op('knowledge.believe', { who: 'Sam', text: 'Robin is angry', wrong: true })], ops: [op('knowledge.confirm', { belief: 'Robin is angry' })], expect: 'refused' },
        { name: 'only the engine ends scene facts', ops: [op('knowledge.scene', { place: '' })], expect: 'forbidden' },
    ],
};

// Knowledge 1.1.0 (P07.1): a fact taken out by hand (knowledge.remove) or reworded by hand (knowledge.update) leaves a
// fingerprint of its words, never the words; the same words then cannot come back as a fact from the story model or the
// engine (added, reworded, changed or confirmed from a belief): that is refused with the reason. Only a person brings them
// back, which clears the fingerprint. A change in the story (knowledge.change) is not a correction: the old words were
// true until then, and may be true again.
// 1.1.0 also learns by feel (P07.2: a hand learns what it touches), and records a fact exactly as it was perceived
// (knowledge.observed: who saw it, who overheard it, or nobody but the story) or someone learning a known fact
// (knowledge.learn), for the senses module.
export const LEARN_HOW_110 = [...LEARN_HOW, 'felt'] as const;
const Learned110 = Learned.extend({ how: z.enum(LEARN_HOW_110).optional() });
const Fact110 = Fact.extend({ learned: z.record(z.string(), Learned110).optional() });
type Fact110 = z.infer<typeof Fact110>;
const State110 = z.strictObject({ facts: z.record(z.string(), Fact110), beliefs: z.record(z.string(), Belief), forgotten: z.array(Gone).max(MAX_GONE) });
type State110 = z.infer<typeof State110>;
const Learner = z.strictObject({ who: Ref, how: z.enum(LEARN_HOW_110).optional(), from: Ref.optional() });
type Learner = z.infer<typeof Learner>;
/** Learners by id, each once, with their receipt. */
function learners(c: PlanCtx<State110>, list: readonly Learner[], at: string): { ids: string[]; learned: Record<string, z.infer<typeof Learned110>> } | { refuse: never } {
    const ids: string[] = [], learned: Record<string, z.infer<typeof Learned110>> = {};
    for (const [i, l] of list.entries()) {
        const w = findPerson(c.read, l.who, `payload.learners.${i}.who`);
        if ('refuse' in w) return w as never;
        let from: string | undefined;
        if (l.from !== undefined) { const f = findPerson(c.read, l.from, `payload.learners.${i}.from`); if ('refuse' in f) return f as never; from = f.id; }
        if (ids.includes(w.id)) continue;
        ids.push(w.id);
        learned[w.id] = { ...(from ? { from } : {}), ...(l.how ? { how: l.how } : {}), at };
    }
    return { ids, learned };
}
const extraCommands: Record<string, import('@cn2/core').CommandDef<State110>> = {
    'knowledge.observed': {
        summary: 'Something happened and these people perceived it (saw, overheard, felt, read): a fact known to exactly them, each with how; with nobody, known only to the story (the senses module).',
        schema: 1,
        payload: z.strictObject({ text: Text(1500).min(1), learners: z.array(Learner).max(40), about: Ref.optional(), zone: z.enum([...ZONES, 'any']).optional(), tags: z.array(Text(80).min(1)).max(8).optional(), keys: Keys.optional() }),
        permissions: ['system'],
        plan: (c, p: { text: string; learners: Learner[]; about?: string; zone?: Fact['zone']; tags?: string[]; keys?: string | string[] }) => {
            const scene = sceneOf(c.read), now = nowOf(c.read);
            if (Object.values(c.state.facts).some(f => live(f as unknown as Fact, scene, now) && same(f.name, p.text))) return no('payload.text', 'that fact is already recorded');
            const l = learners(c, p.learners, now);
            if ('refuse' in l) return l;
            let about: string | undefined;
            if (p.about !== undefined) { const f = findPerson(c.read, p.about, 'payload.about'); if ('refuse' in f) return f; about = f.id; }
            const fact: Fact110 = {
                id: c.newId(), name: p.text, knownBy: l.ids, at: now, tags: p.tags ?? [], keys: keyList(p.keys), played: true,
                ...(about ? { about } : {}), ...(p.zone ? { zone: p.zone } : {}), ...(l.ids.length ? { learned: l.learned } : {}),
            };
            return { events: [{ type: 'knowledge.fact_set', data: fact }] };
        },
    },
    'knowledge.learn': {
        summary: 'These people learn a recorded fact, each with how (saw, felt, overheard, told, read, guessed) and from whom; those who knew it already are skipped (the senses module).',
        schema: 1, payload: z.strictObject({ fact: Ref, learners: z.array(Learner).min(1).max(40) }), permissions: ['system'],
        plan: (c, p: { fact: string; learners: Learner[] }) => {
            const ff = findOne(c.state.facts, p.fact, 'fact', 'payload.fact');
            if ('refuse' in ff) return ff;
            const f = c.state.facts[ff.id]!;
            if (f.knownBy === 'all') return {};
            const l = learners(c, p.learners, nowOf(c.read));
            if ('refuse' in l) return l;
            const add = l.ids.filter(id => !(f.knownBy as string[]).includes(id));
            if (!add.length) return {};
            const learned = { ...f.learned };
            for (const id of add) learned[id] = l.learned[id]!;
            return { events: [{ type: 'knowledge.fact_set', data: { ...f, knownBy: [...f.knownBy, ...add], learned } }] };
        },
    },
};
type Seen = { id: string; text: string; how: string | null; from: string | null; at: string };
/** What one person knows (facts in force, with how they learned each), believes, and remembers that is no longer so. */
function viewOf(s: State110, who: string, scene: string | null, now: string) {
    const knows: Seen[] = [], believes: Seen[] = [], remembers: Seen[] = [];
    for (const f of Object.values(s.facts)) {
        if (!(f.knownBy === 'all' || f.knownBy.includes(who)) || !live(f as Fact, scene, now)) continue;
        const l = f.learned?.[who];
        knows.push({ id: f.id, text: f.name, how: l?.how ?? null, from: l?.from ?? null, at: l?.at ?? f.at });
    }
    for (const b of Object.values(s.beliefs)) {
        if (b.who !== who) continue;
        (b.outdated ? remembers : believes).push({ id: b.id, text: b.name, how: b.source || null, from: b.from ?? null, at: b.at });
    }
    const order = (a: Seen, b: Seen) => a.at.localeCompare(b.at) || a.id.localeCompare(b.id);
    return { knows: knows.sort(order), believes: believes.sort(order), remembers: remembers.sort(order) };
}
type Ctx110 = PlanCtx<State110>;
const factChange = (c: Ctx110, ev: { type: string; data: unknown }) => {
    if (ev.type === 'knowledge.fact_set') { const f = ev.data as Fact; return { before: c.state.facts[f.id]?.name ?? null, after: f.name }; }
    if (ev.type === 'knowledge.fact_removed') { const was = c.state.facts[(ev.data as { id: string }).id]; return was ? { before: was.name, after: null } : null; }
    return null;
};
const FIELD: Record<string, string> = { 'knowledge.reveal': 'payload.fact', 'knowledge.remove': 'payload.fact', 'knowledge.confirm': 'payload.belief', 'knowledge.learn': 'payload.fact' };
const ALL_COMMANDS = { ...(knowledge.commands as unknown as Record<string, import('@cn2/core').CommandDef<State110>>), ...extraCommands };
const guardK = (kind: string) => guarded<State110>('knowledge', ALL_COMMANDS[kind]!, FIELD[kind] ?? 'payload.text', kind === 'knowledge.update', c => nowOf(c.read), factChange);

export const knowledge110: ModuleDef<State110> = {
    ...(knowledge as unknown as ModuleDef<State110>), version: '1.1.0',
    summary: 'What is true in the story and who knows it, and what people believe; what was taken out or corrected by hand cannot come back unless a person brings it back.',
    state: State110, initial: { facts: {}, beliefs: {}, forgotten: [] },
    commands: Object.fromEntries(Object.keys(ALL_COMMANDS).map(k => [k, guardK(k)])),
    events: {
        ...(knowledge.events as unknown as ModuleDef<State110>['events']),
        'knowledge.fact_set': { summary: 'A fact, as it now stands.', data: Fact110, reduce: (s, d: Fact110) => ({ ...s, facts: { ...s.facts, [d.id]: d } }) },
        'knowledge.gone': { summary: 'Words taken out or corrected by hand: their fingerprints, why and when.', data: Gone, reduce: (s, d: Gone) => ({ ...s, forgotten: addGone(s.forgotten, d) }) },
        'knowledge.restored': { summary: 'A person brought those words back.', data: Prints, reduce: (s, d: Prints) => ({ ...s, forgotten: dropGone(s.forgotten, d) }) },
    },
    selectors: {
        ...(knowledge.selectors as unknown as ModuleDef<State110>['selectors']),
        /** Were these words taken out or corrected by hand (and not brought back)? */
        forgotten: (s, text: string) => goneMatch(s.forgotten, text),
        /** What this person knows, believes, and remembers that is no longer so (with the scene in `scene` at `now`). */
        viewOf: (s, who: string, scene: string | null, now: string) => viewOf(s, who, scene, now),
    },
    migration: {
        summary: 'Up from 1.0.0: the same facts and beliefs, nothing forgotten yet. Down: the fingerprints are dropped, and "felt" becomes a receipt without how.',
        up: (prev: unknown) => ({ ...structuredClone(prev as State), forgotten: [] }),
        down: (cur: unknown) => {
            const { forgotten: _f, ...rest } = structuredClone(cur as State110);
            for (const f of Object.values(rest.facts)) for (const l of Object.values(f.learned ?? {})) if (l.how === 'felt') delete l.how;
            return rest;
        },
    },
    examples: [
        ...knowledge.examples!,
        { name: 'taken out stays out', role: 'model', setup: [op('knowledge.add', { text: 'Rent is due Friday' }), op('knowledge.remove', { fact: 'Rent is due Friday' })], ops: [op('knowledge.add', { text: 'rent is due friday!' })], expect: 'refused' },
        { name: 'the player brings it back', setup: [op('knowledge.add', { text: 'Rent is due Friday' }), op('knowledge.remove', { fact: 'Rent is due Friday' })], ops: [op('knowledge.add', { text: 'Rent is due Friday' })], expect: 'ok' },
        { name: 'seen by Robin only', setup: [op('actor.create', { name: 'Robin' }), op('actor.create', { name: 'Sam' })], ops: [op('knowledge.observed', { text: 'Sam dropped the vase', learners: [{ who: 'Robin', how: 'saw' }] })], role: 'system', expect: 'ok' },
        { name: 'only the engine records what was perceived', setup: [op('actor.create', { name: 'Robin' })], ops: [op('knowledge.observed', { text: 'A door slammed', learners: [] })], expect: 'forbidden' },
        { name: 'Robin feels it', setup: [op('actor.create', { name: 'Robin' }), op('knowledge.add', { text: 'Sam has a scar on the hip', knownBy: [] })], ops: [op('knowledge.learn', { fact: 'Sam has a scar on the hip', learners: [{ who: 'Robin', how: 'felt' }] })], role: 'system', expect: 'ok' },
        { name: 'corrected words do not return', role: 'model', setup: [op('knowledge.add', { text: 'Rent is due Friday' }), op('knowledge.update', { fact: 'Rent is due Friday', text: 'Rent is due on the first' })], ops: [op('knowledge.change', { fact: 'Rent is due on the first', text: 'Rent is due Friday' })], expect: 'refused' },
    ],
};
