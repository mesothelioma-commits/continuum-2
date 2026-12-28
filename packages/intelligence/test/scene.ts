// A scene for the P08 tests: a story's history with talk, as the application gives it to the Director. Made-up people
// and places only. Every module at its newest version, so every line the state can say is there to be placed.
import { AI_DEFAULTS, type AiSettings, type Scene, type StoryLine, type StoryNote } from '@cn2/application';
import { CATALOG, promptSections, sceneFrame } from '@cn2/modules';
import type { Bundle } from '@cn2/core';
import { Story, op } from './story.ts';

export const NEWEST: Bundle = [...new Set(CATALOG.modules.map(m => m.id))].map(id => ({ id, version: CATALOG.versions(id).at(-1)! }));

/** Sam (the player's) and Robin in the kitchen; Jo across town at the pier; a mug, two keys; a plan on Tuesday. */
export function household(name = 's'): Story {
    const s = new Story(name, NEWEST);
    s.do([op('actor.create', { name: 'Sam Reed' }), op('actor.create', { name: 'Robin Vale' }), op('actor.create', { name: 'Jo Park' })]);
    s.do([op('place.create', { name: 'Flat' }), op('place.create', { name: 'Kitchen', parent: 'Flat' }), op('place.create', { name: 'Pier' })]);
    s.do([op('place.move', { actor: 'Sam Reed', to: 'Kitchen' }), op('place.move', { actor: 'Robin Vale', to: 'Kitchen' }), op('place.move', { actor: 'Jo Park', to: 'Pier' }), op('scene.player', { actor: 'Sam Reed' })]);
    s.do([op('clock.begin', { at: '2026-03-02T15:00' })]);
    s.do([
        { kind: 'item.create', schema: 2, payload: { name: 'blue mug', holder: { kind: 'carried', ref: 'Robin Vale' }, owner: 'Robin Vale' } },
        { kind: 'item.create', schema: 2, payload: { name: 'brass key', holder: { kind: 'carried', ref: 'Sam Reed' }, owner: 'Sam Reed' } },
        { kind: 'item.create', schema: 2, payload: { name: 'steel key', holder: { kind: 'carried', ref: 'Sam Reed' }, owner: 'Sam Reed' } },
    ]);
    return s;
}
export const id = (s: Story, name: string) => s.select<Array<{ id: string; name: string }>>('actor', 'all').find(a => a.name.startsWith(name))!.id;

export function sceneOf(s: Story, player: string, opts: { lines?: ReadonlyArray<readonly ['player' | 'reply', string]>; notes?: readonly StoryNote[]; settings?: Partial<AiSettings>; attemptId?: string | null } = {}): Scene {
    const lines: StoryLine[] = (opts.lines ?? []).map(([role, text], i) => ({ occurrence: `o${i}`, revision: `r${i}`, role, text, seq: i + 1 }));
    return {
        storyId: 'story', attemptId: opts.attemptId === undefined ? 'attempt' : opts.attemptId, branchId: 'main', head: s.head, state: s.state, events: s.events, lines,
        frame: sceneFrame(CATALOG, s.state.bundle, s.state.world), sections: promptSections(CATALOG, s.state.bundle, s.state.world, { recent: `${lines.slice(-4).map(l => l.text).join('\n')}\n${player}` }),
        notes: opts.notes ?? [], settings: { ...AI_DEFAULTS, ...opts.settings }, player,
    };
}
export { CATALOG, Story, op };
