import {test} from 'node:test';
import {anotherReply} from '@cn2/application';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { openStore,portsOf } from '@cn2/persistence';
import { setCampaignLore,moduleCatalog,changePacks,createStory,campaignMenu,campaignMove,campaignShelf,campaignRequest,sceneAt,stateAt,viewStory,sendTurn,runAttempt,saveItem,exportStory,runCommand } from '@cn2/application';
import { CampaignFile, PersonaBody } from '@cn2/contracts';
import { ownerCommand } from '../src/owner-tool.ts';
import { ALEX,setup,id,NOTHING,BLAIR,op } from './play.ts';

const file=CampaignFile.parse(JSON.parse(readFileSync(new URL('../../../fixtures/clock-shop.campaign.json',import.meta.url),'utf8')));
const b=file.payload;
function fixture(intent?:{text:string|((req:{messages:readonly unknown[]})=>string)}){
    const e=setup({...(intent?{intent}:{}),narrate:{text:'A clock strikes.'},extract:NOTHING,review:{text:'{"claims":[]}'}});
    const req=(x:unknown)=>campaignRequest(e.ctx(),e.p,x);
    const install={action:'install',file}, r=req(install);
    assert.ok(r.approval,r.error);
    assert.equal(campaignShelf(e.ctx(),e.p).length,0);
    assert.ok(req({...install,approve:r.approval}).campaign);
    const config={id:b.id,version:1,player:'maker',title:'Trial',key:id()};
    const launch=(x:object={})=>{
        const r=req({action:'launch',setup:{...config,...x}});
        assert.ok(r.story,r.error);
        return r.story;
    };
    const state=(s:string)=>stateAt(e.p,e.p.history.currentBranch(s).id);
    return {...e,config,req,launch,state};
}
test('campaign@2 initializes native state, exact opening, role isolation, play, tracking and durable reload',async()=>{
    const e=fixture();
    try {
        assert.ok(e.req({action:'preview',setup:e.config}).summary);
        assert.equal(e.p.stories.listFor(e.ctx().accountId).length,1);
        const story=e.launch(),s=e.state(story), text=JSON.stringify(s.world);
        assert.equal(e.launch(),story);
        assert.deepEqual(viewStory(e.ctx(),e.p,story)!.messages.map(x=>x.text),[b.opening]);
        for(const needle of ['Drew','Kit','Apron','Watch','Workshop','Square','Till','Rent','Open shutters','chime','The dial is hollow.'])assert.ok(text.includes(needle),needle);
        assert.ok(!text.includes('Unpublished workshop notes.'));
        const v=viewStory(e.ctx(),e.p,story)!;
        assert.ok(!JSON.stringify(v).includes('dial is hollow'));
        assert.ok(!JSON.stringify(campaignShelf(e.ctx(),e.p)).includes('dial is hollow'));
        assert.equal(campaignShelf(e.ctx(BLAIR),e.p).length,0);
        assert.equal(exportStory(e.ctx(),e.p,story).kind,'forbidden');
        const sent=sendTurn(e.ctx(),e.p,story,{text:'I look around.',expectedHead:v.head,commandId:id()});
        assert.equal(sent.kind,'accepted');
        if(sent.kind==='accepted') await runAttempt(e.p,e.writer,story,sent.attemptId,'I look around.',e.publish(),new AbortController().signal);
        assert.equal(e.models.count('extract'),1);
        assert.ok(!JSON.stringify(e.models.calls).includes('Unpublished workshop notes.'));
        const again=openStore(e.file);
        try {
            const p=portsOf(again,{next:id},e.clock);
            const resumed=viewStory(e.ctx(),p,story)!;
            assert.deepEqual(resumed.messages.map(m=>m.text),[b.opening,'I look around.','A clock strikes.']);
            assert.equal(runCommand(e.ctx(),p,story,{commandId:id(),expectedHead:resumed.head,ops:[op('clock.advance',{minutes:65})]},e.publish).kind,'committed');
            const fresh=e.state(e.launch({key:id()})).world;
            assert.deepEqual(fresh['clock'],s.world['clock']);
            assert.notDeepEqual(fresh['clock'],e.state(story).world['clock']);
            assert.notDeepEqual(fresh['actor'],s.world['actor']);
            assert.notDeepEqual(fresh['item'],s.world['item']);
        } finally { again.close(); }
    } finally {e.store.close();}
});
test('cast variants, locked fields, library persona, independent versions and rollback after insert',()=>{
    const e=fixture();
    try {
        const persona=id();
        assert.equal(saveItem(e.ctx(),e.p,persona,{kind:'persona',base:0,body:PersonaBody.parse({title:'Guest',name:'Ellis'})}).kind,'ok');
        const story=e.launch({variants:{maker:'late',runner:'late'},persona:{id:persona,version:1},settings:{style:'Short phrases.'}});
        const json=JSON.stringify(e.state(story).world);
        assert.ok(json.includes('Ellis')&&json.includes('Lee'));
        assert.equal(e.req({action:'launch',setup:{...e.config,key:id(),edits:{runner:{name:'Other'}}}}).story,undefined);
        assert.deepEqual(e.p.library.campaign(e.ctx().accountId,b.id,1),b);
        const update={action:'author',payload:{...b,version:2,opening:'A new day.'}};
        assert.ok(e.req({...update,approve:e.req(update).approval}).campaign);
        assert.equal(e.p.library.instance(story)?.version,1);
        assert.equal(viewStory(e.ctx(),e.p,story)!.messages[0]!.text,b.opening);
        const bad=e.req({action:'author',payload:{...b,modules:b.modules.filter(m=>m.id!=='clock')}});
        assert.match(bad.error!,/clock/);
        assert.match(e.req({action:'install',file:{...file,checksum:'0'.repeat(64)}}).error!,/checksum/);
        const count=()=>e.p.stories.listFor(e.ctx().accountId).length, before=count();
        const faulty={...e.p,library:{...e.p.library,launch(){throw new Error('disk error');}}};
        const failed=campaignRequest(e.ctx(),faulty,{action:'launch',setup:{...e.config,key:id()}});
        assert.ok(failed.error);assert.equal(count(),before);
    } finally {e.store.close();}
});
test('compatible worlds, disposable author playtests and promotion',()=>{
    const e=fixture();
    try {
        const one=e.launch({share:{mode:'shared'}});
        const world=e.p.worlds.member(e.p.history.currentBranch(one).id)!.worldId;
        const before=e.p.stories.listFor(e.ctx().accountId).length;
        assert.throws(()=>createStory(e.ctx(),e.p,{title:'Unrelated',template:'blank',createKey:id(),world:{id:world,mode:'shared'}}),/compatible campaign/);
        assert.equal(e.p.stories.listFor(e.ctx().accountId).length,before);
        const two=e.launch({key:id(),share:{mode:'readonly',id:world}});
        assert.equal(e.p.worlds.member(e.p.history.currentBranch(two).id)?.mode,'readonly');
        assert.ok(e.req({action:'launch',setup:{...e.config,share:{mode:'shared',id:id()}}}).error);
        const trial=e.launch({key:id(),test:true});
        assert.ok(e.req({action:'inspect',story:trial}).inspection);
        assert.equal(e.req({action:'discard',story:trial}).story,trial);
        assert.equal(e.p.stories.get(trial),null);
        const keep=e.launch({key:id(),test:true});
        assert.equal(e.req({action:'keep',story:keep}).story,keep);
        assert.ok(e.req({action:'discard',story:keep}).error);
        assert.ok(e.p.stories.get(one));
    } finally {e.store.close();}
});
test('bounded large campaign plans and starts without importing a save',()=>{
    const e=fixture();
    try {
        const large={action:'author',payload:{...b,version:3,operations:[...b.operations,
            ...Array.from({length:128},(_,i)=>op('place.create',{name:'Bay '+i})),
            ...Array.from({length:760},(_,i)=>op('item.create',{name:'Part '+i})),
            ...Array.from({length:450},(_,i)=>op('knowledge.add',{text:'Serial '+i,knownBy:['Kit']}))]}};
        const pre=e.req(large);assert.ok(pre.approval,pre.error);
        assert.ok(e.req({...large,approve:pre.approval}).campaign);
        const before=Date.now(),s=e.launch({version:3});
        assert.equal(Object.keys((e.state(s).world['item'] as {items:object}).items).length,762);
        assert.ok(Date.now()-before<60000);
    } finally {e.store.close();}
});

test('campaign actions use the native rule planner and choices reveal one scene at a time',async()=>{
    const e=fixture();
    try {
        const payload=structuredClone(b);
        const rules=payload.operations.find(o=>o.kind==='rules.load')!;
        rules.payload['happenings']=[{id:'wait',describe:'Wait for the hour',params:[],ops:[op('clock.advance',{minutes:65})]}];
        const update={action:'author',payload:{...payload,version:4,publication:'distribution',authorNotes:undefined,
            actions:[{label:'Wait',id:'wait',params:{}}],narrative:[
                {title:'Shop',text:'Shop',choices:[{label:'Open parcel',target:1}]},
                {title:'Contents',text:'A folded map.',choices:[]},
            ]}};
        const pre=e.req(update);
        assert.ok(pre.approval,pre.error);
        assert.ok(e.req({...update,approve:pre.approval}).campaign);
        const story=e.launch({version:4,test:true});
        assert.equal(e.req({action:'inspect',story}).inspection,undefined);
        assert.ok(!JSON.stringify(campaignShelf(e.ctx(),e.p)).includes('folded map'));
        assert.ok(!JSON.stringify(viewStory(e.ctx(),e.p,story)).includes('folded map'));
        const move=(mode:'choice'|'action')=>campaignMove(e.ctx(),e.p,story,{mode,index:0,expectedHead:viewStory(e.ctx(),e.p,story)!.head,commandId:id()},e.publish);
        assert.equal(move('action').kind,'committed');
        assert.equal((e.state(story).world['clock'] as {minute:number}).minute,65);
        const seen=()=>Object.keys((e.state(story).world['rules'] as {seen:Record<string,unknown>}).seen);
        assert.deepEqual(seen(),[]);
        const turn=sendTurn(e.ctx(),e.p,story,{text:'I listen.',expectedHead:viewStory(e.ctx(),e.p,story)!.head,commandId:id()});
        assert.equal(turn.kind,'accepted');
        if(turn.kind==='accepted') await runAttempt(e.p,e.writer,story,turn.attemptId,'I listen.',e.publish(),new AbortController().signal);
        assert.ok(seen().some(k=>k.includes('chime')));
        assert.equal(move('choice').kind,'committed');
        assert.equal(move('choice').kind,'refused');
        assert.equal(viewStory(e.ctx(),e.p,story)!.messages.at(-1)!.text,'A folded map.');
    } finally {e.store.close();}
});

test('launch defaults, bounded author fields, locks, restarts, and distribution safety',()=>{
    const e=fixture();
    try {
        const payload=structuredClone(b);
        payload.version=7;
        payload.cast[0]!.fields=[{id:'float',label:'Starting float',kind:'number',min:100,max:900,initial:450}];
        payload.operations.find(o=>o.kind==='money.account')!.payload['cents']='@{maker.float}';
        const update={action:'author',payload};
        const r=e.req(update);assert.ok(r.approval,r.error);
        assert.ok(e.req({...update,approve:r.approval}).campaign);
        const trial=e.launch({version:7,test:true,answers:{maker:{float:899}}});
        assert.ok(JSON.stringify(e.state(trial).world['money']).includes('899'));
        const next=e.launch({version:7,test:true,restart:trial,key:id()});
        assert.equal(e.p.stories.get(trial),null);
        assert.ok(e.p.stories.get(next));
        assert.ok(e.req({action:'preview',setup:{...e.config,version:7,answers:{maker:{float:99999}}}}).error);
        assert.ok(e.req({action:'author',payload:{...payload,publication:'distribution'}}).error);
        assert.ok(e.req({action:'author',payload:{...payload,operations:[op('thing.run',{script:'disallowed'})]}}).error);
        const two=e.launch({version:7,key:id()});
        assert.ok(e.req({action:'launch',setup:{...e.config,version:7,test:true,restart:two,key:id()}}).error);
        assert.ok(e.p.stories.get(two));
    } finally {e.store.close();}
});

test('local campaign update is approved, additive and restricted to the owned pin',()=>{
    const e=fixture();
    try {
        const story=e.launch(), before=e.p.history.currentBranch(story);
        const next=e.req({action:'author',payload:{...b,version:2}});
        assert.ok(next.file);
        const pins=[{id:'lore-vehicles',version:'1.0.0'}];
        setCampaignLore(e.ctx(),e.p,b.id,1,pins);
        const q={action:'campaign-update',story,file:next.file,retainReferences:true};
        const run=(x:object)=>ownerCommand(e.p,e.publish,'Alex',{...q,...x});
        e.store.admins.set(ALEX,false);
        assert.equal(run({}).status,'denied');
        e.store.admins.set(ALEX,true);
        assert.equal(run({story:e.story}).status,'denied');
        assert.equal(run({file}).status,'denied');
        assert.equal(run({file:{...q.file,checksum:'0'.repeat(64)}}).status,'invalid');
        const plan=run({});
        assert.ok('approval' in plan && plan.approval);
        assert.equal(run({approve:'0'.repeat(64)}).status,'invalid');
        assert.equal(campaignShelf(e.ctx(),e.p).length,1);
        assert.equal(run({approve:plan.approval}).status,'installed');
        assert.deepEqual(e.p.preferences.get(ALEX)?.chosen['campaignLore:'+b.id+':2'],pins);
        assert.equal(run({approve:plan.approval}).status,'installed');
        assert.equal(campaignShelf(e.ctx(),e.p).length,2);
        assert.equal(e.p.library.instance(story)?.version,1);
        assert.deepEqual(e.p.history.currentBranch(story),before);
    } finally {e.store.close();}
});

test('configured platform creates one unregistered outlet and respects disabled platforms',()=>{
    const e=fixture();
    try {
        const payload={...b,version:4,operations:[...b.operations,
            op('substance.profile',{who:'Kit',substance:'caffeine',text:'Likes tea.'}),
            op('media.platform',{id:'gallery',name:'Gallery',kind:'cam',on:true}),
            op('media.channel',{platform:'gallery',registered:false,handle:'workshop'}),
            op('media.platform',{id:'closed',name:'Closed',kind:'cam',on:false}),
            op('media.channel',{platform:'closed',registered:false})]};
        const init={action:'author',payload},pre=e.req(init);
        assert.ok(pre.approval,pre.error);
        assert.ok(e.req({...init,approve:pre.approval}).campaign);
        const state=e.state(e.launch({version:4}));
        assert.ok((state.world['substance'] as {defs:Record<string,unknown>}).defs['caffeine']);
        const m=state.world['media'] as {outlets:Record<string,{name:string;registered:boolean}>};
        assert.deepEqual(Object.values(m.outlets).map(o=>[o.name,o.registered]),[['Gallery',false]]);
    } finally{e.store.close();}
});

test('campaign choices commit with their effects, count distinct sources and select only matching public lore',()=>{
    const e=fixture();
    try {
        const requires=[{of:['a','a','b'],count:2}];
        const update={action:'author',payload:{...b,version:2,lore:[
            {terms:['rim'],text:'Rim reference'},{terms:['axle'],text:'Axle reference'},
        ],narrative:[
            {title:'Start',text:'Start',choices:[
                {label:'Bad move',target:2,operations:[{kind:'clock.advance',payload:{minutes:0}}]},
                {label:'Read',target:1,operations:[{kind:'clock.advance',payload:{minutes:7}}]},
            ]},
            {title:'First',text:'First record',grants:['a'],choices:[
                {label:'Reveal',target:3,requires},{label:'Compare',target:2,unless:['b']},
            ]},
            {title:'Second',text:'Other record',grants:['b'],choices:[{label:'Reveal',target:3,requires}]},
            {title:'Last',text:'Deferred conclusion',choices:[]},
        ]}};
        const pre=e.req(update);
        assert.ok(pre.approval,pre.error);
        assert.ok(e.req({...update,approve:pre.approval}).campaign);
        const s=e.launch({version:2}), view=()=>viewStory(e.ctx(),e.p,s)!;
        const command=(index:number)=>({mode:'choice' as const,index,commandId:id(),expectedHead:view().head});
        const move=(c:ReturnType<typeof command>)=>campaignMove(e.ctx(),e.p,s,c,e.publish);
        const bad=command(0), good=command(1);
        assert.equal(move(bad).kind,'refused');
        assert.equal(move(good).kind,'committed');
        assert.equal(move(good).kind,'committed');
        const scripted=view().messages.at(-1)!;
        assert.equal(scripted.campaignLine,true);
        assert.equal(anotherReply(e.ctx(),e.p,s,scripted.id,{commandId:id(),expectedHead:view().head},e.publish).kind,'refused');
        assert.equal((e.state(s).world['clock'] as {minute:number}).minute,7);
        assert.deepEqual(campaignMenu(e.p,s).choices,['Compare']);
        assert.ok(!JSON.stringify(view()).includes('Deferred conclusion'));
        const branch=e.p.history.currentBranch(s);
        const guidance=sceneAt(e.p,{storyId:s,branchId:branch.id,seq:branch.head,player:'Check the axle, then trim.',attemptId:null}).campaignGuidance!;
        assert.match(guidance,/Axle reference/);
        assert.doesNotMatch(guidance,/Rim reference|Deferred conclusion/);
        assert.equal(move(command(0)).kind,'committed');
        assert.deepEqual(campaignMenu(e.p,s).choices,['Reveal']);
    } finally {e.store.close();}
});

test('owner chat advances an eligible campaign action once without leaking destinations or tracking it twice',async()=>{
    const phrase='I leaf through the ledger.';
    const e=fixture({text:JSON.stringify({action:1,certainty:'clear',quote:'leaf through the ledger'})});
    try {
        const update={action:'author',payload:{...b,version:2,narrative:[
            {title:'Start',text:'Start',choices:[
                {label:'I skip a minute.',target:1,operations:[{kind:'clock.advance',payload:{minutes:0}}]},
                {label:'I read the book.',target:1,operations:[{kind:'clock.advance',payload:{minutes:7}}]},
                {label:'Hidden choice',target:1,requires:[{of:['missing'],count:1}]},
            ]},
            {title:'Other',text:'Unseen receipt',choices:[{label:'I close it.',target:2}]},
            {title:'Last',text:'Closed.',choices:[]},
        ]}};
        const pre=e.req(update);
        assert.ok(pre.approval,pre.error);
        assert.ok(e.req({...update,approve:pre.approval}).campaign);
        const s=e.launch({version:2}), view=()=>viewStory(e.ctx(),e.p,s)!;
        const input=(text:string)=>({text,expectedHead:view().head,commandId:id()});
        const chat=async(q:ReturnType<typeof input>,writer=e.writer,signal=new AbortController().signal)=>{
            const t=sendTurn(e.ctx(),e.p,s,q);
            assert.equal(t.kind,'accepted');
            if(t.kind!=='accepted')throw Error('turn rejected');
            return runAttempt(e.p,writer,s,t.attemptId,q.text,e.publish(),signal);
        };
        const minute=()=>(e.state(s).world['clock'] as {minute:number}).minute;
        const start=minute();
        assert.equal(await chat(input('I skip a minute.')),'committed');
        assert.match(JSON.stringify(e.models.calls.filter(c=>c.purpose==='narrate')),/natural in-scene question/);
        const ac=new AbortController();ac.abort();
        assert.equal(await chat(input(phrase),e.writer,ac.signal),'discarded');
        const beforeThought=e.models.count('extract');
        assert.equal(await chat(input("I wonder if I should leaf through the ledger. I haven’t decided yet.")),'committed');
        assert.match(JSON.stringify(e.models.calls.filter(c=>c.purpose==='narrate').at(-1)),/private deliberation only/);
        assert.equal(e.models.count('extract'),beforeThought);
        assert.equal(minute(),start);
        for(const line of ['Maybe I should leaf through the ledger.',"I don't leaf through the ledger.",'Could I leaf through the ledger?','I watch the window.']) {
            await chat(input(line));
            assert.equal(minute(),start);
            assert.equal(campaignMenu(e.p,s).choices.length,2);
        }
        const q=input(phrase), narration=e.models.count('narrate');
        assert.equal(await chat(q),'committed');
        assert.equal(minute(),start+7);
        assert.equal(e.models.count('narrate'),narration+1);
        assert.match(JSON.stringify(view()),/I leaf through the ledger/);
        assert.doesNotMatch(JSON.stringify(view()),/Unseen receipt/);
        assert.equal(view().messages.at(-1)?.text,'A clock strikes.');
        assert.match(JSON.stringify(e.models.calls.filter(c=>c.purpose==='narrate')),/Unseen receipt/);
        assert.deepEqual(campaignMenu(e.p,s).choices,['I close it.']);
        const duplicate=sendTurn(e.ctx(),e.p,s,q);
        assert.ok(duplicate.kind==='accepted'&&duplicate.duplicate);
        assert.equal(minute(),start+7);
        const calls=e.models.calls.filter(c=>c.purpose==='intent');
        assert.ok(calls.length);
        assert.doesNotMatch(JSON.stringify(calls),/Hidden choice|Unseen receipt|clock.advance/);
        assert.equal(await chat(input('*I close it.*')),'committed');
        assert.deepEqual(campaignMenu(e.p,s).choices,[]);
        assert.equal(minute(),start+7);
    } finally {e.store.close();}
});

test('a compound message rechecks availability and retains both grants on one generated reply',async()=>{
    const phrase='I wonder about the time, but I wind it, then I put it away.';
    const e=fixture({text:req=>{
        const first=JSON.stringify(req.messages).includes('Wind the clock');
        return JSON.stringify({action:0,quote:first?'I wind it':'I put it away',more:first,certainty:'clear',mode:'does'});
    }});
    try {
        const op=(minutes:number)=>({kind:'clock.advance',payload:{minutes}});
        const update={action:'author',payload:{...b,version:2,narrative:[
            {title:'Start',text:'Start',choices:[{label:'Wind the clock',target:1,operations:[op(3)]}]},
            {title:'First',text:'The first spring catches.',grants:['spring'],choices:[{label:'Put it away',target:2,operations:[op(4)]}]},
            {title:'Second',text:'The drawer closes.',grants:['drawer'],choices:[{label:'Compare',target:3,requires:[{of:['spring','drawer'],count:2}]}]},
            {title:'Last',text:'Not reached yet.',choices:[]},
        ]}};
        const pre=e.req(update);
        assert.ok(pre.approval,pre.error);
        assert.ok(e.req({...update,approve:pre.approval}).campaign);
        const story=e.launch({version:2}),view=()=>viewStory(e.ctx(),e.p,story)!;
        const minute=()=>(e.state(story).world['clock'] as {minute:number}).minute;
        const start=minute();
        const chat=async(text:string,writer=e.writer)=>{
            const t=sendTurn(e.ctx(),e.p,story,{text,expectedHead:view().head,commandId:id()});
            if(t.kind!=='accepted')throw Error('not accepted');
            return runAttempt(e.p,writer,story,t.attemptId,text,e.publish(),new AbortController().signal);
        };
        const blocked={...e.writer,turn:async()=>{throw Error('offline')}};
        assert.equal(await chat(phrase,blocked),'discarded');
        assert.equal(minute(),start);
        assert.deepEqual(campaignMenu(e.p,story).choices,['Wind the clock']);
        const count=view().messages.length;
        assert.equal(await chat(phrase),'committed');
        assert.equal(view().messages.length,count+2);
        assert.equal(minute(),start+7);
        assert.deepEqual(campaignMenu(e.p,story).choices,['Compare']);
        const prose=JSON.stringify(e.models.calls.filter(c=>c.purpose==='narrate'));
        assert.match(prose,/first spring catches/);
        assert.match(prose,/Confirmed interval from .*FINAL state/);
        assert.doesNotMatch(prose,/Story clock at the start of this turn/);
        assert.match(prose,/drawer closes/);
        assert.doesNotMatch(prose,/Not reached yet|clock.advance/);
        assert.equal(view().messages.at(-1)?.text,'A clock strikes.');
        const original=view().messages.at(-1)!, branch=view().branch.id;
        assert.ok(!original.campaignLine);
        const calls=e.models.count('intent'), commandId=id();
        const fork=anotherReply(e.ctx(),e.p,story,original.id,{commandId,expectedHead:view().head},e.publish);
        assert.ok(fork.kind==='ready');
        const sent=sendTurn(e.ctx(),e.p,story,{commandId,expectedHead:fork.expectedHead,text:fork.text});
        assert.ok(sent.kind==='accepted');
        assert.equal(await runAttempt(e.p,e.writer,story,sent.attemptId,fork.text,e.publish(),new AbortController().signal),'committed');
        assert.notEqual(view().branch.id,branch);
        assert.equal(e.models.count('intent'),calls);
        assert.equal(minute(),start+7);
        assert.equal((stateAt(e.p,branch).world['clock'] as {minute:number}).minute,start+7);
        assert.deepEqual(campaignMenu(e.p,story).choices,['Compare']);
        assert.ok(view().messages.at(-1)?.alternates);
        assert.equal(e.models.count('extract'),0);
    } finally {e.store.close();}
});

test('campaign intent retries a malformed answer once and keeps the original text span',async()=>{
    let calls=0;
    const e=fixture({text:()=>++calls===1?'{}':JSON.stringify({action:0,quote:"I'LL wind it.",certainty:'clear',mode:'does',more:false})});
    try{
        const s=e.launch(),b=e.p.history.currentBranch(s);
        const scene=sceneAt(e.p,{storyId:s,branchId:b.id,seq:b.head,attemptId:null,player:'I’ll wind it.'});
        assert.deepEqual(await e.writer.campaignIntent!(scene,['Wind the clock'],new AbortController().signal),
            {index:0,quote:'I’ll wind it',more:false});
        assert.equal(calls,2);
    }finally{e.store.close();}
});

test('edition reference defaults merge with branch switches, respect owner scope and never change the save',async()=>{
    const e=fixture();
    try {
        const s=e.launch(), view=()=>viewStory(e.ctx(),e.p,s)!;
        const pins=moduleCatalog().packs.filter(x=>x.id.startsWith('lore-')&&!x.adult&&x.kind==='narration'&&x.version==='1.0.0')
            .filter(x=>['vehicles','powertrain','aftermarket','workshop','dynamics','electronics','imaging','car-culture','weapons'].includes(x.id.slice(5)))
            .map(({id,version})=>({id,version}));
        assert.equal(pins.length,9);
        const start=view().head, world=e.state(s).world;
        const owner=e.ctx();
        const enable=()=>setCampaignLore(owner,e.p,b.id,1,pins);
        assert.throws(()=>setCampaignLore(e.ctx(BLAIR),e.p,b.id,1,pins));
        assert.throws(()=>setCampaignLore(owner,e.p,b.id,1,[...pins,pins[0]!]));
        assert.throws(()=>setCampaignLore(owner,e.p,b.id,1,[{id:'vices',version:'1.0.0'}]));
        assert.throws(()=>setCampaignLore(owner,e.p,b.id,1,[{id:pins[0]!.id,version:'99.0.0'}]));
        const rev=enable();
        assert.equal(enable(),rev);
        assert.equal(view().head,start);
        assert.deepEqual(e.state(s).world,world);
        assert.equal(view().modules.packs?.filter(c=>pins.some(x=>x.id===c.id)&&c.on).length,9);
        const next=e.launch({key:id()});
        assert.equal(viewStory(owner,e.p,next)!.modules.packs?.filter(c=>pins.some(x=>x.id===c.id)&&c.on).length,9);
        assert.ok(!viewStory(owner,e.p,e.story)!.modules.packs?.some(c=>pins.some(x=>x.id===c.id)));
        const phrase='I check the clutch and torque converter.';
        const t=sendTurn(owner,e.p,s,{text:phrase,commandId:id(),expectedHead:view().head});
        if(t.kind!=='accepted')throw Error('turn refused');
        assert.equal(await runAttempt(e.p,e.writer,s,t.attemptId,phrase,e.publish(),new AbortController().signal),'committed');
        const prose=JSON.stringify(e.models.calls.filter(x=>x.purpose==='narrate'));
        assert.match(prose,/A fluid coupling with a stator/);
        assert.doesNotMatch(prose,/protective inserts/);
        const change=changePacks(owner,e.p,s,{commandId:id(),expectedHead:view().head,
            packs:view().modules.packs!.map(x=>({...x,on:x.on&&x.id!=='lore-powertrain'}))},e.publish);
        assert.equal(change.kind,'committed');
        assert.equal(view().modules.packs!.find(x=>x.id==='lore-powertrain')?.on,false);
        const branch=e.p.history.currentBranch(s);
        const read=sceneAt(e.p,{storyId:s,branchId:branch.id,seq:branch.head,player:phrase,attemptId:null});
        assert.equal(read.inheritedLore?.length,0);
        assert.equal(viewStory(owner,e.p,next)!.modules.packs?.find(c=>c.id==='lore-powertrain')?.on,true);
    } finally {e.store.close();}
});
