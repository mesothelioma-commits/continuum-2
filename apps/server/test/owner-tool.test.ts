import test from 'node:test';
import assert from 'node:assert/strict';
import { ownerCommand } from '../src/owner-tool.ts';
import { setup, ALEX, op } from './play.ts';

test('a priced story purchase requires the player account, balance and exact head',()=>{
    const e=setup({});
    try {
        e.store.admins.set(ALEX,true);
        e.run(op('money.account',{name:'Wallet',owner:'Sam Reed',cents:2000}),op('money.account',{name:'Cash',owner:'Robin Vale',cents:2000}));
        const accounts=()=>Object.values((e.state().world['money'] as {accounts:Record<string,{name:string;id:string;cents:number}>}).accounts);
        const wallet=()=>accounts().find(a=>a.name==='Wallet')!;
        const q={story:e.story,branch:e.view().branch.id,head:e.view().head,at:e.now().slice(0,16)};
        const run=(action:string,extra={})=>ownerCommand(e.p,e.publish,'Alex',{...q,action,change:{
            ops:[op('clock.advance',{minutes:1})],purchase:{account:wallet().id,expectedCents:2000,cents:325,memo:'Lunch',...extra}}});
        assert.equal(run('apply',{expectedCents:12}).status,'stale');
        assert.equal(run('apply',{cents:-2}).status,'invalid');
        assert.equal(run('apply',{account:accounts().find(a=>a.name==='Cash')!.id}).status,'denied');
        assert.equal(run('preview').status,'preview');
        assert.equal(wallet().cents,2000);
        assert.equal(run('apply').status,'committed');
        assert.equal(run('apply').status,'stale');
        assert.equal(wallet().cents,1675);
    } finally {e.store.close();}
});

test('local tool requires the named admin owner and exact scene, previews and commits once',()=>{
    const e=setup({});
    try {
        const run=(input:object, name='Alex')=>ownerCommand(e.p,e.publish,name,{story:e.story,...input});
        e.store.admins.set(ALEX,true);
        const audit={action:'audit'};
        assert.equal(run(audit,'Blair').status,'denied');
        const a=run(audit);
        assert.ok('branch' in a && a.at);
        const q={action:'apply',branch:a.branch,head:a.head,at:a.at.slice(0,16),change:{advance:5}};
        assert.equal(run({...q,at:'2026-03-02T15:00'}).status,'stale');
        assert.equal(run({...q,change:{advance:61}}).status,'invalid');
        assert.equal(run({...q,action:'preview'}).status,'preview');
        assert.equal(e.now().slice(11,16),'15:01');
        assert.equal(run(q).status,'committed');
        assert.equal(run(q).status,'stale');
        assert.equal(e.now().slice(11,16),'15:06');
        const b=run(audit);
        assert.ok('clock' in b && b.clock?.at(-1)?.minutes===5 && b.at);
        assert.equal(run({...q,head:b.head,at:b.at.slice(0,16),change:{playerPlace:'Gallery'}}).status,'committed');
        const c=run(audit);
        assert.ok('place' in c && c.place==='Gallery');
        e.store.admins.set(ALEX,false);
        assert.equal(run(audit).status,'denied');
    } finally {e.store.close();}
});

test('repair validates the whole batch, fences stale writes and only accepts private media',()=>{
    const e=setup({});
    try {
        e.store.admins.set(ALEX,true);
        const q={story:e.story,branch:e.view().branch.id,head:e.view().head,at:e.now().slice(0,16)};
        const run=(action:string,ops:object[])=>ownerCommand(e.p,e.publish,'Alex',{...q,action,change:{ops}});
        const tick={kind:'clock.advance',schema:1,payload:{minutes:11}};
        const profile={kind:'person.profile',schema:1,payload:{who:e.view().scene!.you.id,text:'Likes jazz.'}};
        assert.equal(run('preview',[profile]).status,'preview');
        assert.equal(run('apply',[{...profile,payload:{...profile.payload,text:' '}}]).status,'invalid');
        assert.equal(run('apply',[tick,tick]).status,'invalid');
        assert.equal(run('apply',[{kind:'media.add',schema:1,payload:{purpose:'channel'}}]).status,'invalid');
        assert.notEqual(run('apply',[tick,{kind:'item.move',schema:1,payload:{}}]).status,'committed');
        const ops=[tick,{kind:'scene.set',schema:1,payload:{summary:'A quiet visit.'}}];
        assert.equal(run('preview',ops).status,'preview');
        assert.equal(e.view().head,q.head);
        assert.equal(run('apply',ops).status,'committed');
        assert.equal(e.now().slice(11,16),'15:12');
        assert.equal(run('apply',ops).status,'stale');
    } finally {e.store.close();}
});
