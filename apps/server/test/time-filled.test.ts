import {test} from 'node:test';
import assert from 'node:assert/strict';
import {setup,read,wait,NOTHING} from './play.ts';

const passage='They burn the seventeen minutes playing cards.';
for(const [mode,extract] of [['read',read(wait(17,passage))],['missed',NOTHING],['retry',[{text:'bad'},read(wait(17,passage))]]] as [string,typeof NOTHING | (typeof NOTHING)[]][]) {
    test('time spent filling a gap counts exactly once on '+mode,async()=>{
        const e=setup({narrate:{text:passage+' The doors open.'},extract});
        try {
            await e.turn('I stay until opening.');
            assert.equal(e.now().slice(11,16),'15:18');
            await e.work();
            assert.equal(e.now().slice(11,16),'15:18');
            assert.equal(e.reviews().some(r=>r.finding.ops.some(o=>o.kind==='clock.advance')),false);
        } finally {e.store.close();}
    });
}
test('plans, speech, disputed amounts and multiple durations cannot authorize this skip',async()=>{
    for(const text of ['Maybe they burn the seventeen minutes playing cards.','"They burn the seventeen minutes playing cards."','They burn the seventeen minutes and then wait for five minutes.',passage]) {
        const e=setup({narrate:{text},extract:read(wait(text===passage?18:17,text))});
        try {
            await e.turn('I watch.');
            assert.equal(e.now().slice(11,16),'15:01');
        } finally {e.store.close();}
    }
});
