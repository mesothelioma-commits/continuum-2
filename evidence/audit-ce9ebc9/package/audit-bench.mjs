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
for(const count of [5000,10000,25000]){
 const s=create()
 for(let n=0;n<count;n+=500){
 const rows=Array.from({length:500},(_,i)=>({role:i%2?'reply':'player',text:'M'.repeat(i%2?1600:120),sourceId:String(i+n)}))
 const r=add(s,'bench'+count,rows);if(r.imported!==500)throw Error(JSON.stringify(r))
 }
 if(view(s).messages.length!==count)throw Error('unexpected length')
 let t=[]
 for(let n=0;n<20;n++){let start=performance.now();view(s);t.push(Math.round(performance.now()-start))}
 console.log(count,JSON.stringify(t),t.sort((a,b)=>a-b)[18])
}
store.close()
