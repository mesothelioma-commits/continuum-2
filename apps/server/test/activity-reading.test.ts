import {test} from 'node:test';
import assert from 'node:assert/strict';
import {setup,NOTHING,read,wait} from './play.ts';

const player='I step into the shower and wash. I get out and get dressed.';
const display='My watch shows 15:20.';
const reply='Across the hall someone rearranges the chairs in twelve minutes. '+display;
const good=read(wait(19,display));
for(const [name,extract] of Object.entries({held:good,missed:NOTHING,retry:[{text:'bad'},good]})){
    test('a current reading after completed tasks reconciles once on '+name,async()=>{
        const e=setup({narrate:{text:reply},extract});
        try {
            const t=await e.turn(player);
            assert.equal(t.reply.text,reply);
            assert.equal(e.now().slice(11,16),'15:20');
            await e.work();
            assert.equal(e.now().slice(11,16),'15:20');
            assert.ok(!e.reviews().some(r=>r.finding.ops.some(o=>o.kind==='clock.advance')));
        } finally {e.store.close();}
    });
}
test('entering the shower alone does not count as finishing',async()=>{
    for(const [line,minutes] of [['I step into the shower.',0],['I get into the shower. I dry off.',10],['I get into the shower. When I get out, I get dressed.',13]] as const) {
        const e=setup({narrate:{text:'The room is quiet.'},extract:NOTHING});
        try {
            await e.turn(line);
            assert.equal(e.now().slice(11,16),'15:'+String(1+minutes).padStart(2,'0'));
        } finally {e.store.close();}
    }
});
test('a held reading cannot override incomplete actions, invalid evidence or limits',async()=>{
    for(const [action,text,minutes,limit] of [
        ['I step into the shower.',display,19,60],
        ['I plan to take a shower.',display,19,60],
        [player,'The broken watch shows 15:20.',19,60],
        [player,'"My watch shows 15:20."',19,60],
        [player,'My watch shows 16:01.',60,60],
        [player,display,18,60],
        [player,display,19,12],
        [player,'My watch shows 15:20. The clock reads 15:16.',19,60],
    ] as const){
        const e=setup({narrate:{text},extract:read(wait(minutes,text))},{settings:{maxAdvanceMinutes:limit}});
        try {
            await e.turn(action);
            assert.equal(e.now().slice(11,16),'15:01',text);
            assert.ok(e.reviews().some(r=>r.finding.ops.some(o=>o.kind==='clock.advance')));
        } finally {e.store.close();}
    }
});
