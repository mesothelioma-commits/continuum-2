import {test} from 'node:test';
import assert from 'node:assert/strict';
import {sceneAt, undoEvent} from '@cn2/application';
import {setup,op,read,NOTHING,wait} from './play.ts';

const speech=(n:number)=>'"'+Array(n).fill('hello').join(' ')+'"';
test('both speakers share the minute, carry survives another turn and undo restores the prior fraction',async()=>{
    const e=setup({narrate:{text:speech(70)},extract:NOTHING});
    try {
        await e.turn(speech(20));
        assert.equal(e.now().slice(11,16),'15:01');
        const t=await e.turn(speech(10));
        assert.equal(e.now().slice(11,16),'15:02');
        assert.equal(undoEvent(e.ctx(),e.p,e.story,{...e.cmd(),seq:t.reply.seq},e.publish).kind,'committed');
        assert.equal(e.now().slice(11,16),'15:01');
        await e.turn(speech(10));
        assert.equal(e.now().slice(11,16),'15:02');
        await e.turn(speech(60));
        assert.equal(e.now().slice(11,16),'15:03');
    } finally { e.store.close(); }
});
test('explicit time, pauses and narration cannot earn duplicate speech minutes',async()=>{
    const e=setup({narrate:[{text:'They waited for five minutes. '+speech(160)},{text:speech(200)},{text:'Quiet. '.repeat(200)},{text:speech(301)}],extract:[read(wait(5,'They waited for five minutes.')),NOTHING,NOTHING,NOTHING]});
    try {
        await e.turn('I wait.');
        assert.equal(e.now().slice(11,16),'15:06');
        e.run(op('clock.pause',{paused:true}));
        await e.turn('I listen.');
        e.run(op('clock.pause',{paused:false}));
        await e.turn('I listen.');
        assert.equal(e.now().slice(11,16),'15:06');
        await e.turn('I listen.');
        assert.equal(e.now().slice(11,16),'15:08');
    } finally { e.store.close(); }
});
test('delayed tracking preserves the words left over for the next exchange',async()=>{
    const e=setup({narrate:{text:speech(75)},extract:[{text:'bad'},NOTHING,NOTHING]});
    try {
        await e.turn('I listen.');
        await e.work();
        await e.turn('I listen.');
        assert.equal(e.now().slice(11,16),'15:02');
    } finally { e.store.close(); }
});
test('a touched sleeve cannot change clothing, an unfastening can, and the next scene shows it',async()=>{
    const touch='Robin touches a jacket sleeve.', open='Robin unbuttons the jacket.';
    const change=(quote:string)=>read({kind:'clothing.wear',payload:{item:'Blue jacket',open:true},quote});
    const e=setup({narrate:[{text:touch},{text:open}],extract:[change(touch),change(open)]});
    const outfit=()=>sceneAt(e.p,{storyId:e.story,branchId:e.view().branch.id,seq:e.state().seq,attemptId:null,player:''}).sections.find(x=>x.id==='present')!.lines.map(l=>l.text).join(' ');
    try {
        e.run(op('item.create',{name:'Blue jacket',holder:{kind:'worn',ref:'Robin Vale'}}),op('clothing.wear',{item:'Blue jacket',open:false}));
        await e.turn('I look.');
        assert.match(outfit(),/Blue jacket \[closed\]/);
        assert.ok(e.reviews().some(r=>r.finding.ops.some(o=>o.kind==='clothing.wear')));
        await e.turn('I listen.');
        assert.match(outfit(),/Blue jacket \[open\]/);
    } finally { e.store.close(); }
});

test('the configured limit also applies to speech and a clock set clears fractional time',async()=>{
    const e=setup({narrate:[{text:speech(310)},{text:speech(149)},{text:speech(2)}],extract:NOTHING},{settings:{maxAdvanceMinutes:1}});
    try {
        await e.turn('I listen.');
        assert.equal(e.now().slice(11,16),'15:01');
        await e.turn('I listen.');
        e.run(op('clock.set',{at:'16:00'}));
        await e.turn('I listen.');
        assert.equal(e.now().slice(11,16),'16:00');
    } finally {e.store.close();}
});
test('a reviewer returning unchanged words cannot cause a repeated extraction',async()=>{
    const text='The clock ticks.';
    const review={text:JSON.stringify({claims:[{verdict:'contradicted',quote:text,cite:'now/time',replace:text}]})};
    const e=setup({narrate:{text},review,extract:NOTHING});
    try {
        await e.turn('I listen.');
        assert.equal(e.models.count('extract'),1);
        assert.equal(e.models.count('review'),1);
    } finally {e.store.close();}
});
