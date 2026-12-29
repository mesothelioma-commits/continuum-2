// What the character has with the people they know, through the real pipeline (P10.2-3): 9.4A, 9.4B, and what is left out.
import test from 'node:test';
import assert from 'node:assert/strict';
import { PersonView, TiesView } from '@cn2/contracts';
import { forkStory, readPerson, readTies, switchBranch, worldCommand } from '@cn2/application';
import { BLAIR, NOTHING, id, op, read, setup } from './play.ts';

type E = ReturnType<typeof setup>;
const JO = 'Jo Park', SAM = 'Sam Reed', ROBIN = 'Robin Vale';
const start = (script: Parameters<typeof setup>[0] = { narrate: { text: 'x' }, extract: NOTHING }) => { const e = setup(script); e.run(op('actor.create', { name: JO }), op('actor.create', { name: 'Kim Oduya' }), op('place.create', { name: 'Pier' }), op('place.move', { actor: JO, to: 'Kitchen' })); e.run(op('place.move', { actor: JO, to: 'Gallery' }), op('place.move', { actor: 'Kim Oduya', to: 'Gallery' })); return e; };
const ties = (e: E) => TiesView.parse(readTies(e.ctx(), e.p, e.story));
const idOf = (e: E, name: string) => Object.values((e.state().world['actor'] as { actors: Record<string, { id: string; name: string }> }).actors).find(a => a.name === name)!.id;
const one = (e: E, name: string) => ties(e).people.find(x => x.name === name)!;
type Act = { op: 'respond'; deal: string; say: 'yes' | 'no' | 'maybe' } | { op: 'withdraw'; deal: string } | { op: 'reply'; ask: string; say: 'yes' | 'no' | 'later'; at: string | null } | { op: 'revoke'; goAhead: string };
const use = (e: E, a: Act) => worldCommand(e.ctx(), e.p, e.story, { commandId: id(), expectedHead: e.view().head, ...a }, e.publish);
const refusal = (r: ReturnType<typeof use>) => { assert.equal(r.kind, 'refused'); return r.kind === 'refused' ? r.reason : ''; };

test('9.4A: a meeting asked for is proposed; after a yes it is agreed, with its date, and names the reply it came with', async () => {
    const e = start({ narrate: { text: 'You text Jo back: yes, the film is on.' }, extract: read({ kind: 'goal.answer', payload: { from: JO, answer: 'yes' }, quote: 'yes, the film is on' }) });
    e.run(op('goal.set', { who: JO, title: 'walk the pier', needs: { with: [SAM], place: 'Pier' } })); assert.deepEqual(one(e, JO).meetings, [], 'what someone wants and has not asked is theirs');
    e.run(op('goal.ask', { goal: 'walk the pier', at: '2026-03-03T17:00' }));
    let [m] = one(e, JO).meetings; assert.deepEqual([m!.status, m!.title, m!.by.name, m!.place, m!.at, m!.can, one(e, JO).waiting, one(e, JO).due], ['proposed', 'walk the pier', JO, 'Pier', '2026-03-03T17:00:00', true, 1, null]);
    assert.equal(use(e, { op: 'reply', ask: m!.id, say: 'yes', at: null }).kind, 'committed');
    const after = one(e, JO); [m] = after.meetings; assert.equal(after.meetings.length, 1); assert.deepEqual([m!.status, m!.at, m!.can, after.waiting, after.due], ['agreed', '2026-03-03T17:00:00', false, 0, { title: 'walk the pier', at: '2026-03-03T17:00:00' }]);
    assert.match(refusal(use(e, { op: 'reply', ask: m!.id, say: 'no', at: null })), /answered already|Nobody is waiting/);
    // Agreed in the story itself: the way to that reply.
    e.run(op('goal.set', { who: JO, title: 'see a film', needs: { with: [SAM] } })); e.run(op('goal.ask', { goal: 'see a film', at: '2026-03-04T19:00' }));
    const t = await e.turn('I text Jo: yes, the film is on.');
    const film = one(e, JO).meetings.find(x => x.title === 'see a film')!; assert.deepEqual([film.status, film.answered!.line], ['agreed', t.reply.id]);
});

test('9.4B: stepping out of an agreement on one branch leaves the other as it was; every step stays in its history', () => {
    const e = start(); e.run(op('consent.propose', { title: 'Road trip', by: ROBIN, with: [SAM], terms: ['Sam drives'] }));
    let d = one(e, ROBIN).deals[0]!; assert.deepEqual([d.status, d.mine, d.terms, one(e, ROBIN).waiting], ['pending', 'pending', ['Sam drives'], 1]);
    assert.equal(use(e, { op: 'respond', deal: d.id, say: 'yes' }).kind, 'committed'); assert.equal(one(e, ROBIN).deals[0]!.status, 'agreed');
    const main = e.view().branch.id, seq = Number(/^s(\d+)/.exec(e.view().head)![1]);
    assert.equal(forkStory(e.ctx(), e.p, e.story, { commandId: id(), expectedHead: e.view().head, atSeq: seq, makeCurrent: true }, e.publish).kind, 'forked');
    assert.equal(use(e, { op: 'withdraw', deal: d.id }).kind, 'committed'); d = one(e, ROBIN).deals[0]!;
    assert.deepEqual([d.status, d.mine, d.can], ['withdrawn', 'withdrawn', { answer: false, withdraw: false }]); assert.deepEqual(d.history.map(h => h.text), ['Robin Vale proposed it: Sam drives', 'You said yes', 'You withdrew']);
    assert.match(refusal(use(e, { op: 'respond', deal: d.id, say: 'yes' })), /proposed again/); assert.match(refusal(use(e, { op: 'withdraw', deal: d.id })), /nothing to step out of/);
    switchBranch(e.ctx(), e.p, e.story, main, { expectedHead: e.view().head }, e.publish); d = one(e, ROBIN).deals[0]!; assert.equal(d.status, 'agreed'); assert.deepEqual(d.history.map(h => h.text), ['Robin Vale proposed it: Sam drives', 'You said yes']);
    e.run(op('consent.terms', { deal: 'Road trip', by: ROBIN, add: 'Robin pays for gas', remove: 'Sam drives' })); d = one(e, ROBIN).deals[0]!;
    assert.deepEqual([d.status, d.terms, d.mine, d.history.at(-1)!.text], ['revised', ['Robin pays for gas'], 'pending', 'Robin Vale changed the terms. New: Robin pays for gas. Taken out: Sam drives']);
});

test('left out: numbers, reasons, how others feel, their limits, what is between others, and anyone the character never met', () => {
    const e = start(); e.run(
        op('relation.status', { between: [SAM, ROBIN], status: 'old friends', because: 'SECRET-because' }), op('relation.first', { between: [SAM, ROBIN], what: 'First dance', when: 'at the fair', before: true }),
        op('relation.set', { from: SAM, to: ROBIN, summary: 'Trusts Robin with the keys', values: { trust: 71 } }), op('relation.set', { from: ROBIN, to: SAM, summary: 'SECRET-robin', values: { attraction: 88 } }), op('relation.status', { between: [ROBIN, JO], status: 'SECRET-pair' }),
        op('consent.limit', { who: SAM, text: 'No filming' }), op('consent.limit', { who: ROBIN, text: 'SECRET-limit' }), op('consent.stance', { who: SAM, what: 'dancing', stance: 'enjoys' }), op('consent.stance', { who: ROBIN, what: 'SECRET-stance', stance: 'loves' }),
        op('consent.propose', { title: 'SECRET-deal', by: ROBIN, with: [JO] }), op('consent.propose', { title: 'Shared flat', by: SAM, with: [ROBIN] }), op('consent.respond', { deal: 'Shared flat', who: ROBIN, answer: 'maybe', note: 'SECRET-note' }),
        op('consent.permit', { who: ROBIN, from: SAM, what: 'borrow the car' }), op('consent.permit', { who: SAM, from: ROBIN, what: 'use the studio' }), op('goal.set', { who: ROBIN, title: 'SECRET-goal', needs: { with: [SAM] } }));
    const all = JSON.stringify(ties(e)); assert.ok(!/SECRET|trust\b|attraction|values|Oduya/.test(all), all.match(/.{40}(SECRET|trust\b|attraction|values|Oduya).{20}/)?.[0]);
    const r = one(e, ROBIN); assert.deepEqual([r.here, r.status, r.summary!.text, r.firsts.map(f => [f.what, f.when, f.before]), r.last!.how], [true, ['old friends'], 'Trusts Robin with the keys', [['First dance', 'at the fair', true]], 'together']);
    assert.deepEqual(r.goAheads.map(g => [g.what, g.mine]), [['borrow the car', true], ['use the studio', false]]); assert.deepEqual([ties(e).limits.map(l => l.text), ties(e).likes.map(l => l.what)], [['No filming'], ['dancing']]);
    assert.match(refusal(use(e, { op: 'revoke', goAhead: r.goAheads[1]!.id })), /Only the one who gave it/); assert.equal(use(e, { op: 'revoke', goAhead: r.goAheads[0]!.id }).kind, 'committed'); assert.deepEqual(one(e, ROBIN).goAheads.map(g => g.what), ['use the studio']);
    assert.match(refusal(use(e, { op: 'respond', deal: Object.keys((e.state().world['consent'] as { deals: object }).deals)[0]!, say: 'yes' })), /not part of that/);
    assert.equal(readTies(e.ctx(BLAIR), e.p, e.story), null); assert.deepEqual(ties(e).people.map(x => x.name), [ROBIN, JO]);
});

test('someone who is not here: what the character has in mind about them and when they last met, the same to the letter whatever happens to them', () => {
    const e = start(); e.run(op('knowledge.add', { text: 'Jo Park plays the cello', knownBy: [SAM] }), op('knowledge.add', { text: 'Jo Park owes money', knownBy: [JO] }), op('person.set', { who: JO, mood: 'sad', appearance: 'wet hair', posture: 'sitting' }));
    const of = () => { const { head: _h, ...p } = PersonView.parse(readPerson(e.ctx(), e.p, e.story, idOf(e, JO))); return p; };
    const p = of(); assert.deepEqual([p.here, p.met, p.facts.map(f => f.text), p.wearing], [false, '2026-03-02T15:01:00', ['Jo Park plays the cello'], []]);
    e.run(op('person.set', { who: JO, mood: 'happy', appearance: 'a red coat' }), op('place.move', { actor: JO, to: 'Pier' }), op('item.create', { name: 'red coat', holder: { kind: 'worn', ref: JO } })); assert.equal(JSON.stringify(of()), JSON.stringify(p));
    assert.equal(readPerson(e.ctx(), e.p, e.story, idOf(e, 'Kim Oduya')), null);
});
