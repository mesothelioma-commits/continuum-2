// A story's history for the P07 tests: operations planned at the head as a given role, appended as events; undo,
// correction and fork as the app records them. Made-up people and places only.
import { CATALOG } from '@cn2/modules';
import { emptyState, plan, replay, type Bundle, type HistoryEvent, type Operation, type Problem, type Role, type State } from '@cn2/core';

export const P07_BUNDLE: Bundle = [
    { id: 'actor', version: '1.1.0' }, { id: 'clock', version: '2.0.0' }, { id: 'place', version: '1.2.1' }, { id: 'item', version: '2.1.0' },
    { id: 'posture', version: '1.1.0' }, { id: 'scene', version: '1.0.0' }, { id: 'clothing', version: '1.1.0' }, { id: 'person', version: '1.0.0' },
    { id: 'environment', version: '1.0.0' }, { id: 'knowledge', version: '1.1.0' }, { id: 'memory', version: '1.1.0' }, { id: 'schedule', version: '1.0.0' },
    { id: 'physique', version: '1.0.0' }, { id: 'touch', version: '1.0.0' }, { id: 'meter', version: '1.1.0' },
];
/** place.create takes payload schema 2 from place 1.2.0 on. */
export const op = (kind: string, payload: unknown): Operation => ({ kind, schema: kind === 'place.create' ? 2 : 1, payload });

export class Story {
    events: HistoryEvent[] = [];
    state: State = emptyState(CATALOG);
    private n = 0;
    readonly name: string;
    constructor(name = 's', bundle: Bundle = P07_BUNDLE) { this.name = name; this.push({ type: 'modules.changed', action: 'set', bundle: bundle.map(b => ({ ...b })) }); }
    get head() { return this.state.seq; }
    private push(body: HistoryEvent['body']): number {
        const e: HistoryEvent = { seq: this.state.seq + 1, id: `${this.name}-e${this.state.seq + 1}`, body };
        this.events.push(e);
        this.state = body.type === 'event.undone' || body.type === 'event.corrected' ? replay(CATALOG, this.events) : replay(CATALOG, [e], this.state);
        return e.seq;
    }
    /** Plan and record; returns the event's seq, or the refusal. */
    try(ops: Operation[], role: Role = 'owner'): { seq: number } | { errors: readonly Problem[] } {
        const r = plan(CATALOG, this.state.bundle, this.state.world, { ops, role, actorId: null, newId: () => `${this.name}${++this.n}` });
        if (!r.ok) return { errors: r.errors };
        return { seq: this.push({ type: 'module', ops: [...r.ops], events: [...r.events] }) };
    }
    do(ops: Operation[], role: Role = 'owner'): number {
        const r = this.try(ops, role);
        if ('errors' in r) throw new Error(`refused: ${r.errors.map(x => x.message).join('; ')}`);
        return r.seq;
    }
    undo(seq: number) { return this.push({ type: 'event.undone', seq }); }
    /** Replace an earlier event with these operations, planned on the state before it. */
    correct(seq: number, ops: Operation[], role: Role = 'owner') {
        const before = replay(CATALOG, this.events.filter(e => e.seq < seq));
        const r = plan(CATALOG, before.bundle, before.world, { ops, role, actorId: null, newId: () => `${this.name}${++this.n}` });
        if (!r.ok) throw new Error(`refused: ${r.errors.map(x => x.message).join('; ')}`);
        return this.push({ type: 'event.corrected', seq, operations: [...r.ops], events: [...r.events] });
    }
    /** A new branch whose history is this one's up to atSeq. */
    fork(name: string, atSeq: number): Story {
        const f = new Story(name);
        f.events = this.events.filter(e => e.seq <= atSeq).map(e => ({ ...e }));
        f.state = replay(CATALOG, f.events);
        f.n = this.n + 1000;
        return f;
    }
    select<T>(module: string, selector: string, ...args: unknown[]): T {
        return (CATALOG.get(module, this.state.bundle.find(b => b.id === module)!.version)!.selectors[selector]!(this.state.world[module], ...args)) as T;
    }
}
export { CATALOG };
