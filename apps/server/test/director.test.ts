// P08.3: a turn through the whole pipeline on a real SQLite file, with scripted models: what a reply changed is read,
// staged and committed with its text; what does not fit waits for a person; and a reading that failed, was cut, or came
// too late never replaces what was there. Offline, with made-up people. Names like LLM-301 and ST-402 are the
// historical scenarios these stand for (registers/historical-scenarios.csv, historical-tests.csv).
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import {
    CATALOG, TRIES, applyReview, askToRead, changeModules, createStory, directorHandlers, dismissReview, editLine, forkStory, handlers, keepDraft, openReviews, previewReview, readAi, readTrace, runAttempt, runCommand,
    restoreRevision, saveAi, sendTurn, settleUnknown, stateAt, turnStatus, undoEvent, viewStory, workOnce, AI_DEFAULTS, type AiSettings, type StoredEvent,
} from '@cn2/application';
import { callError, director, scripted, timeEdits, undoEdits, type Answers, type Double } from '@cn2/intelligence';
import { openStore, portsOf } from '@cn2/persistence';
import { fakeClock, testContext } from '@cn2/testkit';

const ALEX = '00000000-0000-4000-8000-0000000000a1', BLAIR = '00000000-0000-4000-8000-0000000000b2';
type Operation = { kind: string; schema: number; payload: unknown };
const id = () => crypto.randomUUID();
/** Every module at its newest version; each operation at the schema that version takes. */
const SCHEMA = new Map(CATALOG.modules.flatMap(m => Object.entries(m.commands).map(([k, c]) => [k, c.schema] as const)));
const op = (kind: string, payload: unknown): Operation => ({ kind, schema: SCHEMA.get(kind) ?? 1, payload });
const mk = (name: string, who: string) => op('item.create', { name, holder: { kind: 'carried', ref: who }, owner: who });
const nowOf = (world: Record<string, unknown>) => CATALOG.get('clock', CATALOG.versions('clock').at(-1)!)!.selectors['at']!(world['clock']) as string;
const FILE = () => join(mkdtempSync(join(tmpdir(), 'cn2-dir-')), 'c.sqlite');
type Op = { kind: string; payload: object; quote: string; status?: string };
const read = (...ops: Op[]) => ({ text: JSON.stringify({ ops, nothing: !ops.length }) });
const NOTHING = read();
const wait = (minutes: number, quote: string): Op => ({ kind: 'clock.advance', payload: { minutes }, quote });

/** A story with Sam (the player's) and Robin in a kitchen at 15:01, a blue mug in Robin's hands. */
function setup(script: Record<string, Answers>, opts: { settings?: Partial<AiSettings>; file?: string } = {}) {
    const store = openStore(opts.file ?? FILE()), clock = fakeClock('2026-06-01T09:00:00.000Z');
    store.migrate(clock.now());
    for (const [who, name] of [[ALEX, 'Alex'], [BLAIR, 'Blair']] as const) if (!store.accounts.byId(who)) store.accounts.create({ id: who, name, passwordHash: 'x', authEpoch: 1, disabled: false, createdAt: clock.now().toISOString() });
    const p = portsOf(store, { next: id }, clock), ctx = (who = ALEX) => testContext(who, clock), sent: StoredEvent[] = [];
    const publish = () => (e: StoredEvent) => { sent.push(e); };
    const models: Double = scripted(script), writer = director({ models, catalog: CATALOG });
    const story = createStory(ctx(), p, { title: 'Kitchen', createKey: null, template: 'blank' }).id;
    const settings: AiSettings = { ...AI_DEFAULTS, background: false, ...opts.settings };
    saveAi(ctx(), p, story, settings);
    const view = () => viewStory(ctx(), p, story)!, cmd = () => ({ commandId: id(), expectedHead: view().head });
    const run = (...ops: Operation[]) => { const r = runCommand(ctx(), p, story, { ...cmd(), ops }, publish); assert.equal(r.kind, 'committed', JSON.stringify(r)); };
    const have = new Set(view().modules.installed.map(m => m.id)), all = [...new Set(CATALOG.modules.map(m => m.id))].map(m => ({ id: m, version: CATALOG.versions(m).at(-1)! }));
    const up = changeModules(ctx(), p, story, { ...cmd(), action: 'update', modules: all.filter(m => have.has(m.id)) }, publish);
    assert.equal(up.kind, 'committed', JSON.stringify(up));
    for (let i = 0, rest = all.filter(m => !have.has(m.id)); i < rest.length; i += 60) { const c = changeModules(ctx(), p, story, { ...cmd(), action: 'install', modules: rest.slice(i, i + 60) }, publish); assert.equal(c.kind, 'committed', JSON.stringify(c)); }
    run(op('actor.create', { name: 'Sam Reed' }), op('actor.create', { name: 'Robin Vale' }), op('place.create', { name: 'Kitchen' }), op('place.create', { name: 'Gallery' }),
        op('place.move', { actor: 'Sam Reed', to: 'Kitchen' }), op('place.move', { actor: 'Robin Vale', to: 'Kitchen' }), op('scene.player', { actor: 'Sam Reed' }), op('clock.begin', { at: '2026-03-02T15:01' }),
        mk('blue mug', 'Robin Vale'));
    const file = opts.file ?? '';
    const e = {
        file, store, p, clock, ctx, publish, models, writer, story, sent, view, cmd, run, settings,
        state: () => stateAt(p, view().branch.id),
        now: () => nowOf(stateAt(p, view().branch.id).world),
        holder: () => { const s = stateAt(p, view().branch.id).world, i = Object.values((s['item'] as { items: Record<string, { name: string; holder: { id: string } | null }> }).items)[0]!; return (s['actor'] as { actors: Record<string, { name: string }> }).actors[i.holder?.id ?? '']?.name ?? null; },
        async turn(text: string, signal = new AbortController().signal, who = ALEX) {
            const c = { commandId: id(), expectedHead: view().head, text }, r = sendTurn(ctx(who), p, story, c);
            assert.equal(r.kind, 'accepted', JSON.stringify(r));
            if (r.kind !== 'accepted') throw new Error();
            const outcome = await runAttempt(p, writer, story, r.attemptId, text, publish(), signal);
            return { outcome, attemptId: r.attemptId, commandId: c.commandId, reply: view().messages.at(-1)! };
        },
        /** The worker until it has nothing left to do now; `later` also waits out delays. */
        async work(later = true) {
            const hs = { ...handlers, ...directorHandlers(writer, publish) }, done: string[] = [];
            for (let i = 0, idle = 0; i < 2000 && idle < (later ? 8 : 1); i++) {
                const r = await workOnce(p, 'w', { leaseMs: 60_000, handlers: hs });
                if (r === 'idle') { idle++; if (later) clock.advance(60_000); } else { idle = r === 'deferred' ? idle : 0; done.push(r); if (r === 'deferred') clock.advance(10_000); }
            }
            return done;
        },
        edit: (occ: string, text: string) => { const r = editLine(ctx(), p, story, occ, { ...cmd(), text }, publish); assert.equal(r.kind, 'committed', JSON.stringify(r)); },
        reviews: () => openReviews(ctx(), p, story)!,
        unread: () => readAi(ctx(), p, story)!.unread,
    };
    return e;
}

test('a turn commits its text and what it changed as one event, and undo takes back both', async () => {
    const e = setup({ narrate: { text: 'Robin hands Sam the blue mug. "Careful, it is hot."' }, extract: read({ kind: 'item.give', payload: { item: 'blue mug', to: 'Sam Reed' }, quote: 'Robin hands Sam the blue mug' }), review: { text: '{"claims":[]}' } });
    const before = e.view();
    const t = await e.turn('I hold out my hand for the mug.');
    assert.equal(t.outcome, 'committed');
    assert.equal(e.holder(), 'Sam Reed');
    const events = e.p.history.events(e.view().branch.id), last = events.at(-1)!;
    assert.equal(events.length, Number(/^s(\d+)/.exec(before.head)![1]) + 1, 'one event');
    assert.ok(last.body.type === 'turn.committed' && last.body.events!.some(x => x.type.startsWith('item.')));
    undoEvent(e.ctx(), e.p, e.story, { ...e.cmd(), seq: last.seq }, e.publish);
    assert.equal(e.holder(), 'Robin Vale');
    assert.equal(e.view().messages.length, before.messages.length, 'the text went with it');
    const undo = e.p.history.events(e.view().branch.id).at(-1)!.seq;
    undoEvent(e.ctx(), e.p, e.story, { ...e.cmd(), seq: undo }, e.publish);
    assert.equal(e.holder(), 'Sam Reed');
    assert.equal(e.models.count('extract'), 1, 'redo needs no model');
    await e.work();
    assert.equal(e.models.count('extract'), 1);
});

test('G01: a consistent or an unknown verdict that carries a deletion changes nothing, and no fact is made', async () => {
    const reply = 'She glances at the photo album. "We should frame that one."';
    for (const verdict of ['consistent', 'unknown']) {
        const e = setup({ narrate: { text: reply }, extract: NOTHING, review: { text: JSON.stringify({ claims: [{ quote: 'She glances at the photo album.', verdict, cite: 'now/time', why: 'insufficient evidence: delete', replace: '' }] }) } });
        const world = JSON.stringify(e.state().world), t = await e.turn('I look around.');
        assert.equal(t.reply.text, reply);
        assert.equal(JSON.stringify(e.state().world), world, `${verdict}: no fact was made`);
        assert.deepEqual(e.reviews(), []);
        assert.ok(readTrace(e.ctx(), e.p, e.story, t.attemptId)!.trace.steps.some(s => s.role === 'review' && s.dropped.some(d => d.includes(verdict))), 'the veto is on record');
    }
    // A contradiction without a fact behind it is no correction either.
    const e = setup({ narrate: { text: reply }, extract: NOTHING, review: { text: JSON.stringify({ claims: [{ quote: 'photo album', verdict: 'contradicted', cite: 'made/up', replace: 'shoebox' }] }) } });
    assert.equal((await e.turn('I look around.')).reply.text, reply);
});

test('G02: arrival and greeting survive a jump to Tuesday 11:00; a plan alone leaves the clock', async () => {
    const reply = 'Tuesday, eleven o\'clock. Sam walks into the gallery. "Welcome, you made it!" Robin says.';
    const e = setup({
        narrate: [{ text: reply }, { text: '"See you then," Robin says.' }],
        extract: [read(
            { kind: 'clock.advance', payload: { minutes: 1199 }, quote: 'Tuesday, eleven o\'clock.' }, { kind: 'place.move', payload: { actor: 'Sam Reed', to: 'Gallery' }, quote: 'Sam walks into the gallery.' },
            { kind: 'place.move', payload: { actor: 'Robin Vale', to: 'Gallery' }, quote: 'Sam walks into the gallery. "Welcome, you made it!" Robin says.' }),
        read({ kind: 'clock.advance', payload: { minutes: 1440 }, quote: 'I will come again tomorrow at eleven', status: 'planned' })],
        review: { text: '{"claims":[]}' },
    });
    assert.equal((await e.turn('Tuesday, 11:00: the tour.')).reply.text, reply, 'arrival and greeting stand');
    assert.equal(e.now().slice(0, 16), '2026-03-03T11:00');
    assert.equal(e.view().world.entities.find(x => x.name === 'Sam Reed')!.place, e.view().world.places.find(x => x.name === 'Gallery')!.id);
    await e.turn('I will come again tomorrow at eleven.');
    assert.equal(e.now().slice(0, 16), '2026-03-03T11:00', 'a plan moves nothing');
});

test('G04: 15:01 and forty minutes: the time given as now becomes 15:41, the remembered one stays, and undo takes back state and prose', async () => {
    const draft = 'They talk for forty minutes. She remembers that at 15:01 she had texted him. "It\'s 15:01 now," she says.';
    const e = setup({ narrate: { text: draft }, extract: read(wait(40, 'They talk for forty minutes.')), review: { text: '{"claims":[]}' } });
    const before = e.view().messages.length, t = await e.turn('We keep talking.');
    assert.equal(t.reply.text, 'They talk for forty minutes. She remembers that at 15:01 she had texted him. "It\'s 15:41 now," she says.');
    assert.equal(e.now().slice(0, 16), '2026-03-02T15:41');
    const trace = readTrace(e.ctx(), e.p, e.story, t.attemptId)!.trace;
    assert.equal(undoEdits(t.reply.text, trace.edits), draft, 'the correction reverses');
    assert.equal(e.p.turns.status(e.story, ALEX, t.commandId)!.text, draft, 'and the draft is kept as it was');
    undoEvent(e.ctx(), e.p, e.story, { ...e.cmd(), seq: e.p.history.events(e.view().branch.id).at(-1)!.seq }, e.publish);
    assert.deepEqual([e.now().slice(0, 16), e.view().messages.length], ['2026-03-02T15:01', before]);
});

test('LLM-203: a countdown is no statement of the time, and is never corrected by itself', () => {
    const c = [{ op: op('clock.advance', { minutes: 10 }), quote: 'They wait.', beat: 0 }];
    assert.deepEqual(timeEdits('They wait. "I need to call the garage in ten minutes," she says. "In 15 minutes, then."', '2026-03-02T15:01', c), []);
});

test('LLM-104: the same clock advance twice in one answer counts once', async () => {
    const e = setup({ narrate: { text: 'They wait half an hour.' }, extract: read(wait(30, 'They wait half an hour.'), wait(30, 'They wait half an hour')) });
    await e.turn('We wait.');
    assert.equal(e.now().slice(0, 16), '2026-03-02T15:31');
});

test('a change the story refuses is held for the owner, who can preview and apply or dismiss it; one kept back never brings its neighbours down', async () => {
    const e = setup({ narrate: { text: 'Robin hands Sam the red cup and they wait ten minutes.' }, extract: read({ kind: 'item.give', payload: { item: 'red cup', to: 'Sam Reed' }, quote: 'Robin hands Sam the red cup' }, wait(10, 'they wait ten minutes')) });
    await e.turn('I wait.');
    assert.equal(e.now().slice(0, 16), '2026-03-02T15:11', 'the good one went in');
    const [r] = e.reviews();
    assert.ok(r && r.finding.kind === 'held' && /red cup/.test(r.finding.why), JSON.stringify(r));
    assert.equal(previewReview(e.ctx(), e.p, e.story, r.id, e.view().head).kind, 'refused', 'there is still no red cup');
    e.run(mk('red cup', 'Robin Vale'));
    const seen = previewReview(e.ctx(), e.p, e.story, r.id, e.view().head);
    assert.equal(seen.kind, 'preview');
    const c = e.cmd(), done = applyReview(e.ctx(), e.p, e.story, r.id, c, e.publish);
    assert.equal(done.kind, 'committed');
    assert.deepEqual(applyReview(e.ctx(), e.p, e.story, r.id, c, e.publish), { ...done, duplicate: true }, 'a retry gets the first result');
    assert.equal(applyReview(e.ctx(), e.p, e.story, r.id, e.cmd(), e.publish).kind, 'refused', 'once');
    assert.deepEqual(e.reviews(), []);
});

test('LLM-001, LLM-101, LLM-202: an answer that cannot be read, or holds nothing usable, is a failure and changes nothing', async () => {
    for (const bad of ['I think nothing changed.', '{"ops":[{"foo":1},{"bar":2}]}', JSON.stringify({ ops: [{ kind: 'nonsense.do', payload: {}, quote: 'They wait.' }] })]) {
        const e = setup({ narrate: { text: 'They wait.' }, extract: { text: bad } });
        const t = await e.turn('We wait.');
        assert.equal(t.outcome, 'committed', 'the text stands');
        assert.equal(e.unread(), 1, `${bad}: not read, and said so`);
        const last = e.p.history.events(e.view().branch.id).at(-1)!.body;
        assert.ok(last.type === 'turn.committed' && last.tracked === false && !last.events);
    }
});

test('LLM-006, ST-301, ST-403, ST-602: three tries, however often the worker looks or the server restarts; then a person, and only a person, asks again', async () => {
    const file = FILE(), e = setup({ narrate: { text: 'They wait an hour.' }, extract: (_r, n) => (n < 5 ? { text: 'no idea' } : read(wait(60, 'They wait an hour.'))) }, { file });
    const t = await e.turn('We wait.');
    await e.work(); await e.work();
    assert.equal(e.models.count('extract'), TRIES);
    const [r] = e.reviews();
    assert.equal(r!.finding.kind, 'untracked');
    // Another server on the same file sees the same count.
    const again = openStore(file), p2 = portsOf(again, { next: id }, e.clock);
    for (let i = 0; i < 10; i++) await workOnce(p2, 'w2', { leaseMs: 60_000, handlers: directorHandlers(e.writer, e.publish) });
    assert.equal(e.models.count('extract'), TRIES);
    again.close();
    assert.equal(askToRead(e.ctx(), e.p, e.story, t.reply.id).kind, 'queued');
    await e.work();
    assert.equal(e.now().slice(0, 16), '2026-03-02T16:01', 'asked again, it was read');
    assert.deepEqual([e.unread(), e.reviews().length], [0, 0], 'and nothing is left to decide');
});

test('ST-405, ST-502: a new or changed reply with the same words starts its own three tries', async () => {
    const e = setup({ narrate: { text: 'They wait.' }, extract: { text: 'no idea' } });
    const a = await e.turn('We wait.');
    await e.work();
    assert.equal(e.models.count('extract'), 3);
    await e.turn('We wait.');
    await e.work();
    assert.equal(e.models.count('extract'), 6, 'an identical line is another line');
    e.edit(a.reply.id, 'They wait a while.');
    await e.work();
    assert.equal(e.models.count('extract'), 9, 'an edit starts afresh');
});

test('dismissing a reply that could not be read records that it changed nothing', async () => {
    const e = setup({ narrate: { text: 'They wait.' }, extract: { text: 'no idea' } });
    await e.turn('We wait.');
    await e.work();
    const r = e.reviews()[0]!, c = e.cmd();
    assert.equal(dismissReview(e.ctx(), e.p, e.story, r.id, c, e.publish).kind, 'committed');
    assert.deepEqual([e.unread(), e.reviews().length], [0, 0]);
});

test('LLM-201, LLM-301, LLM-401: a changed reply read again in part, or refused whole, keeps what it changed before; "nothing" said outright counts', async () => {
    const e = setup({
        narrate: { text: 'They wait an hour.' },
        extract: [read(wait(60, 'They wait an hour.')),
            read(wait(5, 'They wait'), { kind: 'item.give', payload: { item: 'green cup', to: 'Sam Reed' }, quote: 'Robin passes the green cup' }), // refused in part
            read({ kind: 'item.give', payload: { item: '', to: 'Nobody' }, quote: 'Robin passes' }), // refused whole
            NOTHING],
    });
    const t = await e.turn('We wait.');
    for (const text of ['They wait, and Robin passes the green cup.', 'They wait; Robin passes.']) {
        e.edit(t.reply.id, text);
        await e.work();
        assert.equal(e.now().slice(0, 16), '2026-03-02T16:01', text);
        assert.match(e.reviews().at(-1)!.finding.why, /stays as it was/);
    }
    e.edit(t.reply.id, 'They look at each other.');
    await e.work();
    assert.equal(e.now().slice(0, 16), '2026-03-02T15:01', 'an honest nothing takes the hour back');
    assert.deepEqual(e.reviews(), [], 'and what was open about earlier words has expired');
});

test('LLM-308, LLM-402, LLM-502, LLM-601: an answer that was cut, filtered or left incomplete is never used, however well-formed', async () => {
    for (const finish of ['length', 'filter', 'incomplete'] as const) {
        const e = setup({ narrate: { text: 'They wait an hour.' }, extract: [read(wait(60, 'They wait an hour.')), { ...NOTHING, finish }] });
        const t = await e.turn('We wait.');
        e.edit(t.reply.id, 'They wait an hour, in silence.');
        await e.work();
        assert.equal(e.now().slice(0, 16), '2026-03-02T16:01', finish);
    }
});

test('LLM-302: 59, 60, 61 and 205 changes in one reply: none is lost without a word', async () => {
    for (const n of [59, 60, 61, 205]) {
        const ops = Array.from({ length: n }, (_, i): Op => ({ kind: 'item.create', payload: { name: `token ${i}`, holder: { kind: 'carried', ref: 'Sam Reed' }, owner: 'Sam Reed' }, quote: 'a bag of tokens' }));
        const e = setup({ narrate: { text: 'Robin tips out a bag of tokens.' }, extract: read(...ops) });
        await e.turn('I wait.');
        const have = Object.keys((e.state().world['item'] as { items: object }).items).length - 1;
        assert.equal(have + e.reviews().length, n, `${n}: ${have} in, ${e.reviews().length} waiting`);
        assert.equal(have, Math.min(n, 200));
    }
});

test('ST-001, ST-203: an edit there and back keeps the reply\'s own changes once, without asking the model again', async () => {
    const e = setup({ narrate: [{ text: 'They wait five minutes.' }, { text: 'They wait ten minutes.' }], extract: req => (/five/.test(req.messages.at(-1)!.content.split('<reply>')[1]!) ? read(wait(5, 'They wait five minutes.')) : read(wait(10, 'They wait ten minutes.'))) });
    const a = await e.turn('First.');
    const b = await e.turn('Second.');
    assert.equal(e.now().slice(0, 16), '2026-03-02T15:16');
    const first = e.view().messages.find(m => m.id === a.reply.id)!.revision!;
    e.edit(a.reply.id, 'They wait ten minutes.');
    await e.work();
    assert.equal(e.now().slice(0, 16), '2026-03-02T15:21', 'the first line now counts ten, the later one its own ten');
    const calls = e.models.count('extract');
    restoreRevision(e.ctx(), e.p, e.story, a.reply.id, { ...e.cmd(), revision: first }, e.publish);
    await e.work();
    assert.equal(e.now().slice(0, 16), '2026-03-02T15:16');
    assert.equal(e.models.count('extract'), calls, 'the same words were read before');
    undoEvent(e.ctx(), e.p, e.story, { ...e.cmd(), seq: e.p.history.events(e.view().branch.id).find(x => x.body.type === 'turn.committed' && x.body.reply.occurrence === b.reply.id)!.seq }, e.publish);
    assert.equal(e.now().slice(0, 16), '2026-03-02T15:06', 'only the first line\'s five are left');
});

test('ST-002, ST-201, ST-302, ST-402, ST-501, ST-601: 19 to 41 unread replies are read oldest first, each on the state the one before left', async () => {
    for (const n of [19, 20, 21, 41]) {
        let down = true;
        // Reply i hands the mug to the other person: read out of order, every second one would be refused.
        const e = setup({
            narrate: (_r, i) => ({ text: i % 2 ? `Sam hands Robin the blue mug (${i}).` : `Robin hands Sam the blue mug (${i}).` }),
            extract: req => {
                if (down) return { error: callError('bad-request', { retryable: false }) };
                const reply = /<reply>\n?([\s\S]*?)\n?<\/reply>/.exec(req.messages.at(-1)!.content)![1]!, to = reply.startsWith('Sam') ? 'Robin Vale' : 'Sam Reed';
                return read({ kind: 'item.give', payload: { item: 'blue mug', to }, quote: reply.trim() });
            },
        });
        const lines: string[] = [];
        for (let i = 0; i < n; i++) lines.push((await e.turn('Go on.')).reply.id);
        assert.equal(e.unread(), n);
        down = false;
        for (const l of [...lines].reverse()) askToRead(e.ctx(), e.p, e.story, l); // asked newest first
        // Two workers at once.
        await Promise.all([e.work(), e.work()]);
        assert.equal(e.unread(), 0, `${n}: none is left behind`);
        assert.equal(e.holder(), n % 2 ? 'Sam Reed' : 'Robin Vale');
        assert.deepEqual(e.reviews().map(r => r.finding.why), [], 'and nothing was refused on the way');
    }
});

test('LLM-501, ST-303, ST-404: what was read from words since changed touches neither the story nor Review', async () => {
    let go = () => {}, started = () => {};
    const gate = new Promise<void>(r => { go = r; }), begun = new Promise<void>(r => { started = r; });
    const e = setup({
        narrate: { text: 'They wait an hour.' },
        extract: (_r, n) => {
            if (n === 0) return { text: 'no idea' };
            if (n === 1) { started(); return { ...read(wait(60, 'They wait'), { kind: 'item.give', payload: { item: 'green cup', to: 'Sam Reed' }, quote: 'They wait' }), after: gate }; }
            return NOTHING;
        },
    });
    const t = await e.turn('We wait.');
    const working = e.work();
    await begun;
    e.edit(t.reply.id, 'They look up.');
    go();
    await working;
    assert.equal(e.now().slice(0, 16), '2026-03-02T15:01');
    assert.deepEqual(e.reviews(), []);
    assert.equal(e.unread(), 0, 'the new words were read instead');
});

test('ST-202: a fork reads its own copy of an unread reply, and the parent keeps its own', async () => {
    let down = true;
    const e = setup({ narrate: { text: 'They wait an hour.' }, extract: () => (down ? { error: callError('bad-request', { retryable: false }) } : read(wait(60, 'They wait an hour.'))) });
    const t = await e.turn('We wait.'), parent = e.view().branch.id, head = e.view().head;
    forkStory(e.ctx(), e.p, e.story, { commandId: id(), expectedHead: head, atSeq: Number(/^s(\d+)/.exec(head)![1]), makeCurrent: true }, e.publish);
    down = false;
    askToRead(e.ctx(), e.p, e.story, t.reply.id);
    await e.work();
    assert.equal(e.now().slice(0, 16), '2026-03-02T16:01');
    assert.equal(nowOf(stateAt(e.p, parent).world).slice(0, 16), '2026-03-02T15:01', 'the parent never changes');
});

test('ENG-311: an unread reply is still reported after fifty more turns', async () => {
    const e = setup({ narrate: { text: 'They wait.' }, extract: (_r, n) => (n === 0 ? { error: callError('bad-request', { retryable: false }) } : NOTHING) });
    await e.turn('We wait.');
    for (let i = 0; i < 55; i++) await e.turn('Go on.');
    assert.equal(e.unread(), 1);
    assert.equal(e.reviews()[0]!.finding.kind, 'untracked');
});

test('LLM-205: a reply that broke off is saved only when its player keeps it, and is then read once', async () => {
    const e = setup({ narrate: { text: 'They wait an hour. Then Robin', finish: 'length' }, extract: read(wait(60, 'They wait an hour.')) });
    const n = e.view().messages.length, t = await e.turn('We wait.');
    assert.equal(t.outcome, 'discarded');
    assert.equal(e.view().messages.length, n);
    await e.work();
    assert.deepEqual([e.models.count('extract'), e.now().slice(0, 16)], [0, '2026-03-02T15:01']);
    const s = turnStatus(e.ctx(), e.p, e.story, t.commandId);
    assert.ok(s.kind === 'turn' && s.reason === 'incomplete' && s.text === 'They wait an hour. Then Robin' && s.message);
    const c = e.cmd();
    assert.equal(keepDraft(e.ctx(), e.p, e.story, { ...c, turn: t.commandId }, e.publish).kind, 'committed');
    assert.equal(keepDraft(e.ctx(), e.p, e.story, { ...e.cmd(), turn: t.commandId }, e.publish).kind, 'refused', 'once');
    await e.work();
    assert.deepEqual([e.models.count('extract'), e.now().slice(0, 16), e.view().messages.length], [1, '2026-03-02T16:01', n + 2]);
    // A draft from before something else happened is no longer the next thing.
    const late = await e.turn('We wait.');
    e.run(op('clock.advance', { minutes: 1 }));
    assert.equal(keepDraft(e.ctx(), e.p, e.story, { ...e.cmd(), turn: late.commandId }, e.publish).kind, 'refused');
});

test('stopping at any point commits nothing, and the draft is kept', async () => {
    for (const at of ['narrate', 'review'] as const) {
        const stop = new AbortController(), never = new Promise<void>(() => {});
        const hold = () => { setTimeout(() => stop.abort(), 5); return { text: at === 'review' ? '{"claims":[]}' : 'They wait.', after: never }; };
        const e = setup({ narrate: at === 'narrate' ? hold : { text: 'They wait an hour.' }, extract: read(wait(60, 'They wait an hour.')), review: at === 'review' ? hold : { text: '{"claims":[]}' } });
        const head = e.view().head, t = await e.turn('We wait.', stop.signal);
        assert.equal(t.outcome, 'discarded', at);
        assert.deepEqual([e.view().head, e.now().slice(0, 16)], [head, '2026-03-02T15:01']);
        if (at === 'review') assert.equal(e.p.turns.status(e.story, ALEX, t.commandId)!.text, 'They wait an hour.');
    }
});

test('the spending limit stops a turn with its reason, and nothing weaker is written instead', async () => {
    const e = setup({ narrate: { error: callError('limit', { message: 'Today\'s limit of 5 calls is reached.' }) }, extract: NOTHING });
    const t = await e.turn('We wait.'), s = turnStatus(e.ctx(), e.p, e.story, t.commandId);
    assert.ok(s.kind === 'turn' && s.status === 'discarded' && s.reason === 'limit' && /limit/.test(s.message ?? ''));
    assert.equal(e.models.count('extract'), 0);
    const d = e.sent.find(x => x.type === 'discarded');
    assert.ok(d?.type === 'discarded' && /limit/.test(d.data.message ?? ''), 'open pages are told why');
});

test('a shared story: no draft is shown before it is checked, and only the owner sees a stopped draft, Review or a turn\'s account', async () => {
    const e = setup({ narrate: [{ text: 'They wait an hour, and Robin says nothing about it.' }, { text: 'They wait, and', finish: 'length' }], extract: read(wait(60, 'They wait an hour')) }, { file: FILE() });
    assert.equal(e.p.stories.members(e.story), 1);
    await e.turn('We wait.');
    assert.ok(e.sent.some(x => x.type === 'token'), 'alone, the owner reads along');
    const db = new DatabaseSync(e.file);
    db.prepare("INSERT INTO story_members (story_id, account_id, role) VALUES (?, ?, 'player')").run(e.story, BLAIR);
    db.close();
    e.sent.length = 0;
    const t = await e.turn('We wait.', undefined, BLAIR);
    assert.equal(t.outcome, 'discarded');
    assert.equal(e.sent.some(x => x.type === 'token'), false);
    const mine = turnStatus(e.ctx(BLAIR), e.p, e.story, t.commandId);
    assert.ok(mine.kind === 'turn' && mine.text === '');
    assert.equal(keepDraft(e.ctx(BLAIR), e.p, e.story, { ...e.cmd(), turn: t.commandId }, e.publish).kind, 'refused');
    assert.equal(openReviews(e.ctx(BLAIR), e.p, e.story), null);
    assert.equal(readTrace(e.ctx(BLAIR), e.p, e.story, t.attemptId), null);
    assert.equal(saveAi(e.ctx(BLAIR), e.p, e.story, AI_DEFAULTS).kind, 'forbidden');
});

test('the engine\'s pass after a turn: a rule whose condition a reply made true fires with it, and undo takes both', async () => {
    const e = setup({ narrate: { text: 'They wait an hour.' }, extract: read(wait(60, 'They wait an hour.')) });
    e.run(op('rules.load', { rules: [
        { id: 'late', when: { after: '2026-03-02T15:30:00' }, then: [mk('red cup', 'Robin Vale')] },
        { id: 'broken', when: { after: '2026-03-02T15:30:00' }, then: [mk('green cup', 'Nobody Here')] },
    ] }));
    const names = () => Object.values((e.state().world['item'] as { items: Record<string, { name: string }> }).items).map(i => i.name).sort();
    await e.turn('We wait.');
    assert.deepEqual(names(), ['blue mug', 'red cup'], 'one fired, once; one refused, alone');
    assert.ok((e.state().world['rules'] as { log: Array<{ rule: string; errors: string[] }> }).log.some(l => l.rule === 'broken' && l.errors.length), 'and it is on record');
    undoEvent(e.ctx(), e.p, e.story, { ...e.cmd(), seq: e.p.history.events(e.view().branch.id).at(-1)!.seq }, e.publish);
    assert.deepEqual(names(), ['blue mug']);
});

test('a server stopped while reading leaves the outcome unknown: it is not read again by itself, and the owner is told', async () => {
    const e = setup({ narrate: { text: 'They wait.' }, extract: (_r, n) => (n === 0 ? { text: 'no idea' } : { ...NOTHING, after: new Promise(() => {}) }) });
    await e.turn('We wait.');
    e.clock.advance(60_000);
    const stop = new AbortController();
    setTimeout(() => stop.abort(), 20);
    const one = async (signal?: AbortSignal) => { let r; do r = await workOnce(e.p, 'w', { leaseMs: 60_000, handlers: directorHandlers(e.writer, e.publish), ...(signal ? { signal } : {}) }); while (r === 'completed'); return r; };
    assert.equal(await one(stop.signal), 'lost');
    e.clock.advance(120_000);
    assert.equal(await one(), 'idle');
    assert.equal(settleUnknown(e.p), 1);
    assert.equal(await one(), 'idle');
    assert.equal(e.models.count('extract'), 2, 'what may have been billed is not repeated');
    assert.match(e.reviews()[0]!.finding.why, /may have been billed/);
});
