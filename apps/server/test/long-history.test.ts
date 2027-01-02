import { test } from 'node:test';
import assert from 'node:assert/strict';
import { editLine, forkStory, headOf, openReviews, sceneAt, stateAt, undoEvent, viewStory } from '@cn2/application';
import { openStore, portsOf } from '@cn2/persistence';
import { BLAIR, id, setup } from './play.ts';
import { longStory } from './long.ts';

test('P16 long reads preserve edits, undo, fork isolation and external purge across warm and cold paths', async () => {
    const { story, store, file, p, clock, ctx, publish } = await longStory(300);
    const other = openStore(file), q = portsOf(other, { next: id }, clock);
    const branch = () => p.history.currentBranch(story);
    const command = () => ({ commandId: id(), expectedHead: headOf(branch()) });
    const check = () => {
        const b = branch();
        const state = stateAt(p, b.id);
        assert.deepEqual(state, stateAt(p, b.id, undefined, 'cold'));
        const scene = sceneAt(p, { storyId: story, branchId: b.id, seq: b.head, player: 'I wait.', attemptId: null });
        const v = viewStory(ctx(), p, story)!;
        assert.deepEqual(scene.lines.map(l => l.text), v.messages.map(m => m.text));
        assert.deepEqual(openReviews(ctx(), p, story), []);
        assert.equal(viewStory(ctx(BLAIR), p, story), null);
        return v.messages;
    };
    try {
        const original = check(), parent = branch(), first = original[0]!;
        const events = p.history.events(parent.id);
        assert.ok(Object.isFrozen(events.at(-1)!.body));
        events.pop();
        assert.equal(p.history.events(parent.id).length, parent.head);
        assert.notEqual(p.history.coldEvents!(parent.id, parent.head)[0], events[0]);
        const change = (text: string) => ({ ...command(), text });
        assert.equal(editLine(ctx(), q, story, first.id, change('A new morning.'), publish).kind, 'committed');
        assert.equal(check()[0]!.text, 'A new morning.');
        assert.equal(undoEvent(ctx(), p, story, { ...command(), seq: branch().head }, publish).kind, 'committed');
        assert.equal(check()[0]!.text, first.text);
        assert.equal(forkStory(ctx(), p, story, { ...command(), atSeq: parent.head, makeCurrent: true }, publish).kind, 'forked');
        assert.equal(editLine(ctx(), p, story, first.id, change('An alternate morning.'), publish).kind, 'committed');
        const child = check();
        assert.equal(child[0]!.text, 'An alternate morning.');
        assert.equal(stateAt(p, parent.id).lines[0]!.revision, first.revision);
        const ids = child.map(m => m.revision!);
        const compact = p.history.revisionTexts!([...ids,id(),ids[0]!]);
        assert.equal(compact.size,ids.length);
        assert.deepEqual(ids.map(id=>compact.get(id)),child.map(m=>m.text));
        const {revisionTexts:_,...full}=p.history;
        assert.deepEqual(viewStory(ctx(),{...p,history:full},story)!.messages,child);
        assert.equal(p.history.revisions(ids).length, ids.length);
        q.stories.purge(story);
        assert.equal(viewStory(ctx(), p, story), null);
        assert.deepEqual(p.history.revisions(ids), []);
        assert.equal(p.history.revisionTexts!(ids).size,0);
        assert.deepEqual(p.history.events(parent.id), []);
    } finally { other.close(); store.close(); }
});

test('P16 schema 22 preserves old traces and round trips long context decisions across reopen and replacement', () => {
    const e = setup({});
    const createdAt = e.clock.now().toISOString();
    const key = id();
    const trace = { manifest: null, steps: [], edits: [], notes: ['Earlier trace'] };
    const row = { storyId: e.story, key, createdAt, trace };
    e.p.direction.record([], row);
    assert.deepEqual(e.p.direction.trace(e.story, key), row);
    const entries = Array.from({ length: 25000 }, (_, i) => ({
        id: 'line/' + (i % 20000), section: 'talk', tokens: 1 + (i % 10),
        status: i < 24000 ? 'omitted' as const : 'included' as const,
        why: i < 24000 ? 'earlier' : 'recent',
    }));
    const next = { ...row, trace: { ...trace, manifest: { contextTokens: 8000, reply: 500, used: 6500, entries } } };
    e.p.direction.record([], next);
    e.store.close();
    const other = openStore(e.file);
    try {
        assert.deepEqual(other.direction.trace(e.story, key), next);
        assert.equal(other.direction.trace(id(), key), null);
        other.direction.record([], row);
        assert.deepEqual(other.direction.trace(e.story, key), row);
    } finally { other.close(); }
});
