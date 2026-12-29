// What the page receives of a story (P10.1-3, U01), through the real pipeline: only what the player's character may
// know, for the owner as for a member; what waits is counted for the owner alone and told to open pages.
import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { StoryView, ThingView } from '@cn2/contracts';
import { dismissReview, readLines, readThing, viewStory, worldCommand } from '@cn2/application';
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

test('one thing by its id: only what the character may know, the line it came from, and what they can do, checked again when they do it', async () => {
    const e = setup({ narrate: { text: 'Robin hands you the blue mug.' }, extract: read({ kind: 'item.give', payload: { item: 'blue mug', to: 'Sam Reed' }, quote: 'Robin hands you the blue mug.' }), review: { text: '{"claims":[]}' } });
    e.run(op('actor.create', { name: 'Kim Oduya' }), op('place.move', { actor: 'Kim Oduya', to: 'Gallery' }), mk('brass key', 'Kim Oduya'), op('item.create', { name: 'lamp', holder: { kind: 'place', ref: 'Kitchen' }, owner: 'Kim Oduya' }));
    join(e.file, e.story, 'viewer');
    const all = (e.state().world['item'] as { items: Record<string, { id: string; name: string }> }).items, of = (n: string) => Object.values(all).find(i => i.name === n)!.id;
    const get = (n: string, who = ALEX) => { const t = readThing(e.ctx(who), e.p, e.story, of(n)); return t && ThingView.parse(t); };
    const acts = (n: string, who = ALEX) => get(n, who)!.actions.map(a => [a.act, a.to?.name ?? null, a.ok, a.why]);
    const act = (thing: string, act: 'give' | 'take' | 'drop', to: string | null = null) => worldCommand(e.ctx(), e.p, e.story, { ...e.cmd(), op: 'act', thing: of(thing), act, to }, e.publish);
    const mug = get('blue mug')!;
    assert.deepEqual([mug.owner!.name, mug.where.map(w => [w.how, w.name])], ['Robin Vale', [['carried', 'Robin Vale']]]);
    assert.deepEqual(acts('blue mug'), [['take', null, false, 'Robin Vale has it. Ask for it in the story.']]); assert.deepEqual(mug.source, { line: null, story: false });
    assert.equal(get('brass key'), null, 'Kim\'s, across town'); assert.equal(readThing(e.ctx(), e.p, e.story, 'no-such-thing'), null);
    const lamp = get('lamp')!; assert.equal(lamp.owner, null); assert.ok(!JSON.stringify(lamp).includes('Kim'));
    // Asked for anyway: refused in the same words, and nothing changes. A hidden thing is refused like one that is not there.
    const head = e.view().head;
    for (const [r, why] of [[act('blue mug', 'take'), 'Robin Vale has it. Ask for it in the story.'], [act('blue mug', 'drop'), 'That cannot be done now.'], [act('brass key', 'take'), 'That cannot be done now.']] as const) { assert.equal(r.kind, 'refused'); assert.equal(r.kind === 'refused' && r.reason, why); }
    assert.equal(e.view().head, head);
    await e.turn('I ask Robin for the mug.');
    const robin = e.view().scene!.people[0]!, after = get('blue mug')!;
    assert.deepEqual([after.owner!.name, after.where[0]!.name], ['Robin Vale', 'Sam Reed'], 'handed over, still Robin\'s');
    assert.deepEqual(after.source, { line: e.view().messages.at(-1)!.id, story: true });
    assert.deepEqual(acts('blue mug'), [['give', 'Robin Vale', true, null], ['drop', null, true, null]]);
    assert.deepEqual(acts('blue mug', BLAIR).map(a => a[2]), [false, false], 'a viewer does nothing');
    assert.equal(act('blue mug', 'give', 'somebody-else').kind, 'refused');
    const c = { ...e.cmd(), op: 'act' as const, thing: of('blue mug'), act: 'give' as const, to: robin.id }, once = worldCommand(e.ctx(), e.p, e.story, c, e.publish), twice = worldCommand(e.ctx(), e.p, e.story, c, e.publish);
    assert.equal(once.kind, 'committed'); assert.deepEqual(twice, { ...once, duplicate: true }); assert.equal(get('blue mug')!.where[0]!.name, 'Robin Vale');
    assert.equal(act('lamp', 'take').kind, 'committed'); assert.equal(act('lamp', 'drop').kind, 'committed');
    e.run(op('actor.create', { name: 'Lee' }), op('place.move', { actor: 'Robin Vale', to: 'Gallery' }));
    assert.equal(get('blue mug'), null, 'gone with Robin');
});
