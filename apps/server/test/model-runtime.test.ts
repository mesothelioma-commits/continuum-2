// Synthetic services only. The gateway, authorizations, settings persistence and receipts are real.
import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { setImmediate as tick } from 'node:timers/promises';
import { RUNTIME_DEFAULTS, Runtime, ModelSettingsView, type RuntimeContract } from '@cn2/contracts';
import { assignModels, modelSettings, runtimeBudgetProblem, saveConnection, type Connection } from '@cn2/application';
import { gateway } from '@cn2/intelligence';
import { openStore } from '@cn2/persistence';
import { fakeClock, testContext } from '@cn2/testkit';
import { memorySecrets } from '../src/secrets.ts';
import { FILE, ALEX, id } from './play.ts';

const cpu = RUNTIME_DEFAULTS;
const gpu:RuntimeContract = {
    ...cpu,device:'gpu-0',threads:8,slotThreads:1,slots:4,vramMiB:8192,
    weightRamMiB:128,slotRamMiB:128,weightVramMiB:3072,slotVramMiB:2048,
};
const connection = (name:string,runtime?:RuntimeContract):Connection => ({
    id:name, name, runtime, adapter:'openai', kind:'local', model:name, baseUrl:'http://127.0.0.1:9999',
    enabled:true, contextTokens:8192, maxOutput:1024, prices:null, extra:{},
});
const assign = (c:Connection) => ({purpose:c.id,connectionId:c.id,model:null});
const answer = () => Response.json({ choices:[{message:{content:'Done.'},finish_reason:'stop'}] });
function system(t:TestContext, configs:Connection[], send:typeof fetch, totalMs?:number) {
    const file = FILE(), s = openStore(file), clock = fakeClock('2026-02-01T12:00:00.000Z');
    t.after(()=>s.close());
    s.migrate(clock.now());
    const store = s.models, secrets = memorySecrets();
    const p = { admins:{isAdmin:(who:string)=>who===ALEX}, models:store, clock, secrets };
    const ctx = testContext(ALEX,clock);
    for (const config of configs) assert.equal(saveConnection(ctx,p,config).kind,'ok');
    assert.equal(assignModels(ctx,p,configs.map(assign),{mode:'local',local:configs.map(c=>c.id)},store.routingRevision()).kind,'ok');
    let stamp = clock.now().getTime();
    const m = gateway({store,secrets,newId:id,fetch:send,now:()=>new Date(stamp),...(totalMs ? {totalMs} : {})});
    const ask = (purpose:string, lane:'core'|'background'='core', signal = new AbortController().signal) =>
        m.ask({purpose,lane,messages:[{role:'user', content:'Check.'}],singleAttempt:true},signal);
    const admin = {...p,runtimeStatus:m.runtimeStatus};
    const status = () => {
        const settings = modelSettings(ctx,admin);
        assert.equal(settings.kind,'ok');
        return ModelSettingsView.parse(settings.value).runtimeStatus!;
    };
    return {ask,store,file,admin,ctx,status,advance:(ms:number)=>{stamp+=ms;}};
}

test('runtime settings validate device capacity and every enabled resident model, including overrides', t=>{
    assert.ok(Runtime.safeParse(cpu).success && Runtime.safeParse(gpu).success);
    for (const invalid of [{...cpu,vramMiB:1024},{...gpu,vramMiB:4096},{...cpu,slotThreads:6},{...cpu,slots:0}])
        assert.equal(Runtime.safeParse(invalid).success,false);
    const main = connection('cpu',cpu);
    const a = system(t,[main],async()=>answer());
    assert.equal(saveConnection(a.ctx,a.admin,connection('other',cpu)).kind,'refused');
    assert.equal(assignModels(a.ctx,a.admin,[{...assign(main),model:'second'}]).kind,'refused');
    assert.deepEqual(a.store.assignments(),[assign(main)]);
    assert.equal(runtimeBudgetProblem([main],[assign(main),{...assign(main),purpose:'other',model:'cpu'}]),null);
    assert.equal(modelSettings({...a.ctx,accountId:'other'},a.admin).kind,'forbidden');
    assert.deepEqual(a.store.connections()[0]!.runtime,cpu);
});

test('saturated CPU queues before spending, prioritizes turns, ages background and settles once', async t=>{
    const release = Promise.withResolvers<void>(), order:string[] = [];
    const a = system(t,[connection('cpu',cpu)],async(_url,init)=>{
        assert.ok(!String(init!.body).includes('slotRamMiB'));
        await release.promise;
        return answer();
    });
    const go = (n:string,lane:'core'|'background'='core')=>a.ask('cpu',lane).then(x=>{order.push(n); return x.receipt;});
    const first = go('first'), oldest = go('old','background');
    a.advance(10001);
    const bg = go('bulk','background'), urgent = go('turn');
    await tick();
    const status = a.status()[0]!;
    assert.deepEqual([status.active,status.queued,status.oldestMs],[1,3,10001]);
    assert.equal(a.store.spent('2026-02-01',null).all.calls,1);
    release.resolve();
    const receipts = await Promise.all([first,oldest,bg,urgent]);
    assert.deepEqual(order,['first','old','turn','bulk']);
    assert.equal(receipts[1]!.queueMs,10001);
    assert.equal(a.store.receipts(null,10).length,4);
    assert.deepEqual(a.status(),[{connection:'cpu',active:0,queued:0,oldestMs:0,waitMs:0,completed:4,failed:0,health:'healthy'}]);
});

test('same GPU shares VRAM, other GPU and remote host can proceed independently', async t=>{
    const release = Promise.withResolvers<void>(), seen:string[] = [];
    const a = system(t,[
        connection('a',gpu),connection('b',gpu),
        connection('c',{...gpu,device:'gpu-1'}),connection('d',{...gpu,host:'remote'}),
    ],async(_url,init)=>{
        const {model} = JSON.parse(String(init!.body));
        seen.push(model);
        if (model==='a') await release.promise;
        return answer();
    });
    const first = a.ask('a'),second = a.ask('b');
    await Promise.all([a.ask('c'),a.ask('d')]);
    assert.deepEqual(seen,['a','c','d']);
    assert.equal(a.status()[1]!.queued,1);
    release.resolve();
    await Promise.all([first,second]);
    assert.deepEqual(seen,['a','c','d','b']);
});

test('cancelled waiters, active interruption and lost service leave no orphan slot', async t=>{
    let calls = 0;
    const a = system(t,[connection('cpu',cpu)],async(_url,init)=>{
        calls++;
        if (calls===1) return new Promise<Response>((_,reject)=>init!.signal!.addEventListener('abort',()=>reject(new Error('gone')),{once:true}));
        if (calls===2) throw new Error('disconnected');
        return answer();
    });
    const active = new AbortController(), queued = new AbortController();
    const first = a.ask('cpu','core',active.signal),second = a.ask('cpu','core',queued.signal);
    await tick();
    queued.abort();
    assert.equal((await second).receipt.attempts,0);
    active.abort();
    assert.equal((await first).receipt.finish,'cancelled');
    assert.equal((await a.ask('cpu')).receipt.error?.kind,'provider');
    assert.equal(a.status()[0]!.health,'degraded');
    assert.equal((await a.ask('cpu')).receipt.finish,'stop');
    assert.equal(a.status()[0]!.active,0);
    assert.equal(calls,3);
    assert.equal(a.store.recover(),0);
});

test('route revocation while queued sends nothing and reserves no additional spend', async t=>{
    const release = Promise.withResolvers<void>();
    let requests = 0;
    const a = system(t,[connection('cpu',cpu)], async()=>{requests++; await release.promise; return answer();});
    const active = a.ask('cpu'),another = a.ask('cpu');
    await tick();
    a.store.setAssignments([]);
    release.resolve();
    await active;
    assert.equal((await another).receipt.attempts,0);
    assert.equal(requests,1);
    assert.equal(a.status()[0]!.active,0);
    assert.equal(a.store.receipts(null,10).length,1);
});

test('deadline bounds a silent runtime and a saturated queue', async t=>{
    const a = system(t,[connection('cpu',cpu)],async(_url,init)=>new Promise<Response>((_,reject)=>{
        const fallback = setTimeout(()=>reject(new Error('unexpected timeout')),1000);
        init!.signal!.addEventListener('abort',()=>{clearTimeout(fallback);reject(new Error('timeout'));},{once:true});
    }),50);
    const replies = await Promise.all([a.ask('cpu'),a.ask('cpu')]);
    assert.ok(replies.every(x=>x.receipt.error?.kind==='timeout'));
    assert.equal(a.status()[0]!.active,0);
    assert.equal(a.status()[0]!.queued,0);
    assert.equal(a.store.recover(),0);
});

test('bounded queue refuses overflow without a request or ledger charge and frees every cancelled waiter',async t=>{
    const release = Promise.withResolvers<void>();
    let requests = 0;
    const a = system(t,[connection('cpu',cpu)],async()=>{requests++; await release.promise; return answer();});
    const active = a.ask('cpu');
    const waiters = Array.from({length:128},()=>{
        const control = new AbortController();
        return {control,answer:a.ask('cpu','background',control.signal)};
    });
    const refused = await a.ask('cpu');
    assert.equal(refused.receipt.error?.kind,'busy');
    assert.equal(refused.receipt.attempts,0);
    assert.equal(a.status()[0]!.queued,128);
    for (const w of waiters) w.control.abort();
    const results = await Promise.all(waiters.map(w=>w.answer));
    assert.ok(results.every(r=>r.receipt.finish==='cancelled' && r.receipt.attempts===0));
    assert.equal(a.status()[0]!.queued,0);
    release.resolve();
    await active;
    assert.equal(requests,1);
    assert.equal(a.store.receipts(null,10).length,1);
});

test('new gateway after restart reloads declarations, settles an interrupted reservation once and starts with no slots held',async t=>{
    const a = system(t,[connection('cpu',cpu)],async()=>answer());
    const call = (await a.ask('cpu')).receipt;
    const day = call.startedAt.slice(0,10);
    // Simulate the persisted part of a call interrupted between reservation and settlement.
    assert.ok(a.store.reserve({...call,id:id(),day,connection:'cpu',model:'cpu',estimateMicros:0}).ok);
    const reopened = openStore(a.file);
    t.after(()=>reopened.close());
    const store = reopened.models;
    assert.equal(store.recover(),1);
    assert.equal(store.recover(),0);
    assert.deepEqual(store.connections()[0]!.runtime,cpu);
    const fresh = gateway({store,newId:id,secrets:memorySecrets(),fetch:async()=>answer()});
    assert.deepEqual(fresh.runtimeStatus!(),[{connection:'cpu',active:0,queued:0,oldestMs:0,waitMs:null,completed:0,failed:0,health:'unknown'}]);
    const r = await fresh.ask({purpose:'cpu',lane:'core',messages:[{role:'user',content:'Continue.'}]},new AbortController().signal);
    assert.equal(r.receipt.finish,'stop');
    assert.equal(store.receipts(null,10).length,2);
    assert.equal(fresh.runtimeStatus!()[0]!.active,0);
});
