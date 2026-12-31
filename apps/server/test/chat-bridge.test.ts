import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHmac,generateKeyPairSync,sign} from 'node:crypto';
import Fastify from 'fastify';
import {changeParty,readParty} from '@cn2/application';
import type {PartyControl,ChatPlatform} from '@cn2/contracts';
import {ALEX,BLAIR,id,setup,op} from './play.ts';
import {memorySecrets} from '../src/secrets.ts';
import {chatBridge} from '../src/chat-bridge.ts';
import {chatRoutes} from '../src/chat-routes.ts';

type Change<T>=T extends PartyControl?Omit<T,'revision'|'commandId'>:never;
const stamp=()=>String(Math.floor(Date.now()/1000));
function fixture(){
    const e=setup({narrate:{text:'The ferry arrives.'}});
    const {store,story,p,ctx}=e;
    store.admins.set(ALEX,true);
    e.run(op('money.account',{owner:'Sam Reed',name:'Other',cents:9876}),op('money.account',{owner:'Robin Vale',name:'Purse',cents:1250}));
    const room=()=>readParty(ctx(),p,story)!;
    assert.equal(changeParty(ctx(),p,{kind:'open',story,body:{name:'Ferry',expectedHead:e.view().head,commandId:id()}}).kind,'ok');
    function act(x:Change<PartyControl>){
        const q=room();
        assert.equal(changeParty(ctx(),p,{kind:'control',round:q.roundId,body:{...x,revision:q.revision,commandId:id()}}).kind,'ok');
    }
    act({action:'seat',account:'Blair',label:'Scout'});
    const seatId=room().seats[0]!.id;
    act({action:'bind',seatId,actor:room().options!.actors.find(a=>a.name==='Robin Vale')!.id});
    const sent:string[]=[], secrets=memorySecrets();
    const send:typeof fetch=async(url,o)=>{
        sent.push(String(url)+' '+String(o?.body));
        return new Response(JSON.stringify({ok:true,ts:'1.20',id:'123456789012345678'}));
    };
    const start=()=>chatBridge({...e,secrets,send}), bridge=start();
    const settings=(body:object,who=ALEX)=>bridge.settings(ctx(who),story,body);
    const token=id(),verify=id();
    const slack={platform:'slack',action:'connect',app:'A1',space:'T1',channel:'C1',verify,token,sheets:true,gm:'automatic'};
    const code=async(platform:ChatPlatform,who=BLAIR)=>(await settings({platform,action:'pair',direct:true,portrait:''},who)).code!;
    function request(text:string,user='U1',channel='C1',ts=stamp()){
        const body=Buffer.from(new URLSearchParams({api_app_id:'A1',team_id:'T1',channel_id:channel,user_id:user,trigger_id:id(),command:'/cn2',text}).toString());
        const headers={'x-slack-request-timestamp':ts,'x-slack-signature':'v0='+createHmac('sha256',verify).update('v0:'+ts+':').update(body).digest('hex')};
        return {body,headers};
    }
    function slackCall(text:string,user='U1'){
        const {headers,body}=request(text,user);
        return JSON.stringify(bridge.receive('slack',headers,body));
    }
    return {...e,act,room,seatId,sent,start,bridge,settings,slack,code,request,slackCall};
}

test('Slack checks bytes and scope, persists replay protection and keeps whispers out of automation',async t=>{
    const f=fixture(), {bridge,settings,slack,request,slackCall,room}=f;
    const app=Fastify();
    chatRoutes(app,bridge,()=>null);
    t.after(async()=>{await app.close();f.store.close();});
    await assert.rejects(settings(slack,BLAIR));
    const info=JSON.stringify(await settings(slack));
    assert.ok(!info.includes(slack.token)&&!info.includes(slack.verify));
    const hook=(r:ReturnType<typeof request>)=>app.inject({method:'POST',url:'/hooks/chat/slack',headers:{...r.headers,'content-type':'application/x-www-form-urlencoded'},payload:r.body});
    await bridge.tick();
    assert.equal(f.sent.length,0);
    assert.match(slackCall('link '+await f.code('slack',ALEX),'UG'),/Linked/);
    const code=await f.code('slack'), r=request('link '+code);
    assert.equal((await hook({...r,body:Buffer.concat([r.body,Buffer.from('x')])})).statusCode,401);
    assert.equal((await hook(request('status','U1','C2'))).statusCode,401);
    assert.equal((await hook(request('status','U1','C1','1000000000'))).statusCode,401);
    assert.match((await hook(r)).body,/Linked/);
    assert.match(slackCall('link '+code,'U2'),/Unavailable/);
    await bridge.tick();
    const value='inventory:'+room().roundId+'.'+room().lock;
    const body=Buffer.from(new URLSearchParams({payload:JSON.stringify({api_app_id:'A1',team:{id:'T1'},channel:{id:'C1'},user:{id:'U1'},trigger_id:id(),actions:[{value}]})}).toString());
    const ts=stamp();
    assert.equal((await hook({body,headers:{'x-slack-request-timestamp':ts,'x-slack-signature':'v0='+createHmac('sha256',slack.verify).update('v0:'+ts+':').update(body).digest('hex')}})).statusCode,200);
    assert.ok(f.sent.some(s=>s.includes('postEphemeral')&&s.includes('blue mug')));
    assert.match(slackCall('inventory'),/blue mug/);
    assert.match(slackCall('character'),/Robin Vale/);
    assert.match(slackCall('time'),/15:01/);
    assert.match(slackCall('balance'),/Purse 12.50/);
    assert.doesNotMatch(slackCall('balance'),/Other/);
    assert.match(slackCall('gm lock'),/Unavailable/);
    const action=request('whisper clue');
    assert.match((await hook(action)).body,/Submitted/);
    assert.match(JSON.stringify(f.start().receive('slack',action.headers,action.body)),/Already received/);
    assert.match(slackCall('say Hi'),/Submitted/);
    assert.equal(room().seats[0]!.words!.gmNote,'clue');
    await bridge.tick();
    assert.equal(room().state,'collecting');
    assert.doesNotMatch(f.sent.join(''),/clue/);
    f.act({action:'revoke',seatId:f.seatId});
    assert.match(slackCall('inventory'),/Unavailable/);
    assert.equal((await bridge.settings(f.ctx(),f.story)).channels[0]!.active,false);
});

test('two-way Discord and Slack share one AI draft, require approval and publish to separate audiences once',async t=>{
    const f=fixture(), {bridge,settings,slack,slackCall,room,sent}=f;
    t.after(()=>f.store.close());
    const {privateKey,publicKey}=generateKeyPairSync('ed25519');
    const app='123456789012345671',space='123456789012345672',channel='123456789012345673';
    await settings({...slack,platform:'discord',app,space,channel,verify:publicKey.export({format:'der',type:'spki'}).subarray(-32).toString('hex')});
    await settings(slack);
    await settings({action:'register',platform:'discord'});
    assert.match(sent.pop()!,/guilds.*commands/);
    const call=(data:object,type=2,bad=false,user='99999')=>{
        const ts=stamp(), body=Buffer.from(JSON.stringify(type===1?{type}:{type,id:id().replaceAll('-',''),application_id:app,guild_id:space,channel_id:channel,member:{user:{id:user}},data}));
        const sig=sign(null,Buffer.concat([Buffer.from(ts),body]),privateKey).toString('hex');
        return JSON.stringify(bridge.receive('discord',{'x-signature-timestamp':ts,'x-signature-ed25519':bad?'0'.repeat(128):sig},body));
    };
    const cmd=(name:string,text='')=>call({name:'cn2',options:[{name:'command',value:name},{name:'text',value:text}]});
    assert.throws(()=>call({},1,true));
    assert.equal(call({},1),'{"type":1}');
    assert.match(call({name:'cn2',options:[{name:'command',value:'link'},{name:'text',value:await f.code('discord',ALEX)}]},2,false,'88888'),/Linked/);
    assert.match(cmd('link',await f.code('discord')),/Linked/);
    assert.match(cmd('status'),/"flags":64/);
    assert.match(slackCall('link '+await f.code('slack',ALEX)),/Linked/);
    assert.match(slackCall('link '+await f.code('slack'),'U2'),/Linked/);
    await bridge.tick();
    assert.match(sent.join(''),/custom_id/);
    assert.match(call({custom_id:'pass:old'},3),/older round/);
    assert.match(cmd('action','Board the ferry'),/Submitted/);
    await bridge.tick();
    await new Promise(resolve=>setImmediate(resolve));
    assert.equal(room().state,'review');
    assert.match(slackCall('gm drafts'),/ferry arrives/);
    assert.doesNotMatch(sent.join(''),/ferry arrives/);
    f.act({action:'write',target:f.seatId,text:'Personal map'});
    assert.match(slackCall('gm approve 0'),/displayed revision/);
    assert.match(slackCall('gm approve '+room().revision),/revision/);
    assert.match(slackCall('gm publish '+room().revision),/published/);
    await bridge.tick();
    await f.start().tick();
    assert.equal(sent.filter(x=>x.includes('ferry arrives')).length,2);
    const privateRows=sent.filter(x=>x.includes('Personal map'));
    assert.equal(privateRows.length,2);
    assert.ok(privateRows.every(x=>x.includes('channels/123456789012345678/')||x.includes('"channel":"U2"')));
    assert.match(slackCall('gm next'),/collecting/);
    await settings({action:'unlink',platform:'discord'},BLAIR);
    assert.match(cmd('character'),/Unavailable/);
});

test('manual channel never asks AI and uncertain delivery stays reserved after restart',async t=>{
    const f=fixture();
    t.after(()=>f.store.close());
    const secrets=memorySecrets();
    let attempts=0;
    const make=()=>chatBridge({...f,secrets,send:async()=>{attempts++;throw Error('lost acknowledgement');}});
    const bridge=make();
    const settings=(body:object,who=ALEX)=>bridge.settings(f.ctx(who),f.story,body);
    await settings({...f.slack,gm:'manual',sheets:false});
    const call=(s:string,user='UG')=>{const r=f.request(s,user);return JSON.stringify(bridge.receive('slack',r.headers,r.body));};
    for(const [who,user] of [[ALEX,'UG'],[BLAIR,'UP']] as const){
        const pair=await settings({action:'pair',platform:'slack',direct:false,portrait:''},who);
        assert.match(call('link '+pair.code,user),/Linked/);
    }
    assert.match(call('inventory','UP'),/disabled/);
    assert.match(call('pass','UP'),/Submitted/);
    await bridge.tick();
    await make().tick();
    assert.equal(attempts,1);
    assert.equal(f.room().state,'collecting');
    assert.match(call('gm lock'),/locked/);
    assert.match(call('gm resolve'),/review/);
    assert.match(call('gm generate'),/Unavailable/);
    assert.match(call('gm write A safe landing.'),/Saved revision/);
    assert.match(call('gm drafts'),/safe landing/);
    await settings({action:'disconnect',platform:'slack'});
    assert.throws(()=>call('status'));
});
