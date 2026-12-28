// Helpers shared by the exemplar modules. Nothing here is a module; nothing here reads another module's state.
import { z } from 'zod';
import type { Candidate, Operation, Reader, Refusal } from '@cn2/core';

export const Name = z.string().trim().min(1).max(80);
/** A reference typed by a person or a model: an id, or a name that must match exactly one record. */
export const Ref = z.string().trim().min(1).max(120);
export const op = (kind: string, payload: unknown, schema = 1): Operation => ({ kind, schema, payload });

/**
 * Find one record by id, else by name (case and surrounding space ignored). Two or more records with the name are
 * refused with the candidates: a duplicate label alone never picks an object (docs/ENGINE-CONTRACTS.md, step 2).
 */
export function findOne<T extends { id: string; name: string }>(records: Readonly<Record<string, T>>, ref: string, what: string, field: string): { id: string } | { refuse: Refusal } {
    if (Object.hasOwn(records, ref)) return { id: ref };
    const key = ref.trim().toLowerCase();
    const hits = Object.values(records).filter(r => r.name.trim().toLowerCase() === key).sort((a, b) => a.id.localeCompare(b.id));
    if (hits.length === 1) return { id: hits[0]!.id };
    if (!hits.length) return { refuse: { code: 'not_found', field, message: `no ${what} called ${ref}` } };
    const candidates: Candidate[] = hits.map(h => ({ id: h.id, name: h.name }));
    return { refuse: { code: 'ambiguous', field, message: `${hits.length} ${what}s are called ${ref}; name one by id`, candidates } };
}

export const without = <T>(r: Readonly<Record<string, T>>, key: string): Record<string, T> => { const c = { ...r }; delete c[key]; return c; };

/** A refusal outcome, for plans. */
export const no = (field: string, message: string, code: Refusal['code'] = 'refused', candidates?: readonly Candidate[]): { refuse: Refusal } =>
    ({ refuse: { code, field, message, ...(candidates ? { candidates } : {}) } });
/** Free text of at most `max` characters, trimmed; empty allowed. */
export const Text = (max: number) => z.string().trim().max(max);
/** Names compare without case or surrounding space. */
export const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/**
 * A person in the story by id or name, else by first name (as people are called in talk: "Jo" for Jo Park). Two that
 * answer to it are refused with both as candidates. Needs the actor module.
 */
/** A person and their name, by id or name (as findPerson). */
export function findNamed(read: Reader, ref: string, field: string): { id: string; name: string } | { refuse: Refusal } {
    const f = findPerson(read, ref, field);
    return 'refuse' in f ? f : { id: f.id, name: read.select<{ name: string }>('actor', 'get', f.id).name };
}
export function findPerson(read: Reader, ref: string, field: string): { id: string } | { refuse: Refusal } {
    const all = read.select<Array<{ id: string; name: string }>>('actor', 'all');
    const f = findOne(Object.fromEntries(all.map(a => [a.id, a])), ref, 'person', field);
    if ('id' in f || f.refuse.code === 'ambiguous') return f;
    const key = ref.trim().toLowerCase();
    const first = all.filter(a => a.name.trim().toLowerCase().split(/\s+/)[0] === key).sort((a, b) => a.id.localeCompare(b.id));
    if (first.length === 1) return { id: first[0]!.id };
    if (first.length > 1) return no(field, `${first.length} people are called ${ref}; name one`, 'ambiguous', first.map(a => ({ id: a.id, name: a.name })));
    return { refuse: { code: 'not_found', field, message: `nobody called ${ref}` } };
}

// ---- a side of a conversation: a person in the story, or someone named only (the landlord) ----
type Actor = { id: string; name: string };
export const Party = z.union([z.strictObject({ actor: z.string() }), z.strictObject({ name: z.string().min(1).max(80) })]);
export type Party = z.infer<typeof Party>;
/** A person in the story (by name, else by first name), else someone named only. Two people answering to it are refused. */
export function party(read: Reader, ref: string, field: string): { party: Party } | { refuse: never } {
    if (read.has('actor')) {
        const f = findPerson(read, ref, field);
        if ('id' in f) return { party: { actor: f.id } };
        if (f.refuse.code === 'ambiguous') return f as never;
    }
    return { party: { name: ref.trim().slice(0, 80) } };
}
export const nameOf = (read: Reader, p: Party) => ('actor' in p ? read.select<Actor | null>('actor', 'get', p.actor)?.name ?? p.actor : p.name);
/** The same side: the same person, or the same name. */
export function sameParty(read: Reader, a: Party, b: Party): boolean {
    if ('actor' in a && 'actor' in b) return a.actor === b.actor;
    return nameOf(read, a).toLowerCase() === nameOf(read, b).toLowerCase();
}

// ---- what a mark or a fluid lands on: a person, a thing, or a place ----
export const On = z.strictObject({ kind: z.enum(['actor', 'item', 'place']), id: z.string() });
export type On = z.infer<typeof On>;
/** A person (by name or first name), else a thing, else a place. */
export function target(read: Reader, ref: string): { on: On } | { refuse: Refusal } {
    let ambiguous: { refuse: Refusal } | null = null;
    const tries: Array<[On['kind'], () => { id: string } | { refuse: Refusal }]> = [
        ['actor', () => findPerson(read, ref, 'payload.on')],
        ['item', () => read.select('item', 'find', ref, 'payload.on')],
        ['place', () => read.select('place', 'find', ref, 'payload.on')],
    ];
    for (const [kind, find] of tries) {
        if (!read.has(kind)) continue;
        const r = find();
        if ('id' in r) return { on: { kind, id: r.id } };
        if (r.refuse.code === 'ambiguous') ambiguous ??= r;
    }
    return ambiguous ?? no('payload.on', `unknown person, thing or place "${ref}"`, 'not_found');
}

// The meter behind a skill ("Camerawork" is the campaign's "film"): the skill module keeps skill levels in meters by
// this name, and the media module reads them (an editor's and a camera operator's skill).
const SKILL_WORDS: Record<string, string> = { camerawork: 'film', 'camera-work': 'film', 'camera-operation': 'film', cinematography: 'film', videography: 'film', filming: 'film', 'video-production': 'film', photo: 'photography', 'video-editing': 'editing', 'cooking-and-baking': 'cooking', cook: 'cooking' };
const skillSlug = (t: string) => t.toLowerCase().normalize('NFKD').replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-+|-+$/g, '').slice(0, 48) || 'x';
export const skillMeter = (name: string) => { const k = skillSlug(name.replace(/^skill[-: ]+/i, '')); return `skill-${SKILL_WORDS[k] ?? k}`; };

/** What stays on when yesterday's clothes go back (glasses, jewelry): the item and meter modules (legacy body.js STAYS_ON). */
export const STAYS_ON = /\b(glasses|spectacles|earrings?|studs?|piercings?|ring|necklace|watch|bracelet|anklet|chain|pendant)\b/i;
