// How a fact on someone's page is put right by hand (P10.3-1): the operation behind each kind, or none.
import type { Operation, State } from '@cn2/core';
import { CATALOG, type PersonFact } from '@cn2/modules';

/** An operation at the schema this story's modules take, or null when they do not have it. */
export function opIn(s: State, kind: string, payload: object): Operation | null {
    const m = s.bundle.find(b => b.id === kind.split('.')[0]), c = m && CATALOG.get(m.id, m.version)?.commands[kind];
    return c ? { kind, schema: c.schema, payload } : null;
}
type Fix = (text: string) => Operation | null;
/** How this fact is put right: with other words, or with '' to take it out. Null when it is not a matter of words. */
export function fixFor(s: State, who: string, f: Pick<PersonFact, 'id' | 'group' | 'name'>, you: string): { by: 'words' | 'removal'; op: Fix } | null {
    const [kind, ...rest] = f.id.split(':'), last = rest.at(-1)!, op = (k: string, payload: object) => opIn(s, k, payload), words = (o: Fix) => ({ by: 'words' as const, op: o });
    switch (kind) {
        case 'person': return words(t => op('person.set', { who, [last]: t }));
        case 'about': {
            const field = ({ Age: 'age', Gender: 'gender', Pronouns: 'pronouns', 'Lasting looks': 'looks' } as Record<string, string>)[f.name];
            return field ? words(t => op('profile.person', { who, by: 'you', ...(!t ? { clear: field } : { [field]: field === 'age' ? Number(t) : t }) })) : null;
        }
        case 'trait': {
            const all = (s.world['trait'] as { traits: Record<string, Record<string, Record<string, unknown>>> }).traits[who] ?? {};
            const at = Object.entries(all).flatMap(([group, ts]) => Object.keys(ts).map(name => ({ group, name }))).find(x => `trait:${who}:${x.group}:${x.name}` === f.id);
            return at ? words(t => (t ? op('trait.set', { who, ...at, value: t }) : op('trait.remove', { who, ...at }))) : null;
        }
        case 'fact': return words(t => (t ? op('knowledge.update', { fact: last, text: t }) : op('knowledge.remove', { fact: last })));
        case 'belief': return words(t => (t ? op('knowledge.believe', { who: you, belief: last, text: t }) : op('knowledge.drop', { belief: last, who: you })));
        case 'mark': return { by: 'removal', op: () => op('mark.clear', { mark: last }) };
        default: return null;
    }
}
