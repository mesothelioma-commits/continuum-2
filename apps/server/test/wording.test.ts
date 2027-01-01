import {test} from 'node:test';
import assert from 'node:assert/strict';
import {reviewQueue} from '@cn2/application';
import {setup,NOTHING} from './play.ts';

const text='"The lantern lanterns-shaped arch swallowed a melody. File that under victory."';
const review=(wording:unknown)=>({text:JSON.stringify({claims:[],wording})});
test('speech and meaning share one review, with no extra edit, read or rewrite',async()=>{
    const e=setup({narrate:{text},extract:NOTHING,review:review([
        {quote:'swallowed a melody',issue:'selection',replace:'untrusted',why:'private'},
        {quote:'File that under victory',issue:'payoff'}])});
    try{
        const t=await e.turn('I wait.');
        assert.equal(t.reply.text,text);
        const rows=reviewQueue(e.ctx(),e.p,e.story)!;
        assert.equal(rows.length,3);
        assert.equal(e.view().reviews,0);
        assert.equal(e.view().diagnostics,3);
        for(const r of rows){
            assert.equal(r.level,'diagnostic');
            assert.equal(r.record.finding.ops.length,0);
            assert.ok(text.includes(r.record.finding.quote));
            assert.doesNotMatch(r.record.finding.why,/private|untrusted/);
        }
        const models=e.models.calls.map(x=>x.purpose).sort();
        assert.deepEqual(models,['extract','narrate','review']);
        const prompt=e.models.calls.find(x=>x.purpose==='review')!.messages[0]!.content;
        assert.match(prompt,/verb and object/);
        assert.match(prompt,/unnatural speech/);
    }finally{e.store.close();}
});

test('optional advice is bounded to the exact final text and respects the player',async()=>{
    const reply='"Are you sure? Are you sure? The flat blue sound."';
    const e=setup({narrate:{text:reply},extract:NOTHING,review:review([
        {quote:'Are you sure?',issue:'voice'},{quote:'flat blue sound',issue:'imagery'},
        {quote:'injected words',issue:'meaning'}])});
    try{
        await e.turn('I mention a flat blue sound.');
        assert.deepEqual(e.reviews(),[]);
        assert.equal(e.models.count('review'),1);
    }finally{e.store.close();}
});

test('legacy reviewer answers and malformed optional advice keep local checks',async()=>{
    for(const wording of [undefined,42,[{quote:'never published',issue:'unknown'}]]){
        const e=setup({narrate:{text:'"The bridge the bridge is clear."'},extract:NOTHING,review:review(wording)});
        try{
            await e.turn('I wait.');
            assert.deepEqual(e.reviews().map(r=>r.finding.quote),['The bridge the bridge']);
            assert.equal(e.models.count('review'),1);
        }finally{e.store.close();}
    }
});

test('review off still uses only the existing narration and tracking calls',async()=>{
    const e=setup({narrate:{text},extract:NOTHING,review:review([])},{settings:{review:false}});
    try{
        await e.turn('I wait.');
        assert.deepEqual(e.reviews(),[]);
        assert.equal(e.models.count('review'),0);
        assert.equal(e.models.count('edit'),0);
    }finally{e.store.close();}
});
