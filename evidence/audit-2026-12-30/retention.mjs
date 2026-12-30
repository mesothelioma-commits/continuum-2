import {setup,read,NOTHING} from '../../apps/server/test/play.ts';
import {readTrace} from '@cn2/application';
import {DatabaseSync} from 'node:sqlite';
const e=setup({narrate:[{text:'A synthetic fragment',finish:'length'},{text:'The watch reads 16:01.'}],extract:read({kind:'clock.set',payload:{at:'16:01'},quote:'The watch reads 16:01.'})},{settings:{review:false,maxAdvanceMinutes:5}});
const a=await e.turn('First synthetic input.');
const db=new DatabaseSync(e.file,{readOnly:true});
function sample(){
 const trace=readTrace(e.ctx(),e.p,e.story,a.attemptId)?.trace;
 return {trace:trace?.steps.map(s=>s.role)??null,draft:db.prepare("select length(text) draft,length(player_text) input from attempts where status='discarded'").get(),events:db.prepare("select count(*) n from story_events where type='discarded'").get().n};
}
console.log(JSON.stringify(sample()));
e.clock.advance(31*86400000);
console.log(JSON.stringify(sample()));
const b=await e.turn('I look around.');
console.log(JSON.stringify({...sample(),now:e.now(),held:e.reviews().length,roles:readTrace(e.ctx(),e.p,e.story,b.attemptId).trace.steps.map(s=>s.role),times:e.models.calls.map(c=>c.messages[0].content.match(/(?:start of this turn|clock before this turn): (.{16})/)?.[1]),outcomes:[a.outcome,b.outcome]}));
db.close();e.store.close();
