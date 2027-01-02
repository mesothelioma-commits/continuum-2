import { z } from 'zod';

// Optional resource declarations are local administrator settings. They never travel to a provider.
const label = z.string().regex(/^[a-z0-9][a-z0-9-]{0,39}$/);
const memory = z.number().int().min(0).max(16_777_216);
const threads = z.number().int().min(1).max(4096);

export const Runtime = z.strictObject({
    host: label, device: label, slots: z.number().int().min(1).max(128),
    ramMiB: memory.min(1), vramMiB: memory, threads,
    weightRamMiB: memory, weightVramMiB: memory,
    slotRamMiB: memory, slotVramMiB: memory, slotThreads: threads,
}).refine(r => r.slotThreads <= r.threads &&
    r.weightRamMiB + r.slotRamMiB <= r.ramMiB &&
    r.weightVramMiB + r.slotVramMiB <= r.vramMiB &&
    (r.device === 'cpu' ? r.vramMiB === 0 : r.vramMiB > 0 && r.weightVramMiB + r.slotVramMiB > 0) &&
    r.weightRamMiB + r.weightVramMiB > 0 && r.slotRamMiB + r.slotVramMiB > 0,
    'Use CPU with zero VRAM or a GPU with a VRAM allocation. Allow room for the weights and one active request.');
export type RuntimeContract = z.infer<typeof Runtime>;

/** Example values for the opt-in form. Never applied to existing connections. */
export const RUNTIME_DEFAULTS: RuntimeContract = {
    host: 'local', device: 'cpu', slots: 1, ramMiB: 8192, vramMiB: 0, threads: 4,
    weightRamMiB: 4096, weightVramMiB: 0, slotRamMiB: 2048, slotVramMiB: 0, slotThreads: 4,
};

const count = z.number().int().min(0);
export const RuntimeStatus = z.object({
    connection: label, active: count, queued: count, oldestMs: count, waitMs: count.nullable(),
    completed: count, failed: count, health: z.enum(['unknown', 'healthy', 'degraded']),
});
export type RuntimeStatus = z.infer<typeof RuntimeStatus>;
