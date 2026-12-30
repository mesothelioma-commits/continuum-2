import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readTrace,diagnostics} from '@cn2/application';
import {setup,NOTHING,read,wait} from './play.ts';

const correction={text:JSON.stringify({claims:[{quote:'red',replace:'blue',cite:'now/time',verdict:'contradicted'}]})};
const clear={text:'{"claims":[]}'};

test('independent wording checks overlap a slow first read, but neither result is skipped',async()=>{
    const gate=Promise.withResolvers<void>();
    const e=setup({narrate:{text:'The red clock ticks.'},review:[correction,clear],extract:[{...NOTHING,after:gate.promise},NOTHING]});
    try {
        const messages=e.view().messages.length;
        const result=e.turn('I listen.');
        await new Promise<void>(resolve=>setImmediate(resolve));
        const calls=e.models.calls.filter(c=>c.purpose==='extract');
        const unchanged=e.view().messages.length===messages;
        gate.resolve();
        const t=await result;
        assert.equal(calls.length,2);
        assert.ok(unchanged);
        assert.match(calls[1]!.messages.at(-1)!.content,/The blue clock ticks/);
        assert.equal(t.reply.text,'The blue clock ticks.');
        assert.equal(e.models.count('review'),2);
        assert.equal(e.models.count('extract'),2);
        assert.deepEqual(readTrace(e.ctx(),e.p,e.story,t.attemptId)!.trace.steps.slice(-4).map(s=>s.role),['extract','review','extract','review']);
    } finally { gate.resolve();e.store.close(); }
});

test('a display waits for elapsed time before the next read',async()=>{
    const gate=Promise.withResolvers<void>();
    const move=read(wait(3,'They wait three minutes.'));
    const e=setup({narrate:{text:'They wait three minutes. The red clock reads 15:01.'},review:[correction,clear],extract:[{...move,after:gate.promise},move]});
    try {
        const result=e.turn('I listen.');
        await new Promise<void>(resolve=>setImmediate(resolve));
        const n=e.models.count('extract');
        gate.resolve();
        const t=await result;
        assert.equal(n,1);
        assert.equal(e.models.count('extract'),2);
        assert.match(t.reply.text,/blue/);
    } finally {gate.resolve();e.store.close();}
});

test('an unusable read retains only categorical reasons and still needs tracking',async()=>{
    const e=setup({narrate:{text:'Wind.'},extract:read(wait(3,'invented words'),{kind:'private-command',payload:{},quote:'Wind.'})});
    try {
        const t=await e.turn('I listen.');
        const step=readTrace(e.ctx(),e.p,e.story,t.attemptId)!.trace.steps.find(s=>s.role==='extract')!;
        assert.equal(step.ok,false);
        assert.deepEqual(step.dropped,['quote is not in the text','unsupported operation']);
        const report=JSON.stringify(diagnostics(e.ctx(),e.p,e.story)!.report);
        assert.match(report,/missing-quote/);
        assert.match(report,/validation/);
        assert.doesNotMatch(report,/invented words|private-command/);
        assert.equal(e.unread(),1);
    } finally {e.store.close();}
});
