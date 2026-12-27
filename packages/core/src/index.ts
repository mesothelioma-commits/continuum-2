// The pure engine. Everything a unit of work may know arrives in its Context (docs/ARCHITECTURE.md, "Runtime
// boundaries"): no ambient host, active chat, clock, randomness or global transaction. tools/check-boundaries.mjs and
// .dependency-cruiser.cjs keep it that way.
import type { Id } from '@cn2/contracts';

export type Context = Readonly<{
    accountId: Id;
    worldId: Id | null;
    campaignId: Id | null;
    branchId: Id | null;
    actorId: Id | null;
    principal: Readonly<{ kind: 'account' | 'worker' | 'adapter'; id: Id }>;
    authEpoch: number;
    baseRevision: string | null;
    now: Date;
    traceId: string;
    signal: AbortSignal;
}>;

/** A context for narrower work: the same principal and trace, with a branch and revision fixed. */
export function narrow(ctx: Context, scope: Partial<Pick<Context, 'worldId' | 'campaignId' | 'branchId' | 'actorId' | 'baseRevision'>>): Context {
    return Object.freeze({ ...ctx, ...scope });
}
export * from './history.ts';
export * from './modules.ts';
export * from './semver.ts';
