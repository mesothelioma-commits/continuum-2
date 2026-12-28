// The audit's probes-modules.mjs. G07 is met by place 1.3.0 (place 1.2.0 keeps its rule for histories recorded
// with it), so the G07 probe runs with place 1.3.0 (a new bundle array: the engine caches a runtime per bundle); the other probes run as the audit wrote them, with place 1.2.0.
let failures=0
function check(label,pass,data){console.log(pass?'PASS':'FAIL',label,JSON.stringify(data));if(!pass)failures++}
import {plan,changeBundle,runtime} from '@cn2/core'
import {CATALOG,space} from '@cn2/modules'
import {readFileSync} from 'node:fs'
let bundle=['actor','clock','place','item','posture','scene','clothing'].map(id=>({id,version:id==='item'?'2.0.0':id==='place'?'1.2.0':'1.0.0'}))
const base=changeBundle(CATALOG,{}, {},[],bundle).world
let w=base,n=0
function run(ops,role='owner'){
 const r=plan(CATALOG,bundle,w,{ops,role,actorId:null,newId:()=> 'x'+(++n)})
 if(r.ok)w=r.world
 return r.ok?'accepted':r.errors[0].message
}
const op=(kind,payload,schema=1)=>({kind,payload,schema})
const must=(ops,role)=>{const r=run(ops,role);if(r!=='accepted')throw Error(r)}
const bundle12=bundle
const bundle13=bundle.map(e=>e.id==='place'?{...e,version:'1.3.0'}:e)
const use=b=>{bundle=b;w=changeBundle(CATALOG,{}, {},[],bundle).world}
use(bundle13)
for(const name of ['North','South'])must([op('place.create',{name},2)])
must([op('place.create',{name:'Kitchen',parent:'North'},2)])
const g7=run([op('place.create',{name:'Kitchen',parent:'South'},2)])
check('G07 kitchens in different homes',g7==='accepted',g7)
use(bundle12)
w=base
const box={kind:'in',ref:'Box'}
must([op('item.create',{name:'Box',capacity:6},2),op('item.create',{name:'Coins',qty:6,holder:box},2)])
const split=run([op('item.split',{item:'Coins',qty:2,to:box,name:'Tokens'})])
check('Split six into four plus two inside same box',split==='accepted',split)
w=base;n=0
const fixture=JSON.parse(readFileSync(new URL('../parity/spatial.json', import.meta.url))).scenarios.find(s=>s.name.includes('through doors'))
for (const st of fixture.steps.slice(0,16))must(st.v2,st.role)
const rt=runtime(CATALOG,bundle)
const reader={has:m=>rt.active.has(m),select:(m,k,...args)=>rt.active.get(m).def.selectors[k](w[m],...args)}
const jordan=reader.select('actor','all').find(x=>x.name==='Jordan')
const mug=Object.values(w.item.items).find(x=>x.name==='Mug')
const answer=space.canReach(reader,jordan.id,mug.id)
const move=run([op('item.move',{item:'Mug',to:{kind:'carried',ref:'Jordan'}})],'model')
check('Model cannot pick up a remote item when reach says no',answer.answer==='no'&&move!=='accepted',{answer,move})
if(failures)process.exitCode=1
