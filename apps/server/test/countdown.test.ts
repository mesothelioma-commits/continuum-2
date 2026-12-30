import {test} from 'node:test';
import assert from 'node:assert/strict';
import {diagnostics,readTrace} from '@cn2/application';
import {undoEdits} from '@cn2/intelligence';
import {setup,op,wait,read,NOTHING} from './play.ts';

const plan=op('schedule.add',{title:'Studio rehearsal',at:'2026-03-02T15:50'});
test('a refused jump cannot change a spoken countdown or leave a false correction for the next prompt', async()=>{
    const draft='The rehearsal starts soon. A door clicks. She checks the time. "Twenty minutes."';
    const e=setup({narrate:{text:draft},extract:[read(wait(8,'A door clicks.'),{kind:'story.slip',payload:{said:'Twenty minutes',truth:'Forty-one minutes'},quote:'A door clicks.'}),NOTHING]});
    try {
        e.run(plan,op('story.slip',{said:'12 minutes',truth:'41 minutes'}));
        const t=await e.turn('I listen.');
        assert.equal(t.reply.text,draft.replace('Twenty','Forty-nine'));
        assert.equal(e.now().slice(11,16),'15:01');
        assert.ok(e.reviews().some(r=>r.finding.ops.some(o=>o.kind==='clock.advance')));
        const trace=readTrace(e.ctx(),e.p,e.story,t.attemptId)!.trace;
        assert.equal(undoEdits(t.reply.text,trace.edits),draft);
        assert.match(trace.edits[0]!.cite,/^schedule\/plan:/);
        assert.equal(trace.edits[0]!.clock?.verdict,'contradicted');
        const report=diagnostics(e.ctx(),e.p,e.story)!.report;
        assert.equal(report.runs[0]?.clockCorrections,1);
        assert.deepEqual(report.runs[0]?.steps.find(s=>s.role==='extract')?.clock,{planned:0,held:1,heldMinutes:8});
        assert.ok(!JSON.stringify(e.models.calls.find(c=>c.purpose==='narrate')).includes('41 minutes'));
        const last=e.p.history.events(e.view().branch.id).at(-1)!.body;
        assert.ok(last.type==='turn.committed' && !last.ops?.some(o=>o.kind==='story.slip'));
    } finally { e.store.close(); }
});

test('an explicit completed activity moves time once and countdowns use the correct beat',async()=>{
    const draft='10 minutes until rehearsal. They walked for seven minutes. "10 minutes until rehearsal."';
    const e=setup({narrate:{text:draft},extract:NOTHING});
    try {
        e.run(plan);
        const t=await e.turn('I head out.');
        assert.equal(t.reply.text,'49 minutes until rehearsal. They walked for seven minutes. "42 minutes until rehearsal."');
        assert.equal(e.now().slice(11,16),'15:08');
    } finally { e.store.close(); }
});

test('a plan, unrelated duration or ambiguous countdown cannot move time or change dialogue',async()=>{
    const draft='They might walk for nine minutes. "I need ten minutes. Five minutes until rehearsal."';
    const e=setup({narrate:{text:draft},extract:NOTHING});
    try {
        e.run(plan,op('schedule.add',{title:'Second rehearsal',at:'2026-03-02T15:40'}));
        assert.equal((await e.turn('I listen.')).reply.text,draft);
        assert.equal(e.now().slice(11,16),'15:01');
    } finally {e.store.close();}
});

test('delayed tracking flags the saved countdown without rewriting it',async()=>{
    const draft='Ten minutes until rehearsal.';
    const e=setup({narrate:{text:draft},extract:[{text:'bad'},NOTHING]});
    try {
        e.run(plan);
        await e.turn('I listen.');
        await e.work();
        assert.equal(e.view().messages.at(-1)?.text,draft);
        assert.ok(e.reviews().some(r=>r.finding.why.includes('Forty-nine minutes')));
    } finally { e.store.close(); }
});

test('a singular deadline matches a plural plan in a reply, with a held jump',async()=>{
    const draft='The lights blink. "Eight minutes till the train. That gives me five minutes to pack."';
    const e=setup({narrate:{text:draft},extract:[read(wait(2,'The lights blink.')),NOTHING]});
    try {
        e.run(op('schedule.add',{title:'Evening trains',at:'2026-03-02T15:30'}));
        const t=await e.turn('I open my bag.');
        assert.equal(t.reply.text,draft.replace('Eight minutes','Twenty-nine minutes'));
        assert.equal(e.now().slice(11,16),'15:01');
        assert.ok(e.reviews().some(r=>r.finding.ops.some(o=>o.kind==='clock.advance')));
        const trace=readTrace(e.ctx(),e.p,e.story,t.attemptId)!.trace;
        assert.equal(undoEdits(t.reply.text,trace.edits),draft);
    } finally {e.store.close();}
});

test('plural matching checks all upcoming plans before choosing a deadline',async()=>{
    const draft='"Eight minutes until the trains."';
    const e=setup({narrate:{text:draft},extract:NOTHING});
    try {
        e.run(op('schedule.add',{title:'Local train',at:'2026-03-02T15:16'}));
        assert.equal((await e.turn('I listen.')).reply.text,'"Fifteen minutes until the trains."');
        e.run(op('schedule.add',{title:'Express trains',at:'2026-03-02T15:32'}));
        assert.equal((await e.turn('I check the timetable.')).reply.text,draft);
    } finally {e.store.close();}
});

test('a missing elapsed beat survives other tracked actions and precedes the new location',async()=>{
    const move={kind:'place.move',payload:{actor:'Robin Vale',to:'Gallery'},quote:'Robin walks into the Gallery.'};
    const e=setup({narrate:{text:'Three minutes later, the doors open. '+move.quote},extract:read(move)});
    try {
        await e.turn('I watch.');
        assert.equal(e.now().slice(11,16),'15:04');
        const last=e.p.history.events(e.view().branch.id).at(-1)!.body;
        assert.ok(last.type==='turn.committed');
        assert.deepEqual(last.ops?.slice(0,2).map(o=>o.kind),['clock.advance','place.move']);
    } finally {e.store.close();}
});

test('an explicit wait cannot override a disputed duration or become a second advance',async()=>{
    const draft='Three minutes later, the doors open.';
    for (const n of [3,8]) {
        const e=setup({narrate:{text:draft},extract:read(wait(n,draft))});
        try {
            await e.turn('I watch.');
            assert.equal(e.now().slice(11,16),n===3?'15:04':'15:01');
        } finally {e.store.close();}
    }
});

test('only an unexpected fused word spends the one regeneration before review',async()=>{
    for (const [draft,flag] of [['The flag turns\u7eff green.',true],['The flag reads "\u7eff".',false],['The sign reads \u7eff.',false]] as const) {
        const e=setup({narrate:{text:draft},extract:NOTHING});
        try {
            const t=await e.turn('I look up.');
            assert.equal(t.reply.text,draft);
            assert.equal(e.reviews().some(r=>r.finding.why.includes('language switch')),flag);
            assert.equal(e.models.calls.filter(c=>c.purpose==='narrate').length,flag ? 2 : 1);
        } finally {e.store.close();}
    }
});

test('mixed-script dialogue reaches review with the exact fused word', async () => {
    const draft = '"There was a sudden突然 change."';
    const e = setup({narrate:{text:draft},extract:NOTHING});
    try {
        const t = await e.turn('I listen.');
        assert.equal(t.reply.text, draft);
        assert.deepEqual(e.reviews().filter(r=>r.finding.why.includes('language switch')).map(r=>r.finding.quote), ['sudden突然']);
        assert.equal(e.models.calls.filter(c=>c.purpose==='narrate').length, 2);
    } finally { e.store.close(); }
});

test('isolated dialogue words go to review without changing speech or learning a switch from generated replies',async()=>{
    const draft = '"Good morning, друг."';
    const e = setup({narrate:{text:draft},extract:NOTHING});
    try {
        for (const player of ['I wave.', 'I smile.', 'I ask for a greeting in Russian.']) {
            const t = await e.turn(player);
            assert.equal(t.reply.text,draft);
        }
        const reviews = e.reviews().filter(r=>r.finding.why.includes('language switch'));
        assert.deepEqual(reviews.map(r=>r.finding.quote),['друг','друг']);
        const calls = e.models.calls.filter(c=>c.purpose==='narrate');
        assert.equal(calls.length,5);
        assert.match(calls[0]!.messages[0]!.content,/narration and dialogue, including nicknames/);
    } finally { e.store.close(); }
});

test('only the clean replacement is tracked and committed', async () => {
    const clean = '"Expect a long delay."';
    const e = setup({narrate:[{text:'"Expect a long漫长 delay."'}, {text:clean}],extract:NOTHING});
    try {
        const t = await e.turn('I wait.');
        assert.equal(t.reply.text,clean);
        const calls = e.models.calls.filter(c=>c.purpose==='narrate');
        assert.equal(calls.length,2);
        assert.equal(calls[1]!.singleAttempt,true);
        assert.match(calls[1]!.messages[0]!.content,/Write the reply afresh/);
        assert.deepEqual(calls[1]!.messages.at(-1),calls[0]!.messages.at(-1));
        const reads = e.models.calls.filter(c=>c.purpose==='extract');
        assert.equal(reads.length,1);
        assert.doesNotMatch(JSON.stringify(reads),/漫长/);
        assert.ok(!e.reviews().some(r=>r.finding.why.includes('language switch')));
    } finally { e.store.close(); }
});

test('a prior generated insertion does not establish a player language preference',async()=>{
    const e=setup({narrate:{text:'The sky turns\u84dd blue.'},extract:NOTHING});
    try {
        await e.turn('I look up.');
        await e.turn('I look again.');
        assert.equal(e.reviews().filter(r=>r.finding.why.includes('language switch')).length,2);
        await e.turn('I read the word \u84dd.');
        assert.equal(e.reviews().filter(r=>r.finding.why.includes('language switch')).length,2);
    } finally {e.store.close();}
});

for (const deferred of [false,true]) test('a held display does not freeze a separate elapsed beat'+(deferred?' on retry':''),async()=>{
    const display='The clock reads 15:02.', jump='Two minutes later, the gate opens.';
    const good=read(wait(1,display),wait(2,jump));
    const e=setup({narrate:{text:display+' '+jump},extract:deferred?[{text:'invalid'},good]:good});
    try {
        await e.turn('I watch.');
        if (deferred) await e.work();
        assert.equal(e.now().slice(11,16),'15:03');
        const held=e.reviews().flatMap(r=>r.finding.ops.filter(o=>o.kind==='clock.advance'));
        assert.deepEqual(held.map(o=>o.payload),[{minutes:1}]);
    } finally {e.store.close();}
});

test('an uncertain elapsed action still blocks a conflicting sequence',async()=>{
    const disputed='They waited for five minutes.', jump='Two minutes later, the gate opens.';
    const e=setup({narrate:{text:disputed+' '+jump},extract:read(wait(1,disputed),wait(2,jump))});
    try {
        await e.turn('I watch.');
        assert.equal(e.now().slice(11,16),'15:01');
    } finally {e.store.close();}
});
