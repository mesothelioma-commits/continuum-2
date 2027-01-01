// Branch history and its pure reduction (P04, docs/STATE-MANAGEMENT.md). A branch is an ordered list of immutable
// events; its state is a function of that list and the module catalog, and nothing else. Undo and correction are
// events too: history is never rewritten, so a fork made before an undo still sees the original, and replaying
// from the start, from a checkpoint or through a fork gives the same state.
//
// Since P05 the world is made of module slices (modules.ts). Each history runs a bundle of module versions, starting
// with the catalog's base bundle and changing only through 'modules.changed' events; every event is reduced by the
// versions in force at its own position, so old histories replay as they were recorded.
import {
    InvalidEvent, changeBundle, invariants, reduceEvent, resolve, runtime,
    type Bundle, type Catalog, type Dormant, type LegacyWorldOp, type ModuleEvent, type Operation, type World,
} from './modules.ts';

/** Bump when the shape of State or the meaning of an event body changes: older checkpoints are then ignored. */
export const REDUCER_VERSION = 2;

/** Schema-4 world operations (before modules). Still read, through the catalog's legacy adapter. */
export type WorldOp = LegacyWorldOp;
export type BundleAction = 'install' | 'update' | 'disable' | 'rollback' | 'set';

export type EventBody =
    | { type: 'world'; ops: WorldOp[] }
    /** `work`: the background role that proposed it (P08.4); without it, a person did. */
    | { type: 'module'; ops: Operation[]; events: ModuleEvent[]; work?: string;
        /** What another story of the same world published, taken by this event (P09.3): `kept` says why it changed nothing. */
        took?: { id: string; rev: number; kept?: string } }
    | { type: 'modules.changed'; action: BundleAction; bundle: Array<{ id: string; version: string; settings?: unknown }> }
    | { type: 'turn.committed'; attemptId: string; player: { occurrence: string; revision: string }; reply: { occurrence: string; revision: string };
        /** What the reply changed (P08.3), committed with its text: undone, redone and replaced together with it. */
        ops?: Operation[]; events?: ModuleEvent[]; speechCarry?: number;
        /** The reply was saved, but what it changed has not been read yet. */
        tracked?: false }
    | { type: 'revision.added'; occurrence: string; revision: string; rewriteFrom?: string }
    | { type: 'occurrence.deleted'; occurrence: string }
    /** `work`: the engine takes back what it had done (a publication that was withdrawn), not a person. */
    | { type: 'event.undone'; seq: number; work?: string }
    /** A replacement for what an earlier world or module event, or a turn, changed (a turn keeps its lines): `events` (P05) or, in older histories, legacy `ops`. */
    | { type: 'event.corrected'; seq: number; ops?: WorldOp[]; operations?: Operation[]; events?: ModuleEvent[]; speechCarry?: number;
        /** For a turn: the player and reply revisions its effects were read from (`<player>|<reply>`). */
        revision?: string }
    | { type: 'lines.imported'; lines: Array<{ occurrence: string; revision: string; role: 'player' | 'reply' }> };

export type HistoryEvent = Readonly<{ seq: number; id: string; body: EventBody }>;

export type Line = Readonly<{ occurrence: string; role: 'player' | 'reply'; revision: string; seq: number }>;
export type State = Readonly<{
    seq: number;
    /** The module versions in force after this event. */
    bundle: Bundle;
    /** One slice per installed module. */
    world: World;
    /** Slices of disabled modules, kept so that enabling them again restores their records. */
    dormant: Dormant;
    lines: readonly Line[];
}>;

export const emptyState = (cat: Catalog): State => deepFreeze({ seq: 0, bundle: cat.base, world: changeBundle(cat, {}, {}, [], cat.base).world, dormant: {}, lines: [] });

export { InvalidEvent };

type Correction = Extract<EventBody, { type: 'event.corrected' }>;

/** Which events count, and with what replacement, after every undo, redo and correction up to the end of the list. */
export function effective(events: readonly HistoryEvent[]): { undone: Set<number>; corrected: Map<number, Correction> } {
    const undone = new Set<number>();
    const corrected = new Map<number, Correction>();
    if (!events.some(e => e.body.type === 'event.undone' || e.body.type === 'event.corrected')) return { undone, corrected };
    const bySeq = new Map(events.map(e => [e.seq, e]));
    // Process undos newest first: an undone undo has no effect, so undoing an undo redoes its target.
    const cancelled = new Set<number>();
    for (const e of [...events].reverse()) {
        if (e.body.type !== 'event.undone' || cancelled.has(e.seq)) continue;
        const target = bySeq.get(e.body.seq);
        if (!target) throw new InvalidEvent(`event ${e.seq} undoes unknown event ${e.body.seq}`);
        cancelled.add(e.body.seq);
    }
    for (const s of cancelled) if (bySeq.get(s)?.body.type !== 'event.undone') undone.add(s);
    for (const e of events) if (e.body.type === 'event.corrected' && !cancelled.has(e.seq)) corrected.set(e.body.seq, e.body);
    return { undone, corrected };
}

/**
 * The state after `events` (a branch's whole history in order), optionally continuing from a checkpoint taken at
 * `from.seq`. A continuation is valid only if no later undo or correction reaches back to or before the
 * checkpoint; `canContinue` says whether it is.
 */
export function replay(cat: Catalog, events: readonly HistoryEvent[], from: State = emptyState(cat)): State {
    const { undone, corrected } = effective(events);
    let bundle = from.bundle;
    let world: Record<string, unknown> = { ...from.world };
    let dormant: Record<string, { version: string; slice: unknown }> = { ...from.dormant };
    const lines = [...from.lines] as Line[];
    let seq = from.seq;
    for (const e of events) {
        if (e.seq <= from.seq) continue;
        if (e.seq !== seq + 1) throw new InvalidEvent(`gap: event ${e.seq} after ${seq}`);
        seq = e.seq;
        if (undone.has(e.seq)) continue;
        const b = e.body;
        switch (b.type) {
            case 'world': case 'module': {
                const fix = corrected.get(e.seq);
                const evs = fix ? (fix.events ?? cat.legacy(fix.ops ?? [])) : b.type === 'world' ? cat.legacy(b.ops) : b.events;
                const rt = runtime(cat, bundle);
                for (const ev of evs) reduceEvent(rt, world, ev);
                break;
            }
            case 'modules.changed': {
                const next: Bundle = b.bundle.map(x => ({ ...x }));
                ({ world, dormant } = changeBundle(cat, world, dormant, bundle, next));
                bundle = next;
                break;
            }
            case 'turn.committed': {
                const evs = corrected.get(e.seq)?.events ?? b.events ?? [];
                if (evs.length) { const rt = runtime(cat, bundle); for (const ev of evs) reduceEvent(rt, world, ev); }
                lines.push({ occurrence: b.player.occurrence, role: 'player', revision: b.player.revision, seq: e.seq });
                lines.push({ occurrence: b.reply.occurrence, role: 'reply', revision: b.reply.revision, seq: e.seq });
                break;
            }
            case 'revision.added': {
                const i = lines.findIndex(l => l.occurrence === b.occurrence);
                if (i < 0) throw new InvalidEvent(`no line ${b.occurrence}`);
                lines[i] = { ...lines[i]!, revision: b.revision };
                break;
            }
            case 'occurrence.deleted': {
                const i = lines.findIndex(l => l.occurrence === b.occurrence);
                if (i < 0) throw new InvalidEvent(`no line ${b.occurrence}`);
                lines.splice(i, 1);
                break;
            }
            case 'lines.imported': for (const l of b.lines) lines.push({ occurrence: l.occurrence, role: l.role, revision: l.revision, seq: e.seq }); break;
            case 'event.undone': case 'event.corrected': break; // read by effective()
        }
    }
    return deepFreeze({ seq, bundle, world, dormant, lines });
}

const NOOP: EventBody = { type: 'lines.imported', lines: [] };
/** The history as it stands: undone events and undo or correction markers become nothing, corrected events their replacement. */
export function asItStands(events: readonly HistoryEvent[]): HistoryEvent[] {
    const { undone, corrected } = effective(events);
    return events.map(e => {
        if (undone.has(e.seq) || e.body.type === 'event.undone' || e.body.type === 'event.corrected') return { ...e, body: NOOP };
        const fix = corrected.get(e.seq);
        if (!fix) return e;
        if (e.body.type === 'turn.committed') return { ...e, body: { ...e.body, ...(fix.speechCarry !== undefined ? { speechCarry: fix.speechCarry } : {}), ops: [...(fix.operations ?? [])], events: [...(fix.events ?? [])] } };
        return { ...e, body: fix.events ? { type: 'module', ops: [...(fix.operations ?? [])], events: [...fix.events] } : { type: 'world', ops: [...(fix.ops ?? [])] } };
    });
}

/**
 * The story just before event `seq`, as it stands now: with every later correction, undo, edit and deletion of what
 * came before it. This, and not the state once shown there, is what a change to that event is planned on; otherwise a
 * turn read late would not see what an earlier turn, read later still, had changed (ST-402).
 */
export function before(cat: Catalog, events: readonly HistoryEvent[], seq: number): { state: State; events: HistoryEvent[] } {
    const stands = asItStands(events).filter(e => e.seq < seq), s = replay(cat, stands), now = new Map(replay(cat, events).lines.map(l => [l.occurrence, l.revision]));
    return { events: stands, state: { ...s, lines: s.lines.filter(l => now.has(l.occurrence)).map(l => ({ ...l, revision: now.get(l.occurrence)! })) } };
}

/** Whether replay(tail, checkpoint) equals a full replay: no undo or correction in the tail reaches the checkpoint. */
export function canContinue(checkpointSeq: number, tail: readonly HistoryEvent[]): boolean {
    return tail.every(e => !((e.body.type === 'event.undone' || e.body.type === 'event.corrected') && e.body.seq <= checkpointSeq));
}

/** Checks an event against the history it would follow: it must replay, and every module's invariants must hold after it. Throws InvalidEvent. */
export function validate(cat: Catalog, history: readonly HistoryEvent[], body: EventBody): State {
    const next = { seq: (history.at(-1)?.seq ?? 0) + 1, id: 'check', body };
    if (body.type === 'event.undone' || body.type === 'event.corrected') {
        const target = history.find(e => e.seq === body.seq);
        if (!target) throw new InvalidEvent(`no event ${body.seq}`);
        if (body.type === 'event.corrected' && target.body.type !== 'world' && target.body.type !== 'module'
            && !(target.body.type === 'turn.committed' && body.events && (target.body.events || target.body.tracked === false))) throw new InvalidEvent('only world events, and what a turn changed, can be corrected');
    }
    if (body.type === 'modules.changed') {
        const r = resolve(cat, body.bundle);
        if (!r.ok) throw new InvalidEvent(r.problems.map(p => p.message).join('; '));
    }
    const s = replay(cat, [...history, next]);
    const broken = invariants(runtime(cat, s.bundle), s.world);
    if (broken.length) throw new InvalidEvent(broken.join('; '));
    return s;
}

/** JSON with sorted keys: the same state always gives the same text, for digests and comparisons. */
export function canonical(value: unknown): string {
    if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
    if (value && typeof value === 'object') return `{${Object.keys(value).sort().map(k => `${JSON.stringify(k)}:${canonical((value as Record<string, unknown>)[k])}`).join(',')}}`;
    return JSON.stringify(value);
}

function deepFreeze<T>(o: T): T {
    if (o && typeof o === 'object' && !Object.isFrozen(o)) { Object.freeze(o); for (const v of Object.values(o)) deepFreeze(v); }
    return o;
}
