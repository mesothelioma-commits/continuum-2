// Branch history and its pure reduction (P04, docs/STATE-MANAGEMENT.md). A branch is an ordered list of immutable
// events; its state is a function of that list and nothing else. Undo and correction are events too: history is
// never rewritten, so a fork made before an undo still sees the original, and replaying from the start, from a
// checkpoint or through a fork gives the same state.

export const REDUCER_VERSION = 1;

/** World operations: the only things that change canonical facts. */
export type WorldOp =
    | { op: 'entity.create'; id: string; kind: 'actor' | 'item'; name: string; holder?: string | null }
    | { op: 'item.transfer'; item: string; to: string | null }
    | { op: 'clock.advance'; minutes: number };

export type EventBody =
    | { type: 'world'; ops: WorldOp[] }
    | { type: 'turn.committed'; attemptId: string; player: { occurrence: string; revision: string }; reply: { occurrence: string; revision: string } }
    | { type: 'revision.added'; occurrence: string; revision: string }
    | { type: 'occurrence.deleted'; occurrence: string }
    | { type: 'event.undone'; seq: number }
    | { type: 'event.corrected'; seq: number; ops: WorldOp[] }
    | { type: 'lines.imported'; lines: Array<{ occurrence: string; revision: string; role: 'player' | 'reply' }> };

export type HistoryEvent = Readonly<{ seq: number; id: string; body: EventBody }>;

export type Entity = Readonly<{ id: string; kind: 'actor' | 'item'; name: string; holder: string | null }>;
export type Line = Readonly<{ occurrence: string; role: 'player' | 'reply'; revision: string; seq: number }>;
export type State = Readonly<{
    seq: number;
    minute: number;
    entities: Readonly<Record<string, Entity>>;
    lines: readonly Line[];
}>;

export const EMPTY: State = Object.freeze({ seq: 0, minute: 0, entities: Object.freeze({}), lines: Object.freeze([]) });

export class InvalidEvent extends Error {}

/** Which events count, and with which ops, after every undo, redo and correction up to the end of the list. */
export function effective(events: readonly HistoryEvent[]): { undone: Set<number>; corrected: Map<number, WorldOp[]> } {
    const undone = new Set<number>();
    const corrected = new Map<number, WorldOp[]>();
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
    for (const e of events) if (e.body.type === 'event.corrected' && !cancelled.has(e.seq)) corrected.set(e.body.seq, e.body.ops);
    return { undone, corrected };
}

function applyOps(s: { minute: number; entities: Record<string, Entity> }, ops: readonly WorldOp[]) {
    for (const o of ops) {
        switch (o.op) {
            case 'entity.create':
                if (s.entities[o.id]) throw new InvalidEvent(`entity ${o.id} exists`);
                s.entities[o.id] = { id: o.id, kind: o.kind, name: o.name, holder: o.holder ?? null };
                break;
            case 'item.transfer': {
                const item = s.entities[o.item];
                if (!item || item.kind !== 'item') throw new InvalidEvent(`no item ${o.item}`);
                if (o.to !== null && s.entities[o.to]?.kind !== 'actor') throw new InvalidEvent(`no actor ${o.to}`);
                s.entities[o.item] = { ...item, holder: o.to };
                break;
            }
            case 'clock.advance':
                if (!Number.isInteger(o.minutes) || o.minutes <= 0) throw new InvalidEvent('time only moves forward');
                s.minute += o.minutes;
                break;
        }
    }
}

/**
 * The state after `events` (a branch's whole history in order), optionally continuing from a checkpoint taken at
 * `from.seq`. A continuation is valid only if no later undo or correction reaches back to or before the
 * checkpoint; `canContinue` says whether it is.
 */
export function replay(events: readonly HistoryEvent[], from: State = EMPTY): State {
    const { undone, corrected } = effective(events);
    const s = { minute: from.minute, entities: { ...from.entities } as Record<string, Entity>, lines: [...from.lines] as Line[] };
    let seq = from.seq;
    for (const e of events) {
        if (e.seq <= from.seq) continue;
        if (e.seq !== seq + 1) throw new InvalidEvent(`gap: event ${e.seq} after ${seq}`);
        seq = e.seq;
        if (undone.has(e.seq)) continue;
        const b = e.body;
        switch (b.type) {
            case 'world': applyOps(s, corrected.get(e.seq) ?? b.ops); break;
            case 'turn.committed':
                s.lines.push({ occurrence: b.player.occurrence, role: 'player', revision: b.player.revision, seq: e.seq });
                s.lines.push({ occurrence: b.reply.occurrence, role: 'reply', revision: b.reply.revision, seq: e.seq });
                break;
            case 'revision.added': {
                const i = s.lines.findIndex(l => l.occurrence === b.occurrence);
                if (i < 0) throw new InvalidEvent(`no line ${b.occurrence}`);
                s.lines[i] = { ...s.lines[i]!, revision: b.revision };
                break;
            }
            case 'occurrence.deleted': {
                const i = s.lines.findIndex(l => l.occurrence === b.occurrence);
                if (i < 0) throw new InvalidEvent(`no line ${b.occurrence}`);
                s.lines.splice(i, 1);
                break;
            }
            case 'lines.imported': for (const l of b.lines) s.lines.push({ occurrence: l.occurrence, role: l.role, revision: l.revision, seq: e.seq }); break;
            case 'event.undone': case 'event.corrected': break; // read by effective()
        }
    }
    return deepFreeze({ seq, minute: s.minute, entities: s.entities, lines: s.lines });
}

/** Whether replay(tail, checkpoint) equals a full replay: no undo or correction in the tail reaches the checkpoint. */
export function canContinue(checkpointSeq: number, tail: readonly HistoryEvent[]): boolean {
    return tail.every(e => !((e.body.type === 'event.undone' || e.body.type === 'event.corrected') && e.body.seq <= checkpointSeq));
}

/** Checks an event against the history it would follow. Throws InvalidEvent when it cannot apply. */
export function validate(history: readonly HistoryEvent[], body: EventBody): void {
    const next = { seq: (history.at(-1)?.seq ?? 0) + 1, id: 'check', body };
    if ((body.type === 'event.undone' || body.type === 'event.corrected')) {
        const target = history.find(e => e.seq === body.seq);
        if (!target) throw new InvalidEvent(`no event ${body.seq}`);
        if (body.type === 'event.corrected' && target.body.type !== 'world') throw new InvalidEvent('only world events can be corrected');
    }
    replay([...history, next]);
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

/** The demo template: two actors and one mug (docs/ARCHITECTURE.md, "First slice"). Ids come from the caller. */
export function mugTemplate(ids: { robin: string; sam: string; mug: string }): WorldOp[] {
    return [
        { op: 'entity.create', id: ids.robin, kind: 'actor', name: 'Robin' },
        { op: 'entity.create', id: ids.sam, kind: 'actor', name: 'Sam' },
        { op: 'entity.create', id: ids.mug, kind: 'item', name: 'mug', holder: ids.robin },
    ];
}
