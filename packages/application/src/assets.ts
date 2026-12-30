import type { Picture } from '@cn2/contracts';
import type { Context } from '@cn2/core';
import type { Ports } from './ports.ts';
import type { AssetRecord } from './ports.ts';
import { memberView } from '@cn2/modules';
import { stateAt } from './state.ts';
import { headOf } from './change.ts';
import { readPartyFeed } from './party.ts';

export function ownerScope(ctx: Context, p: Ports, story: string) {
    const who = p.accounts.byId(ctx.accountId);
    const member = p.stories.listFor(ctx.accountId,story)[0];
    if (!who || who.disabled || who.authEpoch !== ctx.authEpoch || member?.role !== 'owner' || member.trashedAt) return null;
    return p.history.currentBranch(story).id;
}

/** Deliberately narrow. No raw state, hidden people, dialogue, private traits or destinations. */
export function pictureScene(ctx: Context, p: Ports, story: string) {
    if (!ownerScope(ctx,p,story)) return null;
    const branch = p.history.currentBranch(story);
    const s = memberView(stateAt(p,branch.id),true).scene;
    return { head: headOf(branch), branch: branch.id, scene: s ? [s.place?.name, s.light, s.weather, ...s.people.map(x => x.name)].filter(Boolean).join(', ') : '' };
}

export function pictureFor(ctx: Context, p: Ports, story: string, id: string) {
    const branch = ownerScope(ctx,p,story), x = p.assets.get(id);
    return branch && x?.branch === branch && x.story === story && x.owner === ctx.accountId ? x : null;
}
export function shownPicture(x: AssetRecord): Picture {
    const { id, caption, hash, at, source, head, status, seed, note } = x;
    return { labels: x.labels ?? [], purpose: x.purpose ?? 'reference', revision: x.revision ?? 0, archived: !!x.archived,
        family: x.family ?? x.id, version: x.version ?? 1, selected: x.selected ?? true, id, caption, hash, at, source, head, status, ...(seed === undefined ? {} : { seed }), note };
}

/** Recipient binding comes from the currently authorized transcript, never client-supplied text. */
export function relayMessage(ctx: Context, p: Ports, story: string, id: string, cursor: number, asSeat: boolean) {
    const account = p.accounts.byId(ctx.accountId);
    const owner = p.stories.get(story)?.ownerId;
    if (account?.authEpoch !== ctx.authEpoch || !owner || p.stories.listFor(owner,story)[0]?.trashedAt !== null) return null;
    const row = readPartyFeed(ctx,p,story,cursor-1,asSeat)?.deliveries.find(x => x.id === id && x.cursor === cursor);
    if (!row || !!row.seatId !== asSeat) return null;
    return { id, story, owner: ctx.accountId, seat: row.seatId, shared: row.shared, personal: row.seatId ? row.personal : null };
}
