import test from 'node:test';
import assert from 'node:assert/strict';
import { household, sceneOf, CATALOG } from './scene.ts';
import { director, scripted, runRole } from '@cn2/intelligence';
import type { Connection, Scene } from '@cn2/application';
import { compactReferences } from '../src/roles/references.ts';
import { coveredHistory } from '../src/roles/history.ts';
import { catalogue, locationIndex, requiresClockRead } from '../src/roles/director.ts';
import { roleConnection, InputMeter } from '../src/gateway/efficiency.ts';
import { z } from 'zod';

test('large tracker reference maps are private to each call, and never rewrite evidence',()=>{
    const ids=Array.from({length:120},()=>crypto.randomUUID());
    const text=JSON.stringify(ids.map(id=>({id,where:id})));
    const messages=[{role:'user' as const,content:'<state>\n'+text+'\n</state>\n<reply>\nhello\n</reply>'}];
    const map=compactReferences('extract',messages);
    assert.ok(map.messages[0]!.content.length < text.length*0.7);
    const payload=ids.map((_,i)=>'ref'+(i+1));
    assert.deepEqual(map.decode({ops:[{quote:'ref1',payload:{nested:payload}}]}),{ops:[{quote:'ref1',payload:{nested:ids}}]});
    const conflict=[{role:'user' as const,content:messages[0]!.content+' ref1'}];
    assert.equal(compactReferences('extract',conflict).messages,conflict);
    const review=compactReferences('review',[{role:'user',content:'<facts>\n'+ids.map(id=>'['+id+'] Red cup').join('\n')+'\n</facts>'}]);
    assert.ok(review.messages[0]!.content.includes('[ev1] Red cup'));
    assert.deepEqual(review.decode({claims:[{cite:'[ev1]',quote:'ev1'}]}),{claims:[{cite:ids[0],quote:'ev1'}]});
});

test('only summarized active revisions yield to recent talk and related originals',()=>{
    const lines=Array.from({length:80},(_,i)=>({revision:String(i),seq:Math.floor(i/2)+1,occurrence:String(i),role:i%2?'reply' as const:'player' as const,text:i===10?'The compass cracked.':'We keep walking.'}));
    const note={kind:'summary',text:'A long walk.',for:'narrator' as const,covers:lines.slice(0,32).map(l=>l.revision),ofSeq:16};
    const s={lines,player:'Where is the compass?',notes:[note]}, all=lines.map((_,i)=>i), inc=new Set(['note/summary/16']);
    const skip=coveredHistory(s,all,inc);
    assert.ok(skip.has(20));
    for(const i of [0,1,8,9,10,11,12,13,32,79]) assert.ok(!skip.has(i));
    assert.equal(coveredHistory(s,all,new Set()).size,0);
    assert.equal(coveredHistory({...s,player:'Do you remember?'},all,inc).size,0);
    // Recurring incidental vocabulary must not bring every chapter back.
    const long=Array.from({length:160},(_,i)=>({revision:String(i),occurrence:String(i),seq:i+1,role:'reply' as const,text:'Bright harbour. Token'+(i%40)}));
    const notes=[{...note,covers:long.slice(0,120).map(l=>l.revision),ofSeq:120}];
    const selected=coveredHistory({player:'Find Token22 and Token23',lines:long,notes},long.map((_,i)=>i),new Set(['note/summary/120']));
    assert.ok(selected.size>50);
    assert.ok(!selected.has(22)&&!selected.has(62)&&!selected.has(102));
    lines[3]!.revision='new';
    assert.equal(coveredHistory(s,all,inc).size,0);
});

test('large place tables and inventory retain remote locations and quantities',()=>{
    const places=Array.from({length:70},(_,i)=>({id:'p'+i,name:'Harbour '+i,kind:'dock'}));
    const v={places,at:{person:'p2'}};
    const packed=JSON.parse(locationIndex(v));
    assert.deepEqual(packed['places [id,name,kind?]'],places.map(p=>[p.id,p.name,p.kind]));
    assert.deepEqual(packed.at,v.at);
    const items=places.map((p,i)=>({id:'i'+i,name:'Tool '+i,holder:{id:i===1?'p0':'p1'},qty:2}));
    const s={frame:{present:[],place:'p0'},player:'Tool 67'} as unknown as Scene;
    const text=catalogue(items,s,'A new task');
    assert.ok(text.includes('Tool 66') && text.includes('Tool 67'));
    assert.ok(text.indexOf('"Tool 1"')>text.indexOf('"Tool 66"'));
    assert.equal(requiresClockRead('Just a minute!'),false);
    assert.equal(requiresClockRead('Wait a minute. It is 10:15.'),true);
    assert.equal(requiresClockRead('Five minutes later'),true);
    assert.equal(requiresClockRead('They wait a minute.'),true);
});

test('reasoning settings stay role-local and numerical estimates learn from measured inputs',()=>{
    const c={extra:{json:true,cn2Roles:{extract:{reasoning_effort:'medium',model:'bad'},'extract-retry':{reasoning_effort:'high'}}}} as unknown as Connection;
    assert.deepEqual(roleConnection(c,'extract',false).extra,{json:true,reasoning_effort:'medium'});
    assert.deepEqual(roleConnection(c,'extract',true).extra,{json:true,reasoning_effort:'high'});
    assert.deepEqual(roleConnection(c,'narrate',false).extra,{json:true});
    const m=new InputMeter();
    m.observe('a',10000,4000);
    assert.equal(m.estimate('a',10000,2500),4160);
    assert.equal(m.estimate('b',10000,2500),2500);
});

test('background cutoffs expand within limits and stop at capacity',async()=>{
    const models=scripted({simulate:{finish:'length',text:'{'}},{contextTokens:32000,maxOutput:4800});
    const role={id:'simulate',lane:'background',title:'Review',view:'story',timeoutMs:2000,maxOutput:1200,
        prompt:()=>[{role:'user' as const,content:'Review'}],answer:z.object({}),check:()=>({value:null,dropped:[]}),fallback:()=>null} as const;
    for(const n of [1,2,3]){
        const result=await runRole(models,role,null,{storyId:'s',attemptId:null,backgroundAttempt:n},new AbortController().signal);
        assert.equal(result.retry,n<3);
    }
    assert.deepEqual(models.calls.map(x=>x.maxOutput),[1200,3600,4800]);
});

test('a truncated profile gets its expanded retry before any fallback marker',async()=>{
    const s=sceneOf(household(),'Look around');
    const profile={npc:{on:true},npcs:{}};
    const scene={...s,state:{...s.state,world:{...s.state.world,profile}}};
    const models=scripted({npc:[{finish:'length',text:'{'},{text:'{"age":35}'}]});
    const engine=director({catalog:CATALOG,models});
    const first=await engine.background('people',scene,new AbortController().signal);
    assert.ok(first.kind==='nothing' && first.retry);
    const again=await engine.background('people',{...scene,backgroundAttempt:2,retryFormat:true},new AbortController().signal);
    assert.ok(again.kind==='proposed' && again.ops[0]?.kind==='profile.npc');
    assert.deepEqual(models.calls.map(c=>c.maxOutput),[600,1800]);
});
