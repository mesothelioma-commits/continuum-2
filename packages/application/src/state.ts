// A branch's state at a sequence: cold, from a checkpoint, through a fork. Shared by the use cases and the worker.
import { REDUCER_VERSION, canContinue, replay, type State } from '@cn2/core';
import { CATALOG } from '@cn2/modules';
import type { Ports } from './ports.ts';

export const CHECKPOINT_EVERY = 50;

/** The branch's state at `seq` (default its head): from the newest valid checkpoint that later history does not reach behind, else from the start. */
export function stateAt(p: Ports, branchId: string, seq?: number, mode: 'auto' | 'cold' = 'auto'): State {
    const b = p.history.branch(branchId);
    if (!b) throw new Error('unknown branch');
    const target = seq ?? b.head;
    const events = p.history.events(branchId, target);
    if (mode === 'cold') return replay(CATALOG, events);
    let at = target;
    for (;;) {
        const cp = p.history.snapshotAtOrBefore(branchId, at, REDUCER_VERSION);
        if (!cp) return replay(CATALOG, events);
        if (canContinue(cp.seq, events.filter(e => e.seq > cp.seq))) return replay(CATALOG, events, cp);
        if (cp.seq === 0) return replay(CATALOG, events);
        at = cp.seq - 1;
    }
}
