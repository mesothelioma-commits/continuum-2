// Senses 1.0.0 (P07.2): who perceives what. Seeing is knowing: body facts someone can plainly see (the zone uncovered,
// the room lit, the body turned their way) become known to them, as seen (senses.look, which the turn runs after each
// turn: P08.3). Feeling is knowing: a hand learns the body facts of the zone it touches, except things one can only see,
// and what the two bodies' measurements make felt ("Robin has felt: Sam's hand closes easily around …"); a contact runs
// it (senses.feel, from touch). Something that happens is known to exactly those who perceive it (senses.witness): those
// who can see the one doing it (in the room, or through an open door, with light) saw it; those who can only hear them
// overheard it, if it was said; the absent learn nothing, and nobody is told anything. Each learner's receipt says how.
//
// Follows Continuum Next 0.99.160 (src/state/physical.js sightPass, touchReveal, learnFromContact, contactNotes)
// for look and feel, except that the receipt records how (v1 kept the last thirty in a separate list); witness is new.
// What would bring back words taken out by hand is skipped (knowledge 1.1.0 keeps their fingerprints).
import { z } from 'zod';
import type { ModuleDef, Operation, PlanCtx, Reader } from '@cn2/core';
import { Ref, Text, findPerson, no, op } from './shared.ts';
import { canHear, canSee, lightAt } from './space.ts';
import { TOUCH_ZONES, VISUAL_ONLY, ZONE_KEYS, bodyOwner, contactNotes, seesZone, showsNow, zoneOf } from './sight.ts';

type Fact = { id: string; name: string; knownBy: 'all' | string[]; about?: string; tags: string[]; zone?: string };
type Actor = { id: string; name: string };
const State = z.strictObject({});
type State = z.infer<typeof State>;
type Ctx = PlanCtx<State>;
const facts = (r: Reader) => r.select<Fact[]>('knowledge', 'facts');
const actors = (r: Reader) => r.select<Actor[]>('actor', 'all');
const first = (r: Reader, who: string) => (r.select<Actor | null>('actor', 'get', who)?.name ?? who).split(' ')[0]!;
const placeOf = (r: Reader, who: string) => r.select<string | null>('place', 'placeOf', who);
const KINDS = Object.keys(TOUCH_ZONES) as [string, ...string[]];

/** Body facts someone can now plainly see, and who: fact id → viewers, in the order the story lists them. */
function sightPass(r: Reader): Map<string, string[]> {
    const out = new Map<string, string[]>();
    const all = actors(r);
    for (const f of facts(r)) {
        const who = f.tags.includes('body') ? bodyOwner(r, f) : null;
        if (!who || f.tags.includes('told') || f.knownBy === 'all') continue;
        const zone = zoneOf(f);
        if (!zone || !showsNow(r, f)) continue;
        const known = f.knownBy;
        const seen = all.filter(v => !known.includes(v.id) && seesZone(r, v.id, who, zone)).map(v => v.id);
        if (seen.length) out.set(f.id, seen);
    }
    return out;
}
const learn = (fact: string, who: readonly string[], how: 'saw' | 'felt'): Operation => op('knowledge.learn', { fact, learners: who.map(w => ({ who: w, how })) });

export const senses: ModuleDef<State> = {
    id: 'senses', version: '1.0.0', engine: '^1.0.0',
    summary: 'Who perceives what: seeing, hearing, overhearing and touch make knowledge, each with how it was learned.',
    requires: { actor: '^1.0.0', clock: '^2.0.0', place: '^1.2.0', knowledge: '^1.1.0' },
    optional: { touch: '^1.0.0', physique: '^1.0.0', clothing: '^1.0.0', posture: '^1.0.0', environment: '^1.0.0', meter: '^1.0.0', item: '^2.0.0', scene: '^1.0.0' },
    state: State, initial: {},
    commands: {
        'senses.look': {
            summary: 'Seeing is knowing: body facts someone can now plainly see become known to them, as seen (the engine, after each turn).',
            schema: 1, payload: z.strictObject({}), permissions: ['system'],
            plan: (c: Ctx) => ({ proposals: [...sightPass(c.read)].map(([f, who]) => learn(f, who, 'saw')) }),
        },
        'senses.feel': {
            summary: 'Feeling is knowing: in a contact (a: whose hand, whose lap), a learns by touch the body facts of the zone touched, and what the two bodies make felt (the engine, when contact starts).',
            schema: 1, payload: z.strictObject({ a: Ref, b: Ref, kind: z.enum(KINDS) }), permissions: ['system'],
            plan: (c: Ctx, p: { a: string; b: string; kind: string }) => {
                const a = findPerson(c.read, p.a, 'payload.a'); if ('refuse' in a) return a;
                const b = findPerson(c.read, p.b, 'payload.b'); if ('refuse' in b) return b;
                const zones = TOUCH_ZONES[p.kind]!;
                // What is in plain view is seen before it is felt.
                const seen = sightPass(c.read);
                const proposals: Operation[] = [...seen].map(([f, who]) => learn(f, who, 'saw'));
                const felt: string[] = [];
                for (const f of facts(c.read)) {
                    if (!f.tags.includes('body') || bodyOwner(c.read, f) !== b.id || f.tags.includes('told') || f.knownBy === 'all' || f.knownBy.includes(a.id) || seen.get(f.id)?.includes(a.id)) continue;
                    if (!zones.includes(zoneOf(f) ?? '') || !showsNow(c.read, f) || VISUAL_ONLY.test(f.name)) continue;
                    felt.push(f.id);
                }
                for (const f of felt) proposals.push(learn(f, [a.id], 'felt'));
                // What the two bodies make felt becomes something the toucher knows from now on.
                const texts = new Set(facts(c.read).map(f => f.name));
                for (const line of contactNotes(c.read, p.kind, a.id, b.id)) {
                    if (/cheek comes to|eye to eye|taller than/.test(line)) continue; // heights are visible anyway
                    const text = `${first(c.read, a.id)} has felt: ${line}`;
                    if (texts.has(text) || c.read.select<unknown>('knowledge', 'forgotten', text)) continue;
                    texts.add(text);
                    proposals.push(op('knowledge.add', { text, knownBy: [a.id], about: b.id, tags: ['body', 'learned'], keys: [...(ZONE_KEYS[zones[0]!] ?? [])] }));
                }
                return { proposals };
            },
        },
        'senses.witness': {
            summary: 'Something happened (by: who did or said it; where: else where they are, else the scene): those who can see them saw it, those who can only hear them overheard it if it was said, the absent learn nothing. Recorded as a fact known to exactly those.',
            schema: 1,
            payload: z.strictObject({ text: Text(1500).min(1), by: Ref.optional(), where: Ref.optional(), said: z.boolean().optional(), about: Ref.optional(), tags: z.array(Text(80).min(1)).max(8).optional(), keys: z.union([Text(600), z.array(Text(40)).max(40)]).optional() }),
            permissions: ['owner', 'player', 'system', 'model'],
            plan: (c: Ctx, p: { text: string; by?: string; where?: string; said?: boolean; about?: string; tags?: string[]; keys?: string | string[] }) => {
                let by: string | null = null;
                if (p.by !== undefined) { const x = findPerson(c.read, p.by, 'payload.by'); if ('refuse' in x) return x; by = x.id; }
                let where: string | null = null;
                if (p.where !== undefined) {
                    const hit = c.read.select<Array<{ id: string; name: string }>>('place', 'all').filter(x => x.id === p.where || x.name.toLowerCase() === p.where!.trim().toLowerCase());
                    if (hit.length !== 1) return no('payload.where', hit.length ? `${hit.length} places are called that` : `no place "${p.where}"`, hit.length ? 'ambiguous' : 'not_found');
                    where = hit[0]!.id;
                } else where = (by ? placeOf(c.read, by) : null) ?? (c.read.has('scene') ? c.read.select<string | null>('scene', 'place') : null);
                if (!where) return no('payload.where', 'where it happened is not known: say where, or who did it');
                if (by && placeOf(c.read, by) !== where) return no('payload.by', 'they are not there');
                if (p.said && !by) return no('payload.by', 'said needs by: who said it');
                const learners: Array<{ who: string; how?: 'saw' | 'overheard' }> = by ? [{ who: by }] : [];
                for (const x of actors(c.read)) {
                    if (x.id === by) continue;
                    const sees = by ? canSee(c.read, x.id, by).answer === 'yes' : placeOf(c.read, x.id) === where && lightAt(c.read, where) !== 'dark';
                    if (sees) { learners.push({ who: x.id, how: 'saw' }); continue; }
                    const hears = p.said && by ? canHear(c.read, x.id, by).answer === 'yes' : false;
                    if (hears) learners.push({ who: x.id, how: 'overheard' });
                }
                if (c.read.select<unknown>('knowledge', 'forgotten', p.text) && c.role !== 'owner' && c.role !== 'player') return no('payload.text', 'those words were taken out by hand; only the player can bring them back');
                return { proposals: [op('knowledge.observed', { text: p.text, learners, ...(p.about ? { about: p.about } : {}), ...(p.tags ? { tags: p.tags } : {}), ...(p.keys ? { keys: p.keys } : {}) })] };
            },
        },
    },
    events: {},
    selectors: {},
    hooks: [{
        on: 'touch.contact_set', summary: 'A hand (or a lap) learns what it touches.',
        react: (_c, d: { a: string; b: string; kind: string }): Operation[] => (TOUCH_ZONES[d.kind] ? [op('senses.feel', { a: d.a, b: d.b, kind: d.kind })] : []),
    }],
    modelView: () => ({}), modelFields: [],
    examples: [
        { name: 'after a turn, what shows is seen', setup: [op('actor.create', { name: 'Robin' })], ops: [op('senses.look', {})], role: 'system', expect: 'ok' },
        { name: 'only the engine looks', ops: [op('senses.look', {})], expect: 'forbidden' },
        { name: 'only the engine feels', setup: [op('actor.create', { name: 'Robin' }), op('actor.create', { name: 'Sam' })], ops: [op('senses.feel', { a: 'Robin', b: 'Sam', kind: 'hand-waist' })], expect: 'forbidden' },
        { name: 'Jo sees Sam drop the vase', setup: [op('actor.create', { name: 'Sam' }), op('actor.create', { name: 'Jo' }), op('place.create', { name: 'Kitchen' }, 2), op('place.move', { actor: 'Sam', to: 'Kitchen' }), op('place.move', { actor: 'Jo', to: 'Kitchen' })], ops: [op('senses.witness', { text: 'Sam dropped the vase', by: 'Sam' })], role: 'model', expect: 'ok' },
        { name: 'nowhere to have happened', setup: [op('actor.create', { name: 'Sam' })], ops: [op('senses.witness', { text: 'A door slammed' })], expect: 'refused' },
    ],
};
