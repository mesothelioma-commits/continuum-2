// Test factories, fake clocks and ids. Never imported by production code (.dependency-cruiser.cjs).
import type { Clock, Context, Ids } from '@cn2/application';

export function fakeClock(start = '2026-01-01T09:00:00.000Z'): Clock & { advance(ms: number): void } {
    let t = Date.parse(start);
    return { now: () => new Date(t), advance: ms => { t += ms; } };
}

/** Deterministic version-4-shaped ids: 00000000-0000-4000-8000-000000000001, ...2, ... */
export function seqIds(): Ids {
    let n = 0;
    return { next: () => `00000000-0000-4000-8000-${(++n).toString(16).padStart(12, '0')}` };
}

/** A request context for use-case tests: one signed-in account, at the clock's time. */
export function testContext(accountId: string, clock: Clock): Context {
    return Object.freeze({
        accountId, worldId: null, campaignId: null, branchId: null, actorId: null,
        principal: Object.freeze({ kind: 'account' as const, id: accountId }), authEpoch: 1, baseRevision: null,
        now: clock.now(), traceId: 'test', signal: new AbortController().signal,
    });
}
