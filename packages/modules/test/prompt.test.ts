// P08.2: what the state says to a prompt, line by line, each with who may know it; and consent 1.1.0's sober re-check.
import test from 'node:test';
import assert from 'node:assert/strict';
import { changeBundle, emptyState, plan, type Bundle, type Operation, type Role, type World } from '@cn2/core';
import { CATALOG, promptSections, sceneFrame } from '../src/index.ts';

const op = (kind: string, payload: unknown, schema = 1): Operation => ({ kind, schema, payload });
const NEWEST: Bundle = [...new Set(CATALOG.modules.map(m => m.id))].map(id => ({ id, version: CATALOG.versions(id).at(-1)! }));
class W {
    world: World = changeBundle(CATALOG, emptyState(CATALOG).world, {}, CATALOG.base, NEWEST).world;
    n = 0;
    try(ops: Operation[], role: Role = 'owner') { const r = plan(CATALOG, NEWEST, this.world, { ops, role, actorId: null, newId: () => `x${++this.n}` }); if (r.ok) this.world = r.world; return r; }
    do(...ops: Operation[]) { const r = this.try(ops); if (!r.ok) throw new Error(r.errors.map(e => e.message).join('; ')); return this; }
    sections(recent = '') { return promptSections(CATALOG, NEWEST, this.world, { recent }); }
    lines(id: string, recent = '') { return this.sections(recent).find(s => s.id === id)?.lines ?? []; }
    id(name: string) { return Object.entries(sceneFrame(CATALOG, NEWEST, this.world).names).find(([, n]) => n.startsWith(name))![0]; }
}
const flat = () => new W().do(op('actor.create', { name: 'Sam Reed' }), op('actor.create', { name: 'Robin Vale' }), op('actor.create', { name: 'Jo Park' }))
    .do(op('place.create', { name: 'Kitchen' }, 2), op('place.create', { name: 'Pier' }, 2))
    .do(op('place.move', { actor: 'Sam Reed', to: 'Kitchen' }), op('place.move', { actor: 'Robin Vale', to: 'Kitchen' }), op('place.move', { actor: 'Jo Park', to: 'Pier' }), op('scene.player', { actor: 'Sam Reed' }));

test('every section names its lines once, and every line says who may know it', () => {
    const w = flat().do(op('goal.set', { who: 'Robin Vale', title: 'open a bakery', kind: 'ambition', motive: 'a dream', priority: 4 }), op('consent.limit', { who: 'Robin Vale', text: 'no filming' }), op('schedule.add', { title: 'Boat tour', at: '2026-01-02T11:00' }));
    const names = new Set(Object.keys(sceneFrame(CATALOG, NEWEST, w.world).names));
    for (const s of w.sections()) {
        assert.equal(new Set(s.lines.map(l => l.id)).size, s.lines.length, s.id);
        for (const l of s.lines) assert.ok(l.for === 'all' || l.for === 'narrator' || (l.for.length > 0 && l.for.every(a => names.has(a))), `${s.id}/${l.id}`);
        for (const l of s.lines) assert.doesNotMatch(l.text, /undefined|\[object|\bnull\b|\bx\d+\b/, `${s.id}/${l.id}: ${l.text}`);
    }
    assert.deepEqual(w.lines('wants').map(l => l.for), [[w.id('Robin')]], 'an aim is its owner\'s');
    assert.equal(w.lines('limits')[0]!.for, 'narrator');
});

test('a loan with a time to it: due back, then overdue, as a date (it is kept as a minute of the story)', () => {
    const w = flat().do(op('clock.begin', { at: '2026-03-02T15:00' }), op('item.create', { name: 'umbrella', holder: { kind: 'carried', ref: 'Robin Vale' }, owner: 'Robin Vale' }, 2)).do(op('item.lend', { item: 'umbrella', to: 'Sam Reed', until: 90 }));
    const all = () => w.sections().flatMap(s => s.lines.map(l => l.text)).join('\n');
    assert.match(all(), /umbrella.*lent by Robin, due back Monday, March 2, 2026, 4:30 PM/); w.do(op('clock.advance', { minutes: 120 })); assert.match(all(), /umbrella.*lent by Robin, overdue since Monday, March 2, 2026, 4:30 PM/);
});

test('the same world gives the same sections', () => {
    const w = flat();
    assert.deepEqual(w.sections('hello'), w.sections('hello'));
});

test('consent 1.1.0: a yes given while impaired waits for a sober one; nobody but a person can settle it meanwhile', () => {
    const w = flat().do(op('meter.define', { name: 'Drunk', min: 0, max: 100, rest: 0, scope: 'character' }), op('rules.load', { rules: [], capacity: { meter: 'Drunk', owner: '*', atLeast: 60 } }))
        .do(op('consent.propose', { title: 'Midnight swim', by: 'Sam Reed', with: 'Robin Vale' }), op('meter.set', { meter: 'Drunk', owner: 'Robin Vale', value: 80 }));
    const status = () => { const d = CATALOG.get('consent', '1.1.0')!; const s = w.world['consent'] as { deals: Record<string, { id: string }> }; return d.selectors['status']!(s, Object.keys(s.deals)[0]); };
    w.do(op('consent.respond', { deal: 'Midnight swim', who: 'Robin Vale', answer: 'yes' }), op('consent.respond', { deal: 'Midnight swim', who: 'Sam Reed', answer: 'yes' }));
    assert.equal(status(), 'recheck');
    assert.equal(w.try([op('consent.close', { deal: 'Midnight swim', status: 'done' })], 'model').ok, false);
    assert.match(w.lines('deals').map(l => l.text).join(' '), /sober|again/i, 'the prompt says it does not count yet');
    w.do(op('meter.set', { meter: 'Drunk', owner: 'Robin Vale', value: 0 }), op('consent.respond', { deal: 'Midnight swim', who: 'Robin Vale', answer: 'yes' }));
    assert.equal(status(), 'agreed');
    assert.equal(w.try([op('consent.impair', { deal: 'x1', who: 'x2' })], 'model').ok, false, 'only the engine marks a yes');
});

test('a stranger\'s lines: who they have warmed to by now, what they like and their limits are the writer\'s to know', () => {
    const w = flat().do(op('place.create', { name: 'Blue Bar', sort: 'bar' }, 2), op('place.move', { actor: 'Sam Reed', to: 'Blue Bar' }))
        .do(op('encounter.config', { kinds: ['bar'], chance: 1, note: 'Keep it slow.', interestsPick: 1, limitsPick: 1, drawnTo: [{ who: 'Sam Reed', from: 0 }, { who: 'Robin Vale', from: 600 }], pool: { first: ['Mara'], last: ['Holt'], looks: ['tall'], reasons: ['out with a friend'], interests: ['old maps'], limits: ['no photos'] } }))
        ;
    assert.ok(w.try([op('encounter.pass', {})], 'system').ok);
    const lines = w.lines('stranger'), of = (k: string) => lines.find(l => l.id.startsWith(`encounter-${k}`));
    assert.match(of('drawn')!.text, /drawn to Sam by now/);
    assert.match(of('likes')!.text, /old maps/);
    assert.match(of('limits')!.text, /no photos/);
    assert.equal(of('note')!.text, 'Keep it slow.');
    for (const k of ['drawn', 'likes', 'limits', 'note']) assert.equal(of(k)!.for, 'narrator');
});
