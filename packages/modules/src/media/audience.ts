// Audience growth (Continuum Next 0.99.160 src/state/media.js): a platform with an audience model turns each release
// into a wave of views that fades with a half-life. Views become followers, subscribers and purchases at the
// platform's rates; subscribers renew every 30 days with some churn. Each release's wave varies (seeded by v1's id
// for it, kept as the project's seed), so sales are uncertain but replay exactly. Money goes through sale.record, so
// platform fees, holds and payouts apply. Creator gear (kit) lifts the score the story gives a video.
import { type Outlet, type Project, type Wave, AUDIENCE_DEFAULTS, KIT_ROLES } from './state.ts';
import { type Work, fail, lookup } from './core.ts';
import { saleRecord } from './sales.ts';
import { FANS } from './hooks.ts';
import { addMinutes, diffMinutes, hash } from '../when.ts';

export const accessOf = (p: Project) => p.release?.access ?? 'ppv';
const luck = (id: string, v: number) => 1 + v * (2 * (parseInt(hash(String(id)), 36) / 2 ** 53) - 1);
type A = typeof AUDIENCE_DEFAULTS & Record<string, number | null>;
const aud = (o: Outlet) => o.audience as A | undefined;

/** When a project is released: size its wave of views. */
export function startWave(w: Work, p: Project, o: Outlet) {
    const a = aud(o);
    if (!a) return;
    const weekAgo = addMinutes(w.now, -7 * 24 * 60);
    const others = Object.values(w.s.projects).filter(x => x.id !== p.id && x.release?.outlet === o.id && diffMinutes(weekAgo, x.release.at) > 0);
    const recent = others.length;
    const quality = 0.5 + (p.quality ?? 5) / 10;
    const strangers = a.discovery / (1 + (a.crowding ?? 0.5) * recent);
    const fans = a.reach * (o.metrics['followers'] ?? 0) / (1 + (a.followerFatigue ?? 0.5) * recent);
    const total = (strangers + fans) * quality * luck(p.seed ?? p.id, a.variance);
    const subTotal = (a.subReach ?? 0) * (o.metrics['subscribers'] ?? 0) * quality / (1 + (a.subFatigue ?? 0) * recent);
    const recentPpv = others.filter(x => accessOf(x) === 'ppv').length;
    p.wave = { at: w.now, total: Math.round(total), subTotal: Math.round(subTotal), subBuy: 1 / (1 + (a.ppvFatigue ?? 0) * recentPpv), views: 0, followers: 0, subs: 0, buys: 0, done: false };
    // A free video sends some of its viewers on to the creator's paid channels (their newest post there).
    const funnel = o.tube?.['funnel'] ?? 0;
    if (o.kind === 'tube' && funnel > 0) {
        for (const q of Object.values(w.s.outlets)) {
            if (q.id === o.id || !q.registered || !q.audience || q.kind === 'tube') continue;
            const r = Object.values(w.s.projects).filter(x => x.release?.outlet === q.id).sort((x, y) => x.release!.at.localeCompare(y.release!.at)).at(-1);
            if (!r) continue;
            const n = Math.round(p.wave.total * funnel);
            if (!n) continue;
            (q.promos ??= []).push({ at: w.now, project: r.id, site: o.name, by: 'tube', text: '', total: n, subTotal: 0, half: a.halfLife, conv: { follow: 1, sub: 1, buy: 1 }, views: 0, followers: 0, subs: 0, buys: 0, grossCents: 0, done: false, promo: true });
            if (q.promos.length > 200) q.promos.splice(0, q.promos.length - 200);
        }
    }
}

const sale = (w: Work, op: Record<string, unknown>) => saleRecord(w, op);

/** Move one wave forward from `from` to `to`: views, follows, subscriptions, purchases. */
function flow(w: Work, o: Outlet, a: A, p: Project, wv: Wave, from: string, to: string) {
    const half = wv.half ?? (wv.promo ? (a.promoHalfLife || 24) : a.halfLife);
    const F = (t: string) => { const h = Math.max(0, diffMinutes(wv.at, t) / 60); return 1 - 0.5 ** (h / half); };
    const f1 = F(from), f2 = F(to);
    if (f2 <= f1) return;
    const df = f2 - f1;
    const dv = wv.total * df, dsv = (wv.subTotal ?? 0) * df;
    const forSubs = accessOf(p) === 'subscribers';
    const free = accessOf(p) === 'free';
    const cv = wv.conv ?? { follow: 1, sub: 1, buy: 1 };
    const subRate = (forSubs ? (a.subRateSubs ?? a.subRate) : a.subRate) * cv.sub;
    const buys = forSubs || free ? 0 : dv * a.buyRate * cv.buy + dsv * (a.subBuyRate ?? a.buyRate) * (wv.subBuy ?? 1);
    const before = { v: Math.floor(wv.views), f: Math.floor(wv.followers), s: Math.floor(wv.subs), b: Math.floor(wv.buys) };
    const eng = FANS.engagement(w, o, to);
    wv.views += dv + dsv; wv.followers += dv * a.followRate * cv.follow * eng; wv.subs += dv * subRate * eng; wv.buys += buys;
    if (wv.acct) FANS.growAccount(w, wv, dv);
    FANS.comments(w, o, p, wv, dv + dsv, dv + dsv ? dsv / (dv + dsv) : 0, to);
    const nv = Math.floor(wv.views) - before.v, nf = Math.floor(wv.followers) - before.f, ns = Math.floor(wv.subs) - before.s, nb = Math.floor(wv.buys) - before.b;
    if (nv) { o.metrics['views'] = (o.metrics['views'] ?? 0) + nv; p.views = (p.views ?? 0) + nv; }
    // A free tube site pays by views (ads), a dollar or more at a time.
    const adPer = o.tube?.['adCentsPer1000'] ?? 0;
    if (nv && adPer && (!wv.promo || wv.ad)) {
        wv.adCarry = (wv.adCarry ?? 0) + nv * adPer / 1000;
        const c = Math.floor(wv.adCarry);
        if (c >= 100) { sale(w, { outlet: o.id, count: 1, priceCents: c, memo: `ad revenue: ${p.title}` }); wv.adCarry -= c; p.adCents = (p.adCents ?? 0) + c; wv.grossCents = (wv.grossCents ?? 0) + c; }
    }
    if (nf) o.metrics['followers'] = (o.metrics['followers'] ?? 0) + nf;
    if (ns) {
        o.metrics['subscribers'] = (o.metrics['subscribers'] ?? 0) + ns;
        p.newSubs = (p.newSubs ?? 0) + ns;
        (o.cohorts ??= []).push({ next: addMinutes(to, 30 * 24 * 60), n: ns });
        if (a.subPriceCents) sale(w, { outlet: o.id, count: ns, priceCents: a.subPriceCents, memo: 'new subscriptions' });
        wv.grossCents = (wv.grossCents ?? 0) + ns * (a.subPriceCents ?? 0);
    }
    if (nb && p.release!.priceCents) { sale(w, { project: p.id, count: nb, memo: 'purchases' }); wv.grossCents = (wv.grossCents ?? 0) + nb * p.release!.priceCents; }
    if (f2 > 0.995) wv.done = true;
}

/** Releases for subscribers on a platform in the 30 days before `at`. */
export function postsForSubs(w: Work, o: Outlet, at: string) {
    const monthAgo = addMinutes(at, -30 * 24 * 60);
    return Object.values(w.s.projects).filter(p => p.release?.outlet === o.id && accessOf(p) === 'subscribers' && diffMinutes(monthAgo, p.release.at) > 0 && diffMinutes(p.release.at, at) >= 0).length;
}
/** The share of subscribers expected to cancel at their next renewal. */
export function churnRate(w: Work, o: Outlet, at = w.now) {
    const a = aud(o)!;
    const posts = postsForSubs(w, o, at);
    const keep = FANS.retention(w, o, at);
    if (!posts) return (a.churnIdle ?? a.churn) * keep;
    return Math.max(a.churnFloor ?? a.churn, a.churn - (a.churnPerPost ?? 0) * posts) * keep;
}

/** Story time passes: waves spread views, subscriptions renew. Deterministic. */
export function simulateAudience(w: Work, from: string, to: string) {
    for (const o of Object.values(w.s.outlets)) {
        const a = aud(o);
        if (!a || !o.registered) continue;
        for (const p of Object.values(w.s.projects)) {
            if (!p.wave || p.wave.done || p.release?.outlet !== o.id) continue;
            flow(w, o, a, p, p.wave, from, to);
        }
        for (const wv of o.promos ?? []) {
            const p = w.s.projects[wv.project!];
            if (!wv.done && p?.release) flow(w, o, a, p, wv, from, to);
        }
        // Renewals every 30 days, minus cancellations (fewer with regular posts for subscribers).
        for (const c of o.cohorts ?? []) {
            for (let i = 0; i < 24 && c.n > 0 && diffMinutes(c.next, to) >= 0; i++) {
                c.carry = (c.carry ?? 0) + c.n * churnRate(w, o, c.next);
                const lost = Math.min(c.n, Math.floor(c.carry));
                c.carry -= lost;
                c.n -= lost;
                o.metrics['subscribers'] = Math.max(0, (o.metrics['subscribers'] ?? 0) - lost);
                if (c.n && a.subPriceCents) sale(w, { outlet: o.id, count: c.n, priceCents: a.subPriceCents, memo: 'renewals' });
                c.next = addMinutes(c.next, 30 * 24 * 60);
            }
        }
        if (o.cohorts) o.cohorts = o.cohorts.filter(c => c.n > 0);
        FANS.simulate(w, o, from, to);
    }
}
/** Whether time passing changes anything here: waves still flowing, promotions, renewals due, fans. */
export const audienceBusy = (s: Work['s']) => Object.values(s.outlets).some(o => o.audience && o.registered
    && (Object.values(s.projects).some(p => p.wave && !p.wave.done && p.release?.outlet === o.id) || (o.promos ?? []).some(x => !x.done) || (o.cohorts ?? []).length > 0 || !!o.fans));

/** The best grade owned for each role (items still in the story). */
export function kitBest(w: Work) {
    const items = w.read.has('item') ? w.read.select<Array<{ id: string; name: string; holder: unknown }>>('item', 'all') : [];
    const best: Record<string, { grade: number; name: string }> = {};
    for (const [id, k] of Object.entries(w.s.kit)) {
        const it = items.find(i => i.id === id);
        if (!it || it.holder === null) continue;
        if (!best[k.role] || k.grade > best[k.role]!.grade) best[k.role] = { grade: k.grade, name: it.name };
    }
    return best;
}
/** Points (0–12) their gear adds to a video's 100-point score, with the parts behind it. */
export function kitBonus(w: Work) {
    const best = kitBest(w);
    const parts = Object.entries(KIT_ROLES).map(([role, r]) => {
        const g = best[role]?.grade ?? r.base;
        return { role, name: best[role]?.name ?? null, grade: g, points: Math.round(r.max * Math.max(0, g - r.base) / (10 - r.base) * 10) / 10 };
    });
    return { points: Math.round(parts.reduce((x, p) => x + p.points, 0) * 10) / 10, parts };
}
/** Check a { role, grade } read from a price list or by hand. */
export function kitSpec(k: { role?: unknown; grade?: unknown }) {
    if (!Object.hasOwn(KIT_ROLES, String(k.role))) fail(`kit role is one of: ${Object.keys(KIT_ROLES).join(', ')}`);
    const grade = Math.round(Number(k.grade));
    if (!(grade >= 1 && grade <= 10)) fail('kit grade must be 1–10');
    return { role: String(k.role) as keyof typeof KIT_ROLES, grade };
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- v1 operations, checked field by field as v1 checked them
type In = any;
export const AUDIENCE = {
    'audience.config': (w: Work, op: In) => {
        if (w.model) fail('Audience settings are set by the campaign or by hand');
        const id = lookup(w.s.outlets, op.outlet) ?? fail(`Unknown outlet "${op.outlet}"`, 'payload.outlet', 'not_found');
        const o = w.s.outlets[id]!;
        if (op.off) { delete o.audience; return; }
        const a = (o.audience ??= { ...AUDIENCE_DEFAULTS }) as Record<string, number | null>;
        for (const k of Object.keys(AUDIENCE_DEFAULTS)) {
            if (op[k] === undefined || op[k] === null) continue;
            const v = Number(op[k]);
            if (!Number.isFinite(v) || v < 0) fail(`${k} must be a number ≥ 0`);
            a[k] = v;
        }
        if ((a['halfLife'] ?? 0) <= 0) fail('halfLife must be more than 0');
    },
    'project.quality': (w: Work, op: In) => {
        const id = lookup(w.s.projects, op.project) ?? fail(`Unknown project "${op.project}"`, 'payload.project', 'not_found');
        const q = Number(op.quality);
        const [lo, hi] = w.model ? [2, 8] : [0, 10];
        if (!Number.isFinite(q) || q < lo || q > hi) fail(`quality must be ${lo}–${hi}`);
        const p = w.s.projects[id]!;
        if (p.release) fail('Quality is fixed once released');
        // The story judges the filming; the gear they own adds what it adds on top. `gear` by hand: the points
        // already counted in `quality`.
        const gear = w.model ? kitBonus(w).points : 0;
        const counted = !w.model && Number(op.gear) > 0 ? Number(op.gear) : 0;
        p.quality = Math.min(10, Math.round((q + gear / 10) * 10) / 10);
        if (gear || counted) p.gear = gear || counted; else delete p.gear;
    },
    'kit.set': (w: Work, op: In) => {
        if (w.model) fail('Gear grades are set by hand or by a price list');
        let id: string | null = null;
        if (w.read.has('item')) { const f = w.read.select<{ id: string } | { refuse: unknown }>('item', 'find', String(op.item ?? ''), 'payload.item'); if ('id' in f) id = f.id; }
        if (!id) fail(`Unknown item "${op.item}"`, 'payload.item', 'not_found');
        if (op.off) { delete w.s.kit[id!]; return; }
        w.s.kit[id!] = { ...kitSpec(op), at: w.now };
    },
};
