import {household,sceneOf,CATALOG} from '../../packages/intelligence/test/scene.ts';
import {director,scripted} from '@cn2/intelligence';
import {estimateTokens} from '../../packages/intelligence/src/gateway/signals.ts';
import {given} from '../../packages/intelligence/src/roles/given.ts';
import {editions} from '@cn2/modules';
import {lore} from '../../packages/intelligence/src/roles/packs.ts';
const sc=sceneOf(household(),'I hold out my hand for the mug.');
for(const contextTokens of [1000,2048,4096,8192,12000,16000,128000]){
 const room={contextTokens,maxOutput:Math.min(2000,contextTokens/2)};
 const models=scripted({narrate:{text:'Robin hands Sam the blue mug.'},extract:{text:'{"ops":[],"nothing":true}'}},room);
 const scene=contextTokens===1000?{...sc,player:"I wait. ".repeat(500)}:sc;const d=await director({models,catalog:CATALOG}).turn(scene,new AbortController().signal,()=>{});
 const v=given(CATALOG,scene,d.trace,null);
 console.log(JSON.stringify({contextTokens,reason:d.reason,sent:v.sent,fits:v.fits,calls:models.calls.map(c=>({role:c.purpose,budget:c.messages.reduce((n,m)=>n+estimateTokens(m.content)+4,0)+Math.min(c.maxOutput,room.maxOutput),clock:c.messages[0].content.includes('15:00'),give:c.messages[0].content.includes('item.give')}))}));
}
const all=editions.filter(p=>p.lore).map(pack=>({pack,values:{}}));
const keys=all.flatMap(({pack})=>pack.lore.flatMap(l=>l.keys)).join(' ');
for(const {pack} of all){
 const out=lore([{pack}],keys,keys,20,20000);
 const fresh=pack.lore.at(-1);
 console.log(JSON.stringify({id:pack.id,cap:pack.loreLimit??3,lines:out.split('\n').filter(l=>l.startsWith('- ')).length,first:lore([{pack}],keys,fresh.keys[0],1).includes(fresh.title),none:!lore([{pack}],'zzzzzz','zzzzzz')}));
}
