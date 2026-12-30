import {test} from 'node:test';
import assert from 'node:assert/strict';
import {setup,NOTHING,op,read,wait} from './play.ts';

const speech=(n:number)=>'"'+Array(n).fill('hello').join(' ')+'"';
const hint=(quote:string,minutes:number)=>({text:JSON.stringify({ops:[],activities:[{quote,minutes}]})});
const bad={text:'broken'};
const run=async(player:string,text:string,minutes:number,extract=NOTHING)=>{
    const e=setup({narrate:{text},extract});
    try {
        const t=await e.turn(player);
        const expected=new Date(Date.UTC(2026,2,2,15,1+minutes)).toISOString().slice(11,16);
        assert.equal(e.now().slice(11,16),expected,text);
        assert.equal(t.reply.text,text);
        assert.equal(e.models.count('extract'),1);
    } finally {e.store.close();}
};
test('a cited estimate changes the default without an extra request',async()=>{
    await run('I listen.','Robin takes a quick shower.',5,hint('takes a quick shower',5));
    await run('I listen.','Robin takes a quick shower.',10,hint('takes a quick shower',58));
    await run('I listen.','Robin takes a quick shower.',10,hint('some other words',6));
    await run('I make coffee.','The clock reads 15:05.',4);
});
test('sequential actions add, concurrent actions overlap, echoes count once',async()=>{
    await run('I listen.','Robin takes a shower, then gets dressed. The clock reads 15:14.',13);
    await run('I listen.','Robin makes coffee while Sam gets dressed.',4);
    await run('I listen.','While Robin makes coffee, Sam takes a shower. Then Sam gets dressed.',13);
    await run('I make coffee.','Sam makes coffee. Meanwhile Robin gets dressed.',4);
    await run('I listen.','Robin makes coffee. The clock reads 15:05. Then Robin washes the dishes. The clock reads 15:11.',10);
});
test('speech and the task share elapsed time and prior fractions survive',async()=>{
    await run('I listen.','Robin gets dressed.\n'+speech(300),3);
    await run('I listen.','Robin gets dressed.\n'+speech(610),4);
    const e=setup({narrate:[{text:speech(140)},{text:'Robin makes tea.\n'+speech(80)},{text:speech(10)}],extract:NOTHING});
    try {
        for(let i=0;i<3;i++) await e.turn('I listen.');
        assert.equal(e.now().slice(11,16),'15:06');
    } finally {e.store.close();}
});
test('explicit durations win and unsupported estimates cannot create time',async()=>{
    const jump='Two minutes later, the door opens.';
    await run('I watch.','Robin makes coffee. '+jump,2,read(wait(2,jump)));
    await run('I watch.','Robin makes coffee. '+jump,2,bad);
    for(const text of ['Robin wants to make tea.','Robin never makes coffee.','"Robin takes a shower."','Robin remembers yesterday when Sam made coffee.','Robin gestures.','Robin starts to make coffee.','The shower door opens.','If Robin gets dressed, we can leave.','Robin begins making tea.','Robin smiles.']) {
        await run('I watch.',text,0,hint(text,4));
    }
});
test('failed extraction estimates immediately, a successful retry replaces the duration at the same turn',async()=>{
    const e=setup({narrate:{text:'Robin makes tea.'},extract:[bad,hint('makes tea',3)]});
    try {
        await e.turn('I watch.');
        assert.equal(e.now().slice(11,16),'15:05');
        await e.work();
        assert.equal(e.now().slice(11,16),'15:04');
        assert.equal(e.unread(),0);
    } finally {e.store.close();}
});
test('pause, disabled tracking and the configured limit apply to activity time',async()=>{
    for (const mode of ['pause','off','limit']) {
        const e=setup({narrate:{text:'Robin takes a shower.'},extract:NOTHING},{settings:{track:mode!=='off',maxAdvanceMinutes:mode==='limit'?2:60}});
        try {
            if (mode==='pause') e.run(op('clock.pause',{paused:true}));
            await e.turn('I watch.');
            assert.equal(e.now().slice(11,16),'15:01');
        } finally {e.store.close();}
    }
});
test('less predictable work requires a valid unique estimate and repeated evidence is ignored',async()=>{
    const task='Robin assembles a bookcase.';
    await run('I watch.',task,18,hint(task,18));
    await run('I watch.',task,0,bad);
    await run('I watch.',task+' '+task,0,hint(task,18));
    await run('I watch.','Robin is going to assemble a bookcase.',0,hint('assemble a bookcase',18));
    await run('I watch.','Robin showers her with praise.',0);
    await run('I watch.','Robin boils the kettle and makes tea.',4);
    await run('I watch.','Robin makes tea.',4,{text:JSON.stringify({ops:[],nothing:true,activities:'not a list'})});
});
