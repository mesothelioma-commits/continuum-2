// Test factories, fake clocks and ids. Never imported by production code (.dependency-cruiser.cjs).
import type { Clock, Ids } from '@cn2/application';

export function fakeClock(start = '2026-01-01T09:00:00.000Z'): Clock & { advance(ms: number): void } {
    let t = Date.parse(start);
    return { now: () => new Date(t), advance: ms => { t += ms; } };
}

/** Deterministic version-4-shaped ids: 00000000-0000-4000-8000-000000000001, ...2, ... */
export function seqIds(): Ids {
    let n = 0;
    return { next: () => `00000000-0000-4000-8000-${(++n).toString(16).padStart(12, '0')}` };
}
