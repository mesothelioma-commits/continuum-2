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
/** How long the trash keeps a story, as its owner chose; null: until they delete it. */
function keptFor(p: Ports, accountId: string): { days: number; since: string } | null {
    const x = p.preferences.get(accountId)?.chosen ?? {}, days = x['trashDays'], since = x['trashSince'];
    return typeof days === 'number' && days >= 1 && typeof since === 'string' ? { days, since } : null;
}
const goesAt = (s: ListedStory, k: { days: number; since: string }) => new Date(Date.parse(s.trashedAt! > k.since ? s.trashedAt! : k.since) + k.days * 86_400_000).toISOString();
const inTrash = (p: Ports, s: ListedStory, k: ReturnType<typeof keptFor>): TrashedStory => ({ ...(p.library.instance(s.id)?{campaign:true}:{}),id: s.id, title: s.title, trashedAt: s.trashedAt!, ...p.stories.size(s.id), world: worldOf(p, s.id), goes: k && goesAt(s, k) });
/** The shared world a branch of it is in, by name. */
const worldOf = (p: Ports, storyId: string) => { for (const b of p.history.branches(storyId)) { const m = p.worlds.member(b.id); if (m) return p.worlds.get(m.worldId)?.name ?? null; } return null; };

/** The stories last played first. `resume`: where the newest that is not put away was left, as far as its character knows. */
export function readHome(ctx: Context, p: Ports): StoryList {
    const all = p.stories.listFor(ctx.accountId), here = all.filter(s => !s.trashedAt), last = here.find(s => !s.archivedAt), k = keptFor(p, ctx.accountId);
    return {
        stories: here.map(s=>{
            const run=s.role==='owner'?p.library.instance(s.id):null;
            return {...listed(s),...(run?{campaign:{id:run.id,version:run.version,test:run.test,legacy:run.legacy}}:{})};
        }), trash: all.filter(s => s.trashedAt && s.role === 'owner').map(s => inTrash(p, s, k)),
        resume: last ? resumeOf(ctx, p, last) : null, trashDays: k?.days ?? null,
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

/** Delete what has been in the trash for as long as its owner chose. Nobody who chose nothing loses anything, nor does a closed account. */
export function emptyTrash(p: Ports): number {
    let n = 0;
    for (const accountId of p.preferences.having('trashDays')) {
        const k = keptFor(p, accountId), a = p.accounts.byId(accountId);
        if (!k || !a || a.disabled) continue;
        for (const s of p.stories.listFor(accountId)) if (s.trashedAt && s.role === 'owner' && goesAt(s, k) <= p.clock.now().toISOString()) { p.stories.purge(s.id); n++; }
    }
    return n;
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
