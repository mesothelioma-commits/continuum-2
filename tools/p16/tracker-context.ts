// Pair original per-draft construction with attempt-local reuse. No network or files.
import assert from 'node:assert/strict';
import { household,sceneOf,CATALOG } from '../../packages/intelligence/test/scene.ts';
import { trackerContext,stateText } from '../../packages/intelligence/src/roles/director.ts';
import { trackerPacks } from '../../packages/intelligence/src/roles/packs.ts';

const story=household();
for(let i=0;i<15;i++) story.do(Array.from({length:50},(_,j)=>({
    kind:'item.create',schema:2,payload:{name:'spare part '+(i*50+j),holder:{kind:'carried',ref:i%2?'Sam Reed':'Jo Park'},owner:'Sam Reed'}
})));
const scene=sceneOf(story,'I look at the box.');
const replies=['I see spare part 120.','I see spare part 311.'];
for(const room of [32000,128000]) {
    const samples:number[][]=[[],[]];
    const measure=(reuse:boolean)=>{
        const start=performance.now(), build=trackerContext(CATALOG,scene);
        const result=replies.map(r=>reuse?build(r,room):stateText(CATALOG,scene,room<96000?r:'')+trackerPacks(scene));
        samples[Number(reuse)]!.push(performance.now()-start);
        return result;
    };
    for(let i=0;i<35;i++) assert.deepEqual(measure(i%2===0),measure(i%2!==0));
    const [before,after]=samples.map(ns=>{
        const t=ns.slice(5).sort((a,b)=>a-b);
        return {median:(t[14]!+t[15]!)/2,p95:t[28]};
    });
    console.log(JSON.stringify({room,before,after}));
}
