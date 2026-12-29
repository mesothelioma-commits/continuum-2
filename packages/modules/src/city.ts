// City 1.0.0 (P06.4, legacy city.event, world.claim, news.add, citylife.start): the shared world beyond the scene.
// Noticeable public happenings in the city (a closure, a fire, a festival), local news, things scarce in a world many
// stories share (the last unit, a lease, a lot: one story holds it at a time; another story's claim on it is refused
// and shown as a conflict, never merged; between two other stories publication order decides), and from when the
// city has a life of its own. What another story published comes in through the engine (role system, with from: the
// story it came from, chat: which story holds a claim, rank: its place in publication order). Follows Continuum Next
// 0.99.160 (src/state/cityops.js, calendar.js news.add, citylife.js citylife.start), except that the city's weekly life
// (residents' trips, pets, ups and downs, venue news; runCityLife) is not run yet (follow-ups).
import { z } from 'zod';
import type { ModuleDef, PlanCtx, Reader } from '@cn2/core';
import { no, op } from './shared.ts';
import { STAMP, addMinutes, hash, stamp, toMs } from './when.ts';

const CITY_LOG_MAX = 300, NEWS_MAX = 200;
const Happening = z.strictObject({ at: z.string(), text: z.string().max(300), place: z.string().optional(), from: z.string().optional() });
type Happening = z.infer<typeof Happening>;
const News = z.strictObject({ at: z.string(), headline: z.string().max(160), text: z.string().max(500).optional(), place: z.string().optional(), from: z.string().optional() });
type News = z.infer<typeof News>;
const Claim = z.strictObject({ resource: z.string().max(120), what: z.string().max(200), by: z.string(), owner: z.string(), at: z.string().regex(STAMP), rank: z.number().optional() });
type Claim = z.infer<typeof Claim>;
const Life = z.strictObject({ since: z.string().regex(STAMP), off: z.literal(true).optional(), trips: z.array(z.string()).max(20).optional(), rate: z.number().min(0).max(0.3).optional() });
type Life = z.infer<typeof Life>;
const State = z.strictObject({ log: z.array(Happening).max(CITY_LOG_MAX), news: z.array(News).max(NEWS_MAX), claims: z.record(z.string(), Claim), releases: z.record(z.string(), z.record(z.string(), z.number())), life: Life.nullable() });
type State = z.infer<typeof State>;
type Ctx = PlanCtx<State>;
const nowOf = (r: Reader) => r.select<string>('clock', 'at');
const placeId = (r: Reader, ref: string | undefined) => { if (!ref) return null; const f = r.select<{ id: string } | { refuse: unknown }>('place', 'find', ref, 'payload.place'); return 'id' in f ? f.id : null; };
/** A Monday 00:00 on or before t. */
function mondayOf(t: string) { const back = (new Date(toMs(t)).getUTCDay() + 6) % 7; return addMinutes(`${t.slice(0, 10)}T00:00:00`, -back * 1440); }
/** From another story: the engine, saying which. */
const fromWorld = (c: Ctx, p: { from?: string }) => c.role === 'system' && p.from !== undefined;

export const city: ModuleDef<State> = {
    id: 'city', version: '1.0.0', engine: '^1.0.0',
    summary: 'The shared world beyond the scene: public happenings, local news, scarce things one story holds at a time, and when the city\'s own life begins.',
    requires: { clock: '^2.0.0', place: '^1.2.0' },
    state: State, initial: { log: [], news: [], claims: {}, releases: {}, life: null },
    commands: {
        'city.event': {
            summary: 'A noticeable public happening in the city: what, and where (a place it names, if known). The same words at the same time once.',
            schema: 1, payload: z.strictObject({ text: z.string().max(4000), place: z.string().max(200).optional(), at: z.string().max(40).optional(), from: z.string().max(120).optional() }), permissions: ['owner', 'player', 'system', 'model'],
            plan: (c: Ctx, p: { text: string; place?: string; at?: string; from?: string }) => {
                const text = p.text.trim().slice(0, 300);
                if (!text) return no('payload.text', 'text is required');
                const world = fromWorld(c, p), at = world && p.at ? p.at : nowOf(c.read);
                if (c.state.log.some(x => x.text === text && x.at === at)) return {};
                const place = placeId(c.read, p.place);
                return { events: [{ type: 'city.happened', data: { at, text, ...(place ? { place } : {}), ...(world ? { from: p.from || 'another story' } : {}) } }] };
            },
        },
        'city.news': {
            summary: 'A local news story: headline (or text), text, place; at, only from the campaign, a hand or another story. The same headline once.',
            schema: 1, payload: z.strictObject({ headline: z.string().max(4000).optional(), text: z.string().max(4000).optional(), at: z.string().max(40).optional(), place: z.string().max(200).optional(), from: z.string().max(120).optional() }),
            permissions: ['owner', 'player', 'system', 'model'],
            plan: (c: Ctx, p: { headline?: string; text?: string; at?: string; place?: string; from?: string }) => {
                const headline = (p.headline ?? p.text ?? '').trim().slice(0, 160);
                if (!headline) return no('payload.headline', 'Missing headline');
                if (c.state.news.some(n => n.headline === headline)) return {};
                const at = c.role !== 'model' && p.at ? p.at.slice(0, 19) : nowOf(c.read), place = placeId(c.read, p.place);
                return { events: [{ type: 'city.newsAdded', data: { at, headline, ...(p.text && p.headline ? { text: p.text.trim().slice(0, 500) } : {}), ...(place ? { place } : {}), ...(fromWorld(c, p) ? { from: p.from || 'another story' } : {}) } }] };
            },
        },
        'city.claim': {
            summary: 'Something scarce in the shared world is taken (resource, what) or let go (release: true). Refused while another story holds it.',
            schema: 1,
            payload: z.strictObject({ resource: z.string().max(4000), what: z.string().max(4000).optional(), release: z.boolean().optional(), from: z.string().max(120).optional(), chat: z.string().max(120).optional(), rank: z.number().optional() }),
            permissions: ['owner', 'player', 'system', 'model'],
            plan: (c: Ctx, p: { resource: string; what?: string; release?: boolean; from?: string; chat?: string; rank?: number }) => {
                const resource = p.resource.trim().slice(0, 120);
                if (!resource) return no('payload.resource', 'resource is required');
                const k = resource.toLowerCase(), cur = c.state.claims[k], world = fromWorld(c, p);
                const by = world ? (p.from || 'another story') : 'this story', owner = world ? `chat:${p.chat ?? p.from ?? '?'}` : 'self';
                const rank = world && p.rank != null ? p.rank : null;
                if (rank != null && !p.release && (c.state.releases[k]?.[owner] ?? 0) > rank) return {};
                const events: Array<{ type: string; data: unknown }> = [];
                if (rank != null && p.release) events.push({ type: 'city.released', data: { key: k, owner, rank: Math.max(c.state.releases[k]?.[owner] ?? 0, rank) } });
                const holder = cur ? cur.owner : null;
                const settled = !!cur && holder !== owner && rank != null && String(holder).startsWith('chat:') && cur.rank != null;
                if (settled && cur!.rank! > rank!) return { events };
                if (cur && holder !== owner && !(settled && !p.release)) return no('payload.resource', `"${resource}" is already claimed by ${cur.by}`);
                if (p.release) { if (cur) events.push({ type: 'city.claimed', data: { key: k, claim: null } }); return { events }; }
                events.push({ type: 'city.claimed', data: { key: k, claim: { resource, what: (p.what ?? '').slice(0, 200), by, owner, at: nowOf(c.read), ...(rank != null ? { rank } : {}) } } });
                return { events };
            },
        },
        'city.life': {
            summary: 'From when the city has a life of its own (a date: its week starts on the Monday before), whether it is off, the trips its people take, and how often things happen to them (0–0.3 a week). By the world.',
            schema: 1, payload: z.strictObject({ since: z.string().max(40), off: z.boolean().optional(), trips: z.array(z.string().max(200)).max(100).optional(), rate: z.number().optional() }), permissions: ['owner', 'player', 'system'],
            plan: (c: Ctx, p: { since: string; off?: boolean; trips?: string[]; rate?: number }) => {
                if (!/^\d{4}-\d{2}-\d{2}/.test(p.since)) return no('payload.since', 'since must be a date like 2026-08-24');
                const t = p.since.length === 10 ? `${p.since}T00:00:00` : p.since.length === 16 ? `${p.since}:00` : p.since.slice(0, 19);
                if (!STAMP.test(t) || Number.isNaN(toMs(t))) return no('payload.since', 'since must be a date like 2026-08-24');
                const was = c.state.life ?? {};
                const life: Life = { ...was, since: mondayOf(t), ...(p.off ? { off: true as const } : {}) } as Life;
                if (p.trips) life.trips = p.trips.slice(0, 20);
                if (p.rate != null) life.rate = Math.max(0, Math.min(0.3, Number(p.rate) || 0));
                return { events: [{ type: 'city.lifeSet', data: life }] };
            },
        },
    },
    events: {
        'city.happened': { summary: 'A public happening.', data: Happening, reduce: (s, d: Happening) => ({ ...s, log: [...s.log, d].slice(-CITY_LOG_MAX) }) },
        'city.newsAdded': { summary: 'A local news story.', data: News, reduce: (s, d: News) => ({ ...s, news: [...s.news, d].sort((a, b) => a.at.localeCompare(b.at)).slice(-NEWS_MAX) }) },
        'city.claimed': {
            summary: 'Who holds a scarce thing (null: nobody).', data: z.strictObject({ key: z.string(), claim: Claim.nullable() }),
            reduce: (s, d: { key: string; claim: Claim | null }) => { const claims = { ...s.claims }; if (d.claim) claims[d.key] = d.claim; else delete claims[d.key]; return { ...s, claims }; },
        },
        'city.released': {
            summary: 'Where in publication order a story let something go.', data: z.strictObject({ key: z.string(), owner: z.string(), rank: z.number() }),
            reduce: (s, d: { key: string; owner: string; rank: number }) => ({ ...s, releases: { ...s.releases, [d.key]: { ...(s.releases[d.key] ?? {}), [d.owner]: d.rank } } }),
        },
        'city.lifeSet': { summary: 'When the city\'s life begins.', data: Life, reduce: (s, d: Life) => ({ ...s, life: d }) },
    },
    selectors: { state: s => s, news: s => s.news, log: s => s.log, claims: s => Object.values(s.claims) },
    modelView: s => ({ news: s.news.slice(-5).map(n => n.headline) }), modelFields: ['news'],
    examples: [
        { name: 'the bridge is closed', role: 'model', ops: [op('city.event', { text: 'The harbour bridge is closed for repairs.' })], expect: 'ok' },
        { name: 'a happening needs words', ops: [op('city.event', { text: ' ' })], expect: 'refused' },
        { name: 'local news', role: 'model', ops: [op('city.news', { headline: 'Bakery wins a prize', text: 'The corner bakery took first place.' })], expect: 'ok' },
        { name: 'the last loft is taken', ops: [op('city.claim', { resource: 'Loft 4B', what: 'a lease' })], expect: 'ok' },
        { name: 'a claim needs its thing', ops: [op('city.claim', { resource: '' })], expect: 'refused' },
        { name: 'the city has a life from a Monday', ops: [op('city.life', { since: '2026-08-26', rate: 0.1 })], expect: 'ok' },
        { name: 'the world sets it, not the story', role: 'model', ops: [op('city.life', { since: '2026-08-26' })], expect: 'forbidden' },
    ],
};

// ---- 1.1.0 (P09.1): the city's own life, week by week ----
// Residents' lives and the town's venues move on between scenes: people start seeing each other, get engaged, split up,
// travel, fall ill, take up classes, adopt pets, move house; places have news, and now and then a short renovation.
// Nothing is rolled at random: what happens is a function of the world's name, the week and the person or place (by
// name), so stories set in the same world see the same city without sharing a file, whatever order they were told about
// its people in, and one long skip gives what many short ones give. Weeks run once each, from a fixed Monday (city.life; else
// six weeks before the clock first moved), at most two years of them at a time; the rest at the next move of the clock.
// The story's own people are never touched, nobody tied to them moves away, and nobody whose record already names a
// partner gets a new one. Follows Continuum Next 0.99.160 (src/state/citylife.js), except that people and places are taken in
// the order of their names (v1: the order they were added), and that what the city gave someone is kept here, not on
// their record.
const WEEK = 7 * 1440, WEEKS_AT_ONCE = 104, LIVED_MAX = 160;
const Span = z.strictObject({ from: z.string().regex(STAMP), until: z.string().regex(STAMP) });
const Partner = z.strictObject({ id: z.string(), name: z.string(), since: z.string().regex(STAMP), engaged: z.string().regex(STAMP).optional(), until: z.string().regex(STAMP).optional() });
const Person = z.strictObject({ partner: Partner.optional(), away: Span.extend({ where: z.string().max(200) }).optional(), sick: Span.optional(), pet: z.string().max(300).optional() });
type Person = z.infer<typeof Person>;
export const LIFE_KINDS = ['dating', 'breakup', 'engaged', 'trip', 'sick', 'class', 'up', 'down', 'family', 'pet', 'move', 'venue', 'closed'] as const;
const Lived = z.strictObject({ at: z.string().regex(STAMP), kind: z.enum(LIFE_KINDS), text: z.string().max(300), who: z.array(z.string()).max(2).optional(), place: z.string().optional(), until: z.string().regex(STAMP).optional(), where: z.string().max(200).optional() });
type Lived = z.infer<typeof Lived>;
const Life110 = Life.extend({ world: z.string().min(1).max(120).optional(), through: z.string().regex(STAMP).optional() });
type Life110 = z.infer<typeof Life110>;
const State110 = State.extend({ life: Life110.nullable(), lived: z.array(Lived).max(LIVED_MAX), people: z.record(z.string(), Person) });
type State110 = z.infer<typeof State110>;
type Ctx110 = PlanCtx<State110>;

const roll = (key: string) => parseInt(hash(key), 36) / 2 ** 53;
const pick = <T>(list: readonly T[], key: string): T => list[Math.floor(roll(key) * list.length) % list.length]!;
const TAKEN = /\b(husband|wife|married|girlfriend|boyfriend|partner|fianc[eé]e?|engaged|spouse)\b/i;
const TRIPS = ['out of town to visit family', 'away for a long weekend', 'on a work trip', 'on a short vacation', 'at a friend\'s wedding out of town'];
// Written around the name, never a pronoun: nobody's pronouns are guessed.
const PETS = ['{n} adopted a rescue dog', '{n} adopted a cat', '{n} adopted two kittens', '{n} took in a neighbor\'s old cat'];
const UPS = ['{n} got a raise', '{n} was promoted', '{n} finished a big project at work', '{n} won a small raffle prize', '{n} started saving for a trip', '{n} got good news from the doctor'];
const DOWNS = ['{n}\'s car broke down', '{n} is dealing with a leaky ceiling at home', '{n} lost a phone and is waiting for a new one', '{n} is sore after a fall on the wet pavement', '{n} had a rough week at work'];
const FAMILY = ['{n} has family visiting this week', '{n}\'s sibling just had a baby', '{n} is helping a parent move', '{n} reconnected with an old friend from school', '{n} is planning a birthday dinner'];
const ILL = ['a bad cold', 'the flu', 'a stomach bug'];
const PUBLIC = new Set(['dining', 'bar', 'café', 'cafe', 'bakery', 'music', 'club', 'shop', 'boutique', 'gym', 'market', 'studio', 'gallery', 'books', 'cinema', 'games', 'salon', 'diner', 'tattoo', 'hotel']);
const CLASSES: Record<string, string[]> = { studio: ['a morning class', 'an evening workshop'], gym: ['a new training program'], gallery: ['a drawing class'], library: ['a book club'], music: ['open-mic nights'], books: ['a reading group'] };
const VENUE_ANY = ['is having a busy week', 'is quieter than usual this week', 'has a help-wanted sign in the window', 'got a glowing local review'];
const VENUE: Record<string, string[]> = {
    dining: ['has a new seasonal menu', 'is running a weeknight special'], bar: ['has a new happy-hour deal', 'is hosting a trivia night this week'], café: ['has a new seasonal drink', 'changed its pastry supplier'],
    bakery: ['sold out early every day this week', 'added a new bread'], music: ['booked a touring band', 'had a packed show'], club: ['has a guest DJ this weekend', 'had a line around the block Saturday'],
    shop: ['is having a sale', 'got a new shipment in'], boutique: ['is having a sale', 'got a new collection in'], gym: ['added early classes', 'is running a membership deal'], market: ['has fresh local produce in'],
};
type Res = { id: string; name: string; age: number | null; about: string; ties: Array<{ to: string; text: string }>; home: string | null; inWorld?: true; story?: true };
type Pl = { id: string; name: string; sort: string };
const slugOf = (t: string) => t.toLowerCase().normalize('NFKD').replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-+|-+$/g, '').slice(0, 48) || 'x';
/** Records by a key made of their names (a second one of a name gets "-2"), in the order of the keys. */
function keyed<T extends { name: string }>(list: readonly T[]): Array<{ key: string; x: T }> {
    const seen = new Map<string, number>();
    return list.map(x => { const b = slugOf(x.name), n = (seen.get(b) ?? 0) + 1; seen.set(b, n); return { key: n === 1 ? b : `${b}-${n}`, x }; }).sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
}
const covers = (x: { from: string; until: string } | undefined, t: string) => !!x && x.from <= t && t < x.until;
const minutesFrom = (a: string, b: string) => (toMs(b) - toMs(a)) / 60000;
/** The first week not yet lived, and how the city's life stands; null when it has none (off, or nobody lives here). */
function nextWeek(s: State110, r: Reader, from: string): { life: Life110; week: string } | null {
    if (s.life?.off || !r.has('resident') || !r.select<Res[]>('resident', 'all').length) return null;
    const life: Life110 = s.life ?? { since: mondayOf(addMinutes(from, -42 * 1440)) };
    return { life, week: life.through ? addMinutes(life.through, WEEK) : life.since };
}
type Week = { through: string; people: Record<string, Person>; lived: Lived[]; closures: Array<{ place: string; from: string; until: string; why: string }>; moves: Array<{ resident: string; home: string }> };
/** Every whole week that has begun by `to`, from `week` on. */
function live(s: State110, r: Reader, life: Life110, week0: string, to: string): Week | null {
    const W = life.world ?? 'world', rate = life.rate ?? 0.07;
    const cast = r.has('actor') ? r.select<Array<{ name: string }>>('actor', 'all').map(a => a.name.toLowerCase()) : [];
    const firsts = cast.map(n => n.split(' ')[0]!).filter(n => n.length > 2), firstWords = firsts.map(f => new RegExp(`\\b${f.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`));
    const all = r.select<Res[]>('resident', 'all'), marked = all.some(x => x.inWorld);
    // Only the world's own people, so every story in it runs the same city; a base without the mark: whoever the story did not add.
    const people = keyed(all).filter(({ x }) => !cast.includes(x.name.toLowerCase()) && (marked ? x.inWorld : !x.story)).map(({ key, x }) => {
        const ties = JSON.stringify(x.ties).toLowerCase(), about = x.about.toLowerCase();
        return { key, x, taken: TAKEN.test(`${x.about} ${ties}`), anchored: cast.some(n => ties.includes(n)) || firsts.some((f, i) => ties.includes(f) || firstWords[i]!.test(about)) };
    });
    const places = keyed(r.select<Pl[]>('place', 'all')), hrs = r.has('hours') ? r.select<Record<string, string>>('hours', 'all') : {};
    const districts = places.filter(p => p.x.sort === 'district'), classes = places.filter(p => CLASSES[p.x.sort] && hrs[p.x.id]), venues = places.filter(p => hrs[p.x.id] && !/private/i.test(hrs[p.x.id]!) && PUBLIC.has(p.x.sort));
    const lives: Record<string, Person> = { ...s.people }, touched = new Set<string>(), homes = new Map(all.map(x => [x.id, x.home]));
    const out: Week = { through: '', people: {}, lived: [], closures: [], moves: [] };
    const set = (id: string, part: Person) => { lives[id] = { ...lives[id], ...part }; touched.add(id); };
    const paired = (id: string) => { const p = lives[id]?.partner; return !!p && !p.until; };
    for (let n = 0, week = week0; n < WEEKS_AT_ONCE && week <= to; n++, week = addMinutes(week, WEEK)) {
        out.through = week;
        // Nobody who was with someone when the week began is free in it.
        const spoken = new Set(people.filter(o => paired(o.x.id)).map(o => o.x.id));
        const at = (key: string) => addMinutes(week, Math.floor(roll(`${key}|d`) * 7) * 1440 + 9 * 60 + Math.floor(roll(`${key}|h`) * 11 * 60));
        for (const { key: k, x, taken, anchored } of people) {
            const key = `${W}|${k}|${week}`;
            if (roll(key) >= rate) continue;
            const c = lives[x.id] ?? {}, mate = c.partner && !c.partner.until ? c.partner : null, options: Array<[Lived['kind'], number]> = [];
            if (!mate && x.age && x.age >= 21 && !taken) options.push(['dating', 3]);
            if (mate && minutesFrom(mate.since, week) > 3 * WEEK) { options.push(['breakup', 1]); if (minutesFrom(mate.since, week) > 16 * WEEK && !mate.engaged) options.push(['engaged', 1]); }
            if (!covers(c.away, week)) options.push(['trip', 3], ['sick', 2]);
            options.push(['class', 2], ['up', 2], ['down', 2], ['family', 2]);
            if (!c.pet) options.push(['pet', 1]);
            if (!anchored) options.push(['move', 0.5]);
            let left = roll(`${key}|k`) * options.reduce((a, [, w]) => a + w, 0), kind = options[0]![0];
            for (const [o, w] of options) if ((left -= w) < 0) { kind = o; break; }
            const when = at(key), add = (e: Omit<Lived, 'at' | 'kind'>, who: string[] = [x.name]) => out.lived.push({ at: when, kind, who, ...e });
            if (kind === 'dating') {
                const last = (t: string) => t.split(' ').at(-1);
                const pool = people.filter(o => o.x.id !== x.id && o.x.age && Math.abs(o.x.age - x.age!) <= 8 && !spoken.has(o.x.id) && !paired(o.x.id) && last(o.x.name) !== last(x.name) && !o.taken);
                if (!pool.length) continue;
                const o = pick(pool, `${key}|who`).x;
                set(x.id, { partner: { id: o.id, name: o.name, since: when } }); set(o.id, { partner: { id: x.id, name: x.name, since: when } });
                add({ text: `${x.name} and ${o.name} have started seeing each other` }, [x.name, o.name]);
            } else if (kind === 'breakup' || kind === 'engaged') {
                const change = kind === 'breakup' ? { until: when } : { engaged: when }, other = lives[mate!.id]?.partner;
                set(x.id, { partner: { ...mate!, ...change } });
                if (other?.id === x.id) set(mate!.id, { partner: { ...other, ...change } });
                add({ text: `${x.name} and ${mate!.name} ${kind === 'breakup' ? 'have split up' : 'got engaged'}` }, [x.name, mate!.name]);
            } else if (kind === 'trip') {
                const until = addMinutes(when, (3 + Math.floor(roll(`${key}|len`) * 8)) * 1440), where = pick(life.trips?.length ? life.trips : TRIPS, `${key}|where`);
                set(x.id, { away: { from: when, until, where } });
                add({ until, where, text: `${x.name} is ${/^(out|away|on|at|in|visiting)\b/.test(where) ? where : `away in ${where}`} until ${until.slice(0, 10)}`.slice(0, 300) });
            } else if (kind === 'sick') {
                const until = addMinutes(when, (2 + Math.floor(roll(`${key}|len`) * 4)) * 1440);
                set(x.id, { sick: { from: when, until } });
                add({ until, text: `${x.name} is home sick with ${pick(ILL, `${key}|what`)}` });
            } else if (kind === 'class') {
                if (!classes.length) continue;
                const v = pick(classes, `${key}|v`).x;
                add({ place: v.id, text: `${x.name} has started ${pick(CLASSES[v.sort]!, `${key}|c`)} at ${v.name}` });
            } else if (kind === 'pet') {
                const pet = pick(PETS, `${key}|p`).replace('{n}', x.name);
                set(x.id, { pet });
                add({ text: pet });
            } else if (kind === 'move') {
                const to2 = districts.filter(p => p.x.id !== homes.get(x.id));
                if (!to2.length) continue;
                const h = pick(to2, `${key}|m`).x;
                homes.set(x.id, h.id);
                out.moves.push({ resident: x.id, home: h.id });
                add({ text: `${x.name} moved to ${h.name}` });
            } else add({ text: pick(kind === 'up' ? UPS : kind === 'down' ? DOWNS : FAMILY, `${key}|t`).replace('{n}', x.name) });
        }
        for (const { key: k, x } of venues) {
            const key = `${W}|${k}|${week}`, r0 = roll(key);
            if (r0 < 0.003) {
                const when = at(key), until = addMinutes(when, (3 + Math.floor(roll(`${key}|len`) * 8)) * 1440);
                out.closures.push({ place: x.id, from: when, until, why: 'renovation' });
                out.lived.push({ at: when, place: x.id, kind: 'closed', until, text: `${x.name} is closed for renovation until ${until.slice(0, 10)}` });
            } else if (r0 < 0.025) out.lived.push({ at: at(key), place: x.id, kind: 'venue', text: `${x.name} ${pick([...(VENUE[x.sort] ?? []), ...VENUE_ANY], `${key}|n`)}` });
        }
    }
    if (!out.through) return null;
    out.lived = out.lived.sort((a, b) => toMs(a.at) - toMs(b.at)).slice(-LIVED_MAX);
    for (const id of touched) out.people[id] = lives[id]!;
    // Someone who moved twice in one long skip lives where they went last.
    out.moves = [...new Map(out.moves.map(m => [m.resident, m])).values()];
    return out;
}
const lifeAt = (s: State110, name: string, t: string) => {
    const span = (kind: Lived['kind']) => { const e = s.lived.findLast(x => x.kind === kind && x.who?.[0] === name && x.at <= t); return e?.until && t < e.until ? { from: e.at, until: e.until, where: e.where ?? '' } : null; };
    return { away: span('trip'), sick: span('sick') };
};
const base = city as unknown as ModuleDef<State110>;
const tick = { summary: 'The weeks that have begun are lived.', react: (c: { read: Reader }, d: { minutes?: number }) => {
    // Where the clock came from, so a life nobody dated begins on the same day however far the first jump goes.
    const to = nowOf(c.read), from = addMinutes(to, -(d.minutes ?? 0));
    return c.read.select<boolean>('city', 'weekDue', c.read, to, from) ? [op('city.week', { from })] : [];
} };

export const city110: ModuleDef<State110> = {
    ...base, version: '1.1.0',
    summary: 'The shared world beyond the scene: public happenings, local news, scarce things one story holds at a time, and the city\'s own life, week by week (people\'s trips, partners, ups and downs, moves; places\' news and short renovations).',
    optional: { actor: '^1.0.0', resident: '^1.1.0', hours: '^1.1.0' },
    state: State110, initial: { ...city.initial, life: null, lived: [], people: {} },
    commands: {
        ...base.commands,
        'city.life': {
            summary: `${city.commands['city.life']!.summary} world: the name the world goes by; stories that say the same one live the same weeks.`,
            schema: 1, payload: z.strictObject({ since: z.string().max(40), off: z.boolean().optional(), trips: z.array(z.string().max(200)).max(100).optional(), rate: z.number().optional(), world: z.string().trim().min(1).max(120).optional() }), permissions: ['owner', 'player', 'system'],
            plan: (c: Ctx110, p: { since: string; off?: boolean; trips?: string[]; rate?: number; world?: string }) => {
                const { world, ...rest } = p, out = city.commands['city.life']!.plan({ ...c, state: { ...c.state, life: null } } as never, rest);
                if ('refuse' in out) return out;
                const { off: _off, ...was } = c.state.life ?? { since: '' };
                return { events: [{ type: 'city.lifeSet', data: { ...was, ...(out.events![0]!.data as Life110), ...(world ? { world } : {}) } }] };
            },
        },
        'city.week': {
            summary: 'The weeks of the city\'s life that have begun and were not lived yet, at most two years of them (the engine, when the clock moves). from: the time it moved from; a life nobody dated begins six weeks before that.',
            schema: 1, payload: z.strictObject({ from: z.string().max(40).optional() }), permissions: ['system'],
            plan: (c: Ctx110, p: { from?: string }) => {
                const to = nowOf(c.read), n = nextWeek(c.state, c.read, p.from ?? to);
                const w = n && n.week <= to ? live(c.state, c.read, n.life, n.week, to) : null;
                if (!w) return {};
                return {
                    events: [{ type: 'city.weeksLived', data: { life: { ...n!.life, through: w.through }, lived: w.lived, people: w.people } }],
                    proposals: [...(w.closures.length && c.read.has('hours') ? [op('hours.closures', { list: w.closures })] : []), ...(w.moves.length ? [op('resident.homes', { moves: w.moves })] : [])],
                };
            },
        },
    },
    events: {
        ...base.events,
        'city.lifeSet': { summary: 'When the city\'s life begins, and how.', data: Life110, reduce: (s, d: Life110) => ({ ...s, life: d }) },
        'city.weeksLived': {
            summary: 'Weeks of the city\'s life went by, each once: what happened, and how it left people.', data: z.strictObject({ life: Life110, lived: z.array(Lived).max(LIVED_MAX), people: z.record(z.string(), Person) }),
            reduce: (s, d: { life: Life110; lived: Lived[]; people: Record<string, Person> }) => ({ ...s, life: d.life, lived: [...s.lived, ...d.lived].slice(-LIVED_MAX), people: { ...s.people, ...d.people } }),
            affected: (d: { people: Record<string, Person> }) => Object.keys(d.people),
        },
    },
    selectors: {
        ...base.selectors,
        lived: s => s.lived,
        /** What the city has given a resident (partner, pet, the latest trip and illness), or nothing. */
        personOf: (s, id: string) => s.people[id] ?? {},
        /** A resident at t: away, ill, with whom. */
        lifeNow: (s, id: string, name: string, t: string) => { const p = s.people[id]?.partner; return { ...lifeAt(s, name, t), partner: p && p.since <= t && !(p.until && p.until <= t) ? p : null }; },
        /** What has lately happened to someone, newest last. */
        lifeOf: (s, name: string, t: string, days = 42, max = 3) => s.lived.filter(e => e.who?.includes(name) && e.at <= t && minutesFrom(e.at, t) <= days * 1440).slice(-max),
        /** Has a week begun that was not lived? (Read with the reader of whoever asks.) */
        weekDue: (s, r: Reader, t: string, from = t) => { const n = nextWeek(s, r, from); return !!n && n.week <= t; },
    },
    hooks: [{ on: 'clock.advanced', ...tick }, { on: 'clock.set', ...tick }],
    migration: {
        summary: 'Up from 1.0.0: the same city; its weeks are lived from the day its life was set to begin (else six weeks before the time the clock next moves from). Down: what the weeks brought is dropped.',
        up: (prev: unknown) => ({ ...structuredClone(prev as State), lived: [], people: {} }),
        down: (cur: unknown) => { const { lived: _l, people: _p, life, ...rest } = structuredClone(cur as State110); if (life) { delete life.world; delete life.through; } return { ...rest, life }; },
    },
    examples: [
        ...city.examples,
        { name: 'two stories of one world', ops: [op('city.life', { since: '2026-08-26', world: 'Harbour' })], expect: 'ok' },
        { name: 'only the engine lives the weeks', ops: [op('city.week', {})], expect: 'forbidden' },
    ],
};

// ---- 1.2.0 (P10.2-4): reports that go on ----
// A report is what was said in public about one matter, by whom, and for what it is worth: an announcement, a report,
// or a rumour. What is said about the same matter later (an update, a correction, a dispute, a retraction) is a report
// of its own on the same thread: what was said before stays as it was said. A report that a line or a place is shut
// shuts it, a correction of its times corrects them, and a retraction opens it again, so that the map, the hours and
// the news never disagree.
export const REPORT_AS = ['announced', 'reported', 'rumour'] as const, REPORT_CHANGE = ['update', 'correction', 'dispute', 'retraction'] as const;
const REPORTS_MAX = 400;
const Report = z.strictObject({
    id: z.string(), of: z.string(), at: z.string().regex(STAMP), headline: z.string().min(1).max(160), text: z.string().max(500).optional(), as: z.enum(REPORT_AS), by: z.string().max(120).optional(), change: z.enum(REPORT_CHANGE).optional(),
    starts: z.string().regex(STAMP).optional(), ends: z.string().regex(STAMP).optional(), place: z.string().optional(), line: z.string().optional(), shut: z.boolean().optional(),
    from: z.string().max(120).optional(), came: z.string().regex(STAMP).optional(),
});
export type Report = z.infer<typeof Report>;
const State120 = State110.extend({ reports: z.array(Report).max(REPORTS_MAX) });
type State120 = z.infer<typeof State120>;
type ReportIn = { headline: string; text?: string; as?: Report['as']; by?: string; about?: string; change?: Report['change']; place?: string; line?: string; shut?: boolean; starts?: string; ends?: string; at?: string; from?: string };
/** The newest report of the matter this names: by a report's id, or by what any report of it was headed. */
const matter = (list: readonly Report[], ref: string) => { const r = ref.trim().toLowerCase(), hit = list.findLast(x => x.id === ref || x.headline.toLowerCase() === r); return hit ? list.findLast(x => x.of === hit.of)! : null; };
/** Room for the new: whole matters go, the longest quiet first, never a part of one. */
function kept(list: Report[]): Report[] {
    let out = list;
    while (out.length > REPORTS_MAX) { const last = new Map(out.map(x => [x.of, x.at])), old = [...last].sort((a, b) => a[1].localeCompare(b[1]))[0]![0]; out = last.size > 1 ? out.filter(x => x.of !== old) : out.slice(-REPORTS_MAX); }
    return out;
}
const upto110 = city110 as unknown as ModuleDef<State120>;
export const city120: ModuleDef<State120> = {
    ...upto110, version: '1.2.0',
    summary: `${city110.summary} Reports of one matter are kept together, each as it was said, with corrections and retractions; one that shuts a line or a place does so.`,
    optional: { ...city110.optional, travel: '^1.1.0' },
    state: State120, initial: { ...city110.initial, reports: [] },
    commands: {
        ...upto110.commands,
        'city.report': {
            summary: 'Something said in public about a matter: headline, text, as (announced, reported or rumour), by (who says it), place or line it is about, starts and ends of what it is about; shut: true when the line or place is closed for that time. More about the same matter: about (the earlier headline) with change (update, correction, dispute, retraction); what is not said again stays. Use this for a closure people are told of.',
            schema: 1, payload: z.strictObject({
                headline: z.string().trim().min(1).max(160), text: z.string().trim().max(500).optional(), as: z.enum(REPORT_AS).optional(), by: z.string().trim().max(120).optional(), about: z.string().max(200).optional(), change: z.enum(REPORT_CHANGE).optional(),
                place: z.string().max(200).optional(), line: z.string().max(120).optional(), shut: z.boolean().optional(), starts: z.string().max(40).optional(), ends: z.string().max(40).optional(), at: z.string().max(40).optional(), from: z.string().max(120).optional(),
            }), permissions: ['owner', 'player', 'system', 'model'],
            plan: (c: PlanCtx<State120>, p: ReportIn) => {
                const now = nowOf(c.read), world = c.role === 'system' && p.from !== undefined, list = c.state.reports, was = p.about ? matter(list, p.about) : null;
                // The first word on it may never have reached this story: then what arrives is the first.
                if (p.about && !was && !world) return no('payload.about', `no report "${p.about}"`, 'not_found');
                if (p.change && !p.about) return no('payload.about', 'which report does it change?');
                const at = c.role !== 'model' && p.at ? stamp(p.at) : now, times: { starts?: string; ends?: string } = {};
                if (!at) return no('payload.at', `not a time: ${p.at}`, 'invalid');
                for (const k of ['starts', 'ends'] as const) { const t = p[k] ? stamp(p[k]!) : was?.[k]; if (t === null) return no(`payload.${k}`, `not a time: ${p[k]}`, 'invalid'); if (t) times[k] = t; }
                if (times.starts && times.ends && times.ends <= times.starts) return no('payload.ends', 'it would end before it starts');
                let place = was?.place, line = was?.line;
                if (p.place) { const id = placeId(c.read, p.place); if (!id && !world) return no('payload.place', `no place "${p.place}"`, 'not_found'); place = id ?? undefined; }
                if (p.line) {
                    const all = c.read.has('travel') ? c.read.select<Array<{ id: string; name: string }>>('travel', 'lines') : [], l = all.find(x => x.id === p.line || x.name.toLowerCase() === p.line!.trim().toLowerCase());
                    if (!l && !world) return no('payload.line', `no line "${p.line}"`, 'not_found');
                    line = l?.id;
                }
                const change = was ? p.change ?? 'update' : undefined, shut = change === 'retraction' ? false : p.shut ?? was?.shut;
                if (shut && !line && !place && !world) return no('payload.shut', 'say which line or place is shut');
                const said = { headline: p.headline, ...(p.text ? { text: p.text } : {}), as: p.as ?? was?.as ?? 'reported' as const, ...(p.by ? { by: p.by } : {}), ...(change ? { change } : {}), ...times, ...(place ? { place } : {}), ...(line ? { line } : {}), ...(shut !== undefined ? { shut } : {}) };
                // The same words again, from wherever, are not news.
                const same = list.findLast(x => x.headline.toLowerCase() === p.headline.toLowerCase() && (!was || x.of === was.of));
                if (same && (!was || same.id === was.id) && ['text', 'as', 'by', 'starts', 'ends', 'place', 'line', 'shut'].every(k => (same as Record<string, unknown>)[k] === (said as Record<string, unknown>)[k] || (!was && said[k as 'text'] === undefined))) return {};
                const id = c.newId(), r: Report = { id, of: was?.of ?? id, at, ...said, ...(world ? { from: p.from || 'another story' } : {}), ...(world && at < now ? { came: now } : {}) };
                const why = (p.text && p.text.length <= 120 ? p.text : p.headline).slice(0, 120).replace(/\.$/, ''), out = [];
                if (shut) {
                    const t = { ...(times.starts ? { from: times.starts } : {}), ...(times.ends ? { until: times.ends } : {}), why };
                    // Another story's line may be unknown here, and its place with it: then it is news and nothing more.
                    if (line) out.push(op('travel.closure', { line, ...t })); else if (place && c.read.has('hours')) out.push(op('hours.close', { place, ...t }));
                } else if (was?.shut) {
                    if (was.line) out.push(op('travel.closure', { line: was.line, open: true }));
                    else if (was.place && c.read.has('hours') && c.read.select<Record<string, { until: string | null }>>('hours', 'closures')[was.place] && !(was.ends && was.ends <= now)) out.push(op('hours.reopen', { place: was.place }));
                }
                return { events: [{ type: 'city.reported', data: r }], proposals: out };
            },
        },
    },
    events: { ...upto110.events, 'city.reported': { summary: 'Something was said in public about a matter; what was said before stays.', data: Report, reduce: (s, d: Report) => ({ ...s, reports: kept([...s.reports, d]) }), affected: (d: Report) => (d.place ? [d.place] : []) } },
    selectors: { ...upto110.selectors, reports: s => s.reports },
    modelView: s => ({ news: s.news.slice(-5).map(n => n.headline), reports: [...new Map(s.reports.map(r => [r.of, r.headline])).values()].slice(-5) }), modelFields: ['news', 'reports'],
    migration: {
        summary: 'Up from 1.1.0: the same city, with no reports yet. Down: the reports are dropped; what they shut stays shut.',
        up: (prev: unknown) => ({ ...structuredClone(prev as State110), reports: [] }),
        down: (cur: unknown) => { const { reports: _, ...rest } = structuredClone(cur as State120); return rest; },
    },
    examples: [
        ...city110.examples!,
        { name: 'the gallery is shut for a day', setup: [op('place.create', { name: 'Gallery' }, 2)], ops: [op('city.report', { headline: 'Gallery closed on Tuesday', as: 'announced', by: 'The gallery', place: 'Gallery' })], expect: 'ok' },
        { name: 'its time was wrong', role: 'model', setup: [op('city.report', { headline: 'Market opens at nine', as: 'announced' })], ops: [op('city.report', { headline: 'Market opens at ten', about: 'Market opens at nine', change: 'correction' })], expect: 'ok' },
        { name: 'taken back', setup: [op('city.report', { headline: 'A film star is in town', as: 'rumour' })], ops: [op('city.report', { headline: 'No film star after all', about: 'A film star is in town', change: 'retraction' })], expect: 'ok' },
        { name: 'a correction of nothing', ops: [op('city.report', { headline: 'It was ten', change: 'correction' })], expect: 'refused' },
        { name: 'about something nobody reported', ops: [op('city.report', { headline: 'It was ten', about: 'The fair' })], expect: 'not_found' },
        { name: 'shut, but what?', ops: [op('city.report', { headline: 'It is shut', shut: true })], expect: 'refused' },
        { name: 'it ends before it starts', ops: [op('city.report', { headline: 'Fair', starts: '2026-05-02T10:00', ends: '2026-05-01T10:00' })], expect: 'refused' },
    ],
};
