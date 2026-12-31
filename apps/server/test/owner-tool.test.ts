import test from 'node:test';
import assert from 'node:assert/strict';
import { ownerCommand } from '../src/owner-tool.ts';
import { setup, ALEX } from './play.ts';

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
