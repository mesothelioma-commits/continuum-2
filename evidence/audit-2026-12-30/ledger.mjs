import {setup,read,op} from '../../apps/server/test/play.ts';
import {readPages,readTrace} from '@cn2/application';
const pay=(quote,reverse=false)=>({kind:'money.pay',payload:reverse?{memo:'ride',cents:-400,account:'Checking'}:{account:'Checking',cents:-400,memo:'ride'},quote});
for(const [id,text,ops] of [
 ['Y','Robin smiles.',[pay('Robin smiles.')]],
 ['Z','Sam pays four dollars for a ride.',[pay('Sam pays four dollars for a ride.'),pay('Sam pays four dollars for a ride.',true)]],
 ['AA','Sam pays four dollars for a ride.',[pay('Sam pays four dollars for a ride.'),pay('Sam pays four dollars for a ride.')]]
]){
 const e=setup({narrate:{text},extract:read(...ops),review:{text:'{"claims":[]}'}});
 e.run(op('money.account',{name:'Checking',owner:'Sam Reed',cents:1000}));
 const t=await e.turn('I look around.'),a=readPages(e.ctx(),e.p,e.story).bank.accounts[0],trace=readTrace(e.ctx(),e.p,e.story,t.attemptId).trace;
 console.log(JSON.stringify({id,cents:a.cents,lines:a.lines.length,held:e.reviews().length,roles:trace.steps.map(s=>s.role),dropped:trace.steps.flatMap(s=>s.dropped),now:e.now(),clocks:e.models.calls.map(c=>c.messages[0].content.includes('15:01')),out:t.outcome}));
 e.store.close();
}
