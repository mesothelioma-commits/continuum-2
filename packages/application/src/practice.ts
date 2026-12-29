// The practice story (P10.4-1, Early-T01): a small world to learn the app in. Its replies come from a script, and
// nothing in it ever reaches an AI connection, whatever is set up: the writer is chosen by the story, no work is queued,
// and the gateway refuses a call for it as well.
import { CATALOG } from '@cn2/modules';
import type { HistoryEvent, Operation } from '@cn2/core';
import type { StoryView } from '@cn2/contracts';
import type { Ports, Provider } from './ports.ts';

export const PRACTICE = { you: 'Sam', friend: 'Robin', key: 'brass key', wrong: 'umbrella', secret: 'The spare key is under the blue flowerpot.' } as const;
const START = '2026-03-02T15:00';
const op = (kind: string, payload: object): Operation => ({ kind, schema: CATALOG.modules.filter(m => m.commands[kind]).at(-1)!.commands[kind]!.schema, payload });
/** Sam holds a key and keeps a secret; the story has the umbrella with Robin, though it hangs in the hallway. */
export const practiceStart = (): Operation[] => [
    op('actor.create', { name: PRACTICE.you }), op('actor.create', { name: PRACTICE.friend }), op('place.create', { name: 'Kitchen' }), op('place.create', { name: 'Hallway' }),
    op('place.move', { actor: PRACTICE.you, to: 'Kitchen' }), op('place.move', { actor: PRACTICE.friend, to: 'Kitchen' }), op('scene.player', { actor: PRACTICE.you }), op('clock.begin', { at: START }),
    op('item.create', { name: PRACTICE.key, holder: { kind: 'carried', ref: PRACTICE.you }, owner: PRACTICE.you, detail: 'It opens the garden gate.' }),
    op('item.create', { name: PRACTICE.wrong, holder: { kind: 'carried', ref: PRACTICE.friend }, owner: PRACTICE.friend, detail: 'Dark green. It really hangs in the hallway: the story has it wrong.' }),
    op('knowledge.add', { text: PRACTICE.secret, knownBy: [PRACTICE.you] }),
];
export const isPractice = (p: Pick<Ports, 'direction'>, storyId: string): boolean => p.direction.settings(storyId)?.practice === true;

/** What the guide can tell from the story itself; null for any other story. */
export function practiceOf(p: Pick<Ports, 'direction'>, storyId: string, world: Readonly<Record<string, unknown>>, events: readonly HistoryEvent[]): StoryView['practice'] {
    if (!isPractice(p, storyId)) return null;
    const people = Object.values((world['actor'] as { actors?: Record<string, { id: string; name: string }> } | undefined)?.actors ?? {}), items = Object.values((world['item'] as { items?: Record<string, { name: string; holder: { id: string } | null }> } | undefined)?.items ?? {});
    const robin = people.find(a => a.name === PRACTICE.friend)?.id, held = (name: string) => { const i = items.find(x => x.name === name); return i ? i.holder?.id ?? null : undefined; }, umbrella = held(PRACTICE.wrong);
    const at = world['clock'] ? String(CATALOG.modules.filter(m => m.id === 'clock').at(-1)!.selectors['at']!(world['clock'])) : START;
    return { done: [...(at.slice(0, 16) > START ? ['time' as const] : []), ...(robin && held(PRACTICE.key) === robin ? ['key' as const] : []), ...(robin && umbrella !== undefined && umbrella !== robin ? ['umbrella' as const] : []),
        ...(events.some(e => e.body.type === 'event.undone' && !e.body.work) ? ['undo' as const] : []), ...(events.some(e => e.body.type === 'turn.committed') ? ['turn' as const] : [])] };
}

const REPLIES = [
    'Robin looks up and smiles. "I heard you," they say, and put the kettle on. *This reply comes from a script. No AI wrote it.*',
    'Robin leans on the counter. "Tell me more," they say. *A practice reply, always one of three.*',
    'Rain taps on the window. "We have time," says Robin. *Still practice: nothing was sent anywhere.*',
];
/** Says one of three things, by how many words it was given; it reads nothing else. */
export const practiceWriter: Provider = {
    id: 'practice', kind: 'mock',
    async *stream(prompt, signal) { for (const word of REPLIES[prompt.trim().split(/\s+/).length % REPLIES.length]!.split(/(?<= )/)) { signal.throwIfAborted(); yield word; } },
};
