import {test} from 'node:test';
import assert from 'node:assert/strict';
import {setup,op,NOTHING} from './play.ts';
test('completed interval survives an empty extraction without charging the conversation twice',async()=>{
    const e=setup({narrate:{text:'*They spend four minutes sorting the mail.*'},extract:NOTHING,review:{text:'{"claims":[]}'}});
    try {
        await e.turn('I help sort.');
        await e.work();
        assert.equal(e.now().slice(11,16),'15:05');
    }finally{e.store.close();}
});
test('a unique installed form resolves without guessing a new substance',async()=>{
    const text='Sam drinks coffee. Sam checks the harbor site.';
    const e=setup({narrate:{text},review:{text:'{"claims":[]}'},extract:{text:JSON.stringify({nothing:false,ops:[
        {kind:'substance.use',payload:{who:'Sam Reed',substance:'coffee'},quote:'Sam drinks coffee.'}
    ]})}});
    try{
        e.run(op('substance.define',{id:'caffeine',name:'Caffeine',halfLifeMin:300,forms:[{id:'coffee',name:'Coffee',amount:1}]}));
        await e.turn('I drink coffee.');
        await e.work();
        assert.ok(JSON.stringify((e.state().world['substance'] as {intake:unknown}).intake).includes('caffeine'));
    }finally{e.store.close();}
});

test('explicit player removal affects only that worn item and no one else',async()=>{
    const e=setup({narrate:{text:'The scarf falls to the floor.'},extract:NOTHING,review:{text:'{"claims":[]}'}});
    try{
        e.run(...['Blue scarf','Yellow coat'].map(name=>op('item.create',{name,holder:{kind:'worn',ref:'Sam Reed'}})));
        await e.turn('*I take off my scarf.*');
        await e.work();
        const items=Object.values((e.state().world['item'] as {items:Record<string,{name:string;holder:{kind:string}}>}).items);
        assert.equal(items.find(i=>i.name==='Blue scarf')?.holder.kind,'place');
        assert.equal(items.find(i=>i.name==='Yellow coat')?.holder.kind,'worn');
    }finally{e.store.close();}
});
