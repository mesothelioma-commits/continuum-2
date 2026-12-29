// The world through the real pipeline (P10.2-4, UX09.07): 9.7A, 9.7B, what may not be seen there, and the pages in a skip.
import test from 'node:test';
import assert from 'node:assert/strict';
import { AroundView, JournalView } from '@cn2/contracts';
import { exportStory, importStory, readAround, readCity, readJournal, readRoutes, readSkip, saveNote, setAround, skipHandler, startSkip, undoEvent, workOnce } from '@cn2/application';
import { ALEX, BLAIR, NOTHING, id, op, setup } from './play.ts';
import { town } from './town.ts';

type E = ReturnType<typeof setup>;
const SAM = 'Sam Reed', ROBIN = 'Robin Vale', quiet = { narrate: { text: 'x' }, extract: NOTHING };
const look = (e: E, who = ALEX) => AroundView.parse(readAround(e.ctx(who), e.p, e.story));
const set = (e: E, x: Parameters<typeof setAround>[3]) => assert.equal(setAround(e.ctx(), e.p, e.story, x).kind, 'ok');
const seenAll = (e: E) => set(e, { seen: look(e).matters.flatMap(m => m.versions.map(v => v.id)) });
const matter = (e: E, headline: string) => look(e).matters.find(m => m.versions.some(v => v.headline === headline))!;
const ferry = (e: E) => readRoutes(e.ctx(), e.p, e.story, { to: look(e).lines[0]!.b.id, with: [] })!.routes.find(r => r.kind === 'ferry')!;
const CLOSED = 'Island ferry stops for repairs', FIXED = 'Island ferry back at seven';

/** Three in the afternoon in Old Town; a ferry to the Island, and dinner there with Robin at six. */
function harbour() {
    const e = setup(quiet);
    e.run(op('place.create', { name: 'Old Town', sort: 'district' }), op('place.update', { place: 'Kitchen', parent: 'Old Town', sort: 'apartment' }), op('place.create', { name: 'Island', sort: 'district' }), op('place.create', { name: 'Lantern', sort: 'dining', parent: 'Island' }),
        op('place.create', { name: 'Vault', parent: 'Old Town', hidden: true }), op('travel.map', { coords: { 'Old Town': [0, 0], Island: [4, 0] }, road: 1 }), op('travel.line', { a: 'Old Town', b: 'Island', by: 'ferry', minutes: 20, cents: 500, name: 'Island ferry' }), op('money.account', { name: 'Checking', owner: SAM, cents: 2000 }),
        op('goal.set', { who: ROBIN, title: 'Dinner on the island', needs: { place: 'Lantern', with: [SAM] } }));
    e.run(op('goal.ask', { goal: 'Dinner on the island', at: '2026-03-02T18:00' }));
    return e;
}
const close = (e: E) => e.run(op('city.report', { headline: CLOSED, text: 'The pump has to be changed.', as: 'announced', by: 'The ferry company', line: 'Island ferry', shut: true, starts: '2026-03-02T16:00', ends: '2026-03-02T20:00' }));

test('9.7A: a ferry closure reaches the line that is followed, the way there and the dinner that needs it, and is told once', () => {
    const e = harbour(), line = look(e).lines[0]!; assert.deepEqual([line.name, line.near, line.shut], ['Island ferry', true, null]); seenAll(e); set(e, { follow: { key: `line:${line.id}`, on: true } }); assert.ok(ferry(e).ok);
    const before = e.now(); close(e); const v = look(e), m = matter(e, CLOSED);
    assert.deepEqual([m.line!.name, m.shut, m.near, m.versions.map(x => [x.as, x.by, x.change])], ['Island ferry', true, true, [['announced', 'The ferry company', null]]]);
    assert.deepEqual([v.lines[0]!.shut!.from, v.lines[0]!.shut!.until, v.lines[0]!.shut!.now], ['2026-03-02T16:00:00', '2026-03-02T20:00:00', false]); assert.match(ferry(e).notes.join(), /Closes at 4:00 PM/);
    assert.deepEqual(m.affects.map(a => [a.title, a.text]), [['Dinner on the island', 'The Island ferry is closed until 8:00 PM.']]); const dinner = (j: { coming: Array<{ title: string; notes: string[] }> }) => j.coming.find(c => c.title === 'Dinner on the island')!.notes;
    assert.deepEqual([dinner(v), dinner(JournalView.parse(readJournal(e.ctx(), e.p, e.story)))], [['The Island ferry is closed until 8:00 PM.'], ['The Island ferry is closed until 8:00 PM.']]);
    assert.deepEqual([v.alerts, v.fresh], [[{ matter: m.id, headline: CLOSED, title: 'Dinner on the island' }], [m.versions[0]!.id]]);
    // The same words from somewhere else are not a second piece of news, and nothing here took time.
    close(e); assert.equal(look(e).matters.length, 1); assert.equal(look(e).alerts.length, 1); assert.equal(e.now(), before); seenAll(e); assert.deepEqual([look(e).alerts, look(e).fresh, look(e).follows], [[], [], [`line:${line.id}`]]);
    e.run(op('clock.advance', { minutes: 90 })); assert.equal(ferry(e).ok, false);
});

test('9.7B: a corrected time corrects the line, the way and the dinner; what was said first is kept; taken back, it runs again', () => {
    const e = harbour(); close(e); seenAll(e); e.run(op('clock.advance', { minutes: 30 }), op('city.report', { headline: FIXED, about: CLOSED, change: 'correction', ends: '2026-03-02T17:00' }));
    let m = matter(e, FIXED); assert.deepEqual(m.versions.map(v => [v.headline, v.change, v.at.slice(11, 16), v.ends!.slice(11, 16), v.by]), [[FIXED, 'correction', '15:31', '17:00', null], [CLOSED, null, '15:01', '20:00', 'The ferry company']]);
    assert.deepEqual([look(e).lines[0]!.shut!.until, m.affects, look(e).fresh], ['2026-03-02T17:00:00', [], [m.versions[0]!.id]]); assert.deepEqual(look(e).coming[0]!.notes, []);
    e.run(op('city.report', { headline: 'It runs after all', about: CLOSED, change: 'retraction' })); m = matter(e, CLOSED); assert.deepEqual([m.versions.length, m.shut, look(e).lines[0]!.shut], [3, false, null]);
    // Undone by hand it is as if it had not been said.
    const seq = e.p.history.branch(e.view().branch.id)!.head; assert.equal(undoEvent(e.ctx(), e.p, e.story, { ...e.cmd(), seq }, e.publish).kind, 'committed'); assert.deepEqual([matter(e, CLOSED).versions.length, look(e).lines[0]!.shut!.until], [2, '2026-03-02T17:00:00']);
});

test('what is private is on no list: a room nobody found, someone’s home, and a word that would lead there; what they saw themselves is', () => {
    const e = harbour();
    e.run(op('city.event', { text: 'SECRET-A light in the vault', place: 'Vault' }), op('city.news', { headline: 'SECRET-Vault sold', place: 'Vault' }), op('city.report', { headline: 'Old building sold', as: 'rumour' }), op('city.report', { headline: 'SECRET-It was the vault', about: 'Old building sold', place: 'Vault' }),
        op('hours.close', { place: 'Vault', why: 'SECRET-dug up' }), op('calendar.add', { title: 'SECRET-meeting', when: 'daily', place: 'Vault' }), op('place.create', { name: 'Attic', parent: 'Kitchen', sort: 'room' }), op('city.event', { text: 'SECRET-A quarrel upstairs', place: 'Attic' }),
        op('city.event', { text: 'The pan caught fire', place: 'Kitchen' }), op('city.event', { text: 'A band is playing on the quay', place: 'Island' }), op('knowledge.add', { text: 'SECRET-The company is bankrupt', knownBy: [ROBIN] }));
    const v = look(e), said = JSON.stringify([v, readCity(e.ctx(), e.p, e.story)!.happened.filter(x => /vault/i.test(x.text)), readCity(e.ctx(), e.p, e.story)!.news]); assert.ok(!said.includes('SECRET'), said); assert.ok(!JSON.stringify(v).includes('Vault'));
    assert.deepEqual(v.matters.map(m => [m.versions[0]!.headline, m.versions[0]!.as, m.near]).sort(), [['A band is playing on the quay', 'talk', false], ['The pan caught fire', 'seen', true]]);
    // Another account in the story has its own marks; one that is not in it has nothing.
    assert.equal(readAround(e.ctx(BLAIR), e.p, e.story), null); assert.equal(setAround(e.ctx(BLAIR), e.p, e.story, { seen: [] }).kind, 'not-found');
});

test('public dates: one-off, weekly and by the month on their days; one called off says so; the story’s own dates and reminders beside them', () => {
    const e = harbour();
    e.run(op('calendar.add', { title: 'Quiz', when: 'tue', from: '19:00', to: '21:00', place: 'Lantern' }), op('calendar.update', { event: 'Quiz', cancel: '2026-03-10' }), op('calendar.add', { title: 'Boat fair', when: '2026-03-07..2026-03-08' }), op('calendar.add', { title: 'Late market', when: 'first fri', price: 'free' }), op('calendar.add', { title: 'Breakfast swim', when: 'mon', from: '06:00', to: '07:00' }));
    const v = look(e); assert.deepEqual(v.dates.filter(d => d.day < '2026-03-11').map(d => [d.title, d.day.slice(5), d.off]), [['Quiz', '03-03', false], ['Late market', '03-06', false], ['Boat fair', '03-07', false], ['Boat fair', '03-08', false], ['Breakfast swim', '03-09', false], ['Quiz', '03-10', true]]);
    const note = saveNote(e.ctx(), e.p, e.story, id(), { rev: 0, text: 'Quiz', tags: [], who: [], line: null, remind: '2026-03-03T18:00', pinned: false, done: false }); assert.equal(note.kind, 'ok');
    assert.deepEqual(look(e).coming.map(c => [c.kind, c.title]), [['meeting', 'Dinner on the island'], ['note', 'Quiz']]);
});

test('a shared world: the closure and its correction arrive with when they were published and when they were heard of; a private one stays', async () => {
    const t = town(), w = t.world(), a = t.story('Ana', '2026-03-02T09:00'), b = t.story('Bo', '2026-03-02T12:00');
    for (const s of [a, b]) s.run(op('place.create', { name: 'Island', sort: 'district' }), op('travel.line', { a: 'Harborside', b: 'Island', by: 'ferry', minutes: 20, name: 'Island ferry' }));
    a.join(w); b.join(w); a.run(op('city.report', { headline: CLOSED, as: 'announced', by: 'The ferry company', line: 'Island ferry', shut: true, starts: '2026-03-02T10:00', ends: '2026-03-02T20:00' }), op('city.report', { headline: 'SECRET-party', place: "Ana's flat" })); await t.sync();
    a.past(60); a.run(op('city.report', { headline: FIXED, about: CLOSED, change: 'correction', ends: '2026-03-02T19:00' })); await t.sync();
    const v = AroundView.parse(readAround(t.ctx(), t.p, b.id)), m = v.matters[0]!; assert.equal(v.matters.length, 1); assert.deepEqual(m.versions.map(x => [x.headline, x.change, x.from, x.at.slice(11, 16), x.learned?.slice(11, 16)]), [[FIXED, 'correction', 'Ana', '10:00', '12:00'], [CLOSED, null, 'Ana', '09:00', '12:00']]);
    assert.equal(v.lines[0]!.shut!.until, '2026-03-02T19:00:00'); assert.ok(!JSON.stringify([v, b.raw()]).includes('SECRET'));
});

test('a skip that sees to the pages takes what is asked for, sends it and pays what is owed; a call is left; without being asked it leaves them alone', async () => {
    const pages = () => { const e = setup(quiet); e.run(op('money.account', { name: 'Checking', owner: SAM, cents: 50_000 }), op('money.debt', { debt: 'Camera', cents: 9000, min: 2000, due: '2026-03-04T12:00' }), op('media.outlet', { name: 'Fansite', registered: true, payoutAccount: 'Checking', priceCents: 1000, metrics: { followers: 10 } }), op('media.fans', { outlet: 'Fansite', commentRate: 0, dmPerSubDay: 0, dmPerFollowerDay: 0, shareChance: 0 }),
        op('media.use', { service: 'Fansite', by: 'Quill', action: 'request', kind: 'audio', cents: 4000, text: 'A song for my sister?' }), op('media.use', { service: 'Fansite', by: 'Moss', action: 'request', kind: 'audioCall', cents: 200, minutes: 10, when: '2026-03-03T20:00:00' })); return e; };
    const go = async (e: E, on: boolean) => { assert.equal(startSkip(e.ctx(), e.p, e.story, { ...e.cmd(), until: 3 * 1440, ...(on ? { pages: true } : {}) }).kind, 'ok'); assert.equal(await workOnce(e.p, 'w', { leaseMs: 60_000, handlers: { skip: skipHandler(e.publish) } }), 'completed'); return readSkip(e.ctx(), e.p, e.story)!.skip!; };
    type M = { outlets: Record<string, { inbox: Array<{ user: string; req?: { status: string } }> }> }; const asks = (e: E) => Object.values((e.state().world['media'] as M).outlets)[0]!.inbox.filter(x => x.req).map(x => [x.user, x.req!.status]);
    const e = pages(); assert.equal(look(e).pages, true); const s = await go(e, true); assert.deepEqual([s.state, s.did], ['done', { accepted: 1, sent: 1, paid: 1 }]); assert.equal(asks(e).find(x => x[0] === 'Quill')![1], 'delivered'); assert.notEqual(asks(e).find(x => x[0] === 'Moss')![1], 'accepted');
    const f = pages(); assert.deepEqual((await go(f, false)).did, { accepted: 0, sent: 0, paid: 0 }); assert.notEqual(asks(f).find(x => x[0] === 'Quill')![1], 'delivered');
    const g = pages(); g.run(op('media.autopilot', { on: true })); assert.equal(look(g).pages, false);
});

test('what is followed goes with the story’s file, for its owner', () => {
    const e = harbour(); close(e); seenAll(e); set(e, { follow: { key: `matter:${matter(e, CLOSED).id}`, on: true } }); const out = exportStory(e.ctx(), e.p, e.story); assert.equal(out.kind, 'ok'); if (out.kind !== 'ok') return;
    const r = importStory(e.ctx(), e.p, JSON.parse(JSON.stringify(out.file)), null);
    assert.equal(r.kind, 'ok', JSON.stringify(r)); if (r.kind !== 'ok') return; const v = AroundView.parse(readAround(e.ctx(), e.p, r.receipt.story.id)); assert.deepEqual([v.follows, v.fresh, v.matters[0]!.versions[0]!.headline], [[`matter:${v.matters[0]!.id}`], [], CLOSED]);
});
