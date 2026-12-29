// The world as the player's character can know it (P10.2-4, UX09.07): what is said in public, what is shut, public dates
// beside their own, and what this account follows. Reading it changes nothing in the story and takes no time there. What
// an account follows, and what it had seen when it last looked, stand beside the story like its notes: not in the
// history, on no branch, and not told to anything that writes the story.
import type { Context } from '@cn2/core';
import type { AroundView, SetAround } from '@cn2/contracts';
import type { Ports, Watching } from './ports.ts';
import { headOf } from './change.ts';
import { comingOf } from './journal.ts';
import { know } from './things.ts';
import { pagesToKeep } from './skip.ts';

const NONE: Watching = { follows: [], seen: null };
/** What was seen is kept only so long as it could be shown again; what is followed, up to a number nobody reads. */
const SEEN = 2000, FOLLOWS = 200;

export function readAround(ctx: Context, p: Ports, storyId: string): AroundView | null {
    const role = p.stories.role(storyId, ctx.accountId);
    if (!role) return null;
    const b = p.history.currentBranch(storyId), k = know(p, b.id, role), coming = comingOf(p, k, storyId, ctx.accountId), w = k.around(coming), mine = p.watching.get(storyId, ctx.accountId) ?? NONE, seen = new Set(mine.seen ?? []);
    const matters = w?.matters ?? [], versions = matters.flatMap(m => m.versions);
    return {
        head: headOf(b), you: k.you, at: k.at, matters, lines: w?.lines ?? [], shut: w?.shut ?? [], dates: w?.dates ?? [], coming, follows: [...mine.follows],
        // Someone who looks for the first time is not told that everything is new.
        fresh: mine.seen ? versions.filter(v => !seen.has(v.id)).map(v => v.id) : [],
        // One for each matter, however often it was said and whatever it touches.
        alerts: matters.filter(m => m.affects.length && !seen.has(m.versions[0]!.id)).map(m => ({ matter: m.id, headline: m.versions[0]!.headline, title: m.affects[0]!.title })),
        pages: pagesToKeep(k.state.world) && !!k.apps().pages.length,
    };
}

/** Follow something or stop, and what was seen. Asked again it comes to the same. */
export function setAround(ctx: Context, p: Ports, storyId: string, x: SetAround): { kind: 'ok' } | { kind: 'not-found' } | { kind: 'refused'; reason: string } {
    if (!p.stories.role(storyId, ctx.accountId)) return { kind: 'not-found' };
    const was = p.watching.get(storyId, ctx.accountId) ?? NONE, f = x.follow, follows = f ? [...was.follows.filter(k => k !== f.key), ...(f.on ? [f.key] : [])] : [...was.follows];
    if (follows.length > FOLLOWS) return { kind: 'refused', reason: `You can follow ${FOLLOWS} things in a story. Stop following one first.` };
    p.watching.save(storyId, ctx.accountId, { follows, seen: x.seen ? [...new Set([...was.seen ?? [], ...x.seen])].slice(-SEEN) : was.seen });
    return { kind: 'ok' };
}
