// What the page receives of a story (P10.1-3, U01), through the real pipeline: only what the player's character may
// know, for the owner as for a member; what waits is counted for the owner alone and told to open pages.
import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { StoryView } from '@cn2/contracts';
import { dismissReview, readLines, viewStory } from '@cn2/application';
import { ALEX, BLAIR, NOTHING, id, mk, op, read, setup } from './play.ts';
import { longStory } from './long.ts';

const join = (file: string, story: string, role: string) => { const db = new DatabaseSync(file); db.prepare('INSERT INTO story_members (story_id, account_id, role) VALUES (?, ?, ?)').run(story, BLAIR, role); db.close(); };

test('the view leaves out whoever and whatever the character cannot know of, for the owner too, and follows a reply', async () => {
    const e = setup({ narrate: { text: 'Sam walks into the gallery.' }, extract: read({ kind: 'place.move', payload: { actor: 'Sam Reed', to: 'Gallery' }, quote: 'Sam walks into the gallery.' }), review: { text: '{"claims":[]}' } });
    e.run(op('actor.create', { name: 'Kim Oduya' }), op('place.create', { name: 'Hidden Attic', hidden: true }), op('place.move', { actor: 'Kim Oduya', to: 'Gallery' }), mk('brass key', 'Kim Oduya'), mk('coin', 'Sam Reed'));
    join(e.file, e.story, 'viewer');
    const of = (who: string) => viewStory(e.ctx(who), e.p, e.story)!;
    for (const who of [ALEX, BLAIR]) {
        const v = StoryView.parse(of(who)), sent = JSON.stringify(v);
        for (const secret of ['Kim', 'brass key', 'Attic']) assert.ok(!sent.includes(secret), `${secret} is nowhere in what is sent`);
        assert.deepEqual(v.world.entities.map(x => x.name).sort(), ['Robin Vale', 'Sam Reed', 'blue mug', 'coin']);
        assert.equal(v.scene!.place!.name, 'Kitchen'); assert.equal(v.scene!.at, '2026-03-02T15:01:00');
        assert.deepEqual(v.scene!.people.map(p => p.name), ['Robin Vale']);
    }
    await e.turn('I go to the gallery.');
    const v = of(BLAIR);
    assert.equal(v.scene!.place!.name, 'Gallery');
    assert.deepEqual(v.scene!.people.map(p => p.name), ['Kim Oduya']);
    assert.ok(!JSON.stringify({ ...v, messages: [] }).includes('blue mug'), 'Robin stayed behind with it');
});

test('with nobody chosen, the owner sees the whole story and a member only the time', () => {
    const e = setup({ narrate: { text: 'x' }, extract: NOTHING });
    e.run(op('scene.player', { actor: '' })); join(e.file, e.story, 'player');
    assert.equal(e.view().world.entities.length, 3); assert.equal(e.view().scene, null);
    const v = viewStory(e.ctx(BLAIR), e.p, e.story)!;
    assert.deepEqual(v.world, { minute: 0, entities: [], places: [] }); assert.equal(v.scene, null);
});

test('what waits is counted for the owner alone; open pages are told to look again when it changes and the story does not', async () => {
    const e = setup({ narrate: { text: 'Robin nods.' }, extract: { text: 'not json' } });
    join(e.file, e.story, 'player');
    assert.equal(e.view().reviews, 0);
    await e.turn('I nod.'); await e.work();
    const n = e.reviews().length;
    assert.ok(n > 0); assert.equal(e.view().reviews, n);
    assert.equal(viewStory(e.ctx(BLAIR), e.p, e.story)!.reviews, null);
    const last = e.sent.filter(x => x.type === 'changed').at(-1)!;
    assert.ok(last.type === 'changed' && last.data.refresh && last.data.head === e.view().head, 'told, with the head as it was');
    const r = dismissReview(e.ctx(), e.p, e.story, e.reviews()[0]!.id, { commandId: id(), expectedHead: e.view().head }, e.publish);
    assert.equal(r.kind, 'committed'); assert.equal(e.view().reviews, n - 1);
});

test('a long story in pages: every line once and in order, both ways; around one line; a line that is gone gives the newest', async () => {
    const e = await longStory(130), whole = viewStory(e.ctx(), e.p, e.story)!, all = whole.messages.map(m => m.id);
    assert.equal(all.length, 260); assert.equal(whole.earlier, 0); assert.equal(whole.later, 0);
    const v = viewStory(e.ctx(), e.p, e.story, { lines: 60 })!;
    assert.deepEqual([v.messages.length, v.earlier, v.later], [60, 200, 0]); assert.deepEqual(v.world, whole.world);
    let got = v.messages.map(m => m.id);
    for (let n = v.earlier; n;) { const pg = readLines(e.ctx(), e.p, e.story, { lines: 60, before: got[0] })!; assert.equal(pg.later, all.length - n); got = [...pg.messages.map(m => m.id), ...got]; n = pg.earlier; }
    assert.deepEqual(got, all);
    got = all.slice(0, 1);
    for (;;) { const pg = readLines(e.ctx(), e.p, e.story, { lines: 77, after: got.at(-1) })!; got = [...got, ...pg.messages.map(m => m.id)]; if (!pg.later) break; }
    assert.deepEqual(got, all);
    const mid = viewStory(e.ctx(), e.p, e.story, { lines: 60, around: all[100]! })!;
    assert.deepEqual([mid.earlier, mid.messages[30]!.id, mid.later], [70, all[100], 130]);
    assert.deepEqual(mid.messages[30], whole.messages[100], 'text, revision and all as in the whole');
    for (const [i, earlier] of [[2, 0], [259, 200]] as const) { const x = viewStory(e.ctx(), e.p, e.story, { lines: 60, around: all[i]! })!; assert.equal(x.earlier, earlier); assert.equal(x.messages.length, 60); assert.ok(x.messages.some(m => m.id === all[i])); }
    assert.equal(viewStory(e.ctx(), e.p, e.story, { lines: 10, from: all[255]! })!.messages.length, 5);
    assert.equal(viewStory(e.ctx(), e.p, e.story, { lines: 60, around: id() })!.earlier, 200);
    assert.equal(readLines(e.ctx(), e.p, e.story, { lines: 60, before: id() })!.earlier, 200);
    assert.equal(readLines(e.ctx(BLAIR), e.p, e.story, { lines: 60, before: all[9]! }), null, 'nobody else\'s');
});
