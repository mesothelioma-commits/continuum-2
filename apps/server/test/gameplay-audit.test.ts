import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readTrace } from '@cn2/application';
import { setup, op, wait, read, NOTHING } from './play.ts';

test('private drafts stay out of tokens, retries and stopped attempts', async () => {
    const secret = 'The crimson ferry carries stolen emeralds.';
    for (const finish of ['stop','length'] as const) {
        const e = setup({ narrate: [{text:secret,finish},{text:'Robin nods.'}], extract:NOTHING });
        try {
            e.run(op('knowledge.add',{text:secret,knownBy:['Robin Vale']}));
            const t = await e.turn('I look around.');
            assert.equal(t.outcome, finish === 'stop' ? 'committed' : 'discarded');
            assert.ok(!e.sent.some(x => x.type === 'token'));
            assert.ok(!JSON.stringify(e.sent).includes('emeralds'));
            if (finish === 'stop') assert.equal(t.reply.text,'Robin nods.');
        } finally { e.store.close(); }
    }
});

test('a payment with reordered keys is one debit, unrelated quotes never transfer property', async () => {
    const quote = 'Sam pays $4 for the ride.';
    const pay = {kind:'money.pay',payload:{account:'Wallet',cents:-400,memo:'Ride'},quote};
    const e = setup({narrate:[{text:quote},{text:'Robin smiles.'}],extract:[
        read(pay,{...pay,payload:{memo:'Ride',cents:-400,account:'Wallet',income:false}}),
        read({...pay,quote:'Robin smiles.'},{kind:'item.give',payload:{item:'blue mug',to:'Sam Reed'},quote:'Robin smiles.'})
    ]});
    try {
        e.run(op('money.account',{name:'Wallet',owner:'Sam Reed',cents:1000}));
        const balance = () => Object.values((e.state().world['money'] as {accounts:Record<string,{cents:number}>}).accounts)[0]!.cents;
        await e.turn('I get in.');
        assert.equal(balance(),600);
        await e.turn('I wave.');
        assert.equal(balance(),600);
        assert.equal(e.holder(),'Robin Vale');
        assert.equal(e.reviews().length,2);
    } finally { e.store.close(); }
});

test('two elapsed beats, conflicting claims, display echoes, speculation and absolute reply budget', async () => {
    const a = 'They wait five minutes.', b = 'They walk for five minutes.', display = 'The phone displays 15:21.';
    const e = setup({narrate:[{text:a+' '+b},{text:a},{text:display},{text:'"We could wait five minutes," says Robin.'},{text:a+' They wait until 15:25.'}],
        extract:[read(wait(5,a),wait(5,b)),read(wait(5,a),wait(6,a)),read(wait(10,display)),read(wait(5,'wait five minutes')),
            read(wait(5,a),{kind:'clock.set',payload:{at:'15:25'},quote:'They wait until 15:25.'})]}, {settings:{maxAdvanceMinutes:10}});
    try {
        for (const input of ['I sit.','I nod.',display,'I listen.','I look up.']) {
            await e.turn(input);
            assert.equal(e.now().slice(11,16),'15:11');
        }
        assert.ok(e.reviews().length>=5);
    } finally { e.store.close(); }
});

test('paused time cannot drive an edit, lost evidence after a repair requires review', async () => {
    const quote='They wait ten minutes.', text=quote+' The phone reads 15:01.';
    const e=setup({narrate:{text},extract:[read(wait(10,quote)),read(wait(10,quote)),NOTHING]});
    try {
        e.run(op('clock.pause',{paused:true}));
        assert.equal((await e.turn('I look up.')).reply.text,text);
        e.run(op('clock.pause',{paused:false}));
        const t=await e.turn('I look around.');
        assert.equal(e.now().slice(11,16),'15:11');
        assert.ok(e.reviews().some(r=>r.finding.why.includes('wording correction')));
        assert.equal(readTrace(e.ctx(),e.p,e.story,t.attemptId)!.trace.edits[0]?.clock?.verdict,'contradicted');
    } finally { e.store.close(); }
});

test('idle expiry removes discarded text and trace but leaves a terminal receipt', async () => {
    const e=setup({narrate:{text:'Unfinished scene',finish:'length'}});
    try {
        const t=await e.turn('Private input.');
        const db=new DatabaseSync(e.file,{readOnly:true});
        try {
            const inspect=()=>JSON.stringify([db.prepare('SELECT text,player_text FROM attempts WHERE id=?').get(t.attemptId),
                db.prepare('SELECT data FROM story_events WHERE attempt_id=?').all(t.attemptId)]);
            e.clock.advance(29*86400000); e.store.expireDrafts(e.clock.now());
            assert.match(inspect(),/Unfinished scene/);
            e.clock.advance(2*86400000); e.store.expireDrafts(e.clock.now());
            assert.doesNotMatch(inspect(),/Private input|Unfinished scene/);
            assert.equal(db.prepare('SELECT status FROM attempts WHERE id=?').get(t.attemptId)?.['status'],'discarded');
            assert.ok(!readTrace(e.ctx(),e.p,e.story,t.attemptId));
        } finally { db.close(); }
    } finally { e.store.close(); }
});

test('ordered retries flag stale readings without rewriting the saved reply', async () => {
    const quote = 'They wait an hour.', display = 'The phone reads 15:01.';
    const e = setup({narrate:[{text:quote},{text:display}],extract:[{text:'malformed'},read(wait(60,quote)),NOTHING]});
    try {
        await e.turn('I sit down.');
        await e.turn('I check the time.');
        await e.work();
        assert.equal(e.now().slice(11,16),'16:01');
        assert.equal(e.view().messages.at(-1)?.text,display);
        assert.ok(e.reviews().some(r=>r.finding.why.includes('16:01')));
    } finally { e.store.close(); }
});
