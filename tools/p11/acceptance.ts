// Repeat the release checks with a fresh SQLite file and the public model finish normalizer.
// No configured provider or external transport is used here.
import assert from 'node:assert/strict';
import { changeParty, generateParty, readPartyFeed, type PartyResult } from '@cn2/application';
import type { PartyControl } from '@cn2/contracts';
import { scripted, verdict } from '@cn2/intelligence';
import { BLAIR, id, op, setup } from '../../apps/server/test/play.ts';

type Control<T> = T extends PartyControl ? Omit<T, 'revision' | 'commandId'> : never;
const ok = (result: PartyResult) => assert.equal(result.kind, 'ok');
const e = setup({});
const { p, ctx, story } = e;
const current = () => p.parties.get(story)!;
function control(input: Control<PartyControl>) {
    const q = current();
    return changeParty(ctx(), p, { kind: 'control', round: q.roundId, body: { ...input, revision: q.revision, commandId: id() } });
}
function resolve() {
    const q = current(), s = q.seats[0]!;
    ok(changeParty(ctx(BLAIR), p, { kind: 'submit', story, body: {
        commandId: id(), roundId: q.roundId, seatId: s.id, epoch: s.epoch, revision: s.revision,
        words: { publicText: 'Wait here.', gmNote: 'Private observation.', pass: false },
    } }));
    ok(control({ action: 'lock', expectedHead: q.head }));
    ok(control({ action: 'resolve', decisions: [{ seatId: s.id, initiative: 1, allow: true, claim: '', item: null, after: null }] }));
}
const approve = () => control({ action: 'approve', versions: current().review!.selected.map(v => v.id) });
const publish = () => control({ action: 'publish', approval: current().review!.approval! });
try {
    ok(changeParty(ctx(), p, { kind: 'open', story, body: { name: 'Daybreak', commandId: id(), expectedHead: e.view().head } }));
    ok(control({ action: 'seat', account: 'Blair', label: 'Guide' }));
    resolve();
    for (const [signal, expected] of [
        ['length', 'length'], ['max_tokens', 'length'], ['max_output_tokens', 'length'],
        ['content_filter', 'filter'], ['incomplete', 'incomplete'], ['stop', 'stop'],
    ] as const) {
        const { finish } = verdict([signal], true, false);
        assert.equal(finish, expected);
        const models = scripted({ narrate: { finish, text: 'A sign appears.' } });
        const q = current();
        const job = { action: 'generate' as const, revision: q.revision, commandId: id(), target: null };
        const run = () => generateParty(ctx(), p, q.roundId, job, models, new AbortController().signal);
        ok(await run());
        ok(await run());
        assert.equal(models.calls.length, 1);
        assert.doesNotMatch(JSON.stringify(models.calls), /Private observation/);
        assert.equal(approve().kind, expected === 'stop' ? 'ok' : 'refused');
        assert.equal(readPartyFeed(ctx(BLAIR), p, story)!.deliveries.length, 0);
        console.log('finish', signal, expected === 'stop' ? 'approved' : 'held');
    }
    ok(publish());
    for (let i = 1; i < 51; i++) {
        ok(control({ action: 'next' }));
        resolve();
        ok(approve());
        ok(publish());
    }
    const page = readPartyFeed(ctx(BLAIR), p, story)!;
    assert.equal(page.more, true);
    assert.equal(page.deliveries.length, 50);
    const tail = readPartyFeed(ctx(BLAIR), p, story, page.deliveries.at(-1)!.cursor)!;
    assert.equal(tail.more, false);
    assert.equal(tail.deliveries.length, 1);
    assert.equal(new Set([...page.deliveries, ...tail.deliveries].map(d => d.id)).size, 51);
    ok(control({ action: 'next' }));
    resolve();
    ok(approve());
    e.run(op('place.create', { name: 'Side street' }));
    assert.equal(publish().kind, 'refused');
    assert.equal(readPartyFeed(ctx(BLAIR), p, story, tail.deliveries[0]!.cursor)!.deliveries.length, 0);
    ok(control({ action: 'cancel' }));
    ok(control({ action: 'next' }));
    ok(control({ action: 'revoke', seatId: current().seats[0]!.id }));
    assert.equal(readPartyFeed(ctx(BLAIR), p, story), null);
    ok(control({ action: 'seat', account: 'Blair', label: 'Guide' }));
    assert.deepEqual(readPartyFeed(ctx(BLAIR), p, story)!.deliveries, []);
    console.log('PASS 51 unique receipts, changed head blocked, rejoined seat isolated');
} finally { e.store.close(); }
