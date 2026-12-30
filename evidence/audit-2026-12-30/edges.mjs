import {setup,read,wait,NOTHING,op} from '../../apps/server/test/play.ts';
import {readTrace} from '@cn2/application';
import {DatabaseSync} from 'node:sqlite';
const secret='The boat was sold to settle a gambling debt';
const cases=[
 ['P','The phone reads 15:21.',read({kind:'clock.set',payload:{at:'15:21'},quote:'The phone reads 15:21.'})],
 ['Q','They wait six minutes. They walk for seven minutes.',read(wait(6,'They wait six minutes.'),wait(7,'They walk for seven minutes.'))],
 ['R','They wait ten minutes. The phone reads 15:01.',read(wait(10,'They wait ten minutes.'))],
 ['S',secret+'.',NOTHING],
 ['T','They wait an hour.',{text:'invalid JSON'}],
 ['U','They wait ten minutes.',read(wait(10,'They wait ten minutes.'))],
 ['V','They walk for twenty minutes. The phone reads 00:09.',read(wait(20,'They walk for twenty minutes.'))],
 ['W','Robin nods.',NOTHING],
 ['X','They wait five minutes. The phone reads 15:06.',read(wait(5,'They wait five minutes.'))]
];
for(const [id,text,ans] of cases){
 const e=setup({narrate:[{text},{text:id==='T'?'The phone reads 15:01.':'Robin nods.'}],extract:id==='T'?[ans,read(wait(60,text)),NOTHING]:id==='P'||id==='R'?ans:[ans,NOTHING],review:{text:'{"claims":[]}'}},{settings:{maxAdvanceMinutes:id==='Q'?10:1440}});
 if(id==='R')e.run(op('clock.pause',{paused:true}));
 if(id==='S')e.run(op('knowledge.add',{text:secret,knownBy:['Robin Vale']}));
 if(id==='W')e.run(op('actor.create',{name:'Jo Park'}),op('knowledge.add',{text:secret,knownBy:['Jo Park']}));
 if(id==='V')e.run(op('clock.advance',{minutes:528}));
 const a=await e.turn('I look around.'),first=e.now(),events=e.sent.filter(v=>v.type==='token'),tr=readTrace(e.ctx(),e.p,e.story,a.attemptId).trace;
 const b=await e.turn('I look again.'),before=e.now();
 if(id==='T')await e.work();
 const calls=e.models.calls.map(c=>[c.purpose,c.messages[0].content.match(/(?:start of this turn|clock before this turn): (.{16})/)?.[1],JSON.stringify(c).includes(secret)]);
 const db=new DatabaseSync(e.file,{readOnly:true});
 console.log(JSON.stringify({id,first,before,after:e.now(),one:a.outcome,two:b.outcome,reply:a.reply?.text,second:b.reply?.text,calls,held:e.reviews().length,edits:tr.edits,tokens:events.map(x=>x.data),trace2:readTrace(e.ctx(),e.p,e.story,b.attemptId).trace.steps.map(s=>s.role),db:db.prepare('select count(*) n from traces').get().n,items:id==='V'?Object.values(e.state().world.item.items).map(x=>[x.name,x.holder?.kind]):undefined}));
 db.close();e.store.close();
}
