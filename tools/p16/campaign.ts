// Synthetic qualification through the real turn, worker, replay, transfer and restore paths.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { canonical, correctEvent, directorHandlers, exportStory, forkStory, handlers, headOf, importStory,
    openReviews, runAttempt, sendTurn, stateAt, switchBranch, viewStory, workOnce } from '@cn2/application';
import { openStore, portsOf } from '@cn2/persistence';
import { BLAIR, id, nowOf, op, read, setup, wait } from '../../apps/server/test/play.ts';
import { fileBackups } from '../../apps/server/src/backups.ts';
import { recover } from '../p14/recover.ts';

const [length,initial,volume] = process.argv.slice(2);
const count = Number(length), seed = Number(initial);
assert.ok([100,500,1000].includes(count) && [16001,16002,16003].includes(seed));
const style = ['solo','investigation','group'][seed-16001]!;
const digest = (x:unknown) => createHash('sha256').update(canonical(x)).digest('hex');
let rng = seed;
const next = () => (rng = (Math.imul(1664525,rng)+1013904223)>>>0);
const clues = Array.from({length:count/100},(_,i)=>'The amber compass number '+(i+1)+' belongs at pier '+(1+Math.floor(next()/2**32*50))+'.');
const script = Array.from({length:count+1},(_,i) => {
    const minutes = 1+Math.floor(next()/2**32*4);
    const who = ['Robin','Ash','Glen','Sky','Tess'][i%5]!;
    const player = (i+1)%100===0 ? 'Where does the amber compass number '+((i+1)/100)+' belong?' :
        style==='investigation' ? 'I inspect evidence box '+(next()%100)+'.' :
        style==='group' ? 'I ask '+who+' to check the watch.' : 'I watch the tide at marker '+(next()%100)+'.';
    const quote = 'They wait '+minutes+' minutes.';
    const transfer = (i+1)%5===0;
    const to = (i+1)%10===0 ? 'Robin Vale' : 'Sam Reed';
    const move = to==='Sam Reed' ? 'Robin hands Sam the blue mug.' : 'Sam hands Robin the blue mug.';
    const text = ((i+1)%100===0 ? clues[(i+1)/100-1]! : style==='group' ? who+' checks the watch.' : 'The tide shifts.')+' '+quote+(transfer ? ' '+move : '');
    const answer = read(wait(minutes,quote),...(transfer ? [{ kind:'item.give',payload:{ item:'blue mug',to },quote:move }] : []));
    return { player,text,answer,minutes };
});
const start = performance.now();
const e = setup({ narrate:(_r,i) => ({text:script[i]!.text}),extract:(_r,i) => script[i]!.answer });
for (const text of clues) e.run(op('memory.add',{ text,weight:5 }));
if (style==='group') for (const name of ['Ash','Glen','Sky','Tess']) e.run(op('actor.create',{ name }),op('place.move',{ actor:name,to:'Kitchen' }));
const { ctx,story,publish,clock } = e;
const home = dirname(e.file);
const restoreDir = count>=500 ? mkdtempSync(join(resolve(volume!), 'cn2-synthetic-')) : '';
if (restoreDir) assert.notEqual(statSync(home).dev,statSync(restoreDir).dev,'Choose another local volume');
let store = e.store, p = e.p;
const reopen = async (pause=false) => {
    store.close();
    if (pause) {
        const begin=performance.now();
        await new Promise(resolve=>setTimeout(resolve,300_100));
        pauseMs=performance.now()-begin;
    }
    store=openStore(e.file); p=portsOf(store,{next:id},clock); };
const branch = () => p.history.currentBranch(story);
const base = branch().head;
const jobHandlers = { ...handlers,...directorHandlers(e.writer,publish) };
const actor = ctx();
let pauseMs=0, retries=0, forks=0, transfers=0, restores=0, checks=0, elapsed=0, recalled=0;
const windows: object[] = [];
const sample: number[] = [];
const log = (x:object) => console.log(JSON.stringify(x));
const hash = digest(script);
const common = { seed,count,style,hash };
const command = () => ({ commandId:id(),expectedHead:headOf(branch()) });
const signature = (db:typeof p, bid:string) => digest(stateAt(db,bid,undefined,'cold'));
async function play(db:typeof p, writer:typeof e.writer, text:string, retry:boolean) {
    const b = db.history.currentBranch(story);
    const input = { commandId:id(),expectedHead:headOf(b),text };
    const r = sendTurn(actor,db,story,input);
    assert.ok(r.kind==='accepted' && !r.duplicate);
    assert.equal(await runAttempt(db,writer,story,r.attemptId,text,publish(),new AbortController().signal),'committed');
    if (retry) {
        const again = sendTurn(actor,db,story,input);
        assert.ok(again.kind==='accepted' && again.duplicate && again.attemptId===r.attemptId);
        retries++;
    }
    assert.equal(db.history.currentBranch(story).head,b.head+1);
    const hs = writer===e.writer ? jobHandlers : { ...handlers,...directorHandlers(writer,publish) };
    for (;;) {
        const result = await workOnce(db,'qualification',{leaseMs:60_000,handlers:hs});
        if (result==='idle') break;
        assert.equal(result,'completed');
    }
}
function verify(n:number) {
    const b = branch(), state = stateAt(p,b.id);
    assert.equal(b.head,base+n);
    assert.equal(state.lines.length,2*n);
    assert.equal(digest(state),signature(p,b.id));
    const time = new Date(Date.parse('2026-03-02T15:01:00Z')+elapsed*60000).toISOString().slice(0,16);
    assert.equal(nowOf(state.world).slice(0,16),time);
    const items = (state.world['item'] as { items:Record<string,{name:string;holder:{id:string}}> }).items;
    const actors = (state.world['actor'] as { actors:Record<string,{name:string}> }).actors;
    const mug = Object.values(items).find(item=>item.name==='blue mug')!;
    assert.equal(actors[mug.holder.id]!.name,n%10===0?'Robin Vale':'Sam Reed');
    assert.deepEqual(openReviews(actor,p,story),[]);
    checks++;
    log({ ...common,at:n,time,seconds:Math.round((performance.now()-start)/1000),rss:process.memoryUsage().rss });
}
function fork() {
    const parent = branch(), before = signature(p,parent.id);
    const seq = parent.head-2;
    const result = forkStory(actor,p,story,{ ...command(),atSeq:parent.head-1,makeCurrent:true },publish);
    assert.equal(result.kind,'forked');
    const child = branch().id;
    assert.equal(correctEvent(actor,p,story,{ ...command(),seq,ops:[op('clock.advance',{minutes:8})] },publish).kind,'committed');
    assert.equal(digest(stateAt(p,child,seq-1,'cold')),digest(stateAt(p,parent.id,seq-1,'cold')));
    assert.notEqual(nowOf(stateAt(p,child).world),nowOf(stateAt(p,parent.id,parent.head-1).world));
    assert.equal(switchBranch(actor,p,story,parent.id,command(),publish).kind,'committed');
    assert.equal(signature(p,parent.id),before);
    forks++;
}
async function transfer(n:number) {
    const b = branch(), expected = signature(p,b.id);
    await reopen(n===100 && count===100);
    assert.equal(signature(p,b.id),expected);
    assert.equal(viewStory(ctx(BLAIR),p,story),null);
    const out = exportStory(actor,p,story);
    assert.ok(out.kind==='ok');
    const file = JSON.parse(JSON.stringify(out.file));
    const target = setup({});
    const r = importStory(ctx(BLAIR),target.p,file,id());
    assert.ok(r.kind==='ok',r.kind);
    const copy = r.receipt.story.id;
    target.store.close();
    const other = openStore(target.file);
    try {
        const q = portsOf(other,{next:id},clock);
        assert.equal(viewStory(actor,q,copy),null);
        const from = p.history.branches(story), to = q.history.branches(copy);
        assert.equal(from.length,to.length);
        for (const [i,x] of from.entries()) assert.equal(digest(stateAt(p,x.id).world),digest(stateAt(q,to[i]!.id,undefined,'cold').world));
        assert.deepEqual(viewStory(ctx(BLAIR),q,copy)!.messages.map(m=>m.text),viewStory(actor,p,story)!.messages.map(m=>m.text));
        assert.equal(q.history.currentBranch(copy).head,base+n);
    } finally { other.close(); }
    transfers++;
}
async function restore(n:number) {
    const dir = join(home,'backups'), snapshot = join(dir,fileBackups(dir,store.backup).make(clock.now()).name);
    const dest = join(restoreDir,String(n));
    recover(snapshot,dest);
    const other = openStore(join(dest,'continuum.sqlite'));
    try {
        const q = portsOf(other,{next:id},clock), b=branch();
        assert.equal(signature(q,b.id),signature(p,b.id));
        const independent = setup({ narrate:{ text:'They wait two minutes.' },extract:read(wait(2,'They wait two minutes.')) });
        try { await play(q,independent.writer,'We continue.',false); } finally { independent.store.close(); }
        assert.equal(stateAt(q,b.id,undefined,'cold').lines.length,n*2+2);
        assert.equal(branch().head,b.head);
        restores++;
    } finally { other.close(); }
}
for (let i=0;i<count;i++) {
    const n=i+1, line=script[i]!, begin=performance.now();
    await play(p,e.writer,line.player,n%25===0);
    sample.push(performance.now()-begin);
    elapsed+=line.minutes;
    if (n%25===0) verify(n);
    if (n===250 || n===500) fork();
    if (n%100===0) {
        const calls = e.models.calls.filter(x=>x.purpose==='narrate');
        assert.equal(calls.length,n);
        const found = calls.at(-1)!.messages.some(m=>m.content.includes(clues[n/100-1]!));
        if (found) recalled++;
        const replies = viewStory(actor,p,story)!.messages.slice(-200).filter(m=>m.role==='reply').map(m=>m.text);
        assert.deepEqual(replies,script.slice(n-100,n).map(x=>x.text));
        await transfer(n);
        const sorted=sample.splice(0).sort((a,b)=>a-b);
        windows.push({ through:n,turns:100,recalledInPrompt:found,words:replies.reduce((a,r)=>a+r.split(/\s+/).length,0),
            repeatedOpenings:100-new Set(replies.map(r=>r.split(/\s+/).slice(0,3).join(' '))).size,
            medianMs:sorted[49],p95Ms:sorted[94],maxMs:sorted[99],rss:process.memoryUsage().rss });
    }
    if (n===500 || n===1000) await restore(n);
}
store.close();
log({ ...common,completed:count,pauseMs,windows,checks,forks,transfers,restores,retries,recalled,
    elapsedMs:performance.now()-start,peakKiB:process.resourceUsage().maxRSS,extract:e.models.count('extract') });
