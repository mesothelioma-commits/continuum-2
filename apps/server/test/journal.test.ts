// The journal through the real pipeline (P10.2-4, UX09.05): 9.5A, 9.5B, private notes, and what is left out.
import test from 'node:test';
import assert from 'node:assert/strict';
import { JournalView, LivedPage, LivedQuery, SaveNote } from '@cn2/contracts';
import { deleteNote, exportStory, forkStory, importStory, readJournal, readLived, saveNote, switchBranch, worldCommand, type JournalAct } from '@cn2/application';
import { ALEX, BLAIR, NOTHING, id, op, read, setup } from './play.ts';

type E = ReturnType<typeof setup>;
const SAM = 'Sam Reed', ROBIN = 'Robin Vale', JO = 'Jo Park';
const quiet = { narrate: { text: 'x' }, extract: NOTHING };
const journal = (e: E, who = ALEX) => JournalView.parse(readJournal(e.ctx(who), e.p, e.story));
const lived = (e: E, q: object = {}) => LivedPage.parse(readLived(e.ctx(), e.p, e.story, LivedQuery.parse(q)));
const use = (e: E, a: JournalAct) => worldCommand(e.ctx(), e.p, e.story, { commandId: id(), expectedHead: e.view().head, ...a }, e.publish);
const goal = (g: Partial<Extract<JournalAct, { op: 'goal' }>>): JournalAct => ({ op: 'goal', goal: null, title: null, motive: null, deadline: null, state: null, why: '', ...g });
const refusal = (r: ReturnType<typeof use>) => { assert.equal(r.kind, 'refused'); return r.kind === 'refused' ? r.reason : ''; };
const write = (e: E, n: object, at: string = id(), who = ALEX) => { const r = saveNote(e.ctx(who), e.p, e.story, at, SaveNote.parse({ rev: 0, ...n })); assert.equal(r.kind, 'ok', JSON.stringify(r)); if (r.kind !== 'ok') throw new Error(); return r.note; };

test('9.5A: that the mug is Sam’s and that Robin has it stand side by side; neither is a contradiction', async () => {
    const e = setup({ narrate: { text: 'Robin turns the mug. “This is yours,” Robin says.' }, extract: read({ kind: 'knowledge.add', payload: { text: 'The blue mug belongs to Sam', knownBy: [SAM, ROBIN] }, quote: 'This is yours' }) });
    e.run(op('item.update', { item: 'blue mug', owner: SAM }));
    const t = await e.turn('I nod at the mug.');
    const known = lived(e, { part: 'known', q: 'mug' }).entries; assert.deepEqual(known.map(x => [x.kind, x.text, x.source.line]), [['know', 'The blue mug belongs to Sam', t.reply.id]]);
    e.run(op('item.give', { item: 'blue mug', to: SAM })); e.run(op('item.give', { item: 'blue mug', to: ROBIN }));
    assert.deepEqual(lived(e, { kind: 'thing' }).entries.map(x => [x.text, x.who.map(w => w.name), x.thing!.name]), [['Got the blue mug from Robin Vale', [ROBIN], 'blue mug'], ['Passed the blue mug to Robin Vale', [ROBIN], 'blue mug']]);
    assert.equal(lived(e, { part: 'known', q: 'mug' }).entries.length, 1); assert.deepEqual(e.reviews(), []);
});

test('9.5B: months narrowed to one person, in stretches; the place of one entry is found again, whatever is read after it', () => {
    const e = setup(quiet); e.run(op('actor.create', { name: JO }), op('place.create', { name: 'Pier' }), op('place.move', { actor: JO, to: 'Pier' }));
    for (let i = 0; i < 40; i++) e.run(op('clock.advance', { minutes: 2 * 1440 }), op('place.move', { actor: SAM, to: i % 2 ? 'Gallery' : 'Pier' }));
    const j = journal(e), jo = j.people.find(p => p.name === JO)!; assert.deepEqual([j.days!.first, j.days!.last], ['2026-03-02', '2026-05-21']);
    const all = lived(e, { who: jo.id, lines: 200 }); assert.equal(all.entries.length, 20); assert.ok(all.entries.every(x => x.place!.name === 'Pier')); assert.ok(lived(e, { lines: 200 }).entries.length > 40);
    const last = lived(e, { who: jo.id, lines: 6 }); assert.deepEqual([last.entries.length, last.earlier, last.later], [6, 14, 0]);
    const before = lived(e, { who: jo.id, lines: 6, before: last.entries[0]!.id }); assert.deepEqual([before.earlier, before.later], [8, 6]);
    assert.deepEqual([...before.entries, ...last.entries].map(x => x.id), all.entries.slice(8).map(x => x.id)); assert.deepEqual(lived(e, { who: jo.id, lines: 6, after: before.entries.at(-1)!.id }).entries, last.entries);
    const it = before.entries[2]!; e.run(op('clock.advance', { minutes: 1440 }), op('place.move', { actor: SAM, to: 'Pier' }));
    const again = lived(e, { who: jo.id, lines: 6, around: it.id }); assert.ok(again.entries.some(x => x.id === it.id)); assert.equal(again.gone, false);
    assert.deepEqual(lived(e, { from: '2026-04-01', to: '2026-04-05', lines: 200 }).entries.map(x => x.at!.slice(0, 10)), ['2026-04-01', '2026-04-03', '2026-04-05']);
    assert.equal(lived(e, { around: 'nothing' }).gone, true); assert.equal(lived(e, { q: 'nowhere at all' }).entries.length, 0);
});

test('several days in one change: each entry says who was there then, not who is there at the end', () => {
    const e = setup(quiet), day = op('clock.advance', { minutes: 1440 }); e.run(op('actor.create', { name: JO }), op('place.create', { name: 'Pier' }), op('place.move', { actor: JO, to: 'Pier' }));
    e.run(day, op('place.move', { actor: SAM, to: 'Pier' }), day, op('place.move', { actor: SAM, to: 'Gallery' }), day, op('place.move', { actor: SAM, to: 'Kitchen' }));
    assert.deepEqual(lived(e, { kind: 'place' }).entries.slice(-3).map(x => [x.text, x.at!.slice(0, 10), x.who.map(w => w.name)]), [['Came to Pier', '2026-03-03', [JO]], ['Came to Gallery', '2026-03-04', []], ['Came to Kitchen', '2026-03-05', [ROBIN]]]);
});

test('a private note reaches no prompt, no other member and no file but its writer’s, until the narrator is told; then it can be taken back', async () => {
    const e = setup(quiet), me = e.view().scene!.you.id, robin = journal(e).people.find(p => p.name === ROBIN)!;
    e.store.stories.role(e.story, BLAIR);
    const n = write(e, { text: 'SECRET-plan: ask about the key', tags: ['plan', 'plan'], who: [robin.id, 'nobody'], remind: '2026-03-04T10:00' });
    assert.deepEqual([n.rev, n.tags, n.who, n.told, n.at], [1, ['plan'], [robin], null, '2026-03-02T15:01:00']);
    const prompt = async () => { await e.turn('I wait.'); return JSON.stringify(e.models.calls.filter(c => c.purpose === 'narrate').at(-1)!.messages); };
    assert.ok(!(await prompt()).includes('SECRET')); assert.ok(!JSON.stringify(e.view()).includes('SECRET')); assert.equal(readJournal(e.ctx(BLAIR), e.p, e.story), null);
    assert.deepEqual(saveNote(e.ctx(BLAIR), e.p, e.story, n.id, SaveNote.parse({ rev: 1, text: 'mine now' })), { kind: 'not-found' }); assert.equal(deleteNote(e.ctx(BLAIR), e.p, e.story, n.id), false);
    assert.deepEqual(journal(e).coming.map(c => [c.kind, c.title, c.at, c.state]), [['note', 'SECRET-plan: ask about the key', '2026-03-04T10:00:00', 'set']]);
    const main = e.view().branch.id; assert.equal(forkStory(e.ctx(), e.p, e.story, { commandId: id(), expectedHead: e.view().head, atSeq: Number(/^s(\d+)/.exec(e.view().head)![1]), makeCurrent: true }, e.publish).kind, 'forked');
    assert.equal(use(e, { op: 'tell', note: n.id, how: 'always' }).kind, 'committed'); assert.ok((await prompt()).includes('SECRET')); assert.deepEqual(journal(e).notes[0]!.told, { text: n.text, always: true });
    write(e, { rev: 1, text: 'SECRET-plan: ask about the lock' }, n.id); assert.equal(journal(e).notes[0]!.told!.text, n.text, 'the narrator knows the old words until told again');
    assert.equal(use(e, { op: 'tell', note: n.id, how: 'when' }).kind, 'committed'); assert.deepEqual(journal(e).notes[0]!.told, { text: 'SECRET-plan: ask about the lock', always: false });
    // Told on this branch only; the note itself is on both.
    switchBranch(e.ctx(), e.p, e.story, main, { expectedHead: e.view().head }, e.publish); assert.equal(journal(e).notes[0]!.told, null); assert.ok(!(await prompt()).includes('SECRET'), 'on main');
    assert.equal(use(e, { op: 'tell', note: n.id, how: 'when' }).kind, 'committed'); assert.equal(use(e, { op: 'tell', note: n.id, how: null }).kind, 'committed'); assert.ok(!(await prompt()).includes('SECRET')); assert.equal(use(e, { op: 'tell', note: n.id, how: 'when' }).kind, 'committed', 'and told again');
    assert.match(refusal(use(e, { op: 'tell', note: write(e, { text: 'y'.repeat(700) }).id, how: 'when' })), /600 characters.*700/); assert.match(refusal(use(e, { op: 'tell', note: id(), how: 'when' })), /not here any more/);
    assert.ok(me);
});

test('notes: saved over the version they were written from, once however often it is asked; a line can be marked', async () => {
    const e = setup(quiet), t = await e.turn('I wait.'), at = id(), n = write(e, { line: t.reply.id }, at);
    assert.equal(n.quote, 'x'); assert.deepEqual([n.text, n.line, write(e, { line: t.reply.id }, at).rev], ['', t.reply.id, 1]); assert.equal(write(e, { rev: 1, text: 'here', line: t.reply.id }, at).rev, 2);
    const late = saveNote(e.ctx(), e.p, e.story, at, SaveNote.parse({ rev: 1, text: 'there' })); assert.equal(late.kind, 'changed'); assert.equal(late.kind === 'changed' && late.note.text, 'here');
    assert.equal(saveNote(e.ctx(), e.p, e.story, id(), SaveNote.parse({ rev: 0, line: id() })).kind, 'refused'); assert.equal(SaveNote.safeParse({ rev: 0, text: '  ' }).success, false);
    const x = exportStory(e.ctx(), e.p, e.story); assert.ok(x.kind === 'ok' && x.file.story.journal!.length === 1);
    const back = x.kind === 'ok' ? importStory(e.ctx(), e.p, JSON.parse(JSON.stringify(x.file)), null) : null; assert.ok(back?.kind === 'ok');
    const copy = JournalView.parse(readJournal(e.ctx(), e.p, back.receipt.story.id)).notes[0]!; assert.equal(copy.text, 'here'); assert.notEqual(copy.id, at); assert.ok(copy.line && copy.line !== t.reply.id);
    assert.equal(deleteNote(e.ctx(), e.p, e.story, at), true); assert.deepEqual(journal(e).notes, []); assert.equal(JournalView.parse(readJournal(e.ctx(), e.p, back.receipt.story.id)).notes.length, 1);
});

test('goals: set, put off, taken up again and settled, each step kept; what is due is in what is coming', () => {
    const e = setup(quiet); assert.equal(use(e, goal({ title: 'Learn to sail', motive: 'the sea', deadline: '2026-03-10T12:00' })).kind, 'committed');
    let [g] = journal(e).goals; assert.deepEqual([g!.title, g!.motive, g!.status, g!.source!.story], ['Learn to sail', 'the sea', 'open', false]); assert.deepEqual(journal(e).coming.map(c => [c.kind, c.at]), [['goal', '2026-03-10T12:00:00']]);
    assert.match(refusal(use(e, goal({ title: 'learn to sail' }))), /already/); assert.match(refusal(use(e, goal({ goal: 'x', state: 'done' }))), /not one of your goals/);
    for (const [state, coming] of [['paused', 0], ['open', 1], ['done', 0], ['open', 1], ['dropped', 0]] as const) { assert.equal(use(e, goal({ goal: g!.id, state, why: state === 'paused' ? 'too cold' : '' })).kind, 'committed'); g = journal(e).goals[0]; assert.equal(g!.status, state); assert.equal(journal(e).coming.length, coming); }
    assert.deepEqual(g!.history.map(h => h.text), ['Put off: too cold', 'Taken up again', 'Done', 'Taken up again', 'Let go']);
    e.run(op('goal.set', { who: ROBIN, title: 'SECRET-goal', deadline: '2026-03-10' })); assert.ok(!JSON.stringify(journal(e)).includes('SECRET'));
});

test('coming: what was asked, agreed, dated on their page and lent; a thread and a plan only when the story said them', async () => {
    const e = setup({ narrate: { text: '“Dinner at eight tonight,” says Robin. Who sent that letter?' }, extract: read({ kind: 'schedule.add', payload: { title: 'Dinner', at: '2026-03-02T20:00' }, quote: 'Dinner at eight tonight' }, { kind: 'story.thread', payload: { title: 'Who sent the letter' }, quote: 'Who sent that letter?' }) });
    e.run(op('schedule.add', { title: 'SECRET-raid', at: '2026-03-02T21:00' }), op('story.thread', { title: 'SECRET-thread' }), op('memory.add', { text: 'SECRET-memory of Sam' }), op('item.lend', { item: 'blue mug', to: SAM, until: 4 * 1440 }));
    const t = await e.turn('I ask about dinner.');
    e.run(op('goal.set', { who: ROBIN, title: 'walk the pier', needs: { with: [SAM] } })); e.run(op('goal.ask', { goal: 'walk the pier', at: '2026-03-03T17:00' }));
    let j = journal(e); assert.deepEqual(j.coming.map(c => [c.kind, c.title, c.state, c.source?.line ?? null]), [['plan', 'Dinner', 'set', t.reply.id], ['meeting', 'walk the pier', 'waiting', null], ['loan', 'blue mug, back to Robin Vale', 'set', null]]);
    assert.deepEqual(j.threads.map(x => [x.title, x.status]), [['Who sent the letter', 'open']]); assert.equal(use(e, { op: 'thread', thread: j.threads[0]!.id, state: 'done' }).kind, 'committed'); assert.equal(journal(e).threads[0]!.status, 'done');
    e.run(op('clock.advance', { minutes: 6 * 60 })); j = journal(e); assert.equal(j.coming[0]!.state, 'late'); assert.deepEqual(j.coming.filter(c => c.kind === 'loan').map(c => c.title), ['blue mug, back to Robin Vale']);
    const all = JSON.stringify([j, lived(e, { lines: 200 }), lived(e, { part: 'known', lines: 200 })]); assert.ok(!all.includes('SECRET'), all.match(/.{60}SECRET.{20}/)?.[0]);
});

test('left out: what others know, how another’s body is right now, what was taken out or put right by hand, and a text that has not come yet', () => {
    const e = setup(quiet); e.run(op('knowledge.add', { text: 'SECRET-robin knows', knownBy: [ROBIN] }), op('knowledge.add', { text: 'SECRET when erect', about: ROBIN, zone: 'hips', knownBy: [SAM] }), op('knowledge.add', { text: 'Robin has a scar on the hip', about: ROBIN, zone: 'hips', knownBy: [SAM] }), op('knowledge.add', { text: 'SECRET-wrong', knownBy: [SAM] }), op('knowledge.add', { text: 'SECRET-typo', knownBy: [SAM] }), op('knowledge.believe', { who: ROBIN, text: 'SECRET-belief' }));
    e.run(op('knowledge.remove', { fact: 'SECRET-wrong' })); e.run(op('knowledge.update', { fact: 'SECRET-typo', text: 'The shop shuts at nine' })); e.run(op('knowledge.reveal', { fact: 'SECRET-robin knows', to: JO_OR(e) }));
    const all = JSON.stringify([journal(e), lived(e, { lines: 200 }), lived(e, { part: 'known', lines: 200 })]); assert.ok(!all.includes('SECRET'), all.match(/.{60}SECRET.{20}/)?.[0]);
    assert.deepEqual(lived(e, { kind: 'learned' }).entries.map(x => [x.text, x.private]), [['Robin has a scar on the hip', true], ['The shop shuts at nine', false]]); assert.deepEqual(lived(e, { part: 'known' }).entries.map(x => x.text).sort(), ['Robin has a scar on the hip', 'The shop shuts at nine']);
});
const JO_OR = (e: E) => { e.run(op('actor.create', { name: JO })); return JO; };
