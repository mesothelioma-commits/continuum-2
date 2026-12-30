import {isDeepStrictEqual} from 'node:util';
import {setup,read,wait,NOTHING,op} from '../../apps/server/test/play.ts';
import {changePacks,readTrace,CATALOG} from '@cn2/application';
import {editions,packDefaults,packBundle} from '@cn2/modules';
import {replay} from '@cn2/core';
import {undoEdits} from '@cn2/intelligence';
import {DatabaseSync} from 'node:sqlite';
import {lore} from '../../packages/intelligence/src/roles/packs.ts';
const review={text:'{"claims":[]}'};
const cases=[
 ['A','The phone reads 15:21.',[wait(20,'The phone reads 15:21.')]],
 ['B','The phone displays 15:21.',[wait(20,'The phone displays 15:21.')]],
 ['C','They wait five minutes. They walk for five minutes. The phone reads 15:11.',[wait(5,'They wait five minutes.'),wait(5,'They walk for five minutes.')]],
 ['D','They wait ten minutes. The watch reads 15:11.',[wait(10,'They wait ten minutes.'),wait(11,'They wait ten minutes.')]],
 ['E','The phone reads 15:01. They walk for ten minutes.',[wait(10,'I walk for ten minutes.')],'I walk for ten minutes.'],
 ['F','The phone reads 03:01.',[]],
 ['G','The watch reads 15:22.',[wait(21,'The watch reads 15:22.')],'The watch reads 15:22.'],
 ['H','They wait ten minutes. The phone reads 15:01.',[wait(10,'They wait ten minutes.')],undefined,NOTHING],
 ['I','The watch reads 15:22.',[wait(21,'The watch reads 15:22.')],undefined,null,{review:false}],
 ['J','"We could wait ten minutes," says Robin.',[wait(10,'We could wait ten minutes')]],
 ['K','They walk for twenty minutes. The phone reads 00:09.',[wait(20,'They walk for twenty minutes.')]],
 ['L','Robin smiles.',[{kind:'item.give',payload:{item:'blue mug',to:'Sam Reed'},quote:'Robin smiles.'}]],
 ['M','The phone reads 15:01. They wait five minutes. The phone reads 15:06.',[wait(5,'They wait five minutes.')]],
 ['N','They wait ten minutes. The phone reads 15:11.',[wait(10,'They wait ten minutes.')],undefined,null,{maxAdvanceMinutes:5}],
 ['O','The phone reads 15:21.',[],undefined,null,{}, {text:JSON.stringify({claims:[{quote:'15:21',verdict:'consistent',cite:'now/time',replace:'15:01'}]})}]
];
function capture(e,t,start){
 const tr=readTrace(e.ctx(),e.p,e.story,t.attemptId).trace;
 const calls=e.models.calls.slice(start), n=calls.find(c=>c.purpose==='narrate')?.messages[0].content??'',x=calls.filter(c=>c.purpose==='extract').map(c=>c.messages.map(m=>m.content).join(' '));
 const m=tr.manifest;
 return {out:t.outcome,now:e.now(),n:n.match(/start of this turn: (.{16})/)?.[1],x:x.map(v=>v.match(/clock before this turn: (.{16})/)?.[1]),roles:calls.map(c=>c.purpose),issues:tr.steps.flatMap(s=>s.dropped),edits:tr.edits.length,held:e.reviews().length,budget:[m?.contextTokens,m?.used,m?.reply],usage:tr.steps.map(s=>[s.receipt?.usage.input,s.receipt?.usage.output]),entries:m?.entries.length,omitted:m?.entries.filter(i=>i.status!=='included').length,chars:calls.map(c=>c.messages.reduce((a,b)=>a+b.content.length,0)),nPack:n.includes('Story pack guidance'),xPack:x.some(v=>v.includes('Pack guidance ('))};
}
function check(e){
 const db=new DatabaseSync(e.file,{readOnly:true});const data=[db.prepare('pragma integrity_check').get().integrity_check,db.prepare('pragma foreign_key_check').all().length,db.prepare('select count(*) n from traces').get().n];db.close();e.store.close();return data;
}
for(const [id,text,ops,input='I look around.',second,settings,rev=review] of cases){
 const e=setup({narrate:{text},extract:second?[read(...ops),second]:read(...ops),review:rev},{settings});
 if(id==='K')e.run(op('clock.advance',{minutes:528}));
 const t=await e.turn(input),c=capture(e,t,0);
 console.log(JSON.stringify({id,...c,reply:t.reply.text,reverse:undoEdits(t.reply.text,readTrace(e.ctx(),e.p,e.story,t.attemptId).trace.edits)===text,holder:e.holder(),db:check(e)}));
}
const e=setup({narrate:{text:'Robin nods.'},extract:NOTHING,review});
console.log(JSON.stringify({modules:e.view().modules.installed.map(m=>m.id+'@'+m.version)}));
for(const p of [...editions,null]){
 const packs=p?[{id:p.id,version:p.version,on:true,options:{}}]:[];
 const result=changePacks(e.ctx(),e.p,e.story,{...e.cmd(),packs},e.publish);
 const start=e.models.calls.length,ms=performance.now(),t=await e.turn(p?.lore?.[0].keys[0]??'I look around.');
 const messages=e.models.calls.slice(start),nr=messages[0].messages[0].content,ex=messages[1].messages.map(m=>m.content).join(" ");const base=replay(CATALOG,[]).bundle;
 console.log(JSON.stringify({id:p?.id??'off',headingCounts:[nr.split("## Story pack guidance").length-1,ex.split("Pack guidance (").length-1],saved:isDeepStrictEqual(e.view().modules.packs,packs),observed:e.view().modules.packs,loreHit:p?.lore?nr.includes(p.lore[0].title):null,save:result.kind,ms:Math.round(performance.now()-ms),...capture(e,t,start),notes:[!!p?.promptNotes,!!p?.extractionNotes],lore:p?.lore?.length,added:packBundle(CATALOG,base,packs).filter(m=>!base.some(b=>b.id===m.id&&b.version===m.version)).map(m=>m.id)}));
}
console.log(JSON.stringify({db:check(e)}));
const all=editions.filter(p=>p.lore).map(pack=>({pack,values:packDefaults(pack)}));
const keys=all.flatMap(({pack})=>pack.lore.flatMap(l=>l.keys)).join(' ');
for(const limit of [1000,5000]){
 const out=lore(all,keys,keys,6,limit);
 console.log(JSON.stringify({limit,size:out.length,lengths:out.split('\n').filter(l=>l.startsWith('- ')).map(l=>l.length),max:Math.max(...all.flatMap(x=>x.pack.lore.map(l=>l.title.length+l.text.length+4)))}));
}
