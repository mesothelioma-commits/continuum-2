// Sponsorships (Continuum Next 0.99.160 src/state/deals.js): businesses pay a channel to feature them. A sponsor (local,
// with a shop, or an outside brand) offers a deal by message: cash on delivery, or store credit at its shop that buying
// from its price list spends. Accepted, it has a due date; the sponsor nudges as it nears and, if it passes, is
// unhappy, never offers again, and unspent credit is cancelled. As a channel grows, sponsors whose bar it clears send
// offers on their own (seeded by date, so replays match). Messages are texts (text.add); cash is paid into the
// channel's payout account through the income split (money.credit).
import { type Work, fail, localId, lookup } from './core.ts';
import { addMinutes, diffMinutes, hash } from '../when.ts';
import { formatLong } from './production.ts';

const rnd = (k: string) => parseInt(hash(String(k)), 36) / 2 ** 53;
const usd = (c: number) => `$${(c / 100).toLocaleString('en-US', { minimumFractionDigits: c % 100 ? 2 : 0, maximumFractionDigits: 2 })}`;
function str(v: unknown, name: string, max: number, optional: true): string | undefined;
function str(v: unknown, name: string, max?: number, optional?: false): string;
function str(v: unknown, name: string, max = 300, optional = false): string | undefined {
    const t = String(v ?? '').trim();
    if (!t) { if (optional) return undefined; fail(`Missing ${name}`); }
    return t.slice(0, max);
}
const KINDS = ['photos', 'video'];
const OPEN = ['offered', 'accepted'];
type S = Work['s'];
type Sponsor = S['sponsors'][string];
type Deal = S['sponsorDeals'][string];

const sponsorOf = (w: Work, ref: unknown): Sponsor => { const id = lookup(w.s.sponsors, ref) ?? Object.values(w.s.sponsors).find(x => x.seed === String(ref ?? ''))?.id; return id ? w.s.sponsors[id]! : fail(`Unknown sponsor "${ref}"`, 'payload.sponsor', 'not_found'); };
function dealOf(w: Work, ref: unknown): Deal {
    const id = lookup(w.s.sponsorDeals as Record<string, Deal & { name?: string }>, ref) ?? Object.values(w.s.sponsorDeals).find(x => x.seed === String(ref ?? ''))?.id;
    if (id) return w.s.sponsorDeals[id]!;
    const low = String(ref ?? '').toLowerCase();
    const hit = Object.values(w.s.sponsorDeals).filter(d => OPEN.includes(d.status) && w.s.sponsors[d.sponsor]?.name.toLowerCase().includes(low));
    return hit.length === 1 ? hit[0]! : fail(`Unknown deal "${ref}"`, 'payload.deal', 'not_found');
}
const channelOf = (s: S) => Object.values(s.outlets).find(o => o.fans) ?? Object.values(s.outlets)[0] ?? null;
const followers = (o: S['outlets'][string] | null) => o?.metrics['followers'] ?? 0;
const fromLine = (sp: Sponsor) => (sp.person ? `${sp.person} (${sp.name})` : sp.name);
const placeName = (w: Work, id: string | null) => (id ? w.read.select<{ name: string } | null>('place', 'get', id)?.name : undefined);
const firstName = (w: Work, id: string) => w.read.select<{ name: string } | null>('actor', 'get', id)?.name.split(' ')[0] ?? '';

function text(w: Work, sp: Sponsor, to: string, body: string, at: string) {
    if (!to || !w.read.select('actor', 'get', to) || !w.read.has('text')) return;
    w.propose('text.add', { from: fromLine(sp), to: w.read.select<{ name: string }>('actor', 'get', to).name, text: body.slice(0, 600), at });
}
function termsText(w: Work, d: Deal) {
    const sp = w.s.sponsors[d.sponsor]!;
    const pay = d.pay.kind === 'credit' ? `${usd(d.pay.cents)} to spend at ${placeName(w, sp.place) ?? sp.name}` : `${usd(d.pay.cents)} paid when it's posted`;
    return `${pay}, for ${d.deliver.text}`;
}
function offerMessage(w: Work, d: Deal) {
    const sp = w.s.sponsors[d.sponsor]!, first = firstName(w, d.to);
    const ch = w.s.outlets[d.outlet]?.name ?? 'your channel';
    return `Hi${first ? ` ${first}` : ''}, ${sp.person ? `this is ${sp.person} at ${sp.name}` : `it's the partnerships team at ${sp.name}`}. We've been following ${ch} and would love to sponsor you: ${termsText(w, d)}. ${d.days ? `Posted within ${d.days} days of saying yes. ` : ''}Let us know by ${formatLong(d.respondBy)}?`;
}
const seeds = (t: Record<string, { id: string; seed?: string | undefined }>) => Object.fromEntries(Object.values(t).map(x => [x.seed ?? x.id, 1]));

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- v1 operations, checked field by field as v1 checked them
type In = any;
export const DEALS = {
    'sponsor.add': (w: Work, op: In) => {
        if (w.model) fail('Sponsors are set by the world or by hand');
        const name = str(op.name, 'name', 80);
        let place: string | null = null;
        if (op.place) { const f = w.read.select<{ id: string } | { refuse: { message: string } }>('place', 'find', String(op.place), 'payload.place'); place = 'id' in f ? f.id : fail(`Unknown place "${op.place}"`, 'payload.place', 'not_found'); }
        const pay = op.pay ?? (place ? 'credit' : 'cash');
        if (!['cash', 'credit'].includes(pay)) fail('pay is cash or credit');
        if (pay === 'credit' && !place) fail('Store credit needs the shop (place)');
        const rate = ([] as unknown[]).concat(op.rate ?? [20, 60]).map(Number);
        if (rate.length !== 2 || !(rate[0]! >= 0 && rate[1]! >= rate[0]!)) fail('rate is [lo, hi] cents per follower');
        const kind = op.deliver?.kind ?? 'photos';
        if (!KINDS.includes(kind)) fail('deliver.kind is photos or video');
        let business: string | null = null;
        if (op.business && w.read.has('business')) { const f = w.read.select<{ id: string } | { refuse: unknown }>('business', 'find', String(op.business)); business = 'id' in f ? f.id : null; }
        const had = lookup(w.s.sponsors, name);
        const id = had ?? w.newId();
        const old = had ? w.s.sponsors[had] : undefined;
        const seed = old?.seed ?? (op.id && !Object.values(w.s.sponsors).some(x => x.seed === String(op.id)) ? String(op.id) : localId(seeds(w.s.sponsors), name));
        w.s.sponsors[id] = {
            id, seed, name, local: !!(op.local ?? place), place, business,
            person: str(op.person, 'person', 80, true) ?? null, category: str(op.category, 'category', 60, true) ?? '', about: str(op.about, 'about', 300, true) ?? '',
            minFollowers: Math.max(0, Math.round(Number(op.minFollowers ?? 200))), pay, rate: rate as [number, number],
            minCents: Math.max(0, Math.round(Number(op.minCents ?? 15000))), maxCents: Math.max(0, Math.round(Number(op.maxCents ?? 500000))),
            deliver: { kind, text: str(op.deliver?.text, 'deliver.text', 240, true) ?? (kind === 'video' ? `a video featuring ${name}, posted on the channel and tagging them` : `a photo set featuring ${name}, posted on the channel and tagging them`) },
            days: Math.max(3, Math.min(60, Math.round(Number(op.days ?? 14)))), burned: old?.burned ?? false,
        };
    },
    'sponsor.forgive': (w: Work, op: In) => {
        if (w.model) fail('Only the player can put a sponsor back');
        const sp = sponsorOf(w, op.sponsor);
        if (!sp.burned) fail(`${sp.name} is not burned`);
        sp.burned = false;
    },
    'sponsor.offer': (w: Work, op: In, auto = false) => {
        if (w.model) fail('Offers come from the sponsor, not the story');
        const sp = sponsorOf(w, op.sponsor);
        let o = channelOf(w.s);
        if (op.outlet) { const id = lookup(w.s.outlets, op.outlet) ?? Object.values(w.s.outlets).find(x => x.seed === String(op.outlet))?.id; o = id ? w.s.outlets[id]! : fail(`Unknown outlet "${op.outlet}"`, 'payload.outlet', 'not_found'); }
        if (!o) fail('No channel to sponsor');
        const to = w.charId(op.to ?? w.player(), 'payload.to');
        const kind = op.pay?.kind ?? sp.pay;
        if (!['cash', 'credit'].includes(kind)) fail('pay.kind is cash or credit');
        if (kind === 'credit' && !sp.place) fail(`${sp.name} has no shop for credit`);
        const cents = Math.round(Number(op.pay?.cents));
        if (!(cents > 0)) fail('pay.cents must be more than 0');
        const dk = op.deliver?.kind ?? sp.deliver.kind;
        if (!KINDS.includes(dk)) fail('deliver.kind is photos or video');
        const at = op.at ? String(op.at) : w.now;
        const later = diffMinutes(w.now, at) > 0;
        const id = w.newId();
        const seed = op.id && !Object.values(w.s.sponsorDeals).some(x => x.seed === String(op.id)) ? String(op.id) : localId(seeds(w.s.sponsorDeals), `${sp.name} ${at.slice(0, 10)}`);
        const d: Deal = w.s.sponsorDeals[id] = {
            id, seed, sponsor: sp.id, outlet: o!.id, to, status: later ? 'scheduled' : 'offered', at,
            respondBy: addMinutes(at, Math.max(1, Math.round(Number(op.respondDays ?? 5))) * 1440),
            pay: { kind, cents }, deliver: { kind: dk, text: str(op.deliver?.text, 'deliver.text', 240, true) ?? sp.deliver.text },
            who: str(op.who, 'who', 240, true) ?? '', days: Math.max(1, Math.min(90, Math.round(Number(op.days ?? sp.days)))),
            message: str(op.text, 'text', 1200, true) ?? null, countered: false, reminded: [], spent: [],
        };
        // An offer the clock pass makes arrives at its hour (the caller sets it), so its text waits for that.
        if (!later && !auto) text(w, sp, d.to, d.message ?? offerMessage(w, d), at);
        return d;
    },
    'sponsor.accept': (w: Work, op: In) => {
        const d = dealOf(w, op.deal);
        if (d.status !== 'offered') fail(`That deal is ${d.status}`);
        const sp = w.s.sponsors[d.sponsor]!;
        d.status = 'accepted';
        d.accepted = w.now;
        d.due = addMinutes(w.now, d.days * 1440);
        if (d.pay.kind === 'credit') d.credit = { place: sp.place!, left: d.pay.cents };
        text(w, sp, d.to, `Wonderful! ${d.pay.kind === 'credit' ? `Your ${usd(d.pay.cents)} credit is on file at ${placeName(w, sp.place)}: just give your name at the counter. ` : ''}We'll look for it by ${formatLong(d.due)}.`, w.now);
    },
    'sponsor.decline': (w: Work, op: In) => {
        const d = dealOf(w, op.deal);
        if (d.status !== 'offered') fail(`That deal is ${d.status}`);
        d.status = 'declined';
        d.closed = w.now;
    },
    'sponsor.counter': (w: Work, op: In) => {
        const d = dealOf(w, op.deal);
        if (d.status !== 'offered') fail(`That deal is ${d.status}`);
        if (d.countered) fail('They already countered once');
        const ask = Math.round(Number(op.cents));
        if (!(ask > d.pay.cents)) fail(`Ask for more than ${usd(d.pay.cents)}`);
        const sp = w.s.sponsors[d.sponsor]!;
        const ceiling = Math.round(d.pay.cents * (1.1 + 0.25 * rnd(`${d.seed ?? d.id}|counter`)) / 2500) * 2500;
        d.countered = true;
        d.pay.cents = Math.min(ask, Math.max(ceiling, d.pay.cents));
        d.respondBy = addMinutes(w.now, 3 * 1440);
        text(w, sp, d.to, ask <= ceiling ? `Done: ${usd(d.pay.cents)}. Say the word and we're on.` : `We can stretch to ${usd(d.pay.cents)}, and that's our best. Still in?`, w.now);
    },
    'sponsor.deliver': (w: Work, op: In) => {
        const d = dealOf(w, op.deal);
        if (d.status !== 'accepted') fail(`That deal is ${d.status}`);
        const pid = lookup(w.s.projects, op.project) ?? Object.values(w.s.projects).find(x => x.seed === String(op.project ?? ''))?.id ?? fail(`Unknown project "${op.project}"`, 'payload.project', 'not_found');
        const p = w.s.projects[pid]!;
        if (!p.release) fail(`"${p.title}" is not posted yet`);
        if (p.release!.outlet !== d.outlet) fail(`"${p.title}" was posted somewhere else`);
        if (diffMinutes(d.accepted!, p.release!.at) < -60 * 24 * 2) fail(`"${p.title}" was posted before the deal`);
        const sp = w.s.sponsors[d.sponsor]!;
        const o = w.s.outlets[d.outlet]!;
        d.status = 'done';
        d.project = pid;
        d.closed = w.now;
        p.sponsor = d.id;
        if (d.pay.kind === 'cash' && o.payoutAccount && w.accountExists(o.payoutAccount)) w.credit(o.payoutAccount, d.pay.cents, `Sponsorship: ${sp.name}`);
        text(w, sp, d.to, `Saw it go up. It's gorgeous, thank you!${d.pay.kind === 'cash' ? ` ${usd(d.pay.cents)} is on its way.` : (d.credit?.left ?? 0) > 0 ? ` You still have ${usd(d.credit!.left)} with us whenever you like.` : ''}`, w.now);
    },
};

/** Store credit open at a place: the deal and what is left, or null. */
export function creditAt(s: S, place: string) {
    const d = Object.values(s.sponsorDeals).find(x => ['accepted', 'done'].includes(x.status) && x.credit?.place === place && x.credit.left > 0);
    return d ? { deal: d, left: d.credit!.left } : null;
}
/** Spend credit at a place (up to cents); returns what it covered. */
export function spendCredit(w: Work, place: string, cents: number, what: string) {
    const c = creditAt(w.s, place);
    if (!c) return 0;
    const use = Math.min(c.left, cents);
    c.deal.credit!.left -= use;
    c.deal.spent.push({ at: w.now, what, cents: use });
    return use;
}

/** The clock passing: offers arriving and lapsing, nudges, missed deadlines, new offers as the channel grows. */
export function runDeals(w: Work, from: string, to: string) {
    for (const d of Object.values(w.s.sponsorDeals)) {
        const sp = w.s.sponsors[d.sponsor];
        if (!sp) continue;
        if (d.status === 'scheduled' && diffMinutes(d.at, to) >= 0) { d.status = 'offered'; text(w, sp, d.to, d.message ?? offerMessage(w, d), d.at); }
        if (d.status === 'offered' && diffMinutes(d.respondBy, to) >= 0) { d.status = 'expired'; d.closed = d.respondBy; }
        if (d.status === 'accepted') {
            for (const daysLeft of [3, 1]) {
                const at = addMinutes(d.due!, -daysLeft * 1440);
                if (!d.reminded.includes(daysLeft) && diffMinutes(at, to) >= 0 && diffMinutes(d.accepted!, at) > 0) {
                    d.reminded.push(daysLeft);
                    text(w, sp, d.to, `Just checking in: we're excited to see ${d.deliver.kind === 'video' ? 'the video' : 'the photos'}! ${daysLeft === 1 ? 'Tomorrow' : `${formatLong(d.due!)}`} is the date we agreed.`, at);
                }
            }
            if (diffMinutes(d.due!, to) >= 0) {
                d.status = 'lapsed';
                d.closed = d.due!;
                const lost = d.credit?.left ?? 0;
                if (d.credit) d.credit.left = 0;
                sp.burned = true;
                text(w, sp, d.to, `We're disappointed: the date we agreed has passed with nothing posted.${lost ? ` The ${usd(lost)} credit left has been cancelled.` : ''} We won't be working together again.`, d.due!);
            }
        }
    }
    autoOffers(w, from, to);
}
/** One chance a day, at 11:00, that a sponsor whose bar the channel clears makes an offer. */
function autoOffers(w: Work, from: string, to: string) {
    const o = channelOf(w.s);
    const sponsors = Object.values(w.s.sponsors);
    if (!o || !sponsors.length || !o.registered) return;
    const me = w.player();
    if (!me) return;
    let day = `${from.slice(0, 10)}T11:00:00`;
    if (diffMinutes(day, from) >= 0) day = addMinutes(day, 1440);
    const oid = o.seed ?? o.id;
    for (let n = 0; n < 60 && diffMinutes(day, to) >= 0; n++, day = addMinutes(day, 1440)) {
        const f = followers(o);
        const open = new Set(Object.values(w.s.sponsorDeals).filter(d => OPEN.includes(d.status) || d.status === 'scheduled').map(d => d.sponsor));
        if (open.size >= 2) continue;
        const pool = sponsors.filter(sp => !sp.burned && !open.has(sp.id) && f >= sp.minFollowers && !Object.values(w.s.sponsorDeals).some(d => d.sponsor === sp.id && d.closed && diffMinutes(d.closed, day) < 30 * 1440));
        if (!pool.length) continue;
        const chance = 0.03 + 0.07 * Math.min(1, f / 5000);
        if (rnd(`${oid}|deal|${day}`) >= chance) continue;
        const sp = pool[Math.floor(rnd(`${oid}|who|${day}`) * pool.length)]!;
        const per = sp.rate[0] + (sp.rate[1] - sp.rate[0]) * rnd(`${sp.seed ?? sp.id}|${day}|pay`);
        const cents = Math.round(Math.min(sp.maxCents, Math.max(sp.minCents, f * per)) / 2500) * 2500;
        const d = DEALS['sponsor.offer'](w, { sponsor: sp.id, outlet: o.id, to: me, pay: { kind: sp.pay, cents } }, true);
        // Arrives at its hour, not when the clock pass ran.
        d.at = day;
        d.respondBy = addMinutes(day, 5 * 1440);
        text(w, sp, d.to, offerMessage(w, d), day);
    }
}
export const dealsBusy = (s: S) => Object.values(s.sponsorDeals).some(d => ['scheduled', 'offered', 'accepted'].includes(d.status)) || (Object.keys(s.sponsors).length > 0 && Object.values(s.outlets).some(o => o.registered));
