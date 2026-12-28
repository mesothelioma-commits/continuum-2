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
