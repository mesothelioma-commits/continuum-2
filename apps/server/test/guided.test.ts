import assert from 'node:assert/strict';
import {test} from 'node:test';
import {campaignRequest,campaignShelf,guidedCreation,stateAt,viewStory} from '@cn2/application';
import {CampaignBody,type DraftSections} from '@cn2/contracts';
import {BLAIR,id,setup} from './play.ts';

const author={author:'Original author',rights:'Private use',at:'2026-06-01T10:00',timezone:'UTC'};
const brief={premise:'Restore a faded mural.',world:'A hilltop town',cast:'Two artists',opening:'At the gate',tone:'Warm',boundaries:'No violence',mechanics:'Restore the mural'};
const draft:DraftSections={
    synopsis:{title:'Paint',description:'An artist returns.',guidance:'Follow small changes in the light.'},
    world:{title:'Hill town',places:[{name:'East gate',x:0,y:0},{name:'River',x:2,y:4}]},
    cast:{people:['Marin','Hollis'].map(name=>({name,role:'Artist',pronouns:'they',looks:'Paint-stained',about:'Restorer',manner:'Slow and deliberate'}))},
    mechanics:{items:[{name:'Smock',owner:'Hollis',worn:true},{name:'Brush',owner:'Marin',worn:false}],
        accounts:[{name:'Fund',cents:10000}],reminders:[{title:'Last bus',at:'2026-06-01T18:00'}]},
    opening:{text:'The light spills across the gate.\n\nA brush taps the glass.'},
};
const generate={action:'generate',brief,at:author.at,locked:[],section:'synopsis',draft:{}};
const rehearse={action:'rehearse',author,brief,draft};
const role='create-campaign';

test('guided creation rehearses five typed proposals without side effects and launches independent stories',async()=>{
    const e=setup({[role]:Object.values(draft).map(s=>({text:JSON.stringify(s)}))});
    try{
        const guide=(request:unknown)=>guidedCreation(e.ctx(),e.p,e.models,request);
        const request=(request:unknown)=>campaignRequest(e.ctx(),e.p,request);
        const before=e.p.stories.listFor(e.ctx().accountId);
        const sections:Partial<DraftSections>={};
        for(const section of Object.keys(draft)){
            const r=await guide({...generate,draft:sections,section,locked:Object.keys(sections)});
            assert.ok(r.proposal,r.error);
            Object.assign(sections,r.proposal);
        }
        assert.deepEqual(sections,draft);
        const r=await guide({...rehearse,draft:sections});
        assert.ok(r.summary,r.error);
        assert.equal(e.models.count(role),5);
        assert.ok(e.models.calls.every(c=>c.singleAttempt&&c.json&&!c.storyId&&!JSON.stringify(c).includes('Kitchen')));
        assert.deepEqual(campaignShelf(e.ctx(),e.p),[]);
        assert.deepEqual(e.p.stories.listFor(e.ctx().accountId),before);
        const body=CampaignBody.parse(r.payload);
        assert.equal(body.publication,'author');
        assert.equal(body.rights,author.rights);
        assert.ok(body.guidance.includes(brief.boundaries));
        const q={action:'author',payload:r.payload}, approval=request(q).approval;
        assert.ok(approval);
        assert.ok(request({...q,approve:approval}).campaign);
        assert.deepEqual(campaignShelf(e.ctx(BLAIR),e.p),[]);
        const launch=()=>{
            const x=request({action:'launch',setup:{id:body.id,version:1,player:'role-0',title:'Paint',key:id()}});
            assert.ok(x.story,x.error);
            assert.deepEqual(viewStory(e.ctx(),e.p,x.story)!.messages.map(m=>m.text),[draft.opening.text]);
            return stateAt(e.p,e.p.history.currentBranch(x.story).id).world;
        };
        const a=launch(),b=launch();
        assert.notDeepEqual(a['item'],b['item']);
        for(const s of ['Smock','Brush','Fund','Last bus','East gate','Hollis'])assert.ok(JSON.stringify(a).includes(s),s);
    }finally{e.store.close();}
});

test('guided creation rejects locked, malformed, credential-bearing, truncated and invalid proposals without installing',async()=>{
    const e=setup({[role]:[
        {text:'{"commands":[]}'},{text:'invalid'},{text:JSON.stringify(draft.synopsis),finish:'length'},
        {text:JSON.stringify({...draft.synopsis,title:'<script>bad</script>'})},
    ]});
    try{
        const guide=(x:unknown)=>guidedCreation(e.ctx(),e.p,e.models,x);
        for(const q of [
            {...generate,locked:['synopsis']},{...generate,brief:{...brief,premise:'<script>bad</script>'}},
            {...generate,section:'mechanics'},{...generate,approve:'anything'},
            {...rehearse,author:{...author,rights:''}},{...rehearse,author:{...author,timezone:'not-a-zone'}},
            {...rehearse,draft:{...draft,cast:{people:draft.cast.people.slice(0,1)}}},
        ])assert.ok((await guide(q)).error);
        assert.equal(e.models.count(role),0);
        for(let n=0;n<4;n++)assert.ok((await guide(generate)).error);
        assert.equal(e.models.count(role),4);
        assert.deepEqual(campaignShelf(e.ctx(),e.p),[]);
    }finally{e.store.close();}
});
