// Reading a world's log (P09.3): what stands at a revision, and who holds each scarce thing. Both depend on the rows
// alone, so any story reading the same revision gets the same answer, now or later.
import type { ModuleEvent } from '@cn2/core';
import type { Ports, WorldEntry } from './ports.ts';

/** The rows another row takes back or replaces. */
export const takenBack = (log: readonly WorldEntry[]) => new Set(log.flatMap(e => (e.previous === null ? [] : [e.previous])));
/** The facts that stand at the end of this stretch of the log. */
export function standing(log: readonly WorldEntry[]): WorldEntry[] {
    const gone = takenBack(log);
    return log.filter(e => e.kind === 'fact' && !gone.has(e.rev));
}
export type Holder = Readonly<{ resource: string; what: string; storyId: string; writer: string | null; rev: number }>;
export type Claim = { resource: string; what?: string; release?: boolean };
export const claimOf = (e: Pick<WorldEntry, 'op'>) => (e.op?.kind === 'city.claim' ? e.op.payload as Claim : null);
/** Who holds each scarce thing: the log read in order, so every reader of a revision gets the same answer. */
export function holders(log: readonly WorldEntry[]): Map<string, Holder> {
    const held = new Map<string, WorldEntry[]>(), letGo = new Map<number, WorldEntry[]>(), byRev = new Map(log.map(e => [e.rev, e]));
    const take = (e: WorldEntry) => {
        const c = claimOf(e);
        if (!c || e.conflict !== null) return;
        const k = c.resource.toLowerCase(), now = held.get(k) ?? [];
        if (c.release) { if (now[0]?.storyId === e.storyId) { letGo.set(e.rev, now); held.set(k, []); } } else if (!now.length || now[0]!.storyId === e.storyId) held.set(k, [...now, e]);
    };
    for (const e of log) {
        const back = e.previous === null ? undefined : byRev.get(e.previous), c = back && claimOf(back);
        if (back && c) {
            const k = c.resource.toLowerCase(), now = held.get(k) ?? [];
            // A release taken back gives the thing back only if nobody has claimed it since.
            if (c.release) { const was = letGo.get(back.rev); if (was && !now.length) held.set(k, was); } else held.set(k, now.filter(x => x.rev !== back.rev));
        }
        take(e);
    }
    return new Map([...held].flatMap(([k, l]) => (l.length ? [[k, { resource: claimOf(l[0]!)!.resource, what: claimOf(l[0]!)!.what ?? '', storyId: l[0]!.storyId, writer: l[0]!.writer, rev: l[0]!.rev }] as const] : [])));
}

/** A claim on something another story of the world holds, found before it is made. */
export function heldElsewhere(p: Ports, branchId: string, events: readonly ModuleEvent[]): string | null {
    const claims = events.flatMap(e => { const d = e.data as { claim?: { resource: string; owner: string } | null }; return e.type === 'city.claimed' && d.claim?.owner === 'self' ? [d.claim.resource] : []; });
    const m = claims.length ? p.worlds.member(branchId) : null;
    if (m?.mode !== 'shared') return null;
    const now = holders(p.worlds.log(m.worldId));
    for (const r of claims) { const h = now.get(r.toLowerCase()); if (h && h.storyId !== m.storyId) return `"${r}" is already claimed in this world by ${h.writer ?? 'another story'}`; }
    return null;
}
