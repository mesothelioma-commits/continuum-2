// Phone calls as records, reception, and texts by hand (P10.2-3, U07): 11-T06 and Early-T12 as far as the engine goes.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CATALOG, promptSections } from '../src/index.ts';
import type { Call } from '../src/phone.ts';
import { W, op } from './story.ts';

const flat = () => new W().do(op('actor.create', { name: 'Sam' }), op('actor.create', { name: 'Jo' }), op('place.create', { name: 'Lounge' }, 2), op('place.create', { name: 'Pier' }, 2), op('place.create', { name: 'Cellar' }, 2),
    op('place.move', { actor: 'Sam', to: 'Lounge' }), op('place.move', { actor: 'Jo', to: 'Pier' }), op('scene.player', { actor: 'Sam' }), op('clock.begin', { at: '2026-03-02T15:01' }));
const calls = (w: W) => w.ask<Call[]>('phone', 'calls').map(c => [c.status, c.reached, c.answered?.slice(11, 16), c.over?.slice(11, 16)].filter(x => x !== undefined));
const refused = (w: W, o: ReturnType<typeof op>, role?: 'model' | 'player') => { const r = w.try([o], role); assert.equal(r.ok, false, o.kind); return r.ok ? '' : r.errors[0]!.message; };
const lines = (w: W, id: string) => (promptSections(CATALOG, w.bundle, w.world).find(s => s.id === id)?.lines ?? []).map(l => l.text);

test('11-T06: a call lasts what the clock says between answering and ending, and ends once', () => {
    const w = flat().do(op('phone.call', { from: 'Sam', to: 'Jo' }));
    assert.deepEqual(calls(w), [['ringing', true]]); assert.ok(lines(w, 'phones').some(l => l.startsWith('Sam is calling Jo')));
    w.do(op('phone.answer', { who: 'Jo' }), op('clock.advance', { minutes: 12 }));
    assert.ok(lines(w, 'phones').some(l => l.includes('neither sees the other')));
    w.do(op('phone.hangup', { who: 'Sam' }));
    const now = w.ask<string>('clock', 'at'); assert.deepEqual(calls(w), [['ended', true, '15:01', '15:13']]);
    refused(w, op('phone.hangup', { who: 'Jo' })); refused(w, op('phone.answer', { who: 'Jo' })); assert.equal(w.ask('clock', 'at'), now);
    w.do(op('clock.advance', { minutes: 60 })); assert.deepEqual(calls(w), [['ended', true, '15:01', '15:13']]);
});

test('nobody answers: missed after a minute, once; a phone that is off or without reception never rang, and only the engine knows', () => {
    const w = flat().do(op('phone.call', { from: 'Jo', to: 'Sam' }), op('clock.advance', { minutes: 45 })); assert.deepEqual(calls(w), [['missed', true, '15:02']]);
    assert.ok(lines(w, 'phones').includes('Sam missed a call from Jo at 3:01 PM.'));
    w.do(op('phone.power', { who: 'Jo', on: false }), op('phone.call', { from: 'Sam', to: 'Jo' }));
    assert.equal(calls(w)[1]![1], false); refused(w, op('phone.answer', { who: 'Jo' })); assert.ok(lines(w, 'phones').some(l => l === 'Sam is calling Jo: it rings, and nobody has answered yet.'));
    w.do(op('phone.hangup', { who: 'Sam' })); assert.equal(calls(w)[1]![0], 'missed');
    w.do(op('phone.power', { who: 'Jo', on: true }), op('phone.call', { from: 'Jo', to: 'Sam' }), op('phone.decline', { who: 'Sam' })); assert.equal(calls(w)[2]![0], 'declined');
    assert.ok(!lines(w, 'phones').some(l => /Jo.*(declined|turned down)/.test(l)));
});

test('no reception: nothing goes out, and an answered call drops on the way in', () => {
    const w = flat().do(op('phone.signal', { place: 'Cellar', on: false }), op('phone.call', { from: 'Sam', to: 'Jo' }), op('phone.answer', { who: 'Jo' }), op('clock.advance', { minutes: 3 }), op('place.move', { actor: 'Sam', to: 'Cellar' }));
    assert.deepEqual(calls(w), [['ended', true, '15:01', '15:04']]); assert.equal(w.ask<Call[]>('phone', 'calls')[0]!.dropped, true);
    assert.match(refused(w, op('phone.call', { from: 'Sam', to: 'Jo' })), /no reception/); assert.match(refused(w, op('text.add', { from: 'Sam', to: 'Jo', text: 'Hi' })), /no reception/);
    assert.ok(lines(w, 'phones').includes('Phones have no reception here.'));
    w.do(op('phone.signal', { place: 'Cellar', on: true }), op('text.add', { from: 'Sam', to: 'Jo', text: 'Hi' }), op('text.add', { from: 'Sam', to: 'Jo', text: 'Hi' }));
    assert.equal(w.ask<unknown[]>('text', 'all').length, 2); assert.match(refused(w, op('text.add', { from: 'Sam', to: 'Jo', text: 'Hi' }), 'model'), /already recorded/);
    assert.deepEqual(lines(w, 'phones').filter(l => l.startsWith('Sam texted')).length, 2);
    w.do(op('text.add', { from: 'Jo', to: 'Sam', text: 'Hello you' })); assert.equal(lines(w, 'phones').filter(l => l.startsWith('Sam texted')).length, 0, 'answered');
});

test('a player uses only their own character\'s phone; answering ends the wait for a reply; the story may say later that a call was taken', () => {
    const w = flat().do(op('await.add', { who: 'Sam', from: 'Jo', about: 'dinner' }));
    for (const o of [op('phone.call', { from: 'Jo', to: 'Sam' }), op('phone.power', { who: 'Jo', on: false }), op('text.add', { from: 'Jo', to: 'Sam', text: 'x' }), op('text.read', { who: 'Jo' })]) assert.match(refused(w, o, 'player'), /own character/);
    w.do(op('phone.call', { from: 'Jo', to: 'Sam' }), op('clock.advance', { minutes: 8 })); assert.equal(calls(w)[0]![0], 'missed');
    refused(w, op('phone.answer', { who: 'Sam' })); assert.equal(w.ask<unknown[]>('await', 'open', w.ask('clock', 'at')).length, 1);
    assert.ok(w.try([op('phone.answer', { who: 'Sam' })], 'model').ok); assert.deepEqual(calls(w), [['connected', true, '15:01']]); assert.equal(w.ask<unknown[]>('await', 'open', w.ask('clock', 'at')).length, 0);
    assert.match(refused(w, op('phone.call', { from: 'Sam', to: 'the landlord' })), /on the phone already/);
});
