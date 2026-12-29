// Media 1.1.0 (P10.2-3): one post at a set time of the story, time passing in order, and what is paid when: 9.3B and
// 11-T07 as far as the engine goes.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { changeBundle, plan } from '@cn2/core';
import { CATALOG, promptSections } from '../src/index.ts';
import type { Outlet, Project } from '../src/media/state.ts';
import type { Dated } from '../src/media/v110.ts';
import { W, op, past } from './story.ts';

/** A page that takes 45 of every 185 dollars and holds a sale for a quarter of an hour. */
const FEE = 4500 / 185;
const page = (more: object = {}) => new W().do(op('actor.create', { name: 'Sam' }), op('actor.create', { name: 'Robin' }), op('place.create', { name: 'Lounge' }, 2), op('place.move', { actor: 'Sam', to: 'Lounge' }), op('scene.player', { actor: 'Sam' }), op('clock.begin', { at: '2026-03-03T21:40' }),
    op('money.account', { name: 'Checking', owner: 'Sam', cents: 125_000 }), op('media.outlet', { name: 'Fansite', registered: true, handle: '@sam', feePct: FEE, holdHours: 0.25, payoutAccount: 'Checking', priceCents: 1850, metrics: { followers: 900 }, ...more }),
    op('media.project', { title: 'Beach day', stage: 'ready', participants: ['Sam', 'Robin'] }));
const post = (x: object = {}) => op('media.post', { project: 'Beach day', outlet: 'Fansite', at: '2026-03-03T22:00', ...x });
const video = (w: W) => w.ask<Project[]>('media', 'projects').find(p => p.title === 'Beach day')!;
const dated = (w: W) => Object.values(w.ask<Record<string, Dated>>('media', 'dated')), site = (w: W) => w.ask<Outlet[]>('media', 'outlets')[0]!;
const bank = (w: W) => w.ask<Array<{ cents: number }>>('money', 'accounts')[0]!.cents, ledger = (w: W) => w.ask<Array<{ at: string; cents: number; memo: string }>>('money', 'ledger').filter(l => /payout|cash-out/.test(l.memo));
const refused = (w: W, o: ReturnType<typeof op>, role?: 'model' | 'player') => { const r = w.try([o], role); assert.equal(r.ok, false, o.kind); return r.ok ? '' : r.errors[0]!.message; };

test('9.3B: a post set for 10 PM goes up once, then, and what it sells reaches the bank only once it has cleared', () => {
    const w = page().do(post(), past(19)); assert.equal(video(w).release, null); assert.equal(dated(w)[0]!.priceCents, 1850);
    w.do(past(1)); assert.deepEqual([video(w).release!.at, video(w).stage, dated(w).length], ['2026-03-03T22:00:00', 'released', 0]);
    w.do(op('media.sale', { project: 'Beach day', count: 10 }), past(14)); assert.equal(bank(w), 125_000); assert.match(refused(w, op('media.payout', { outlet: 'Fansite' })), /Nothing has cleared yet/);
    // 11-T07: $185 less $45, once.
    w.do(past(1)); assert.equal(bank(w), 139_000); assert.deepEqual(ledger(w).map(l => [l.at, l.cents]), [['2026-03-03T22:15:00', 14_000]]);
    w.do(past(600)); refused(w, op('media.payout', { outlet: 'Fansite' })); assert.equal(ledger(w).length, 1); assert.equal(video(w).release!.at, '2026-03-03T22:00:00');
});

test('a long jump goes through it in order: up at ten, though the clock stops at midnight; what it brings comes after it', () => {
    const w = page({ holdHours: 0 }).do(op('media.audience', { outlet: 'Fansite', discovery: 4000, buyRate: 0.05, halfLife: 6, variance: 0 }), post(), past(140));
    assert.equal(video(w).release!.at, '2026-03-03T22:00:00'); assert.ok(video(w).sales > 0); assert.ok(site(w).receipts.every(r => r.at > '2026-03-03T22:00:00'), JSON.stringify(site(w).receipts));
    // Without a hold it is paid in the same pass, not at the next sale.
    assert.ok(site(w).receipts.every(r => r.paid)); assert.equal(bank(w), 125_000 + site(w).receipts.reduce((a, r) => a + r.net, 0));
    const short = page({ holdHours: 0 }).do(op('media.audience', { outlet: 'Fansite', discovery: 4000, buyRate: 0.05, halfLife: 6, variance: 0 }), post(), past(20), past(120)); assert.deepEqual([video(short).sales, video(short).views], [video(w).sales, video(w).views]);
});

test('what would refuse it is said when it is set; what comes between then and its time makes it fail, with the reason, and nothing goes up', () => {
    const w = page(); assert.match(refused(w, post({ at: '2026-03-03T21:40' })), /still to come/); assert.match(refused(w, post({ outlet: 'Nowhere' })), /Unknown outlet/); assert.match(refused(w, post({ cancel: true })), /not set to go up/);
    w.do(op('media.outletUpdate', { outlet: 'Fansite', suggested: ['price'] })); assert.match(refused(w, post(), 'model'), /No video price chosen yet/); w.do(op('media.outletUpdate', { outlet: 'Fansite', suggested: [] }));
    w.do(op('consent.propose', { title: 'Beach day release', by: 'Sam', with: ['Robin'] }), op('consent.respond', { deal: 'Beach day release', who: 'Robin', answer: 'yes' }), op('media.projectUpdate', { project: 'Beach day', deal: 'Beach day release' }), post());
    assert.ok(promptSections(CATALOG, w.bundle, w.world).flatMap(s => s.lines).some(l => /set to go up by itself on Fansite Tuesday.*10:00 PM/.test(l.text)));
    w.do(op('consent.withdraw', { deal: 'Beach day release', who: 'Robin' }), past(30)); assert.equal(video(w).release, null); assert.match(dated(w)[0]!.failed!.why, /someone said no/); assert.equal(dated(w)[0]!.failed!.at, '2026-03-03T22:00:00');
    assert.match(refused(w, post({ at: '2026-03-04T22:00' })), /someone said no/); w.do(past(600)); assert.equal(video(w).release, null); w.do(post({ cancel: true })); assert.equal(dated(w).length, 0);
});

test('one place at a time: not banked and set at once; posted by hand it no longer waits; up and down between versions', () => {
    const w = page().do(post()); assert.match(refused(w, op('media.bank', { outlet: 'Fansite', project: 'Beach day' })), /a time of its own/);
    const old = w.bundle.map(b => (b.id === 'media' ? { ...b, version: '1.0.0' } : b)), down = changeBundle(CATALOG, w.world, {}, w.bundle, old), up = changeBundle(CATALOG, down.world, down.dormant, old, w.bundle);
    assert.equal('dated' in (down.world['media'] as object), false); assert.deepEqual((up.world['media'] as { dated: object }).dated, {});
    w.do(op('media.release', { project: 'Beach day', outlet: 'Fansite' })); assert.equal(dated(w).length, 0); w.do(past(60)); assert.equal(video(w).release!.at, '2026-03-03T21:40:00');
    const b = page().do(op('media.bank', { outlet: 'Fansite', project: 'Beach day' })); assert.match(refused(b, post()), /banked for the posting schedule/);
    assert.equal(plan(CATALOG, b.bundle, b.world, { ops: [op('media.pass', { from: '2026-03-03T21:40:00', to: '2026-03-03T22:40:00' })], role: 'player', actorId: null, newId: () => 'z' }).ok, false);
});

test('a sponsor who says the same thing again months later does not stop the clock', () => {
    const w = page().do(op('media.sponsor', { name: 'Tidewater Coffee', pay: 'cash' })), nudges = () => w.ask<Array<{ text: string }>>('text', 'all').filter(t => /Tomorrow is the date/.test(t.text)).length;
    for (const n of [1, 2]) {
        w.do(op('media.sponsorOffer', { sponsor: 'Tidewater Coffee', outlet: 'Fansite', to: 'Sam', pay: { kind: 'cash', cents: 30_000 }, days: 10 }));
        w.do(op('media.sponsorAccept', { deal: Object.keys(w.ask<{ sponsorDeals: object }>('media', 'state').sponsorDeals).at(-1)! }), past(9 * 1440 + 60)); assert.equal(nudges(), n);
        w.do(past(3 * 1440)); if (n === 1) w.do(op('media.sponsorForgive', { sponsor: 'Tidewater Coffee' }), past(60 * 1440));
    }
});
