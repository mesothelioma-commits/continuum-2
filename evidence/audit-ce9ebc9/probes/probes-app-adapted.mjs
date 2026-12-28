// The audit's probes-app.mjs with only the call shapes the remediation changed (README.md in this folder):
// a fork is a command (commandId and the head it was asked from; A02), a reused creation key with another request
// throws CreateConflict (A08), and heads name their branch (s0@<branch>; A01). Every check and label is the audit's.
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
const fork=s=>app.forkStory(...args(s),{commandId:id(),expectedHead:view(s).head,atSeq:p.history.currentBranch(s).head,makeCurrent:true},pub)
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
const repeat=()=>{try{return app.createStory(ctx,p,{title:'New',createKey:key,template:'mug'}).id}catch(e){if(e instanceof app.CreateConflict)return 'conflict';throw e}}
const orig=create(key), same=repeat()
check('Changed create payload leaves original blank',/^s0@/.test(view(orig).head),{same:orig===same,head:view(orig).head})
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
const zreq={commandId:id(),expectedHead:view(z).head,atSeq:0,makeCurrent:true}
const twice=()=>app.forkStory(...args(z),zreq,pub)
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
