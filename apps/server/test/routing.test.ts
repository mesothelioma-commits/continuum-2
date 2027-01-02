import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { writeFileSync } from 'node:fs';
import { test } from 'node:test';
import { askToRead, CATALOG, directorHandlers, sceneAt, stateAt, workOnce, type Connection, type ModelRequest } from '@cn2/application';
import { privateModelUrl } from '@cn2/contracts';
import { director, gateway, pick } from '@cn2/intelligence';
import { openStore, portsOf } from '@cn2/persistence';
import { configured, directInference } from '../src/optional.ts';
import { FILE, id, NOTHING, setup } from './play.ts';

const cloud:Connection = { id:'provider', name:'Provider', adapter:'openai', kind:'api', baseUrl:'https://provider.example/v1',
    model:'model-one', enabled:true, prices:null, extra:{}, contextTokens:65536, maxOutput:2000 };
const local:Connection = { ...cloud, id:'private', kind:'local', baseUrl:'http://127.0.0.1:8899', model:'model-two' };
const route = (purpose:string, connection:Connection) => ({ purpose, connectionId:connection.id, model:null });

test('routing changes between planning and narration stop the original attempt',async()=>{
    const e=setup({narrate:{text:'A bell rings.'},extract:NOTHING});
    try {
        const before=e.view().head;
        const turn=e.turn('I listen.');
        e.p.models.setAssignments([],{mode:'local',local:[]});
        assert.equal((await turn).outcome,'discarded');
        assert.equal(e.models.count('narrate'),0);
        assert.equal(e.view().head,before);
    } finally {e.store.close();}
});
const ask:ModelRequest = { purpose:'narrate', lane:'core', messages:[{role:'user',content:'A test message.'}] };
const signal = new AbortController().signal;
const secrets = { get: () => null };
function fixture(file = FILE()) {
    const store = openStore(file);
    store.migrate(new Date());
    store.models.putConnection(local);
    store.models.putConnection(cloud);
    return { store, file, models:store.models };
}

test('local approval admits numeric private or loopback hosts and never resolves arbitrary names', () => {
    for (const host of ['localhost','127.0.0.1','10.0.0.1','192.168.1.2','172.16.0.1','172.31.255.1','[::1]','[fd01::1]'])
        assert.ok(privateModelUrl('http://' + host + ':80/api'));
    assert.equal(privateModelUrl('http://localhost:87/api'),'http://127.0.0.1:87/api');
    for (const host of ['localhost.example','10.0.0.1.example','10.1.1.1@provider.example','provider.example@10.1.1.1',
        '172.15.0.1','172.32.0.1','169.254.169.254','0.0.0.0','[fe80::1]','[::ffff:127.0.0.1]','[2001:db8::1]','1.1.1.1'])
        assert.equal(privateModelUrl('https://' + host),null,host);
});

test('legacy, external, hybrid and local modes use one route for readiness, dispatch and sizing', async () => {
    const {store,models} = fixture();
    try {
        const sent:string[] = [];
        const ai = gateway({store:models, secrets, newId:id, fetch:async url=>{
            sent.push(String(url));
            return Response.json({choices:[{message:{content:'OK'},finish_reason:'stop'}]});
        }});
        const mixed = [route('*',cloud),route('extract',local),route('narrate',cloud)];
        models.setAssignments(mixed);
        assert.equal(models.routing().mode,'legacy');
        models.putConnection({...local,enabled:false});
        assert.equal(pick(models,'extract')?.connection.id,cloud.id);
        models.putConnection(local);
        models.setAssignments(mixed,{mode:'external',local:[]});
        assert.equal(ai.ready('extract'),false);
        assert.equal(ai.ready('narrate'),true);
        models.setAssignments(mixed,{mode:'hybrid',local:[local.id]});
        assert.equal(ai.ready('review'),false);
        assert.equal(ai.ready('extract'),true);
        assert.equal(ai.ready('narrate'),true);
        assert.equal((await ai.ask({...ask,purpose:'extract'},signal)).text,'OK');
        assert.equal((await ai.ask(ask,signal)).text,'OK');
        assert.deepEqual(sent,[local.baseUrl + '/chat/completions',cloud.baseUrl + '/chat/completions']);
        models.setAssignments(mixed,{mode:'local',local:[local.id]});
        assert.equal(ai.room('narrate'),null);
        assert.equal(ai.room('extract')?.contextTokens,local.contextTokens);
        models.putConnection({...local,baseUrl:'http://10.0.0.2'});
        assert.deepEqual(models.routing().local,[]);
        assert.equal(ai.ready('extract'),false);
    } finally { store.close(); }
});

test('even after restart, local-only blocks public hosts, external defaults and unapproved workers before key lookup', async () => {
    const f = fixture();
    f.models.putConnection({...local,baseUrl:'https://provider.example'});
    f.models.setAssignments([route('*',cloud),route('extract',local)],{mode:'local',local:[local.id]});
    f.store.close();
    const store = openStore(f.file);
    try {
        let sent = 0, keys = 0;
        const ai = gateway({store:store.models, secrets:{get(){ keys++;return null; }}, newId:id, fetch:async()=>{ sent++;throw new Error(); }});
        for (const purpose of ['narrate','character','extract','intent','review','edit','summary','memory','npc','world','campaign','relate','create-campaign','simulate','scene','embedding']) {
            assert.equal(ai.ready(purpose),false);
            const result = await ai.ask({...ask,purpose,lane:'background',backgroundRetry:true,trackerRetry:true},signal);
            assert.equal(result.receipt.attempts,0);
            assert.equal(result.receipt.error?.kind,'none-configured');
        }
        assert.equal(sent,0);
        assert.equal(keys,0);
        assert.deepEqual(store.models.receipts(null,10),[]);
    } finally { store.close(); }
});

test('local HTTP adapter refuses redirects and stops a busy retry on policy revocation', async () => {
    const {store,models} = fixture();
    let calls = 0, redirect = true;
    const server = createServer((req,res)=>{
        req.resume();
        calls++;
        if (redirect) res.writeHead(307,{location:'/redirected'});
        else res.writeHead(429);
        res.end();
    });
    await new Promise<void>(resolve=>server.listen(0,'127.0.0.1',resolve));
    try {
        const address = server.address();
        assert.ok(address && typeof address !== 'string');
        models.putConnection({...local,baseUrl:'http://localhost:' + address.port});
        models.setAssignments([route('*',local)],{mode:'local',local:[local.id]});
        const ai = gateway({store:models, secrets, newId:id, wait:async()=>{ models.setAssignments([route('*',cloud)],{mode:'external',local:[]}); }});
        assert.equal((await ai.ask(ask,signal)).receipt.finish,'error');
        assert.equal(calls,1);
        redirect = false;
        const pinned = ai.pin!();
        const result = await pinned.ask(ask,signal);
        assert.equal(result.receipt.error?.kind,'none-configured');
        assert.equal(result.receipt.attempts,1);
        assert.equal(calls,2);
        assert.equal(pinned.current(),false);
        assert.equal((await pinned.ask({...ask,purpose:'review'},signal)).receipt.attempts,0);
        assert.equal(models.receipts(null,10).length,2);
    } finally { server.close(); store.close(); }
});

test('a durable tracker job queued before switching to local cannot resume on an API after restart', async () => {
    const e=setup({narrate:{text:'Robin waves.'},extract:NOTHING});
    e.p.models.putConnection(cloud);
    e.p.models.setAssignments([route('*',cloud)]);
    const turn=await e.turn('I wave.');
    assert.equal(askToRead(e.ctx(),e.p,e.story,turn.reply.id).kind,'queued');
    const before=e.state();
    e.p.models.setAssignments([route('*',cloud)],{mode:'local',local:[]});
    e.store.close();
    const store=openStore(e.file);
    try {
        const p=portsOf(store,{next:id},e.clock);
        let sent=0;
        const models=gateway({store:p.models,secrets,newId:id,fetch:async()=>{sent++;throw new Error();}});
        const writer=director({models,catalog:CATALOG});
        e.clock.advance(60_000);
        const result=await workOnce(p,'reopened',{leaseMs:60_000,handlers:{track:directorHandlers(writer,e.publish)['track']!}});
        assert.notEqual(result,'idle');
        assert.equal(sent,0);
        assert.deepEqual(stateAt(p,p.history.currentBranch(e.story).id),before);
    } finally { store.close(); }
});

test('a policy cannot silently skip story tracking or review and continue with narration', async () => {
    const e = setup({});
    try {
        const m=e.p.models;
        m.putConnection(local);
        m.setAssignments([route('narrate',local)],{mode:'local',local:[local.id]});
        let sent=0;
        const ai=gateway({store:m,secrets,newId:id,fetch:async()=>{sent++;throw new Error();}});
        const branch=e.p.history.currentBranch(e.story);
        const scene=sceneAt(e.p,{storyId:e.story,branchId:branch.id,seq:branch.head,player:'I look around.',attemptId:null});
        assert.ok(scene);
        const result=await director({models:ai,catalog:CATALOG}).turn(scene,signal,()=>{});
        assert.equal(result.kind,'stopped');
        assert.match(result.message,/extract, review/);
        assert.equal(sent,0);
    } finally { e.store.close(); }
});

test('optional image adapter rechecks local-only policy at call time before transport', async () => {
    const file=FILE();
    writeFileSync(file,JSON.stringify({image:{kind:'bridge',url:'https://image.example'}}));
    let localOnly=false, sent=0;
    const image=configured(file,async()=>{sent++; return Response.json({remote:'demo'});},()=>localOnly).image!;
    await image.start(id(),'sky',1,signal);
    localOnly=true;
    await assert.rejects(image.check(id(),'demo',signal),/Local AI only/);
    assert.equal(sent,1);
});

test('changing the address during narration cannot forward that attempt to a new tracker', async () => {
    const e = setup({});
    try {
        const m=e.p.models;
        m.putConnection(local);
        m.putConnection(cloud);
        m.setAssignments([route('*',local)],{mode:'local',local:[local.id]});
        const destinations:string[] = [];
        const ai=gateway({store:m,secrets,newId:id,fetch:async url=>{
            destinations.push(String(url));
            m.setAssignments([route('*',cloud)],{mode:'external',local:[]});
            return Response.json({choices:[{message:{content:'Robin nods.'},finish_reason:'stop'}]});
        }});
        const branch=e.p.history.currentBranch(e.story);
        const scene=sceneAt(e.p,{storyId:e.story,branchId:branch.id,seq:branch.head,player:'I look around.',attemptId:null});
        assert.ok(scene);
        const result=await director({models:ai,catalog:CATALOG}).turn(scene,signal,()=>{});
        assert.equal(result.kind,'stopped');
        assert.match(result.message,/routing changed/);
        assert.deepEqual(destinations,[local.baseUrl+'/chat/completions']);
    } finally { e.store.close(); }
});

test('private inference refuses an automatic forward proxy before sending', async () => {
    const {store,models} = fixture();
    try {
        const direct = directInference({HTTP_PROXY:'http://proxy.example'},['--use-env-proxy']);
        assert.equal(direct,false);
        assert.ok(directInference({HTTP_PROXY:'http://proxy.example'},[]));
        models.setAssignments([route('*',local)],{mode:'local',local:[local.id]});
        let sent=0;
        const ai=gateway({store:models,secrets,newId:id,direct,fetch:async()=>{ sent++;throw new Error(); }});
        assert.equal(ai.ready('narrate'),false);
        assert.equal(ai.room('narrate'),null);
        assert.equal((await ai.ask(ask,signal)).receipt.attempts,0);
        assert.equal(sent,0);
    } finally { store.close(); }
});

test('comparison requires an explicit destination even in legacy mode and shares tracker limits and retry settings', async () => {
    const {store,models} = fixture();
    try {
        const sent:Array<{max_tokens:number;enable_thinking:boolean}> = [];
        const ai = gateway({store:models,secrets,newId:id,fetch:async(_,init)=>{
            sent.push(JSON.parse(String(init?.body)));
            return Response.json({choices:[{message:{content:'OK'},finish_reason:'stop'}]});
        }});
        models.putConnection({...local,trackerOutput:500,trackerRetryOutput:900,
            extra:{cn2Roles:{extract:{enable_thinking:true},'extract-retry':{enable_thinking:false}}}});
        models.setAssignments([route('*',local)]);
        assert.equal(ai.ready('shadow'),false);
        assert.equal((await ai.ask({...ask,purpose:'shadow'},signal)).receipt.attempts,0);
        models.setAssignments([route('*',cloud),route('shadow',local)],{mode:'local',local:[local.id]});
        assert.equal(ai.room('shadow')?.trackerOutput,500);
        for (const retry of [false,true]) {
            const answer = await ai.ask({...ask,purpose:'shadow',trackerRetry:retry},signal);
            assert.equal(answer.receipt.purpose,'shadow');
        }
        assert.deepEqual(sent.map(x=>[x.max_tokens,x.enable_thinking]),[[500,true],[900,false]]);
    } finally { store.close(); }
});
