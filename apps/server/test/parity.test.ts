// Port the stale target and duplicate occurrence triggers to native revisions.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { editLine, deleteLine, previewReview, applyReview, dismissReview, previewCommand, forkStory, stateAt } from '@cn2/application';
import { id, mk, op, read, setup, NOTHING } from './play.ts';

test('P15.2 APP-301 APP-302 APP-409 APP-501 stale deletion and edit after replacement, append and hand correction', async () => {
    const e = setup({ narrate:{ text:'Same words.' },extract:NOTHING });
    try {
        const line = (await e.turn('Again.')).reply.id;
        const old = e.cmd();
        const refuse = () => {
            const before = e.view();
            assert.equal(deleteLine(e.ctx(),e.p,e.story,line,{ ...old,commandId:id() },e.publish).kind,'stale');
            assert.equal(editLine(e.ctx(),e.p,e.story,line,{ ...old,commandId:id(),text:'Wrong target.' },e.publish).kind,'stale');
            assert.deepEqual(e.view(),before);
        };
        e.edit(line,'Changed.'); refuse();
        e.edit(line,'Same words.'); refuse();
        const cmd = e.cmd();
        e.run(op('clock.advance',{ minutes:1 }));
        assert.equal(deleteLine(e.ctx(),e.p,e.story,line,cmd,e.publish).kind,'stale');
        const next = (await e.turn('Again.')).reply.id;
        assert.notEqual(next,line); refuse();
        assert.equal(deleteLine(e.ctx(),e.p,e.story,line,e.cmd(),e.publish).kind,'committed');
        refuse();
        assert.ok(e.view().messages.some(m => m.id === next));
    } finally { e.store.close(); }
});

test('P15.2 APP-308 APP-309 APP-404 APP-406 APP-407 APP-603 a review belongs to its original revision', async () => {
    const text = 'Robin hands Sam the red cup.';
    const e = setup({ narrate:{ text }, extract:read({ kind:'item.give',payload:{ item:'red cup',to:'Sam Reed' },quote:text }) });
    try {
        const first = (await e.turn('I wait.')).reply;
        await e.turn('I wait.');
        const [review,other] = e.reviews();
        assert.ok(review && other && review.id !== other.id);
        e.run(mk('red cup','Robin Vale'));
        const old = e.cmd();
        assert.equal(previewReview(e.ctx(),e.p,e.story,review.id,old.expectedHead).kind,'preview');
        assert.equal(deleteLine(e.ctx(),e.p,e.story,first.id,e.cmd(),e.publish).kind,'committed');
        const before = e.view(), remaining = e.reviews();
        assert.equal(applyReview(e.ctx(),e.p,e.story,review.id,old,e.publish).kind,'stale');
        assert.notEqual(applyReview(e.ctx(),e.p,e.story,review.id,e.cmd(),e.publish).kind,'committed');
        assert.equal(dismissReview(e.ctx(),e.p,e.story,review.id,old,e.publish).kind,'stale');
        assert.equal(dismissReview(e.ctx(),e.p,e.story,review.id,e.cmd(),e.publish).kind,'refused');
        assert.deepEqual(e.reviews(),remaining);
        assert.ok(remaining.some(x => x.id === other.id));
        assert.deepEqual(e.view(),before);
    } finally { e.store.close(); }
});

test('P15.2 ENG-301 ENG-303 ENG-410 a frozen fork never sees later edits, even after 22 reversals', async () => {
    const e = setup({ narrate:{ text:'I wait.' }, extract:NOTHING });
    try {
        const line = (await e.turn('Wait here.')).reply.id;
        assert.equal(forkStory(e.ctx(),e.p,e.story,{ ...e.cmd(),atSeq:e.p.history.currentBranch(e.story).head,makeCurrent:true },e.publish).kind,'forked');
        const branch = e.view().branch.id, before = stateAt(e.p,branch);
        assert.equal(forkStory(e.ctx(),e.p,e.story,{ ...e.cmd(),atSeq:e.p.history.currentBranch(e.story).head,makeCurrent:true },e.publish).kind,'forked');
        for (let i=0;i<22;i++) {
            e.edit(line,i%2 ? 'I wait.' : 'I leave.');
            e.run(op('clock.advance',{ minutes:1 }));
            assert.deepEqual(stateAt(e.p,branch),before);
        }
    } finally { e.store.close(); }
});

test('P15.2 APP-502 APP-602 malformed entries cannot vanish from a batch', () => {
    const e = setup({});
    try {
        const before = e.view(), valid = op('clock.advance',{ minutes:1 });
        const input = { expectedHead:before.head,ops:[valid,valid,valid] };
        assert.equal(previewCommand(e.ctx(),e.p,e.story,input).kind,'preview');
        for (const bad of [null,{},false,{ ...valid,payload:null }]) for (const index of [0,1,2]) {
            const ops = input.ops.map((x,i) => i === index ? bad : x) as typeof valid[];
            for (let retry=0;retry<2;retry++) {
                const r = previewCommand(e.ctx(),e.p,e.story,{ ...input,ops });
                assert.notEqual(r.kind,'preview');
                assert.deepEqual(e.view(),before);
            }
        }
    } finally { e.store.close(); }
});

test('P15.2 ENG-307 tray removal counts items both in and on it at the capacity boundary', () => {
    for (const capacity of [1,2]) {
        const e = setup({});
        try {
            e.run(op('item.create',{ name:'Case',capacity }),
                op('item.create',{ name:'Tray',holder:{ kind:'in',ref:'Case' } }),
                op('item.create',{ name:'Pin',holder:{ kind:'in',ref:'Tray' } }),
                op('item.create',{ name:'Pad',holder:{ kind:'on',ref:'Tray' } }));
            const before = e.view();
            const r = previewCommand(e.ctx(),e.p,e.story,{ expectedHead:before.head,ops:[op('item.remove',{ item:'Tray' })] });
            assert.equal(r.kind,capacity === 2 ? 'preview' : 'refused');
            assert.deepEqual(e.view(),before);
        } finally { e.store.close(); }
    }
});

test('P15.2 ENG-308 ENG-405 ENG-406 ENG-503 ENG-602 repeated arrival never discharges unrelated plans', () => {
    const e = setup({});
    try {
        const plans = ['Return loan','Return from lunch','Work from home','Meet at the door'];
        e.run(...plans.map((title,i) => op('schedule.add',{ title,at:'2026-01-01T1'+i+':00' })));
        const before = e.state().world['schedule'];
        for (const to of ['Gallery','Kitchen','Kitchen']) {
            e.run(op('place.move',{ actor:'Sam Reed',to }));
            assert.deepEqual(e.state().world['schedule'],before);
        }
    } finally { e.store.close(); }
});
