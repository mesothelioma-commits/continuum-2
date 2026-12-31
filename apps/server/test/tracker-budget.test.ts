import test from 'node:test';
import assert from 'node:assert/strict';
import { connectionProblem, trackerBudget } from '@cn2/application';
import { gateway } from '@cn2/intelligence';
import { ownerCommand } from '../src/owner-tool.ts';
import { memorySecrets } from '../src/secrets.ts';
import { ALEX, id, NOTHING, setup } from './play.ts';

const room = {contextTokens:128000,maxOutput:8000,trackerOutput:6000,trackerRetryOutput:10000};
const cut = {finish:'length' as const,text:''};
const calls = (e:ReturnType<typeof setup>) => e.models.calls.filter(c=>c.purpose==='extract').map(c=>c.maxOutput);

test('only truncation increases the reservation, once, for inline and queued tracking',async()=>{
    for (const mode of ['cut','slow','ok','format','disabled']) {
        let release = ()=>{};
        const after = new Promise<void>(r=>{release=r;});
        const e=setup({narrate:{text:'Robin sorts the stamps.'},extract:[
            mode==='format'?{text:'oops'}:mode==='slow'?{...cut,after}:cut,
            mode==='ok'||mode==='format'?NOTHING:cut]});
        try {
            const original=e.models.room;
            Object.assign(e.models,{room:(purpose:string)=>purpose==='extract'?{...room,trackerRetryOutput:mode==='disabled'?6000:10000}:original(purpose)});
            const t=await e.turn('I watch.');
            assert.equal(t.outcome,'committed');
            release();
            await e.work();
            assert.deepEqual(calls(e),mode==='format'?[6000,6000]:mode==='disabled'?[6000]:[6000,10000],mode);
            assert.equal(e.reviews().some(r=>r.finding.kind==='untracked'),!['ok','format'].includes(mode),mode);
        } finally { release(); e.store.close(); }
    }
});

test('tracker override is isolated, validated and persisted without changing other model limits',async()=>{
    const e=setup({}), secrets=memorySecrets();
    try {
        const c={id:'demo',name:'Demo',adapter:'openai' as const,kind:'api' as const,baseUrl:'https://example.invalid',model:'test',
            maxOutput:8000,contextTokens:128000,enabled:true,extra:{},prices:null};
        e.p.models.putConnection(c);
        e.p.models.setAssignments([{purpose:'*',connectionId:c.id,model:null}]);
        e.store.admins.set(ALEX,true);
        const apply=()=>ownerCommand(e.p,e.publish,'Alex',{action:'tracker-limits',story:e.story,expectedOutput:8000,normal:6000,retry:10000},secrets);
        assert.equal(trackerBudget(c,true),8000);
        assert.ok(connectionProblem({...c,trackerRetryOutput:5000}));
        assert.ok(connectionProblem({...c,trackerRetryOutput:128000}));
        assert.equal(apply().status,'configured');
        assert.equal(apply().status,'unavailable');
        const sent:number[]=[];
        const gw=gateway({store:e.p.models,secrets,newId:id,fetch:async(_url,opts)=>{
            sent.push(JSON.parse(String(opts?.body)).max_tokens);
            return new Response(JSON.stringify({choices:[{message:{content:'{}'},finish_reason:'stop'}],
                usage:{prompt_tokens:12,completion_tokens:20,completion_tokens_details:{reasoning_tokens:17}}}),{headers:{'content-type':'application/json'}});
        }});
        for(const [purpose,trackerRetry] of [['extract',false],['extract',true],['narrate',true]] as const){
            const a=await gw.ask({purpose,lane:'core',messages:[{role:'user',content:'Test'}],maxOutput:15000,trackerRetry},new AbortController().signal);
            assert.equal(a.receipt.usage.reasoning,17);
            assert.equal(a.receipt.usage.output,20);
        }
        assert.deepEqual(sent,[6000,10000,8000]);
    } finally {e.store.close();}
});
