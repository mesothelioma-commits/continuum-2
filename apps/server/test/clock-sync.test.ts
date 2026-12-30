import {test} from 'node:test';
import assert from 'node:assert/strict';
import {dismissReview,undoEvent} from '@cn2/application';
import {setup,NOTHING,op,read,wait} from './play.ts';

const speech=(n:number)=>'"'+Array(n).fill('hello').join(' ')+'"';
const bad={text:'bad'};
test('unread dialogue ticks immediately, keeps the queue, and is replaced on retry and edit',async()=>{
    const e=setup({narrate:{text:speech(149)},extract:[bad,NOTHING,NOTHING]});
    try {
        const t=await e.turn(speech(2));
        assert.equal(e.now().slice(11,16),'15:02');
        assert.equal(e.unread(),1);
        await e.work();
        assert.equal(e.models.count('extract'),2);
        assert.equal(e.unread(),0);
        assert.equal(e.now().slice(11,16),'15:02');
        e.edit(t.reply.id,'Silence.');
        await e.work();
        assert.equal(e.now().slice(11,16),'15:01');
    } finally {e.store.close();}
});
test('a deferred exchange uses the unread fraction and replay never adds a second tick',async()=>{
    const e=setup({narrate:[{text:speech(115)},{text:speech(35)}],extract:[bad,NOTHING,NOTHING]});
    try {
        await e.turn('I listen.');
        const t=await e.turn('I listen.');
        assert.equal(e.now().slice(11,16),'15:02');
        await e.work();
        assert.equal(e.unread(),0);
        assert.equal(e.now().slice(11,16),'15:02');
        assert.equal(undoEvent(e.ctx(),e.p,e.story,{...e.cmd(),seq:t.reply.seq},e.publish).kind,'committed');
        assert.equal(e.now().slice(11,16),'15:01');
    } finally {e.store.close();}
});
test('a unique narrated skip survives exhausted tracking and dismissal',async()=>{
    const e=setup({narrate:{text:'Two minutes later, the bell rings.'},extract:bad});
    try {
        await e.turn('I listen.');
        assert.equal(e.now().slice(11,16),'15:03');
        await e.work();
        const r=e.reviews().find(r=>r.finding.kind==='untracked')!;
        assert.equal(dismissReview(e.ctx(),e.p,e.story,r.id,e.cmd(),e.publish).kind,'committed');
        assert.equal(e.now().slice(11,16),'15:03');
        assert.equal(e.unread(),0);
    } finally {e.store.close();}
});
test('failed reads respect pause, advance limits, and quoted plans',async()=>{
    for (const text of ['Two minutes later, the bell rings.', '"We could wait for five minutes."',speech(155)]) {
        const e=setup({narrate:{text},extract:bad},{settings:{maxAdvanceMinutes:1}});
        try {
            if(text===speech(155)) e.run(op('clock.pause',{paused:true}));
            await e.turn('I listen.');
            assert.equal(e.now().slice(11,16),'15:01');
        } finally {e.store.close();}
    }
});

for (const delayed of [true,false]) test('speech before a displayed minute and a separate jump counts once, delayed='+delayed,async()=>{
    const display='The clock reads 15:02.', jump='Two minutes later, the gate opens.';
    const text=speech(31)+'\n\n'+display+' '+jump;
    const good=read(wait(1,display),wait(2,jump));
    const e=setup({narrate:[{text:speech(115)},{text}],extract:delayed?[bad,bad,bad,good]:[NOTHING,good]});
    try {
        await e.turn(speech(9));
        await e.work();
        await e.turn('I listen.');
        assert.equal(e.now().slice(11,16),'15:04');
        await e.work();
        assert.equal(e.now().slice(11,16),'15:04');
        assert.equal(e.reviews().some(r=>r.finding.ops.some(o=>o.kind==='clock.advance')),false);
    } finally {e.store.close();}
});
test('display checks use only speech completed at that point',async()=>{
    const text='The clock reads 15:01.\n'+speech(150)+'\nThe clock reads 15:02.';
    const e=setup({narrate:{text},extract:NOTHING});
    try {
        const t=await e.turn('I listen.');
        assert.equal(t.reply.text,text);
        assert.equal(e.now().slice(11,16),'15:02');
    } finally {e.store.close();}
});

test('an unsupported retry cannot take back a minute earned by dialogue',async()=>{
    const display='The clock reads 15:55.';
    const e=setup({narrate:{text:speech(150)+'\n'+display},extract:[bad,read(wait(54,display))]});
    try {
        await e.turn('I listen.');
        assert.equal(e.now().slice(11,16),'15:02');
        await e.work();
        assert.equal(e.now().slice(11,16),'15:02');
        assert.ok(e.reviews().some(r=>r.finding.kind==='untracked'));
    } finally {e.store.close();}
});
test('tracking off leaves even a clear jump and long dialogue alone',async()=>{
    const e=setup({narrate:{text:speech(150)+'\nTwo minutes later, the gate opens.'},extract:bad},{settings:{track:false}});
    try {
        await e.turn('I listen.');
        assert.equal(e.now().slice(11,16),'15:01');
        assert.equal(e.models.count('extract'),0);
    } finally {e.store.close();}
});
