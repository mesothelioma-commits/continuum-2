// The character's phone through the real pipeline (P10.2-3, U07): 9.3A, Early-T12, 11-T06.
import test from 'node:test';
import assert from 'node:assert/strict';
import { PhoneView } from '@cn2/contracts';
import { forkStory, readPhone, switchBranch, viewStory, worldCommand } from '@cn2/application';
import { BLAIR, NOTHING, id, op, setup } from './play.ts';

type E = ReturnType<typeof setup>;
const start = () => { const e = setup({ narrate: { text: 'x' }, extract: NOTHING }); e.run(op('actor.create', { name: 'Jo Park' }), op('actor.create', { name: 'Kim Oduya' }), op('place.move', { actor: 'Jo Park', to: 'Kitchen' }), op('place.create', { name: 'Cellar' })); e.run(op('place.move', { actor: 'Jo Park', to: 'Gallery' }), op('place.move', { actor: 'Kim Oduya', to: 'Gallery' })); return e; };
const phone = (e: E) => PhoneView.parse(readPhone(e.ctx(), e.p, e.story)).phone!;
const key = (e: E, name: string) => phone(e).people.find(x => x.name === name)!.key;
type Act = { op: 'text'; to: string; text: string } | { op: 'call' | 'answer' | 'decline' | 'hangup' | 'seen'; to: string };
const use = (e: E, a: Act, more: { commandId?: string; expectedHead?: string } = {}) => worldCommand(e.ctx(), e.p, e.story, { commandId: id(), expectedHead: e.view().head, ...more, ...a }, e.publish);
const refusal = (r: ReturnType<typeof use>) => { assert.equal(r.kind, 'refused'); return r.kind === 'refused' ? r.reason : ''; };

test('9.3A: a text whose answer was lost is sent once however often it is asked again; each thread is its own; a branch keeps its own texts', () => {
    const e = start(), jo = key(e, 'Jo Park'), robin = key(e, 'Robin Vale');
    assert.deepEqual(phone(e).people.map(x => [x.name, x.here]), [['Jo Park', false], ['Robin Vale', true]], 'Kim was never met');
    const sent = { commandId: id(), expectedHead: e.view().head }, a = { op: 'text', to: jo, text: 'Are you coming?' } as const, one = use(e, a, sent), two = use(e, a, sent);
    assert.deepEqual([one.kind, two.kind === 'committed' && two.duplicate], ['committed', true]);
    assert.equal(use(e, { ...a, text: 'Something else' }, sent).kind, 'conflict');
    assert.equal(use(e, { op: 'text', to: robin, text: 'Look up' }).kind, 'committed');
    let f = phone(e); assert.deepEqual(f.threads.map(t => [t.who.name, t.texts.map(x => x.text), t.waiting]).sort(), [['Jo Park', ['Are you coming?'], true], ['Robin Vale', ['Look up'], true]]);
    assert.deepEqual(f.threads.find(t => t.who.key === jo)!.texts.map(x => [x.at, x.mine]), [['2026-03-02T15:01:00', true]]);
    const main = e.view().branch.id, seq = Number(/^s(\d+)/.exec(e.view().head)![1]);
    assert.equal(forkStory(e.ctx(), e.p, e.story, { commandId: id(), expectedHead: e.view().head, atSeq: seq, makeCurrent: true }, e.publish).kind, 'forked');
    use(e, { op: 'text', to: jo, text: 'Only here' }); assert.equal(phone(e).threads.find(t => t.who.key === jo)!.texts.length, 2);
    switchBranch(e.ctx(), e.p, e.story, main, { expectedHead: e.view().head }, e.publish); f = phone(e); assert.equal(f.threads.find(t => t.who.key === jo)!.texts.length, 1);
});

test('unread, waiting and read: theirs are unread until opened; whether they read ours is never told', () => {
    const e = start(), jo = key(e, 'Jo Park');
    e.run(op('text.add', { from: 'Jo Park', to: 'Sam Reed', text: 'On my way' }), op('text.add', { from: 'the landlord', to: 'Sam Reed', text: 'Rent is due' }), op('text.add', { from: 'Jo Park', to: 'Sam Reed', text: 'LATER', at: '2026-03-02T18:00' }), op('text.add', { from: 'Jo Park', to: 'Kim Oduya', text: 'NOT FOR SAM' }));
    assert.deepEqual(e.view().scene!.phone, { unread: 2, ringing: null }); assert.ok(!/LATER|NOT FOR SAM/.test(JSON.stringify(phone(e))));
    assert.equal(use(e, { op: 'seen', to: jo }).kind, 'committed'); const again = use(e, { op: 'seen', to: jo }); assert.ok(again.kind === 'committed' && again.duplicate, 'opening it again changes nothing');
    assert.equal(e.view().scene!.phone!.unread, 1); assert.ok(phone(e).people.some(x => x.key === '~the landlord' && x.id === null));
    use(e, { op: 'text', to: '~the landlord', text: 'Friday' }); use(e, { op: 'text', to: jo, text: 'Good' });
    const before = JSON.stringify({ ...phone(e) }); e.run(op('text.read', { who: 'Jo Park' })); assert.equal(JSON.stringify({ ...phone(e) }), before);
});

test('Early-T12, 11-T06: no answer is not no signal; what became of a call at the other end is not told; it ends once and makes no time pass', () => {
    const e = start(), jo = key(e, 'Jo Park');
    // Off, turned down, or not heard: the same to whoever calls.
    const seen: string[] = [];
    for (const how of ['off', 'declined', 'missed']) {
        if (how === 'off') e.run(op('phone.power', { who: 'Jo Park', on: false }));
        assert.equal(use(e, { op: 'call', to: jo }).kind, 'committed');
        const c = phone(e).calls[0]!; assert.equal(c.status, 'ringing');
        if (how === 'declined') e.run(op('phone.decline', { who: 'Jo Park' })); else e.run(op('clock.advance', { minutes: how === 'off' ? 1 : 3 }));
        const { id: _i, at: _a, source: _s, ...rest } = phone(e).calls[0]!; seen.push(JSON.stringify(rest));
        if (how === 'off') e.run(op('phone.power', { who: 'Jo Park', on: true }));
    }
    assert.equal(new Set(seen).size, 1, seen.join('\n')); assert.ok(!/reached/.test(JSON.stringify(phone(e))));
    use(e, { op: 'call', to: jo }); assert.match(refusal(use(e, { op: 'call', to: jo })), /on the phone already/); assert.match(refusal(use(e, { op: 'answer', to: jo })), /not ringing/);
    e.run(op('phone.answer', { who: 'Jo Park' }), op('clock.advance', { minutes: 12 })); const minute = e.view().world.minute;
    assert.equal(use(e, { op: 'hangup', to: jo }).kind, 'committed'); assert.match(refusal(use(e, { op: 'hangup', to: jo })), /over/);
    assert.deepEqual([phone(e).calls[0]!.status, phone(e).calls[0]!.minutes, e.view().world.minute], ['ended', 12, minute]);
    e.run(op('phone.signal', { place: 'Cellar', on: false }), op('place.move', { actor: 'Sam Reed', to: 'Cellar' }));
    assert.equal(phone(e).reception, false); assert.match(refusal(use(e, { op: 'call', to: jo })), /no reception here/i); assert.match(refusal(use(e, { op: 'text', to: jo, text: 'x' })), /no reception here/i);
    assert.match(refusal(use(e, { op: 'call', to: 'nobody' })), /how to reach/);
});

test('ringing for the character: said in the strip; only they answer; a stranger and a reader along do nothing', () => {
    const e = start(); e.run(op('phone.call', { from: 'Jo Park', to: 'Sam Reed' })); assert.equal(e.view().scene!.phone!.ringing, 'Jo Park');
    assert.equal(readPhone(e.ctx(BLAIR), e.p, e.story), null); assert.equal(viewStory(e.ctx(BLAIR), e.p, e.story), null);
    assert.equal(use(e, { op: 'answer', to: key(e, 'Jo Park') }).kind, 'committed'); assert.equal(phone(e).calls[0]!.status, 'connected'); assert.equal(e.view().scene!.phone!.ringing, null);
});
