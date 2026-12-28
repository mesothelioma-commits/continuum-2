// What a story keeps of something taken out or corrected by hand (P07.1): fingerprints of its words (words.ts
// wordPrints), why and when; never the words. The same words cannot then come back from the story model or the engine:
// only the player can bring them back, which clears the fingerprint. Not a module: knowledge and memory use it.
import { z } from 'zod';
import type { CommandDef, ModuleEvent, PlanCtx, PlanOutcome, Refusal, Role } from '@cn2/core';
import { no } from './shared.ts';
import { STAMP } from './when.ts';
import { wordPrints } from './words.ts';

/** At most this many fingerprints are kept; past it the oldest goes. */
export const MAX_GONE = 1000;
const PRINT = z.string().regex(/^[0-9a-f]{16}$/);
export const Gone = z.strictObject({ w: PRINT, s: PRINT.optional(), why: z.enum(['forgotten', 'corrected']), at: z.string().regex(STAMP) });
export type Gone = z.infer<typeof Gone>;
export const Prints = z.strictObject({ w: PRINT, s: PRINT.optional() });
export type Prints = z.infer<typeof Prints>;
/** Who may bring forgotten words back: only a person, never the story model or the engine. */
export const MAY_RESTORE: readonly Role[] = ['owner', 'player'];

const hits = (g: Prints, p: Prints) => g.w === p.w || (!!p.s && g.s === p.s);
export function goneMatch(list: readonly Gone[], text: string): Gone | null {
    const p = wordPrints(text);
    return list.find(g => hits(g, p)) ?? null;
}
export const addGone = (list: readonly Gone[], g: Gone): Gone[] => [...list.filter(x => !hits(x, g)), g].slice(-MAX_GONE);
export const dropGone = (list: readonly Gone[], p: Prints): Gone[] => list.filter(g => !hits(g, p));
export const goneEvent = (prefix: string, text: string, why: Gone['why'], at: string): ModuleEvent => ({ type: `${prefix}.gone`, data: { ...wordPrints(text), why, at } });
export const restoredEvent = (prefix: string, text: string): ModuleEvent => ({ type: `${prefix}.restored`, data: wordPrints(text) });
export const goneRefusal = (field: string, g: Gone): { refuse: Refusal } =>
    no(field, `those words were ${g.why} by hand (${g.at.replace('T', ' ')}); only the player can bring them back`);

export type Change = Readonly<{ before: string | null; after: string | null }>;
/**
 * Wrap a command so what it takes out or corrects leaves fingerprints, and what it would bring back is refused unless a
 * person brings it back. `changes` reads, from the command's own events, which texts went and which came.
 */
export function guarded<S extends { forgotten: Gone[] }>(
    prefix: string, cmd: CommandDef<any>, field: string, correctsByHand: boolean, nowOf: (c: PlanCtx<S>) => string,
    changes: (c: PlanCtx<S>, ev: ModuleEvent) => Change | null,
): CommandDef<S> {
    return {
        ...cmd,
        plan: (c: PlanCtx<S>, payload: unknown): PlanOutcome => {
            const out = cmd.plan(c, payload);
            if ('refuse' in out) return out;
            const extra: ModuleEvent[] = [], at = nowOf(c);
            for (const ev of out.events ?? []) {
                const ch = changes(c, ev);
                if (!ch || ch.before === ch.after) continue;
                if (ch.after !== null) {
                    const g = goneMatch(c.state.forgotten, ch.after);
                    if (g) { if (!MAY_RESTORE.includes(c.role)) return goneRefusal(field, g); extra.push(restoredEvent(prefix, ch.after)); }
                }
                if (ch.before !== null && (ch.after === null || correctsByHand)) extra.push(goneEvent(prefix, ch.before, ch.after === null ? 'forgotten' : 'corrected', at));
            }
            return extra.length ? { ...out, events: [...(out.events ?? []), ...extra] } : out;
        },
    };
}
