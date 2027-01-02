import {diagnostics} from '@cn2/application';
import test from 'node:test';
import assert from 'node:assert/strict';
import { setup, NOTHING, read, wait } from './play.ts';

const review = { text: '{"claims":[]}' };
function gate() {
    let release = () => {};
    const after = new Promise<void>(r => { release = r; });
    return { after, release };
}

test('reviewed prose saves before a slow tracker and the durable job uses that same call exactly once', {timeout:6000}, async()=>{
    const g = gate(), q = 'Robin sorts the stamps';
    const e = setup({narrate:{text:q+'.'},review,extract:{after:g.after,text:JSON.stringify({
        ops:[],elapsed:{minutes:9,quote:q,status:'done'}
    })}});
    try {
        const t = await e.turn('I watch.');
        assert.equal(t.outcome,'committed');
        assert.equal(t.reply.text,q+'.');
        assert.equal(e.now().slice(11,16),'15:01');
        assert.equal(e.reviews().length,0);
        const get=()=>diagnostics(e.ctx(),e.p,e.story,0,'local',true)!;
        const timing=()=>{ const d=get();return d.details![d.attempts!.indexOf(t.attemptId)]!.elapsed!; };
        assert.ok(timing().saved!==undefined);
        assert.equal(timing().tracked,undefined);
        assert.ok(!JSON.stringify(get().details).includes(t.attemptId));
        const jobs = e.work();
        g.release();
        await jobs;
        const observed=timing();
        assert.ok(observed.tracked!>=observed.saved!);
        for(const key of ['scene','direction','checks','context','memory','narration','commit','validation'] as const)
            assert.ok(observed[key]!>=0,key);
        assert.equal(e.now().slice(11,16),'15:10');
        assert.equal(e.models.count('extract'),1);
        assert.equal(e.models.count('review'),1);
        assert.equal(e.reviews().length,0);
    } finally {g.release();e.store.close();}
});

test('a pending review or clock repair still blocks a save',async()=>{
    for(const clock of [false,true]){
        const g=gate(), started=gate();
        const e=setup({narrate:{text:clock?'They wait ten minutes. The clock reads 15:11.':'The lights flicker.'},
            review:()=>{started.release();return {...review,...(!clock?{after:g.after}:{})};},
            extract:clock?{...read(wait(10,'They wait ten minutes.')),after:g.after}:NOTHING});
        try{
            const turn=e.turn('I look up.');
            await started.after;
            await new Promise(r=>setTimeout(r,350));
            assert.ok(e.p.turns.running(e.story));
            g.release();
            assert.equal((await turn).outcome,'committed');
        } finally {g.release();e.store.close();}
    }
});

test('a restart with a queued read never silently repeats a possibly billed request', {timeout:6000}, async()=>{
    const g=gate();
    const e=setup({narrate:{text:'Robin sorts the stamps.'},review,extract:{...NOTHING,after:g.after}});
    try {
        const t=await e.turn('I watch.');
        assert.equal(t.outcome,'committed');
        g.release();
        const {director}=await import('@cn2/intelligence');
        const {CATALOG,directorHandlers,workOnce}=await import('@cn2/application');
        const fresh=director({models:e.models,catalog:CATALOG});
        await workOnce(e.p,'restarted',{leaseMs:30_000,handlers:{track:directorHandlers(fresh,e.publish)['track']!}});
        assert.equal(e.models.count('extract'),1);
        assert.ok(e.reviews().some(r=>r.finding.kind==='untracked'));
        assert.equal(e.view().messages.at(-1)?.text,t.reply.text);
    } finally { g.release();e.store.close(); }
});
