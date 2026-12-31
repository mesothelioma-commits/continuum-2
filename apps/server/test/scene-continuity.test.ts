import test from 'node:test';
import assert from 'node:assert/strict';
import { sceneAt, stage, stateAt, undoEvent, reviewQueue, previewReview, forkStory, switchBranch, dismissReview, askToRead } from '@cn2/application';
import { timeEdits } from '@cn2/intelligence';
import { setup, op, read, NOTHING, wait, id } from './play.ts';

const robin = 'Robin Vale', sam = 'Sam Reed';
type Game = ReturnType<typeof setup>;
function prompt(e: Game) {
    const scene = sceneAt(e.p,{storyId:e.story,branchId:e.view().branch.id,seq:e.state().seq,attemptId:null,player:'I look.'});
    return scene.sections.filter(s=>['present','now'].includes(s.id)).flatMap(s=>s.lines.map(l=>l.text)).join('\n');
}

test('the scene, character and prompt leave both old descriptions behind on movement', () => {
    const e = setup({});
    try {
        e.run(op('scene.set',{place:'Kitchen',summary:'Making the cake.'}),
            ...[sam,robin].map(who=>op('person.set',{who,posture:'seated on a bench',activity:'measuring flour'})),
            op('clock.advance',{minutes:12}),op('person.set',{who:robin,activity:'reading'}));
        assert.match(prompt(e),/bench \(as of 3:01 PM\)/);
        e.run(op('posture.set',{who:robin,pose:'standing'}),op('posture.set',{who:sam,pose:'kneeling'}));
        assert.equal(e.view().scene!.people[0]?.posture,'standing');
        e.run(...[sam,robin].map(actor=>op('place.move',{actor,to:'Gallery'})));
        assert.doesNotMatch(prompt(e),/bench|cake|flour|reading|kneeling/);
        assert.doesNotMatch(JSON.stringify(e.state().world['posture']),/kneeling/);
        assert.doesNotMatch(JSON.stringify(e.state().world['person']),/bench|flour|reading/);
        assert.equal(e.view().scene!.place?.name,'Gallery');
        assert.deepEqual(e.state().world,stateAt(e.p,e.view().branch.id,undefined,'cold').world);
        e.run(op('scene.set',{place:'Kitchen',summary:'The oven is cold.'}));
        assert.match(prompt(e),/oven is cold/);
        assert.equal(e.view().scene!.people.length,1);
    } finally { e.store.close(); }
});

test('unresolved furniture retains a valid pose and holds just the seat',async()=>{
    const text = 'Robin reclines on the missing bench.';
    const e = setup({narrate:{text},extract:read({kind:'posture.set',payload:{who:robin,pose:'reclining',seat:'missing bench'},quote:text})});
    try {
        e.run(op('place.create',{name:'Stool',parent:'Kitchen',seats:1}),op('posture.set',{who:robin,seat:'Stool'}));
        await e.turn('I watch.');
        assert.equal(e.view().scene!.people[0]?.posture,'reclining');
        assert.match(prompt(e),/reclining/);
        assert.deepEqual(e.reviews().flatMap(r=>r.finding.ops.map(o=>o.payload)),[{who:robin,seat:'missing bench'}]);
        const attempt = (who:string) => stage(e.state(),[{op:op('posture.set',{who,seat:'Stool',pose:'seated'}),quote:text,beat:0}],id);
        e.run(op('posture.set',{who:sam,seat:'Stool'}));
        assert.equal(attempt(robin).events.length,0);
        assert.equal(attempt('Unknown').events.length,0);
    } finally { e.store.close(); }
});

test('an explicit two-person move survives an incomplete list of movers without bringing bystanders',async()=>{
    for(const [msg,extra,expected] of [['We both walk into the Gallery.',false,1],['I carry Robin Vale into the Gallery.',false,1],
        ['I walk into the Gallery.',false,0],['We walk into the Gallery.',true,0]] as const){
        const e=setup({narrate:{text:'The paintings glow.'},extract:read({kind:'place.move',payload:{actor:sam,to:'Gallery'},quote:msg})});
        try {
            if(extra)e.run(op('actor.create',{name:'Taylor'}),op('place.move',{actor:'Taylor',to:'Kitchen'}));
            await e.turn(msg);
            assert.equal(e.view().scene!.place?.name,'Gallery');
            assert.equal(e.view().scene!.people.length,expected,msg);
        } finally {e.store.close();}
    }
});

test('a glance at a current phone clock uses the elapsed beat and leaves speech and plans alone',()=>{
    const before = 'Three minutes later, Robin glances at her phone: 15:21.';
    const edit = timeEdits(before,'2026-01-01T15:01:00',[{op:op('clock.advance',{minutes:3}),quote:'Three minutes later',beat:0}],{revision:'test',audience:'reader'});
    assert.equal(edit[0]?.after,'15:04');
    assert.equal(edit[0]?.clock?.at,'2026-01-01T15:04:00.000Z');
    for(const s of ['"She checks her watch: 15:21."','She checks her phone: 15:21 tomorrow.','She glances at her phone at 15:21.'])
        assert.deepEqual(timeEdits(s,'2026-01-01T15:01:00',[]),[]);
});

test('a completed task with an independently matching estimate advances once, and a separate catch-up cannot be applied twice',async()=>{
    const task='Robin makes coffee.', later='Robin waves.';
    const e=setup({narrate:[{text:task},{text:later}],extract:[read(wait(4,task)),read(wait(4,later))]});
    try {
        await e.turn('I watch.');
        assert.equal(e.now().slice(11,16),'15:05');
        await e.turn('I wave.');
        assert.equal(e.now().slice(11,16),'15:05');
        const held=e.reviews().find(r=>r.finding.quote===later)!;
        assert.ok(held);
        e.run(op('clock.advance',{minutes:4}));
        assert.equal(previewReview(e.ctx(),e.p,e.story,held.id,e.view().head).kind,'refused');
        assert.equal(undoEvent(e.ctx(),e.p,e.story,{...e.cmd(),seq:e.state().seq},e.publish).kind,'committed');
        assert.notEqual(reviewQueue(e.ctx(),e.p,e.story)!.find(x=>x.record.id===held.id)?.level,'routine');
    } finally {e.store.close();}
});

test('tracking distinguishes unreadable JSON from rejected fields without leaking either response',async()=>{
    for(const [bad,pattern] of [['private_marker',/readable JSON/],['{"ops":"private_marker"}',/expected fields/]] as const){
        const e=setup({narrate:{text:'The bell rings.'},extract:[{text:bad},NOTHING]});
        try {
            const result=await e.turn('I listen.');
            const step=e.p.direction.trace(e.story,result.attemptId)?.trace.steps.find(x=>x.role==='extract');
            assert.match(step?.why??'',pattern);
            assert.doesNotMatch(step?.why??'',/private_marker/);
            await e.work();
            assert.equal(e.unread(),0);
            const retry=e.models.calls.filter(c=>c.purpose==='extract').at(-1)!.messages[0]!.content;
            assert.match(retry,/Use an ops array/);
            assert.doesNotMatch(retry,/private_marker/);
        } finally { e.store.close(); }
    }
});

test('deciding an inherited extraction failure leaves the parent able to review it',async()=>{
    for(const manual of [true,false]){
        const e=setup({narrate:{text:'Robin nods.'},extract:(_req,n)=>n<3?{text:'invalid'}:NOTHING});
        try {
            const t=await e.turn('I nod.');
            await e.work();
            const parent=e.view().branch.id, flag=e.reviews().find(r=>r.finding.kind==='untracked')!;
            assert.ok(flag);
            assert.equal(forkStory(e.ctx(),e.p,e.story,{...e.cmd(),atSeq:e.state().seq,makeCurrent:true},e.publish).kind,'forked');
            assert.ok(e.reviews().some(x=>x.id===flag.id));
            if(manual) assert.equal(dismissReview(e.ctx(),e.p,e.story,flag.id,e.cmd(),e.publish).kind,'committed');
            else {
                assert.equal(askToRead(e.ctx(),e.p,e.story,t.reply.id).kind,'queued');
                await e.work();
            }
            assert.equal(e.unread(),0);
            assert.ok(!e.reviews().some(x=>x.id===flag.id));
            switchBranch(e.ctx(),e.p,e.story,parent,e.cmd(),e.publish);
            assert.equal(e.unread(),1);
            assert.ok(e.reviews().some(x=>x.id===flag.id));
        } finally {e.store.close();}
    }
});

test('scene and relationship retries constrain the response without replaying failed content',async()=>{
    const msg='We walk into the Gallery.';
    const e=setup({narrate:{text:'Robin laughs.'},extract:read({kind:'place.move',payload:{actor:sam,to:'Gallery'},quote:msg}),
        scene:[{text:'private_marker'},{text:JSON.stringify({people:[{who:robin,where:'Gallery'}],light:'',camera:''})}],
        relate:[{text:'{"changes":"private_marker"}'},{text:'{"changes":[],"traits":[]}'}]},{settings:{background:true}});
    try {
        await e.turn(msg);
        await e.work();
        for(const role of ['scene','relate']){
            const calls=e.models.calls.filter(c=>c.purpose===role);
            assert.equal(calls.length,2,role);
            assert.match(calls[1]!.messages[0]!.content,role==='scene'?/people array/:/arrays for changes/);
            assert.doesNotMatch(JSON.stringify(calls[1]),/private_marker/);
        }
        assert.equal(e.p.jobs.derivations(e.view().branch.id).filter(d=>d.kind==='scene').length,1);
    } finally {e.store.close();}
});
