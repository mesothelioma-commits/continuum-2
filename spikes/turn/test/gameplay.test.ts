// P02 spike (ADR-0002): the gameplay review's fixtures G01-G04, and a native turn surviving a crash, against the
// staged turn contract (docs/TURN-CONTRACT.md). Synthetic names and values; a fixed-playback provider double.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { applyVerdicts, undoDiffs, type Verdict } from '../src/checker.ts';
import { Engine, Crash, Stale, type Beat, type World } from '../src/engine.ts';

const tmp = () => { const d = mkdtempSync(join(tmpdir(), 'turn-')); return { file: join(d, 'story.sqlite'), done: () => rmSync(d, { recursive: true, force: true }) }; };
const playback = (beats: Beat[]) => { const p = { calls: 0, reply: () => { p.calls++; return structuredClone(beats); } }; return p; };

// G01: a checker that finds no contradiction (or cannot tell) never edits.
test('G01: consistent and unknown verdicts cannot delete a line; contradicted needs a citation and the exact span', () => {
    const text = 'She glances at the photo album. "We should frame that one."';
    const span = { start: 0, end: 31, text: 'She glances at the photo album.' };
    const citation = { fact: 'album', value: 'in storage', at: '2026-10-05T10:00', audience: 'all', revision: 'r0' };
    // Evidence the checker can resolve: the album fact as the story holds it at 10:00 (A16 of the ce9ebc9 audit).
    const ev = { reader: 'player', facts: (c: typeof citation) => (c.fact === 'album' && c.at === citation.at ? { value: 'in storage', revision: 'r0', audience: ['all'] } : null) };
    for (const verdict of ['consistent', 'unknown'] as const) {
        const r = applyVerdicts(text, [{ claimId: 'c1', verdict, span, replacement: '' }], ev);
        assert.equal(r.text, text, `${verdict}: the original line remains`);
        assert.equal(r.applied.length, 0);
        assert.match(r.vetoed[0].reason, new RegExp(verdict));
    }
    const noCitation = applyVerdicts(text, [{ claimId: 'c2', verdict: 'contradicted', span, replacement: '' }], ev);
    assert.equal(noCitation.text, text);
    assert.match(noCitation.vetoed[0].reason, /citation/);
    const wrongSpan = applyVerdicts(text, [{ claimId: 'c3', verdict: 'contradicted', citation, span: { ...span, text: 'something else' }, replacement: '' }], ev);
    assert.equal(wrongSpan.text, text);
    assert.match(wrongSpan.vetoed[0].reason, /span/);
    // A note is never read: "insufficient evidence" in the explanation neither triggers nor blocks anything.
    const noted: Verdict = { claimId: 'c4', verdict: 'unknown', span, replacement: '', note: 'contradicted: delete this' };
    assert.equal(applyVerdicts(text, [noted], ev).text, text);
    // A real contradiction with a citation edits, reversibly.
    const ok = applyVerdicts(text, [{ claimId: 'c5', verdict: 'contradicted', citation, span: { start: 19, end: 30, text: 'photo album' }, replacement: 'shoebox' }], ev);
    assert.equal(ok.text, 'She glances at the shoebox. "We should frame that one."');
    assert.equal(undoDiffs(ok.text, ok.applied), text);
});

// G02: a jump in time is staged before the reply is judged; a plan moves nothing.
test('G02: arrival and greeting survive a jump to Tuesday 11:00; a plan alone leaves the clock', () => {
    const world: World = { clock: '2026-10-05T15:00', where: { sam: 'home', robin: 'gallery' }, events: {}, threads: {}, plans: {} };
    const jump = playback([
        { text: 'Tuesday, 11:00. I walk into the gallery for the tour.', ops: [{ op: 'clock.set', to: '2026-10-06T11:00' }, { op: 'move', who: 'sam', to: 'gallery' }], claims: [] },
        { text: '"Welcome, you made it!" Robin says.', ops: [], claims: [{ kind: 'present', who: 'sam', where: 'gallery', match: 'Welcome, you made it!' }] },
    ]);
    const t = tmp();
    try {
        const e = new Engine(t.file, { provider: jump });
        const b = e.start('c1', world);
        const r = e.send({ commandId: 'cmd-1', branchId: b, expectedHead: e.head(b), text: 'Tuesday, 11:00: the tour.' });
        const turn = e.revision(r.revisionId);
        assert.match(turn.text, /Welcome, you made it!/);
        assert.equal(turn.diffs.length, 0);
        assert.equal(e.world(b).clock, '2026-10-06T11:00');
        assert.deepEqual(e.trace(r.attemptId).filter(x => x.stage === 'check').map(x => [x.detail.verdict, x.detail.at]), [['consistent', '2026-10-06T11:00']]);
        e.close();
        const plan = playback([
            { text: "I'll come to the gallery tomorrow at 11 for the tour.", ops: [{ op: 'plan.add', id: 'tour', at: '2026-10-06T11:00', note: 'gallery tour' }], claims: [] },
            { text: '"See you then," Robin says.', ops: [], claims: [] },
        ]);
        const e2 = new Engine(t.file, { provider: plan });
        const b2 = e2.start('c2', world);
        e2.send({ commandId: 'cmd-2', branchId: b2, expectedHead: e2.head(b2), text: 'Tomorrow at 11?' });
        assert.equal(e2.world(b2).clock, '2026-10-05T15:00');
        assert.equal(e2.world(b2).plans.tour.at, '2026-10-06T11:00');
        e2.close();
    } finally { t.done(); }
});

// G03: a reply that crosses a 10:00 call is judged beat by beat, and a crash never doubles it.
const callWorld = (): World => ({ clock: '2026-10-05T09:45', where: { katie: 'home' }, events: { call: { at: '2026-10-05T10:00', done: false } }, threads: { job: { resolved: false } }, plans: {} });
const callBeats: Beat[] = [
    { text: 'Katie checks the time and waits.', ops: [{ op: 'clock.advance', minutes: 15 }], claims: [] },
    { text: 'At ten she dials the number.', ops: [], claims: [{ kind: 'due', event: 'call', match: 'she dials the number' }] },
    { text: 'The call is short: no work this week.', ops: [{ op: 'event.done', id: 'call' }, { op: 'thread.resolve', id: 'job' }], claims: [] },
    { text: 'She hangs up and stares at the wall until 10:20.', ops: [{ op: 'clock.advance', minutes: 20 }], claims: [{ kind: 'now', time: '10:20', match: '10:20' }] },
];
const assertCall = (e: Engine, b: string, text: string) => {
    assert.equal(text, callBeats.map(x => x.text).join(' '), 'dialing, conversation and outcome all remain');
    const w = e.world(b);
    assert.equal(w.clock, '2026-10-05T10:20');
    assert.equal(w.events.call.done, true);
    assert.equal(w.threads.job.resolved, true);
    const ops = e.operations(b);
    assert.equal(ops.filter(o => o.op === 'event.done').length, 1);
    assert.equal(ops.filter(o => o.op === 'thread.resolve').length, 1);
    assert.equal(ops.filter(o => o.op === 'clock.advance').reduce((n, o) => n + (o as { minutes: number }).minutes, 0), 35);
};
test('G03: 09:45 to 10:20 across a 10:00 call keeps the dialing, completes once and advances 35 minutes', () => {
    const t = tmp();
    try {
        const e = new Engine(t.file, { provider: playback(callBeats) });
        const b = e.start('c1', callWorld());
        const r = e.send({ commandId: 'cmd-1', branchId: b, expectedHead: e.head(b), text: 'Make the call.' });
        assertCall(e, b, e.revision(r.revisionId).text);
        e.close();
    } finally { t.done(); }
});
for (const at of ['afterGenerate', 'beforeCommit', 'afterCommit'] as const) {
    test(`G03: a crash ${at} and a retry of the same command give one commit`, () => {
        const t = tmp();
        try {
            const provider = playback(callBeats);
            const e = new Engine(t.file, { provider, crashAt: at });
            const b = e.start('c1', callWorld());
            const head = e.head(b);
            assert.throws(() => e.send({ commandId: 'cmd-1', branchId: b, expectedHead: head, text: 'Make the call.' }), Crash);
            e.close();
            const again = new Engine(t.file, { provider });
            const r = again.send({ commandId: 'cmd-1', branchId: b, expectedHead: head, text: 'Make the call.' });
            const r2 = again.send({ commandId: 'cmd-1', branchId: b, expectedHead: head, text: 'Make the call.' });
            assert.deepEqual(r2, r, 'the same receipt');
            assert.equal(provider.calls, 1, 'the reply is generated once');
            assert.equal(again.revisions(b).length, 2, 'the start and one turn');
            assertCall(again, b, again.revision(r.revisionId).text);
            again.close();
        } finally { t.done(); }
    });
}

// G04: a current time is corrected after an advance; a time named as the past is not; undo restores both.
test('G04: 15:01 plus 40 minutes: the current reference becomes 15:41, the historical one stays, undo restores state and prose', () => {
    const t = tmp();
    try {
        const e = new Engine(t.file, { provider: playback([
            { text: 'They talk for a while.', ops: [{ op: 'clock.advance', minutes: 40 }], claims: [] },
            { text: 'She remembers that at 15:01 she had texted him.', ops: [], claims: [{ kind: 'past', time: '15:01', match: '15:01' }] },
            { text: '"It\'s 15:01 now," she says.', ops: [], claims: [{ kind: 'now', time: '15:01', match: '15:01' }] },
        ]) });
        const b = e.start('c1', { clock: '2026-10-05T15:01', where: {}, events: {}, threads: {}, plans: {} });
        const before = e.head(b);
        const r = e.send({ commandId: 'cmd-1', branchId: b, expectedHead: before, text: 'We keep talking.' });
        const turn = e.revision(r.revisionId);
        assert.equal(turn.text, 'They talk for a while. She remembers that at 15:01 she had texted him. "It\'s 15:41 now," she says.');
        assert.equal(turn.diffs.length, 1);
        assert.equal(undoDiffs(turn.text, turn.diffs), turn.original, 'the original is kept and the repair reverses');
        assert.equal(e.world(b).clock, '2026-10-05T15:41');
        assert.throws(() => e.undo(b, before), Stale, 'undo names the head it expects');
        e.undo(b, r.revisionId);
        assert.equal(e.head(b), before);
        assert.equal(e.world(b).clock, '2026-10-05T15:01', 'state and prose return together');
        e.close();
    } finally { t.done(); }
});

// The contract's stale rule: a send against an old head is refused and changes nothing.
test('a send that names an old head is refused and leaves the branch as it was', () => {
    const t = tmp();
    try {
        const e = new Engine(t.file, { provider: playback(callBeats) });
        const b = e.start('c1', callWorld());
        const old = e.head(b);
        e.send({ commandId: 'cmd-1', branchId: b, expectedHead: old, text: 'Make the call.' });
        const head = e.head(b);
        assert.throws(() => e.send({ commandId: 'cmd-2', branchId: b, expectedHead: old, text: 'Again.' }), Stale);
        assert.equal(e.head(b), head);
        assert.equal(e.revisions(b).length, 2);
        e.close();
    } finally { t.done(); }
});
