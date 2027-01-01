// P15.2. Exercise the native tracking queue across real SQLite reopenings.
// No legacy server, provider or imported story is involved.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { askToRead, deleteLine, keepDraft, directorHandlers, handlers, openReviews, stateAt, workOnce } from '@cn2/application';
import { openStore, portsOf } from '@cn2/persistence';
import { type Scripted } from '@cn2/intelligence';
import { id, nowOf, NOTHING, read, setup, wait, type Op } from './play.ts';

type Game = ReturnType<typeof setup>;
const text = 'They wait an hour.';
const broken = { text:'invalid JSON' };
const hour = read(wait(60,text));
const badCup: Op = { kind:'item.give',payload:{ item:'missing cup',to:'Sam Reed' },quote:text };

function reopen(e: Game) {
    const store = openStore(e.file);
    const p = portsOf(store,{ next:id },e.clock);
    const branch = p.history.currentBranch(e.story).id;
    const tick = () => workOnce(p,'reopened',{ leaseMs:60_000,handlers:{ ...handlers,...directorHandlers(e.writer,e.publish) } });
    return { store,p,tick,branch };
}

function cold(e: Game) {
    const { store,p,branch } = reopen(e);
    try {
        const s = stateAt(p,branch);
        assert.deepEqual(s,e.state());
        assert.deepEqual(openReviews(e.ctx(),p,e.story),e.reviews());
        return nowOf(s.world).slice(11,16);
    } finally { store.close(); }
}

async function through(e: Game, count: number) {
    // One worker invocation per connection. A failure cannot depend on process memory.
    for (let i=0;e.models.count('extract') < count && i<500;i++) {
        e.clock.advance(60_000);
        const {store,tick} = reopen(e);
        try { await tick(); } finally { store.close(); }
    }
    assert.equal(e.models.count('extract'),count);
}

test('P15.2 ST-301 ST-403 ST-405 ST-502 each occurrence gets three tries across restarts', async () => {
    for (const attempts of [0,1,2,3]) {
        let fail = attempts !== 0;
        const e = setup({ narrate:{ text },extract:(_r,n) => fail ? broken : n===0 ? NOTHING : hour });
        try {
            const first = (await e.turn('Wait.')).reply;
            await through(e,Math.max(1,attempts));
            assert.equal(deleteLine(e.ctx(),e.p,e.story,first.id,e.cmd(),e.publish).kind,'committed');
            fail = true;
            const second = (await e.turn('Wait.')).reply;
            assert.notEqual(first.id,second.id);
            const limit = Math.max(1,attempts)+3;
            await through(e,limit);
            await e.work();
            assert.equal(e.models.count('extract'),limit);
            assert.deepEqual(e.reviews().map(x => x.occurrence),[second.id]);
            cold(e);
            e.edit(second.id,text+' Again.');
            await through(e,limit+3);
            await e.work();
            assert.equal(e.models.count('extract'),limit+3);
            fail = false;
            assert.equal(askToRead(e.ctx(),e.p,e.story,second.id).kind,'queued');
            await through(e,limit+4);
            assert.equal(cold(e),'16:01');
            assert.equal(e.unread(),0);
        } finally { e.store.close(); }
    }
});

test('P15.2 LLM-501 stale successes, truncations, partial refusals and malformed results leave the durable queue alone', async () => {
    const cases: Scripted[] = [hour,{ ...hour,finish:'length' },read(wait(5,'They wait'),badCup),broken];
    for (const result of cases) {
        const begun = Promise.withResolvers<void>(), release = Promise.withResolvers<void>();
        const e = setup({ narrate:{ text },extract:(_r,n) => {
            if (!n) return read(badCup);
            if (n===1) return hour;
            if (n===2) { begun.resolve(); return { ...result,after:release.promise }; }
            return NOTHING;
        } });
        try {
            await e.turn('Hold.');
            const reply = (await e.turn('Wait.')).reply;
            const player = e.view().messages.at(-2)!;
            const before = e.p.direction.reviews(e.story,null);
            assert.equal(before.length,1);
            assert.equal(askToRead(e.ctx(),e.p,e.story,reply.id).kind,'queued');
            const { store,tick } = reopen(e);
            const working = (async () => {
                try {
                    // Only this read. The replacement must still be waiting when the old result returns.
                    while (e.models.count('extract')<3) assert.notEqual(await tick(),'idle');
                } finally { store.close(); }
            })();
            await begun.promise;
            e.edit(player.id,'A different request.');
            release.resolve();
            await working;
            assert.deepEqual(e.p.direction.reviews(e.story,null),before);
            assert.deepEqual(e.reviews(),before);
            assert.equal(cold(e),'16:01');
            await e.work();
            assert.equal(cold(e),'16:01','the player edit did not remove the narrated wait');
            assert.ok(e.reviews().some(r=>r.occurrence===reply.id&&r.finding.kind==='untracked'));
            e.edit(reply.id,'They look around.');
            await e.work();
            assert.equal(cold(e),'15:01');
        } finally { release.resolve(); e.store.close(); }
    }
});

test('P15.2 LLM-301 LLM-401 partial and full refusal preserve earlier and later changes on reopen', async () => {
    for (const rejected of [read(badCup),read({ ...badCup,payload:{ item:'',to:'' } }),
        read({ ...badCup,payload:{ item:123 } }),read(wait(5,'They wait'),badCup),read(wait(5,'They wait'),{ ...badCup,kind:'unknown.command' }),
        read(wait(5,'They wait'),{ ...badCup,quote:'missing quote' }),read({ ...badCup,kind:'' }),read({ ...badCup,kind:'unknown.command' })]) {
        let result: Scripted = hour;
        const e = setup({ narrate:{ text },extract:() => result });
        try {
            const first = await e.turn('Start.');
            result = read(wait(10,'They wait'));
            await e.turn('Continue.');
            assert.equal(cold(e),'16:11');
            result = rejected;
            e.edit(first.reply.id,text+' In silence.');
            await e.work();
            assert.equal(cold(e),'16:11',rejected.text);
            assert.ok(e.reviews().length);
            if (rejected.text.includes('clock.advance')) {
                const held = e.reviews().find(x => x.finding.kind==='held');
                assert.equal(held?.finding.ops[0]?.kind,'clock.advance');
                assert.equal(askToRead(e.ctx(),e.p,e.story,first.reply.id).kind,'queued');
                await e.work();
                assert.equal(e.reviews().filter(x => x.finding.kind==='held').length,1);
            }
            result = { text:'{"ops":[]}' };
            e.edit(first.reply.id,'They stand still.');
            await e.work();
            assert.equal(cold(e),'16:11','an implicit empty read cannot retract the hour');
            assert.ok(e.reviews().some(r=>r.finding.kind==='untracked'));
            result=NOTHING;
            assert.equal(askToRead(e.ctx(),e.p,e.story,first.reply.id).kind,'queued');
            await e.work();
            assert.equal(cold(e),'15:11');
            assert.deepEqual(e.reviews(),[]);
        } finally { e.store.close(); }
    }
});

test('P15.2 LLM-302 every change at 59, 60 and 61 is accounted for on fresh reads and re-reads', async () => {
    for (const count of [59,60,61]) for (const edited of [false,true]) {
        const items = Array.from({ length:count },(_,i):Op => ({ kind:'item.create',
            payload:{ name:'piece '+i,holder:{ kind:'carried',ref:'Sam Reed' },owner:'Sam Reed' },quote:'a bag of pieces' }));
        const e = setup({ narrate:{ text:'Robin empties a bag of pieces.' },extract:edited ? [NOTHING,read(...items)] : read(...items) });
        try {
            const t = await e.turn('Wait.');
            if (edited) e.edit(t.reply.id,'Robin pours out a bag of pieces.');
            await e.work();
            const names = Object.values((e.state().world['item'] as { items:Record<string,{ name:string }> }).items).map(x => x.name);
            assert.deepEqual(names.filter(x => x.startsWith('piece ')).sort(),items.map((_,i) => 'piece '+i).sort());
            assert.deepEqual(e.reviews(),[]);
            cold(e);
        } finally { e.store.close(); }
    }
});

test('P15.2 ST-602 99, 100, 101 and 105 failed replies keep their own three attempts after reload', async () => {
    const hits = new Map<string,number>();
    const e = setup({
        narrate:(_req,n) => ({ text:'Recorded reply '+n+'.' }),
        extract:req => {
            const key = /<reply>\s*Recorded reply (\d+)\./.exec(req.messages.at(-1)!.content)?.[1];
            assert.ok(key);
            hits.set(key,(hits.get(key) ?? 0)+1);
            return broken;
        }
    });
    try {
        for (let i=1;i<=105;i++) {
            await e.turn('Continue.');
            await e.work();
            if (![99,100,101,105].includes(i)) continue;
            const {store,tick,p,branch} = reopen(e);
            try {
                assert.equal(p.direction.reviews(e.story,'open').length,i);
                assert.equal(e.unread(),i);
                for (let j=0;j<10;j++) {
                    e.clock.advance(60_000);
                    assert.equal(await tick(),'idle');
                }
                assert.equal(p.history.branch(branch)?.head,e.state().seq);
                assert.equal(hits.size,i);
                assert.ok([...hits.values()].every(x => x===3));
                assert.equal(e.models.count('extract'),i*3);
            } finally { store.close(); }
        }
    } finally { e.store.close(); }
});

const hand = (to:string, quote:string) => read({ kind:'item.give',payload:{ item:'blue mug',to },quote });
const exchange = (n:number) => (n%2 ? 'Sam hands Robin' : 'Robin hands Sam')+' the blue mug ('+n+').';

test('P15.2 ST-302 ST-402 ST-501 dependent exchanges resume in order across page breaks and failures', async () => {
    for (const [count,failures] of [[3,0],[3,1],[3,2],[19,1],[20,1],[21,2],[41,1]] as const) {
        const seen: number[] = [];
        const e = setup({ narrate:(_r,n) => ({ text:n ? exchange(n-1) : 'A quiet start.' }),extract:(req,n) => {
            if (n===0) return NOTHING;
            if (n<=failures) return broken;
            const i = Number(/blue mug \((\d+)\)/.exec(req.messages.at(-1)!.content)?.[1]);
            seen.push(i);
            return hand(i%2 ? 'Robin Vale' : 'Sam Reed',exchange(i));
        } });
        try {
            await e.turn('Start.');
            for (let i=0;i<count;i++) await e.turn('Continue.');
            if (failures) {
                assert.deepEqual(seen,[]);
                assert.equal(e.unread(),count);
                if (failures===2) await through(e,3);
                await through(e,1+failures+Math.ceil(count/2));
                cold(e);
                await through(e,1+failures+count);
            }
            await e.work();
            assert.deepEqual(seen,Array.from({ length:count },(_,n)=>n));
            assert.equal(e.holder(),count%2 ? 'Sam Reed' : 'Robin Vale');
            assert.equal(e.unread(),0);
            assert.deepEqual(e.reviews(),[]);
            cold(e);
        } finally { e.store.close(); }
    }
});

test('P15.2 ST-601 overlapping workers cannot read a dependent handoff before its prerequisite', async () => {
    for (const edit of [false,true]) {
        const begun = Promise.withResolvers<void>(), release = Promise.withResolvers<void>();
        const e = setup({ narrate:(_r,n) => ({ text:exchange(n) }),extract:(req,n) => {
            if (!n) return broken;
            const i = Number(/blue mug \((\d+)\)/.exec(req.messages.at(-1)!.content)?.[1]);
            if (n===1) { begun.resolve(); return { ...hand('Sam Reed',exchange(0)),after:release.promise }; }
            return hand(i%2 ? 'Robin Vale' : 'Sam Reed',exchange(i));
        } });
        try {
            const first = await e.turn('Go.');
            await e.turn('Go.'); await e.turn('Go.');
            const working = e.work();
            await begun.promise;
            const rival = reopen(e);
            try {
                for (let i=0;i<6;i++) await rival.tick();
                assert.equal(e.models.count('extract'),2);
                assert.equal(e.holder(),'Robin Vale');
                if (edit) e.edit(first.reply.id,exchange(0)+' Quietly.');
            } finally { rival.store.close(); release.resolve(); }
            await working;
            assert.equal(e.holder(),'Sam Reed');
            assert.equal(e.unread(),0);
            assert.deepEqual(e.reviews(),[]);
            assert.equal(e.models.count('extract'),edit ? 5 : 4);
            cold(e);
        } finally { release.resolve(); e.store.close(); }
    }
});

test('P15.2 ST-303 ST-404 delayed work follows revision identity across deletion, identical text and shifts', async () => {
    for (const action of ['same','different','shift','player']) {
        const ready = Promise.withResolvers<void>(), release = Promise.withResolvers<void>();
        const e = setup({ narrate:(_r,n) => ({ text:n===2 && action==='different' ? 'They leave.' : text }),
            extract:(_r,n) => {
                if (n===1) return broken;
                if (n===2) { ready.resolve(); return { ...hour,after:release.promise }; }
                return NOTHING;
            } });
        try {
            const first = await e.turn('Older.');
            const t = await e.turn('Wait.');
            const player = e.view().messages.at(-2)!;
            const pending = e.work();
            await ready.promise;
            if (action==='player') e.edit(player.id,'Changed.');
            else {
                const target = action==='shift' ? first.reply.id : t.reply.id;
                assert.equal(deleteLine(e.ctx(),e.p,e.story,target,e.cmd(),e.publish).kind,'committed');
                if (action!=='shift') {
                    const newer = await e.turn('Wait.');
                    assert.notEqual(newer.reply.id,t.reply.id);
                }
            }
            release.resolve();
            await pending;
            assert.equal(cold(e),action==='shift' ? '16:01' : '15:01',action);
            assert.equal(e.unread(),0);
            assert.deepEqual(e.reviews(),[]);
        } finally { release.resolve(); e.store.close(); }
    }
});

test('P15.2 ST-304 duplicate wording keeps separate action ownership through failed and successful manual reads', async () => {
    let result: Scripted = read(wait(5,'They wait'));
    const e = setup({ narrate:{ text },extract:() => result });
    try {
        const a = await e.turn('Wait.');
        result = read(wait(10,'They wait'));
        const b = await e.turn('Wait.');
        assert.notEqual(a.reply.id,b.reply.id);
        e.edit(b.reply.id,text);
        await e.work();
        assert.equal(cold(e),'15:16');
        for (const success of [false,true]) {
            result = success ? read(wait(15,'They wait')) : broken;
            assert.equal(askToRead(e.ctx(),e.p,e.story,b.reply.id).kind,'queued');
            await e.work();
            assert.equal(cold(e),success ? '15:21' : '15:16');
            const {store,p,branch} = reopen(e);
            try {
                const events = p.history.events(branch);
                const lines = events.filter(x => x.body.type==='turn.committed');
                assert.deepEqual(lines.map(x => x.body.type==='turn.committed' && x.body.reply.occurrence),[a.reply.id,b.reply.id]);
                for (const event of events) if (event.body.type==='event.corrected') assert.equal(event.body.seq,lines[1]!.seq);
                assert.equal(e.reviews().length,success ? 0 : 1);
            } finally { store.close(); }
        }
    } finally { e.store.close(); }
});

test('P15.2 LLM-308 interrupted narration cannot change the story until explicitly kept', async () => {
    for (const finish of ['stop','incomplete','length','filter','cancelled'] as const) {
        const e = setup({ narrate:{ text,finish },extract:hour });
        try {
            const t = await e.turn('Wait.');
            await e.work();
            if (finish!=='stop') {
                assert.equal(t.outcome,'discarded');
                assert.equal(e.models.count('extract'),0);
                assert.equal(cold(e),'15:01');
                assert.equal(keepDraft(e.ctx(),e.p,e.story,{ ...e.cmd(),turn:t.commandId },e.publish).kind,'committed');
                await e.work();
            }
            assert.equal(cold(e),'16:01');
            assert.equal(e.models.count('extract'),1);
        } finally { e.store.close(); }
    }
});

test('P15.2 deferred tracking keeps disputed claims out of the committed state', async () => {
    const e = setup({ narrate:{ text },extract:[broken,NOTHING,hour] });
    try {
        await e.turn('First.');
        const second = await e.turn('Second.');
        const branchId = e.view().branch.id, player = e.view().messages.at(-2)!;
        e.p.direction.record([{ id:id(),storyId:e.story,branchId,occurrence:second.reply.id,
            revision:player.revision+'|'+second.reply.revision,status:'open',source:'turn',
            finding:{ kind:'conflict',quote:text,why:'Conflicting time',ops:[],cites:[] },
            createdAt:e.clock.now().toISOString(),closedAt:null }],null);
        assert.equal(e.models.count('extract'),1);
        await e.work();
        assert.equal(cold(e),'15:01');
        assert.deepEqual(e.reviews().map(r=>r.finding.kind),['conflict','held']);
    } finally { e.store.close(); }
});
