// A branch's state at a sequence: cold, from a checkpoint, through a fork. Shared by the use cases and the worker.
import { REDUCER_VERSION, canContinue, replay, type State } from '@cn2/core';
import { CATALOG } from '@cn2/modules';
import type { Ports } from './ports.ts';

// A frozen tip has object identity only within one immutable storage prefix.
const heads = new WeakMap<Ports['history'], { branch: string; seq: number; byTip: WeakMap<object, State> }>();

export const CHECKPOINT_EVERY = 50;

/** The branch's state at `seq` (default its head): from the newest valid checkpoint that later history does not reach behind, else from the start. */
export function stateAt(p: Ports, branchId: string, seq?: number, mode: 'auto' | 'cold' = 'auto'): State {
    const b = p.history.branch(branchId);
    if (!b) throw new Error('unknown branch');
    const target = seq ?? b.head;
    if (mode === 'cold') return replay(CATALOG, p.history.coldEvents?.(branchId, target) ?? p.history.events(branchId, target));
    const events = p.history.events(branchId, target);
    const tip = events.at(-1);
    const finish = (state: State) => {
        if (tip && Object.isFrozen(tip) && target === b.head) heads.set(p.history, { branch: branchId, seq: state.seq, byTip: new WeakMap([[tip, state]]) });
        return state;
    };
    const last = heads.get(p.history);
    const prefix = last && last.branch === branchId ? events[last.seq - 1] : undefined;
    const prior = prefix && last?.byTip.get(prefix);
    if (prior) {
        const tail = events.slice(prior.seq);
        if (!tail.length) return prior;
        if (canContinue(prior.seq, tail)) return finish(replay(CATALOG, tail, prior));
    }
    let at = target;
    for (;;) {
        const cp = p.history.snapshotAtOrBefore(branchId, at, REDUCER_VERSION);
        if (!cp) return finish(replay(CATALOG, events));
        if (canContinue(cp.seq, events.filter(e => e.seq > cp.seq))) return finish(replay(CATALOG, events, cp));
        if (cp.seq === 0) return finish(replay(CATALOG, events));
        at = cp.seq - 1;
    }
}
