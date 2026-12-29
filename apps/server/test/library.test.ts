// P10.2-6: cards, personas and presets as versioned records, taking one into a story, a story's settings in layers, and
// what a reply was written from as its player may read it. Real SQLite files, scripted models, made-up people.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { AI_DEFAULTS, CATALOG, CreateRefused, changeItem, createStory, deleteItem, exportStory, forkStory, importStory, previewCard, readAi, readCast, readLibrary, readVersions, saveAi, saveItem, sceneOf, stateAt, switchBranch, undoEvent, useCard, usePreset, viewStory, type ItemResult } from '@cn2/application';
import { CardBody, PersonaBody, PresetBody, type SaveItem } from '@cn2/contracts';
import { given } from '@cn2/intelligence';
import { ALEX, BLAIR, NOTHING, id, op, setup } from './play.ts';

type E = ReturnType<typeof setup>;
const kitchen = () => setup({ narrate: { text: 'Robin nods.' }, extract: NOTHING });
const card = (x: object = {}): SaveItem['body'] => CardBody.parse({ title: 'Kit, from the pier', name: 'Kit Marlow', age: 34, pronouns: 'they/them', looks: 'Short, a wool cap', about: 'Runs the ferry kiosk.\nHates mornings.', manner: 'Dry, few words', phrases: ['right you are', 'not today'], traits: 'patient, stubborn', ...x });
const persona = (x: object = {}): SaveItem['body'] => PersonaBody.parse({ title: 'Me', name: 'Ada Birch', age: 41, gender: 'woman', looks: 'Grey braid', about: 'A retired pilot.', ...x });
const preset = (values: object, title = 'Long evenings'): SaveItem['body'] => PresetBody.parse({ title, values });
const put = (e: E, kind: SaveItem['kind'], body: SaveItem['body'], base = 0, it: string = id(), who = ALEX) => { const r = saveItem(e.ctx(who), e.p, it, { kind, base, body } as SaveItem); assert.equal(r.kind, 'ok', JSON.stringify(r)); return (r as Extract<ItemResult, { kind: 'ok' }>).item; };
const take = (e: E, c: { id: string }, version: number, who: string | null, parts: string[], here = false) => useCard(e.ctx(), e.p, e.story, { ...e.cmd(), card: c.id, version, who, parts, here }, e.publish);
const look = (e: E, c: { id: string }, version: number, who: string | null) => { const r = previewCard(e.ctx(), e.p, e.story, { card: c.id, version, who, expectedHead: e.view().head }); assert.equal(r.kind, 'ok', JSON.stringify(r)); return (r as Extract<typeof r, { kind: 'ok' }>).preview; };
const world = (e: E) => stateAt(e.p, e.view().branch.id).world as Record<string, any>;
const who = (e: E, name: string) => Object.values(world(e)['actor'].actors as Record<string, { id: string; name: string }>).find(a => a.name === name)!.id;
const ALL = ['age', 'pronouns', 'looks', 'about', 'manner', 'phrases', 'traits'];

test('a record is versioned: each change is the next one, none is rewritten, and saving twice is saving once', () => {
    const e = kitchen(), a = put(e, 'card', card()), again = put(e, 'card', card(), 0, a.id);
    assert.deepEqual([a.version, again.version], [1, 1]);
    const b = put(e, 'card', card({ looks: 'Tall' }), 1, a.id); assert.equal(b.version, 2);
    const late = saveItem(e.ctx(), e.p, a.id, { kind: 'card', base: 1, body: card({ looks: 'Round' }) } as SaveItem); assert.equal(late.kind, 'changed'); assert.equal((late as { item: { version: number } }).item.version, 2);
    assert.deepEqual(readVersions(e.ctx(), e.p, a.id)!.versions.map(v => [v.version, (v.body as CardBody).looks]), [[2, 'Tall'], [1, 'Short, a wool cap']]);
    const db = new DatabaseSync(e.file); assert.throws(() => db.exec('UPDATE library_versions SET body = body'), /never rewritten/); db.close();
    assert.equal(CardBody.safeParse({ title: 'x', name: 'x', age: 17 }).success, false, 'nobody under 18');
});

test('another account\'s records are not there', () => {
    const e = kitchen(), a = put(e, 'card', card()), p = put(e, 'preset', preset({ words: [300, 600] }));
    assert.deepEqual(readLibrary(e.ctx(BLAIR), e.p).items, []); assert.equal(readVersions(e.ctx(BLAIR), e.p, a.id), null);
    assert.equal(saveItem(e.ctx(BLAIR), e.p, a.id, { kind: 'card', base: 1, body: card({ looks: 'x' }) } as SaveItem).kind, 'not-found'); assert.equal(changeItem(e.ctx(BLAIR), e.p, a.id, { archived: true }).kind, 'not-found'); assert.equal(deleteItem(e.ctx(BLAIR), e.p, a.id), false);
    const theirs = createStory(e.ctx(BLAIR), e.p, { title: 'Theirs', createKey: null, template: 'full', start: { you: 'Bo', place: 'Pier' } }).id, head = viewStory(e.ctx(BLAIR), e.p, theirs)!.head;
    assert.equal(previewCard(e.ctx(BLAIR), e.p, theirs, { card: a.id, version: 1, who: null, expectedHead: head }).kind, 'refused'); assert.equal(usePreset(e.ctx(BLAIR), e.p, theirs, { id: p.id, version: 1 }).kind, 'refused');
    assert.throws(() => createStory(e.ctx(BLAIR), e.p, { title: 'x', createKey: null, template: 'full', start: { persona: { id: put(e, 'persona', persona()).id, version: 1 } } }), CreateRefused);
    // Someone who only plays along sees nothing of who was written from what.
    const db = new DatabaseSync(e.file); db.prepare("INSERT INTO story_members (story_id, account_id, role) VALUES (?, ?, 'player')").run(e.story, BLAIR); db.close();
    assert.equal(readCast(e.ctx(BLAIR), e.p, e.story), null); assert.equal(sceneOf(e.ctx(BLAIR), e.p, e.story, null), null); assert.equal(readAi(e.ctx(BLAIR), e.p, e.story)!.preset, null);
    assert.equal(useCard(e.ctx(BLAIR), e.p, e.story, { ...e.cmd(), card: a.id, version: 1, who: null, parts: ['looks'], here: false }, e.publish).kind, 'refused');
});

test('a card becomes someone in the story, in one change that can be undone, on this branch only', () => {
    const e = kitchen(), c = put(e, 'card', card()), before = e.view(), p = look(e, c, 1, null);
    assert.deepEqual(p.parts.map(x => [x.part, x.how, x.now]), ['name', ...ALL].map(k => [k, 'new', null]), 'nothing is there yet'); assert.equal(e.view().head, before.head, 'looking writes nothing');
    const fork = forkStory(e.ctx(), e.p, e.story, { ...e.cmd(), atSeq: Number(/^s(\d+)/.exec(e.view().head)![1]), makeCurrent: false }, e.publish); assert.equal(fork.kind, 'forked');
    const cmd = e.cmd(), ask = { ...cmd, card: c.id, version: 1, who: null, parts: ALL, here: true }, r = useCard(e.ctx(), e.p, e.story, ask, e.publish); assert.equal(r.kind, 'committed', JSON.stringify(r));
    const same = useCard(e.ctx(), e.p, e.story, ask, e.publish); assert.equal(same.kind === 'committed' && same.duplicate, true, 'sent twice it is done once');
    const w = world(e), kit = who(e, 'Kit Marlow');
    assert.deepEqual([w['person'].people[kit].description, w['person'].people[kit].profile, w['profile'].persons[kit].age, w['voice'].voices[kit].phrases, w['profile'].personas[kit].core], ['Short, a wool cap', 'Runs the ferry kiosk.\nHates mornings.', 34, ['right you are', 'not today'], { traits: 'patient, stubborn' }]);
    assert.ok(e.view().scene!.people.some(x => x.name === 'Kit Marlow'), 'and is here');
    const u = readCast(e.ctx(), e.p, e.story)!.used; assert.deepEqual(u.map(x => [x.who.name, x.version, x.newest, x.since]), [['Kit Marlow', 1, 1, []]]);
    assert.match((take(e, c, 1, null, ['looks']) as { reason: string }).reason, /called Kit Marlow already/);
    switchBranch(e.ctx(), e.p, e.story, (fork as { branchId: string }).branchId, e.cmd(), e.publish);
    assert.deepEqual([readCast(e.ctx(), e.p, e.story)!.used, e.view().scene!.people.some(x => x.name === 'Kit Marlow')], [[], false], 'the other branch is as it was');
    switchBranch(e.ctx(), e.p, e.story, before.branch.id, e.cmd(), e.publish);
    assert.equal(undoEvent(e.ctx(), e.p, e.story, { ...e.cmd(), seq: e.view().undo!.seq }, e.publish).kind, 'committed'); assert.deepEqual([readCast(e.ctx(), e.p, e.story)!.used, e.view().scene!.people.some(x => x.name === 'Kit Marlow')], [[], false]);
});

test('a later version changes nothing by itself; what the story made of someone is named, not told, and only what is chosen is written', () => {
    const e = kitchen(), c = put(e, 'card', card()); assert.equal(take(e, c, 1, null, ALL, true).kind, 'committed'); const kit = who(e, 'Kit Marlow');
    e.run(op('person.set', { who: 'Kit Marlow', description: 'A SECRET scar now' }), op('profile.persona', { who: 'Kit Marlow', core: { traits: 'patient, stubborn' }, situations: { hurt: 'goes quiet' } }));
    put(e, 'card', card({ looks: 'Short, a felt hat', about: 'Runs the ferry kiosk.', values: 'keeps their word' }), 1, c.id);
    const u = readCast(e.ctx(), e.p, e.story)!.used[0]!; assert.deepEqual([u.version, u.newest, u.since], [1, 2, ['looks']]);
    const v = look(e, c, 2, kit), how = Object.fromEntries(v.parts.map(x => [x.part, x.how]));
    assert.deepEqual(how, { name: 'same', age: 'same', pronouns: 'same', looks: 'story', about: 'card', manner: 'same', phrases: 'same', traits: 'same', values: 'new' });
    assert.ok(!JSON.stringify(v).includes('SECRET')); assert.equal(v.parts.find(x => x.part === 'about')!.now, 'Runs the ferry kiosk. Hates mornings.');
    assert.equal(take(e, c, 2, kit, ['about', 'values']).kind, 'committed'); const w = world(e);
    assert.deepEqual([w['person'].people[kit].description, w['person'].people[kit].profile, w['profile'].personas[kit].core, w['profile'].personas[kit].situations], ['A SECRET scar now', 'Runs the ferry kiosk.', { traits: 'patient, stubborn', values: 'keeps their word' }, { hurt: 'goes quiet' }]);
    assert.deepEqual(readCast(e.ctx(), e.p, e.story)!.used.map(x => [x.version, x.since]), [[2, ['looks']]]);
    // Deleted from the library, the story keeps what it took.
    assert.equal(deleteItem(e.ctx(), e.p, c.id), true); assert.deepEqual([readCast(e.ctx(), e.p, e.story)!.used[0]!.newest, world(e)['person'].people[kit].profile], [null, 'Runs the ferry kiosk.']);
});

test('people the character does not know of cannot be found out through a card', () => {
    const e = kitchen(), c = put(e, 'card', card()); e.run(op('actor.create', { name: 'Hidden Harper' }));
    assert.deepEqual(readCast(e.ctx(), e.p, e.story)!.people.map(x => x.name), ['Robin Vale']);
    const r = previewCard(e.ctx(), e.p, e.story, { card: c.id, version: 1, who: who(e, 'Hidden Harper'), expectedHead: e.view().head }); assert.equal(r.kind, 'refused'); assert.ok(!JSON.stringify(r).includes('Harper'));
});

test('a persona is whom one plays: into a story that is there, and as the start of a new one', () => {
    const e = kitchen(), x = put(e, 'persona', persona()), c = put(e, 'card', card()), sam = who(e, 'Sam Reed');
    assert.match((take(e, x, 1, who(e, 'Robin Vale'), ['looks']) as { reason: string }).reason, /whom you play/); assert.match((take(e, c, 1, sam, ['looks']) as { reason: string }).reason, /Use a persona/);
    e.run(op('person.set', { who: 'Sam Reed', description: 'Freckles' })); assert.equal(look(e, x, 1, sam).parts.find(p => p.part === 'looks')!.now, 'Freckles', 'of oneself everything is said');
    assert.equal(take(e, x, 1, sam, ['name', 'looks', 'about']).kind, 'committed'); assert.deepEqual([e.view().scene!.you.name, readCast(e.ctx(), e.p, e.story)!.own!.looks], ['Ada Birch', 'Grey braid']);
    const s = createStory(e.ctx(), e.p, { title: 'Air', createKey: null, template: 'full', start: { persona: { id: x.id, version: 1 }, place: 'Hangar', at: '2026-05-04T09:00' } }), v = viewStory(e.ctx(), e.p, s.id)!, cast = readCast(e.ctx(), e.p, s.id)!;
    assert.deepEqual([v.scene?.you?.name, v.scene?.place?.name, cast.own!.age, cast.own!.about, cast.used.map(u => [u.kind, u.version])], ['Ada Birch', 'Hangar', 41, 'A retired pilot.', [['persona', 1]]]);
    const t = createStory(e.ctx(), e.p, { title: 'Air 2', createKey: null, template: 'full', start: { persona: { id: x.id, version: 1 }, you: 'Ada B.' } }); assert.equal(viewStory(e.ctx(), e.p, t.id)!.scene?.you?.name, 'Ada B.');
    const g = given(CATALOG, sceneOf(e.ctx(), e.p, s.id, null)!.scene, null, null); assert.ok(g.groups.some(l => l.lines.some(y => y.text.includes('A retired pilot.'))), 'the storyteller is told who is played');
});

test('settings in layers: the standard, a preset at one version, the story\'s own; and new stories start with the standard preset', () => {
    const e = kitchen(), a = put(e, 'preset', preset({ words: [300, 600], style: 'Slow, with weather.' })), ai = (s = e.story) => readAi(e.ctx(), e.p, s)!;
    assert.deepEqual([ai().from['background'], ai().from['words'], ai().settings.style], ['story', 'standard', '']);
    assert.equal(usePreset(e.ctx(), e.p, e.story, { id: a.id, version: 1 }).kind, 'ok');
    assert.deepEqual([ai().settings.words, ai().settings.style, ai().settings.background, ai().from['words'], ai().from['background'], ai().from['track'], ai().preset], [[300, 600], 'Slow, with weather.', false, 'preset', 'story', 'standard', { id: a.id, version: 1, title: 'Long evenings', newest: 1 }]);
    saveAi(e.ctx(), e.p, e.story, { ...ai().settings, words: [100, 200] }); assert.equal(ai().from['words'], 'story');
    put(e, 'preset', preset({ words: [700, 900] }), 1, a.id); assert.deepEqual([ai().preset!.newest, ai().inherited.words], [2, [300, 600]], 'a new version waits to be chosen');
    saveAi(e.ctx(), e.p, e.story, { ...ai().settings, words: [300, 600] }); assert.equal(ai().from['words'], 'preset', 'set back, it follows the preset again');
    assert.equal(usePreset(e.ctx(), e.p, e.story, { id: a.id, version: 2 }).kind, 'ok'); assert.deepEqual([ai().settings.words, ai().settings.style], [[700, 900], '']);
    // A file carries them, and what cannot be in one is left out.
    const f = exportStory(e.ctx(), e.p, e.story) as { file: any }, back = importStory(e.ctx(BLAIR), e.p, JSON.parse(JSON.stringify(f.file)), null); assert.equal(back.kind, 'ok');
    assert.deepEqual(readAi(e.ctx(BLAIR), e.p, (back as any).receipt.story.id)!.settings.words, [700, 900]);
    e.p.direction.saveSettings(e.story, { words: 'many', track: 0, preset: { id: 'x', version: 1, title: 'y', values: { words: [9, 1], style: 'ok' } } } as never); assert.deepEqual(ai().settings, { ...AI_DEFAULTS, style: 'ok' });
    // The one new stories start with; one put away is not.
    assert.equal(changeItem(e.ctx(), e.p, a.id, { standard: true }).kind, 'ok'); const n = createStory(e.ctx(), e.p, { title: 'New', createKey: null, template: 'blank' }).id; assert.deepEqual([ai(n).settings.words, ai(n).from['words']], [[700, 900], 'preset']);
    const b = put(e, 'preset', preset({ edit: false }, 'Other')); changeItem(e.ctx(), e.p, b.id, { standard: true }); assert.deepEqual(readLibrary(e.ctx(), e.p).items.filter(x => x.standard).map(x => x.id), [b.id], 'one at a time');
    changeItem(e.ctx(), e.p, b.id, { archived: true }); assert.equal(readLibrary(e.ctx(), e.p).items.some(x => x.standard), false); assert.equal(changeItem(e.ctx(), e.p, b.id, { standard: true }).kind, 'refused');
    deleteItem(e.ctx(), e.p, a.id); assert.deepEqual([ai().settings.style, ai(n).settings.words, ai(n).preset!.newest], ['ok', [700, 900], null], 'deleting it changes no story');
});

test('what a reply was written from: what the character may know in words, the rest as a number', async () => {
    const e = kitchen(), a = put(e, 'preset', preset({ style: 'Dry and short.' })); usePreset(e.ctx(), e.p, e.story, { id: a.id, version: 1 });
    e.run(op('knowledge.add', { text: 'The key is under the pot', knownBy: ['Sam Reed'] }), op('knowledge.add', { text: 'The SECRET cellar floods', knownBy: ['Robin Vale'] }), op('goal.set', { who: 'Robin Vale', title: 'SECRET sell the gallery' }), op('actor.create', { name: 'Hidden Harper' }), op('place.create', { name: 'Hidden cellar' }), op('person.set', { who: 'Robin Vale', mood: 'SECRET dread' }));
    const t = await e.turn('I look for the key under the pot.'), x = sceneOf(e.ctx(), e.p, e.story, t.reply.id)!, g = given(CATALOG, x.scene, x.trace, null), all = JSON.stringify(g);
    assert.ok(g.sent && g.rules.some(r => r.includes('Dry and short.'))); assert.ok(g.groups.some(y => y.lines.some(l => l.text.includes('under the pot') && l.given)), all);
    for (const no of ['SECRET', 'Harper', 'cellar']) assert.ok(!all.includes(no), `${no} stays untold`);
    assert.ok(g.unseen > 0); assert.deepEqual(g.steps.map(s => s.does).slice(0, 2), ['write', 'read']); assert.ok(g.room!.used > 0);
    // The next one: nothing is sent, nothing is written.
    const head = e.view().head, n = sceneOf(e.ctx(), e.p, e.story, null)!, next = given(CATALOG, n.scene, n.trace, { model: 'm', contextTokens: 100_000, maxOutput: 4000 });
    assert.deepEqual([next.sent, next.model, next.fits, next.steps, next.talk.of, e.view().head], [false, 'm', true, [], 2, head]); assert.ok(!JSON.stringify(next).includes('SECRET'));
    assert.equal(sceneOf(e.ctx(), e.p, e.story, id()), null);
});
