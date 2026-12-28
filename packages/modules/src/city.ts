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
import { STAMP, addMinutes, toMs } from './when.ts';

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
