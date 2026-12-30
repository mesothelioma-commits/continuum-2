import test from 'node:test';
import assert from 'node:assert/strict';
import { readPages, readTrace } from '@cn2/application';
import { ALEX, setup, op, read, wait, NOTHING } from './play.ts';
import { DatabaseSync } from 'node:sqlite';

const review = { text: '{"claims":[]}' };
test('AUD-01 private first drafts never enter solo events or stopped drafts', async () => {
    const secret = 'The boat was sold to settle a gambling debt';
    for (const mode of ['rewrite', 'repeat', 'length']) {
        const e = setup({ narrate: [{text: secret, ...(mode === 'length' ? { finish: 'length' as const } : {})},
            { text: mode === 'repeat' ? secret : 'Robin nods.' }], extract: NOTHING });
        try {
            e.run(op('knowledge.add', { text: secret, knownBy: ['Robin Vale'] }));
            const t = await e.turn('I wave.');
            assert.equal(e.sent.some(s => s.type === 'token'), false);
            assert.equal(t.outcome, mode === 'rewrite' ? 'committed' : 'discarded');
            assert.equal(e.p.turns.status(e.story, ALEX, t.commandId)!.text, mode === 'rewrite' ? 'Robin nods.' : '');
        } finally { e.store.close(); }
    }
});

test('AUD-09 same payment with reordered fields debits once', async () => {
    const text = 'Sam pays four dollars for a ride.';
    const payment = { kind:'money.pay', quote:text, payload:{account:'Checking', cents:-400, memo:'ride'} };
    const e = setup({ narrate:{text}, extract:read(payment, {...payment, payload:{memo:'ride', cents:-400, account:'Checking'}}), review });
    try {
        e.run(op('money.account',{name:'Checking',owner:'Sam Reed',cents:1000}));
        await e.turn('I look around.');
        const a = readPages(e.ctx(),e.p,e.story)!.bank!.accounts[0]!;
        assert.deepEqual([a.cents,a.lines.length],[600,1]);
    } finally { e.store.close(); }
});

test('AUD-02 a smile neither hands over the mug nor pays for a ride', async () => {
    const quote = 'Robin smiles.';
    const e = setup({ narrate:{text:quote}, extract:read(
        {kind:'item.give',payload:{item:'blue mug',to:'Sam Reed'},quote},
        {kind:'money.pay',payload:{account:'Checking',cents:-400,memo:'ride'},quote}), review });
    try {
        e.run(op('money.account',{name:'Checking',owner:'Sam Reed',cents:1000}));
        await e.turn('I look around.');
        assert.equal(e.holder(),'Robin Vale');
        assert.equal(readPages(e.ctx(),e.p,e.story)!.bank!.accounts[0]!.cents,1000);
        assert.equal(e.reviews().length,2);
    } finally { e.store.close(); }
});

test('AUD-03 displays, player echoes and quoted suggestions cannot establish elapsed time', async () => {
    for (const [text,quote] of [['The phone displays 15:21.','The phone displays 15:21.'],
        ['The watch reads 15:21.','The watch reads 15:21.'],['"We could wait ten minutes," says Robin.','wait ten minutes']] as const) {
        const e = setup({narrate:{text},extract:read(wait(20,quote))},{settings:{review:false}});
        try {
            await e.turn(text);
            assert.equal(e.now().slice(11,16),'15:01');
            assert.equal(e.reviews().length,1);
        } finally { e.store.close(); }
    }
});

test('AUD-04 equal durations on separate beats survive, competing estimates on one beat wait', async () => {
    const a = 'They wait five minutes.', b = 'They walk for five minutes.';
    for (const conflict of [false,true]) {
        const e = setup({narrate:{text:a+' '+b},extract:read(wait(5,a),conflict ? wait(6,a) : wait(5,b)),review});
        try {
            await e.turn('Go on.');
            assert.equal(e.now().slice(11,16),conflict ? '15:01':'15:11');
            assert.equal(e.reviews().length,conflict ? 2:0);
        } finally { e.store.close(); }
    }
});

test('AUD-05 aggregate limits cover mixed absolute and relative moves and display-only sets', async () => {
    const a='They wait six minutes.', b='They walk for seven minutes.';
    for (const ops of [[wait(6,a),wait(7,b)],[wait(6,a),{kind:'clock.set',payload:{at:'15:14'},quote:b}],
        [{kind:'clock.set',payload:{at:'16:01'},quote:'The watch reads 16:01.'}]]) {
        const e=setup({narrate:{text:a+' '+b+' The watch reads 16:01.'},extract:read(...ops)},{settings:{maxAdvanceMinutes:10,review:false}});
        try {
            await e.turn('Go on.');
            assert.equal(e.now().slice(11,16),'15:01');
            assert.ok(e.reviews().length);
        } finally { e.store.close(); }
    }
});

test('AUD-06 neither rejected nor unlocated advances justify an edit', async () => {
    for (const paused of [true,false]) {
        const text=paused?'They walk ten minutes. The phone reads 15:01.':'The phone reads 15:01. They walk ten minutes.';
        const e=setup({narrate:{text},extract:read(wait(10,paused?'They walk ten minutes.':'I walk ten minutes.')),review});
        try {
            if(paused)e.run(op('clock.pause',{paused:true}));
            const t=await e.turn('I walk ten minutes.');
            assert.equal(t.reply.text,text);
            assert.equal(e.now().slice(11,16),paused?'15:01':'15:11');
        } finally { e.store.close(); }
    }
});

test('AUD-06 consistent and unknown spans are protected from automatic clock edits', async () => {
    for (const verdict of ['consistent','unknown']) {
        const text='The watch reads 15:22.';
        const e=setup({narrate:{text},extract:NOTHING,review:{text:JSON.stringify({claims:[{quote:'15:22',verdict,cite:'now/time',replace:'15:01'}]})}});
        try { assert.equal((await e.turn('I look.')).reply.text,text); }
        finally { e.store.close(); }
    }
});

test('AUD-07 a display-only edit preserves unchanged elapsed evidence across an empty reread', async () => {
    const q='They wait ten minutes.';
    const e=setup({narrate:{text:q+' The watch reads 15:01.'},extract:[read(wait(10,q)),NOTHING],review});
    try {
        const t=await e.turn('I look.');
        assert.equal(t.reply.text,q+' The watch reads 15:11.');
        assert.equal(e.now().slice(11,16),'15:11');
        const edit=readTrace(e.ctx(),e.p,e.story,t.attemptId)!.trace.edits[0]!;
        assert.equal(edit.clock?.verdict,'contradicted');
        assert.equal(edit.clock?.at.slice(0,19),'2026-03-02T15:11:00');
        assert.ok(edit.clock?.audience && edit.clock.revision);
    } finally { e.store.close(); }
});

test('AUD-08 delayed tracking flags stale device text without silently rewriting history', async () => {
    const q='They wait an hour.';
    const e=setup({narrate:[{text:q},{text:'The phone reads 15:01.'}],extract:[{text:'invalid JSON'},read(wait(60,q)),NOTHING],review});
    try {
        await e.turn('First.');
        await e.turn('Second.');
        assert.match(e.models.calls.filter(c=>c.purpose==='narrate')[1]!.messages[0]!.content,/Do not assert current clock readings/);
        await e.work();
        assert.equal(e.now().slice(11,16),'16:01');
        assert.ok(e.reviews().some(r=>r.finding.kind==='conflict' && r.finding.why.includes('16:01')));
        assert.equal(e.view().messages.at(-1)!.text,'The phone reads 15:01.');
    } finally { e.store.close(); }
});

test('AUD-10 idle expiry removes discarded content and events, preserving receipts and committed lines', async () => {
    const e=setup({narrate:[{text:'Robin nods.'},{text:'A fragment',finish:'length'}],extract:NOTHING});
    try {
        await e.turn('Keep this.');
        const t=await e.turn('Expire this.');
        const status=()=>e.p.turns.status(e.story,ALEX,t.commandId)!;
        e.clock.advance(29*86400000);
        e.store.expireDrafts(e.clock.now());
        assert.equal(status().text,'A fragment');
        e.clock.advance(2*86400000);
        e.store.expireDrafts(e.clock.now());
        assert.deepEqual([status().status,status().playerText,status().text],['discarded','','']);
        assert.equal(e.view().messages.at(-1)!.text,'Robin nods.');
        assert.ok(!readTrace(e.ctx(),e.p,e.story,t.attemptId));
        const db=new DatabaseSync(e.file,{readOnly:true});
        try { assert.doesNotMatch(JSON.stringify(db.prepare('SELECT data FROM story_events WHERE attempt_id=?').all(t.attemptId)),/A fragment|Expire this/); }
        finally { db.close(); }
    } finally { e.store.close(); }
});
