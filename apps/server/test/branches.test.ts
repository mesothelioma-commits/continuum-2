// The ways one story can go (P10.2-1: U03, U05; Early-T07, INT-06), through the real pipeline: another reply to a turn,
// going between branches, names, what two differ in, undoing by hand.
import test from 'node:test';
import assert from 'node:assert/strict';
import { BranchDiff, StoryFile, StoryView } from '@cn2/contracts';
import { anotherReply, compareBranches, deleteLine, exportStory, forkStory, importStory, keepDraft, listBranches, runAttempt, sendTurn, stateAt, switchBranch, turnStatus, undoEvent, updateBranch, viewStory } from '@cn2/application';
import { ALEX, BLAIR, NOTHING, id, op, read, setup } from './play.ts';

type E = ReturnType<typeof setup>;
const holder = (e: E) => { const v = e.view().world.entities, m = v.find(x => x.name === 'blue mug'); return v.find(x => x.id === m?.holder)?.name ?? null; };
const last = (e: E) => e.view().messages.at(-1)!;
test('rewrite revises only the latest reply, preserving manual corrections and the original read',async()=>{
    const e=setup({narrate:[{text:'The bell sounds.'},{text:'A bell rings.'},{text:'The bell chimes.'}],extract:NOTHING,review:{text:'{"claims":[]}'}});
    try {
        await e.turn('I listen.'); await e.work();
        const line=last(e), base=e.view().branch.id;
        e.run(op('money.account',{name:'Wallet',owner:'Sam Reed',cents:5000}),
            op('money.pay',{account:'Wallet',cents:-225,memo:'Coffee'}),op('clock.advance',{minutes:7}),
            op('item.give',{item:'blue mug',to:'Sam Reed'}),op('person.profile',{who:'Robin Vale',text:'Speaks softly.'}));
        const world=e.state().world, reads=e.models.count('extract');
        const request=()=>({...e.cmd(),text:''});
        const send=(q:ReturnType<typeof request>,target=line.id)=>sendTurn(e.ctx(),e.p,e.story,q,target);
        assert.equal(send(request(),e.view().messages[0]!.id).kind,'refused');
        for(const text of ['A bell rings.','The bell chimes.']){
            const q=request(), r=send(q);
            assert.ok(r.kind==='accepted');
            assert.equal(await runAttempt(e.p,e.writer,e.story,r.attemptId,'',e.publish(),new AbortController().signal,line.id),'committed');
            const again=send(q);
            assert.ok(again.kind==='accepted' && again.duplicate);
            await e.work();
            assert.equal(last(e).id,line.id);
            assert.equal(last(e).text,text);
            assert.equal(e.view().branch.id,base);
            assert.equal(e.view().messages.length,2);
            assert.deepEqual(e.state().world,world);
            assert.equal(e.models.count('extract'),reads);
            assert.equal(e.unread(),0);
        }
        assert.equal(last(e).revisions,3);
        const exported=exportStory(e.ctx(),e.p,e.story);
        assert.ok(exported.kind==='ok');
        const restored=importStory(e.ctx(),e.p,StoryFile.parse(JSON.parse(JSON.stringify(exported.file))),id());
        assert.ok(restored.kind==='ok');
        const copy=viewStory(e.ctx(),e.p,restored.receipt.story.id)!;
        assert.equal(copy.messages.at(-1)?.text,'The bell chimes.');
        assert.equal(copy.messages.at(-1)?.revisions,3);
        assert.equal(copy.scene?.at,e.now());
        assert.equal(undoEvent(e.ctx(),e.p,e.story,{...e.cmd(),seq:e.view().undo!.seq},e.publish).kind,'committed');
        await e.work();
        assert.equal(last(e).text,'A bell rings.');
        assert.deepEqual(e.state().world,world);
        assert.equal(e.unread(),0);
        assert.match(JSON.stringify(e.models.calls.filter(c=>c.purpose==='narrate').at(-1)),/Speaks softly/);
    } finally {e.store.close();}
});

test('cancelled rewrite leaves history alone and an unread edit blocks a new rewrite',async()=>{
    const e=setup({narrate:{text:'The curtain falls.'},extract:NOTHING});
    try {
        await e.turn('I watch.'); await e.work();
        const tryRewrite=async(signal:AbortSignal)=>{
            const before=e.view(), line=last(e);
            const r=sendTurn(e.ctx(),e.p,e.story,{...e.cmd(),text:''},line.id);
            assert.ok(r.kind==='accepted');
            assert.equal(await runAttempt(e.p,e.writer,e.story,r.attemptId,'',e.publish(),signal,line.id),'discarded');
            assert.equal(e.view().head,before.head);
            assert.deepEqual(e.view().messages,before.messages);
        };
        await tryRewrite(AbortSignal.abort());
        e.edit(last(e).id,'The curtain drops.');
        const count=e.models.count('narrate');
        await tryRewrite(new AbortController().signal);
        assert.equal(e.models.count('narrate'),count);
    } finally {e.store.close();}
});
/** As the server does it: room for the reply, then the same words as a turn. */
async function again(e: E, line: string, c = { ...e.cmd() }, signal = new AbortController().signal) {
    const r = anotherReply(e.ctx(), e.p, e.story, line, c, e.publish);
    assert.equal(r.kind, 'ready', JSON.stringify(r)); if (r.kind !== 'ready') throw new Error();
    const t = sendTurn(e.ctx(), e.p, e.story, { commandId: c.commandId, expectedHead: r.expectedHead, text: r.text });
    assert.equal(t.kind, 'accepted', JSON.stringify(t)); if (t.kind !== 'accepted') throw new Error();
    return { text: r.text, duplicate: t.duplicate, outcome: t.duplicate ? null : await runAttempt(e.p, e.writer, e.story, t.attemptId, r.text, e.publish(), signal), commandId: c.commandId };
}
const go = (e: E, branch: string) => switchBranch(e.ctx(), e.p, e.story, branch, { expectedHead: e.view().head }, e.publish);
const GIVES = read({ kind: 'item.give', payload: { item: 'blue mug', to: 'Sam Reed' }, quote: 'Robin hands you the blue mug.' });

test('another reply: its own changes and none of the first one\'s; both stay, with all that followed; arrows go between them', async () => {
    const e = setup({ narrate: [{ text: 'Robin hands you the blue mug.' }, { text: 'Robin shakes their head.' }, { text: 'Rain starts.' }, { text: 'Robin laughs.' }], extract: [GIVES, NOTHING, NOTHING, NOTHING], review: { text: '{"claims":[]}' } });
    await e.turn('May I have the mug?');
    const first = last(e), one = e.view();
    assert.equal(holder(e), 'Sam Reed'); assert.equal(first.alternates, undefined); assert.equal(one.branches, 1);
    const r = await again(e, first.id);
    assert.equal(r.outcome, 'committed'); assert.equal(r.text, 'May I have the mug?');
    const two = StoryView.parse(e.view());
    assert.equal(last(e).text, 'Robin shakes their head.'); assert.equal(holder(e), 'Robin Vale', 'nothing of the first reply is here');
    assert.deepEqual(last(e).alternates, { n: 2, of: 2, before: one.branch.id, after: null }); assert.equal(two.messages.length, 2); assert.equal(two.branches, 2);
    // Asked again with the same id: the same reply.
    const same = await again(e, first.id, { commandId: r.commandId, expectedHead: one.head }); assert.ok(same.duplicate); assert.equal(e.view().branches, 2);
    assert.equal(go(e, one.branch.id).kind, 'committed');
    assert.equal(e.view().head, one.head); assert.equal(holder(e), 'Sam Reed'); assert.deepEqual(last(e).alternates, { n: 1, of: 2, before: null, after: two.branch.id });
    // Play on, then ask for a third: what followed the first stays with it, and arrows lead to the branch it was played on.
    await e.turn('I drink.'); const played = e.view();
    const third = await again(e, first.id); assert.equal(third.outcome, 'committed');
    assert.deepEqual([last(e).text, last(e).alternates!.n, last(e).alternates!.of, last(e).alternates!.after], ['Robin laughs.', 3, 3, null]);
    assert.equal(last(e).alternates!.before, two.branch.id);
    assert.equal(go(e, one.branch.id).kind, 'committed'); assert.equal(e.view().head, played.head); assert.equal(e.view().messages.length, 4);
    // A fork of the first is where it was played last: the arrow from the second goes there.
    const f = forkStory(e.ctx(), e.p, e.story, { ...e.cmd(), atSeq: e.p.history.branch(one.branch.id)!.head, makeCurrent: true }, e.publish); assert.equal(f.kind, 'forked');
    assert.deepEqual([e.view().messages[1]!.alternates!.n, e.view().messages[1]!.alternates!.after], [1, two.branch.id]);
});

test('another reply that does not come: the story is back where it was, and nobody sees an empty branch; a stopped one too', async () => {
    const e = setup({ narrate: [{ text: 'Robin nods.' }, { text: 'Robin turns away and' }, { text: 'Robin waves.' }], extract: NOTHING, review: { text: '{"claims":[]}' } });
    await e.turn('I nod.'); const was = e.view(), stop = new AbortController(); stop.abort();
    const r = await again(e, last(e).id, e.cmd(), stop.signal);
    assert.equal(r.outcome, 'discarded');
    const ev = e.sent.at(-1)!; assert.ok(ev.type === 'discarded' && ev.data.head === was.head, 'open pages are told where the story is');
    assert.equal(e.view().head, was.head); assert.equal(e.view().branches, 1); assert.equal(last(e).alternates, undefined); assert.equal(listBranches(e.ctx(), e.p, e.story)!.length, 1);
    assert.equal(turnStatus(e.ctx(), e.p, e.story, r.commandId).kind, 'turn');
    assert.equal(keepDraft(e.ctx(), e.p, e.story, { ...e.cmd(), turn: r.commandId }, e.publish).kind, 'refused');
    // A server that stopped while it was written: the same, when it starts.
    const c = e.cmd(), room = anotherReply(e.ctx(), e.p, e.story, last(e).id, c, e.publish); assert.ok(room.kind === 'ready');
    const t = sendTurn(e.ctx(), e.p, e.story, { commandId: c.commandId, expectedHead: room.expectedHead, text: room.text }); assert.ok(t.kind === 'accepted');
    assert.equal(go(e, was.branch.id).kind, 'busy', 'nobody goes elsewhere meanwhile');
    for (const u of e.p.turns.unfinished()) e.p.turns.discard(u.storyId, u.attemptId, 'interrupted');
    assert.equal(e.view().head, was.head);
});

test('what the engine made of a reply stays with it: memories and work under way do not reach the other reply', async () => {
    const e = setup({ narrate: [{ text: 'Robin hands you the blue mug.' }, { text: 'Robin yawns.' }], extract: [GIVES, NOTHING], review: { text: '{"claims":[]}' } }, { settings: { background: true } });
    await e.turn('May I?'); await e.work(); const one = e.view(), line = last(e).id;
    await again(e, line); await e.work();
    const here = e.p.history.events(e.view().branch.id).filter(x => x.seq > e.p.history.branch(e.view().branch.id)!.forkSeq!);
    assert.equal(here.filter(x => x.body.type === 'turn.committed').length, 1);
    assert.ok(!JSON.stringify(stateAt(e.p, e.view().branch.id).world).includes(line)); assert.equal(holder(e), 'Robin Vale');
    go(e, one.branch.id); assert.equal(holder(e), 'Sam Reed');
});

test('branches: a name, put away and found again; not the one being played; a viewer and a stranger change nothing', async () => {
    const e = setup({ narrate: [{ text: 'Robin nods.' }, { text: 'Robin leaves.' }], extract: NOTHING, review: { text: '{"claims":[]}' } });
    await e.turn('Hello.'); const main = e.view().branch.id, before = e.view().head;
    const f = forkStory(e.ctx(), e.p, e.story, { ...e.cmd(), atSeq: e.p.history.branch(main)!.head, makeCurrent: true }, e.publish); assert.ok(f.kind === 'forked');
    await e.turn('Goodbye.');
    assert.deepEqual(updateBranch(e.ctx(), e.p, e.story, f.branchId, { name: 'The long goodbye' }), { kind: 'ok' });
    const list = () => listBranches(e.ctx(), e.p, e.story)!.map(b => [b.number, b.name, b.current, b.archived, b.lines, b.from, b.last]);
    assert.deepEqual(list(), [[1, null, false, false, 2, null, 'Robin nods.'], [2, 'The long goodbye', true, false, 2, 'Robin nods.', 'Robin leaves.']]);
    assert.equal(e.view().branch.name, 'The long goodbye');
    assert.equal(updateBranch(e.ctx(), e.p, e.story, f.branchId, { archived: true }).kind, 'refused');
    assert.deepEqual(updateBranch(e.ctx(), e.p, e.story, main, { archived: true }), { kind: 'ok' }); assert.equal(list()[0]![3], true); assert.equal(e.view().branches, 1);
    // Going there takes it out again; asking twice, or with an old head, does nothing more.
    const stale = switchBranch(e.ctx(), e.p, e.story, main, { expectedHead: before }, e.publish); assert.equal(stale.kind, 'stale');
    const head = e.view().head; assert.equal(go(e, main).kind, 'committed'); assert.equal(list()[0]![3], false);
    const twice = switchBranch(e.ctx(), e.p, e.story, main, { expectedHead: head }, e.publish); assert.ok(twice.kind === 'committed' && twice.duplicate);
    assert.equal(listBranches(e.ctx(BLAIR), e.p, e.story), null); assert.equal(switchBranch(e.ctx(BLAIR), e.p, e.story, f.branchId, { expectedHead: e.view().head }, e.publish).kind, 'not-found');
    const other = setup({}); assert.equal(switchBranch(e.ctx(), e.p, e.story, other.view().branch.id, { expectedHead: e.view().head }, e.publish).kind, 'not-found');
    // The names go into the story's file and come back.
    const x = exportStory(e.ctx(), e.p, e.story); assert.ok(x.kind === 'ok');
    const back = importStory(e.ctx(), e.p, StoryFile.parse(JSON.parse(JSON.stringify(x.file))), id()); assert.ok(back.kind === 'ok', JSON.stringify(back));
    assert.deepEqual(listBranches(e.ctx(), e.p, back.receipt.story.id)!.map(b => b.name), [null, 'The long goodbye']);
});

test('comparing: what followed on each, and what is different, only as far as the character can tell', async () => {
    const e = setup({ narrate: { text: 'Robin nods.' }, extract: NOTHING, review: { text: '{"claims":[]}' } });
    await e.turn('Hello.'); const main = e.view().branch.id;
    const f = forkStory(e.ctx(), e.p, e.story, { ...e.cmd(), atSeq: e.p.history.branch(main)!.head, makeCurrent: true }, e.publish); assert.ok(f.kind === 'forked');
    e.run(op('item.give', { item: 'blue mug', to: 'Sam Reed' }), op('clock.advance', { minutes: 20 }), op('actor.create', { name: 'Kim Oduya' }), op('place.move', { actor: 'Kim Oduya', to: 'Gallery' }));
    await e.turn('Thank you.');
    const d = BranchDiff.parse(compareBranches(e.ctx(), e.p, e.story, main));
    assert.deepEqual([d.here.lines, d.there.lines, d.here.next.map(l => l.text)], [2, 0, ['Thank you.', 'Robin nods.']]);
    assert.deepEqual(d.facts.map(x => [x.kind, x.what, x.here, x.there]), [['time', 'Time', '2026-03-02T15:21:00', '2026-03-02T15:01:00'], ['thing', 'blue mug', 'Sam Reed', 'Robin Vale']]);
    assert.ok(!JSON.stringify(d).includes('Kim')); assert.equal(compareBranches(e.ctx(BLAIR), e.p, e.story, main), null);
});

test('undo by hand: the last change, edit or deletion, and doing it again; nothing to undo once the story went on', async () => {
    const e = setup({ narrate: { text: 'Robin nods.' }, extract: NOTHING, review: { text: '{"claims":[]}' } });
    await e.turn('Hello.'); assert.equal(e.view().undo, null, 'a turn is taken back by a branch, not by this');
    const undo = () => { const u = e.view().undo!; const r = undoEvent(e.ctx(), e.p, e.story, { ...e.cmd(), seq: u.seq }, e.publish); assert.equal(r.kind, 'committed', JSON.stringify(r)); };
    e.run(op('item.give', { item: 'blue mug', to: 'Sam Reed' })); assert.deepEqual([e.view().undo!.what, e.view().undo!.redo], ['change', false]);
    undo(); assert.equal(holder(e), 'Robin Vale'); assert.equal(e.view().undo!.redo, true);
    undo(); assert.equal(holder(e), 'Sam Reed'); assert.equal(e.view().undo!.redo, false);
    undo(); assert.equal(holder(e), 'Robin Vale');
    e.edit(last(e).id, 'Robin smiles.'); assert.equal(e.view().undo!.what, 'edit'); undo(); assert.equal(last(e).text, 'Robin nods.');
    deleteLine(e.ctx(), e.p, e.story, last(e).id, e.cmd(), e.publish); assert.equal(e.view().messages.length, 1); assert.equal(e.view().undo!.what, 'delete'); undo(); assert.equal(e.view().messages.length, 2);
    await e.turn('Again.'); assert.equal(e.view().undo, null); assert.equal(viewStory(e.ctx(ALEX), e.p, e.story)!.branches, 1);
});
