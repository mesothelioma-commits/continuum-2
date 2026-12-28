// Copy to the workspace root after npm ci. Uses synthetic data and an in-memory SQLite store.
import * as app from '@cn2/application'
import {openStore,portsOf} from '@cn2/persistence'
import {fakeClock,testContext} from '@cn2/testkit'
const id=()=>crypto.randomUUID(), user=id(), clock=fakeClock(), store=openStore(':memory:')
store.migrate(clock.now())
store.accounts.create({id:user,name:'Avery',passwordHash:'dummy',authEpoch:1,disabled:false,createdAt:clock.now().toISOString()})
const p=portsOf(store,{next:id},clock), ctx=testContext(user,clock), pub=()=>()=>{}
const create=(createKey=id(),template='blank')=>app.createStory(ctx,p,{title:'Example',createKey,template}).id
const args=s=>[ctx,p,s], view=s=>app.viewStory(...args(s))
const cmd=s=>({expectedHead:view(s).head,commandId:id()})
const fork=s=>app.forkStory(...args(s),{atSeq:p.history.currentBranch(s).head,makeCurrent:true},pub)
const lines=[{role:'player',text:'Hello',sourceId:'1'}]
const add=(s,namespace,rows=lines)=>app.importLines(...args(s),{...cmd(s),namespace,lines:rows},pub)
let failures=0
function check(label,pass,data){console.log(pass?'PASS':'FAIL',label,JSON.stringify(data));if(!pass)failures++}
const a=create(),b=create()
add(a,'book');const other=add(b,'book')
check('Independent destination',view(b).messages.length===1,other)
const c=create()
try {const r=add(c,'duplicate',[...lines,...lines]);check('Duplicate input handled',r.kind==='refused'||view(c).messages.length===1,r)}catch(e){check('Duplicate input handled',false,e.message)}
const d=create(), req={...cmd(d),op:'advance',minutes:5}
fork(d)
const late=app.worldCommand(...args(d),req,pub)
check('Old tab cannot write to new branch',late.kind==='stale'||late.kind==='conflict',late)
const e=create(), key=id()
const repeat=()=>app.createStory(ctx,p,{title:'New',createKey:key,template:'mug'}).id
const orig=create(key), same=repeat()
check('Changed create payload leaves original blank',view(orig).head==='s0',{same:orig===same,head:view(orig).head})
add(e,'edits')
const occ=view(e).messages[0].id, edit={...cmd(e),text:'Revised'}
const editNow=()=>app.editLine(...args(e),occ,edit,pub)
editNow();app.deleteLine(...args(e),occ,cmd(e),pub)
const again=editNow()
check('Lost edit receipt after deletion',again.kind==='committed'&&again.duplicate,again)
const g=create()
add(g,'counts')
const before=view(g).messages[0]
fork(g)
app.editLine(...args(g),before.id,{...cmd(g),text:'Child only'},pub)
const parent=p.history.currentBranch(g).parentId
p.history.setCurrent(g,parent)
check('Parent revision count unchanged',view(g).messages[0].revisions===before.revisions,{before:before.revisions,after:view(g).messages[0].revisions})
const h=create()
add(h,'changed')
const changed=add(h,'changed',[{...lines[0],text:'New source revision'}])
check('Changed import identified',changed.kind!=='committed'||!changed.duplicate,changed)
const z=create()
const twice=()=>app.forkStory(...args(z),{atSeq:0,makeCurrent:true},pub)
twice();twice()
check('Duplicate fork creates one child',p.history.branches(z).length===2,p.history.branches(z).length)
const dropped=create(),q={...cmd(dropped),text:'Hello'}
const lost=app.sendTurn(...args(dropped),q)
p.turns.discard(dropped,lost.attemptId,'interrupted')
const retry=app.sendTurn(...args(dropped),q)
check('Interrupted retry has terminal outcome or new attempt',retry.kind!=='accepted'||!!retry.event||retry.status==='discarded',{kind:retry.kind,duplicate:retry.duplicate,running:!!view(dropped).attempt})
const settled=create(), next=app.sendTurn(...args(settled),{...cmd(settled),text:'Count'})
const events=[]
const outcome=await app.runAttempt(p,{async *stream(){yield 'Original'}},settled,next.attemptId,'Count',e=>{events.push(e.type);if(e.type==='committed')throw Error('simulated publication fault')},ctx.signal)
check('Publication failure cannot discard committed turn',outcome==='committed'&&!events.includes('discarded'),{outcome,events,saved:view(settled).messages.length})
const line=view(settled).messages.at(-1)
app.editLine(...args(settled),line.id,{...cmd(settled),text:'Corrected'},pub)
await app.workOnce(p,'worker',{leaseMs:30000})
const notes=p.jobs.derivations(view(settled).branch.id)
check('Delayed note uses active revision or is skipped',!notes.some(x=>x.text.includes('Original')),notes.map(x=>x.text))
store.close()
if(failures)process.exitCode=1
import {plan,changeBundle,runtime} from '@cn2/core'
import {CATALOG,space} from '@cn2/modules'
import {readFileSync} from 'node:fs'
const bundle=['actor','clock','place','item','posture','scene','clothing'].map(id=>({id,version:id==='item'?'2.0.0':id==='place'?'1.2.0':'1.0.0'}))
const base=changeBundle(CATALOG,{}, {},[],bundle).world
let w=base,n=0
function run(ops,role='owner'){
 const r=plan(CATALOG,bundle,w,{ops,role,actorId:null,newId:()=> 'x'+(++n)})
 if(r.ok)w=r.world
 return r.ok?'accepted':r.errors[0].message
}
const op=(kind,payload,schema=1)=>({kind,payload,schema})
const must=(ops,role)=>{const r=run(ops,role);if(r!=='accepted')throw Error(r)}
for(const name of ['North','South'])must([op('place.create',{name},2)])
must([op('place.create',{name:'Kitchen',parent:'North'},2)])
const g7=run([op('place.create',{name:'Kitchen',parent:'South'},2)])
check('G07 kitchens in different homes',g7==='accepted',g7)
w=base
const box={kind:'in',ref:'Box'}
must([op('item.create',{name:'Box',capacity:6},2),op('item.create',{name:'Coins',qty:6,holder:box},2)])
const split=run([op('item.split',{item:'Coins',qty:2,to:box,name:'Tokens'})])
check('Split six into four plus two inside same box',split==='accepted',split)
w=base;n=0
const fixture=JSON.parse(readFileSync('parity/spatial.json')).scenarios.find(s=>s.name.includes('through doors'))
for (const st of fixture.steps.slice(0,16))must(st.v2,st.role)
const rt=runtime(CATALOG,bundle)
const reader={has:m=>rt.active.has(m),select:(m,k,...args)=>rt.active.get(m).def.selectors[k](w[m],...args)}
const jordan=reader.select('actor','all').find(x=>x.name==='Jordan')
const mug=Object.values(w.item.items).find(x=>x.name==='Mug')
const answer=space.canReach(reader,jordan.id,mug.id)
const move=run([op('item.move',{item:'Mug',to:{kind:'carried',ref:'Jordan'}})],'model')
check('Model cannot pick up a remote item when reach says no',answer.answer==='no'&&move!=='accepted',{answer,move})
if(failures)process.exitCode=1
import {applyVerdicts,undoDiffs} from './spikes/turn/src/checker.ts'
const verdict=(start,audience='player')=>({claimId:String(start),verdict:'contradicted',citation:{fact:'sign',value:'C',at:'10:00',audience,revision:'s1'},span:{start,end:start+1,text:'ABC'[start]},replacement:''})
const edits=applyVerdicts('ABC',[verdict(0),verdict(1)])
check('Spike undo adjacent deletes',undoDiffs(edits.text,edits.applied)==='ABC',undoDiffs(edits.text,edits.applied))
const empty=applyVerdicts('ABC',[verdict(0,'')])
check('Spike requires audience',empty.text==='ABC',empty.text)
if(failures)process.exitCode=1
