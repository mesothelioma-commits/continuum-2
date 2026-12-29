// What the player's character knows of things and people (P10.2-2, U01, U04, U06): what must be there and what must not.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BASE_BUNDLE, CATALOG, knowing, type Entry } from '../src/index.ts';
import { changeBundle, emptyState, type Operation, type State } from '@cn2/core';
import { W, op, past } from './story.ts';

const thing = (name: string, kind: string, ref: string, more: object = {}) => op('item.create', { name, holder: { kind, ref }, ...more }, 2);
const move = (item: string, kind: string, ref: string, more: object = {}) => op('item.move', { item, to: { kind, ref }, ...more });
/** A world that keeps its history as a story does: one entry a step, `said` with the reply it came with. */
class S extends W {
    entries: Entry[] = [];
    step(ops: Operation[], line: string | null) { const n = this.events.length; super.do(...ops); this.entries.push({ events: this.events.slice(n), line, story: line !== null }); return this; }
    override do(...ops: Operation[]) { return this.step(ops, null); }
    said(line: string, ...ops: Operation[]) { return this.step(ops, line); }
    know() { return knowing({ seq: 1, bundle: this.bundle, world: this.world, dormant: {}, lines: [] } as unknown as State, true, this.entries); }
    item(name: string) { return this.ask<Array<{ id: string; name: string }>>('item', 'all').find(i => i.name === name)!.id; }
    thing(name: string) { return this.know().thing(this.item(name)); }
    where(name: string) { return this.thing(name)!.where.map(w => `${w.how} ${w.name}`); }
    acts(name: string) { return this.thing(name)!.actions.map(a => [a.act, a.to?.name, a.ok ? '' : a.why].filter(Boolean).join(' ')); }
    group(g: string) { return this.know().things().filter(t => t.group === g).map(t => t.name); }
    override id(name: string) { return this.ask<Array<{ id: string; name: string }>>('actor', 'all').find(a => a.name === name)!.id; }
    page(name: string) { return this.know().person(this.id(name)); }
    facts(name: string) { return this.page(name)!.facts.map(f => `${f.group}/${f.name}: ${f.text}`); }
}
/** Sam (the player's) and Robin in the lounge; Kim across town. */
const flat = () => new S().do(op('actor.create', { name: 'Sam' }), op('actor.create', { name: 'Robin' }), op('actor.create', { name: 'Kim' }),
    op('place.create', { name: 'Lounge' }, 2), op('place.create', { name: 'Study' }, 2), op('place.create', { name: 'Pier' }, 2),
    op('place.move', { actor: 'Sam', to: 'Lounge' }), op('place.move', { actor: 'Robin', to: 'Lounge' }), op('place.move', { actor: 'Kim', to: 'Pier' }), op('scene.player', { actor: 'Sam' }), op('clock.begin', { at: '2026-03-02T15:01' }));

test('9.2B: a key in a bag in a locker is found by its path; the locker does not go in the bag; looking takes it out again', () => {
    const w = flat().do(thing('locker', 'place', 'Lounge'), thing('bag', 'carried', 'Sam', { owner: 'Sam' }), thing('key', 'carried', 'Sam', { owner: 'Sam' }));
    assert.deepEqual(w.group('carried'), ['bag', 'key']); assert.deepEqual(w.group('near'), ['locker']);
    assert.ok(w.acts('key').includes('stow bag') && w.acts('key').includes('stow locker')); assert.ok(!w.acts('bag').includes('stow bag'));
    w.do(op('item.put', { item: 'key', into: 'bag' })); assert.deepEqual(w.group('carried'), ['bag', 'key']); assert.deepEqual(w.acts('key'), ['take']); assert.deepEqual(w.thing('bag')!.holds.map(x => x.name), ['key']);
    w.do(op('item.put', { item: 'bag', into: 'locker' }));
    assert.deepEqual(w.where('key'), ['in bag', 'in locker', 'place Lounge']); assert.deepEqual(w.group('away'), ['bag', 'key']);
    const r = w.try([op('item.put', { item: 'locker', into: 'bag' })]); assert.equal(r.ok, false); assert.deepEqual(w.where('key'), ['in bag', 'in locker', 'place Lounge']);
    assert.deepEqual(w.acts('key'), ['take']);
    w.do(op('item.update', { item: 'locker', open: false })); assert.deepEqual(w.acts('key'), ['take The locker is shut. Open it in the story.']);
    w.do(op('place.move', { actor: 'Sam', to: 'Study' })); assert.deepEqual(w.acts('key'), ['take It is not here.']); assert.deepEqual(w.where('key'), ['in bag', 'in locker', 'place Lounge']);
});

test('out of sight: where they last knew it to be, never where it went, how it is now or that anything happened', () => {
    const w = flat().do(thing('watch', 'carried', 'Sam', { owner: 'Sam' }), op('item.drop', { item: 'watch' }), op('place.move', { actor: 'Sam', to: 'Study' }));
    const before = JSON.stringify([w.thing('watch'), w.know().things()]);
    assert.deepEqual(w.where('watch'), ['place Lounge']);
    w.said('l1', op('item.take', { item: 'watch', actor: 'Robin' }), op('item.update', { item: 'watch', condition: 'smashed' }), op('place.move', { actor: 'Robin', to: 'Pier' }), op('item.give', { item: 'watch', to: 'Kim' }));
    assert.equal(JSON.stringify([w.thing('watch'), w.know().things()]), before, 'the page is the same to the letter');
    w.do(op('place.move', { actor: 'Sam', to: 'Pier' }));
    assert.deepEqual(w.where('watch'), ['carried Kim']); assert.equal(w.thing('watch')!.condition, 'smashed'); assert.deepEqual(w.group('near'), ['watch']);
    w.do(op('place.move', { actor: 'Sam', to: 'Study' })); assert.deepEqual(w.where('watch'), ['carried Kim'], 'seen there');
    // What was never seen has no place, and somebody else's thing is not there at all.
    w.do(thing('heirloom', 'carried', 'Kim', { owner: 'Sam' }), thing('ledger', 'place', 'Pier', { owner: 'Kim' }));
    assert.deepEqual(w.where('heirloom'), []); assert.deepEqual(w.acts('heirloom'), ['take You do not know where it is.']); assert.equal(w.thing('ledger'), null); assert.ok(!JSON.stringify(w.know().things()).includes('ledger'));
});

test('in the dark nothing is learned by being there, and a pocket is not seen into', () => {
    const w = flat().do(thing('watch', 'place', 'Lounge', { owner: 'Sam' })).do(op('environment.light', { place: 'Lounge', light: 'dark' }));
    w.said('l1', op('item.take', { item: 'watch', actor: 'Robin' })); assert.deepEqual(w.where('watch'), ['place Lounge']);
    const l = flat().do(thing('watch', 'place', 'Lounge', { owner: 'Sam' })).said('l1', move('watch', 'carried', 'Robin', { hands: 0 })); assert.deepEqual(l.where('watch'), ['place Lounge']);
});

test('dressing: from the skin out, what is covered, and what has to come off first', () => {
    const w = flat().do(thing('white shirt', 'worn', 'Sam', { owner: 'Sam' }), thing('grey jacket', 'worn', 'Sam', { owner: 'Sam' }), thing('jeans', 'worn', 'Sam', { owner: 'Sam' }), thing('green jacket', 'carried', 'Sam', { owner: 'Sam' }));
    assert.deepEqual(w.know().things().filter(t => t.group === 'worn').map(t => [t.name, t.area, t.covered]), [['white shirt', 'Upper body', true], ['grey jacket', 'Upper body', false], ['jeans', 'Lower body', false]]);
    assert.deepEqual(w.acts('white shirt'), ['remove Take off the grey jacket first.']); assert.deepEqual(w.thing('white shirt')!.under.map(x => x.name), ['grey jacket']);
    assert.ok(w.acts('green jacket').includes('wear To put it on, take off the grey jacket first.')); assert.deepEqual(w.acts('grey jacket'), ['remove']);
    w.do(move('grey jacket', 'carried', 'Sam')); assert.ok(w.acts('green jacket').includes('wear')); assert.deepEqual(w.acts('white shirt'), ['remove']);
    w.do(move('green jacket', 'worn', 'Sam'));
    assert.deepEqual(w.page('Sam')!.wearing.map(x => [x.name, x.covered]), [['green jacket', false], ['white shirt', true], ['jeans', false]]);
    assert.deepEqual(w.page('Sam')!.changes.slice(0, 2).map(c => c.text), ['Put on the green jacket', 'Took off the grey jacket']);
});

test('lending: the owner stays the owner; the loan shows on both sides and ends when it comes back', () => {
    const w = flat().do(thing('mug', 'carried', 'Sam', { owner: 'Sam' }), thing('pen', 'carried', 'Robin', { owner: 'Robin' }), op('item.lend', { item: 'pen', to: 'Sam', until: 60 }));
    assert.ok(w.acts('mug').includes('lend Robin') && w.acts('mug').includes('give Robin'));
    assert.equal(w.acts('pen')[0], 'return Robin'); assert.equal(w.thing('pen')!.lent!.until, '2026-03-02T16:01:00'); assert.ok(!w.acts('pen').some(a => a.startsWith('lend')));
    w.do(op('item.lend', { item: 'mug', to: 'Robin' }));
    assert.deepEqual([w.thing('mug')!.owner!.name, w.where('mug'), w.thing('mug')!.lent!.to.name], ['Sam', ['carried Robin'], 'Robin']); assert.deepEqual(w.acts('mug'), ['take Robin has it. Ask for it in the story.']);
    w.do(op('place.move', { actor: 'Robin', to: 'Pier' })); assert.deepEqual([w.where('mug'), w.thing('mug')!.lent!.to.name], [['carried Robin'], 'Robin']);
    assert.ok(w.acts('pen')[0]!.startsWith('return Whoever'));
    w.do(op('item.give', { item: 'mug', to: 'Kim' })); assert.deepEqual(w.where('mug'), ['carried Robin'], 'as far as Sam knows');
});

test('9.1B: another\'s page has what shows and what the character has in mind, and nothing of their mood, states, skills or what is under their clothes', () => {
    const w = flat().do(op('person.set', { who: 'Robin', mood: 'jealous', posture: 'by the window', appearance: 'a tight smile', notes: 'plans to leave', description: 'Hides a debt.' }), op('person.profile', { who: 'Robin', text: 'SECRET PROFILE' }),
        op('meter.define', { name: 'Hunger', bands: [{ atLeast: 0, text: 'fed' }, { atLeast: 50, text: 'starving' }] }), op('meter.set', { meter: 'Hunger', owner: 'Robin', value: 70 }), op('skill.set', { who: 'Robin', skill: 'cooking', level: 70 }),
        op('mark.add', { on: 'Robin', what: 'bruise', where: 'thigh' }), op('mark.add', { on: 'Robin', what: 'scratch', where: 'forearm' }), op('mark.add', { on: 'Robin', what: 'something odd', where: 'somewhere' }), thing('jeans', 'worn', 'Robin'), thing('red thong', 'worn', 'Robin'),
        op('trait.set', { who: 'Robin', group: 'Likes', name: 'tea', value: 'green' }), op('physique.measure', { who: 'Robin', field: 'height', value: 170, unit: 'cm' }),
        op('knowledge.add', { text: 'Robin stole the ring', knownBy: ['Robin'] }), op('knowledge.add', { text: 'Robin has a sister', knownBy: ['Sam'] }), op('knowledge.add', { text: 'Kim owns a boat', knownBy: ['Sam'] }), op('knowledge.believe', { who: 'Sam', text: 'Robin is hiding something', certainty: 'suspects', source: 'guess' }), op('knowledge.believe', { who: 'Robin', text: 'Sam trusts Robin', certainty: 'sure' }));
    const p = w.page('Robin')!, sent = JSON.stringify(p);
    for (const s of ['jealous', 'leave', 'debt', 'SECRET', 'Hunger', 'starving', 'cooking', 'bruise', 'odd', 'thong', 'tea', '170', 'stole', 'boat', 'trusts']) assert.ok(!sent.includes(s), `${s} is nowhere in it`);
    assert.deepEqual(w.facts('Robin'), ['Now/Posture: by the window', 'Now/Looks: a tight smile', 'Now/Scratch: Forearm', 'What you know/: Robin has a sister', 'What you think/: Robin is hiding something']);
    assert.deepEqual(p.wearing.map(x => x.name), ['jeans']); assert.deepEqual(p.changes, []); assert.equal(p.facts.at(-1)!.how, 'You guess so');
    assert.equal(w.page('Kim'), null, 'never met');
    w.do(op('environment.light', { place: 'Lounge', light: 'dark' })); const dark = w.page('Robin')!; assert.deepEqual([dark.here, w.facts('Robin'), dark.wearing], [false, ['What you know/: Robin has a sister', 'What you think/: Robin is hiding something'], []], 'too dark to see: only what is in mind');
});

test('their own page: states in words, a number only with a meaning; sensitive things folded; skills with when they were last used', () => {
    const w = flat().do(op('person.set', { who: 'Sam', mood: 'calm', activity: 'reading' }), op('meter.define', { name: 'Energy', bands: [{ atLeast: 0, text: 'tired' }, { atLeast: 50, text: 'rested' }] }), op('meter.define', { name: 'Fever', unit: '°C', max: 45, private: true }), op('meter.define', { name: 'Fate', hidden: true }),
        op('meter.set', { meter: 'Energy', owner: 'Sam', value: 80 }), op('meter.set', { meter: 'Fever', owner: 'Sam', value: 38.5 }), op('meter.set', { meter: 'Fate', owner: 'Sam', value: 9 }), op('skill.set', { who: 'Sam', skill: 'cooking', level: 45 }),
        op('physique.measure', { who: 'Sam', field: 'height', value: 180, unit: 'cm' }), op('physique.measure', { who: 'Sam', field: 'hips', value: 95, unit: 'cm' }), op('mark.add', { on: 'Sam', what: 'mud', where: 'boots' }));
    w.do(past(30)).said('l1', op('skill.practice', { who: 'Sam', skill: 'cooking', hours: 1 }), op('meter.set', { meter: 'Energy', owner: 'Sam', value: 20 }), op('person.set', { who: 'Sam', mood: 'worn out' }));
    const p = w.page('Sam')!, f = (n: string) => p.facts.find(x => x.name === n)!;
    assert.deepEqual([f('Mood').text, f('Energy').text, f('Fever').text, f('Cooking').text, f('Height').text, f('Mud').text], ['worn out', 'tired', '38.5 °C', 'Competent', '180 cm (5 ft 11 in)', 'Boots']);
    assert.deepEqual([f('Fever').private, f('Hips').private, f('Height').private, f('Mood').private], [true, true, false, false]); assert.ok(!JSON.stringify(p).includes('Fate'));
    assert.equal(f('Cooking').used, '2026-03-02T15:31:00');
    // Where it came from: the reply that changed it, else by hand, each with its time.
    assert.deepEqual([f('Energy').source, f('Mood').source!.line, f('Fever').source], [{ line: 'l1', story: true, time: false, at: '2026-03-02T15:31:00' }, 'l1', { line: null, story: false, time: false, at: '2026-03-02T15:01:00' }]);
    assert.deepEqual(p.changes.slice(0, 2).map(c => c.text).sort(), ['Energy: tired', 'Mood: worn out']);
});

test('a story whose things and clock are in their first versions has the same pages, with what those can say', () => {
    const w = new S(), base = [...BASE_BUNDLE.filter(m => m.id !== 'place'), { id: 'place', version: '1.2.0' }, { id: 'scene', version: '1.0.0' }];
    w.bundle = base; w.world = changeBundle(CATALOG, emptyState(CATALOG).world, {}, CATALOG.base, base).world;
    w.do(op('actor.create', { name: 'Sam' }), op('actor.create', { name: 'Robin' }), op('place.create', { name: 'Kitchen' }, 2), op('place.create', { name: 'Garden' }, 2), op('place.move', { actor: 'Sam', to: 'Kitchen' }), op('place.move', { actor: 'Robin', to: 'Kitchen' }),
        op('item.create', { name: 'mug', holder: { kind: 'actor', ref: 'Robin' }, owner: 'Sam' }), op('scene.player', { actor: 'Sam' }));
    assert.deepEqual([w.where('mug'), w.group('near'), w.thing('mug')!.source!.at], [['carried Robin'], ['mug'], null]); assert.deepEqual(w.acts('mug'), ['take Robin has it. Ask for it in the story.']);
    w.do(op('item.give', { item: 'mug', to: 'Sam' })); assert.deepEqual(w.acts('mug'), ['give Robin', 'drop']); assert.deepEqual(w.page('Sam')!.changes.map(c => c.text), ['Got the mug from Robin']);
    w.do(op('item.drop', { item: 'mug' }), op('place.move', { actor: 'Sam', to: 'Garden' })); assert.deepEqual([w.where('mug'), w.group('away')], [['place Kitchen'], ['mug']]); assert.deepEqual(w.facts('Sam'), []);
});
