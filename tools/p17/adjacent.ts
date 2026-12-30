// Additional synthetic controls. No reviewer-only or retrieval holdout inputs.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { headOf, openReviews, runAttempt, sendTurn, stateAt, viewStory } from '@cn2/application';
import { id, NOTHING, setup } from '../../apps/server/test/play.ts';
import { longStory } from '../../apps/server/test/long.ts';

const sizes = [249,250,251,12501];
const candidate = process.argv[2]!;
assert.match(candidate,/^[a-f0-9]{40}$/);
execFileSync('git',['diff','--quiet',candidate,'--','apps','packages','package-lock.json']);
let comparisons = 0;
for (const turns of sizes) {
    const {store,p,ctx,story,publish} = await longStory(turns);
    const worker = setup({narrate:{text:'The light changes.'},extract:NOTHING});
    try {
        const b = p.history.currentBranch(story);
        for (const seq of [249,250,251]) {
            if (seq <= b.head) assert.deepEqual(stateAt(p,b.id,seq),stateAt(p,b.id,seq,'cold'));
        }
        for (let i=0;i<3;i++) {
            const branch = p.history.currentBranch(story);
            const head = headOf(branch);
            const before = stateAt(p,b.id);
            assert.deepEqual(before,stateAt(p,b.id,undefined,'cold'));
            assert.deepEqual(openReviews(ctx(),p,story),[]);
            assert.equal(before.lines.length,2*(turns+i));
            assert.equal(viewStory(ctx(),p,story,{lines:8})!.earlier,2*(turns+i)-8);
            comparisons++;
            if (i===2) break;
            const input = {expectedHead:head,commandId:id(),text:'I look up.'};
            const first = sendTurn(ctx(),p,story,input);
            assert.ok(first.kind==='accepted' && !first.duplicate);
            assert.equal(await runAttempt(p,worker.writer,story,first.attemptId,input.text,publish(),new AbortController().signal),'committed');
            const again = sendTurn(ctx(),p,story,input);
            assert.ok(again.kind==='accepted' && again.duplicate && again.attemptId===first.attemptId);
        }
    } finally { worker.store.close(); store.close(); }
}
console.log(JSON.stringify({candidate,sizes,comparisons}));
