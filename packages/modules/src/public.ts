// What a story may tell the world it is set in (P09.3, docs/WORLD-SIMULATION.md "Shared publication protocol"). Private
// by default: only the operations listed here have a public part, and of those only the fields named here, rebuilt one
// by one (never the operation itself, so a field added later stays private until it is listed). Judged on the story
// before and after the change: a place counts as public when it is a district or stands in one, and is not one the
// player has yet to find; a home is not. Why a place shut stays in the story, even as the notice on its door says it.
// Everything is said by name, since each story has its own ids. Follows Continuum Next 0.99.160 (src/state/world.js
// publicPart, services.js serviceListings), except for the reason of a closure, a business only some people know, and a
// place not found yet, which stay private. Pure.
import type { Operation } from '@cn2/core';
import { op } from './shared.ts';

/** Asks one module of a story's state; null when it is not installed. */
export type Ask = Readonly<{ sel: <T>(module: string, selector: string, ...args: unknown[]) => T | null; slice: <T>(module: string) => T | null }>;
/** One public part: what another story applies, a line saying it, the thing it is about, and, if it is for one story alone, which. */
export type PublicPart = Readonly<{ op: Operation; text: string; entity: string | null; to?: string }>;
export type PublicCtx = Readonly<{
    before: Ask; after: Ask;
    /** The story a fan-page message came from, if another story sent it. */
    asker: (user: string) => string | null;
}>;

const PUBLIC_PARENTS = new Set(['city', 'district', 'town', 'neighborhood', 'neighbourhood', 'area']);
const PHYSICAL = new Set(['indoor', 'outdoor']);
type Place = { id: string; name: string; kind: string; sort?: string; parent?: string | null; hidden?: true };
type Named = { id: string; name: string };
type Line = Named & { a: string; b: string };
type Said = { id: string; of: string; headline: string; place?: string; line?: string; from?: string; change?: string };
type P = Record<string, unknown>;
const low = (v: unknown) => String(v ?? '').trim().toLowerCase();
const text = (v: unknown, max = 300) => String(v ?? '').trim().slice(0, max);
const usd = (c: number) => `$${(c / 100).toFixed(c % 100 ? 2 : 0)}`;
const day = (t: string) => t.slice(0, 16).replace('T', ' ');

const find = <T extends Named>(a: Ask, module: string, sel: string, get: string, ref: unknown): T | null => {
    if (ref === undefined || ref === null || ref === '') return null;
    const f = a.sel<{ id: string } | { refuse: unknown }>(module, sel, ref, 'payload');
    return f && 'id' in f ? a.sel<T>(module, get, f.id) : null;
};
const byRef = <T extends Named>(list: readonly T[] | null, ref: unknown): T | null => {
    const r = low(ref), hits = (list ?? []).filter(x => x.id === ref || low(x.name) === r);
    return hits.length === 1 ? hits[0]! : null;
};
const placeIn = (a: Ask, ref: unknown) => find<Place>(a, 'place', 'find', 'get', ref);
const sortOf = (p: Place | null) => low(p ? p.sort || (PHYSICAL.has(p.kind) ? '' : p.kind) : '');
const parentOf = (a: Ask, p: Place) => (p.parent ? a.sel<Place>('place', 'get', p.parent) : null);
/** Out in the world: a district, or a place in one. Never a room in someone's home, nor a place still to be found. */
export function isPublic(a: Ask, p: Place | null): p is Place {
    return !!p && !p.hidden && (PUBLIC_PARENTS.has(sortOf(p)) || PUBLIC_PARENTS.has(sortOf(parentOf(a, p))));
}
/** A business only some people know of is not the world's to know. */
const everyone = (b: { knownBy?: unknown }) => b.knownBy === undefined || b.knownBy === 'all';
const pick = (p: P, keys: readonly string[]) => Object.fromEntries(keys.filter(k => p[k] !== undefined && p[k] !== null && p[k] !== '').map(k => [k, p[k]]));

type Rule = (p: P, c: PublicCtx, at: (ref: unknown) => Place | null) => PublicPart | null;
const about = (kind: string, name: string) => `${kind}:${name.toLowerCase()}`;
type Resident = Named & { job: string; look: string; home: string | null; work: string | null };
const resident = (c: PublicCtx, name: unknown) => (typeof name === 'string' ? c.after.sel<Resident>('resident', 'forName', name) ?? byRef(c.after.sel<Resident[]>('resident', 'all'), name) : null);
const was = (c: PublicCtx, id: string) => c.before.sel<Resident>('resident', 'get', id);

const RULES: Readonly<Record<string, Rule>> = {
    'city.claim': p => {
        const resource = text(p['resource'], 120), what = text(p['what'], 200), release = p['release'] === true;
        return resource ? { op: op('city.claim', { resource, ...(what ? { what } : {}), ...(release ? { release } : {}) }), text: release ? `${resource} is free again` : `${resource} is taken${what ? ` (${what})` : ''}`, entity: about('claim', resource) } : null;
    },
    'city.event': (p, c, at) => {
        const said = text(p['text']), x = at(p['place']), place = isPublic(c.after, x) ? x : null;
        // Something at a place that is not public is not told, and not told without its place either.
        return !said || (x && !place) ? null : { op: op('city.event', { text: said, ...(place ? { place: place.name } : {}) }), text: said, entity: place ? about('place', place.name) : null };
    },
    'city.news': (p, c, at) => {
        const headline = text(p['headline'] ?? p['text'], 160), x = at(p['place']), place = isPublic(c.after, x) ? x : null;
        return !headline || (x && !place) ? null : { op: op('city.news', { headline, ...(p['headline'] && p['text'] ? { text: text(p['text'], 500) } : {}), ...(place ? { place: place.name } : {}) }), text: `News: ${headline}`, entity: null };
    },
    // As it stands in the story, not as it was asked for: a correction that names no place is still about one.
    'city.report': (p, c) => {
        const all = c.after.sel<Said[]>('city', 'reports') ?? [], r = all.findLast(x => !x.from && x.headline.toLowerCase() === text(p['headline'], 160).toLowerCase());
        if (!r) return null;
        const x = r.place ? c.after.sel<Place>('place', 'get', r.place) : null, l = r.line ? (c.after.sel<Line[]>('travel', 'lines') ?? []).find(y => y.id === r.line) ?? null : null, end = (id: string) => isPublic(c.after, c.after.sel<Place>('place', 'get', id));
        if ((r.place && !isPublic(c.after, x)) || (r.line && !(l && end(l.a) && end(l.b)))) return null;
        const first = r.change ? all.find(y => y.of === r.of) : null;
        return { op: op('city.report', { ...pick(r as unknown as P, ['headline', 'text', 'as', 'by', 'change', 'shut', 'starts', 'ends']), ...(x ? { place: x.name } : {}), ...(l ? { line: l.name } : {}), ...(first ? { about: first.headline } : {}) }), text: `News: ${r.headline}`, entity: null };
    },
    'place.create': (p, c) => {
        const x = byRef(c.after.sel<Place[]>('place', 'all'), p['name']), parent = x && parentOf(c.after, x);
        if (!x || !parent || x.hidden || !PUBLIC_PARENTS.has(sortOf(parent))) return null;
        return { op: op('place.create', { name: x.name, parent: parent.name, ...pick(p, ['kind', 'sort']), ...(p['detail'] ? { detail: text(p['detail']) } : {}) }, 2), text: `New in ${parent.name}: ${x.name}${x.sort ? ` (${x.sort})` : ''}`, entity: about('place', x.name) };
    },
    'hours.set': (p, c, at) => {
        const x = at(p['place']), now = x && c.after.sel<string | null>('hours', 'of', x.id);
        return isPublic(c.after, x) && now !== c.before.sel<string | null>('hours', 'of', x.id) ? { op: op('hours.set', { place: x.name, hours: now ?? '' }), text: `${x.name} hours: ${now ?? 'none'}`, entity: about('place', x.name) } : null;
    },
    'hours.close': (p, c, at) => {
        const x = at(p['place']), shut = x && c.after.sel<Record<string, { from: string; until: string | null }>>('hours', 'closures')?.[x.id];
        return isPublic(c.after, x) && shut ? { op: op('hours.close', { place: x.name, from: shut.from, ...(shut.until ? { until: shut.until } : {}) }), text: `${x.name} is closed ${shut.until ? `until ${day(shut.until)}` : 'until further notice'}`, entity: about('place', x.name) } : null;
    },
    'hours.reopen': (p, c, at) => { const x = at(p['place']); return isPublic(c.after, x) ? { op: op('hours.reopen', { place: x.name }), text: `${x.name} is open again`, entity: about('place', x.name) } : null; },
    'business.add': (p, c, at) => {
        const b = byRef(c.after.sel<Array<Named & { kind: string; knownBy?: unknown }>>('business', 'all'), p['name']), x = at(p['place']), place = isPublic(c.after, x) ? x : null;
        if (!b || !everyone(b)) return null;
        return { op: op('business.add', { name: b.name, ...pick(p, ['kind', 'handle', 'person']), ...(place ? { place: place.name } : {}) }), text: `${b.name} is a ${text(p['kind']) || 'business'}${place ? ` (${place.name})` : ''}`, entity: about('business', b.name) };
    },
    'business.update': (p, c) => {
        const b = find<Named & { person?: string | null; knownBy?: unknown }>(c.before, 'business', 'find', 'get', p['business']);
        if (!b || !everyone(b)) return null;
        if (p['remove'] === true) return { op: op('business.update', { business: b.name, remove: true }), text: `${b.name} closes`, entity: about('business', b.name) };
        return p['person'] && p['person'] !== b.person ? { op: op('business.update', { business: b.name, person: p['person'] }), text: `${b.name}: ${text(p['person'], 80)}`, entity: about('business', b.name) } : null;
    },
    'resident.add': (p, c, at) => {
        const r = resident(c, p['name']);
        if (!r) return null;
        const where = Object.fromEntries((['home', 'work'] as const).flatMap(k => { const x = at(p[k]); return isPublic(c.after, x) ? [[k, x.name]] : []; }));
        return { op: op('resident.add', { name: r.name, ...pick(p, ['age', 'about', 'look', 'manner', 'job']), ...where }), text: `${r.name}${r.job ? `, ${r.job}` : ''}, lives in the city`, entity: about('resident', r.name) };
    },
    'resident.update': (p, c, at) => {
        const r = resident(c, p['name'] ?? p['resident']), old = r && was(c, r.id);
        if (!r || !old) return null;
        const out: P = {}, said: string[] = [];
        if (p['job'] && r.job !== old.job) { out['job'] = r.job; said.push(`now ${r.job}`); }
        if (p['look'] && r.look !== old.look) { out['look'] = r.look; said.push(`looks: ${r.look}`); }
        for (const k of ['home', 'work'] as const) { const x = at(p[k]); if (isPublic(c.after, x) && x.id !== old[k]) { out[k] = x.name; said.push(k === 'home' ? `lives in ${x.name}` : `works at ${x.name}`); } }
        return said.length ? { op: op('resident.update', { resident: old.name, ...out }), text: `${old.name}: ${said.join(', ')}`, entity: about('resident', old.name) } : null;
    },
    'resident.note': (p, c) => {
        const r = resident(c, p['resident']), said = text(p['text']);
        return r && said ? { op: op('resident.note', { resident: r.name, text: said }), text: `${r.name}: ${said}`, entity: about('resident', r.name) } : null;
    },
    'work.add': (p, _c, at) => {
        const title = text(p['title'], 100), x = at(p['place']);
        return title ? { op: op('work.add', { title, ...(x ? { place: x.name } : {}), ...pick(p, ['payCents', 'shiftHours', 'schedule', 'about', 'payday']) }), text: `Hiring: ${title}${x ? ` at ${x.name}` : ''}`, entity: about('job', title) } : null;
    },
    'work.update': (p, c) => {
        const j = byRef(c.before.sel<Array<Named & { place: string | null; open: boolean }>>('work', 'jobs'), p['job']);
        if (!j || p['open'] === undefined || p['open'] === j.open) return null;
        return { op: op('work.update', { job: j.name, open: p['open'] }), text: `${j.name}: ${p['open'] ? 'hiring again' : 'no longer hiring'}`, entity: about('job', j.name) };
    },
    'work.take': (p, c) => work(p, c, true),
    'work.leave': (p, c) => work(p, c, false),
    'prices.set': p => {
        const item = text(p['item'], 100), gone = p['cents'] === undefined || p['remove'] === true;
        return item && !p['where'] ? { op: op('prices.set', { item, ...(gone ? { remove: true } : pick(p, ['cents', 'per', 'note'])) }), text: `Typical price: ${item} ${gone ? 'unknown' : `${usd(Number(p['cents']))}${p['per'] && p['per'] !== 'each' ? ` a ${text(p['per'], 20)}` : ''}`}`, entity: about('price', item) } : null;
    },
    'prices.offer': (p, c, at) => {
        const x = at(p['place']), item = text(p['item'], 80), gone = p['cents'] === undefined || p['remove'] === true;
        return isPublic(c.after, x) && item ? { op: op('prices.offer', { place: x.name, item, ...(gone ? { remove: true } : { cents: p['cents'] }) }), text: gone ? `${x.name} no longer has ${item}` : `${x.name}: ${item} ${usd(Number(p['cents']))}`, entity: about('place', x.name) } : null;
    },
    'prices.level': (p, c, at) => {
        const x = at(p['place']), level = text(p['priceLevel'], 4);
        return isPublic(c.after, x) ? { op: op('prices.level', { place: x.name, ...(level ? { priceLevel: level } : {}) }), text: `${x.name}: price level ${level || 'unknown'}`, entity: about('place', x.name) } : null;
    },
    'calendar.add': (p, c, at) => {
        const title = text(p['title'], 120), x = at(p['place']), place = isPublic(c.after, x) ? x : null;
        return title && !(x && !place) ? { op: op('calendar.add', { title, ...pick(p, ['when', 'from', 'to', 'about', 'price']), ...(place ? { place: place.name } : {}) }), text: `On the calendar: ${title}${place ? ` at ${place.name}` : ''} (${text(p['when'], 80)})`, entity: about('event', title) } : null;
    },
    'calendar.update': (p, c) => {
        const e = byRef(c.before.sel<Named[]>('calendar', 'all'), p['event']);
        if (!e || !(p['cancel'] || p['off'])) return null;
        return { op: op('calendar.update', { event: e.name, ...(p['off'] ? { off: true } : { cancel: p['cancel'] }) }), text: p['off'] ? `${e.name} is no more` : `${e.name} is off on ${text(p['cancel'], 40)}`, entity: about('event', e.name) };
    },
    // Someone uses a service another story runs: for that story alone. One run here is this story's business.
    'media.use': (p, c) => {
        const now = c.after.slice<Media>('media'), then = c.before.slice<Media>('media'), use = now && now.serviceUses.length > (then?.serviceUses.length ?? 0) ? now.serviceUses.findLast(u => u.action === p['action'] && low(u.text) === low(text(p['text']))) : undefined, svc = use && now!.services[use.service];
        if (!use || !svc?.chat) return null;
        const r = resident(c, use.by), place = r?.work ? c.after.sel<Place>('place', 'get', r.work) : null;
        const who = r ? `${r.name}${r.job ? `, ${r.job}` : ''}${isPublic(c.after, place) ? ` at ${place.name}` : ''}, a real person in the city` : null;
        return { op: op('media.use', { service: svc.name, by: use.by, action: use.action, ...pick(p, ['text', 'cents', 'item', 'kind', 'minutes', 'when']), ...(who ? { who } : {}) }), text: `${use.by}: ${use.action} ${svc.name}`, entity: null, to: svc.chat };
    },
    'media.reply': (p, c) => reply(c, p['message'], text(p['text'] ?? p['reply'], 600)),
    'media.dm': (p, c) => reply(c, p['to'] ?? p['user'], text(p['text'], 600)),
    'media.answer': (p, c) => {
        const h = item(c, p['request']), what = REQ_NAMES[h?.x.req?.kind ?? ''] ?? 'request', own = text(p['text'], 300);
        const said = p['answer'] === 'accept' ? `Accepted your ${what} request.` : p['answer'] === 'decline' ? `Declined your ${what} request.` : p['answer'] === 'counter' ? `About your ${what} request: we can do it for ${usd(Number(p['priceCents'] ?? 0))}.` : null;
        return h?.x.req && said ? reply(c, h.x.id, own ? `${said} "${own}"` : said, `request ${String(p['answer'])}`) : null;
    },
    'media.deliver': (p, c) => {
        const h = item(c, p['request']), r = h?.x.req;
        if (!h || !r || r.status !== 'delivered') return null;
        const what = REQ_NAMES[r.kind] ?? 'request', cents = Number(r.paidCents ?? 0);
        return reply(c, h.x.id, r.minutesDone ? `The ${what} happened (${r.minutesDone} min, ${usd(cents)} charged).` : `Your ${what} is ready (${usd(cents)} charged).`, 'delivered', cents);
    },
};
/** The operations that have a public part. Everything else never leaves the story. */
export const PUBLIC_KINDS: ReadonlySet<string> = new Set(Object.keys(RULES));

/** Who works where is public for residents of the world, and for nobody else. */
function work(p: P, c: PublicCtx, takes: boolean): PublicPart | null {
    const j = byRef(c.before.sel<Array<Named & { place: string | null }>>('work', 'jobs'), p['job']) ?? byRef(c.after.sel<Array<Named & { place: string | null }>>('work', 'jobs'), p['job']);
    const who = find<Named>(c.after, 'actor', 'find', 'get', p['who'])?.name ?? p['who'], r = resident(c, who), x = j?.place ? c.after.sel<Place>('place', 'get', j.place) : null, place = isPublic(c.after, x) ? x : null;
    if (!j || !r) return null;
    return takes ? { op: op('resident.update', { resident: r.name, job: j.name, ...(place ? { work: place.name } : {}) }), text: `${r.name} starts as ${j.name}${place ? ` at ${place.name}` : ''}`, entity: about('resident', r.name) }
        : { op: op('resident.note', { resident: r.name, text: `Left the job as ${j.name}` }), text: `${r.name} leaves the job as ${j.name}`, entity: about('resident', r.name) };
}

const REQ_NAMES: Readonly<Record<string, string>> = { video: 'personal video', photos: 'photo set', audio: 'audio clip', message: 'personal message', videoCall: 'video call', audioCall: 'audio call' };
type Item = { id: string; user: string; named?: boolean; req?: { kind: string; status: string; paidCents?: number; minutesDone?: number } };
type Outlet = { id: string; name: string; handle?: string; kind?: string; about?: string; owners?: string[]; ownersKnown?: boolean; registered?: boolean; inbox?: Item[]; audience?: { subPriceCents?: number }; fans?: { menu?: Record<string, { perMin?: number; min?: number; max?: number } | null> } };
type Media = { outlets: Record<string, Outlet>; projects: Record<string, { title?: string; release?: { outlet?: string; title?: string; priceCents?: number; at?: string } }>; services: Record<string, { id: string; name: string; chat: string | null }>; serviceUses: Array<{ by: string; action: string; service: string; text: string }> };
const siteName = (o: Outlet) => (o.handle && o.handle !== o.name ? `${o.handle} on ${o.name}` : o.name);
function item(c: PublicCtx, ref: unknown): { o: Outlet; x: Item } | null {
    const r = String(ref ?? '').trim(), all = Object.values(c.after.slice<Media>('media')?.outlets ?? {}).flatMap(o => (o.inbox ?? []).map(x => ({ o, x })));
    return r ? all.find(h => h.x.id === r) ?? all.findLast(h => low(h.x.user) === low(r).replace(/^@/, '') && !!h.x.named) ?? null : null;
}
/** An answer to someone from another story goes to that story, and nowhere else. */
function reply(c: PublicCtx, ref: unknown, said: string, kind?: string, cents?: number): PublicPart | null {
    const h = item(c, ref), to = h?.x.named ? c.asker(h.x.user) : null;
    if (!h || !to || !said) return null;
    const service = siteName(h.o);
    return { op: op('media.serviceReply', { service, to: h.x.user, text: said, ...(kind ? { kind } : {}), ...(cents ? { cents } : {}) }), text: `${service} answers ${h.x.user}`, entity: null, to };
}

/** The public parts of a batch of operations, in order, each with its place in the batch. */
export function publicParts(ops: readonly Operation[], c: PublicCtx): Array<PublicPart & { index: number }> {
    const at = (ref: unknown) => placeIn(c.after, ref) ?? placeIn(c.before, ref);
    return ops.flatMap((o, index) => {
        const part = RULES[o.kind]?.((o.payload ?? {}) as P, c, at) ?? null;
        return part ? [{ ...part, index }] : [];
    });
}

/** The services this story runs that others may find: sites that are registered, and businesses its own people own. */
export function serviceListings(a: Ask, story: string, stamp: number): PublicPart[] {
    const m = a.slice<Media>('media');
    if (!m) return [];
    const actors = a.sel<Named[]>('actor', 'all') ?? [], nameOf = (id: string) => actors.find(x => x.id === id)?.name, out: PublicPart[] = [];
    const add = (name: string, p: P) => out.push({ op: op('media.serviceList', { name, ...p, chat: story, stamp }), text: `${name} can be found`, entity: about('service', name) });
    for (const o of Object.values(m.outlets).filter(x => x.registered && (x.fans || x.audience))) {
        const ppv = Object.values(m.projects).filter(x => x.release?.outlet === o.id && x.release.priceCents).sort((x, y) => String(x.release!.at).localeCompare(String(y.release!.at))).slice(-5).map(x => ({ title: x.release!.title || x.title || 'a video', cents: x.release!.priceCents }));
        const menu = Object.fromEntries(Object.entries(o.fans?.menu ?? {}).flatMap(([k, v]) => (v ? [[k, v.perMin ? { perMin: v.perMin } : { min: v.min, max: v.max }]] : [])));
        // Who runs it is said only where the site itself says it.
        add(siteName(o), { kind: o.kind ?? 'subscription site', ownersKnown: !!o.ownersKnown, ...(o.ownersKnown ? { owners: (o.owners?.length ? o.owners : actors.map(x => x.id)).flatMap(x => nameOf(x) ?? []) } : {}), ...(o.about ? { about: text(o.about) } : {}),
            ...(o.audience?.subPriceCents ? { subCents: o.audience.subPriceCents } : {}), ...(ppv.length ? { ppv } : {}), ...(Object.keys(menu).length ? { menu } : {}) });
    }
    for (const b of a.sel<Array<Named & { kind?: string; owner?: string | null; about?: string; place?: string | null; knownBy?: unknown }>>('business', 'all') ?? []) {
        const owner = b.owner ? nameOf(b.owner) : undefined, place = b.place ? a.sel<Place>('place', 'get', b.place) : null;
        if (!owner || !everyone(b)) continue;
        add(b.name, { kind: b.kind ?? 'business', owners: [owner], ownersKnown: true, ...(b.about ? { about: text(b.about) } : {}), ...(isPublic(a, place) ? { place: place.name } : {}) });
    }
    return out;
}
