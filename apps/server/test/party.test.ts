import { deliver } from '../src/asset-routes.ts';
import type { Message, Relay } from '../src/optional.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openStore, portsOf } from '@cn2/persistence';
import { DatabaseSync } from 'node:sqlite';
import { scripted } from '@cn2/intelligence';
import { createStory, readPartyFeed, generateParty, type PartyResult, changeParty, listParties, readParty, viewStory } from '@cn2/application';
import { PartySubmission, PartyView, type PartyControl, type PartyDecision } from '@cn2/contracts';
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

type Room = ReturnType<typeof room>;
const decision = (seatId: string, patch: Partial<PartyDecision> = {}): PartyDecision =>
    ({ seatId, initiative: 0, claim: '', item: null, after: null, allow: true, ...patch });
const selected = (e: Room) => e.viewParty().review!.versions.filter(v => v.selected).map(v => v.id);
const ok = (r: PartyResult) => { assert.equal(r.kind, 'ok'); return r.receipt; };
function resolved() {
    const e = room(), x = e.draft();
    ok(e.submit(x)); ok(e.act(e.lock));
    ok(e.act({ action: 'resolve', decisions: [decision(x.seatId)] }));
    return e;
}

test('P11.2: same frozen item, tie in reverse request order, one award, old head and replay', () => {
    const e = room(), { act, draft, submit, who, viewParty, head, lock, view } = e;
    ok(act({ action: 'seat', account: 'Casey', label: 'Pilot' }));
    const { actors, items } = viewParty().options!;
    const mug = items.find(i => i.name === 'blue mug')!.id;
    const seats = viewParty().seats;
    assert.equal(actors.length, 2);
    for (const [i, s] of seats.entries()) ok(act({ action: 'bind', seatId: s.id, actor: actors[i]!.id }));
    ok(submit(draft())); ok(submit(draft(who), who)); ok(act(lock));
    const x = { action: 'resolve', decisions: seats.map(s => decision(s.id, { item: mug })).reverse() } as const;
    const before = viewParty(), command = id();
    const a = ok(act(x, before.revision, ALEX, command));
    const after = view().head;
    assert.notEqual(after, head);
    assert.equal(ok(act(x, before.revision, ALEX, command)).duplicate, true);
    assert.equal(act(x, before.revision).kind, 'stale');
    assert.equal(view().head, after);
    assert.equal(viewParty().revision, a.revision);
    assert.deepEqual(viewParty().review!.findings.map(f => f.outcome), ['accepted', 'contested']);
    assert.equal(viewParty(who).review, undefined);
    assert.equal(act({ action: 'reopen', expectedHead: after }).kind, 'refused');
    ok(act({ action: 'cancel' }));
    assert.equal(view().head, after);
});

test('P11.2: ordered seats, deadline, authored standing action, leave, join and ban', () => {
    const { ctx, p, story, who, act, submit, draft, clock, viewParty, lock } = room();
    const rules = { mode: 'ordered', joining: true, missing: 'standing', deadline: new Date(clock.now().getTime() + 1000).toISOString() } as const;
    ok(act({ action: 'rules', rules }));
    const join = () => changeParty(ctx(who), p, { kind: 'join', story, body: { commandId: id(), label: 'Pilot' } });
    ok(join());
    const second = draft(who);
    assert.equal(submit(second, who).kind, 'refused');
    const { seatId, revision, epoch } = second;
    ok(changeParty(ctx(who), p, { kind: 'standing', story, body: { seatId, revision, epoch, commandId: id(), text: 'Keep watch.' } }));
    ok(submit(draft()));
    assert.equal(act(lock).kind, 'refused');
    clock.advance(1001);
    ok(act(lock));
    assert.equal(viewParty().seats[1]!.words?.publicText, 'Keep watch.');
    ok(changeParty(ctx(who), p, { kind: 'leave', story, body: { commandId: id(), seatId } }));
    ok(join());
    const fresh = draft(who);
    assert.notEqual(fresh.seatId, seatId);
    ok(act({ action: 'revoke', seatId: fresh.seatId }));
    assert.equal(join().kind, 'not-found');
});

test('P11.3 PARTY-201/301/302/401: pending call is unique, pause survives, edits invalidate approval and no unrelated reply is sent', async () => {
    const e = resolved(), { ctx, p, story, act, viewParty } = e;
    const held = Promise.withResolvers<void>(), models = scripted({ narrate: { text: 'A light appears.', after: held.promise } });
    const v = viewParty(), job = { action: 'generate', target: null, revision: v.revision, commandId: id() } as const;
    const run = () => generateParty(ctx(), p, v.roundId, job, models, new AbortController().signal);
    const started = run();
    assert.equal(ok(await run()).duplicate, true);
    assert.equal(models.calls.length, 1);
    assert.doesNotMatch(JSON.stringify(models.calls), /Private lighthouse/);
    ok(act({ action: 'pause', paused: true }));
    held.resolve(); ok(await started);
    assert.equal(viewParty().paused, true);
    assert.equal(act({ action: 'approve', versions: selected(e) }).kind, 'refused');
    ok(act({ action: 'pause', paused: false }));
    ok(act({ action: 'approve', versions: selected(e) }));
    const old = viewParty().review!.approval!;
    ok(act({ action: 'write', target: null, text: 'Changed.' }));
    ok(act({ action: 'write', target: null, text: 'A light appears.' }));
    assert.equal(act({ action: 'publish', approval: old }).kind, 'refused');
    assert.deepEqual(readPartyFeed(ctx(BLAIR), p, story)?.deliveries, []);
    assert.equal(ok(await run()).duplicate, true);
    assert.equal(models.calls.length, 1);
});

test('P11.4 PARTY-202/402/501/601/602: interrupted and length-limited alternatives cannot be approved, complete retry can', async () => {
    const e = resolved(), { ctx, p, story, act, viewParty } = e;
    const models = scripted({ narrate: [{ text: 'Partial', finish: 'length' }, { text: 'Lost', finish: 'incomplete' }, { text: 'A bell rings.' }] });
    const run = async () => {
        const v = viewParty();
        ok(await generateParty(ctx(), p, v.roundId, { action: 'generate', target: null, commandId: id(), revision: v.revision }, models, new AbortController().signal));
    };
    for (let i = 0; i < 2; i++) {
        await run();
        assert.equal(viewParty().state, 'recovery');
        assert.equal(act({ action: 'approve', versions: selected(e) }).kind, 'refused');
        assert.equal(readPartyFeed(ctx(BLAIR), p, story)!.deliveries.length, 0);
    }
    await run();
    const version = viewParty().review!.versions.find(v => v.text === 'A bell rings.')!;
    ok(act({ action: 'write', target: null, text: 'Another.' }));
    ok(act({ action: 'choose', version: version.id }));
    ok(act({ action: 'approve', versions: selected(e) }));
    const publish = { action: 'publish', approval: viewParty().review!.approval! } as const;
    const key = id(), rev = viewParty().revision;
    ok(act(publish, rev, ALEX, key));
    assert.equal(ok(act(publish, rev, ALEX, key)).duplicate, true);
    const feed = readPartyFeed(ctx(BLAIR), p, story)!;
    assert.equal(feed.deliveries.length, 1);
    assert.equal(feed.deliveries[0]!.shared, version.text);
    assert.equal(feed.deliveries[0]!.publicVersion, version.id);
    assert.equal(readPartyFeed(ctx(BLAIR), p, story, feed.deliveries[0]!.cursor)!.deliveries.length, 0);
    ok(act({ action: 'next' }));
    assert.equal(ok(act(publish, rev, ALEX, key)).duplicate, true);
    assert.equal(viewParty().number, 2);
});

test('P11.3: revoke during generation cancels staging and removes transcript access', async () => {
    const { ctx, p, story, act, viewParty } = resolved();
    const held = Promise.withResolvers<void>(), models = scripted({ narrate: { text: 'Late text.', after: held.promise } });
    const v = viewParty(), seatId = v.seats[0]!.id;
    const run = generateParty(ctx(), p, v.roundId, { action: 'generate', target: seatId, revision: v.revision, commandId: id() }, models, new AbortController().signal);
    ok(act({ action: 'revoke', seatId }));
    held.resolve();
    assert.equal((await run).kind, 'stale');
    assert.equal(viewParty().state, 'cancelled');
    assert.equal(readPartyFeed(ctx(BLAIR), p, story), null);
    assert.doesNotMatch(JSON.stringify(viewParty()), /Late text/);
});

test('P11.3: no private version or GM-only note can be copied into the shared reply', async () => {
    const e = resolved(), { ctx, p, story, act, viewParty } = e;
    const v = viewParty(), seat = v.seats[0]!.id;
    ok(act({ action: 'write', target: seat, text: 'A private flare.' }));
    for (const text of ['A PRIVATE flare.', 'Look: Private lighthouse.']) {
        assert.equal(act({ action: 'write', target: null, text }).kind, 'refused');
    }
    const models = scripted({ narrate: { text: 'The sign says A private flare.' } });
    ok(await generateParty(ctx(), p, v.roundId, { action: 'generate', target: null, revision: viewParty().revision, commandId: id() }, models, new AbortController().signal));
    assert.equal(viewParty().state, 'recovery');
    assert.equal(viewParty().review!.versions.at(-1)!.finish, 'filter');
    assert.doesNotMatch(JSON.stringify(models.calls), /flare|lighthouse/);
    assert.equal(readPartyFeed(ctx(BLAIR), p, story)!.deliveries.length, 0);
});

test('P11.4: server restart mid-generation needs explicit recovery, stale completion cannot replace the alternate', async () => {
    const e = resolved(), { ctx, p, story, act, viewParty } = e;
    const v = viewParty(), target = v.seats[0]!.id;
    const job = { action: 'generate', target, commandId: id(), revision: v.revision } as const;
    ok(act(job, job.revision, ALEX, job.commandId));
    e.store.close();
    const store = openStore(e.file);
    try {
        store.migrate(p.clock.now());
        const fresh = portsOf(store, p.ids, p.clock);
        const get = () => readParty(ctx(), fresh, story)!;
        const models = scripted({ narrate: { text: 'Only the scout sees a sail.' } });
        const run = (x: typeof job) => generateParty(ctx(), fresh, v.roundId, x, models, new AbortController().signal);
        assert.equal(get().review!.generating, true);
        assert.equal(ok(await run(job)).duplicate, true);
        assert.equal(models.calls.length, 0);
        ok(changeParty(ctx(), fresh, { kind: 'control', round: v.roundId, body: { action: 'interrupt', revision: get().revision, commandId: id() } }));
        assert.equal(get().state, 'recovery');
        ok(await run({ ...job, commandId: id(), revision: get().revision }));
        assert.equal(get().state, 'review');
        assert.equal(get().review!.versions.at(-1)!.target, target);
        assert.equal(get().review!.versions.at(-1)!.callId, models.receipts[0]!.id);
        assert.equal(JSON.parse(models.calls[0]!.messages[1]!.content).personal, 'Your action succeeded.');
        assert.doesNotMatch(JSON.stringify(models.calls), /lighthouse/);
        assert.equal(ok(await run(job)).duplicate, true);
        assert.equal(models.calls.length, 1);
    } finally { store.close(); }
});

test('P11.4 PARTY-204: newer unrelated parties cannot hide a member-owned party', () => {
    const { ctx, p, story } = room();
    for (let i = 0; i < 55; i++) {
        const other = createStory(ctx(), p, { title: 'Crew ' + i, createKey: null, template: 'blank' }).id;
        ok(changeParty(ctx(), p, { kind: 'open', story: other, body: { name: 'Other ' + i, expectedHead: viewStory(ctx(), p, other)!.head, commandId: id() } }));
    }
    assert.deepEqual(listParties(ctx(BLAIR), p).parties.map(s => s.id), [story]);
    assert.equal(listParties(ctx(), p).parties.length, 56);
});

test('P11.2: cycles block only dependent actions and stay fixed for authorized retries', () => {
    const { act, who, draft, submit, lock, viewParty } = room();
    ok(act({ action: 'seat', label: 'Pilot', account: 'Casey' }));
    ok(submit(draft())); ok(submit(draft(who), who));
    ok(act(lock));
    const [a, b] = viewParty().seats.map(s => s.id);
    const x = { action: 'resolve' as const, decisions: [decision(a!, { after: b! }), decision(b!, { after: a! })] };
    const key = id(), revision = viewParty().revision;
    ok(act(x, revision, ALEX, key));
    const result = viewParty().review!;
    assert.deepEqual(result.findings.map(f => f.outcome), ['blocked', 'blocked']);
    assert.equal(ok(act(x, revision, ALEX, key)).duplicate, true);
    assert.deepEqual(viewParty().review, result);
});

test('P13.4 public and seat destinations cannot cross, check lost receipts without redelivery and deny revoked seats', async () => {
    const e = resolved(), { p,story,ctx,act,viewParty } = e;
    const seat = viewParty().seats[0]!.id;
    ok(act({ action:'write',target:null,text:'A flag rises.' }));
    ok(act({ action:'write',target:seat,text:'Private cabin.' }));
    ok(act({ action:'approve',versions:selected(e) }));
    ok(act({ action:'publish',approval:viewParty().review!.approval! }));
    const sent: Message[] = [];
    let checks = 0;
    const route = (owner: string, target: string | null): Relay => ({
        story,owner,seat:target,identity:owner,
        send: async m => { sent.push(m); if (target) throw new Error('Receipt lost'); },
        check: async key => { checks++; return sent.some(x => x.id === key); },
    });
    const group = route(ALEX,null), direct = route(BLAIR,seat), services = { routes:[group,direct] };
    const request = (a: string) => {
        const row = readPartyFeed(ctx(a),p,story)!.deliveries[0]!;
        return { id:row.id,cursor:row.cursor,asSeat:a === BLAIR,consent:true as const };
    };
    const shared = request(ALEX), personal = request(BLAIR);
    assert.equal(await deliver(ctx(BLAIR),p,{ routes:[group] },story,personal),null);
    assert.equal(await deliver(ctx(),p,services,story,personal),null);
    assert.equal(await deliver(ctx(),p,services,story,shared),'sent');
    assert.equal(await deliver(ctx(),p,services,story,shared),'sent');
    assert.equal(sent.length,1); assert.equal(sent[0]!.personal,null);
    assert.equal(sent[0]!.shared,'A flag rises.');
    assert.equal(await deliver(ctx(BLAIR),p,services,story,personal),'unknown');
    assert.equal(await deliver(ctx(BLAIR),p,services,story,personal),'sent');
    assert.equal(sent.length,2); assert.equal(sent[1]!.personal,'Private cabin.'); assert.equal(checks,1);
    ok(act({ action:'revoke',seatId:seat }));
    assert.equal(await deliver(ctx(BLAIR),p,services,story,personal),null);
    assert.equal(sent.length,2);
    e.store.close();
});
