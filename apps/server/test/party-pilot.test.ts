// P11.5. Two independent campaigns in the same installation, the same accounts in different seats.
// Expectations are calculated from the test plan, not by asking the resolver for the correct audience.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { changeParty, generateParty, readParty, readPartyFeed, type PartyResult } from '@cn2/application';
import { PartyFeed, type PartyControl } from '@cn2/contracts';
import { scripted } from '@cn2/intelligence';
import { ALEX, BLAIR, id, setup } from './play.ts';

type Action<T> = T extends PartyControl ? Omit<T, 'commandId' | 'revision'> : never;
const ok = (x: PartyResult) => { assert.equal(x.kind, 'ok'); return x.receipt; };

test('P11.5 Early-T23: 50 five-player rounds per world, two worlds, no crossed audiences or repeated awards', async () => {
    const a = setup({}), b = setup({}, { file: a.file });
    const members = [BLAIR];
    for (const name of ['Ash', 'Birch', 'Cedar', 'Elm']) {
        const account = id();
        a.p.accounts.create({ id: account, name, authEpoch: 1, disabled: false, passwordHash: 'x', createdAt: a.clock.now().toISOString() });
        members.push(account);
    }
    const counters = { worlds: 2, seats: 5, rounds: 0, awards: 0, prompts: 0, playerDeliveries: 0, gmDeliveries: 0, retries: 0 };
    function world(e: typeof a, tag: string, players: string[]) {
        const { story, ctx, p } = e;
        const now = () => p.parties.get(story)!;
        const act = (x: Action<PartyControl>) => {
            const q = now();
            return changeParty(ctx(), p, { kind: 'control', round: q.roundId, body: { ...x, commandId: id(), revision: q.revision } });
        };
        ok(changeParty(ctx(), p, { kind: 'open', story, body: { name: tag, expectedHead: e.view().head, commandId: id() } }));
        for (const [i, player] of players.entries()) ok(act({ action: 'seat', account: p.accounts.byId(player)!.name, label: tag + i }));
        const { actors, items } = readParty(ctx(), p, story)!.options!;
        const item = items.find(x => x.name === 'blue mug')!.id;
        const seats = now().seats;
        const owners = ['Sam Reed', 'Robin Vale'];
        for (const i of [0, 1]) ok(act({ action: 'bind', seatId: seats[i]!.id, actor: actors.find(s => s.name === owners[i])!.id }));
        return async (n: number) => {
            const ordered = n % 2 === 0;
            ok(act({ action: 'rules', rules: { mode: ordered ? 'ordered' : 'simultaneous', deadline: null, joining: false, missing: 'wait' } }));
            const q = now();
            assert.equal(q.number ?? 1, n + 1);
            const inputs = q.seats.map((s, i) => ({ commandId: id(), roundId: q.roundId, seatId: s.id, epoch: s.epoch, revision: s.revision,
                words: { publicText: i === 2 ? '' : tag + ' action ' + n + '/' + i, gmNote: 'HIDDEN-' + tag + n + '-' + i, pass: false } }));
            if (ordered) assert.equal(changeParty(ctx(players[1]), p, { kind: 'submit', story, body: inputs[1]! }).kind, 'refused');
            for (const i of ordered ? [0, 1, 2, 3, 4] : [4, 2, 0, 3, 1]) {
                const sender = ctx(players[i]);
                const first = { kind: 'submit', story, body: inputs[i]! } as const;
                ok(changeParty(sender, p, first));
                if (i === 0) {
                    ok(changeParty(sender, p, { ...first, body: { ...first.body, commandId: id(), revision: 1 } }));
                    assert.equal(changeParty(sender, p, { ...first, body: { ...first.body, commandId: id() } }).kind, 'stale');
                }
                const projected = readParty(sender, p, story)!;
                assert.deepEqual(projected.seats.flatMap(s => s.words ? [s.words.gmNote] : []), [first.body.words.gmNote]);
            }
            const gm = now(), race = { action: 'lock', expectedHead: gm.head, revision: gm.revision, commandId: id() } as const;
            ok(changeParty(ctx(), p, { kind: 'control', round: gm.roundId, body: race }));
            assert.equal(changeParty(ctx(), p, { kind: 'control', round: gm.roundId, body: { ...race, commandId: id() } }).kind, 'stale');
            const decisions = seats.map((s, i) => ({ seatId: s.id, allow: i !== 3, initiative: i, item: i < 2 ? item : null, claim: '',
                after: i === 4 ? seats[3]!.id : null }));
            const request = { kind: 'control', round: gm.roundId, body: { action: 'resolve' as const, revision: now().revision, commandId: id(), decisions } } as const;
            ok(changeParty(ctx(), p, request));
            const saved = e.view().head;
            assert.equal(ok(changeParty(ctx(), p, request)).duplicate, true);
            assert.equal(e.view().head, saved);
            const winner = ordered ? 0 : 1;
            assert.equal(e.holder(), owners[winner]);
            counters.awards++;
            const expected = ordered ? ['accepted', 'contested', 'accepted', 'denied', 'blocked'] : ['contested', 'accepted', 'accepted', 'denied', 'blocked'];
            assert.deepEqual(now().review!.findings.map(f => f.outcome), expected);
            const shared = tag + ' reply ' + n;
            const models = scripted({ narrate: { text: shared } });
            const job = { action: 'generate', commandId: id(), revision: now().revision, target: null } as const;
            const ask = () => generateParty(ctx(), p, q.roundId, job, models, new AbortController().signal);
            ok(await ask()); assert.equal(ok(await ask()).duplicate, true);
            assert.equal(models.calls.length, 1);
            const group = tag + winner + ': ' + inputs[winner]!.words.publicText;
            assert.deepEqual(JSON.parse(models.calls[0]!.messages[1]!.content), { group });
            counters.prompts++;
            for (const [i, s] of seats.entries()) ok(act({ action: 'write', target: s.id, text: tag + ' PRIVATE ' + n + '/' + i }));
            ok(act({ action: 'approve', versions: now().review!.selected.map(v => v.id) }));
            const approved = now();
            const send = { kind: 'control', round: q.roundId, body: { action: 'publish', approval: approved.review!.approval!, revision: approved.revision, commandId: id() } } as const;
            ok(changeParty(ctx(), p, send));
            assert.equal(ok(changeParty(ctx(), p, send)).duplicate, true);
            counters.retries += 3;
            for (const [i, player] of [...players, ALEX].entries()) {
                const read = () => PartyFeed.parse(readPartyFeed(ctx(player), p, story, n));
                const feed = read();
                assert.equal(feed.deliveries.length, 1);
                const row = feed.deliveries[0]!;
                assert.deepEqual(feed, read());
                assert.equal(row.cursor, n + 1);
                assert.equal(row.shared, shared);
                assert.equal(row.personal, i === 5 ? null : tag + ' PRIVATE ' + n + '/' + i);
                assert.equal(row.seatId, seats[i]?.id ?? null);
                assert.equal(row.roundId, q.roundId);
                assert.equal(row.approval, approved.review!.approval);
                assert.equal(readPartyFeed(ctx(player), p, story, row.cursor)!.deliveries.length, 0);
                if (i === 5) counters.gmDeliveries++; else counters.playerDeliveries++;
            }
            counters.rounds++;
            ok(act({ action: 'next' }));
        };
    }
    try {
        const one = world(a, 'Quay', members), two = world(b, 'Grove', [...members].reverse());
        for (let n = 0; n < 50; n++) { await one(n); await two(n); }
        for (const e of [a, b]) {
            const rows = readPartyFeed(e.ctx(BLAIR), e.p, e.story)!.deliveries;
            assert.equal(new Set(rows.map(r => r.id)).size, 50);
        }
        console.log('P11 pilot ' + JSON.stringify(counters));
    } finally { b.store.close(); a.store.close(); }
});
