import { test } from 'node:test';
import assert from 'node:assert/strict';
import { director, estimateTokens, given, scripted, timeEdits } from '@cn2/intelligence';
import { lore } from '../src/roles/packs.ts';
import { CATALOG, household, op, sceneOf } from './scene.ts';

test('combined lore charges the heading, distinct notes and separators against one cap',()=>{
    const packs=['north','south'].map(id=>({pack:{id,loreNote:'Knowledge note '+id,lore:[{id,title:id,keys:['ferry'],text:'A short crossing.'}]}}));
    const all=lore(packs,'ferry','ferry');
    assert.ok(all.includes('south') && all.includes('north'));
    assert.equal(lore(packs,'ferry','ferry',6,all.length),all);
    assert.ok(lore(packs,'ferry','ferry',6,all.length-1).length < all.length);
    assert.equal(lore(packs,'ferry','ferry',6,1),'');
});

test('extractor preflight, handoff ranking and off-scene fact isolation', async () => {
    const s = household();
    s.do([op('knowledge.add',{text:'Hidden blueprints underneath the pier',knownBy:['Jo Park']})]);
    const scene = sceneOf(s,'I reach out.');
    for (const contextTokens of [2048,4096,8192,12000,128000]) {
        const models=scripted({extract:{text:'{"ops":[],"nothing":true}'}},{contextTokens,maxOutput:2000});
        const result=await director({models,catalog:CATALOG}).track(scene,'Robin hands Sam the blue mug.',new AbortController().signal);
        if (contextTokens===2048) {
            assert.equal(result.kind,'unread');
            assert.equal(models.calls.length,0);
            continue;
        }
        if (contextTokens === 4096) assert.ok(result.trace.steps[0]!.omittedOperations);
        const req=models.calls[0]!;
        const all=req.messages.map(m=>m.content).join(' ');
        assert.match(all,/item\.give/);
        assert.doesNotMatch(all,/blueprints/);
        assert.ok(req.messages.reduce((n,m)=>n+estimateTokens(m.content)+4,2000)<=contextTokens);
    }
});

test('an oversized narration manifest does not prove delivery or fit',async()=>{
    const scene=sceneOf(household(),'Long message. '.repeat(600));
    const room={contextTokens:1000,maxOutput:500,model:'small'};
    const models=scripted({narrate:{text:'Unused'}},room);
    const d=await director({models,catalog:CATALOG}).turn(scene,new AbortController().signal,()=>{});
    assert.equal(models.calls.length,0);
    const result=given(CATALOG,scene,d.trace,room);
    assert.equal(result.sent,false);
    assert.equal(result.delivery,'rejected');
    assert.equal(result.fits,false);
});

test('missing and repeated elapsed quotes are never assigned a guessed beat',()=>{
    const beat={op:op('clock.advance',{minutes:10}),quote:'They wait.',beat:0};
    for (const reply of ['The watch reads 15:00.', 'They wait. The watch reads 15:00. They wait.'])
        assert.deepEqual(timeEdits(reply,'2026-03-02T15:00',[beat]),[]);
});
