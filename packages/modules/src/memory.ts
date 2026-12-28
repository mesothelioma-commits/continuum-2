// Memory 1.0.0 (P06.2, legacy memory.add, memory.policy, memory.remove, memory.set): what the story remembers, with a
// weight (1 to 5 stars), whom it is about (named, or found in its words) and the plan it belongs to. Remembered again is
// remembered better: a star more, and an archived memory comes back. The player pins memories (at most twenty: always
// given to the story) and archives them (kept and searchable, no longer given). A policy archives old light memories as
// the clock moves, except pinned ones and ones about someone in the scene. At most 500 are kept: the oldest archived
// goes first, then the oldest unpinned. Follows Continuum Next 0.99.160 (src/state/ops.js memory.*, memoryAbout,
// archiveOldMemories), except that the engine gives the ids, and a memory is found by its id or its words.
import { z } from 'zod';
import type { ModuleDef, Operation, PlanCtx, Reader } from '@cn2/core';
import { Ref, Text, findPerson, no, op, same } from './shared.ts';
import { STAMP, diffMinutes } from './when.ts';
import { Gone, Prints, addGone, dropGone, goneMatch, guarded, MAX_GONE } from './forgotten.ts';

export const MAX_MEMORIES = 500;
export const MAX_PINNED = 20;
const Memory = z.strictObject({
    id: z.string(), at: z.string().regex(STAMP), name: z.string().min(1).max(600), weight: z.number().int().min(1).max(5),
    about: z.array(z.string()).min(1).max(8).optional(), event: z.string().optional(), pinned: z.literal(true).optional(),
    archived: z.literal(true).optional(), archivedAt: z.string().regex(STAMP).optional(), autoArchived: z.literal(true).optional(),
    again: z.number().int().min(1).optional(), lastAt: z.string().regex(STAMP).optional(),
});
type Memory = z.infer<typeof Memory>;
const Policy = z.strictObject({ archiveAfterDays: z.number().int().min(1).max(3650), keepWeight: z.number().int().min(1).max(5) });
type Policy = z.infer<typeof Policy>;
const State = z.strictObject({ memories: z.array(Memory).max(MAX_MEMORIES), policy: Policy.nullable() });
type State = z.infer<typeof State>;
type Ctx = PlanCtx<State>;
type Actor = { id: string; name: string };

const nowOf = (read: Reader) => read.select<string>('clock', 'at');
/** Whom a memory is about: those named, else those whose full name, or a first name of three letters or more, is in its words. */
function aboutOf(read: Reader, named: string | readonly string[] | undefined, words: string, field: string): { ids: string[] } | { refuse: never } {
    if (named !== undefined) {
        const ids: string[] = [];
        for (const r of (typeof named === 'string' ? [named] : named).slice(0, 8)) { const f = findPerson(read, r, field); if ('refuse' in f) return f as never; if (!ids.includes(f.id)) ids.push(f.id); }
        return { ids };
    }
    const t = ` ${words.toLowerCase().replace(/['’]s\b/g, '').replace(/[^a-z0-9' ]+/g, ' ')} `;
    return {
        ids: read.select<Actor[]>('actor', 'all').filter(a => {
            const full = a.name.toLowerCase(), first = full.split(' ')[0]!;
            return t.includes(` ${full} `) || (first.length >= 3 && t.includes(` ${first} `));
        }).map(a => a.id).slice(0, 8),
    };
}
function find(s: State, ref: string): number {
    const i = s.memories.findIndex(m => m.id === ref);
    if (i >= 0) return i;
    const hits = s.memories.map((m, k) => [m, k] as const).filter(([m]) => same(m.name, ref));
    return hits.length === 1 ? hits[0]![1] : -1;
}
/** Memories a policy archives now: old enough, light enough, not pinned, and about nobody in the scene. */
export function due(s: State, now: string, inScene: readonly string[]): string[] {
    const pol = s.policy;
    if (!pol) return [];
    return s.memories.filter(m => !m.archived && !m.pinned && m.weight <= pol.keepWeight && !m.about?.some(id => inScene.includes(id)) && diffMinutes(m.lastAt ?? m.at, now) >= pol.archiveAfterDays * 1440).map(m => m.id);
}
function inScene(read: Reader): string[] {
    if (!read.has('scene') || !read.has('place')) return [];
    const here = read.select<string | null>('scene', 'place');
    return here ? read.select<string[]>('place', 'here', here) : [];
}
const Who = z.union([Ref, z.array(Ref).max(8)]);

export const memory: ModuleDef<State> = {
    id: 'memory', version: '1.0.0', engine: '^1.0.0',
    summary: 'What the story remembers, by weight; pinned memories always reach the story, archived ones are kept and searchable.',
    requires: { actor: '^1.0.0', clock: '^2.0.0' }, optional: { schedule: '^1.0.0', place: '^1.2.0', scene: '^1.0.0' },
    state: State, initial: { memories: [], policy: null },
    commands: {
        'memory.add': {
            summary: 'Remember something: its words, whom it is about (else found in its words), the plan it belongs to, a weight 1–5 (2 if not said). Remembered again, it gains a star and comes back from the archive.',
            schema: 1, payload: z.strictObject({ text: Text(600).min(1), about: Who.optional(), event: Ref.optional(), weight: z.number().int().min(1).max(5).optional() }),
            permissions: ['owner', 'player', 'system', 'model'],
            plan: (c: Ctx, p: { text: string; about?: string | string[]; event?: string; weight?: number }) => {
                const at = nowOf(c.read);
                const again = c.state.memories.find(m => same(m.name, p.text));
                if (again) {
                    if (again.weight >= 5 && !again.archived) return no('payload.text', 'already remembered');
                    return { events: [{ type: 'memory.recalled', data: { id: again.id, at } }] };
                }
                const about = aboutOf(c.read, p.about, p.text, 'payload.about');
                if ('refuse' in about) return about;
                let event: string | undefined;
                if (p.event !== undefined) {
                    const plans = c.read.has('schedule') ? c.read.select<Array<{ id: string; name: string }>>('schedule', 'all') : [];
                    event = plans.find(x => x.id === p.event)?.id ?? plans.find(x => same(x.name, p.event!))?.id;
                    if (!event) return no('payload.event', `no plan "${p.event}"`, 'not_found');
                }
                const m: Memory = { id: c.newId(), at, name: p.text, weight: p.weight ?? 2, ...(about.ids.length ? { about: about.ids } : {}), ...(event ? { event } : {}) };
                return { events: [{ type: 'memory.added', data: m }] };
            },
        },
        'memory.policy': {
            summary: 'Archive memories by age: after archiveAfterDays (1–3650; 0: never), those of keepWeight stars or fewer (2 if not said). By hand or the campaign.',
            schema: 1, payload: z.strictObject({ archiveAfterDays: z.number().int().min(0).max(3650), keepWeight: z.number().int().min(1).max(5).optional() }),
            permissions: ['owner', 'system'],
            plan: (_c: Ctx, p: { archiveAfterDays: number; keepWeight?: number }) => ({
                events: [{ type: 'memory.policy_set', data: { policy: p.archiveAfterDays ? { archiveAfterDays: p.archiveAfterDays, keepWeight: p.keepWeight ?? 2 } : null } }],
                proposals: p.archiveAfterDays ? [op('memory.archive', {})] : [],
            }),
        },
        'memory.remove': {
            summary: 'Forget a memory, by hand.',
            schema: 1, payload: z.strictObject({ memory: Ref }), permissions: ['owner', 'player', 'system'],
            plan: (c: Ctx, p: { memory: string }) => {
                const i = find(c.state, p.memory);
                return i < 0 ? no('payload.memory', 'no such memory', 'not_found') : { events: [{ type: 'memory.removed', data: { id: c.state.memories[i]!.id } }] };
            },
        },
        'memory.update': {
            summary: 'The player\'s changes to a memory: pinned (always given to the story; at most twenty), archived, weight 1–5, new words, whom it is about ([]: nobody).',
            schema: 1, payload: z.strictObject({ memory: Ref, pinned: z.boolean().optional(), archived: z.boolean().optional(), weight: z.number().int().min(1).max(5).optional(), text: Text(600).min(1).optional(), about: Who.optional() }),
            permissions: ['owner', 'player', 'system'],
            plan: (c: Ctx, p: { memory: string; pinned?: boolean; archived?: boolean; weight?: number; text?: string; about?: string | string[] }) => {
                const i = find(c.state, p.memory);
                if (i < 0) return no('payload.memory', 'no such memory', 'not_found');
                const was = c.state.memories[i]!;
                if (p.archived && (p.pinned ?? was.pinned)) return no('payload.archived', 'a pinned memory cannot be archived: unpin it first');
                if (p.pinned && !was.pinned && c.state.memories.filter(x => x.pinned).length >= MAX_PINNED) return no('payload.pinned', `at most ${MAX_PINNED} memories can be pinned: unpin one first`);
                if (p.text && c.state.memories.some(x => x !== was && same(x.name, p.text!))) return no('payload.text', 'another memory already says that');
                const m: Memory = { ...was };
                if (p.pinned !== undefined) { if (p.pinned) m.pinned = true; else delete m.pinned; }
                if (p.weight !== undefined) m.weight = p.weight;
                if (p.text) m.name = p.text;
                if (p.archived !== undefined) {
                    if (p.archived) { m.archived = true; m.archivedAt = nowOf(c.read); }
                    else { delete m.archived; delete m.archivedAt; delete m.autoArchived; }
                }
                if (p.about !== undefined) { const a = aboutOf(c.read, p.about, '', 'payload.about'); if ('refuse' in a) return a; if (a.ids.length) m.about = a.ids; else delete m.about; }
                return { events: [{ type: 'memory.changed', data: m }] };
            },
        },
        'memory.archive': {
            summary: 'Archive the memories the policy says are old enough now (the engine, when the clock moves).',
            schema: 1, payload: z.strictObject({}), permissions: ['system'],
            plan: (c: Ctx) => {
                const ids = due(c.state, nowOf(c.read), inScene(c.read));
                return ids.length ? { events: [{ type: 'memory.archived', data: { ids, at: nowOf(c.read) } }] } : {};
            },
        },
    },
    events: {
        'memory.added': {
            summary: 'Something is remembered (past 500, the oldest archived memory goes, else the oldest unpinned).', data: Memory,
            reduce: (s, d: Memory) => {
                const memories = [...s.memories, d];
                while (memories.length > MAX_MEMORIES) { let k = memories.findIndex(m => m.archived && !m.pinned); if (k < 0) k = memories.findIndex(m => !m.pinned); memories.splice(k < 0 ? 0 : k, 1); }
                return { ...s, memories };
            },
        },
        'memory.recalled': {
            summary: 'Remembered again: a star more (at most five), and back from the archive.', data: z.strictObject({ id: z.string(), at: z.string().regex(STAMP) }),
            reduce: (s, d: { id: string; at: string }) => ({
                ...s, memories: s.memories.map(m => {
                    if (m.id !== d.id) return m;
                    const { archived: _a, archivedAt: _b, autoArchived: _c, ...rest } = m;
                    return { ...rest, weight: Math.min(5, m.weight + 1), again: (m.again ?? 0) + 1, lastAt: d.at };
                }),
            }),
        },
        'memory.changed': { summary: 'A memory, as it now stands.', data: Memory, reduce: (s, d: Memory) => ({ ...s, memories: s.memories.map(m => (m.id === d.id ? d : m)) }) },
        'memory.removed': { summary: 'A memory was forgotten.', data: z.strictObject({ id: z.string() }), reduce: (s, d: { id: string }) => ({ ...s, memories: s.memories.filter(m => m.id !== d.id) }) },
        'memory.policy_set': { summary: 'How memories are archived by age (null: never).', data: z.strictObject({ policy: Policy.nullable() }), reduce: (s, d: { policy: Policy | null }) => ({ ...s, policy: d.policy }) },
        'memory.archived': {
            summary: 'Old light memories were archived by the policy.', data: z.strictObject({ ids: z.array(z.string()).min(1), at: z.string().regex(STAMP) }),
            reduce: (s, d: { ids: string[]; at: string }) => ({ ...s, memories: s.memories.map(m => (d.ids.includes(m.id) ? { ...m, archived: true as const, archivedAt: d.at, autoArchived: true as const } : m)) }),
        },
    },
    selectors: {
        all: s => s.memories,
        policy: s => s.policy,
    },
    hooks: [
        { on: 'clock.advanced', summary: 'Old light memories are archived as time passes.', react: (c): Operation[] => (c.read.select<Policy | null>('memory', 'policy') ? [op('memory.archive', {})] : []) },
        { on: 'clock.set', summary: 'Old light memories are archived as time passes.', react: (c): Operation[] => (c.read.select<Policy | null>('memory', 'policy') ? [op('memory.archive', {})] : []) },
    ],
    invariants: s => {
        const out: string[] = [];
        if (new Set(s.memories.map(m => m.id)).size !== s.memories.length) out.push('two memories share an id');
        if (s.memories.filter(m => m.pinned).length > MAX_PINNED) out.push(`more than ${MAX_PINNED} memories are pinned`);
        if (s.memories.some(m => m.pinned && m.archived)) out.push('a pinned memory is archived');
        return out;
    },
    modelView: s => s.memories.filter(m => !m.archived).map(m => ({ id: m.id, text: m.name, weight: m.weight })), modelFields: ['id', 'text', 'weight'],
    examples: [
        { name: 'the first kiss, about Robin', setup: [op('actor.create', { name: 'Robin' })], ops: [op('memory.add', { text: 'Robin kissed Sam on the pier', weight: 5 })], expect: 'ok' },
        { name: 'remembered again: a star more', setup: [op('memory.add', { text: 'The pier at night' })], ops: [op('memory.add', { text: 'the pier at night' })], expect: 'ok' },
        { name: 'no such plan', ops: [op('memory.add', { text: 'Dinner', event: 'Dinner' })], expect: 'not_found' },
        { name: 'archive after a month', ops: [op('memory.policy', { archiveAfterDays: 30, keepWeight: 2 })], expect: 'ok' },
        { name: 'a model cannot set the policy', role: 'model', ops: [op('memory.policy', { archiveAfterDays: 30 })], expect: 'forbidden' },
        { name: 'forgotten', setup: [op('memory.add', { text: 'The pier at night' })], ops: [op('memory.remove', { memory: 'The pier at night' })], expect: 'ok' },
        { name: 'pinned', setup: [op('memory.add', { text: 'The pier at night' })], ops: [op('memory.update', { memory: 'The pier at night', pinned: true })], expect: 'ok' },
        { name: 'a pinned memory is not archived', setup: [op('memory.add', { text: 'The pier at night' }), op('memory.update', { memory: 'The pier at night', pinned: true })], ops: [op('memory.update', { memory: 'The pier at night', archived: true })], expect: 'refused' },
        { name: 'only the engine archives by age', ops: [op('memory.archive', {})], expect: 'forbidden' },
    ],
};

// Memory 1.1.0 (P07.1): a memory forgotten by hand (memory.remove) or reworded by hand (memory.update with new words)
// leaves a fingerprint of its words, never the words; the same words then cannot be remembered again by the story model
// or the engine (refused, with the reason). Only a person brings them back, which clears the fingerprint. A memory let
// go because more than 500 are kept is not forgotten by anyone, and leaves nothing.
const State110 = State.extend({ forgotten: z.array(Gone).max(MAX_GONE) });
type State110 = z.infer<typeof State110>;
type Ctx110 = PlanCtx<State110>;
const memoryChange = (c: Ctx110, ev: { type: string; data: unknown }) => {
    const was = (id: string) => c.state.memories.find(m => m.id === id)?.name ?? null;
    if (ev.type === 'memory.added' || ev.type === 'memory.changed') { const m = ev.data as Memory; return { before: was(m.id), after: m.name }; }
    if (ev.type === 'memory.removed') { const b = was((ev.data as { id: string }).id); return b === null ? null : { before: b, after: null }; }
    return null;
};
const guardM = (kind: string) => guarded<State110>('memory', memory.commands[kind]!, kind === 'memory.remove' ? 'payload.memory' : 'payload.text', kind === 'memory.update', c => nowOf(c.read), memoryChange);

export const memory110: ModuleDef<State110> = {
    ...(memory as unknown as ModuleDef<State110>), version: '1.1.0',
    summary: 'What the story remembers, by weight; pinned memories always reach the story; what was forgotten or corrected by hand cannot be remembered again unless a person brings it back.',
    state: State110, initial: { memories: [], policy: null, forgotten: [] },
    commands: Object.fromEntries(Object.keys(memory.commands).map(k => [k, guardM(k)])),
    events: {
        ...(memory.events as unknown as ModuleDef<State110>['events']),
        'memory.gone': { summary: 'Words forgotten or corrected by hand: their fingerprints, why and when.', data: Gone, reduce: (s, d: Gone) => ({ ...s, forgotten: addGone(s.forgotten, d) }) },
        'memory.restored': { summary: 'A person brought those words back.', data: Prints, reduce: (s, d: Prints) => ({ ...s, forgotten: dropGone(s.forgotten, d) }) },
    },
    selectors: {
        ...(memory.selectors as unknown as ModuleDef<State110>['selectors']),
        /** Were these words forgotten or corrected by hand (and not brought back)? */
        forgotten: (s, text: string) => goneMatch(s.forgotten, text),
    },
    migration: {
        summary: 'Up from 1.0.0: the same memories, nothing forgotten yet. Down: the fingerprints are dropped.',
        up: (prev: unknown) => ({ ...structuredClone(prev as State), forgotten: [] }),
        down: (cur: unknown) => { const { forgotten: _f, ...rest } = structuredClone(cur as State110); return rest; },
    },
    examples: [
        ...memory.examples,
        { name: 'forgotten stays forgotten', role: 'model', setup: [op('memory.add', { text: 'The pier at night' }), op('memory.remove', { memory: 'The pier at night' })], ops: [op('memory.add', { text: 'the pier, at night' })], expect: 'refused' },
        { name: 'the player remembers it again', setup: [op('memory.add', { text: 'The pier at night' }), op('memory.remove', { memory: 'The pier at night' })], ops: [op('memory.add', { text: 'The pier at night' })], expect: 'ok' },
    ],
};
