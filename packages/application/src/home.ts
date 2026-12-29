// Home (P10.2-5, UX09.09): an account's stories with when they were last played, where the last one was left, what is
// pinned or put away, and the trash. Pinning and putting away are each member's own; the title and the trash are the
// owner's. A story in the trash is there for nobody (`role` is null) and none of its work runs, until it is put back.
import type { Context } from '@cn2/core';
import type { ChangeStory, Resume, StoryList, StorySummary, TrashedStory } from '@cn2/contracts';
import type { ListedStory, Ports } from './ports.ts';
import { SKIP } from './change.ts';
import { underway } from './skip.ts';
import { stateAt } from './state.ts';
import { openReviews } from './reviews.ts';
import { memberView } from '@cn2/modules';

export const listed = (s: ListedStory): StorySummary => ({ id: s.id, title: s.title, role: s.role, createdAt: s.createdAt, playedAt: s.playedAt, pinned: s.pinned, archived: s.archivedAt !== null, branch: s.branch, branches: s.branches });
const inTrash = (p: Ports, s: ListedStory): TrashedStory => ({ id: s.id, title: s.title, trashedAt: s.trashedAt!, ...p.stories.size(s.id), world: worldOf(p, s.id) });
/** The shared world a branch of it is in, by name. */
const worldOf = (p: Ports, storyId: string) => { for (const b of p.history.branches(storyId)) { const m = p.worlds.member(b.id); if (m) return p.worlds.get(m.worldId)?.name ?? null; } return null; };

/** The stories last played first. `resume`: where the newest that is not put away was left, as far as its character knows. */
export function readHome(ctx: Context, p: Ports): StoryList {
    const all = p.stories.listFor(ctx.accountId), here = all.filter(s => !s.trashedAt), last = here.find(s => !s.archivedAt);
    return {
        stories: here.map(listed), trash: all.filter(s => s.trashedAt && s.role === 'owner').map(s => inTrash(p, s)),
        resume: last ? resumeOf(ctx, p, last) : null,
    };
}
function resumeOf(ctx: Context, p: Ports, s: ListedStory): Resume {
    const b = p.history.currentBranch(s.id), state = stateAt(p, b.id), { scene } = memberView(state, s.role === 'owner');
    return { story: s.id, branch: b.id, you: scene?.you?.name ?? null, at: scene?.at ?? null, place: scene?.place?.name ?? null, begun: state.lines.length > 0, savedAt: p.history.savedAt(b.id), writing: p.turns.running(s.id) !== null, reviews: openReviews(ctx, p, s.id)?.length ?? 0 };
}

export type HomeResult = { kind: 'ok'; story: StorySummary } | { kind: 'not-found' } | { kind: 'refused'; reason: string };
const no = (reason: string): HomeResult => ({ kind: 'refused', reason });
const find = (ctx: Context, p: Ports, storyId: string) => p.stories.listFor(ctx.accountId, storyId).find(s => !s.trashedAt || s.role === 'owner');

/** Rename, pin, put away, throw in the trash or take out of it. Asked again it comes to the same. */
export function changeStory(ctx: Context, p: Ports, storyId: string, x: ChangeStory): HomeResult {
    const s = find(ctx, p, storyId);
    if (!s) return { kind: 'not-found' };
    if (s.role !== 'owner' && (x.title !== undefined || x.trashed !== undefined)) return no('Only the story\'s owner can do that.');
    if (s.trashedAt && x.trashed !== false) return x.trashed ? { kind: 'ok', story: listed(s) } : no('This story is in the trash. Put it back first.');
    if (x.trashed && !s.trashedAt) {
        if (p.turns.running(storyId)) return no('A reply is being written. Wait for it or stop it first.');
        if (p.history.branches(storyId).some(b => p.jobs.recent(b.id, [SKIP], 20).some(x => underway(x.job)))) return no('Time is being skipped in this story. Stop that first.');
    }
    const now = ctx.now.toISOString();
    p.stories.change(storyId, ctx.accountId, {
        ...(x.title !== undefined ? { title: x.title } : {}), ...(x.pinned !== undefined ? { pinned: x.pinned } : {}),
        ...(x.archived !== undefined ? { archivedAt: x.archived ? s.archivedAt ?? now : null } : {}), ...(x.trashed !== undefined ? { trashedAt: x.trashed ? now : null } : {}),
    });
    return { kind: 'ok', story: listed(find(ctx, p, storyId)!) };
}

/** For good: the story and everything in it. Only from the trash, and only with its title written out. What it told a shared world stays there. */
export function deleteStory(ctx: Context, p: Ports, storyId: string, title: string): { kind: 'ok' } | { kind: 'not-found' } | { kind: 'refused'; reason: string } {
    const s = find(ctx, p, storyId);
    if (!s) return { kind: 'not-found' };
    if (s.role !== 'owner') return { kind: 'refused', reason: 'Only the story\'s owner can do that.' };
    if (!s.trashedAt) return { kind: 'refused', reason: 'Only a story in the trash can be deleted.' };
    if (title.trim() !== s.title.trim()) return { kind: 'refused', reason: 'That is not its title. Nothing was deleted.' };
    p.stories.purge(storyId);
    return { kind: 'ok' };
}
