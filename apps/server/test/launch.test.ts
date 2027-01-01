import {test} from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { openStore,portsOf } from '@cn2/persistence';
import { createStory,campaignMove,campaignShelf,campaignRequest,stateAt,viewStory,sendTurn,runAttempt,saveItem,exportStory,runCommand } from '@cn2/application';
import { CampaignFile, PersonaBody } from '@cn2/contracts';
import { ownerCommand } from '../src/owner-tool.ts';
import { ALEX,setup,id,NOTHING,BLAIR,op } from './play.ts';

const file=CampaignFile.parse(JSON.parse(readFileSync(new URL('../../../fixtures/clock-shop.campaign.json',import.meta.url),'utf8')));
const b=file.payload;
function fixture(){
    const e=setup({narrate:{text:'A clock strikes.'},extract:NOTHING,review:{text:'{"claims":[]}'}});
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
        const q={action:'campaign-update',story,file:next.file};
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
