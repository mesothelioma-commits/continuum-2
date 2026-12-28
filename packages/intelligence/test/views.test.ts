// P07.2: observer and audience logic, and separate beliefs. Pass when observers, absent actors and overhearers see
// different facts: through the senses module (who can see, who can only hear, who is not there), the knowledge module's
// view of each person, and the records each viewer may be shown.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildRecords } from '../src/memory/records.ts';
import { visibleTo } from '../src/memory/view.ts';
import { CATALOG, P07_BUNDLE, Story, op } from './story.ts';

const BUNDLE = [...P07_BUNDLE, { id: 'senses', version: '1.0.0' }];
function house(): Story {
    const s = new Story('h', BUNDLE);
    s.do([op('clock.begin', { at: '2027-03-02T20:00' })]);
    s.do([op('actor.create', { name: 'Robin' }), op('actor.create', { name: 'Sam' }), op('actor.create', { name: 'Jo' }), op('actor.create', { name: 'Lee' }),
        op('place.create', { name: 'Harbor', sort: 'town' })]);
    s.do([op('place.create', { name: 'House', parent: 'Harbor', sort: 'house' }), op('place.create', { name: 'Garage', parent: 'Harbor' })]);
    s.do([op('place.create', { name: 'Kitchen', parent: 'House' }), op('place.create', { name: 'Hall', parent: 'House' })]);
    // The kitchen door is shut but thin: talk carries into the hall, nothing can be seen.
    s.do([op('place.door', { place: 'Kitchen', to: 'Hall', state: 'closed', see: 'opaque', sound: 'open' })]);
    s.do([op('place.move', { actor: 'Robin', to: 'Kitchen' }), op('place.move', { actor: 'Jo', to: 'Kitchen' }), op('place.move', { actor: 'Sam', to: 'Hall' }), op('place.move', { actor: 'Lee', to: 'Garage' })]);
    return s;
}
const ids = (s: Story) => Object.fromEntries(s.select<Array<{ id: string; name: string }>>('actor', 'all').map(a => [a.name, a.id]));
const view = (s: Story, who: string) => s.select<{ knows: Array<{ id: string; text: string; how: string | null; from: string | null; at: string }>; believes: Array<{ text: string }>; remembers: Array<{ text: string }> }>('knowledge', 'viewOf', who, null, '2027-03-02T23:00:00');

test('P07.2 something said in the kitchen: the one there saw it, the one behind the door overheard it, the one away knows nothing', () => {
    const s = house(), id = ids(s);
    s.do([op('senses.witness', { text: 'Robin told Jo the shop is closing in May', by: 'Robin', said: true })], 'model');
    s.do([op('senses.witness', { text: 'Robin slipped an envelope into Jo\'s bag', by: 'Robin' })], 'model');
    const know = (who: string) => view(s, id[who]!).knows.map(k => [k.text, k.how]).sort((a, b) => String(a[0]).localeCompare(String(b[0])));
    assert.deepEqual(know('Robin'), [['Robin slipped an envelope into Jo\'s bag', null], ['Robin told Jo the shop is closing in May', null]], 'who did it knows, with no receipt to explain');
    assert.deepEqual(know('Jo'), [['Robin slipped an envelope into Jo\'s bag', 'saw'], ['Robin told Jo the shop is closing in May', 'saw']]);
    assert.deepEqual(know('Sam'), [['Robin told Jo the shop is closing in May', 'overheard']], 'behind the door: the words, not the envelope');
    assert.deepEqual(know('Lee'), [], 'away in the garage: nothing');
    // The same through the records each may be shown.
    const st = buildRecords(CATALOG, { story: 'h', branch: 'main' }, s.events);
    const shown = (who: string) => visibleTo(st, { kind: 'actor', id: id[who]! }).map(r => `${r.text} (${r.via?.channel})`);
    assert.deepEqual(shown('Sam'), ['Robin told Jo the shop is closing in May (overheard)']);
    assert.deepEqual(shown('Lee'), []);
    assert.equal(shown('Jo').length, 2);
    assert.equal(visibleTo(st, { kind: 'story' }).length, 2, 'the story itself knows everything that happened');
    // Opening the door: now Sam sees too.
    s.do([op('place.door', { place: 'Kitchen', to: 'Hall', state: 'open' })], 'model');
    s.do([op('senses.witness', { text: 'Jo hid the envelope behind the bread bin', by: 'Jo' })], 'model');
    assert.deepEqual(know('Sam').find(k => /bread bin/.test(String(k[0]))), ['Jo hid the envelope behind the bread bin', 'saw']);
    // Nobody there and no one doing it: the story knows, no character does.
    s.do([op('senses.witness', { text: 'A pipe burst in the garage wall', where: 'Hall' })], 'model');
    assert.ok(!Object.values(id).some(x => view(s, x).knows.some(k => /pipe/.test(k.text)) && x !== id['Sam']), 'only Sam was in the hall');
});

test('P07.2 beliefs stay separate: a false belief is the believer\'s, the truth is not shown with it, and an untold change leaves the old version', () => {
    const s = house(), id = ids(s);
    s.do([op('knowledge.add', { text: 'The meeting is at the library', knownBy: ['Robin', 'Jo', 'Sam'] })]);
    s.do([op('knowledge.believe', { who: 'Lee', text: 'Robin is moving away', certainty: 'believes', source: 'heard', wrong: true, truth: 'Robin is only visiting family' })], 'model');
    s.do([op('knowledge.change', { fact: 'The meeting is at the library', text: 'The meeting is at the café', toldTo: ['Robin', 'Jo'] })], 'model');
    assert.deepEqual(view(s, id['Lee']!).believes.map(b => b.text), ['Robin is moving away']);
    assert.deepEqual(view(s, id['Robin']!).believes, [], 'not anyone else\'s belief');
    assert.deepEqual(view(s, id['Sam']!).knows.map(k => k.text), [], 'Sam was not told the new place');
    assert.deepEqual(view(s, id['Sam']!).remembers.map(k => k.text), ['The meeting is at the library'], 'Sam remembers the old one, as no longer so');
    assert.deepEqual(view(s, id['Jo']!).knows.map(k => k.text), ['The meeting is at the café']);
    const st = buildRecords(CATALOG, { story: 'h', branch: 'main' }, s.events);
    const lee = visibleTo(st, { kind: 'actor', id: id['Lee']! });
    assert.deepEqual(lee.map(r => [r.text, r.status, r.wrong]), [['Robin is moving away', 'disputed', true]]);
    assert.ok(!JSON.stringify(lee).includes('only visiting'), 'the truth behind a false belief is not in the believer\'s view');
    s.do([op('memory.add', { text: 'The night the meeting moved', weight: 3 })], 'model');
    const st2 = buildRecords(CATALOG, { story: 'h', branch: 'main' }, s.events);
    assert.ok(!Object.values(id).some(x => visibleTo(st2, { kind: 'actor', id: x }).some(r => r.kind === 'memory')), 'the story\'s own memories are in no character\'s view');
    assert.ok(visibleTo(st2, { kind: 'story' }).some(r => r.kind === 'memory'));
    const sam = visibleTo(st, { kind: 'actor', id: id['Sam']! }).map(r => [r.text, r.status]);
    assert.deepEqual(sam.find(r => r[0] === 'The meeting is at the café'), undefined);
    assert.ok(sam.some(r => r[0] === 'The meeting is at the library' && r[1] === 'outdated'));
});

test('P07.2 a hand learns what it touches; a contact through the touch module records it as felt', () => {
    const s = house(), id = ids(s);
    s.do([op('place.move', { actor: 'Sam', to: 'Kitchen' })]);
    s.do([op('item.create', { name: 'Sweater', holder: { kind: 'worn', ref: 'Sam' } }, )].map(o => ({ ...o, schema: 2 })));
    s.do([op('knowledge.add', { text: 'Sam has a raised scar above the hip bone', about: 'Sam', tags: ['body'], zone: 'waist', knownBy: ['Sam'] })]);
    s.do([op('touch.set', { a: 'Robin', b: 'Sam', kind: 'hand-waist' })], 'model');
    assert.deepEqual(view(s, id['Robin']!).knows.map(k => [k.text, k.how]), [['Sam has a raised scar above the hip bone', 'felt']]);
    assert.deepEqual(view(s, id['Jo']!).knows, [], 'Jo watched a hand on a sweater: nothing to see');
});
