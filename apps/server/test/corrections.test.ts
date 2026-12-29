// A change in words, and putting a wrong fact right from its page (P10.3-1): INT-09, INT-10, Early-T08, 11-T12.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyPreview, previewCommand, previewCorrection, previewReview, readChoices, readPerson, readThing, undoEvent, viewStory, PREVIEW_MINUTES } from '@cn2/application';
import type { ChangeWords, Correction } from '@cn2/contracts';
import { BLAIR, id, mk, op, read, setup } from './play.ts';

type E = ReturnType<typeof setup>;
const names = (e: E) => new Map([...Object.values((e.state().world['actor'] as { actors: Record<string, { id: string; name: string }> }).actors), ...Object.values((e.state().world['item'] as { items: Record<string, { id: string; name: string }> }).items), ...Object.values((e.state().world['place'] as { places: Record<string, { id: string; name: string }> }).places)].map(x => [x.name, x.id]));
const at = (e: E, n: string) => names(e).get(n)!;
const correct = (e: E, of: Correction['of'], head = e.view().head, who?: string) => previewCorrection(e.ctx(who), e.p, e.story, { expectedHead: head, of });
const seen = (r: ReturnType<typeof correct>) => { assert.equal(r.kind, 'preview', JSON.stringify(r)); return r as Extract<typeof r, { kind: 'preview' }>; };
const say = (w: ChangeWords) => w.rows.map(r => `${r.name}|${r.what}|${r.was ?? '-'}|${r.then ?? '-'}`);
const apply = (e: E, token: string, commandId = id()) => applyPreview(e.ctx(), e.p, e.story, { commandId, token }, e.publish);
const give = { kind: 'item.give', payload: { item: 'blue mug', to: 'Sam Reed' }, quote: 'Robin hands Sam the blue mug.' };

test('INT-10: who holds the mug is traced to its line, put right in words, and undone; the owner, the line and the history stay', async () => {
    const e = setup({ narrate: { text: 'Robin hands Sam the blue mug.' }, extract: read(give) }), t = await e.turn('I hold out my hand.'), mug = at(e, 'blue mug'), robin = at(e, 'Robin Vale');
    const before = readThing(e.ctx(), e.p, e.story, mug)!, count = e.p.history.events(e.view().branch.id).length;
    assert.deepEqual([before.where[0]!.name, before.owner!.name, before.source!.line], ['Sam Reed', 'Robin Vale', t.reply.id]);
    const choices = readChoices(e.ctx(), e.p, e.story, mug)!; assert.ok(choices.where.some(w => w.how === 'carried' && w.id === robin));
    const r = seen(correct(e, { kind: 'thing', id: mug, set: { where: { how: 'carried', id: robin } } }));
    assert.deepEqual([say(r.words), r.words.more], [['blue mug|Where|with you|with Robin Vale'], false]);
    assert.equal(e.view().head, before.head, 'nothing is written by looking');
    assert.equal(apply(e, r.token).kind, 'committed');
    const after = readThing(e.ctx(), e.p, e.story, mug)!, events = e.p.history.events(e.view().branch.id);
    assert.deepEqual([after.where[0]!.name, after.owner!.name, after.source!.line, after.source!.story], ['Robin Vale', 'Robin Vale', null, false], 'set by hand now');
    assert.equal(events.length, count + 1); assert.equal(e.view().messages.at(-1)!.text, 'Robin hands Sam the blue mug.');
    const undo = e.view().undo!; assert.equal(undo.what, 'change');
    assert.equal(undoEvent(e.ctx(), e.p, e.story, { ...e.cmd(), seq: undo.seq }, e.publish).kind, 'committed');
    const back = readThing(e.ctx(), e.p, e.story, mug)!; assert.deepEqual([back.where[0]!.name, back.source!.line], ['Sam Reed', t.reply.id]);
});

test('INT-09, Early-T08: a preview that is out of date, too old or used once more changes nothing; a new one shows how things are now', () => {
    const e = setup({}), mug = at(e, 'blue mug'), sam = at(e, 'Sam Reed'), robin = at(e, 'Robin Vale'), kitchen = at(e, 'Kitchen'), of = { kind: 'thing', id: mug, set: { where: { how: 'carried', id: sam } } } as const;
    const first = seen(correct(e, of)); assert.deepEqual(say(first.words), ['blue mug|Where|with Robin Vale|with you']);
    e.run(op('item.move', { item: mug, to: { kind: 'place', ref: kitchen } }));
    const head = e.view().head, n = () => e.p.history.events(e.view().branch.id).length, had = n();
    assert.equal(apply(e, first.token).kind, 'stale'); assert.equal(correct(e, of, `s1@${e.view().branch.id}`).kind, 'stale'); assert.deepEqual([e.view().head, n()], [head, had]);
    const second = seen(correct(e, of)); assert.deepEqual(say(second.words), ['blue mug|Where|in Kitchen|with you'], 'the facts as they are now, the same proposal');
    e.clock.advance((PREVIEW_MINUTES + 1) * 60_000);
    const old = apply(e, second.token); assert.ok(old.kind === 'refused' && /expired/.test(old.reason)); assert.equal(n(), had);
    const third = seen(correct(e, of)), c = id(), done = apply(e, third.token, c); assert.equal(done.kind, 'committed');
    assert.deepEqual(apply(e, third.token, c), { ...done, duplicate: true }, 'a lost answer asked for again'); assert.equal(apply(e, third.token).kind, 'refused'); assert.equal(n(), had + 1);
    // Check the revision before interpreting the proposal against newer facts.
    assert.equal(correct(e, of, head).kind, 'stale', 'even when the proposed change has since happened');
    const same = correct(e, of); assert.ok(same.kind === 'refused' && /already/.test(same.reason)); assert.equal(correct(e, { kind: 'thing', id: mug, set: { where: { how: 'carried', id: robin } } }).kind, 'preview');
});

test('a thing\'s name, owner, description, condition and number, and taking it out; only for the owner and only where it can be', () => {
    const e = setup({}), mug = at(e, 'blue mug'), sam = at(e, 'Sam Reed'), thing = (set: Extract<Correction['of'], { kind: 'thing' }>['set'], who?: string) => correct(e, { kind: 'thing', id: mug, set }, undefined, who);
    const r = seen(thing({ name: 'green mug', owner: sam, detail: 'A chip on the rim.', condition: 'clean', count: 2 }));
    assert.deepEqual(say(r.words).sort(), ['green mug|Belongs to|Robin Vale|Sam Reed', 'green mug|Condition|-|clean', 'green mug|Description|-|A chip on the rim.', 'green mug|How many|1|2', 'green mug|Name|blue mug|green mug']);
    assert.equal(apply(e, r.token).kind, 'committed');
    const none = seen(thing({ owner: null })); assert.deepEqual(say(none.words), ['green mug|Belongs to|Sam Reed|Nobody you can tell']);
    const gone = seen(thing({ gone: true })); assert.deepEqual(say(gone.words), ['green mug||with Robin Vale|-']);
    assert.deepEqual([thing({ where: { how: 'in', id: mug } }).kind, thing({ where: { how: 'place', id: id() } }).kind, thing({ owner: id() }).kind], ['refused', 'refused', 'refused']);
    assert.equal(thing({ name: 'x' }, BLAIR).kind, 'not-found'); assert.equal(readChoices(e.ctx(BLAIR), e.p, e.story, mug), null);
    assert.equal(correct(e, { kind: 'thing', id: id(), set: { name: 'x' } }).kind, 'not-found');
});

test('every kind of fact on a person\'s page that is a matter of words is put right or taken out from there; the rest says so', () => {
    const e = setup({}), sam = at(e, 'Sam Reed'), robin = at(e, 'Robin Vale');
    e.run(op('person.set', { who: 'Sam Reed', mood: 'calm', posture: 'sitting' }), op('person.set', { who: 'Robin Vale', appearance: 'a tight smile' }), op('profile.person', { who: 'Sam Reed', age: 31, pronouns: 'they/them' }), op('trait.set', { who: 'Sam Reed', group: 'Habits: small', name: 'coffee', value: 'black' }),
        op('mark.add', { on: 'Sam Reed', what: 'ink', where: 'left hand' }), op('knowledge.add', { text: 'Robin Vale has a sister', knownBy: ['Sam Reed'] }), op('knowledge.believe', { who: 'Sam Reed', text: 'Robin Vale is tired' }), op('skill.set', { who: 'Sam Reed', skill: 'cooking', level: 45 }));
    const page = (who: string) => readPerson(e.ctx(), e.p, e.story, who)!, fact = (who: string, text: string) => page(who).facts.find(f => f.text === text)!;
    const put = (who: string, was: string, text: string) => { const f = fact(who, was); assert.ok(f, was); return correct(e, { kind: 'person', id: who, fact: f.id, name: f.name, text }); };
    const cases: Array<[string, string, string, string]> = [[sam, 'calm', 'restless', 'Mood'], [sam, 'they/them', 'she/her', 'Pronouns'], [sam, '31', '32', 'Age'], [sam, 'black', 'with milk', 'Coffee'], [robin, 'a tight smile', 'a wide smile', 'Looks'], [robin, 'Robin Vale has a sister', 'Robin Vale has a brother', 'What you know'], [robin, 'Robin Vale is tired', 'Robin Vale is bored', 'What you think']];
    for (const [who, was, then, what] of cases) {
        assert.equal(fact(who, was).fix, 'words', was);
        const r = seen(put(who, was, then)); assert.ok(say(r.words).some(x => x.endsWith(`|${what}|${was}|${then}`)), `${was}: ${say(r.words).join(' / ')}`);
        assert.equal(apply(e, r.token).kind, 'committed'); assert.ok(fact(who, then), then); assert.equal(fact(who, was), undefined);
        const out = seen(put(who, then, '')); assert.ok(out.words.rows.some(x => x.was === then && x.then === null), `${then} goes: ${say(out.words).join(' / ')}`);
        assert.equal(apply(e, out.token).kind, 'committed'); assert.equal(fact(who, then), undefined, then);
    }
    assert.equal(fact(sam, 'Left hand').fix, 'removal'); assert.equal(put(sam, 'Left hand', 'right hand').kind, 'refused'); const ink = seen(put(sam, 'Left hand', '')); assert.equal(apply(e, ink.token).kind, 'committed'); assert.equal(fact(sam, 'Left hand'), undefined);
    const skill = page(sam).facts.find(f => f.part === 'abilities')!; assert.equal(skill.fix, null); assert.equal(put(sam, skill.text, 'Master').kind, 'refused');
    e.run(op('profile.person', { who: 'Sam Reed', age: 31 })); for (const bad of ['old', '7']) assert.equal(put(sam, '31', bad).kind, 'refused', bad);
});

test('what the character cannot tell is never named, only that there is more to it', () => {
    const e = setup({}), sam = at(e, 'Sam Reed'), words = (...ops: ReturnType<typeof op>[]) => { const r = previewCommand(e.ctx(), e.p, e.story, { expectedHead: e.view().head, ops }); assert.equal(r.kind, 'preview', JSON.stringify(r)); return (r as Extract<typeof r, { kind: 'preview' }>).words; };
    e.run(op('actor.create', { name: 'Jo Marsh' }), op('place.move', { actor: 'Jo Marsh', to: 'Gallery' }), mk('passport', 'Jo Marsh'), op('place.create', { name: 'Crypt' }), op('place.update', { place: 'Crypt', hidden: true }), op('person.set', { who: 'Robin Vale', posture: 'standing' }));
    for (const w of [words(op('item.update', { item: 'passport', condition: 'torn' })), words(op('person.set', { who: 'Robin Vale', mood: 'jealous' })), words(op('knowledge.add', { text: 'Jo Marsh owes money', knownBy: ['Jo Marsh'] })), words(op('place.update', { place: 'Gallery', detail: 'A trapdoor' })), words(op('item.move', { item: 'passport', to: { kind: 'place', ref: 'Crypt' } }))])
        assert.deepEqual(w, { rows: [], more: true });
    const both = words(op('person.set', { who: 'Robin Vale', mood: 'jealous', posture: 'leaning' })); assert.deepEqual([say(both), both.more], [['Robin Vale|Posture|standing|leaning'], true]);
    const time = words(op('clock.advance', { minutes: 60 })); assert.deepEqual(time.rows.find(r => r.time), { kind: 'time', name: '', what: 'Time', was: '2026-03-02T15:01:00', then: '2026-03-02T16:01:00', time: true });
    const walk = words(op('place.move', { actor: 'Sam Reed', to: 'Gallery' })); assert.ok(say(walk).includes('|Where you are|Kitchen|Gallery') && say(walk).some(x => x.startsWith('Jo Marsh||-|')), say(walk).join(' / '));
    assert.equal(readThing(e.ctx(), e.p, e.story, at(e, 'passport')), null); assert.equal(readChoices(e.ctx(), e.p, e.story, at(e, 'passport')), null);
    assert.ok(!readChoices(e.ctx(), e.p, e.story, at(e, 'blue mug'))!.where.some(w => ['Jo Marsh', 'Crypt', 'passport'].includes(w.name)), 'nor a hidden place'); assert.equal(correct(e, { kind: 'thing', id: at(e, 'blue mug'), set: { where: { how: 'place', id: at(e, 'Crypt') } } }).kind, 'refused'); assert.ok(viewStory(e.ctx(), e.p, e.story)!.scene!.you.id === sam);
});

test('something held back is shown in words before it is decided', async () => {
    const e = setup({ narrate: { text: 'Robin hands Sam the red cup.' }, extract: read({ kind: 'item.give', payload: { item: 'red cup', to: 'Sam Reed' }, quote: 'Robin hands Sam the red cup.' }) });
    await e.turn('I wait.'); e.run(mk('red cup', 'Robin Vale'));
    const [r] = e.reviews(), p = previewReview(e.ctx(), e.p, e.story, r!.id, e.view().head);
    assert.ok(p.kind === 'preview'); assert.deepEqual([say(p.words), p.words.more], [['red cup|Where|with Robin Vale|with you'], false]); assert.equal(e.reviews().length, 1);
});
