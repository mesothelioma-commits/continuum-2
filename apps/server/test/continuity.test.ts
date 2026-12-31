import test from 'node:test';
import assert from 'node:assert/strict';
import { readKey,reviewQueue } from '@cn2/application';
import {setup,read,op,id,NOTHING,wait} from './play.ts';

test('a tracked move clears the old furniture without deleting other details',async()=>{
    const text='Robin walks into the Gallery.';
    const e=setup({narrate:{text},extract:read({kind:'place.move',payload:{actor:'Robin Vale',to:'Gallery'},quote:text})});
    try {
        e.run(op('person.set',{who:'Robin Vale',posture:'seated on the stool',appearance:'braided hair'}));
        await e.turn('I wait.');
        const data=Object.values((e.state().world['person'] as {people:Record<string,{posture:string;appearance:string}>}).people);
        assert.equal(data.find(x=>x.appearance==='braided hair')?.posture,'');
    } finally {e.store.close();}
});

test('speech after a separate transition counts once and carries to the next turn',async()=>{
    const words=(n:number)=>'"'+Array(n).fill('hello').join(' ')+'"';
    const jump='Two minutes later, the bell rings.';
    const e=setup({narrate:[{text:jump+' '+words(200)},{text:words(100)}],extract:[read(wait(2,jump)),NOTHING]});
    try {
        await e.turn('I wave.');
        assert.equal(e.now().slice(11,16),'15:04');
        await e.turn('I listen.');
        assert.equal(e.now().slice(11,16),'15:05');
    } finally {e.store.close();}
});

test('a historical simulation estimate retires only after enough subsequent time',async()=>{
    const e=setup({narrate:{text:'The bell rings.'},extract:NOTHING});
    try {
        await e.turn('I look.');
        const branchId=e.view().branch.id;
        const b=e.p.history.events(branchId).find(x=>x.body.type==='turn.committed')!.body;
        assert.ok(b.type==='turn.committed');
        e.p.direction.record([{id:id(),branchId,storyId:e.story,status:'open',source:'simulate',occurrence:b.reply.occurrence,
            revision:readKey(b.player.revision,b.reply.revision),createdAt:e.clock.now().toISOString(),closedAt:null,
            finding:{kind:'suggestion',why:'Possible gap',quote:'bell',ops:[op('clock.advance',{minutes:20})],cites:[]}}],null);
        e.run(op('clock.advance',{minutes:19}));
        assert.equal(e.view().reviews,1);
        e.run(op('clock.advance',{minutes:1}));
        assert.equal(reviewQueue(e.ctx(),e.p,e.story)![0]!.level,'routine');
    } finally {e.store.close();}
});
