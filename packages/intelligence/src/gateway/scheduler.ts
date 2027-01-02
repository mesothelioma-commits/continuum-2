import { residentModels, runtimeFits, type Lane, type ModelStore, type RuntimeSlot } from '@cn2/application';
import type { RuntimeStatus } from '@cn2/contracts';

// One queue per server gateway. Only resource declarations and counters are retained here.
const MAX_WAITING = 128;
const AGE_MS = 10_000;
export type RuntimeLease = { queueMs:number; release(outcome?:'healthy'|'degraded'):void };
type Admission = RuntimeLease | 'aborted' | 'busy' | 'impossible';
type Waiting = { slot:RuntimeSlot; lane:Lane; at:number; finish(result:Admission):void };
type Counters = Pick<RuntimeStatus, 'completed' | 'failed' | 'health' | 'waitMs'>;

export function runtimeQueue(store: Pick<ModelStore,'connections'|'assignments'>, now:()=>number) {
    const active = new Set<RuntimeSlot>();
    const waiting = new Set<Waiting>();
    const counts = new Map<string,Counters>();

    function drain() {
        if (!waiting.size) return;
        const t = now(), residents = residentModels(store.connections(),store.assignments());
        // Stable sort retains arrival order within each priority. Once an older job is
        // blocked, let its host drain so that small requests cannot starve a larger one.
        const rank = (item:Waiting) => item.lane === 'background' && t - item.at < AGE_MS ? 1 : 0;
        const blocked = new Set<string>();
        for (const item of [...waiting].sort((a,b)=>rank(a)-rank(b))) {
            const {slot,finish} = item;
            const {id,runtime} = slot;
            if (blocked.has(runtime.host)) continue;
            if (!runtimeFits(slot,residents,[])) { finish('impossible'); continue; }
            if (!runtimeFits(slot,residents,[...active])) {
                if (t - item.at >= AGE_MS) blocked.add(runtime.host);
                continue;
            }
            active.add(slot);
            const stats: Counters = counts.get(id) ?? {completed:0,failed:0,health:'unknown',waitMs:null};
            stats.waitMs = Math.max(0,t - item.at);
            counts.set(id,stats);
            finish({
                queueMs: stats.waitMs,
                release(outcome) {
                    if (!active.delete(slot)) return;
                    if (outcome) {
                        stats.health = outcome;
                        if (outcome === 'healthy') stats.completed++;
                        else stats.failed++;
                    }
                    drain();
                },
            });
        }
    }

    function enter(slot:RuntimeSlot, lane:Lane, signal:AbortSignal): Promise<Admission> {
        if (signal.aborted) return Promise.resolve('aborted');
        if (waiting.size >= MAX_WAITING) return Promise.resolve('busy');
        return new Promise(resolve => {
            const cancel = () => { item.finish('aborted'); drain(); };
            const item:Waiting = {
                slot:{...slot}, lane, at:now(),
                finish(result) {
                    signal.removeEventListener('abort',cancel);
                    waiting.delete(item);
                    resolve(result);
                },
            };
            waiting.add(item);
            signal.addEventListener('abort',cancel,{once:true});
            drain();
        });
    }

    function status(): RuntimeStatus[] {
        const t = now();
        const ids = new Set(store.connections().filter(c=>c.runtime).map(c=>c.id));
        for (const id of counts.keys()) if (!ids.has(id)) counts.delete(id);
        return [...ids].map(connection => {
            const queued = [...waiting].filter(item=>item.slot.id===connection);
            return {
                connection, active:[...active].filter(slot=>slot.id===connection).length,
                queued:queued.length, oldestMs:queued.length ? Math.max(0,t-queued[0]!.at) : 0,
                ...(counts.get(connection) ?? {completed:0,failed:0,health:'unknown',waitMs:null}),
            };
        });
    }
    return {enter,status};
}
