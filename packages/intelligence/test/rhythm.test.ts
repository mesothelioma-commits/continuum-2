import test from 'node:test';
import assert from 'node:assert/strict';
import {rhythm,reportedOnly,copyWarnings,periodMismatch} from '../src/roles/prose.ts';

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
