import {test} from 'node:test';
import assert from 'node:assert/strict';
import {sceneAt} from '@cn2/application';
import {setup,NOTHING,op,read,wait,mk} from './play.ts';

const review={text:'{"claims":[]}'};
test('a named placement needs both the item and its actual container',async()=>{
    for(const [quote,placed] of [['The blue mug lands in the tote.',true],['The blue mug fits the tote.',false],
        ['The blue mug lands in the crate.',false],['The blue mug might land in the tote.',false]] as const){
        const e=setup({narrate:{text:quote},review,extract:read({kind:'item.move',payload:{item:'blue mug',to:{kind:'in',ref:'tote'}},quote})});
        try{
            e.run(mk('tote','Robin Vale'));
            await e.turn('I look up.');
            await e.work();
            const items=Object.values((e.state().world['item'] as {items:Record<string,{id:string;name:string;holder:{id:string}}>}).items);
            assert.equal(items.find(x=>x.name==='blue mug')!.holder.id===items.find(x=>x.name==='tote')!.id,placed,quote);
        } finally {e.store.close();}
    }
});
test('a projected journey ends en route and retries at most once without extracting a second movement',async()=>{
    const safe='"When we arrive at the Gallery, look up." The bus turns.';
    const far='The display reads 3:28.';
    const e=setup({narrate:[{text:far},{text:safe},{text:'We arrive at the Gallery.'}],extract:NOTHING,review});
    try {
        e.run(op('travel.map',{coords:{Kitchen:[0,0],Gallery:[1,0]},road:1}),
            op('travel.start',{who:'Sam Reed',to:'Gallery',by:'walk'}),op('clock.advance',{minutes:2}));
        const branch=e.p.history.currentBranch(e.story);
        const scene=sceneAt(e.p,{storyId:e.story,branchId:branch.id,seq:branch.head,player:'I set out.',attemptId:null});
        const turn=()=>e.writer.turn({...scene,campaignStart:'2026-03-02T15:01:00',resolvedCampaign:true,
            settings:{...scene.settings,track:false}},new AbortController().signal,()=>{});
        const result=await turn();
        assert.equal(result.kind,'reply');
        assert.equal(result.text,safe);
        assert.equal((await turn()).kind,'stopped');
        assert.equal(e.models.count('narrate'),4);
        assert.equal(e.models.count('extract'),0);
    } finally {e.store.close();}
});
const card='Sam calls Robin "Roo" affectionately.';
for(const [label,text,expected] of [
    ['a directed nickname','"Really? Roo, I asked you twice."','"Really? Sam, I asked you twice."'],
    ['an actor name','"Robin, you forgot this."','"Sam, you forgot this."'],
    ['a quoted imitation','Robin mimics Sam. "Roo, you forgot this."'],
    ['another participant','"Roo, you forgot this."'],
    ['a shared name','"Roo, you forgot this."'],
    ['a third person','"Roo, he said, is here."'],
] as const)test('address check with '+label,async()=>{
    const e=setup({narrate:{text},extract:NOTHING,review});
    try {
        e.run(op('person.profile',{who:'Robin Vale',text:card}));
        if(label==='another participant')e.run(op('actor.create',{name:'Dex'}),op('place.move',{actor:'Dex',to:'Kitchen'}));
        if(label==='a shared name')e.run(op('actor.create',{name:'Roo'}));
        const t=await e.turn('I offer the mug.');
        assert.equal(t.reply.text,expected??text);
        assert.equal(e.models.count('narrate'),1);
    } finally { e.store.close(); }
});

test('a checkout supports a single afternoon dash reading, never a bare display',async()=>{
    const display='The clock on the dash reads 3:07.';
    for(const [action,end] of [['I pay for the parcel.','15:07'],['I might pay for the parcel.','15:01'],['I look up.','15:01']] as const){
        const e=setup({narrate:{text:'The cashier prints the receipt. '+display},extract:read(wait(6,display)),review});
        try{
            await e.turn(action);
            await e.work();
            assert.equal(e.now().slice(11,16),end,action);
        } finally { e.store.close(); }
    }
});

for(const mode of ['alone','explicit','other'] as const)test('travel duration on a tracked trip, '+mode,async()=>{
    const quote=mode==='other'?'Robin walks to the Gallery.':'Sam walks to the Gallery.';
    const by={kind:'travel.go',payload:{who:mode==='other'?'Robin Vale':'Sam Reed',to:'Gallery',by:'walk',miles:0.3},quote};
    const later='Eight minutes later, the door opens.';
    const e=setup({narrate:{text:quote+(mode==='explicit'?' '+later:'')},extract:mode==='explicit'?read(by,wait(8,later)):read(by),review});
    try{
        e.run(op('travel.map',{coords:{Kitchen:[0,0],Gallery:[0.3,0]},road:1}));
        await e.turn(mode==='other'?'I watch Robin leave.':'I walk to the Gallery.');
        await e.work();
        const trip=(e.state().world['travel'] as {trips:{minutes:number}[]}).trips.at(-1);
        assert.ok(trip && trip.minutes>0);
        const paid=mode==='other'?0:mode==='explicit'?8:trip.minutes;
        assert.equal(e.now().slice(11,16),'15:'+String(1+paid).padStart(2,'0'));
    } finally { e.store.close(); }
});
