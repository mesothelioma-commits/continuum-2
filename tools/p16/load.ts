// Each process has its own synthetic installation. Cold means a new store, OS cache unchanged.
import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
import { monitorEventLoopDelay } from 'node:perf_hooks';
import { headOf, runAttempt, sceneAt, sendTurn, viewStory } from '@cn2/application';
import { openStore, portsOf } from '@cn2/persistence';
import { id, NOTHING, setup } from '../../apps/server/test/play.ts';
import { longStory } from '../../apps/server/test/long.ts';

const size=Number(process.argv[2]);
assert.ok([100,1000,5000,10000,25000].includes(size) && global.gc);
const lag=monitorEventLoopDelay({resolution:10});
lag.enable();
const e=await longStory(size/2);
const {story,ctx,clock}=e;
let store=e.store, p=e.p;
let waiting=Promise.withResolvers<void>();
const other=setup({narrate:()=>({text:'Robin nods.',after:waiting.promise}),extract:NOTHING},{file:e.file});
const writer=setup({narrate:{text:'Robin nods.'},extract:NOTHING});
const samples:Record<string,number[]>={};
async function measure(key:string,i:number,f:()=>unknown) {
    const start=performance.now();
    await f();
    if (i>=0) (samples[key]??=[]).push(performance.now()-start);
    await delay(1);
}
const view=()=>assert.ok(viewStory(ctx(),p,story)!.messages.length>0);
const cold=()=>{
    store.close();
    store=openStore(e.file);
    p=portsOf(store,{next:id},clock);
    view();
};
const branch=()=>p.history.currentBranch(story);
const scene=()=>sceneAt(p,{storyId:story,branchId:branch().id,seq:branch().head,player:'I look around.',attemptId:null});
const append=async()=>{
    const text='I look around.';
    const r=sendTurn(ctx(),p,story,{commandId:id(),expectedHead:headOf(branch()),text});
    assert.ok(r.kind==='accepted');
    assert.equal(await runAttempt(p,writer.writer,story,r.attemptId,text,e.publish(),new AbortController().signal),'committed');
};
let baseline=0;
for (let i=-1;i<30;i++) {
    if (!i) { global.gc(); baseline=process.memoryUsage().heapUsed; }
    if (i%2) await measure('cold',i,cold);
    await measure('warm',i,view);
    await measure('scene',i,scene);
    if (!(i%2)) await measure('cold',i,cold);
}
let i=-1, waits=0;
while (i<30) {
    waiting=Promise.withResolvers<void>();
    const pending=other.turn('I wait.');
    const started=performance.now();
    while (other.models.count('narrate')<=waits) {
        assert.ok(performance.now()-started<5000);
        await delay(1);
    }
    waits++;
    const start=performance.now();
    const timer=delay(2000).then(()=>waiting.resolve());
    do { await measure('independent',i++,view); } while (i<30 && performance.now()-start<2000);
    await timer;
    assert.equal((await pending).outcome,'committed');
}
for (let i=-1;i<30;i++) await measure('appendWithDouble',i,append);
global.gc();
const growth=process.memoryUsage().heapUsed-baseline;
await delay(20);
lag.disable();
const stats=Object.fromEntries(Object.entries(samples).map(([k,a])=>{
    const sorted=[...a].sort((a,b)=>a-b);
    return [k,{median:(sorted[14]!+sorted[15]!)/2,p95:sorted[28],max:sorted[29]}];
}));
console.log(JSON.stringify({size,waits,samples,stats,growth,peakKiB:process.resourceUsage().maxRSS,lagP95Ms:lag.percentile(95)/1e6,lagMaxMs:lag.max/1e6}));
store.close();
other.store.close();
writer.store.close();
