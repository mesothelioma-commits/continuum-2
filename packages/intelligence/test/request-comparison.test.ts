import test from 'node:test';
import assert from 'node:assert/strict';
import {example,compose,localHistory,trialHistory,trialRows,trialRefill} from './request-comparison.ts';
import {actorView,buildRecords,stateText} from '@cn2/intelligence';
import {household,sceneOf,CATALOG,id,op} from './scene.ts';

test('S01 S02 S04 shared, nested and dispersed inventory rows preserve order, optionals and aliases',()=>{
    for(const length of [12,15,16,36])for(const dispersed of [true,false]){
        const rows=Array.from({length},(_,i)=>({id:'k'+i,name:'Key \u03c0',qty:i+1,holder:{kind:'place',id:'p'+(dispersed?i:1)},open:false,mark:null,value:0}));
        const original=JSON.stringify(rows), trial=trialRows(rows);
        assert.equal(JSON.stringify(rows),original);
        assert.ok(trial.net>=0);
        assert.equal(trialRows([...rows,{...rows[0],extra:'nested'}]).net,0);
        assert.equal(trialRows(rows,()=>100).net,0);
        assert.deepEqual(trialRows(rows),trial);
    }
});

test('M01-M05 P06 linked omission keeps pairs, revised terms and speaker evidence, without altering input',()=>{
    for(const length of [47,48,125,160,1953]){
        const {s,links}=example(length);
        const all=s.lines.map((_,i)=>i), notes=new Set(s.notes.map(n=>'note/summary/'+n.ofSeq));
        const skip=localHistory(s,links,notes,all);
        assert.deepEqual(skip,localHistory(s,links,notes,all));
        for(const i of [0,1,10,11,12,13,14,15,38,39,40,41,42,43,length-2,length-1])assert.ok(!skip.has(i));
        for(const i of skip)assert.equal(skip.has(i^1),true);
        assert.equal(localHistory(s,links,new Set(),all).size,0);
        assert.equal(localHistory({...s,player:'What were your exact words about the call?'},links,notes,all).size,0);
        if(length<48)assert.equal(skip.size,0);
        if(length>=125)assert.ok(skip.size>0);
        for(const capacity of [8000,32000]){
            const a=trialHistory(length,capacity);
            assert.deepEqual(a,trialHistory(length,capacity));
            assert.equal(a.candidate.at(-1)?.content,s.player);
            assert.match(a.candidate.at(-2)!.content,/brass key/);
            assert.ok(a.net>=0);
            if(length===160){
                const text=a.candidate.map(m=>m.content).join('\n');
                assert.match(text,/Until the call ends/);
                assert.match(text,/lighthouse routine/);
                assert.match(text,/retire that joke/);
            }
        }
    }
});

test('M06 preserve coverage under a branch, audience or revision mismatch',()=>{
    const {s,links}=example(), all=s.lines.map((_,i)=>i), notes=new Set(s.notes.map(n=>'note/summary/'+n.ofSeq));
    for(const bad of [{branch:'other'},{audience:'other'},{story:'other'},{revision:'removed'}])
        assert.equal(localHistory(s,[{...links[0]!,...bad}],notes,all).size,0);
    const partial={...s,lines:s.lines.map((l,i)=>i===3?{...l,revision:'new'}:l)};
    assert.ok(!localHistory(partial,links,notes,all).has(6));
    assert.equal(localHistory(s,links,notes,all.slice(20)).size,0);
});

test('T05 compare final messages after optional refill and reserve output under pressure',()=>{
    for(const window of [8000,32000]){
        const a=trialRefill(window);
        assert.equal(a.lost,0);
        assert.equal(a.sameOutput,true);
        assert.deepEqual(a,trialRefill(window));
    }
    assert.equal(compose(example(160,'Long text '.repeat(5000)).s,8000).ok,false);
});

for(const [id,scene,player,required] of [
    ['V01','Rain streaks the ferry window. Robin wipes a damp sleeve after the unsuccessful job call.','I slide the coffee over.',/damp sleeve/],
    ['V02','"Let me choose my next step," Robin says.','"I can write the whole schedule tonight."',/choose my next step/],
    ['V03','The cracked phone lies on a folded towel. Neither has spoken.','I lean on the doorframe and wait.',/folded towel/],
    ['V04','A reserved mechanic listens at the ferry van. The cause remains unknown.','"Only on left turns."',/cause remains unknown/],
    ['P06','"Maybe if you give me a submarine."','"Did we settle on anything?"',/submarine/],
    ['M01','"Shall I put the chipped mug with the others?"','I nod.',/chipped mug/],
    ['M02','The ferry light blinked twice at the window.','I look at the window again.',/blinked twice/],
] as const)test(id+' exact scene and choice survive both windows, unavailable facts stay out',()=>{
    const base=sceneOf(household(),player,{lines:[['reply',scene]]});
    const s={...base,sections:[...base.sections,{id:'secrets',title:'Restricted',tier:0 as const,keep:1,lines:[{id:'restricted',text:'private unreachable decoy',for:['absent']}]}]};
    for(const window of [8000,32000]){
        const a=compose(s,window);
        assert.ok(a.ok);
        assert.equal(a.messages.at(-1)?.content,player);
        assert.match(a.messages.at(-2)!.content,required);
        assert.ok(!JSON.stringify(a.messages).includes('unreachable decoy'));
        assert.ok(a.maxOutput>0);
    }
});

test('P03 M03 M06 protect the exact accepted exchange, including under coverage, only for the admitted audience',()=>{
    const story=household();
    story.do([op('consent.propose',{title:'Wait together',by:'Robin Vale',with:'Sam Reed',terms:['Until the call ends.']}),
        op('consent.respond',{deal:'Wait together',who:'Sam Reed',answer:'yes'})]);
    const {s}=example(160,'I look outside.');
    const scene={...sceneOf(story,s.player),lines:s.lines,notes:s.notes};
    const request=compose(scene,32000);
    assert.ok(request.ok);
    assert.ok(request.messages.some(m=>m.content==='"Until the call ends."'));
    const store=buildRecords(CATALOG,{story:'story',branch:'main'},scene.events);
    assert.doesNotMatch(actorView(scene,store,id(story,'Jo')),/Until the call ends|Wait together/);
    assert.match(actorView(scene,store,id(story,'Robin')),/Until the call ends/);
    const outsider={...scene,frame:{...scene.frame,player:id(story,'Jo'),present:[id(story,'Jo')]}};
    assert.doesNotMatch(stateText(CATALOG,outsider),/Until the call ends|Wait together/);
});
