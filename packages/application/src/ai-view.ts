// What a story's AI is told to do, laid out for a person: every value, where it comes from, and how much is still to be read.
import type { Context } from '@cn2/core';
import type { AiView } from '@cn2/contracts';
import { headOf } from './change.ts';
import type { AiSettings } from './director.ts';
import type { Ports } from './ports.ts';
import { AI_KEYS, same, settingsOf } from './settings.ts';
import { stateAt } from './state.ts';
import { toRead } from './tracking.ts';

export function readAi(ctx: Context, p: Ports, storyId: string): (Omit<AiView, 'settings' | 'inherited' | 'models' | 'head'> & { settings: AiSettings; inherited: AiSettings; head: string }) | null {
    const role = p.stories.role(storyId, ctx.accountId);
    if (!role) return null;
    const b = p.history.currentBranch(storyId), s = settingsOf(p, storyId), mine = role === 'owner' && s.preset ? p.library.get(s.preset.id) : null;
    return {
        settings: s.settings, inherited: s.inherited, unread: toRead(p.history.events(b.id), stateAt(p, b.id)).length, head: headOf(b),
        from: Object.fromEntries(AI_KEYS.map(k => [k, !same(s.settings[k], s.inherited[k]) ? 'story' : s.preset?.values[k] !== undefined ? 'preset' : 'standard'])),
        preset: s.preset ? { id: s.preset.id, version: s.preset.version, title: s.preset.title, newest: mine?.accountId === ctx.accountId ? mine.version : null } : null,
    };
}
