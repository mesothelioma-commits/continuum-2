// P07.1: scoped memory records and sources. Pass when a forgotten or corrected fact cannot silently return: not from
// the story model, not through the engine, not after an undo or a history correction, not in another branch, and not
// through anything derived from the records before (a summary, an index entry), which is then stale.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildRecords, cite, staleCitations, type RecordStore } from '../src/memory/records.ts';
import { CATALOG, Story, op } from './story.ts';

const SCOPE = { story: 'st1', branch: 'main' };
const build = (s: Story, branch = 'main'): RecordStore => buildRecords(CATALOG, { story: 'st1', branch }, s.events);
const textOf = (st: RecordStore) => [...st.records.values()].map(r => r.text);

function town(): Story {
    const s = new Story();
    s.do([op('clock.begin', { at: '2027-01-05T21:00' })]);
    s.do([op('actor.create', { name: 'Robin' }), op('actor.create', { name: 'Sam' }), op('actor.create', { name: 'Jo' }), op('place.create', { name: 'Kitchen' }), op('place.create', { name: 'Hall' })]);
    s.do([op('place.move', { actor: 'Robin', to: 'Kitchen' }), op('place.move', { actor: 'Jo', to: 'Kitchen' }), op('place.move', { actor: 'Sam', to: 'Hall' })]);
    return s;
}

test('P07.1 a record carries its scope, source event, who knows it, how, and who may be shown it', () => {
    const s = town();
    const add = s.do([op('knowledge.add', { text: 'The spare key is in the blue tin', knownBy: ['Jo'] })]);
    s.do([op('clock.advance', { minutes: 10 })]);
    const told = s.do([op('knowledge.reveal', { fact: 'The spare key is in the blue tin', to: 'Robin', from: 'Jo' })], 'model');
    s.do([op('knowledge.believe', { who: 'Sam', text: 'Jo keeps the key on a hook', certainty: 'suspects', source: 'guess' })], 'model');
    s.do([op('memory.add', { text: 'Robin and Jo cooked together on the first night', weight: 4 })], 'model');
    const st = build(s);
    assert.deepEqual(st.scope, SCOPE);
    assert.equal(st.head, s.head);
    const ids = Object.fromEntries(Object.entries(st.names).map(([k, v]) => [v, k]));
    const key = [...st.records.values()].find(r => r.text === 'The spare key is in the blue tin')!;
    assert.equal(key.kind, 'fact');
    assert.deepEqual(key.scope, SCOPE);
    assert.equal(key.firstSeq, add);
    assert.deepEqual(key.source, { event: `s-e${told}`, seq: told }, 'the event that last set it');
    assert.equal(key.revision, 1);
    assert.deepEqual(key.audience, [ids['Jo'], ids['Robin']].sort(), 'only Jo and Robin may be shown it');
    assert.deepEqual(key.receipts[ids['Robin']!], { channel: 'told', from: ids['Jo'], at: '2027-01-05T21:10:00' });
    assert.equal(key.receipts[ids['Jo']!]!.channel, 'stated');
    assert.equal(key.validFrom, '2027-01-05T21:00:00');
    const belief = [...st.records.values()].find(r => r.kind === 'belief')!;
    assert.equal(belief.knower, ids['Sam']);
    assert.deepEqual(belief.audience, [ids['Sam']]);
    assert.equal(belief.status, 'inferred', 'a suspicion is not knowledge');
    const mem = [...st.records.values()].find(r => r.kind === 'memory')!;
    assert.equal(mem.audience, 'story', 'the story\'s own memories are never in a character\'s view');
    assert.equal(mem.salience, 4);
    // Rebuilt from the same history: the same records, ids and fingerprints.
    assert.deepEqual([...build(s).records.entries()], [...st.records.entries()]);
    // A store answers only for its own branch.
    assert.equal(build(s, 'other').scope.branch, 'other');
});

test('P07.1 a fact taken out by hand cannot come back from the model or the engine, and what cited it is stale', () => {
    const s = town();
    s.do([op('knowledge.add', { text: 'Sam owes Jo two hundred dollars', knownBy: ['Sam', 'Jo'] })]);
    const before = build(s);
    const summaryCites = [...before.records.values()].map(cite);
    s.do([op('knowledge.remove', { fact: 'Sam owes Jo two hundred dollars' })], 'player');
    const after = build(s);
    assert.ok(!textOf(after).some(t => /two hundred/.test(t)), 'gone from the records');
    assert.deepEqual(after.revoked.map(r => r.why), ['forgotten']);
    assert.equal(staleCitations(after, summaryCites).length, 1, 'a summary made before cites it: stale');
    // The model restating it (other case, punctuation, word order) is refused with the reason.
    for (const text of ['Sam owes Jo two hundred dollars', 'sam owes jo two hundred dollars!', 'Jo: Sam owes two hundred dollars']) {
        const r = s.try([op('knowledge.add', { text, knownBy: ['Sam'] })], 'model');
        assert.ok('errors' in r && /forgotten by hand .*only the player can bring them back/.test(r.errors[0]!.message), text);
    }
    // Nor through the engine (a proposal from another module runs as the system), nor by turning a belief into knowledge.
    assert.ok('errors' in s.try([op('knowledge.add', { text: 'Sam owes Jo two hundred dollars' })], 'system'));
    s.do([op('knowledge.believe', { who: 'Robin', text: 'Sam owes Jo two hundred dollars', certainty: 'sure' })], 'model');
    assert.ok('errors' in s.try([op('knowledge.confirm', { belief: 'Sam owes Jo two hundred dollars', who: 'Robin' })], 'model'), 'a belief cannot confirm it back');
    assert.equal(s.select<{ why: string }>('knowledge', 'forgotten', 'Sam owes Jo two hundred dollars').why, 'forgotten');
    // The words themselves are not kept.
    const kept = JSON.stringify((s.state.world['knowledge'] as { forgotten: unknown }).forgotten);
    assert.ok(!/owes|hundred|Sam/i.test(kept), 'only fingerprints');
    // The player brings it back: allowed, and the fingerprint goes.
    s.do([op('knowledge.add', { text: 'Sam owes Jo two hundred dollars', knownBy: ['Sam', 'Jo'] })], 'player');
    assert.equal(s.select('knowledge', 'forgotten', 'Sam owes Jo two hundred dollars'), null);
});

test('P07.1 corrected words do not return; a change in the story keeps the old version as history', () => {
    const s = town();
    s.do([op('knowledge.add', { text: 'Jo is thirty-one', about: 'Jo' })]);
    s.do([op('knowledge.update', { fact: 'Jo is thirty-one', text: 'Jo is twenty-nine' })], 'player');
    let st = build(s);
    assert.deepEqual(textOf(st), ['Jo is twenty-nine'], 'the wrong words are not kept as history: they were never true');
    assert.equal(st.revoked.at(-1)!.why, 'corrected');
    for (const [kind, payload] of [['knowledge.add', { text: 'Jo is thirty-one' }], ['knowledge.change', { fact: 'Jo is twenty-nine', text: 'Jo is thirty-one' }]] as const) {
        const r = s.try([op(kind, payload)], 'model');
        assert.ok('errors' in r && /corrected by hand/.test(r.errors[0]!.message), kind);
    }
    // A change in the story: the party moved. Not a correction: the old place was true until then, and stays as history.
    s.do([op('knowledge.add', { text: 'The party is at the Hall' })]);
    s.do([op('clock.advance', { minutes: 60 })]);
    const moved = s.do([op('knowledge.change', { fact: 'The party is at the Hall', text: 'The party is at the Kitchen' })], 'model');
    st = build(s);
    const old = [...st.records.values()].find(r => r.text === 'The party is at the Hall')!;
    assert.equal(old.status, 'outdated');
    assert.equal(old.validTo, '2027-01-05T22:00:00');
    assert.equal(old.id.endsWith(`@${moved}`), true);
    assert.equal([...st.records.values()].find(r => r.text === 'The party is at the Kitchen')!.supersedes, old.id);
    // And the story may change back: that is not a forgotten fact returning.
    s.do([op('knowledge.change', { fact: 'The party is at the Kitchen', text: 'The party is at the Hall' })], 'model');
});

test('P07.1 an undone or corrected event leaves no record, and what cited it is stale', () => {
    const s = town();
    const said = s.do([op('knowledge.add', { text: 'Robin is allergic to cats', about: 'Robin', knownBy: ['Robin'] })], 'model');
    const mem = s.do([op('memory.add', { text: 'Robin sneezed at the cat café' })], 'model');
    const cited = [...build(s).records.values()].map(cite);
    const undo = s.undo(mem);
    s.correct(said, [op('knowledge.add', { text: 'Robin is allergic to dogs', about: 'Robin', knownBy: ['Robin'] })]);
    const st = build(s);
    assert.deepEqual(textOf(st), ['Robin is allergic to dogs']);
    assert.equal(staleCitations(st, cited).length, 2, 'both the undone memory and the corrected fact');
    // An undo undone: the memory is back, with the same id and fingerprint as before.
    s.undo(undo);
    const back = build(s);
    assert.ok(textOf(back).includes('Robin sneezed at the cat café'));
    assert.equal(staleCitations(back, cited.filter(c => c.id.startsWith('memory:'))).length, 0);
});

test('P07.1 a memory forgotten or corrected by hand cannot be remembered again by the model', () => {
    const s = town();
    s.do([op('memory.add', { text: 'Sam cried at the station', weight: 3 })], 'model');
    s.do([op('memory.add', { text: 'Jo sang at the wedding', weight: 2 })], 'model');
    s.do([op('memory.remove', { memory: 'Sam cried at the station' })], 'player');
    s.do([op('memory.update', { memory: 'Jo sang at the wedding', text: 'Jo sang at the funeral' })], 'player');
    for (const text of ['Sam cried at the station', 'Jo sang at the wedding']) {
        const r = s.try([op('memory.add', { text })], 'model');
        assert.ok('errors' in r && /by hand/.test(r.errors[0]!.message), text);
    }
    const st = build(s);
    assert.deepEqual(textOf(st), ['Jo sang at the funeral']);
    assert.deepEqual(st.revoked.map(r => r.why), ['forgotten', 'corrected']);
    s.do([op('memory.add', { text: 'Sam cried at the station' })], 'owner');
});

test('P07.1 a fork sees only its own history: what was learned after the fork point is not in it', () => {
    const s = town();
    const point = s.head;
    s.do([op('knowledge.add', { text: 'The Hall door sticks in the rain', knownBy: ['Robin'] })]);
    const f = s.fork('f', point);
    f.do([op('knowledge.add', { text: 'Jo moved to the coast', knownBy: ['Jo'] })]);
    const main = build(s), fork = buildRecords(CATALOG, { story: 'st1', branch: 'fork' }, f.events);
    assert.deepEqual(textOf(main), ['The Hall door sticks in the rain']);
    assert.deepEqual(textOf(fork), ['Jo moved to the coast']);
    assert.equal(staleCitations(fork, [...main.records.values()].map(cite)).length, 1, 'a summary from the main branch does not hold in the fork');
});

test('P07.1 a new version of knowledge and memory carries old stories up and back down', () => {
    const k = CATALOG.get('knowledge', '1.1.0')!, m = CATALOG.get('memory', '1.1.0')!;
    const old = { facts: {}, beliefs: {} };
    assert.deepEqual(k.migration!.up(old), { facts: {}, beliefs: {}, forgotten: [] });
    assert.deepEqual(k.migration!.down({ facts: {}, beliefs: {}, forgotten: [{ w: '0123456789abcdef', why: 'forgotten', at: '2027-01-05T21:00:00' }] }), old);
    assert.deepEqual(m.migration!.down(m.migration!.up({ memories: [], policy: null })), { memories: [], policy: null });
});
