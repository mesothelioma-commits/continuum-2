import test from 'node:test';
import assert from 'node:assert/strict';
import {echoes,repeatedCadence,rhythm,reportedOnly,copyWarnings,periodMismatch} from '../src/roles/prose.ts';

test('rolling rhythm detects repeated forms without reproducing private prose',()=>{
    const lines=['Mira laughs like a bell.','Mira grins like the moon.','Mira snorts like an otter.'];
    const hint=rhythm(lines,'Hi.');
    assert.match(hint,/opening/);
    assert.match(hint,/simile/);
    assert.doesNotMatch(hint,/Mira|otter/);
    assert.equal(rhythm([],''),'');
});
test('claims, typos and conflicting day parts remain distinct from actions and future plans',()=>{
    assert.ok(reportedOnly('two boats','"We have two boats," she jokes.'));
    assert.ok(!reportedOnly('two boats','The crew boards two boats.'));
    assert.equal(periodMismatch('It is evening.','2026-01-01T09:20'),'It is evening');
    assert.equal(periodMismatch('"It is evening."','2026-01-01T09:20'),undefined);
    assert.equal(copyWarnings('One,Two').length,1);
});

test('recurring registers get independent guidance across speech and narration',()=>{
    const lines=['"Objection!"','She offers a salute.','"The jury agrees."','They prepare a tactical response.'];
    const hint=rhythm(lines,'Pass the jam.');
    assert.match(hint,/courtroom/);
    assert.match(hint,/military/);
    assert.doesNotMatch(hint,/jam|salute|jury|Objection/);
    const player=rhythm(lines,'I salute.');
    assert.match(player,/courtroom/);
    assert.doesNotMatch(player,/military/);
    assert.doesNotMatch(rhythm(['A soldier salutes the sergeant.','The windows open.','The room empties.'],'Hello.'),/military/);
    assert.doesNotMatch(rhythm(['A navy shirt.','A navy coat.','A navy scarf.'],'Hello.'),/military/);
});
test('spaced catchphrases fade from the longer window',()=>{
    const plain=Array<string>(7).fill('A quiet moment.');
    const lines=['For the record.','The verdict stands.','Objection.','The jury rests.',...plain, 'Counsel agrees.'];
    assert.match(rhythm(lines,'Hello.'),/courtroom/);
    assert.doesNotMatch(rhythm([...lines,...plain,...plain],'Hello.'),/courtroom/);
});

test('business jokes and repeated direct address use generic guidance',()=>{
    const note=rhythm(['Fine, Avery. Department meeting.','Yes, Avery. Company policy.','Hello, Avery. Management speaking.'],'Go on.');
    assert.match(note,/direct address/);
    assert.match(note,/business metaphors/);
    assert.doesNotMatch(note,/Avery/);
    assert.deepEqual(copyWarnings('Wait.Then she paused,unsure.'),['Wait.Then','paused,unsure']);
});

test('varied nouns in the same frame and procedural jokes are measured across replies',()=>{
    const history=['She puts the lemon on the table.','She puts the kettle on the stove.','She puts the book on the desk.'];
    const guidance=rhythm([...history,'Committee meeting.','Motion carried.'],'Go on.');
    assert.match(guidance,/sentence frames/);
    assert.match(guidance,/mock rulings/);
    assert.doesNotMatch(guidance,/lemon|kettle/);
    assert.ok(reportedOnly('two bikes','"We bought two bikes yesterday."'));
    assert.ok(!reportedOnly('two bikes','"We bought two bikes yesterday." They wheel two bikes outside.'));
});

test('detects repeated groups and compounds in dialogue without joining speaker boundaries',()=>{
    assert.deepEqual(echoes('"A river rivers-wide path."'),['river rivers-wide']);
    assert.deepEqual(echoes('A silver silver bell.'),['silver silver']);
    assert.deepEqual(echoes('He moved through the arch through the arch.'),['through the arch through the arch']);
    assert.deepEqual(echoes('"Wait, wait!" "Look!"\n"Look!" Ha ha. A sun-lit garden.'),[]);
});

test('speech cadence counts replies rather than multiplying examples from one reply',()=>{
    const lines=['"I call it a garden of regret."','"I call it a temple of bread."','"I call it a palace of doubt."'];
    assert.equal(repeatedCadence(lines,''),true);
    assert.equal(repeatedCadence([lines.join(' ')],''),false);
    assert.equal(repeatedCadence(lines,lines[0]!),false);
    assert.doesNotMatch(rhythm(lines,''),/palace|temple|garden/);
});
