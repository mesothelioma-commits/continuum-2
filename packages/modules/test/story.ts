// A small story for the living-world tests: every module at its newest version, and a few ways to act and ask.
import { changeBundle, emptyState, plan, runtime, type Bundle, type Catalog, type ModuleEvent, type Operation, type Role, type World } from '@cn2/core';
import { CATALOG } from '../src/index.ts';

export const op = (kind: string, payload: unknown = {}, schema = 1): Operation => ({ kind, schema, payload });
export const newest = (cat: Catalog): Bundle => [...new Set(cat.modules.map(m => m.id))].map(id => ({ id, version: cat.versions(id).at(-1)! }));
export class W {
    cat: Catalog; bundle: Bundle; world: World; n = 0; events: ModuleEvent[] = [];
    constructor(cat = CATALOG) { this.cat = cat; this.bundle = newest(cat); this.world = changeBundle(cat, emptyState(cat).world, {}, cat.base, this.bundle).world; }
    try(ops: Operation[], role: Role = 'owner') { const r = plan(this.cat, this.bundle, this.world, { ops, role, actorId: null, newId: () => `x${++this.n}` }); if (r.ok) { this.world = r.world; this.events.push(...r.events); } return r; }
    do(...ops: Operation[]) { for (const o of ops) { const r = this.try([o]); if (!r.ok) throw new Error(`${o.kind}: ${r.errors.map(e => e.message).join('; ')}`); } return this; }
    sys(...ops: Operation[]) { for (const o of ops) { const r = this.try([o], 'system'); if (!r.ok) throw new Error(`${o.kind}: ${r.errors.map(e => e.message).join('; ')}`); } return this; }
    ask<T>(m: string, s: string, ...a: unknown[]): T { return runtime(this.cat, this.bundle).active.get(m)!.def.selectors[s]!(this.world[m], ...a) as T; }
    due() { return this.events.filter(e => e.type === 'queue.due').map(e => { const d = e.data as { key: string; at: string }; return `${d.key} ${d.at.slice(5, 16)}`; }); }
    id(name: string) { return [...this.ask<Array<{ id: string; name: string }>>('actor', 'all'), ...this.ask<Array<{ id: string; name: string }>>('resident', 'all')].find(x => x.name === name)!.id; }
}
export const past = (minutes: number) => op('clock.advance', { minutes });
export const inSteps = (total: number, step: number) => Array.from({ length: Math.ceil(total / step) }, (_, i) => past(Math.min(step, total - i * step)));
export const DAY = 1440;
