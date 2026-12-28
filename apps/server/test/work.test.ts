// P08.4: work after a turn, on a real SQLite file with a scripted Director. Results that come back out of order are
// planned again on the story as it is; those whose reply is gone or changed expire; and nothing changes the story
// without an event that says which work did it. Offline, with made-up people.
import test from 'node:test';
import assert from 'node:assert/strict';
import { CATALOG, directorHandlers, forkStory, saveAi, sendTurn, runAttempt, settleUnknown, stateAt, undoEvent, readWork, workHandler, workOnce, AI_DEFAULTS, MAY, notesOf, type Background, type Director } from '@cn2/application';
import { callError, type Answers, type Scripted } from '@cn2/intelligence';
import { BLAIR, NOTHING, id, op, setup, wait, read } from './play.ts';

const PROMISE = 'Robin makes a promise to fix the boat.';
const memory = (text: string, quote = 'Robin makes a promise to fix the boat'): Scripted => ({ text: JSON.stringify({ memories: [{ text, about: ['Robin Vale'], weight: 4, quote }] }) });
const BG = { settings: { background: true } } as const;
const play = (script: Record<string, Answers>) => setup({ narrate: { text: PROMISE }, extract: NOTHING, review: { text: '{"claims":[]}' }, world: { text: '{"events":[]}' }, relate: { text: '{"changes":[],"traits":[]}' }, ...script }, BG);
type E = ReturnType<typeof play>;
const kept = (e: E, branch = e.view().branch.id) => ((stateAt(e.p, branch).world['memory'] as { memories: Array<{ name: string }> }).memories ?? []).map(m => m.name);
const events = (e: E, branch = e.view().branch.id) => e.p.history.events(branch);
/** One job of the Director's, and how it ended. */
const one = (e: E, signal?: AbortSignal) => workOnce(e.p, id(), { leaseMs: 60_000, handlers: directorHandlers(e.writer, e.publish), ...(signal ? { signal } : {}) });
const gate = () => { let open = () => {}; const wait = new Promise<void>(r => { open = r; }); return { wait, open }; };
const until = async (f: () => boolean) => { for (let i = 0; i < 2000 && !f(); i++) await new Promise(r => setTimeout(r, 1)); assert.ok(f(), 'it never came to that'); };

test('a result is one event of its own that names the work, is no part of the turn, and never makes the player\'s next message stale', async () => {
    const e = play({ memory: memory('Robin promised to fix the boat.') });
    await e.turn('Will you?');
    const head = e.view().head;
    await e.work();
    assert.deepEqual(kept(e), ['Robin promised to fix the boat.']);
    const last = events(e).at(-1)!.body;
    assert.ok(last.type === 'module' && last.work === 'memory' && last.ops!.length === 1);
    const r = sendTurn(e.ctx(), e.p, e.story, { commandId: id(), expectedHead: head, text: 'Thank you.' });
    assert.equal(r.kind, 'accepted', 'sent from the page as it was before the work');
    if (r.kind === 'accepted') e.p.turns.discard(e.story, r.attemptId, 'interrupted');
    undoEvent(e.ctx(), e.p, e.story, { ...e.cmd(), seq: events(e).at(-1)!.seq }, e.publish);
    assert.deepEqual(kept(e), [], 'and it can be undone like anything else');
});

test('LLM-303, LLM-304: results that come back out of order are each planned on the story as it is then; none is lost or written twice', async () => {
    const g = gate();
    const e = play({ narrate: [{ text: PROMISE }, { text: 'Robin makes a promise to paint the door.' }], memory: (_r, n) => (n === 0 ? { ...memory('Robin promised to fix the boat.'), after: g.wait } : memory('Robin promised to paint the door.', 'Robin makes a promise to paint the door')) });
    await e.turn('Will you?');
    const first = one(e);
    await until(() => e.models.count('memory') === 1);
    await e.turn('And the door?');
    assert.equal(await one(e), 'completed');
    assert.deepEqual(kept(e), ['Robin promised to paint the door.'], 'the later one is in first');
    g.open();
    assert.equal(await first, 'completed');
    assert.deepEqual(kept(e).sort(), ['Robin promised to fix the boat.', 'Robin promised to paint the door.']);
    await e.work();
    assert.equal(kept(e).length, 2);
});

test('a result whose reply was undone, edited or taken out while it ran expires: no event, no Review, only its account', async () => {
    for (const how of ['undo', 'edit'] as const) {
        const g = gate(), e = play({ memory: { ...memory('Robin promised to fix the boat.'), after: g.wait } });
        const t = await e.turn('Will you?'), running = one(e);
        await until(() => e.models.count('memory') === 1);
        if (how === 'edit') e.edit(t.reply.id, 'Robin says nothing at all.');
        else undoEvent(e.ctx(), e.p, e.story, { ...e.cmd(), seq: events(e).at(-1)!.seq }, e.publish);
        const n = events(e).length;
        g.open();
        assert.equal(await running, 'completed');
        assert.deepEqual([events(e).length, kept(e), e.reviews()], [n, [], []], how);
    }
    // Before it ran at all, no model is asked.
    const e = play({ memory: memory('Robin promised to fix the boat.') });
    await e.turn('Will you?');
    undoEvent(e.ctx(), e.p, e.story, { ...e.cmd(), seq: events(e).at(-1)!.seq }, e.publish);
    assert.equal(await one(e), 'completed');
    assert.equal(e.models.count('memory'), 0);
});

test('nothing is written while a reply is being written: the reply commits first, and the result follows it', async () => {
    const g = gate(), e = play({ narrate: [{ text: PROMISE }, { text: 'They wait.', after: g.wait }], memory: memory('Robin promised to fix the boat.') });
    await e.turn('Will you?');
    const r = sendTurn(e.ctx(), e.p, e.story, { commandId: id(), expectedHead: e.view().head, text: 'We wait.' });
    assert.ok(r.kind === 'accepted');
    const turn = runAttempt(e.p, e.writer, e.story, r.attemptId, 'We wait.', e.publish(), new AbortController().signal), work = one(e);
    await until(() => e.models.count('memory') === 1);
    await new Promise(f => setTimeout(f, 50));
    assert.deepEqual(kept(e), []);
    g.open();
    assert.equal(await turn, 'committed', 'not made stale by the work');
    assert.equal(await work, 'completed');
    assert.deepEqual(events(e).slice(-2).map(x => x.body.type), ['turn.committed', 'module']);
    assert.deepEqual(kept(e), ['Robin promised to fix the boat.']);
});

test('work belongs to the branch its reply is on: a fork made meanwhile is not written to', async () => {
    const g = gate(), e = play({ memory: { ...memory('Robin promised to fix the boat.'), after: g.wait } });
    await e.turn('Will you?');
    const parent = e.view().branch.id, head = e.view().head, running = one(e);
    await until(() => e.models.count('memory') === 1);
    forkStory(e.ctx(), e.p, e.story, { commandId: id(), expectedHead: head, atSeq: Number(/^s(\d+)/.exec(head)![1]), makeCurrent: true }, e.publish);
    g.open();
    assert.equal(await running, 'completed');
    assert.notEqual(e.view().branch.id, parent);
    assert.deepEqual([kept(e, parent), kept(e)], [['Robin promised to fix the boat.'], []]);
});

test('the owner\'s limit or pause makes work wait and costs no tries; it goes on when it may', async () => {
    let held = true;
    const e = play({ memory: () => (held ? { error: callError('limit') } : memory('Robin promised to fix the boat.')) });
    await e.turn('Will you?');
    for (let i = 0; i < 6; i++) { assert.equal(await one(e), 'deferred'); e.clock.advance(901_000); }
    held = false;
    assert.deepEqual(readWork(e.ctx(), e.p, e.story)!.map(w => [w.what, w.state, w.tries]), [['memory', 'waiting', 0]], 'the owner can see that it waits, and why');
    assert.match(readWork(e.ctx(), e.p, e.story)![0]!.why!, /limit/i);
    assert.equal(readWork(e.ctx(BLAIR), e.p, e.story), null);
    assert.equal(await one(e), 'completed');
    assert.equal(kept(e).length, 1);
});

test('a failure that is safe to repeat is tried three times in all; one that may have been billed, once; neither changes anything', async () => {
    for (const [error, tries] of [[callError('unreachable', { retryable: true }), 3], [callError('timeout', { ambiguous: true }), 1]] as const) {
        const e = play({ memory: { error } });
        await e.turn('Will you?');
        const n = events(e).length;
        await e.work();
        assert.deepEqual([e.models.count('memory'), events(e).length, e.reviews()], [tries, n, []], error.kind);
    }
});

test('work left half done by a stopped server is not run again', async () => {
    const e = play({ memory: { ...memory('Robin promised to fix the boat.'), after: new Promise(() => {}) } });
    await e.turn('Will you?');
    const stop = new AbortController(), running = one(e, stop.signal);
    await until(() => e.models.count('memory') === 1);
    stop.abort();
    assert.equal(await running, 'lost');
    e.clock.advance(120_000);
    assert.equal(await one(e), 'idle');
    assert.equal(settleUnknown(e.p), 1);
    assert.match(readWork(e.ctx(), e.p, e.story)![0]!.why!, /may have been billed/);
    await e.work();
    assert.deepEqual([e.models.count('memory'), kept(e)], [1, []]);
});

test('turned off, no work is asked for, and what was waiting is let go', async () => {
    const e = play({ memory: memory('Robin promised to fix the boat.') });
    await e.turn('Will you?');
    saveAi(e.ctx(), e.p, e.story, { ...AI_DEFAULTS, background: false });
    await e.work();
    await e.turn('Will you?');
    await e.work();
    assert.equal(e.models.count('memory'), 0);
});

test('work waits until its reply has been read', async () => {
    const e = play({ extract: [{ text: 'no idea' }, NOTHING], memory: memory('Robin promised to fix the boat.') });
    await e.turn('Will you?');
    assert.equal(e.models.count('memory'), 0);
    await e.work();
    assert.deepEqual([e.models.count('extract'), kept(e).length], [2, 1], 'read on the second try, and only then thought about');
});

test('what each kind of work may do by itself is a short fixed list; anything else is held for the owner, and what no longer fits is dropped with a reason', async () => {
    const e = play({ memory: memory('unused') });
    await e.turn('Will you?');
    const rogue: Director = { ...e.writer, background: async () => ({ kind: 'proposed', review: [], note: null, trace: { manifest: null, steps: [], edits: [], notes: [] },
        ops: [op('clock.advance', { minutes: 600 }), op('memory.add', { text: 'Robin promised to fix the boat.' }), op('memory.add', { text: 'x', about: ['Nobody Here'] })] }) };
    assert.equal(await workOnce(e.p, 'w', { leaseMs: 60_000, handlers: { work: workHandler(rogue, e.publish) } }), 'completed');
    assert.equal(e.now().slice(0, 16), '2026-03-02T15:01');
    assert.equal(kept(e).length, 1);
    assert.deepEqual(e.reviews().map(r => [r.finding.kind, r.finding.ops[0]!.kind, r.source]), [['held', 'clock.advance', 'memory']]);
    // Every operation on the list exists, and none moves the player, money, the clock or what someone agreed to.
    const known = new Set(CATALOG.modules.flatMap(m => Object.keys(m.commands)));
    for (const [work, may] of Object.entries(MAY)) for (const k of may.kinds) { assert.ok(known.has(k), `${work}: ${k}`); assert.doesNotMatch(k, /^(clock|money|consent|place|scene|item|knowledge|encounter)\./, `${work}: ${k}`); }
});

test('every kind of work has its entry, and one that only advises may change nothing', () => {
    const advise: Background[] = ['scene', 'campaign', 'simulate', 'summary', 'fans', 'posts'];
    for (const w of advise) assert.deepEqual(MAY[w].kinds, [], w);
    assert.equal(Object.keys(MAY).length, 13);
});

test('a chapter\'s summary is a note beside the story, read by the narrator, and stands only while its lines do', async () => {
    const e = play({ narrate: (_r, n) => ({ text: `They sort box ${n}.` }), summary: { text: JSON.stringify({ sentences: [{ text: 'They sorted boxes.', lines: [2] }] }) }, campaign: { text: '{"hooks":[]}' } });
    const first = await e.turn('We sort.');
    for (let i = 0; i < 12; i++) { await e.turn('We sort on.'); await e.work(); }
    assert.equal(e.models.count('summary'), 1);
    const n = events(e).length, notes = () => { const b = e.view().branch.id, s = stateAt(e.p, b); return notesOf(e.p, b, s).filter(x => x.kind === 'summary'); };
    assert.match(notes()[0]!.text, /^They sorted boxes\./);
    assert.equal(events(e).length, n, 'no event');
    await e.turn('And on.');
    assert.match(e.models.calls.filter(c => c.purpose === 'narrate').at(-1)!.messages.map(m => m.content).join('\n'), /They sorted boxes\./);
    e.edit(first.reply.id, 'They burn the boxes.');
    assert.deepEqual(notes(), [], 'a line under it changed');
});

test('the fan page\'s autopilot runs with the turn: listed, done after its wait, paid for, reported once, and undone with the turn', async () => {
    const e = setup({ narrate: { text: 'An hour passes.' }, extract: read(wait(61, 'An hour passes.')), review: { text: '{"claims":[]}' } });
    const media = () => e.state().world['media'] as { autopilot: { queue: Array<{ id: string; ask: boolean }>; log: Array<{ text: string }>; mentioned?: string }; outlets: Record<string, { promos?: unknown[] }> };
    const cents = () => Object.values((e.state().world['money'] as { accounts: Record<string, { cents: number }> }).accounts)[0]!.cents;
    e.run(op('money.account', { name: 'Checking', owner: 'Sam Reed', cents: 100_000 }), op('money.debt', { debt: 'Rent', cents: 40_000, due: '2026-03-02T16:30' }),
        op('media.outlet', { name: 'Fansite', registered: true, handle: 'latenight', priceCents: 1500 }), op('media.audience', { outlet: 'Fansite', discovery: 1000, promoViews: 1000 }), op('media.fans', { outlet: 'Fansite' }),
        op('media.marketing', { outlet: 'Fansite', sites: [{ name: 'Big Board', reach: 1, follow: 1, sub: 1, buy: 1, fatigue: 1 }] }), op('media.social', { site: 'Big Board', handle: 'latenight' }),
        op('media.autopilot', { on: true, voice: 'Robin Vale', parts: { requests: 'off', bigRequests: 'off', replies: 'off' } }), op('media.project', { title: 'Harbor walk' }), op('media.release', { project: 'Harbor walk', outlet: 'Fansite' }));
    await e.turn('We wait.');
    assert.deepEqual(media().autopilot.queue.map(q => [q.id.split(':')[0], q.ask]), [['promo', false]], 'on the list, not done');
    assert.equal(cents(), 100_000);
    await e.turn('We wait.');
    assert.equal(cents(), 60_000, 'the rent came due');
    assert.match(media().autopilot.log.at(-1)!.text, /^paid rent \(\$400\) from Checking/);
    const told = await e.turn('We wait.');
    assert.equal(media().autopilot.queue.length, 0, 'two hours on the list, then done');
    assert.equal(Object.values(media().outlets)[0]!.promos!.length, 1);
    const prompts = () => e.models.calls.filter(c => c.purpose === 'narrate').map(c => c.messages.map(m => m.content).join('\n'));
    assert.equal(prompts().filter(t => /Robin can mention it/.test(t)).length, 1, 'told once');
    assert.ok(media().autopilot.mentioned);
    undoEvent(e.ctx(), e.p, e.story, { ...e.cmd(), seq: events(e).find(x => x.body.type === 'turn.committed' && x.body.reply.occurrence === told.reply.id)!.seq }, e.publish);
    assert.deepEqual([media().autopilot.queue.length, Object.values(media().outlets)[0]!.promos?.length ?? 0], [1, 0], 'the post was never made');
});
