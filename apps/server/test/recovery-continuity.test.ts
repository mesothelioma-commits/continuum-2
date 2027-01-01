import test from 'node:test';
import assert from 'node:assert/strict';
import {op,setup,read} from './play.ts';
import {sceneAt,stateAt,reviewQueue,previewReview} from '@cn2/application';

const robin='Robin Vale', sam='Sam Reed';
const ring={kind:'phone.call',payload:{from:'Jo Park',to:sam},quote:'The phone rings.'};
for (const end of [true,false]){
    test('the call is timed at the '+(end?'end':'start')+' of the activity',async()=>{
        const text=end?'Five minutes pass. The phone rings.':'The phone rings. Five minutes pass.';
        const e=setup({narrate:{text},extract:read(ring)});
        try{
            await e.turn('I watch.');
            assert.equal(e.now().slice(11,16),'15:06');
            const phone=e.state().world['phone'] as {calls:{status:string}[]};
            assert.equal(phone.calls[0]?.status,end?'ringing':'missed');
            assert.deepEqual(stateAt(e.p,e.view().branch.id).world,e.state().world);
            if(end){
                e.run(op('clock.advance',{minutes:1}));
                assert.equal(e.view().scene!.phone!.ringing,null);
            }
        }finally{e.store.close();}
    });
}

test('a changed stance invalidates dependent support and obsolete scene language',async()=>{
    const text='Robin stands up.';
    const e=setup({narrate:{text},extract:read({kind:'posture.set',payload:{who:robin,pose:'standing'},quote:text})});
    try{
        e.run(op('posture.set',{who:sam,pose:'straddling',to:robin,distance:'touching',facing:'toward'}),
            op('posture.set',{who:robin,pose:'seated',to:sam,distance:'touching'}),
            op('scene.set',{summary:'Balancing together.'}));
        const prompt=()=>sceneAt(e.p,{storyId:e.story,branchId:e.view().branch.id,seq:e.state().seq,attemptId:null,player:'I watch.'})
            .sections.flatMap(x=>x.lines.map(l=>l.text)).join(' ');
        assert.match(prompt(),/Balancing together/);
        await e.turn('I watch.');
        assert.doesNotMatch(prompt(),/Balancing together|straddling/);
        assert.match(prompt(),/standing/);
        assert.doesNotMatch(JSON.stringify(e.state().world['posture']),/straddling/);
    }finally{e.store.close();}
});

test('surface, direction and distance survive assembly without fictional closeness',()=>{
    const e=setup({});
    try{
        e.run(op('place.create',{name:'Bench',parent:'Kitchen',seats:2}),
            op('posture.set',{who:robin,pose:'seated',seat:'Bench',to:sam,facing:'away',distance:'apart',legs:'tucked'}));
        const p=sceneAt(e.p,{storyId:e.story,branchId:e.view().branch.id,seq:e.state().seq,attemptId:null,player:'I wait.'});
        const lines=p.sections.find(s=>s.id==='present')!.lines.map(l=>l.text).join(' ');
        for(const detail of ['Bench','tucked','away','apart'])assert.ok(lines.includes(detail),lines);
        assert.doesNotMatch(lines,/close to Sam/);
    }finally{e.store.close();}
});

test('video motion and a recalled purchase cannot move real people or create inventory',async()=>{
    const text='In the video Robin stands up.\n"We bought a violin yesterday."';
    const e=setup({narrate:{text},extract:read({kind:'posture.set',payload:{who:robin,pose:'standing'},quote:'Robin stands up'},
        {kind:'item.create',payload:{name:'violin'},quote:'a violin'})});
    try{
        e.run(op('posture.set',{who:robin,pose:'seated'}));
        await e.turn('I listen.');
        assert.equal(e.view().scene!.people[0]?.posture,'seated');
        assert.doesNotMatch(JSON.stringify(e.state().world['item']),/violin/);
    }finally{e.store.close();}
});

test('a context estimate before an interruption belongs before the ring', async()=>{
    const quote='Robin finishes folding the sheets';
    const e=setup({narrate:{text:quote+'. '+ring.quote},extract:{text:JSON.stringify({ops:[ring],elapsed:{quote,minutes:5,status:'done'}})}});
    try{
        await e.turn('I watch.');
        assert.equal(e.now().slice(11,16),'15:06');
        assert.equal(e.view().scene!.phone!.ringing,'Jo Park');
    }finally{e.store.close();}
});

test('a long conversation before a ring cannot time out a new call',async()=>{
    const e=setup({narrate:{text:'"'+Array(155).fill('hello').join(' ')+'." '+ring.quote},extract:read(ring)});
    try{
        await e.turn('I watch.');
        assert.equal(e.now().slice(11,16),'15:02');
        assert.equal(e.view().scene!.phone!.ringing,'Jo Park');
    }finally{e.store.close();}
});

test('memory skips a disputed citation while an independent promise survives',async()=>{
    const claim='Robin sits on a missing chair',promise='Robin makes a promise to fix the boat';
    const e=setup({narrate:{text:claim+'. '+promise+'.'},extract:read({kind:'posture.set',payload:{who:robin,pose:'seated',seat:'missing chair'},quote:claim}),
        memory:{text:JSON.stringify({memories:[claim,promise].map(quote=>({text:quote,quote,weight:4,about:[robin]}))})}},
        {settings:{background:true}});
    try{
        await e.turn('I listen.');
        assert.ok(e.reviews().length);
        await e.work();
        const memories=(e.state().world['memory'] as {memories:{name:string}[]}).memories;
        assert.deepEqual(memories.map(m=>m.name),[promise]);
    }finally{e.store.close();}
});

test('a carried item changes hands once, never for a plan',async()=>{
    const e=setup({narrate:{text:'Robin nods.'},extract:read()});
    try{
        e.run(op('item.move',{item:'blue mug',to:{kind:'carried',ref:sam},hands:1}));
        await e.turn('I plan to pass the blue mug to Robin.');
        assert.equal(e.holder(),sam);
        await e.turn('I pass the blue mug to Robin.');
        assert.equal(e.holder(),robin);
    }finally{e.store.close();}
});

test('standing ends lap support but retains independent contact',async()=>{
    const text='Robin stands up.';
    const e=setup({narrate:{text},extract:read({kind:'posture.set',payload:{who:robin,pose:'standing'},quote:text})});
    try{
        e.run(op('posture.set',{who:robin,pose:'seated'}),op('touch.set',{kind:'lap',a:sam,b:robin}),op('touch.set',{kind:'touch',a:sam,b:robin}));
        await e.turn('I watch.');
        const kinds=Object.values((e.state().world['touch'] as {contacts:Record<string,{kind:string}>}).contacts).map(x=>x.kind);
        assert.deepEqual(kinds,['touch']);
    }finally{e.store.close();}
});

test('a new distance ends contact on both sides, without choosing a player pose',async()=>{
    const text='Robin moves across the room.';
    const e=setup({narrate:{text},extract:read({kind:'posture.set',payload:{who:robin,pose:'standing',distance:'across the room',to:sam},quote:text})});
    try{
        e.run(op('posture.set',{who:sam,pose:'seated',distance:'touching',to:robin}),op('touch.set',{kind:'touch',a:sam,b:robin}));
        await e.turn('I watch.');
        const world=e.state().world;
        assert.deepEqual((world['touch'] as {contacts:object}).contacts,{});
        assert.doesNotMatch(JSON.stringify(world['posture']),/touching/);
        assert.match(JSON.stringify(world['posture']),/seated/);
    }finally{e.store.close();}
});

test('a held estimate does not discard confirmed dialogue carry',async()=>{
    const speech=(n:number)=>'"'+Array(n).fill('hello').join(' ')+'"';
    const unsupported={kind:'clock.advance',payload:{minutes:2},quote:'A door clicks.'};
    const e=setup({narrate:[{text:speech(10)},{text:'A door clicks. '+speech(94)},{text:speech(46)}],
        extract:[read(),read(unsupported),read()]});
    try{
        await e.turn('I listen.');
        await e.turn('I listen.');
        assert.equal(e.now().slice(11,16),'15:01');
        assert.ok(e.reviews().some(r=>r.finding.ops.some(o=>o.kind==='clock.advance')));
        await e.turn('I listen.');
        assert.equal(e.now().slice(11,16),'15:02');
    }finally{e.store.close();}
});

test('a held estimate cannot be applied a second time over a spoken minute',async()=>{
    const e=setup({narrate:{text:'A door clicks. "'+Array(155).fill('hello').join(' ')+'."'},
        extract:read({kind:'clock.advance',payload:{minutes:2},quote:'A door clicks.'})});
    try{
        await e.turn('I listen.');
        assert.equal(e.now().slice(11,16),'15:02');
        const row=reviewQueue(e.ctx(),e.p,e.story)!.find(r=>r.record.finding.ops.some(o=>o.kind==='clock.advance'))!;
        assert.equal(row.level,'routine');
        assert.equal(previewReview(e.ctx(),e.p,e.story,row.record.id,e.view().head).kind,'refused');
    }finally{e.store.close();}
});
