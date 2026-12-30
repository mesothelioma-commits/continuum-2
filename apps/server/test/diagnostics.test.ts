import test from 'node:test';
import assert from 'node:assert/strict';
import { diagnostics, dismissReview, type ReviewRecord } from '@cn2/application';
import { callError } from '@cn2/intelligence';
import { DiagnosticReport } from '@cn2/contracts';
import { setup, id, read, BLAIR, NOTHING } from './play.ts';

test('a held operation links to its run and validation code and keeps its decision after dismissal', async () => {
    const quote='Robin hands Sam the red cup';
    const e=setup({narrate:{text:quote+'.'},extract:read({kind:'item.give',payload:{item:'red cup',to:'Sam Reed'},quote})});
    try {
        const turn=await e.turn('I hold out my hand.');
        const get=()=>diagnostics(e.ctx(),e.p,e.story)!;
        const before=e.view().head;
        const item=e.reviews()[0]!;
        assert.equal(diagnostics(e.ctx(BLAIR),e.p,e.story),null);
        assert.equal(diagnostics(e.ctx(),e.p,id()),null);
        assert.equal(diagnostics(e.ctx(),e.p,e.story,-1),null);
        const {report}=get(), flag=report.flags[0]!;
        assert.equal(flag.status,'open');
        assert.equal(flag.cause,'validation');
        assert.ok(flag.code);
        assert.deepEqual(flag.operations,['item.give']);
        assert.ok(report.runs.find(r=>r.ref===flag.run)?.steps.some(s=>s.role==='extract'));
        assert.equal(e.view().head,before);
        assert.equal(dismissReview(e.ctx(),e.p,e.story,item.id,e.cmd(),e.publish).kind,'committed');
        const closed=get().report;
        assert.equal(closed.flags[0]?.status,'dismissed');
        assert.ok(closed.flags[0]?.closed);
        assert.equal(closed.totals.dismissed,1);
        assert.equal(e.reviews().length,0);
        for (const word of [turn.attemptId,item.id,e.story,'red cup','Sam Reed','Robin','hold out']) assert.ok(!JSON.stringify(closed).includes(word));
    } finally { e.store.close(); }
});

test('diagnostics group repeated issues, redact free text, page history and tolerate expired traces', () => {
    const e=setup({});
    try {
        const secret='private-synthetic-marker';
        const at=e.ctx().now.toISOString();
        const rows=Array.from({length:27},(_,i):ReviewRecord=>({
            id:id(),storyId:e.story,branchId:e.view().branch.id,occurrence:null,revision:null,
            source:secret,status:i===0?'settled':'open',createdAt:at,closedAt:null,
            finding:{kind:'held',validationCode:secret,quote:secret,why:secret,ops:[{kind:secret,payload:{secret},schema:1},{kind:'resident.walkIn',payload:{secret},schema:1}],cites:[secret]},
        }));
        e.p.direction.record(rows,{key:id(),storyId:e.story,createdAt:at,trace:{
            notes:[secret],manifest:null,edits:[{cite:'now/time',before:secret,after:secret,start:0,end:1}],
            steps:[{role:'extract',ok:false,why:'timeout '+secret,dropped:['same change twice '+secret],receipt:{
                id:id(),model:secret,finish:'error',totalMs:31000,usage:{input:10,output:5,cached:null,measured:true},costMicros:null,
            }}],
        }});
        const a=diagnostics(e.ctx(),e.p,e.story,0,secret)!, b=diagnostics(e.ctx(),e.p,e.story,1)!;
        assert.deepEqual(a.report.flags[0]?.operations,['other','resident.walkIn']);
        assert.equal(a.report.more,true);
        assert.equal(a.report.flags.length,25);
        assert.equal(b.report.flags.length,2);
        assert.equal(b.report.more,false);
        assert.equal(b.report.totals.settled,1);
        assert.ok(a.report.flags.every(f=>f.run===null));
        assert.ok(!JSON.stringify(a.report).includes(secret));
        assert.equal(a.report.patterns.find(x=>x.cause==='held')?.count,25);
        for (const tag of ['clock-repair','duplicate','timeout','slow']) assert.ok(a.report.patterns.some(x=>x.cause===tag),tag);
        assert.equal(DiagnosticReport.safeParse({...a.report,extra:secret}).success,false);
    } finally {e.store.close();}
});

test('automatic clock repair is visible even when nothing went to review',async()=>{
    const e=setup({narrate:{text:'The phone reads 18:00.'},extract:NOTHING,review:{text:'{"claims":[]}'}});
    try {
        await e.turn('I check the time.');
        const r=diagnostics(e.ctx(),e.p,e.story)!.report;
        assert.ok(r.runs.some(x=>x.clockCorrections===1));
        assert.ok(!JSON.stringify(r).includes('18:00'));
    } finally {e.store.close();}
});

test('stopped turns link to the recorded provider failure without exposing the error message',async()=>{
    const e=setup({narrate:{error:callError('limit',{message:'Private provider detail'})},extract:NOTHING});
    try {
        await e.turn('No real request.');
        const r=diagnostics(e.ctx(),e.p,e.story)!.report;
        const task=r.tasks.find(t=>t.state==='discarded');
        assert.ok(task?.run);
        assert.equal(task.cause,'capacity');
        assert.ok(r.runs.find(t=>t.ref===task.run)?.steps.some(s=>s.failure==='limit'));
        assert.ok(!JSON.stringify(r).includes('Private provider detail'));
    } finally { e.store.close(); }
});

test('owner report keeps the original tracking failure and the later decision',async()=>{
    const e=setup({narrate:{text:'They wait.'},extract:{error:callError('bad-request',{retryable:false})}});
    try {
        await e.turn('We wait.');
        await e.work();
        const r=diagnostics(e.ctx(),e.p,e.story)!.report;
        assert.ok(r.flags.some(f=>f.kind==='untracked'));
        assert.ok(r.runs.some(t=>t.steps.some(s=>s.role==='extract'&&!s.ok)));
        const item=e.reviews()[0]!;
        assert.equal(dismissReview(e.ctx(),e.p,e.story,item.id,e.cmd(),e.publish).kind,'committed');
        assert.equal(diagnostics(e.ctx(),e.p,e.story)!.report.flags[0]?.status,'dismissed');
    } finally {e.store.close();}
});

test('an expired worker lease shows an uncertain outcome without exposing the job payload',async()=>{
    const e=setup({narrate:{text:'They wait.'},extract:NOTHING});
    try {
        await e.turn('I wait.');
        const job=e.p.jobs.claim('worker',e.clock.now(),100,['turn-note']);
        assert.ok(job);
        e.clock.advance(500);
        e.p.jobs.expire(e.clock.now(),[]);
        const report=diagnostics(e.ctx(),e.p,e.story)!.report;
        assert.ok(report.tasks.some(t=>t.system==='turn-note' && t.cause==='unknown-result'));
        assert.ok(!JSON.stringify(report).includes(job.job.workKey));
    } finally {e.store.close();}
});
