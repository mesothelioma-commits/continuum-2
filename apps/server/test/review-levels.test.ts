import test from 'node:test';
import assert from 'node:assert/strict';
import { reviewQueue, readKey, previewReview, dismissReview, type ReviewRecord } from '@cn2/application';
import { setup, id, op, BLAIR, read, wait } from './play.ts';

test('owner queue reclassifies existing flags without applying or losing them', async () => {
    const e = setup({narrate:{text:'They wait an hour.'},extract:read(wait(60,'They wait an hour.'))});
    await e.turn('We wait.');
    const branchId = e.view().branch.id;
    const turn = e.p.history.events(branchId).find(x => x.body.type === 'turn.committed')!.body;
    assert.ok(turn.type === 'turn.committed');
    const flag = (kind:string,payload:object): ReviewRecord => ({
        id:id(),storyId:e.story,branchId,source:'simulate',status:'open',occurrence:turn.reply.occurrence,
        revision:readKey(turn.player.revision,turn.reply.revision),createdAt:e.clock.now().toISOString(),closedAt:null,
        finding:{kind:'suggestion',ops:[op(kind,payload)],why:'Check this.',quote:'They wait an hour.',cites:[]}
    });
    const payment = flag('money.pay',{amount:20}), copy = {...payment,id:id()};
    const recorded = flag('clock.advance',{minutes:60});
    const flags = [recorded,flag('clock.advance',{minutes:3}),flag('clock.advance',{minutes:10}),payment,copy,
        flag('item.give',{}),flag('relation.add',{}),flag('posture.set',{who:'Sam',pose:'standing'}),flag('future.unknown',{})];
    const before = e.view().head;
    e.p.direction.record(flags,null);
    const queue = () => reviewQueue(e.ctx(),e.p,e.story)!;
    assert.equal(reviewQueue(e.ctx(BLAIR),e.p,e.story),null);
    assert.deepEqual(queue().map(x => x.level),['routine','routine','important','important','routine','important','important','diagnostic','important']);
    assert.equal(e.view().reviews,5);
    assert.equal(e.reviews().length,flags.length);
    assert.equal(e.view().head,before);
    for (const r of [copy,recorded,flags[1]!]) assert.equal(previewReview(e.ctx(),e.p,e.story,r.id,before).kind,'refused');
    dismissReview(e.ctx(),e.p,e.story,payment.id,e.cmd(),e.publish);
    assert.equal(e.view().reviews,4);
    assert.equal(queue().find(x => x.record.id === copy.id)?.level,'routine');
    e.edit(turn.reply.occurrence,'They talk.');
    assert.deepEqual(queue(),[]);
    e.store.close();
});
