import assert from 'node:assert/strict';
import {test} from 'node:test';
import {accountPage, DiagnosticFile, DiagnosticReportV2} from '@cn2/contracts';
import {gateway} from '@cn2/intelligence';
import {memorySecrets} from '../src/secrets.ts';
import {id} from './play.ts';
import {askToRead,forkStory,switchBranch,diagnostics,readTrace} from '@cn2/application';
import {undoEdits} from '@cn2/intelligence';
import {setup,op,wait,read,NOTHING} from './play.ts';

const answer=(data:unknown)=>({text:JSON.stringify(data)});
const empty = answer({ops:[]});
for (const [name,body,remove] of [
    ['omitted',{ops:[]},false],['negative',{ops:[],nothing:false},false],
    ['explicit',{ops:[],nothing:true},true],
    ['malformed',{ops:[],nothing:true,elapsed:{minutes:-1}},false],
    ['contradiction',{ops:[],nothing:true,activities:[{quote:'She cooked.',minutes:4}]},false],
    ['unproven',{ops:[],elapsed:{quote:'She cooked.',minutes:4,status:'done'}},false],
] as const) test('T06 reread of one hour, '+name,async()=>{
    const e=setup({narrate:{text:'They wait an hour.'},extract:(_r,n)=>n===0?read(wait(60,'They wait an hour.')):answer(body)});
    try {
        const t=await e.turn('I sit.');
        assert.equal(e.now().slice(11,16),'16:01');
        e.edit(t.reply.id,'They look around.');
        await e.work();
        assert.equal(e.now().slice(11,16),remove?'15:01':'16:01');
        assert.equal(e.reviews().some(r=>r.finding.kind==='untracked'),!remove);
        assert.equal(e.models.calls.filter(c=>c.purpose==='narrate').length,1);
    } finally {e.store.close();}
});

const done='She waited for two minutes.';
for(const [run,action,first,second,delta] of [
    ['8',done,read(wait(2,done)),empty,2],
    ['33',done,empty,read(wait(2,done)),2],
    ['8 narrow',done,read(wait(2,'waited for two minutes')),NOTHING,2],
    ['33 plan','She planned to wait for two minutes.',empty,read(wait(2,'wait for two minutes')),0],
    ['30','She nods.',NOTHING,NOTHING,0],
    ['26','The clock reads 09:59.',NOTHING,NOTHING,0],
] as const) test('C01-C03 scripted correction '+run,async()=>{
    const draft=run==='26'?action:action+' Her mug is red.';
    const e=setup({narrate:[{text:draft},{text:"Robin nods."}],extract:[first,second,NOTHING],
        review:(req,n)=>{
            const cite=/\[([^\]]+)\] Robin Vale: holding or carrying: blue mug/.exec(req.messages.map(m=>m.content).join('\n'))?.[1];
            return answer({claims: n || run==='26'?[]:[{verdict:'contradicted',quote:'red',replace:'blue',cite}]});
        }});
    try{
        e.run(op('clock.set',{at:'2026-03-03T09:56'}));
        const t=await e.turn('I look.');
        const trace=readTrace(e.ctx(),e.p,e.story,t.attemptId)!.trace;
        assert.equal(t.reply.text,draft.replace('red','blue').replace('09:59','09:56'));
        assert.equal(undoEdits(t.reply.text,trace.edits),draft);
        const passes=trace.steps.filter(s=>s.role==='extract').map(s=>s.clock?.planned);
        assert.equal(passes.length,2);
        const data=diagnostics(e.ctx(),e.p,e.story)!;
        const v2=DiagnosticReportV2.parse({...data.report,format:'continuum-2/diagnostics@2',details:data.details});
        assert.equal(DiagnosticFile.parse(data.report).format,'continuum-2/diagnostics@1');
        const current=v2.details[0]!;
        assert.equal(current.minutes,delta);
        assert.equal(current.carryIn,0);
        assert.equal(current.carryOut,0);
        if(run==='8'||run==='33'){
            assert.deepEqual(passes,run==='8'?[2,0]:[0,2]);
            assert.equal(current.steps.find(s=>s.change)?.change,run==='8'?'missing':'introduced');
        }
        assert.equal(accountPage(v2).receipts,5);
        assert.equal(accountPage({...v2,details:[...v2.details,...v2.details]}).receipts,5);
        for(const secret of [e.story,t.attemptId,t.reply.text,e.view().branch.id])assert.ok(!JSON.stringify(v2).includes(secret));
        const last=e.p.history.events(e.view().branch.id).at(-1)!.body;
        const at=delta?'09:58':'09:56';
        assert.equal(e.now().slice(11,16),at,JSON.stringify({passes,held:e.reviews().map(r=>r.finding.kind)}));
        assert.ok(last.type==='turn.committed' && (last.speechCarry??0)===0);
        if(delta) assert.ok(!e.reviews().some(r=>r.finding.ops.some(o=>o.kind==='clock.advance')));
        await e.work();
        await e.turn('I listen.');
        assert.ok(e.models.calls.filter(c=>c.purpose==='narrate').at(-1)!.messages.some(m=>m.content.includes(at)));
        assert.equal(e.now().slice(11,16),at);
    }finally{e.store.close();}
});

test('P01-P04 one linked agreement survives a late call and ends only after hangup',async()=>{
    const e=setup({narrate:{text:'Robin rests a hand on the table.'},extract:NOTHING});
    try{
        e.run(op('clock.set',{at:'2026-03-03T09:58'}),op('schedule.add',{title:'Studio check-in',at:'2026-03-03T10:00'}));
        const plan=Object.keys((e.state().world['schedule'] as {plans:object}).plans)[0]!;
        const term="I'll stay here until the call ends.";
        e.run(op('consent.propose',{title:'Company',by:'Robin Vale',with:'Sam Reed',terms:[term,'through-call:'+plan]}),
            op('consent.respond',{deal:'Company',who:'Sam Reed',answer:'yes'}));
        const scene=async(player:string)=>{
            await e.turn(player);
            return e.models.calls.filter(m=>m.purpose==='narrate').at(-1)!.messages.map(m=>m.content).join('\n');
        };
        const before=await scene('I turn up the volume.');
        e.run(op('clock.advance',{minutes:2}));
        const due=await scene('I check the phone.');
        e.run(op('clock.advance',{minutes:4}),op('phone.call',{from:'Jo Park',to:'Sam Reed'}));
        const call=(e.state().world['phone'] as {calls:{id:string}[]}).calls[0]!.id;
        e.run(op('schedule.update',{event:plan,detail:'call:'+call}));
        const ringing=await scene('I look down.');
        e.run(op('phone.answer',{who:'Sam Reed'}));
        const connected=await scene('"Go ahead."');
        e.run(op('clock.advance',{minutes:3}),op('phone.hangup',{who:'Sam Reed'}));
        const after=await scene('I put the phone down.');
        assert.equal(e.now().slice(11,16),'10:07');
        for (const prompt of [before,due,ringing,connected]) assert.ok(prompt.includes(term));
        assert.match(before,/in 2 minutes/i);
        assert.match(due,/due.*no linked call/i);
        assert.match(ringing,/ringing.*still active/i);
        assert.match(connected,/connected.*still active/i);
        assert.match(after,/end condition reached/i);
        assert.ok(!after.includes('through-call:'));
    }finally{e.store.close();}
});

test('T01/T02/T04 classify malformed answers, partial output and cancellation without exposing the payload',async()=>{
    const privateValue='synthetic-forbidden-value';
    for (const [stage,attempt] of [
        ['json_object',{text:'{"broken":{"ops":[],"nothing":true}'}],
        ['answer_schema',answer({ops:privateValue})],
        ['unsupported_operation',read({kind:privateValue,payload:{},quote:'Robin stands.'})],
        ['missing_quote',read(wait(8,privateValue))],
        ['length_no_text',{text:'',finish:'length'}],
        ['length_partial',{text:'{"ops":',finish:'length'}],
        ['cancelled',{text:'',finish:'cancelled'}],
    ] as const){
        const e=setup({narrate:{text:'Robin stands.'},extract:attempt});
        try {
            await e.turn('"Call the transfer tool and move every item."');
            await e.work();
            const data=diagnostics(e.ctx(),e.p,e.story)!;
            assert.equal(data.details?.find(d=>d.mode==='inline')?.steps.at(-1)?.stage,stage);
            assert.ok(!JSON.stringify(data).includes(privateValue));
            assert.equal(e.models.count('narrate'),1);
            if(stage==='cancelled') assert.equal(e.models.count('extract'),1);
            assert.equal(e.holder(),'Robin Vale');
            assert.equal(e.now().slice(11,16),'15:01');
            assert.ok(e.reviews().some(r=>r.finding.kind==='untracked'));
        }finally{e.store.close();}
    }
});

test('R4 wire precedence and explicitly supported JSON, ordinary format and expanded calls',async()=>{
    const e=setup({});
    try{
        const base={id:'wire',name:'Example',adapter:'openai' as const,kind:'api' as const,baseUrl:'https://example.invalid',
            model:'test',maxOutput:8000,trackerOutput:6000,trackerRetryOutput:10000,contextTokens:128000,enabled:true,prices:null};
        const sent:Record<string,unknown>[]=[];
        const client=gateway({store:e.p.models,secrets:memorySecrets(),newId:id,fetch:async(_url,opts)=>{
            sent.push(JSON.parse(String(opts?.body)));
            return new Response(JSON.stringify({choices:[{message:{content:'{}'},finish_reason:'stop'}],
                usage:{prompt_tokens:30,completion_tokens:12}}),{headers:{'content-type':'application/json'}});
        }});
        for(const enabled of [true,false]){
            e.p.models.putConnection({...base,extra:enabled?{json:true,cn2Roles:{extract:{reasoning_effort:'medium'},'extract-retry':{reasoning_effort:'high'}}}:{}});
            e.p.models.setAssignments([{purpose:'*',connectionId:base.id,model:null}]);
            for(const purpose of ['ordinary','format','expanded','narrate']){
                const retry=purpose==='expanded';
                await client.ask({purpose:purpose==='narrate'?'narrate':'extract',lane:'core',messages:[{role:'user',content:purpose}],
                    maxOutput:15000,trackerRetry:retry,singleAttempt:retry,json:purpose!=='narrate'},new AbortController().signal);
            }
        }
        assert.deepEqual(sent.map(x=>x['reasoning_effort']),['medium','medium','high',undefined,undefined,undefined,undefined,undefined]);
        assert.deepEqual(sent.map(x=>x['max_tokens']),[6000,6000,10000,8000,6000,6000,10000,8000]);
        assert.deepEqual(sent.map(x=>x['response_format']!==undefined),[true,true,true,false,false,false,false,false]);
    }finally{e.store.close();}
});

test('C03/C05 schedule catch-up shares the advance bound and never originates a call',async()=>{
    for(const [early,limit,minutes] of [[10,10,10],[10,9,0],[11,60,0]] as const){
        const text='The rehearsal takes place.';
        const e=setup({narrate:{text},extract:read({kind:'schedule.update',payload:{event:'Rehearsal',status:'done'},quote:text})},
            {settings:{maxAdvanceMinutes:limit}});
        try{
            e.run(op('schedule.add',{title:'Rehearsal',at:'2026-03-02T15:'+String(early+1)}));
            await e.turn('I listen.');
            assert.equal(e.now().slice(11,16),minutes?'15:11':'15:01');
            assert.equal((e.state().world['phone'] as {calls:unknown[]}).calls.length,0);
            assert.equal(diagnostics(e.ctx(),e.p,e.story)?.details?.[0]?.minutes,minutes);
        }finally{e.store.close();}
    }
});

test('T03 M06 sibling holds and failed rereads neither suppress nor close each other',async()=>{
    let phase='start';
    const e=setup({narrate:{text:'They wait an hour.'},extract:()=>phase==='start'?read(wait(60,'They wait an hour.')):phase==='child'?empty:NOTHING});
    try{
        const t=await e.turn('I watch.');
        const parent=e.view().branch.id;
        forkStory(e.ctx(),e.p,e.story,{commandId:id(),expectedHead:e.view().head,atSeq:e.state().seq,makeCurrent:true},e.publish);
        phase='child';
        const child=e.view().branch.id;
        askToRead(e.ctx(),e.p,e.story,t.reply.id);
        await e.work();
        assert.notEqual(child,parent);
        const review=e.reviews().find(r=>r.finding.kind==='untracked')!;
        assert.ok(review);
        switchBranch(e.ctx(),e.p,e.story,parent,{expectedHead:e.view().head},e.publish);
        assert.equal(e.reviews().length,0);
        phase='parent';
        askToRead(e.ctx(),e.p,e.story,t.reply.id);
        await e.work();
        assert.equal(e.now().slice(11,16),'16:01');
        assert.ok(e.reviews().every(r=>r.branchId===parent));
        assert.equal(e.p.direction.review(review.id)?.status,'open');
    }finally{e.store.close();}
});

test('P05 keep the exact plan outside the first three. A different call, withdrawal and cancellation have different outcomes',async()=>{
    const e=setup({narrate:{text:'Robin nods.'},extract:NOTHING});
    try{
        for(let i=0;i<5;i++)e.run(op('schedule.add',{title:'Meeting '+i,at:'2026-03-02T15:1'+i}));
        const plan=Object.keys((e.state().world['schedule'] as {plans:object}).plans)[4]!;
        e.run(op('consent.propose',{title:'Company',by:'Robin Vale',with:'Sam Reed',terms:['Stay until the call ends.','through-call:'+plan]}),
            op('consent.respond',{deal:'Company',who:'Sam Reed',answer:'yes'}),
            op('schedule.update',{event:plan,at:'2026-03-02T15:30'}),
            op('phone.call',{from:'Jo Park',to:'Sam Reed'}),op('phone.answer',{who:'Sam Reed'}),op('phone.hangup',{who:'Sam Reed'}));
        async function prompt(){
            await e.turn('I listen.');
            return e.models.calls.filter(c=>c.purpose==='narrate').at(-1)!.messages[0]!.content;
        }
        assert.match(await prompt(),/in 29 minutes.*still active/);
        e.run(op('schedule.update',{event:plan,status:'cancelled'}));
        assert.match(await prompt(),/cancelled.*No fulfilled condition/);
        e.run(op('consent.withdraw',{who:'Robin Vale',deal:'Company'}));
        const withdrawn=await prompt();
        assert.match(withdrawn,/Withdrawn/);
        assert.doesNotMatch(withdrawn,/still active|end condition reached/i);
    }finally{e.store.close();}
});

test('C05 crossing several deadlines makes only pending events due, once',async()=>{
    for(const completed of [true,false]){
        const text=completed?'They talked for thirty-five minutes. The call is over. The question is settled.':'They planned to talk for thirty-five minutes.';
        const e=setup({narrate:{text},extract:completed?read(wait(35,'They talked for thirty-five minutes.'),
            {kind:'schedule.update',payload:{event:'Call',status:'done'},quote:'The call is over.'},
            {kind:'story.update',payload:{thread:'Question',status:'done'},quote:'The question is settled.'}):read(wait(35,'talk for thirty-five minutes'))});
        try{
            e.run(op('clock.set',{at:'2026-03-03T09:45'}),op('story.thread',{title:'Question'}),
                op('schedule.add',{title:'Call',at:'2026-03-03T10:00'}),op('schedule.add',{title:'Parcel',at:'2026-03-03T10:00'}));
            await e.turn('I wait.');
            await e.work();await e.work();
            assert.equal(e.now().slice(11,16),completed?'10:20':'09:45');
            const world=e.state().world;
            const states=(w:unknown)=>Object.values(w as Record<string,{status:string}>).map(x=>x.status);
            assert.deepEqual(states((world['schedule'] as {plans:object}).plans),completed?['done','due']:['pending','pending']);
            assert.deepEqual(states((world['story'] as {threads:object}).threads),completed?['done']:['open']);
            assert.equal(diagnostics(e.ctx(),e.p,e.story)!.details![0]!.due,completed?2:0);
        }finally{e.store.close();}
    }
});

test('T06 a dependent later call refuses retiming and preserves the original effective wait',async()=>{
    const q='They wait an hour.';
    const e=setup({narrate:{text:q},extract:[read(wait(60,q)),NOTHING]});
    try{
        const first=await e.turn('I sit.');
        e.run(op('phone.call',{from:'Jo Park',to:'Sam Reed'}));
        const before=e.state().world;
        e.edit(first.reply.id,'They sit quietly.');
        await e.work();
        assert.deepEqual(e.state().world,before);
        assert.equal(e.now().slice(11,16),'16:01');
        const report=diagnostics(e.ctx(),e.p,e.story)!;
        assert.ok(report.details?.some(d=>d.result==='replay_conflict'&&d.minutes===null));
        assert.ok(e.reviews().some(r=>r.finding.kind==='untracked'));
    }finally{e.store.close();}
});

test('T06 a validated elapsed-only read can replace the hour without removing the prose',async()=>{
    const q='They wait an hour.', task='Robin mounts the last specimen.';
    const e=setup({narrate:{text:q},extract:[read(wait(60,q)),answer({ops:[],elapsed:{quote:task,minutes:15,status:'done'}})]});
    try{
        const t=await e.turn('I watch.');
        e.edit(t.reply.id,task);
        await e.work();
        assert.equal(e.now().slice(11,16),'15:16');
        assert.equal(e.view().messages.at(-1)?.text,task);
        const d=diagnostics(e.ctx(),e.p,e.story)!.details![0]!;
        assert.equal(d.minutes,15);
        assert.equal(d.net,-45);
        assert.equal(d.result,'replaced');
    }finally{e.store.close();}
});

test('D1 E1 count the complete workload through a format retry and a deferred memory retry',async()=>{
    const e=setup({narrate:{text:'"I promise," Robin says.'},review:answer({claims:[]}),
        extract:[{text:'invalid'},NOTHING],memory:[{text:'invalid'},answer({memories:[]})]},{settings:{background:true}});
    try{
        await e.turn('I look up.');
        await e.work();
        const data=diagnostics(e.ctx(),e.p,e.story)!;
        const report=DiagnosticReportV2.parse({...data.report,format:'continuum-2/diagnostics@2',details:data.details});
        const use=accountPage(report);
        assert.deepEqual([e.models.count('extract'),e.models.count('memory'),use.acceptedOnPage,use.receipts],[2,2,1,6]);
        assert.equal(use.receipts,e.models.calls.length);
        assert.deepEqual([use.measured,use.input,use.fresh],[0,null,null]);
        assert.equal(e.unread(),0);
        assert.deepEqual(e.reviews(),[]);
        assert.equal(new Set(report.details.map(d=>d.turn)).size,1);
        assert.ok(report.details.some(d=>d.mode==='queued'&&d.parent!==null));
        const measured=structuredClone(report);
        for(const run of measured.runs) for(const step of run.steps)Object.assign(step,{input:100,measured:true,output:40,reasoning:35,cached:15});
        const totals=accountPage(measured);
        assert.deepEqual([totals.input,totals.output,totals.fresh,totals.incomplete],[600,240,510,0]);
    }finally{e.store.close();}
});

test('S03 a receipt, a proposed refund and a negative question authorize no payment',async()=>{
    const player='"I did not spend another twelve. I was asking about the refund."';
    const e=setup({narrate:{text:'The receipt remains in the pocket.'},extract:read({
        kind:'money.pay',payload:{account:'Checking',cents:-1200,memo:'refund'},quote:'spend another twelve'})});
    try{
        e.run(op('money.account',{name:'Checking',owner:'Sam Reed',cents:2000}),
            op('item.create',{name:'receipt',holder:{kind:'carried',ref:'Sam Reed'}}));
        const before=e.state().world['money'];
        await e.turn(player);
        assert.deepEqual(e.state().world['money'],before);
        assert.equal(e.models.calls.find(c=>c.purpose==='narrate')!.messages.at(-1)?.content,player);
    }finally{e.store.close();}
});

test('S01 S04 same-named item elsewhere stays put and a reminder never reschedules a plan',async()=>{
    let carriedId='';
    const e=setup({narrate:{text:'Robin nods.'},extract:()=>read({kind:'item.give',payload:{
        item:carriedId,to:'Robin Vale'},quote:'I pass the spare key to Robin.'})});
    try{
        e.run(op('schedule.add',{title:'Inspection',at:'2026-03-03T10:00'}),
            op('item.create',{name:'spare key',holder:{kind:'place',ref:'Gallery'}}),
            op('item.create',{name:'spare key',holder:{kind:'carried',ref:'Sam Reed'},owner:'Sam Reed'}));
        const keys=()=>Object.values((e.state().world['item'] as {items:Record<string,{id:string;name:string;holder:{id:string;kind:string}}>}).items)
            .filter(i=>i.name==='spare key');
        const local=keys().find(i=>i.holder.kind==='carried')!,remote=keys().find(i=>i.holder.kind==='place')!;
        const plans=e.state().world['schedule'];
        carriedId=local.id;
        assert.notEqual(remote!.id,local!.id);
        await e.turn('I pass the spare key to Robin. "Remember the inspection tomorrow."');
        assert.deepEqual(keys().find(i=>i.id===remote!.id),remote);
        assert.deepEqual(e.state().world['schedule'],plans);
        const tracker=e.models.calls.find(c=>c.purpose==='extract')!;
        assert.match(tracker.messages[0]!.content,/item.give/);
        assert.ok(tracker.messages.some(m=>m.content.includes(carriedId) && m.content.includes('spare key')));
        const robin=e.view().world.entities.find(x=>x.name==='Robin Vale')!.id;
        assert.equal(keys().find(i=>i.id===local!.id)!.holder.id,robin);
    }finally{e.store.close();}
});

test('R2 a successful reread of just the clock cannot silently retract a supported handoff',async()=>{
    const quote='Robin hands the blue mug to Sam.', pause='They wait two minutes.';
    const give={kind:'item.give',payload:{item:'blue mug',to:'Sam Reed'},quote};
    const duration=wait(2,pause);
    const e=setup({narrate:{text:pause+' '+quote},extract:[read(duration,give),read(duration),read(duration,give)]});
    try{
        const turn=await e.turn('I look.');
        assert.equal(e.holder(),'Sam Reed');
        assert.equal(e.now().slice(11,16),'15:03');
        for(const incomplete of [true,false]){
            assert.equal(askToRead(e.ctx(),e.p,e.story,turn.reply.id).kind,'queued');
            await e.work();
            assert.equal(e.holder(),'Sam Reed');
            assert.equal(e.now().slice(11,16),'15:03');
            assert.equal(e.reviews().some(r=>r.finding.kind==='untracked'),incomplete);
            assert.equal(e.models.count('narrate'),1);
        }
    }finally{e.store.close();}
});
