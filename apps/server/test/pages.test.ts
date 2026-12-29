// The character's pages and money through the real pipeline (P10.2-3): 9.3B, 11-T07, Early-T12's fan page, and what is
// left out.
import test from 'node:test';
import assert from 'node:assert/strict';
import { PagesView, PhoneView, StoryView } from '@cn2/contracts';
import { readPages, readPhone, worldCommand } from '@cn2/application';
import { BLAIR, NOTHING, id, op, read, setup } from './play.ts';

type E = ReturnType<typeof setup>;
const SAM = 'Sam Reed', ROBIN = 'Robin Vale';
const FANS = { commentRate: 0, dmPerSubDay: 0, dmPerFollowerDay: 0, shareChance: 0 };
function start(script: Parameters<typeof setup>[0] = { narrate: { text: 'x' }, extract: NOTHING }) {
    const e = setup(script);
    e.run(op('clock.advance', { minutes: 399 }), op('money.account', { name: 'Checking', owner: SAM, cents: 125_000 }), op('money.account', { name: 'SECRET-savings', owner: ROBIN, cents: 999 }),
        op('media.outlet', { name: 'Fansite', registered: true, handle: '@sam', feePct: 4500 / 185, holdHours: 0.25, payoutAccount: 'Checking', priceCents: 1850, metrics: { followers: 900 } }), op('media.fans', { outlet: 'Fansite', ...FANS }),
        op('media.outlet', { name: 'SECRET-page', registered: true, payoutAccount: 'SECRET-savings' }),
        op('media.project', { title: 'Beach day', stage: 'ready', participants: [SAM, ROBIN] }), op('media.project', { title: 'SECRET-solo', stage: 'ready', participants: [ROBIN] }), op('media.quality', { project: 'Beach day', quality: 7 }));
    return e;
}
const pages = (e: E) => PagesView.parse(readPages(e.ctx(), e.p, e.story)), site = (e: E) => pages(e).pages[0]!;
type Act = { op: string; [k: string]: unknown };
const use = (e: E, a: Act, commandId = id(), head = e.view().head) => worldCommand(e.ctx(), e.p, e.story, { commandId, expectedHead: head, ...a } as never, e.publish);
const refusal = (r: ReturnType<typeof use>) => { assert.equal(r.kind, 'refused', JSON.stringify(r)); return r.kind === 'refused' ? r.reason : ''; };
const post = (e: E, more: object = {}) => ({ op: 'post', project: pages(e).drafts[0]!.id, page: site(e).id, access: 'ppv', priceCents: null, title: null, at: null, ...more });
const cents = (e: E) => pages(e).bank!.accounts[0]!.cents;

test('9.3B and 11-T07: set for 10 PM, up once whoever asks again; held, then in the bank at 10:15 with one line, and nothing left to cash out', () => {
    const e = start(); assert.match(e.now(), /^2026-03-02T2[12]:/); e.run(op('clock.set', { at: '2026-03-03T21:40' }));
    const set = post(e, { at: '2026-03-03T22:00' }), key = id(), head = e.view().head; assert.equal(use(e, set, key, head).kind, 'committed'); const again = use(e, set, key, head); assert.ok(again.kind === 'committed' && again.duplicate);
    assert.deepEqual(site(e).dated.map(d => [d.title, d.at, d.priceCents, d.failed]), [['Beach day', '2026-03-03T22:00:00', 1850, null]]); assert.match(pages(e).drafts[0]!.why, /waiting to go up/);
    const by = id(), at = e.view().head; assert.equal(use(e, { op: 'advance', minutes: 20 }, by, at).kind, 'committed'); use(e, { op: 'advance', minutes: 20 }, by, at);
    assert.equal(e.now(), '2026-03-03T22:00:00'); assert.deepEqual([site(e).posts.map(x => [x.title, x.at, x.source!.time]), site(e).dated, cents(e)], [[['Beach day', '2026-03-03T22:00:00', true]], [], 125_000]);
    e.run(op('media.sale', { project: 'Beach day', count: 10 })); let m = site(e).money; assert.deepEqual([m.held.map(h => [h.grossCents, h.feeCents, h.netCents, h.clears]), m.heldCents, m.availableCents, m.can, cents(e)], [[[18_500, 4500, 14_000, '2026-03-03T22:15:00']], 14_000, 0, false, 125_000]);
    assert.match(refusal(use(e, { op: 'cashOut', page: site(e).id })), /Nothing has cleared/);
    use(e, { op: 'advance', minutes: 15 }); m = site(e).money; assert.deepEqual([cents(e), m.heldCents, m.availableCents, m.payouts], [139_000, 0, 0, [{ at: '2026-03-03T22:15:00', cents: 14_000, sales: 10 }]]);
    const lines = pages(e).bank!.accounts[0]!.lines.filter(l => l.memo === 'Fansite payout'); assert.deepEqual(lines.map(l => [l.at, l.cents]), [['2026-03-03T22:15:00', 14_000]]); refusal(use(e, { op: 'cashOut', page: site(e).id }));
    // With a $4 ride: $1,386.
    e.run(op('money.pay', { account: 'Checking', cents: -400, memo: 'ride' })); assert.equal(cents(e), 138_600);
});

test('Early-T12: comments, messages and paid requests stay apart; an answer is the character’s and counts once; what is agreed and not done is expected, not earned', () => {
    const e = start(); assert.equal(use(e, post(e)).kind, 'committed');
    e.run(op('media.comment', { outlet: 'Fansite', user: 'mossy_hare', text: 'Lovely light' }), op('media.message', { outlet: 'Fansite', user: 'quill22', text: 'Do you ship?' }), op('media.offer', { outlet: 'Fansite', user: 'quill22', kind: 'video', priceCents: 6000 }));
    const s = site(e); assert.equal(s.followers, 900); assert.deepEqual([s.comments.map(c => [c.user, c.post]), s.messages.map(c => c.user), s.asks.map(a => [a.user, a.kind, a.status, a.offered, a.can])], [[['mossy_hare', 'Beach day']], ['quill22'], [['quill22', 'Personal video', 'offered', true, false]]]);
    assert.equal(use(e, { op: 'answerFan', page: s.id, item: s.comments[0]!.id, text: 'Thank you!' }).kind, 'committed'); assert.deepEqual([site(e).comments[0]!.reply!.text, site(e).comments[0]!.reply!.by], ['Thank you!', SAM]);
    assert.equal(use(e, { op: 'answerFan', page: s.id, item: s.messages[0]!.id, text: 'Not yet.' }).kind, 'committed'); assert.match(refusal(use(e, { op: 'answerFan', page: s.id, item: 'nothing', text: 'x' })), /not on your page/);
    // A request of theirs, as the engine makes them.
    e.run(op('media.use', { action: 'request', by: 'willow_cat', service: 'Fansite', cents: 9000, text: 'A birthday clip?', kind: 'video' }));
    const a = site(e).asks.find(x => x.user === 'willow_cat')!; assert.deepEqual([a.status, a.can, a.cents, site(e).waiting, StoryView.parse(e.view()).scene!.waiting], ['new', true, 9000, 1, 1]);
    assert.equal(PhoneView.parse(readPhone(e.ctx(), e.p, e.story)).apps.pages[0]!.waiting, 1);
    assert.equal(use(e, { op: 'request', page: s.id, request: a.id, say: 'accept', cents: null }).kind, 'committed'); assert.match(refusal(use(e, { op: 'request', page: s.id, request: a.id, say: 'decline', cents: null })), /answered already/);
    const m = site(e).money; assert.deepEqual([m.expectedCents, m.heldCents, m.availableCents, cents(e)], [Math.round(9000 * (100 - 4500 / 185) / 100), 0, 0, 125_000]);
});

test('sponsors: an offer says its terms and dates; asking for more works once; a yes sets the date, a no is recorded once', () => {
    const e = start(); e.run(op('media.sponsor', { name: 'Tidewater Coffee', pay: 'cash', rate: [20, 60], about: 'A roastery' })); const offer = () => e.run(op('media.sponsorOffer', { sponsor: 'Tidewater Coffee', outlet: 'Fansite', to: SAM, pay: { kind: 'cash', cents: 30_000 }, days: 10 })); offer();
    const s = site(e), d = s.sponsors[0]!; assert.deepEqual([d.name, d.status, d.cents, d.days, d.due, d.can], ['Tidewater Coffee', 'offered', 30_000, 10, null, true]); assert.match(d.deliver, /Tidewater Coffee/);
    const act = (say: string, cents: number | null = null, deal = d.id) => use(e, { op: 'sponsor', page: s.id, deal, say, cents });
    assert.match(refusal(act('counter')), /Say what/); assert.equal(act('counter', 90_000).kind, 'committed'); const now = site(e).sponsors[0]!; assert.ok(now.countered && now.cents > 30_000 && now.cents < 90_000); assert.match(refusal(act('counter', 95_000)), /as far as they will/);
    assert.equal(act('accept').kind, 'committed'); const yes = site(e).sponsors[0]!; assert.deepEqual([yes.status, yes.due!.slice(0, 10), site(e).money.expectedCents, cents(e)], ['accepted', '2026-03-12', yes.cents, 125_000]); assert.match(refusal(act('decline')), /answered already/);
    e.run(op('clock.advance', { minutes: 60 })); offer(); const next = site(e).sponsors.find(x => x.can)!; assert.equal(act('decline', null, next.id).kind, 'committed'); assert.equal(site(e).sponsors.find(x => x.id === next.id)!.status, 'declined'); refusal(act('decline', null, next.id));
});

test('someone in it says no: it cannot be posted or set by hand, and what was set does not go up', () => {
    const e = start(); e.run(op('consent.propose', { title: 'Release', by: SAM, with: [ROBIN] }), op('consent.respond', { deal: 'Release', who: ROBIN, answer: 'yes' }), op('media.projectUpdate', { project: 'Beach day', deal: 'Release' }));
    const at = e.now().slice(0, 10) + 'T23:00'; assert.equal(use(e, post(e, { at })).kind, 'committed'); assert.equal(pages(e).drafts[0]!.agreement!.status, 'agreed');
    e.run(op('consent.withdraw', { deal: 'Release', who: ROBIN }), op('clock.advance', { minutes: 120 })); assert.equal(site(e).posts.length, 0); assert.match(site(e).dated[0]!.failed!, /said no/);
    assert.match(refusal(use(e, post(e))), /said no/); assert.match(refusal(use(e, post(e, { at: '2026-03-09T20:00' }))), /said no/); assert.equal(use(e, { op: 'unpost', project: pages(e).drafts[0]!.id }).kind, 'committed'); assert.equal(site(e).dated.length, 0); refusal(use(e, { op: 'unpost', project: pages(e).drafts[0]!.id }));
});

test('left out: someone else’s page, account and video, how good a video is, and how a post spreads; another member gets nothing', async () => {
    const e = start({ narrate: { text: 'You put the beach video up.' }, extract: read({ kind: 'media.release', payload: { project: 'Beach day', outlet: 'Fansite', priceCents: 1850 }, quote: 'put the beach video up' }) });
    const t = await e.turn('I post the beach video.'); assert.equal(site(e).posts[0]!.source!.line, t.reply.id);
    const all = JSON.stringify(readPages(e.ctx(), e.p, e.story)) + JSON.stringify(readPhone(e.ctx(), e.p, e.story)); assert.ok(!/SECRET|quality|wave|halfLife|answerAt|rich|"seed"/.test(all), all.match(/.{40}(SECRET|quality|wave|halfLife|answerAt|rich|seed).{20}/)?.[0]);
    assert.equal(readPages(e.ctx(BLAIR), e.p, e.story), null); assert.match(refusal(use(e, { op: 'cashOut', page: 'nowhere' })), /do not run that page/);
});
