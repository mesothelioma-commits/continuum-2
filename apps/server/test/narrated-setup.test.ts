import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { CampaignFile, type SetupDraft } from '@cn2/contracts';
import { campaignRequest, campaignShelf, setupRequest, viewStory, stateAt, runCommand, syncWorlds, worldAt, exportStory } from '@cn2/application';
import { id, setup, BLAIR, op } from './play.ts';

const file=CampaignFile.parse(JSON.parse(readFileSync(new URL('../../../fixtures/print-workshop.campaign.json',import.meta.url),'utf8')));
const pin={id:file.payload.id,version:1};
const draft=(values:SetupDraft['values']={},profiles:SetupDraft['profiles']={}):SetupDraft=>({
    values,profiles,sources:Object.fromEntries(Object.keys(values).map(k=>[k,'player' as const])),
});
function installed(){
    const e=setup({narrate:[
        {text:'{"question":"When is the loan due?","changes":{"cash":13000,"axis0":3,"axis1":1}}'},
        {text:'{"question":"What else?","changes":{"cash":7000,"axis3":1}}'},
        {text:'{"question":"What else?","changes":{"cash":6000}}'},
        {text:'{"question":"Next?","changes":{"maker.limits":"drop"}}'},
        {text:'incomplete'},
        {text:'{"question":"Anything else?","changes":{}}'},
    ]});
    const {ctx,p,models}=e;
    const req=(body:unknown)=>campaignRequest(ctx(),p,body);
    const install={action:'install',file},r=req(install);
    assert.ok(r.approval,r.error);
    const ok=req({...install,approve:r.approval});
    assert.ok(ok.campaign?.customizable,ok.error);
    const edit=(action:string,draft?:SetupDraft,extra:object={})=>setupRequest(ctx(),p,models,{action,...pin,draft,...extra});
    const save=async(d:SetupDraft,base?:object)=>{
        const r=await edit('review',d);
        assert.ok(r.review,r.error);
        const s=await edit('save',d,{name:'Week one',review:r.review,base});
        assert.ok(s.saved,s.error);
        return s.saved;
    };
    const launch=(player='maker',patch:object={})=>{
        const r=req({action:'launch',setup:{...pin,key:id(),title:'Trial',player,...patch}});
        assert.ok(r.story,r.error);return r.story;
    };
    const view=(story:string)=>viewStory(ctx(),p,story)!;
    const world=(story:string)=>stateAt(p,view(story).branch.id).world;
    return {...e,req,edit,save,launch,viewOf:view,world};
}

test('preset, corrections across topics, owner-only private fields, cancellation and invalid proposals',async()=>{
    const e=installed();
    try{
        const preset=e.launch();
        const copy=await e.save(draft());
        for(const s of [preset,e.launch('maker',{savedSetup:copy})])assert.deepEqual(e.viewOf(s).messages.map(x=>x.text),[file.payload.opening]);
        assert.equal(e.models.calls.length,0);
        const d=draft({cash:13000},{maker:{limits:['No publicity','Boundary marker']}});
        const msg={message:'Tight on money but close friends.'};
        const a=await e.edit('ask',draft({},d.profiles),msg);
        assert.deepEqual(a.suggestion?.changes,{cash:13000,axis0:3,axis1:1});
        assert.deepEqual((await e.edit('ask',d,{...msg,suggest:true})).suggestion?.changes,{axis3:1});
        assert.deepEqual((await e.edit('ask',d,{message:'Actually just 6000.'})).suggestion?.changes,{cash:6000});
        assert.match((await e.edit('ask',d,msg)).error!,/locked/);
        assert.ok((await e.edit('ask',d,msg)).error);
        assert.ok((await e.edit('ask',d,msg)).suggestion);
        const signal=AbortSignal.abort();
        assert.ok((await setupRequest({...e.ctx(),signal},e.p,e.models,{action:'ask',...pin,...msg})).error);
        assert.ok(!JSON.stringify(e.models.calls).includes('Boundary marker'));
        const review=(await e.edit('review',d)).review;
        assert.ok((await e.edit('save',draft(),{review,name:'Stale'})).error);
        assert.ok((await setupRequest(e.ctx(BLAIR),e.p,e.models,{action:'open',...pin})).error);
        assert.ok(!JSON.stringify(campaignShelf(e.ctx(),e.p)).includes('No publicity'));
    } finally {e.store.close();}
});

test('profiles, role choice, immutable revisions, retries, duplicate and world privacy',async()=>{
    const e=installed();
    try{
        const d=draft({'maker.name':'Jules','maker.gender':'woman','runner.gender':'woman'},{
            maker:{limits:['No publicity','Private marker'],anatomy:['penis'],measurements:{
                erectLength:{value:5,unit:'in'},flaccidLength:null,erectCirc:{value:12,unit:'cm'},flaccidCirc:{value:80,unit:'mm'}},
                preferences:[{activity:'Dancing',level:'favorite'}],
                piercings:[{zone:'hips',site:'Private site',known:false,jewelry:'Silver'},{zone:'head',site:'Ear',known:true,jewelry:''}]},
            runner:{preferences:[{activity:'Dancing',level:'hard limit'}],limits:['No photographs']},
        });
        const first=await e.save(d),key=id(),config={savedSetup:first,share:{mode:'shared'},key};
        const a=e.launch('runner',config);
        assert.equal(e.launch('runner',config),a);
        assert.equal(e.viewOf(a).messages[0]!.text,'Jules proposes a sale.');
        assert.equal(exportStory(e.ctx(),e.p,a).kind,'forbidden');
        const text=JSON.stringify(e.world(a));
        for(const word of ['Private marker','Private site','No photographs','favorite','hard limit','"erectLength":127','"erectCirc":120','"flaccidCirc":80'])assert.ok(text.includes(word),word);
        const next={...d,values:{...d.values,'maker.name':'Remy'}};
        const second=await e.save(next,first);
        assert.equal(second.revision,2);
        await assert.rejects(()=>e.save(d,first),/changed/);
        await assert.rejects(()=>e.save(draft(),second),/firm limits/);
        const duplicate=await e.save(draft({'maker.name':'Jules'}));
        assert.notEqual(duplicate.id,first.id);
        const w=e.p.worlds.member(e.viewOf(a).branch.id)!.worldId;
        const b=e.launch('maker',{savedSetup:duplicate,share:{id:w,mode:'readonly'}});
        assert.ok(!JSON.stringify(e.world(b)).includes('Private marker'));
        const send=(story:string,text:string)=>assert.equal(runCommand(e.ctx(),e.p,story,{commandId:id(),expectedHead:e.viewOf(story).head,ops:[op('city.event',{text})]},e.publish).kind,'committed');
        send(a,'Bridge closed');send(b,'Read only');
        await syncWorlds(e.p,e.publish,new AbortController().signal);
        assert.deepEqual(worldAt(e.ctx(),e.p,w)!.facts.map(f=>f.text),['Bridge closed']);
        assert.ok(JSON.stringify(e.world(b)).includes('Bridge closed'));
        assert.ok(!JSON.stringify(worldAt(e.ctx(),e.p,w)).includes('Private marker'));
        assert.equal(e.viewOf(e.launch('runner',{savedSetup:second})).messages[0]!.text,'Remy proposes a sale.');
        const list=(await e.edit('open')).workshop!.setups;
        assert.equal(list.length,2);
        assert.ok(list.find(x=>x.id===first.id)?.stories.some(s=>s.id===a&&s.revision===1));
        assert.equal(e.viewOf(a).messages[0]!.text,'Jules proposes a sale.');
    }finally{e.store.close();}
});

test('budget, all difficulty effects, dates, private profile validation and first available shift',async()=>{
    const e=installed();
    try{
        for(const values of [{loan:45000},{cash:60000},{loan:50000,release:'2026-01-10T12:00'}])assert.match((await e.edit('review',draft(values))).error!,/already cover/);
        assert.ok((await e.edit('review',draft({loan:50000,release:'2026-01-10T12:01'}))).review);
        for(const maker of [{limits:[]},{measurements:{erectLength:{value:0,unit:'mm' as const}}},{preferences:[{activity:'Publicity',level:'enjoys' as const}]}])
            assert.ok((await e.edit('review',draft({},{maker}))).error);
        for(let i=0;i<9;i++){
            const s=await e.save(draft({['axis'+i]:3}));
            const w=e.world(e.launch('maker',{savedSetup:s}));
            assert.ok(JSON.stringify(w['schedule']).includes('inspection'));
        }
        const story=e.launch();
        const r=runCommand(e.ctx(),e.p,story,{commandId:id(),expectedHead:e.viewOf(story).head,ops:[
            op('work.take',{who:'Drew',job:'Engraver'}),op('work.shift',{who:'Drew',job:'Engraver',hours:6}),
        ]},e.publish);
        assert.match(JSON.stringify(r),/Paid shifts start/);
    }finally{e.store.close();}
});

test('a binding changes the planned operation and a debit during notice or a missing channel blocks approval',async()=>{
    const e=installed();
    try{
        const b=file.payload;
        const edit={action:'author',payload:{...b,version:2,interview:{...b.interview!,bindings:[{key:'history',operation:7,field:'title'}]}}};
        const preview=e.req(edit);
        assert.ok(preview.approval,preview.error);
        assert.ok(e.req({...edit,approve:preview.approval}).campaign);
        const d=draft({history:'Mender'});
        const r=await e.edit('review',d,{version:2});
        const s=await e.edit('save',d,{version:2,name:'Other',review:r.review});
        assert.ok(s.saved,s.error);
        const id=e.launch('runner',{savedSetup:s.saved,version:2});
        assert.ok(JSON.stringify(e.world(id)['work']).includes('Mender'));
        const auto=op('money.bill',{name:'Utilities',day:11,hour:9,noticeDays:2,next:'2026-01-11T09:00',account:'Till',cents:100000,autopay:true});
        const check=(operations:typeof b.operations)=>e.req({action:'author',payload:{...b,version:3,operations}}).error;
        assert.match(check([...b.operations,{kind:auto.kind,payload:auto.payload as Record<string,unknown>}])!,/automatic debit/);
        assert.match(check(b.operations.filter(o=>o.kind!=='media.channel'))!,/earnings route/);
    }finally{e.store.close();}
});

test('a private profile correction retires only its matching fact and preserves firm boundaries',async()=>{
    const e=installed();
    try{
        const b=file.payload,d=b.interview!,base=d.roles['maker']!;
        const payload={...b,version:2,operations:[...b.operations,
            op('consent.stance',{who:'@{maker}',what:'Dancing',stance:'favorite'}),
            op('knowledge.add',{text:'Quiet dance marker',knownBy:['@{maker}']})],
            interview:{...d,roles:{...d.roles,maker:{...base,
                profile:{...base.profile,preferences:[{activity:'Dancing',level:'favorite'}]},
                preferenceFacts:[{activity:'Dancing',fact:b.operations.length+1}]}}}};
        const init={action:'author',payload},pre=e.req(init);
        assert.ok(pre.approval,pre.error);
        assert.ok(e.req({...init,approve:pre.approval}).campaign);
        const original=e.launch('maker',{version:2});
        const choices=draft({},{maker:{preferences:[{activity:'Dancing',level:'hard limit'}]}});
        const r=await e.edit('review',choices,{version:2});
        const s=await e.edit('save',choices,{version:2,name:'A variation',review:r.review});
        assert.ok(s.saved,s.error);
        const changed=e.launch('maker',{version:2,savedSetup:s.saved});
        assert.match(JSON.stringify(e.world(original)['knowledge']),/Quiet dance marker/);
        assert.doesNotMatch(JSON.stringify(e.world(changed)['knowledge']),/Quiet dance marker/);
        assert.match(JSON.stringify(e.world(changed)['consent']),/hard limit/);
        assert.match(JSON.stringify(e.world(changed)['knowledge']),/dial is hollow/);
        const q=await e.edit('review',draft(),{version:2});
        assert.match((await e.edit('save',draft(),{version:2,name:'Attempt',review:q.review,base:s.saved})).error!,/firm limits/);
    }finally{e.store.close();}
});
