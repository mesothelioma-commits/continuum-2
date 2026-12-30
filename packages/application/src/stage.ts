// Proposals become changes here and nowhere else (P08.3). Each one read from a reply is planned in order on a copy of
// the state, with a model's permissions; one the story refuses is held for a person with the story's own reason, and
// whatever depended on it is refused in its turn. Then the engine's own passes run, as after every turn. The copy is
// thrown away: only the events go into the commit, with the text they came from.
import { plan, runtime, type ModuleEvent, type Operation, type Role, type State, type World } from '@cn2/core';
import { CATALOG, autopilotPlan, autopilotScene, billsDue, crewNote, leastPlan, sceneFrame } from '@cn2/modules';
import type { Candidate, Finding } from './director.ts';

export type Staged = Readonly<{ ops: Operation[]; events: ModuleEvent[]; world: World }>;
type NewId = () => string;

/** Operations on a copy, all or none: what they change, or why not. */
export function tryOps(bundle: State['bundle'], world: World, ops: readonly Operation[], role: Role, newId: NewId): Staged | { why: string; code: string } {
    const r = plan(CATALOG, bundle, world, { ops: [...ops], role, actorId: null, newId });
    return r.ok ? { ops: [...r.ops], events: [...r.events], world: r.world } : { code: r.errors[0]?.code ?? 'invalid', why: r.errors.map(e => e.message).join('; ') };
}

export function stage(state: Pick<State, 'bundle' | 'world'>, candidates: readonly Candidate[], newId: NewId): Staged & { refused: Finding[] } {
    const ops: Operation[] = [], events: ModuleEvent[] = [], refused: Finding[] = [];
    let world = state.world;
    for (const c of candidates) {
        const r = tryOps(state.bundle, world, [c.op], 'model', newId);
        if ('why' in r) { refused.push({ kind: 'held', validationCode: r.code, why: `The story refused this: ${r.why}`, quote: c.quote, ops: [c.op], cites: [] }); continue; }
        ops.push(...r.ops); events.push(...r.events); world = r.world;
    }
    return { ops, events, world, refused };
}

/** What a page cannot do without while time is skipped (`leastPlan`), each by itself, so one that is refused stops no other. */
export function keepPages(bundle: State['bundle'], from: World, newId: NewId): Staged {
    const ops: Operation[] = [], events: ModuleEvent[] = [];
    let world = from;
    if (!runtime(CATALOG, bundle).active.has('media')) return { ops, events, world };
    // Twice: what was accepted long enough ago is sent in the same step.
    for (let pass = 0; pass < 2; pass++) for (const x of leastPlan(autopilotScene(world, sceneFrame(CATALOG, bundle, world)))) {
        const r = tryOps(bundle, world, x.ops, 'system', newId);
        if (!('why' in r)) { ops.push(...r.ops); events.push(...r.events); world = r.world; }
    }
    return { ops, events, world };
}

/**
 * What the engine does after every turn: the campaign's rules, what is now seen and known, cameras, chance meetings,
 * and the fan page's autopilot. `before`: the state the reply was written from, for what the reply was told.
 */
export function afterTurn(bundle: State['bundle'], from: World, newId: NewId, before: World = from): Staged {
    const ops: Operation[] = [], events: ModuleEvent[] = [], active = runtime(CATALOG, bundle).active;
    let world = from;
    const run = (kind: string, payload: unknown) => runAll([{ kind, schema: 1, payload }]);
    const runAll = (list: readonly Operation[]): ModuleEvent[] | string => {
        const r = tryOps(bundle, world, list, 'system', newId);
        if ('why' in r) return r.why;
        // A pass that found nothing to do is not worth a line in the history.
        if (r.events.length) { ops.push(...r.ops); events.push(...r.events); world = r.world; }
        return r.events;
    };
    if (active.has('rules')) {
        const rules = () => (world['rules'] as { rules: Array<{ id: string; enabled?: boolean }> }).rules.filter(r => r.enabled !== false);
        const failed = new Set<string>();
        for (let pass = 0, fired = true; fired && pass < 4; pass++) {
            fired = false;
            for (const r of rules()) {
                if (failed.has(r.id)) continue;
                const out = run('rules.run', { rule: r.id });
                if (typeof out === 'string') { failed.add(r.id); run('rules.failed', { rule: r.id, errors: [out.slice(0, 300)] }); }
                else if (out.some(e => e.type === 'rules.checked' && (e.data as { fired: unknown[] }).fired.length)) fired = true;
            }
        }
    }
    for (const [module, kind] of [['senses', 'senses.look'], ['media', 'media.cameras'], ['encounter', 'encounter.pass']] as const) if (active.has(module)) run(kind, {});
    if (active.has('media')) {
        const at = (w: World) => autopilotScene(w, sceneFrame(CATALOG, bundle, w)), then = sceneFrame(CATALOG, bundle, before), set = (payload: object) => run('media.autopilot', payload);
        // The reply was told today's news of the page: once a day.
        if (crewNote(before['media'], then.now, then.names, then.present)) set({ mentioned: true });
        const { go, add, drop } = autopilotPlan(at(world));
        if (drop.length) set({ drop });
        // Each item by itself, so one that no longer fits does not stop the rest; it is off the list either way.
        for (const x of go) { const ok = typeof runAll(x.ops) !== 'string'; set({ drop: x.id, ...(ok ? { log: x.did ?? x.text, ...(x.tally ? { tally: x.tally } : {}) } : {}) }); }
        if (add.length) set({ queue: add });
        for (const b of billsDue(at(world))) if (typeof runAll(b.ops) !== 'string') set({ log: b.did, tally: b.tally });
    }
    return { ops, events, world };
}
