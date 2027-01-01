// Profile 1.0.0 (P06.4, legacy npc.config, npc.profile, npc.tried, person.config, person.set, person.tried,
// persona.config, persona.set, persona.tried, persona.suggest, persona.answer): what the profile writers fill in for
// made-up people, and the switches of the packs that run them.
// - NPC profiles: age (18–110), gender, pronouns, where they are from, home, job, ties and conflicts; set by hand or by
//   the NPC writer, never by the story. When the pack goes on, whoever is already in the story is the campaign's.
// - People: age (18–120), gender, pronouns and looks, each marked as set by the player, the story or the people check,
//   and which are only assumed. Never from tracking: nobody's gender or pronouns are guessed by the story.
// - Personalities: a core, contradictions, how they act in situations, history and growth; built or written by hand.
//   The story may only suggest a lasting change, which waits for the player to accept or dismiss.
// The writers themselves (model calls) are P07's; here is what they record. Follows Continuum Next 0.99.160
// (src/state/npc.js, people.js, persona.js).
import { z } from 'zod';
import type { ModuleDef, PlanCtx, Reader } from '@cn2/core';
import { Ref, findNamed, findPerson, no, op } from './shared.ts';
import { STAMP } from './when.ts';

const str = (v: unknown, max: number) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
const NPC_FIELDS = { gender: 20, pronouns: 20, from: 80, home: 80, job: 80, ties: 200 } as const;
const Npc = z.strictObject({ age: z.number().int().optional(), gender: z.string().optional(), pronouns: z.string().optional(), from: z.string().optional(), home: z.string().optional(), job: z.string().optional(), ties: z.string().optional(), conflicts: z.array(z.string()).max(6).optional(), at: z.string().regex(STAMP) });
type Npc = z.infer<typeof Npc>;
const GENDERS = ['woman', 'man', 'nonbinary'] as const;
const BY = ['story', 'model', 'you'] as const;
const PFIELDS = ['age', 'gender', 'pronouns', 'looks'] as const;
const Person = z.strictObject({ age: z.number().int().optional(), gender: z.enum(GENDERS).optional(), pronouns: z.string().optional(), looks: z.string().optional(), by: z.record(z.string(), z.enum(BY)).optional(), assumed: z.array(z.string()).optional() });
type Person = z.infer<typeof Person>;
const SITUATIONS = ['stressed', 'hurt', 'conflict', 'jealous', 'secure', 'strangers', 'drunk', 'center', 'sad'] as const;
const CORE = ['traits', 'values', 'attachment', 'belief'] as const;
const GROWTH = ['toward', 'milestone', 'risk'] as const;
const Persona = z.strictObject({
    core: z.record(z.string(), z.string()), contradictions: z.array(z.string()).max(4), situations: z.record(z.string(), z.string()), history: z.array(z.string()).max(5), growth: z.record(z.string(), z.string()),
    new: z.array(z.string()).max(40).optional(), changes: z.array(z.strictObject({ text: z.string(), at: z.string().regex(STAMP) })).max(8), at: z.string().regex(STAMP),
});
type Persona = z.infer<typeof Persona>;
const Suggestion = z.strictObject({ id: z.string(), who: z.string(), change: z.string(), why: z.string(), at: z.string().regex(STAMP) });
const Conf = z.strictObject({ on: z.boolean().optional(), auto: z.boolean().optional() });
const State = z.strictObject({
    npc: Conf.extend({ skip: z.array(z.string()).optional(), tried: z.record(z.string(), z.number().int()).optional() }), npcs: z.record(z.string(), Npc),
    people: Conf.extend({ tried: z.record(z.string(), z.string()).optional() }), persons: z.record(z.string(), Person),
    persona: Conf.extend({ canon: z.array(z.string()).optional(), tried: z.record(z.string(), z.number().int()).optional(), suggestions: z.array(Suggestion).max(12).optional(), seq: z.number().int().optional() }),
    personas: z.record(z.string(), Persona),
});
type State = z.infer<typeof State>;
type Ctx = PlanCtx<State>;
const nowOf = (r: Reader) => r.select<string>('clock', 'at');
const HAND = ['owner', 'player', 'system'] as const;

const Dated = State.extend({ births: z.record(z.string(), z.iso.date()).optional() });
type Dated = z.infer<typeof Dated>;
function ageAt(date: string, at: string) {
    return Number(at.slice(0,4)) - Number(date.slice(0,4)) - Number(at.slice(5,10) < date.slice(5));
}
const Switch = z.strictObject({ on: z.boolean().optional(), auto: z.boolean().optional() });
const Who = z.strictObject({ who: Ref });
const Words = z.union([z.string(), z.array(z.string())]);

/** A personality as given, cleaned and bounded; null when empty. */
function cleanPersona(p: Record<string, unknown>) {
    const obj = (src: unknown, keys: readonly string[], max: number) => Object.fromEntries(keys.map(k => [k, str((src as Record<string, unknown> | undefined)?.[k], max)]).filter(([, v]) => v));
    const list = (v: unknown, n: number, max: number) => ([] as unknown[]).concat(v ?? []).map(x => str(x, max)).filter(Boolean).slice(0, n);
    const out: Omit<Persona, 'changes' | 'at'> = { core: obj(p['core'], CORE, 360), contradictions: list(p['contradictions'], 4, 300), situations: obj(p['situations'], SITUATIONS, 300), history: list(p['history'], 5, 360), growth: obj(p['growth'], GROWTH, 300) };
    const paths = new Set([...Object.keys(out.core).map(k => `core.${k}`), ...out.contradictions.map((_, i) => `contradictions.${i}`), ...Object.keys(out.situations).map(k => `situations.${k}`), ...out.history.map((_, i) => `history.${i}`), ...Object.keys(out.growth).map(k => `growth.${k}`)]);
    const fresh = list(p['new'], 40, 40).filter(x => paths.has(x));
    if (fresh.length) out.new = fresh;
    const has = Object.keys(out.core).length + out.contradictions.length + Object.keys(out.situations).length + out.history.length + Object.keys(out.growth).length;
    return has ? out : null;
}
const conf = (c: Ctx, key: 'npc' | 'people' | 'persona', d: Record<string, unknown>) => ({ events: [{ type: 'profile.conf', data: { key, conf: { ...c.state[key], ...d } } }] });

export const profile: ModuleDef<State> = {
    id: 'profile', version: '1.0.0', engine: '^1.0.0',
    summary: 'What the profile writers fill in for made-up people (NPC profiles, age, gender, pronouns and looks, personalities), and their packs\' switches.',
    requires: { actor: '^1.0.0', clock: '^2.0.0', scene: '^1.0.0' },
    state: State, initial: { npc: {}, npcs: {}, people: {}, persons: {}, persona: {}, personas: {} },
    commands: {
        'profile.npcConfig': {
            summary: 'The NPC pack\'s switches (on, auto). Whoever is in the story when it goes on is the campaign\'s.',
            schema: 1, payload: Switch, permissions: [...HAND],
            plan: (c: Ctx, p: { on?: boolean; auto?: boolean }) => {
                const d: Record<string, unknown> = {};
                if (p.on != null) d['on'] = p.on;
                if (p.auto != null) d['auto'] = p.auto;
                if (p.on) d['skip'] = [...new Set([...(c.state.npc.skip ?? []), ...c.read.select<Array<{ id: string }>>('actor', 'all').map(a => a.id)])];
                return conf(c, 'npc', d);
            },
        },
        'profile.npc': {
            summary: 'An NPC\'s profile: age (18–110), gender, pronouns, from, home, job, ties, conflicts; clear: true removes it. By hand or the NPC writer.',
            schema: 1,
            payload: z.strictObject({ who: Ref, clear: z.boolean().optional(), age: z.number().optional(), gender: z.string().max(400).optional(), pronouns: z.string().max(400).optional(), from: z.string().max(400).optional(), home: z.string().max(400).optional(), job: z.string().max(400).optional(), ties: z.string().max(1000).optional(), conflicts: Words.optional() }),
            permissions: [...HAND],
            plan: (c: Ctx, p: { who: string; clear?: boolean; age?: number; conflicts?: string | string[] } & Record<string, unknown>) => {
                const w = findPerson(c.read, p.who, 'payload.who');
                if ('refuse' in w) return w;
                if (p.clear) return { events: [{ type: 'profile.npcSet', data: { who: w.id, profile: null } }] };
                const n: Record<string, unknown> = { ...(c.state.npcs[w.id] ?? {}) };
                if (p.age != null) { const a = Math.round(p.age); if (!(a >= 18 && a <= 110)) return no('payload.age', 'age must be 18–110'); n['age'] = a; }
                for (const [k, max] of Object.entries(NPC_FIELDS)) if (p[k] != null) n[k] = str(p[k], max);
                if (p.conflicts != null) n['conflicts'] = ([] as string[]).concat(p.conflicts).map(x => str(x, 200)).filter(Boolean).slice(0, 6);
                n['at'] = nowOf(c.read);
                return { events: [{ type: 'profile.npcSet', data: { who: w.id, profile: n } }] };
            },
        },
        'profile.npcTried': {
            summary: 'The NPC writer gave up on someone after a bad answer (counts tries).',
            schema: 1, payload: Who, permissions: [...HAND],
            plan: (c: Ctx, p: { who: string }) => { const w = findPerson(c.read, p.who, 'payload.who'); if ('refuse' in w) return w; return conf(c, 'npc', { tried: { ...(c.state.npc.tried ?? {}), [w.id]: (c.state.npc.tried?.[w.id] ?? 0) + 1 } }); },
        },
        'profile.peopleConfig': {
            summary: 'The people pack\'s switches (on, auto).', schema: 1, payload: Switch, permissions: [...HAND],
            plan: (c: Ctx, p: { on?: boolean; auto?: boolean }) => conf(c, 'people', { ...(p.on != null ? { on: p.on } : {}), ...(p.auto != null ? { auto: p.auto } : {}) }),
        },
        'profile.person': {
            summary: 'Someone\'s age (18–120), gender (woman, man, nonbinary), pronouns and looks, as set by the player (by: you), the story or the people check; which are only assumed or not; clear: fields to take out. Never from tracking.',
            schema: 1,
            payload: z.strictObject({ who: Ref, by: z.string().max(20).optional(), age: z.union([z.number(), z.literal('')]).optional(), gender: z.string().max(40).optional(), pronouns: z.string().max(400).optional(), looks: z.string().max(4000).optional(), clear: Words.optional(), assumed: Words.optional(), notAssumed: Words.optional() }),
            permissions: [...HAND],
            plan: (c: Ctx, p: { who: string; by?: string; age?: number | ''; gender?: string; pronouns?: string; looks?: string; clear?: string | string[]; assumed?: string | string[]; notAssumed?: string | string[] }) => {
                const w = findPerson(c.read, p.who, 'payload.who');
                if ('refuse' in w) return w;
                const by = (BY as readonly string[]).includes(p.by ?? '') ? p.by as typeof BY[number] : 'you';
                const set: Record<string, unknown> = {};
                if (p.age != null && p.age !== '') { const n = Math.round(p.age); if (!(n >= 18 && n <= 120)) return no('payload.age', 'age must be 18 to 120'); set['age'] = n; }
                if (p.gender != null && p.gender !== '') { if (!(GENDERS as readonly string[]).includes(p.gender)) return no('payload.gender', `gender must be ${GENDERS.join(', ')}`); set['gender'] = p.gender; }
                if (p.pronouns != null && p.pronouns !== '') { const t = str(p.pronouns, 30); if (!t) return no('payload.pronouns', 'pronouns'); set['pronouns'] = t; }
                if (p.looks != null && p.looks !== '') set['looks'] = str(p.looks, 400);
                const x: Record<string, any> = structuredClone(c.state.persons[w.id] ?? {});
                for (const k of ([] as string[]).concat(p.clear ?? []).filter(k => (PFIELDS as readonly string[]).includes(k))) { delete x[k]; if (x['by']) delete x['by'][k]; }
                for (const [k, v] of Object.entries(set)) { x[k] = v; (x['by'] ??= {})[k] = by; }
                if (p.notAssumed) x['assumed'] = (x['assumed'] ?? []).filter((k: string) => !([] as string[]).concat(p.notAssumed!).includes(k));
                if (p.assumed) x['assumed'] = [...new Set([...(x['assumed'] ?? []), ...([] as string[]).concat(p.assumed)])];
                if (by === 'you') x['assumed'] = (x['assumed'] ?? []).filter((k: string) => !(k in set));
                return { events: [{ type: 'profile.personSet', data: { who: w.id, person: x } }, ...conf(c, 'people', { tried: { ...(c.state.people.tried ?? {}), [w.id]: nowOf(c.read) } }).events] };
            },
        },
        'profile.personTried': {
            summary: 'The people check found nothing usable: wait before asking again.', schema: 1, payload: Who, permissions: [...HAND],
            plan: (c: Ctx, p: { who: string }) => { const w = findPerson(c.read, p.who, 'payload.who'); if ('refuse' in w) return w; return conf(c, 'people', { tried: { ...(c.state.people.tried ?? {}), [w.id]: nowOf(c.read) } }); },
        },
        'profile.personaConfig': {
            summary: 'The personalities pack\'s switches (on, auto). When it first goes on, the people already there (not the player, nobody with an NPC profile) are the campaign\'s own.',
            schema: 1, payload: Switch, permissions: [...HAND],
            plan: (c: Ctx, p: { on?: boolean; auto?: boolean }) => {
                const d: Record<string, unknown> = {};
                if (p.on != null) {
                    if (p.on && !c.state.persona.canon) { const me = c.read.select<string | null>('scene', 'player'); d['canon'] = c.read.select<Array<{ id: string }>>('actor', 'all').map(a => a.id).filter(id => id !== me && !c.state.npcs[id]); }
                    d['on'] = p.on;
                }
                if (p.auto != null) d['auto'] = p.auto;
                return conf(c, 'persona', d);
            },
        },
        'profile.persona': {
            summary: 'A personality: core (traits, values, attachment, belief), contradictions, situations (stressed, hurt, conflict, jealous, secure, strangers, drunk, center, sad), history, growth (toward, milestone, risk), and which parts are new; clear: true removes it. Built or written by hand.',
            schema: 1,
            payload: z.strictObject({ who: Ref, clear: z.boolean().optional(), core: z.record(z.string(), z.string().max(4000)).optional(), contradictions: Words.optional(), situations: z.record(z.string(), z.string().max(4000)).optional(), history: Words.optional(), growth: z.record(z.string(), z.string().max(4000)).optional(), new: Words.optional() }),
            permissions: [...HAND],
            plan: (c: Ctx, p: { who: string; clear?: boolean } & Record<string, unknown>) => {
                const w = findPerson(c.read, p.who, 'payload.who');
                if ('refuse' in w) return w;
                if (p.clear) return { events: [{ type: 'profile.personaSet', data: { who: w.id, persona: null } }] };
                const x = cleanPersona(p);
                if (!x) return no('payload', 'A personality needs at least one part');
                return { events: [{ type: 'profile.personaSet', data: { who: w.id, persona: { ...x, changes: c.state.personas[w.id]?.changes ?? [], at: nowOf(c.read) } } }] };
            },
        },
        'profile.personaTried': {
            summary: 'A build came back unusable (two tries per person, then it stops trying).', schema: 1, payload: Who, permissions: [...HAND],
            plan: (c: Ctx, p: { who: string }) => { const w = findPerson(c.read, p.who, 'payload.who'); if ('refuse' in w) return w; return conf(c, 'persona', { tried: { ...(c.state.persona.tried ?? {}), [w.id]: (c.state.persona.tried?.[w.id] ?? 0) + 1 } }); },
        },
        'profile.suggest': {
            summary: 'Something in the story shifted how someone feels or acts for good: a suggested change to their personality, waiting for the player.',
            schema: 1, payload: z.strictObject({ who: Ref, change: z.string().max(4000), why: z.string().max(4000).optional() }), permissions: [...HAND, 'model'],
            plan: (c: Ctx, p: { who: string; change: string; why?: string }) => {
                if (!c.state.persona.on) return no('payload', 'The Personalities pack is off');
                const w = findNamed(c.read, p.who, 'payload.who');
                if ('refuse' in w) return w;
                if (!c.state.personas[w.id]) return no('payload.who', `${w.name} has no personality to change yet`);
                const change = str(p.change, 240);
                if (!change) return no('payload.change', 'Say what changed');
                const list = c.state.persona.suggestions ?? [];
                if (list.some(x => x.who === w.id && x.change.toLowerCase() === change.toLowerCase())) return {};
                const seq = (c.state.persona.seq ?? 0) + 1;
                return conf(c, 'persona', { seq, suggestions: [...list, { id: `ps${seq}`, who: w.id, change, why: str(p.why, 240), at: nowOf(c.read) }].slice(-12) });
            },
        },
        'profile.answer': {
            summary: 'The player\'s answer to a suggested change (accept or dismiss); an accepted change, in their words if given, is kept as one of the latest eight.',
            schema: 1, payload: z.strictObject({ suggestion: z.string().max(40), answer: z.string().max(20), text: z.string().max(4000).optional() }), permissions: [...HAND],
            plan: (c: Ctx, p: { suggestion: string; answer: string; text?: string }) => {
                const list = c.state.persona.suggestions ?? [];
                const sug = list.find(x => x.id === p.suggestion);
                if (!sug) return no('payload.suggestion', 'That suggestion is gone', 'not_found');
                if (p.answer !== 'accept' && p.answer !== 'dismiss') return no('payload.answer', 'answer is accept or dismiss');
                const events: Array<{ type: string; data: unknown }> = [];
                if (p.answer === 'accept') {
                    const x = c.state.personas[sug.who];
                    if (!x) return no('payload.suggestion', 'That personality is gone', 'not_found');
                    events.push({ type: 'profile.personaSet', data: { who: sug.who, persona: { ...x, changes: [...x.changes, { text: str(p.text, 240) || sug.change, at: nowOf(c.read) }].slice(-8) } } });
                }
                events.push(...conf(c, 'persona', { suggestions: list.filter(x => x !== sug) }).events);
                return { events };
            },
        },
    },
    events: {
        'profile.conf': {
            summary: 'A pack\'s switches and bookkeeping are as given.', data: z.strictObject({ key: z.enum(['npc', 'people', 'persona']), conf: z.record(z.string(), z.unknown()) }),
            reduce: (s, d: { key: 'npc' | 'people' | 'persona'; conf: Record<string, unknown> }) => ({ ...s, [d.key]: d.conf }),
        },
        'profile.npcSet': {
            summary: 'An NPC profile is as given (null: removed).', data: z.strictObject({ who: z.string(), profile: Npc.nullable() }),
            reduce: (s, d: { who: string; profile: Npc | null }) => { const npcs = { ...s.npcs }; if (d.profile) npcs[d.who] = d.profile; else delete npcs[d.who]; return { ...s, npcs }; }, affected: (d: { who: string }) => [d.who],
        },
        'profile.personSet': {
            summary: 'Someone\'s age, gender, pronouns and looks are as given.', data: z.strictObject({ who: z.string(), person: Person }),
            reduce: (s, d: { who: string; person: Person }) => ({ ...s, persons: { ...s.persons, [d.who]: d.person } }), affected: (d: { who: string }) => [d.who],
        },
        'profile.personaSet': {
            summary: 'A personality is as given (null: removed).', data: z.strictObject({ who: z.string(), persona: Persona.nullable() }),
            reduce: (s, d: { who: string; persona: Persona | null }) => { const personas = { ...s.personas }; if (d.persona) personas[d.who] = d.persona; else delete personas[d.who]; return { ...s, personas }; }, affected: (d: { who: string }) => [d.who],
        },
    },
    selectors: { state: s => s, npc: (s, who: string) => s.npcs[who] ?? null, person: (s, who: string) => s.persons[who] ?? null, persona: (s, who: string) => s.personas[who] ?? null },
    invariants: (s, read) => [...new Set([...Object.keys(s.npcs), ...Object.keys(s.persons), ...Object.keys(s.personas)])].filter(k => !read.select<boolean>('actor', 'exists', k)).map(k => `a profile for unknown actor ${k}`),
    modelView: () => ({}), modelFields: [],
    examples: (() => {
        const robin = [op('actor.create', { name: 'Robin' })];
        const persona = op('profile.persona', { who: 'Robin', core: { belief: 'people leave' }, contradictions: ['warm but guarded', 'tidy but late'], situations: { stressed: 'cleans', hurt: 'goes quiet', conflict: 'jokes', jealous: 'withdraws' } });
        return [
            { name: 'switch the NPC pack on', ops: [op('profile.npcConfig', { on: true, auto: true })], expect: 'ok' as const },
            { name: 'Robin\'s NPC profile', setup: robin, ops: [op('profile.npc', { who: 'Robin', age: 31, job: 'florist', conflicts: ['owes her sister money'] })], expect: 'ok' as const },
            { name: 'not the story\'s to write', role: 'model' as const, setup: robin, ops: [op('profile.npc', { who: 'Robin', age: 31 })], expect: 'forbidden' as const },
            { name: 'an NPC is an adult', setup: robin, ops: [op('profile.npc', { who: 'Robin', age: 12 })], expect: 'refused' as const },
            { name: 'the writer gave up', setup: robin, ops: [op('profile.npcTried', { who: 'Robin' })], expect: 'ok' as const },
            { name: 'switch the people pack on', ops: [op('profile.peopleConfig', { on: true })], expect: 'ok' as const },
            { name: 'Robin\'s pronouns, as the player set them', setup: robin, ops: [op('profile.person', { who: 'Robin', pronouns: 'she/her', age: 31 })], expect: 'ok' as const },
            { name: 'nothing usable', setup: robin, ops: [op('profile.personTried', { who: 'Robin' })], expect: 'ok' as const },
            { name: 'switch personalities on', ops: [op('profile.personaConfig', { on: true })], expect: 'ok' as const },
            { name: 'Robin\'s personality', setup: robin, ops: [persona], expect: 'ok' as const },
            { name: 'a build that came back unusable', setup: robin, ops: [op('profile.personaTried', { who: 'Robin' })], expect: 'ok' as const },
            { name: 'the story suggests a change', role: 'model' as const, setup: [...robin, op('profile.personaConfig', { on: true }), persona], ops: [op('profile.suggest', { who: 'Robin', change: 'trusts Sam now' })], expect: 'ok' as const },
            { name: 'the player accepts it', setup: [...robin, op('profile.personaConfig', { on: true }), persona, op('profile.suggest', { who: 'Robin', change: 'trusts Sam now' })], ops: [op('profile.answer', { suggestion: 'ps1', answer: 'accept' })], expect: 'ok' as const },
        ];
    })(),
};

/** Known birthdays use the world's wall date. Undated ages retain manual behavior. */
export const profile110: ModuleDef<Dated> = {
    ...profile, version: '1.1.0', state: Dated,
    commands: {
        ...profile.commands,
        'profile.birthday': {
            summary: 'Set an adult birthday and derive age on the story clock. Null stops automatic aging.',
            schema: 1, permissions: ['owner'], payload: z.strictObject({who: Ref, date: z.iso.date().nullable()}),
            plan: (c: PlanCtx<Dated>, p: {who:string;date:string|null}) => {
                const w=findPerson(c.read,p.who,'payload.who');
                if ('refuse' in w) return w;
                const age=p.date ? ageAt(p.date,nowOf(c.read)) : null;
                if (age!==null && (age<18 || age>120)) return no('payload.date','Age must be between 18 and 120.');
                return {events:[{type:'profile.birthSet',data:{who:w.id,date:p.date}}],
                    proposals:age===null?[]:[op('profile.person',{who:w.id,age})]};
            },
        },
    },
    events: {
        ...profile.events,
        'profile.birthSet': {
            summary:'An actor has a known birthday or returns to manual aging.',
            data:z.strictObject({who:z.string(),date:z.iso.date().nullable()}),
            reduce:(s,d:{who:string;date:string|null})=>{
                const births={...s.births};
                if (d.date) births[d.who]=d.date; else delete births[d.who];
                return {...s,births};
            }, affected:(d:{who:string})=>[d.who],
        },
    },
    hooks:['clock.advanced','clock.set','clock.began'].map(on=>({
        on, summary:'Reconcile ages with the local story date.',
        react:({read}:{read:Reader})=>{
            const s=read.select<Dated>('profile','state'), now=nowOf(read);
            return Object.entries(s.births??{}).flatMap(([who,date])=>{
                const age=ageAt(date,now);
                return s.persons[who]?.age===age ? [] : [op('profile.person',{who,age})];
            });
        },
    })),
    migration:{
        summary:'Existing ages stay manual. Clear known birthdays before downgrading.',
        up:(prev:unknown)=>structuredClone(prev),
        down:(current:unknown)=>{
            const {births,...rest}=structuredClone(current as Dated);
            if(Object.keys(births??{}).length) throw Error('Clear birthdays first.');
            return rest;
        },
    },
    examples:[...profile.examples,
        {name:'midnight birthday',setup:[op('clock.begin',{at:'2026-04-04T23:59'}),op('actor.create',{name:'Robin'}),op('profile.birthday',{who:'Robin',date:'1990-04-05'})],ops:[op('clock.advance',{minutes:1})],expect:'ok'},
        {name:'future birthday refused',setup:[op('actor.create',{name:'Robin'})],ops:[op('profile.birthday',{who:'Robin',date:'2999-04-05'})],expect:'refused'},
    ],
};
