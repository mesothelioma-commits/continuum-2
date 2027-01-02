// Resource accounting shared by the settings validator and the inference queue. A runtime is
// an operator-declared service. We cannot rely on it unloading a particular model on demand.
import { Runtime, type RuntimeContract } from '@cn2/contracts';
type Assignment = { purpose:string; connectionId:string; model:string|null };
type Connection = { enabled:boolean; id:string; model:string; runtime?:RuntimeContract|undefined };

export type RuntimeSlot = Readonly<{ id: string; model: string; runtime: RuntimeContract }>;

/** Reserve each enabled connection's default model and any separately assigned models, even
 * at idle. Distinct connections may represent distinct copies on the same host or GPU. */
export function residentModels(connections: readonly Connection[], assignments: readonly Assignment[]): RuntimeSlot[] {
    const models: RuntimeSlot[] = [];
    for (const c of connections) if (c.enabled && c.runtime) {
        const names = new Set([c.model]);
        for (const a of assignments) if (a.connectionId === c.id && a.model) names.add(a.model);
        for (const model of names) models.push({ id:c.id, model, runtime:c.runtime });
    }
    return models;
}

/** Tightest declared budget wins. Keep old reservations through reconfiguration while the
 * original calls drain. CPU threads and RAM are host-wide, VRAM is specific to each device. */
export function runtimeFits(next: RuntimeSlot, residents: readonly RuntimeSlot[], active: readonly RuntimeSlot[]): boolean {
    const r = next.runtime;
    let ram = r.ramMiB, vram = r.vramMiB, threads = r.threads, slots = r.slots;
    let usedRam = r.slotRamMiB, usedVram = r.slotVramMiB, usedThreads = r.slotThreads, usedSlots = 1;
    const copies = new Set<string>();
    const account = ({id,model,runtime:x}: RuntimeSlot, running: boolean) => {
        if (running && id === next.id) {
            usedSlots++;
            slots = Math.min(slots, x.slots);
        }
        if (x.host !== r.host) return;
        ram = Math.min(ram, x.ramMiB);
        threads = Math.min(threads, x.threads);
        if (x.device === r.device) vram = Math.min(vram, x.vramMiB);
        const copy = JSON.stringify([id,model,x.device,x.weightRamMiB,x.weightVramMiB]);
        if (!copies.has(copy)) {
            usedRam += x.weightRamMiB;
            if (x.device === r.device) usedVram += x.weightVramMiB;
            copies.add(copy);
        }
        if (running) {
            usedRam += x.slotRamMiB;
            usedThreads += x.slotThreads;
            if (x.device === r.device) usedVram += x.slotVramMiB;
        }
    };
    for (const x of residents) account(x,false);
    for (const x of active) account(x,true);
    account(next,false);
    return usedSlots <= slots && usedRam <= ram && usedVram <= vram && usedThreads <= threads;
}

export function runtimeBudgetProblem(connections: readonly Connection[], assignments: readonly Assignment[]): string | null {
    for (const c of connections) if (c.runtime && !Runtime.safeParse(c.runtime).success)
        return 'Check the runtime budget and allow room for the model and one active request.';
    const residents = residentModels(connections,assignments);
    for (const slot of residents) if (!runtimeFits(slot,residents,[]))
        return 'The host needs enough RAM, VRAM and threads for all resident models and one request on each connection in turn. Check shared budgets and model overrides.';
    return null;
}
