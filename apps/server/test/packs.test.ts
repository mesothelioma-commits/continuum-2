import { test } from 'node:test';
import assert from 'node:assert/strict';
import { changePacks, moduleCatalog, packAction } from '@cn2/application';
import { ModuleCatalog } from '@cn2/contracts';
import { setup, BLAIR, NOTHING, op } from './play.ts';

test('pack settings and actions honor owner, head, retry and option gates',()=>{
    const e=setup({});
    try {
        const catalog=ModuleCatalog.parse(moduleCatalog());
        const {id,version}=catalog.packs.find(p=>p.id==='vices')!;
        const cmd={...e.cmd(),packs:[{id,version,on:true,options:{alcohol:true}}]};
        const save=(who?:string)=>changePacks(e.ctx(who),e.p,e.story,cmd,e.publish);
        assert.notEqual(save(BLAIR).kind,'committed');
        const r=save();
        assert.equal(r.kind,'committed',JSON.stringify(r));
        const head=e.view().head;
        save();
        assert.equal(e.view().head,head);
        assert.deepEqual(e.view().modules.packs,cmd.packs);
        const act=()=>packAction(e.ctx(),e.p,e.story,{...e.cmd(),action:'beer'},e.publish);
        const a=act();
        assert.equal(a.kind,'committed',JSON.stringify(a));
        const disable=(expectedHead:string)=>changePacks(e.ctx(),e.p,e.story,{...e.cmd(),expectedHead,packs:[]},e.publish);
        assert.notEqual(disable(head).kind,'committed');
        assert.equal(disable(e.view().head).kind,'committed');
        assert.equal(act().kind,'refused');
    } finally { e.store.close(); }
});

test('narrator sees matching lore and options, tracker receives native names, off removes both',async()=>{
    const e=setup({narrate:{text:'Robin nods.'},extract:NOTHING,review:{text:'{"claims":[]}'}});
    try {
        const packs=moduleCatalog().packs.filter(x=>['adult-narration','lore-cannabis','kitchen-garden-chat'].includes(x.id))
            .map(({id,version})=>({id,version,on:true,options:id==='adult-narration'?{own:'Use the test style.',banned:'test cliche'}:{}}));
        const save=(on:boolean,loreChars=1000)=>changePacks(e.ctx(),e.p,e.story,{...e.cmd(),packs:on?packs:[],lore:{loreTotal:1,loreChars}},e.publish);
        assert.equal(save(true).kind,'committed');
        const call=(purpose:string)=>e.models.calls.filter(c=>c.purpose===purpose).at(-1)?.messages.map(m=>m.content).join(' ')??'';
        await e.turn('I ask about cannabis.');
        assert.ok(call('narrate').includes('Marijuana: the plant and the bud'), 'AUD-12 the first reference can fit at a sentence boundary');
        assert.equal(save(true,2000).kind,'committed');
        await e.turn('I ask about cannabis once more.');
        assert.ok(call('narrate').includes('Marijuana: the plant and the bud'));
        assert.ok(call('narrate').includes('Use the test style.'));
        assert.ok(call('narrate').includes('test cliche'));
        assert.ok(call('extract').includes('touch.set with kind'));
        assert.ok(call('extract').includes('watering the herbs'));
        assert.equal(save(false).kind,'committed');
        await e.turn('I ask about cannabis again.');
        assert.equal(e.models.count('narrate'),3);
        assert.ok(!call('narrate').includes('Marijuana: the plant and the bud'));
        assert.ok(!call('narrate').includes('Use the test style.'));
        assert.ok(!call('extract').includes('watering the herbs'));
    } finally { e.store.close(); }
});

test('registered outlets survive reconfiguration and cannot be switched off',()=>{
    const e=setup({});
    try {
        const {id,version}=moduleCatalog().packs.find(x=>x.id==='creator-platforms')!;
        const change=(on:boolean,speed='normal')=>changePacks(e.ctx(),e.p,e.story,{...e.cmd(),packs:[{id,version,on,options:{'platform-plushpass':true,speed}}]},e.publish);
        assert.equal(change(true).kind,'committed');
        e.run(op('media.outletUpdate',{outlet:'Plushpass',registered:true,handle:'@studio'}));
        assert.equal(change(true,'fast').kind,'committed');
        assert.equal(change(false).kind,'refused');
        assert.ok(JSON.stringify(e.state().world['media']).includes('@studio'));
    } finally { e.store.close(); }
});

test('Their own choices keeps a hard limit in effect and never makes a proposed event happen',async()=>{
    const e=setup({narrate:{text:'Robin declines.'},extract:NOTHING,review:{text:'{"claims":[]}'}});
    try {
        e.run(op('consent.stance',{who:'Robin',what:'dancing',stance:'hard limit',words:['dance']}));
        const {id,version}=moduleCatalog().packs.find(x=>x.id==='own-choices')!;
        const saved=changePacks(e.ctx(),e.p,e.story,{...e.cmd(),packs:[{id,version,on:true,options:{maybe:'moment'}}]},e.publish);
        assert.equal(saved.kind,'committed');
        await e.turn('I ask Robin to dance.');
        const prompt=e.models.calls.find(x=>x.purpose==='narrate')!.messages.map(m=>m.content).join(' ');
        assert.ok(prompt.includes('decides about dancing in the moment (no)'));
        assert.equal(e.view().messages.at(-1)?.text,'Robin declines.');
    } finally { e.store.close(); }
});
