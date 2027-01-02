// Compare the text projection with the full-record fallback, on the same synthetic store.
// A fresh SQLite connection each time. OS file cache remains warm.
import assert from 'node:assert/strict';
import {viewStory} from '@cn2/application';
import {openStore, portsOf} from '@cn2/persistence';
import {longStory} from '../../apps/server/test/long.ts';
import {id} from '../../apps/server/test/play.ts';

const size=Number(process.argv[2]??25000);
assert.ok([100,1000,5000,10000,25000].includes(size));
const e=await longStory(size/2);
e.store.close();
function reopen(compact:boolean) {
    const start=performance.now();
    const store=openStore(e.file);
    try {
        const ports=portsOf(store,{next:id},e.clock);
        const {revisionTexts,...fallback}=ports.history;
        assert.ok(revisionTexts);
        const view=viewStory(e.ctx(),compact?ports:{...ports,history:fallback},e.story);
        const ms=performance.now()-start;
        assert.equal(view?.messages.length,size);
        return {view,ms};
    }finally{store.close();}
}
const compact:number[]=[],full:number[]=[];
for(let n=-1;n<30;n++){
    const a=reopen(n%2===0),b=reopen(n%2!==0);
    assert.deepEqual(a.view,b.view);
    if(n<0)continue;
    compact.push(n%2===0?a.ms:b.ms);
    full.push(n%2===0?b.ms:a.ms);
}
function stats(ms:number[]){
    const s=ms.toSorted((a,b)=>a-b);
    return {median:(s[14]!+s[15]!)/2,p95:s[28],max:s[29]};
}
console.log(JSON.stringify({size,full:stats(full),compact:stats(compact)}));
