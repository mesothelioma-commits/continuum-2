import test from 'node:test';
import assert from 'node:assert/strict';
import { readKey, workHandler } from '@cn2/application';
import { id, NOTHING, op, setup } from './play.ts';

const pay = (account: string, cents: number, quote: string) => ({ kind: 'money.pay', payload: { account, cents }, quote });
const tick = { kind: 'clock.advance', payload: { minutes: 8 }, quote: 'The pump clicks off' };
function fixture(text: string, proposals: { kind: string; payload: object; quote: string }[]) {
    const e = setup({ narrate: { text }, extract: NOTHING, review: { text: '{"claims":[]}' },
        simulate: { text: JSON.stringify({ missing: proposals.map(m => ({ ...m, why: 'Check' })) }) } }, { settings: { background: true } });
    e.run(op('money.account', { name: 'Checking', owner: 'Sam Reed', cents: 2000 }));
    const simulate = async () => {
        const branchId = e.view().branch.id;
        const turn = e.p.history.events(branchId).find(x => x.body.type === 'turn.committed')!.body;
        assert.ok(turn.type === 'turn.committed');
        const result = await workHandler(e.writer, e.publish)(e.p, {
            id: id(), workKey: id(), kind: 'work', branchId, state: 'running', attempts: 1, fence: 1, leaseUntil: null, reason: null,
            payload: { work: 'simulate', attemptId: turn.attemptId, revision: readKey(turn.player.revision, turn.reply.revision) },
        }, () => {}, new AbortController().signal);
        assert.equal(result.failed ?? result.defer, undefined);
        assert.ok(e.models.count('simulate'));
        return e.p.direction.reviews(e.story, null).filter(r => r.source === 'simulate').map(r => r.finding.ops[0]);
    };
    return { e, simulate };
}

test('only one supported missed payment reaches storage, with no change to the story', async () => {
    const paid = 'Sam pays $5', plan = 'Sam might pay $6', said = 'Sam pays $7';
    const valid = pay('Checking', -500, paid);
    const { e, simulate } = fixture(paid + '. ' + plan + '. "' + said + '." A red bag rests there.', [
        pay('Missing', -500, paid), pay('Checking', -600, plan), pay('Checking', -700, said),
        pay('Checking', -900, paid), { kind: 'item.create', payload: { name: 'red bag' }, quote: 'A red bag rests there' },
        { kind: 'clock.advance', payload: { minutes: 'oops' }, quote: paid }, valid, { ...valid, payload: { ...valid.payload, memo: 'Another description' } },
    ]);
    try {
        await e.turn('I look up.');
        const before = e.state().world;
        assert.deepEqual(await simulate(), [op(valid.kind, valid.payload)]);
        assert.deepEqual(await simulate(), [op(valid.kind, valid.payload)]);
        assert.deepEqual(e.state().world, before);
    } finally { e.store.close(); }
});

test('an existing ledger movement rules out a second debit with a different memo', async () => {
    const quote = 'Sam pays $5';
    const { e, simulate } = fixture(quote + '.', [pay('Checking', -500, quote)]);
    try {
        await e.turn('I look up.');
        e.run(op('money.pay', { account: 'Checking', cents: -500, memo: 'Recorded' }));
        assert.deepEqual(await simulate(), []);
    } finally { e.store.close(); }
});

test('a contextual estimate is reviewable only while the source is current and untimed', async () => {
    for (const mode of ['current', 'advanced', 'later']) {
        const { e, simulate } = fixture('The pump clicks off.', [tick]);
        try {
            await e.turn('I look up.');
            if (mode === 'advanced') e.run(op('clock.advance', { minutes: 10 }));
            if (mode === 'later') await e.turn('I wave.');
            assert.deepEqual(await simulate(), mode === 'current' ? [op(tick.kind, tick.payload)] : [], mode);
        } finally { e.store.close(); }
    }
});
