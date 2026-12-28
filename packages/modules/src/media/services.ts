// Services across stories (Continuum Next 0.99.160 src/state/services.js): a site or business run by characters in one
// story can be found and used from every other story set in the same world, and the owners' answers find their way
// back. Other stories' services arrive as listings (service.list, from the world's history); a use lands here when the
// service is run here (an inbox message from a named person, a sale, a customer and a text for a business's owner), or
// is kept as a use of another story's service (paid now when it is a subscription, a purchase or a tip). Residents of
// the world sometimes find a site on their own (local fans, from localFansFrom on).
import { type Work, fail } from './core.ts';
import { saleRecord } from './sales.ts';
import { addMinutes, hash, toMs } from '../when.ts';

export const USE_ACTIONS = ['subscribe', 'unsubscribe', 'buy', 'tip', 'message', 'request', 'book'];
const REQ_KINDS = ['video', 'photos', 'audio', 'message', 'videoCall', 'audioCall'];
const CALLS = ['videoCall', 'audioCall'];
const rnd = (k: string) => parseInt(hash(String(k)), 36) / 2 ** 53;
const str = (v: unknown, max: number) => String(v ?? '').trim().slice(0, max);
const usd = (c: number) => `$${(c / 100).toFixed(c % 100 ? 2 : 0)}`;
const slug = (t: string) => String(t).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'service';
type S = Work['s'];
type O = S['outlets'][string];
type Biz = { id: string; name: string; owner?: string };
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- v1 operations, checked field by field as v1 checked them
type In = any;

export const publicOutlets = (s: S) => Object.values(s.outlets).filter(o => o.fans || o.audience);
/** The name people know a site by: the page's handle on the platform. */
export const siteName = (o: O) => (o.handle && o.handle !== o.name ? `${o.handle} on ${o.name}` : o.name);
const actorsAll = (w: Work) => w.read.select<Array<{ id: string; name: string }>>('actor', 'all');
const ownersOf = (w: Work) => actorsAll(w).map(a => a.name);

/** A service run in this story (an outlet, or a business a character owns), by name or handle. */
function localService(w: Work, ref: unknown): { outlet: O } | { business: Biz } | null {
    const r = String(ref ?? '').trim().toLowerCase();
    if (!r) return null;
    for (const o of publicOutlets(w.s)) if ([o.id, o.seed, o.name, o.handle, siteName(o)].some(x => x && String(x).toLowerCase() === r)) return { outlet: o };
    for (const o of publicOutlets(w.s)) if (o.handle && r.includes(o.handle.toLowerCase())) return { outlet: o };
    if (w.read.has('business')) {
        const f = w.read.select<{ id: string } | { refuse: unknown }>('business', 'find', String(ref));
        if ('id' in f) { const b = w.read.select<Biz>('business', 'get', f.id); if (b.owner && (b.id === String(ref).trim() || b.name.toLowerCase() === r)) return { business: b }; } // by name, as v1 (not its handle)
    }
    return null;
}
function remoteService(s: S, ref: unknown) {
    const r = String(ref ?? '').trim().toLowerCase();
    if (!r) return null;
    const list = Object.values(s.services);
    return list.find(x => x.id === r || x.name.toLowerCase() === r) ?? list.find(x => r.includes(x.name.toLowerCase().split(' on ')[0]!)) ?? null;
}
const personName = (w: Work, who: unknown) => { const id = w.charOr(who); return id ? w.read.select<{ name: string }>('actor', 'get', id).name : str(who, 60); };
/** A person's account to pay from or into: checking first. */
function accountOf(w: Work, who: unknown) {
    const id = w.charOr(who);
    if (!id || !w.read.has('money')) return null;
    const own = w.read.select<Array<{ id: string; name: string; owner: string | null }>>('money', 'accounts').filter(a => a.owner === id);
    return (own.find(a => /checking/i.test(a.name)) ?? own[0])?.id ?? null;
}
function pay(w: Work, who: unknown, cents: number, memo: string) {
    const acc = accountOf(w, who);
    if (acc && cents) w.propose('money.post', { account: acc, cents, memo: memo.slice(0, 200), at: w.now });
}
function itemId(w: Work, op: In) {
    const base = `x${hash(`${op.service}|${op.by}|${op.action}|${op.text ?? ''}|${w.now}`).slice(0, 6)}`;
    let id = base, k = 2;
    const taken = new Set(Object.values(w.s.outlets).flatMap(o => (o.inbox ?? []).map(m => m['id'])));
    while (taken.has(id)) id = `${base}${k++}`;
    return id;
}
function cleanCents(v: unknown, name: string) {
    if (v == null || v === '') return null;
    const n = Math.round(Number(v));
    if (!Number.isFinite(n) || n < 0 || n > 1e7) fail(`${name} must be a number of cents`);
    return n;
}

function useOutlet(w: Work, o: O, op: In) {
    const by = personName(w, op.by);
    const id = itemId(w, op);
    const who = op.who ? str(op.who, 160) : '';
    const base = { id, at: w.now, user: by, read: false, named: true, ...(who ? { who } : {}) };
    const c = cleanCents(op.cents, 'cents');
    const push = (m: Record<string, unknown>) => { (o.inbox ??= []).push(m); };
    switch (op.action) {
        case 'subscribe': {
            o.metrics['subscribers'] = (o.metrics['subscribers'] ?? 0) + 1;
            const price = Number(o.audience?.['subPriceCents'] ?? 0);
            if (price) saleRecord(w, { outlet: o.id, count: 1, priceCents: price, memo: `subscription from ${by}` }, true);
            if (o.fans) push({ ...base, kind: 'message', notice: 'subscribed', text: str(op.text, 600) || 'Just subscribed.' });
            return;
        }
        case 'unsubscribe': o.metrics['subscribers'] = Math.max(0, (o.metrics['subscribers'] ?? 0) - 1); return;
        case 'buy': {
            const t = String(op.item ?? '').toLowerCase();
            const all = Object.values(w.s.projects);
            const p = all.find(x => x.release?.outlet === o.id && t && [x.release.title, x.title].some(y => y && String(y).toLowerCase().includes(t)))
                ?? all.filter(x => x.release?.outlet === o.id && x.release.priceCents).at(-1);
            if (!p) fail(`Nothing for sale on ${o.name}`);
            saleRecord(w, { project: p!.id, count: 1, memo: `bought by ${by}` }, true);
            if (o.fans) push({ ...base, kind: 'message', notice: `bought "${p!.release!.title ?? p!.title}"`, text: str(op.text, 600) || `Bought "${p!.release!.title ?? p!.title}".` });
            return;
        }
        case 'tip':
            if (!c) fail('A tip needs cents');
            saleRecord(w, { outlet: o.id, count: 1, priceCents: c, memo: `tip from ${by}` }, true);
            push({ ...base, kind: 'tip', tipCents: c, text: str(op.text, 600) || 'A tip.' });
            return;
        case 'request': {
            const kind = REQ_KINDS.includes(op.kind) ? op.kind : 'video';
            if (!c) fail('A request needs the price offered (cents; per minute for a call)');
            const req: Record<string, unknown> = CALLS.includes(kind)
                ? { kind, minutes: Math.max(5, Math.min(120, Math.round(Number(op.minutes) || 15))), perMinCents: c, callAt: op.when ? String(op.when).slice(0, 19) : addMinutes(w.now, 2 * 1440), status: 'new' }
                : { kind, priceCents: c, due: op.when ? String(op.when).slice(0, 19) : addMinutes(w.now, 4 * 1440), status: 'new' };
            if (req['minutes']) req['priceCents'] = (req['minutes'] as number) * (req['perMinCents'] as number);
            push({ ...base, kind: 'request', req, text: str(op.text, 600) || 'A custom request.' });
            return;
        }
        case 'message': case 'book':
            if (!op.text) fail('A message needs text');
            push({ ...base, kind: 'message', text: str(op.text, 600) });
    }
}
function useBusiness(w: Work, b: Biz, op: In) {
    const by = personName(w, op.by);
    const c = cleanCents(op.cents, 'cents');
    const list = (w.s.bizCustomers[b.id] ??= []);
    list.push({ at: w.now, by, action: op.action, text: str(op.text, 300), ...(c ? { cents: c } : {}) });
    if (list.length > 60) list.shift();
    if (c && ['buy', 'tip', 'book'].includes(op.action)) pay(w, b.owner, c, `${b.name}: ${by}`);
    const words = op.text ? `: "${str(op.text, 400)}"` : '';
    const text = ({ book: `Booking request for ${b.name}${words}`, buy: `Paid ${c ? usd(c) : ''} at ${b.name}${words}`, tip: `Tip for ${b.name}${words}`, message: `Message to ${b.name}${words}` } as Record<string, string>)[op.action] ?? `${op.action} at ${b.name}${words}`;
    if (w.read.has('text')) w.propose('text.add', { from: by, to: personName(w, b.owner), text: text.slice(0, 600), at: w.now });
}

export const SERVICES = {
    'service.list': (w: Work, op: In) => {
        if (w.model) fail('Services are listed from the stories that run them');
        const name = str(op.name, 120);
        if (!name) fail('Missing name');
        // This story runs it itself: never someone else's.
        if (localService(w, name)) return;
        const id = slug(name);
        const old = w.s.services[id];
        if (old && (old.stamp ?? 0) > (op.stamp ?? 0) && old.chat !== (op.chat ?? undefined)) return;
        w.s.services[id] = {
            id, name, kind: str(op.kind, 60) || 'service', owners: ([] as unknown[]).concat(op.owners ?? []).map(x => str(x, 60)).slice(0, 6),
            ownersKnown: !!op.ownersKnown, about: str(op.about, 300), place: op.place ? str(op.place, 80) : null,
            subCents: op.subCents ?? null, ppv: Array.isArray(op.ppv) ? op.ppv.slice(0, 5) : [], menu: op.menu ?? null, chat: op.chat ? str(op.chat, 120) : old?.chat ?? null, stamp: op.stamp ?? 0, since: old?.since ?? w.now,
        };
    },
    'service.use': (w: Work, op: In) => {
        if (!USE_ACTIONS.includes(op.action)) fail(`action must be one of ${USE_ACTIONS.join(', ')}`);
        if (!op.by) fail('Say who uses it (by)');
        const local = localService(w, op.service);
        if (local && 'outlet' in local) return useOutlet(w, local.outlet, op);
        if (local && 'business' in local) return useBusiness(w, local.business, op);
        const svc = remoteService(w.s, op.service) ?? fail(`No service called "${op.service}" is known in this world`, 'payload.service', 'not_found');
        const c = cleanCents(op.cents, 'cents');
        w.s.serviceUses.push({ at: w.now, service: svc.id, by: personName(w, op.by), action: op.action, text: str(op.text, 300), ...(c ? { cents: c } : {}), ...(op.kind ? { kind: String(op.kind) } : {}) });
        if (w.s.serviceUses.length > 100) w.s.serviceUses.shift();
        // Paying now: subscriptions, purchases and tips. Requests are paid when delivered.
        const want = String(op.item ?? '').toLowerCase();
        const price = op.action === 'subscribe' ? svc.subCents : op.action === 'buy' ? (c ?? (svc.ppv as Array<{ title: string; cents: number }>).find(p => want && p.title.toLowerCase().includes(want))?.cents ?? (svc.ppv as Array<{ cents: number }>).at(-1)?.cents) : ['tip', 'book'].includes(op.action) ? c : null;
        if (price) pay(w, op.by, -price, `${svc.name}: ${op.action}`);
    },
    'service.reply': (w: Work, op: In) => {
        if (w.model) fail('Replies come from the story that runs the service');
        const named = str(op.to, 120) || fail('Say who the reply is to (to)');
        const text = str(op.text, 600) || fail('Missing text');
        const id = w.charOr(op.to);
        const to = id ? w.read.select<{ name: string }>('actor', 'get', id).name : named.slice(0, 80);
        const svc = remoteService(w.s, op.service);
        const from = svc ? svc.name : str(op.service, 120);
        if (w.read.has('text')) w.propose('text.add', { from: from || 'a service', to, text, at: w.now });
        if (op.cents && id) pay(w, id, -Math.abs(Math.round(op.cents)), `${from}: ${op.kind ?? 'payment'}`);
    },
    /** By hand or the app: residents of the world may find the story's sites from this moment on (v1: when the chat began). */
    'service.locals': (w: Work, op: In) => { w.s.localFansFrom = op.off ? null : (op.from ? String(op.from) : w.now); },
};

const LOCAL_LINES: Record<string, string[]> = {
    message: ['Okay this is awkward, but I\'m pretty sure I\'ve seen you around {district}. I\'m {first}{workBit}. No weirdness, I just really like what you make.', 'Hi! {first} here, I live in {district}. Found your page by accident and then not by accident 🙈 Love it.', 'Small world. I\'m {first}{workBit}, and I\'m fairly sure we\'ve crossed paths. Your secret is safe with me, promise.'],
    tip: ['From a neighbor, sort of. {first} 💜', 'Local fan, {first}. Keep going.'],
    request: ['This is {first}{workBit}. Would you make something just for me? {price}, no rush.'],
};
type Res = { id: string; name: string; age: number | null; about: string; ties: unknown; job: string; home: string | null; work: string | null };
const place = (w: Work, id: string | null | undefined) => (id ? w.read.select<{ name: string; parent: string | null } | null>('place', 'get', id) : null);
/** Every day after localFansFrom, a small chance that a resident of the world writes in under their real name. */
export function simulateLocals(w: Work, o: O, from: string, to: string) {
    if (!w.s.localFansFrom || !o.fans || !w.read.has('resident')) return;
    const start = Math.max(toMs(from), toMs(w.s.localFansFrom)), end = toMs(to);
    if (end <= start) return;
    const rate = Math.min(0.15, 0.02 + 0.0005 * (o.metrics['subscribers'] ?? 0));
    const owners = ownersOf(w);
    const firsts = owners.map(n => n.split(' ')[0]!.toLowerCase());
    for (let day = Math.floor(start / 864e5); day <= Math.floor(end / 864e5); day++) {
        const key = `${o.seed ?? o.id}|local|${day}`;
        if (rnd(key) >= rate) continue;
        const at = day * 864e5 + Math.round((10 + rnd(key + 'h') * 13) * 60) * 60e3;
        if (at <= start || at > end) continue;
        const wrote = new Set((o.inbox ?? []).filter(m => m['local']).map(m => m['local']));
        const list = w.read.select<Res[]>('resident', 'all').filter(r => (r.age ?? 0) >= 21 && !owners.includes(r.name) && !wrote.has(r.id)
            && !firsts.some(f => `${r.about ?? ''} ${JSON.stringify(r.ties ?? '')}`.toLowerCase().includes(f)));
        if (!list.length) return;
        const r = list[Math.floor(rnd(key + 'who') * list.length) % list.length]!;
        if ((o.fans['blocked'] as Record<string, unknown> | undefined)?.[r.name]) continue;
        const when = new Date(at).toISOString().slice(0, 19);
        const wk = place(w, r.work), hm = place(w, r.home);
        const workBit = wk ? `, I work at ${wk.name}` : r.job ? `, ${/^[aeiou]/i.test(r.job) ? 'an' : 'a'} ${r.job}` : '';
        const district = place(w, (hm ?? wk)?.parent)?.name ?? hm?.name ?? 'the neighborhood';
        const k = rnd(key + 'k');
        const kind = k < 0.6 ? 'message' : k < 0.85 ? 'tip' : 'request';
        const lines = LOCAL_LINES[kind]!;
        const cents = kind === 'tip' ? 1000 + Math.round(rnd(key + 'c') * 8) * 500 : kind === 'request' ? 7500 + Math.round(rnd(key + 'c') * 10) * 1000 : 0;
        const text = lines[Math.floor(rnd(key + 't') * lines.length) % lines.length]!.replace('{first}', r.name.split(' ')[0]!).replace('{workBit}', workBit).replace('{district}', district).replace('{price}', usd(cents));
        const who = `a local, really ${r.name}${r.job ? `, ${r.job}` : ''}${wk ? ` at ${wk.name}` : ''}`;
        const m: Record<string, unknown> = { id: `l${hash(key).slice(0, 6)}`, at: when, user: r.name, named: true, local: r.id, who, read: false };
        if (kind === 'tip') { Object.assign(m, { kind: 'tip', tipCents: cents, text }); saleRecord(w, { outlet: o.id, count: 1, priceCents: cents, memo: `tip from ${r.name}` }, true); }
        else if (kind === 'request') Object.assign(m, { kind: 'request', req: { kind: 'video', priceCents: cents, due: addMinutes(when, 5 * 1440), status: 'new' }, text });
        else Object.assign(m, { kind: 'message', text });
        (o.inbox ??= []).push(m);
    }
}
