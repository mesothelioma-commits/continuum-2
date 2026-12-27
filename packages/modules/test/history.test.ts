import { test } from 'node:test';
import assert from 'node:assert/strict';
// The history reducer over the real catalog, fed schema-4 ("world") events through the legacy adapter: histories
// recorded before modules existed must replay exactly as before (moved here from packages/core in P05).
import { replay as replayWith, effective, canContinue, validate as validateWith, canonical, emptyState, InvalidEvent, type EventBody, type HistoryEvent, type State, type WorldOp } from '@cn2/core';
import { CATALOG } from '@cn2/modules';

const replay = (events: readonly HistoryEvent[], from?: State) => replayWith(CATALOG, events, from);
const validate = (history: readonly HistoryEvent[], body: EventBody) => validateWith(CATALOG, history, body);
const minute = (s: State) => (s.world['clock'] as { minute: number }).minute;
const holder = (s: State, item: string) => (s.world['item'] as { items: Record<string, { holder: { id: string } | null }> }).items[item]!.holder?.id ?? null;
const mugTemplate = (x: { robin: string; sam: string; mug: string }): WorldOp[] => [
    { op: 'entity.create', id: x.robin, kind: 'actor', name: 'Robin' },
    { op: 'entity.create', id: x.sam, kind: 'actor', name: 'Sam' },
    { op: 'entity.create', id: x.mug, kind: 'item', name: 'mug', holder: x.robin },
];

const ids = { robin: 'a-robin', sam: 'a-sam', mug: 'i-mug' };
const h = (...bodies: EventBody[]): HistoryEvent[] => bodies.map((body, i) => ({ seq: i + 1, id: `e${i + 1}`, body }));
const give = (to: string | null): EventBody => ({ type: 'world', ops: [{ op: 'item.transfer', item: ids.mug, to }] });
const wait = (minutes: number): EventBody => ({ type: 'world', ops: [{ op: 'clock.advance', minutes }] });
const seed: EventBody = { type: 'world', ops: mugTemplate(ids) };

test('the template, a transfer and time reduce to one state', () => {
    const s = replay(h(seed, give(ids.sam), wait(40)));
    assert.deepEqual([s.seq, minute(s), holder(s, ids.mug)], [3, 40, ids.sam]);
});

test('undo reverses an event without rewriting it; undoing the undo redoes it', () => {
    const base = h(seed, give(ids.sam), { type: 'event.undone', seq: 2 });
    assert.equal(holder(replay(base), ids.mug), ids.robin);
    const redo = [...base, { seq: 4, id: 'e4', body: { type: 'event.undone', seq: 3 } as EventBody }];
    assert.equal(holder(replay(redo), ids.mug), ids.sam);
    assert.deepEqual([...effective(redo).undone], []);
});

test('a correction replaces an earlier world event in place; time after it still applies', () => {
    const s = replay(h(seed, wait(40), give(ids.sam), { type: 'event.corrected', seq: 2, ops: [{ op: 'clock.advance', minutes: 25 }] }));
    assert.deepEqual([minute(s), holder(s, ids.mug)], [25, ids.sam]);
});

test('invalid events are refused: unknown item or actor, time backwards, undo of nothing, correcting a turn', () => {
    const hist = h(seed);
    assert.throws(() => validate(hist, { type: 'world', ops: [{ op: 'item.transfer', item: 'nope', to: ids.sam }] }), InvalidEvent);
    assert.throws(() => validate(hist, give('nobody')), InvalidEvent);
    assert.throws(() => validate(hist, wait(-5)), InvalidEvent);
    assert.throws(() => validate(hist, { type: 'event.undone', seq: 9 }), InvalidEvent);
    const withTurn = h(seed, { type: 'turn.committed', attemptId: 't', player: { occurrence: 'o1', revision: 'r1' }, reply: { occurrence: 'o2', revision: 'r2' } });
    assert.throws(() => validate(withTurn, { type: 'event.corrected', seq: 2, ops: [] }), InvalidEvent);
    assert.doesNotThrow(() => validate(hist, give(ids.sam)));
});

test('a checkpoint continuation equals a full replay at every boundary, unless an undo reaches behind it', () => {
    const all = h(seed, give(ids.sam), wait(10), give(null), wait(5), give(ids.robin), { type: 'event.undone', seq: 4 }, wait(1));
    for (let cut = 0; cut <= all.length; cut++) {
        for (let at = cut; at <= all.length; at++) {
            const checkpoint = replay(all.slice(0, cut));
            const tail = all.slice(cut, at);
            const full = replay(all.slice(0, at));
            if (canContinue(cut, tail)) assert.equal(canonical(replay(all.slice(0, at), checkpoint)), canonical(full), `checkpoint ${cut}, target ${at}`);
            else assert.ok(tail.some(e => e.body.type === 'event.undone' && e.body.seq <= cut));
        }
    }
});

test('turn lines: an edit selects a new revision; a deletion removes only that line', () => {
    const s = replay(h(
        { type: 'turn.committed', attemptId: 't1', player: { occurrence: 'o1', revision: 'r1' }, reply: { occurrence: 'o2', revision: 'r2' } },
        { type: 'turn.committed', attemptId: 't2', player: { occurrence: 'o3', revision: 'r3' }, reply: { occurrence: 'o4', revision: 'r4' } },
        { type: 'revision.added', occurrence: 'o2', revision: 'r2b' },
        { type: 'occurrence.deleted', occurrence: 'o3' },
    ));
    assert.deepEqual(s.lines.map(l => `${l.occurrence}:${l.revision}`), ['o1:r1', 'o2:r2b', 'o4:r4']);
});

test('canonical JSON ignores key order; state is frozen', () => {
    assert.equal(canonical({ b: 1, a: [{ d: 2, c: 3 }] }), canonical({ a: [{ c: 3, d: 2 }], b: 1 }));
    const s = replay(h(seed));
    assert.ok(Object.isFrozen(s) && Object.isFrozen((s.world['item'] as { items: Record<string, unknown> }).items[ids.mug]));
    assert.equal(replay([]).seq, emptyState(CATALOG).seq);
});
