import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openStore, portsOf } from '@cn2/persistence';
import { DatabaseSync } from 'node:sqlite';
import { changeParty, listParties, readParty, viewStory } from '@cn2/application';
import { PartySubmission, PartyView, type PartyControl } from '@cn2/contracts';
import { ALEX, BLAIR, id, op, setup } from './play.ts';

type WithoutMeta<T> = T extends PartyControl ? Omit<T, 'commandId' | 'revision'> : never;
function room() {
    const e = setup({}), { p, ctx, story } = e;
    const who = id();
    p.accounts.create({ id: who, name: 'Casey', passwordHash: 'x', authEpoch: 1, disabled: false, createdAt: p.clock.now().toISOString() });
    const head = e.view().head;
    const open = { kind: 'open', story, body: { commandId: id(), expectedHead: head, name: 'Harbour crew' } } as const;
    assert.equal(changeParty(ctx(BLAIR), p, open).kind, 'not-found');
    assert.equal(changeParty(ctx(), p, open).kind, 'ok');
    const view = (actor = ALEX) => PartyView.parse(readParty(ctx(actor), p, story));
    const round = view().roundId;
    const act = (x: WithoutMeta<PartyControl>, revision = view().revision, actor = ALEX, commandId = id()) =>
        changeParty(ctx(actor), p, { kind: 'control', round, body: { ...x, commandId, revision } });
    assert.equal(act({ action: 'seat', label: 'Scout', account: 'Blair' }).kind, 'ok');
    const draft = (actor = BLAIR) => {
        const s = view(actor).seats.find(x => x.mine)!;
        return { commandId: id(), roundId: round, seatId: s.id, epoch: s.epoch, revision: s.revision,
            words: { publicText: 'Wait.', gmNote: 'Private lighthouse.', pass: false } };
    };
    const submit = (body: PartySubmission, actor = BLAIR) => changeParty(ctx(actor), p, { kind: 'submit', story, body });
    return { ...e, head, who, act, viewParty: view, draft, submit, lock: { action: 'lock', expectedHead: head } as const };
}

test('P11.1: only a seat can revise its words. A retry cannot replace a newer draft or disclose a GM note', () => {
    const { p, story, ctx, draft, submit, viewParty, act, who, lock } = room();
    assert.equal(viewStory(ctx(BLAIR), p, story), null);
    assert.equal(act({ action: 'seat', label: 'Pilot', account: 'Casey' }).kind, 'ok');
    const first = draft(), other = draft(who);
    assert.equal(submit(first, who).kind, 'not-found');
    assert.equal(act(lock, undefined, BLAIR).kind, 'not-found');
    assert.equal(submit(first).kind, 'ok');
    assert.equal(submit({ ...first, commandId: id() }).kind, 'stale');
    assert.equal(submit({ ...first, words: { ...first.words, gmNote: 'Changed' } }).kind, 'conflict');
    assert.equal(submit(draft()).kind, 'ok');
    const repeated = submit(first);
    assert.ok(repeated.kind === 'ok' && repeated.receipt.duplicate);
    assert.equal(viewParty().seats[0]!.revision, 2);
    assert.equal(viewParty().seats[0]!.words?.gmNote, first.words.gmNote);
    assert.ok(!JSON.stringify(viewParty(who)).includes('Private lighthouse'));
    assert.equal(act(lock).kind, 'refused');
    assert.equal(submit({ ...other, words: { pass: true, gmNote: '', publicText: '' } }, who).kind, 'ok');
    assert.equal(act(lock).kind, 'ok');
    assert.equal(PartySubmission.safeParse({ ...other, words: { ...other.words, pass: true } }).success, false);
});

test('P11.1: competing GM locks, a late arrival and revocation preserve the snapshot and invalidate old authority', () => {
    const { p, story, ctx, draft, submit, viewParty, act, who, lock, file } = room();
    const first = draft();
    assert.equal(submit(first).kind, 'ok');
    const revision = viewParty().revision, command = id();
    assert.equal(act(lock, revision, ALEX, command).kind, 'ok');
    assert.equal(act(lock, revision).kind, 'stale');
    assert.equal(act(lock, revision, ALEX, command).kind, 'ok');
    assert.equal(submit(draft()).kind, 'refused');
    assert.equal(act({ action: 'seat', label: 'Pilot', account: 'Casey' }).kind, 'ok');
    assert.deepEqual(viewParty(who).seats.map(s => s.status), ['next']);
    assert.equal(submit(draft(who), who).kind, 'refused');
    assert.equal(act({ action: 'revoke', seatId: first.seatId }).kind, 'ok');
    assert.equal(readParty(ctx(BLAIR), p, story), null);
    assert.deepEqual(listParties(ctx(BLAIR), p).parties, []);
    assert.equal(submit(first).kind, 'not-found');
    assert.equal(viewParty(who).state, 'collecting');
    assert.equal(viewParty(who).seats[0]!.status, 'waiting');
    assert.equal(act({ action: 'seat', account: 'Blair', label: 'Scout' }).kind, 'ok');
    assert.equal(submit(first).kind, 'not-found');
    assert.equal(viewParty(BLAIR).seats.find(s => s.mine)?.words, undefined);
    const db = new DatabaseSync(file, { readOnly: true });
    try {
        const rows = db.prepare('SELECT body FROM party_locks WHERE story_id = ?').all(story);
        assert.equal(rows.length, 1);
        assert.deepEqual(JSON.parse(String(rows[0]!['body'])).seats.map((s: { id: string }) => s.id), [first.seatId]);
    } finally { db.close(); }
});

test('P11.1: pause, return to identical words, head change and account closure fence old input', () => {
    const { p, story, ctx, draft, submit, viewParty, act, lock, run, view } = room();
    assert.equal(act({ action: 'pause', paused: true }).kind, 'ok');
    assert.equal(submit(draft()).kind, 'refused');
    assert.equal(act(lock).kind, 'refused');
    assert.equal(act({ action: 'pause', paused: false }).kind, 'ok');
    assert.equal(submit(draft()).kind, 'ok');
    const delayed = draft();
    assert.equal(act(lock).kind, 'ok');
    assert.equal(act({ ...lock, action: 'reopen' }).kind, 'ok');
    assert.equal(submit(delayed).kind, 'stale');
    assert.equal(submit(draft()).kind, 'ok');
    assert.equal(act(lock).kind, 'ok');
    assert.equal(viewParty().lock, 2);
    run(op('place.create', { name: 'Pier' }));
    assert.equal(viewParty().stale, true);
    assert.equal(act({ ...lock, action: 'reopen' }).kind, 'stale');
    assert.equal(act({ action: 'reopen', expectedHead: view().head }).kind, 'ok');
    assert.equal(viewParty().seats[0]!.status, 'waiting');
    assert.equal(submit(draft()).kind, 'ok');
    p.accounts.change(BLAIR, { disabled: true });
    assert.equal(readParty(ctx(BLAIR), p, story), null);
    assert.equal(viewParty().seats[0]!.words, undefined);
    assert.equal(act({ ...lock, expectedHead: view().head }).kind, 'refused');
});

test('P11.1: five separate submissions survive restart, no sixth seat, award or extra lock', () => {
    const e = room(), { p, ctx, story, act, draft, submit, viewParty, lock, head } = e;
    const players = [BLAIR];
    for (const name of ['Amber', 'Brook', 'Coral', 'Dusk']) {
        const account = id();
        p.accounts.create({ id: account, name, passwordHash: 'x', authEpoch: 1, disabled: false, createdAt: p.clock.now().toISOString() });
        players.push(account);
        assert.equal(act({ action: 'seat', account: name, label: name }).kind, 'ok');
    }
    assert.equal(act({ action: 'seat', account: 'Casey', label: 'Extra' }).kind, 'refused');
    const inputs = players.map(actor => draft(actor));
    for (const [i, actor] of players.entries()) {
        const request = inputs[i]!;
        request.words.gmNote = 'For the GM ' + i;
        assert.equal(submit(request, actor).kind, 'ok');
    }
    const revision = viewParty().revision, commandId = id();
    assert.equal(act(lock, revision, ALEX, commandId).kind, 'ok');
    const snapshot = viewParty();
    e.store.close();
    const store = openStore(e.file);
    try {
        store.migrate(p.clock.now());
        const fresh = portsOf(store, p.ids, p.clock);
        assert.deepEqual(readParty(ctx(), fresh, story), snapshot);
        for (const [i, actor] of players.entries()) {
            const mine = readParty(ctx(actor), fresh, story)!;
            assert.deepEqual(mine.seats.flatMap(s => s.words ? [s.words.gmNote] : []), ['For the GM ' + i]);
        }
        const retry = changeParty(ctx(), fresh, { kind: 'control', round: snapshot.roundId, body: { ...lock, revision, commandId } });
        assert.ok(retry.kind === 'ok' && retry.receipt.duplicate);
        assert.equal(readParty(ctx(), fresh, story)?.lock, 1);
        assert.equal(viewStory(ctx(), fresh, story)?.head, head);
    } finally { store.close(); }
});
