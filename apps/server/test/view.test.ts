// What the page receives of a story (P10.1-3, U01), through the real pipeline: only what the player's character may
// know, for the owner as for a member; what waits is counted for the owner alone and told to open pages.
import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { PersonView, StoryView, ThingList, ThingView } from '@cn2/contracts';
import { dismissReview, readLines, readPerson, readThing, readThings, undoEvent, viewStory, worldCommand } from '@cn2/application';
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
    assert.deepEqual(acts('blue mug'), [['take', null, false, 'Robin Vale has it. Ask for it in the story.']]); assert.deepEqual(mug.source, { line: null, story: false, time: false, at: '2026-03-02T15:01:00' });
    assert.equal(get('brass key'), null, 'Kim\'s, across town'); assert.equal(readThing(e.ctx(), e.p, e.story, 'no-such-thing'), null);
    const lamp = get('lamp')!; assert.equal(lamp.owner, null); assert.ok(!JSON.stringify(lamp).includes('Kim'));
    // Asked for anyway: refused in the same words, and nothing changes. A hidden thing is refused like one that is not there.
    const head = e.view().head;
    for (const [r, why] of [[act('blue mug', 'take'), 'Robin Vale has it. Ask for it in the story.'], [act('blue mug', 'drop'), 'That cannot be done now.'], [act('brass key', 'take'), 'That cannot be done now.']] as const) { assert.equal(r.kind, 'refused'); assert.equal(r.kind === 'refused' && r.reason, why); }
    assert.equal(e.view().head, head);
    await e.turn('I ask Robin for the mug.');
    const robin = e.view().scene!.people[0]!, after = get('blue mug')!;
    assert.deepEqual([after.owner!.name, after.where[0]!.name], ['Robin Vale', 'Sam Reed'], 'handed over, still Robin\'s');
    assert.deepEqual(after.source, { line: e.view().messages.at(-1)!.id, story: true, time: false, at: '2026-03-02T15:01:00' });
    assert.deepEqual(acts('blue mug'), [['give', 'Robin Vale', true, null], ['drop', null, true, null]]);
    assert.deepEqual(acts('blue mug', BLAIR).map(a => a[2]), [false, false], 'a viewer does nothing');
    assert.equal(act('blue mug', 'give', 'somebody-else').kind, 'refused');
    const c = { ...e.cmd(), op: 'act' as const, thing: of('blue mug'), act: 'give' as const, to: robin.id }, once = worldCommand(e.ctx(), e.p, e.story, c, e.publish), twice = worldCommand(e.ctx(), e.p, e.story, c, e.publish);
    assert.equal(once.kind, 'committed'); assert.deepEqual(twice, { ...once, duplicate: true }); assert.equal(get('blue mug')!.where[0]!.name, 'Robin Vale');
    assert.equal(act('lamp', 'take').kind, 'committed'); assert.equal(act('lamp', 'drop').kind, 'committed');
    e.run(op('actor.create', { name: 'Lee' }), op('place.move', { actor: 'Robin Vale', to: 'Gallery' }));
    assert.equal(get('blue mug'), null, 'gone with Robin');
});

test('9.2A, Early-T11: asking for the mug changes nothing until the story hands it over, once; both pages follow, and a retry is the same change', async () => {
    const e = setup({ narrate: [{ text: 'Robin shakes their head and keeps the mug.' }, { text: 'Robin hands you the blue mug.' }], extract: [read(), read({ kind: 'item.give', payload: { item: 'blue mug', to: 'Sam Reed' }, quote: 'Robin hands you the blue mug.' })], review: { text: '{"claims":[]}' } });
    const all = (e.state().world['item'] as { items: Record<string, { id: string; name: string }> }).items, mug = Object.values(all)[0]!.id;
    e.run(op('item.update', { item: mug, owner: 'Sam Reed' })); join(e.file, e.story, 'viewer');
    const get = (who = ALEX) => ThingView.parse(readThing(e.ctx(who), e.p, e.story, mug)), list = (who = ALEX) => ThingList.parse(readThings(e.ctx(who), e.p, e.story)), at = () => [get().owner!.name, get().where[0]!.name, list().things[0]!.group];
    const act = (a: 'lend' | 'take' | 'give' | 'wear', to: string | null = null) => worldCommand(e.ctx(), e.p, e.story, { ...e.cmd(), op: 'act', thing: mug, act: a, to }, e.publish);
    assert.deepEqual(at(), ['Sam Reed', 'Robin Vale', 'near']);
    await e.turn('I ask Robin for my mug back.'); assert.deepEqual(at(), ['Sam Reed', 'Robin Vale', 'near'], 'refused in the story');
    await e.turn('I ask again, nicely.'); assert.deepEqual(at(), ['Sam Reed', 'Sam Reed', 'carried']);
    const reply = e.view().messages.at(-1)!.id, me = PersonView.parse(readPerson(e.ctx(), e.p, e.story, e.view().scene!.you.id));
    assert.deepEqual(me.changes.map(c => [c.text, c.source.line]), [['Got the blue mug from Robin Vale', reply]]); assert.deepEqual(get().history.map(h => h.text), ['With Sam Reed', 'With Robin Vale']);
    // By hand: a loan, kept apart from handing it over; what is not offered is refused and changes nothing.
    const robin = e.view().scene!.people[0]!.id, head = e.view().head;
    for (const r of [act('wear'), act('lend', 'nobody-here'), act('take')]) assert.equal(r.kind, 'refused'); assert.equal(e.view().head, head);
    assert.equal(act('lend', robin).kind, 'committed'); assert.deepEqual([...at(), get().lent!.by.name], ['Sam Reed', 'Robin Vale', 'near', 'Sam Reed']);
    // Someone reading along sees the same and can do nothing; a stranger gets no answer at all.
    assert.deepEqual(list(BLAIR).things, list().things); assert.ok(get(BLAIR).actions.every(a => !a.ok)); assert.equal(readThings(e.ctx(id()), e.p, e.story), null); assert.equal(readPerson(e.ctx(), e.p, e.story, 'nobody'), null);
});

test('looking where it was: what was put away can be looked for, and only then is it found to be gone; undone changes are no history', () => {
    const e = setup({ narrate: { text: 'x' }, extract: NOTHING });
    e.run(op('item.create', { name: 'wooden box', holder: { kind: 'place', ref: 'Kitchen' } })); e.run(mk('coin', 'Sam Reed'));
    const idOf = (n: string) => Object.values((e.state().world['item'] as { items: Record<string, { id: string; name: string }> }).items).find(i => i.name === n)!.id, coin = idOf('coin');
    const act = (a: 'stow' | 'take', to: string | null = null) => worldCommand(e.ctx(), e.p, e.story, { ...e.cmd(), op: 'act', thing: coin, act: a, to }, e.publish), get = () => readThing(e.ctx(), e.p, e.story, coin)!;
    assert.equal(act('stow', idOf('wooden box')).kind, 'committed'); assert.deepEqual([get().away, get().where.map(w => w.name)], [true, ['wooden box', 'Kitchen']]);
    assert.equal(act('take').kind, 'committed'); assert.equal(get().where[0]!.name, 'Sam Reed');
    act('stow', idOf('wooden box')); const before = JSON.stringify({ ...get(), head: '' });
    e.run(op('item.move', { item: coin, to: { kind: 'carried', ref: 'Robin Vale' }, hands: 0 }));
    assert.equal(JSON.stringify({ ...get(), head: '' }), before, 'nothing says that it was taken');
    const r = act('take'); assert.equal(r.kind === 'refused' && r.reason, 'It is not where you last knew it to be.');
    const n = get().history.length; const u = undoEvent(e.ctx(), e.p, e.story, { ...e.cmd(), seq: e.view().undo!.seq }, e.publish); assert.equal(u.kind, 'committed'); assert.equal(get().history.length, n); assert.equal(act('take').kind, 'committed');
});
