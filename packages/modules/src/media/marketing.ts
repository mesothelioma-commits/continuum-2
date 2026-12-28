// Marketing (Continuum Next 0.99.160 src/state/marketing.js and production.js promo.run): promotion posts on other
// sites, one wave each, and optional paid ads. Each post (by hand, by the posting agent, or a paid ad) is its own wave
// of strangers with the site's reach and conversion, so every view, follower, sale and comment is credited to the post
// that brought it. Accounts of their own on promotion sites grow with their posts and fade when idle. Paid ads cost
// money from an account (a money.post proposal), can be switched on and off, and can run on every release. Seeded by
// ids and times, so it replays exactly.
import type { Outlet, Project, Wave } from './state.ts';
import { type Work, fail, lookup } from './core.ts';
import { outletOf, projectOf } from './sales.ts';
import { addMinutes, diffMinutes, hash } from '../when.ts';

const DEFAULT_SITE = { reach: 1, follow: 1, sub: 1, buy: 1, fatigue: 1 };
// An account of their own on a site. reach: share of its followers who see each post; grow: share of a post's views
// that follow the account; decay: share lost per idle day (after a week).
export const DEFAULT_ACCOUNT = { reach: 0.3, grow: 0.03, decay: 0.01 };
const IDLE_DAYS = 7, SPAM_LOSS = 0.15, BAN_DAYS = 30;
const DEFAULT_POSTS = ['New from {handle}: "{title}" 💫', '"{title}" is up. Real couple, no script', 'We made something: "{title}". Link in profile', 'Fresh on {handle}: "{title}"'];

const rnd = (k: string) => parseInt(hash(String(k)), 36) / 2 ** 53;
const luck = (k: string, v: number) => 1 + v * (2 * rnd(k) - 1);
const pick = <T>(arr: readonly T[], k: string) => arr[Math.floor(rnd(k) * arr.length) % arr.length]!;
const key = (name: unknown) => String(name).trim().toLowerCase();
const seedOf = (x: { seed?: string | undefined; id: string }) => x.seed ?? x.id;

type Profile = typeof DEFAULT_SITE & { name: string; known: boolean; limitPerWeek?: number; accounts?: false; account?: Record<string, number>; aliases?: string[]; note?: string };
/** A site's profile: the campaign's, matched by name or alias, else the default. */
export function siteProfile(o: Outlet, name: string): Profile {
    const k = key(name);
    const sites = o.marketing?.sites ?? [];
    const hit = sites.find(x => key(x.name) === k || x.aliases.some(a => key(a) === k)) ?? sites.find(x => k.includes(key(x.name)) || key(x.name).includes(k));
    return { ...DEFAULT_SITE, ...(o.marketing?.default ?? {}), ...(hit ?? {}), name: hit?.name ?? String(name).trim(), known: !!hit } as Profile;
}
/** The site as any channel knows it (for accounts, which are not tied to one channel). */
export function anySite(w: Work, name: string) {
    for (const o of Object.values(w.s.outlets)) { const p = siteProfile(o, name); if (p.known) return p; }
    return null;
}
export const accountOn = (w: Work, site: string) => w.s.socials[key(site)] ?? null;
const accountSettings = (prof: Profile | null) => ({ ...DEFAULT_ACCOUNT, ...(prof?.account ?? {}) });

/** A description instead of a site's name ("the sites on our list"). */
export function vagueSite(o: Outlet, name: string) {
    if ((o.marketing?.sites ?? []).some(x => key(x.name) === key(name) || x.aliases.some(a => key(a) === key(name)))) return false;
    return /\b(list|lists|sites|platforms|forums|boards|several|various|multiple|promotion sites)\b|'s\b/i.test(name) || name.split(/\s+/).length > 5;
}
export function checkSites(w: Work, o: Outlet, sites: string[]) {
    if (!w.model) return;
    const bad = sites.filter(x => vagueSite(o, x));
    if (bad.length) fail(`Name each site ("${bad[0]}" is a description). ${o.marketing?.sites?.length ? `Known sites: ${o.marketing.sites.map(x => x.name).join(', ')}. If the story does not name them, use these.` : 'Use the names the story gives.'}`);
}
export function adProduct(o: Outlet, ref: unknown) {
    const k = key(ref ?? '');
    return (o.marketing?.ads ?? []).find(a => key(a.id) === k || key(a.name) === k) ?? null;
}
function postText(o: Outlet, p: Project, site: string, k: string) {
    const list = o.marketing?.phrases?.post?.length ? o.marketing.phrases.post : DEFAULT_POSTS;
    return pick(list, k).replace(/\{(\w+)\}/g, (m, x: string) => ({ title: p.release!.title ?? p.title, handle: o.handle ?? o.name, site } as Record<string, string>)[x] ?? m);
}
function push(o: Outlet, wv: Wave) {
    (o.promos ??= []).push(wv);
    // Old posts leave the log but stay in the per-site totals.
    while (o.promos.length > 200) {
        const old = o.promos.shift()!;
        const a = ((o.mktArchive ??= {})[key(old.site ?? '?')] ??= { site: old.site ?? null, posts: 0, ads: 0, views: 0, followers: 0, subs: 0, buys: 0, grossCents: 0, spendCents: 0, comments: 0 });
        a.posts += old.ad ? 0 : 1; a.ads += old.ad ? 1 : 0;
        a.views += Math.floor(old.views); a.followers += Math.floor(old.followers); a.subs += Math.floor(old.subs); a.buys += Math.floor(old.buys);
        a.grossCents += old.grossCents ?? 0; a.spendCents += old.costCents ?? 0; a.comments += old.cmn ?? 0;
    }
}

/** Promotion posts: one wave per site. The same release on the same site again within a day reaches fewer new
 *  people; each site's audience also tires of repeated posts in a week. */
export function startPromo(w: Work, o: Outlet, p: Project, sites: string[], by = 'manual') {
    const a = o.audience as Record<string, number> | undefined;
    if (!a?.['promoViews']) return [];
    const now = w.now, dayAgo = addMinutes(now, -24 * 60), weekAgo = addMinutes(now, -7 * 24 * 60);
    const quality = 0.5 + (p.quality ?? 5) / 10;
    const out: Wave[] = [];
    for (const name of sites) {
        const prof = siteProfile(o, name);
        const same = (x: Wave) => !x.ad && key(x.site) === key(prof.name);
        // Posting limits: the agent follows them; breaking one by hand gets the account banned there.
        const ban = o.bans?.[key(prof.name)];
        const banned = !!ban && diffMinutes(now, ban) > 0;
        const posted = (o.promos ?? []).filter(x => same(x) && !x.banned && diffMinutes(weekAgo, x.at) > 0).length;
        if (banned || (prof.limitPerWeek && posted >= prof.limitPerWeek)) {
            if (by === 'agent' || banned) {
                (o.promoSkipped ??= []).push({ at: now, site: prof.name, project: p.id, why: banned ? `banned until ${ban!.slice(0, 10)}` : `weekly limit of ${prof.limitPerWeek} reached` });
                if (o.promoSkipped.length > 30) o.promoSkipped.shift();
                if (by === 'agent') continue;
            } else {
                (o.bans ??= {})[key(prof.name)] = addMinutes(now, BAN_DAYS * 24 * 60);
                // Spamming past the rules also costs the account followers.
                const acct = accountOn(w, prof.name);
                if (acct) acct.followers *= 1 - SPAM_LOSS;
            }
            const wv: Wave = { at: now, project: p.id, site: prof.name, by, text: '', total: 0, subTotal: 0, views: 0, followers: 0, subs: 0, buys: 0, grossCents: 0, done: true, promo: true, banned: true };
            push(o, wv); out.push(wv);
            continue;
        }
        const again = (o.promos ?? []).filter(x => same(x) && x.project === p.id && diffMinutes(dayAgo, x.at) > 0).length;
        const thisWeek = (o.promos ?? []).filter(x => same(x) && diffMinutes(weekAgo, x.at) > 0).length;
        const k = `${seedOf(p)}@${now}@${key(prof.name)}`;
        let total = a['promoViews'] * prof.reach * quality * luck(k, a['variance'] ?? 0) / (1 + again) / (1 + (a['promoFatigue'] ?? 0) * prof.fatigue * thisWeek);
        // Posted from their own account, its followers see it too, and some viewers follow it.
        const acct = accountOn(w, prof.name);
        const set = accountSettings(prof);
        const fromAcct = acct ? Math.floor(acct.followers) * set.reach * quality / (1 + again) : 0;
        total += fromAcct;
        const wv: Wave = { at: now, project: p.id, site: prof.name, by, text: postText(o, p, prof.name, k), total: Math.round(total), subTotal: 0,
            conv: { follow: prof.follow, sub: prof.sub, buy: prof.buy }, views: 0, followers: 0, subs: 0, buys: 0, grossCents: 0, done: false, promo: true };
        if (acct) { wv.acct = key(prof.name); wv.grow = set.grow; wv.fromAcct = Math.round(fromAcct); acct.posts = (acct.posts ?? 0) + 1; acct.lastPostAt = now; }
        push(o, wv); out.push(wv);
    }
    return out;
}

type AdT = NonNullable<ReturnType<typeof adProduct>>;
/** Buy one ad for a release: the wave, or a reason it could not run. */
export function runAd(w: Work, o: Outlet, p: Project, ad: AdT, by = 'manual'): Wave | string {
    const a = o.audience as Record<string, number> | undefined;
    if (!a) return 'no audience simulation';
    const why = w.debit(o.ads?.account ?? o.payoutAccount, ad.costCents, `${o.name} ad: ${ad.name} for "${p.release!.title ?? p.title}"`);
    if (why) return why;
    const weekAgo = addMinutes(w.now, -7 * 24 * 60);
    const recent = (o.promos ?? []).filter(x => x.ad === ad.id && diffMinutes(weekAgo, x.at) > 0).length;
    const quality = 0.5 + (p.quality ?? 5) / 10;
    const k = `${seedOf(p)}@${w.now}@ad:${ad.id}`;
    const total = ad.views * quality * luck(k, a['variance'] ?? 0) / (1 + 0.25 * recent);
    const wv: Wave = { at: w.now, project: p.id, site: ad.site ?? ad.name, ad: ad.id, adName: ad.name, by, costCents: ad.costCents, text: postText(o, p, ad.site ?? ad.name, k),
        total: Math.round(total), subTotal: 0, half: ad.halfLife ?? 12, conv: { follow: ad.follow ?? 1, sub: ad.sub ?? 1, buy: ad.buy ?? 1 }, views: 0, followers: 0, subs: 0, buys: 0, grossCents: 0, done: false, promo: true };
    o.adSpendCents = (o.adSpendCents ?? 0) + ad.costCents;
    push(o, wv);
    return wv;
}
/** A live ad: paid now, it brings viewers into the running show over its minutes. */
export function runLiveAd(w: Work, o: Outlet, ad: AdT, by = 'manual'): string | null {
    const l = w.s.live;
    if (!l || l.outlet !== o.id) return `${o.name} is not live right now`;
    if (l.boost && diffMinutes(w.now, l.boost.until) > 0) return `${l.boost.name} is still running`;
    const why = w.debit(o.ads?.account ?? o.payoutAccount, ad.costCents, `${o.name} ad: ${ad.name} during "${l.title || 'live show'}"`);
    if (why) return why;
    l.boost = { ad: ad.id, name: ad.name, from: w.now, until: addMinutes(w.now, ad.minutes!), viewers: ad.views, minutes: ad.minutes!, brought: 0 };
    o.adSpendCents = (o.adSpendCents ?? 0) + ad.costCents;
    push(o, { at: w.now, project: null, site: ad.site ?? ad.name, ad: ad.id, adName: ad.name, by, costCents: ad.costCents, text: '', total: ad.views, subTotal: 0, views: 0, followers: 0, subs: 0, buys: 0, grossCents: 0, done: true, promo: true, live: true });
    return null;
}
/** On release: the posting agent posts, and opted-in automatic ads run. */
export function autoMarketing(w: Work, o: Outlet, p: Project) {
    if (o.autoPromote?.length) startPromo(w, o, p, o.autoPromote, 'agent');
    if (o.ads?.on) {
        for (const ref of o.ads.auto ?? []) {
            const ad = adProduct(o, ref);
            if (!ad || ad.live) continue;
            const r = runAd(w, o, p, ad, 'auto');
            if (typeof r === 'string') { (o.adSkipped ??= []).push({ at: w.now, ad: ad.id, project: p.id, why: r }); if (o.adSkipped.length > 20) o.adSkipped.shift(); }
        }
    }
}
/** Views of a post from an account bring it followers (as a wave moves). */
export function growAccount(w: Work, wv: Wave, views: number) {
    const a = wv.acct ? w.s.socials[wv.acct] : undefined;
    if (!a || a.closed || !(views > 0)) return;
    a.followers += views * (wv.grow ?? DEFAULT_ACCOUNT.grow);
}
/** An account with no posts for a week loses a little every day after. */
export function socialPass(w: Work, from: string, to: string) {
    for (const a of Object.values(w.s.socials)) {
        if (a.closed || !a.followers) continue;
        const idleFrom = addMinutes(a.lastPostAt ?? a.joinedAt, IDLE_DAYS * 24 * 60);
        const daysAt = (t: string) => Math.max(0, Math.floor(diffMinutes(idleFrom, t) / (24 * 60)));
        const days = daysAt(to) - daysAt(from);
        if (days <= 0) continue;
        a.followers *= (1 - accountSettings(anySite(w, a.site)).decay) ** days;
    }
}
export const socialBusy = (s: Work['s']) => Object.values(s.socials).some(a => !a.closed && a.followers > 0);

const newestRelease = (w: Work, o: Outlet) => Object.values(w.s.projects).filter(p => p.release?.outlet === o.id).sort((a, b) => a.release!.at.localeCompare(b.release!.at)).at(-1);
const nonNeg = (v: unknown, name: string) => { const n = Number(v); if (!Number.isFinite(n) || n < 0) fail(`${name} must be a number ≥ 0`); return n; };
const firstWithAds = (w: Work) => Object.values(w.s.outlets).find(x => x.marketing?.ads?.length)?.id;

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- v1 operations, checked field by field as v1 checked them
type In = any;
export const MARKETING = {
    'marketing.config': (w: Work, op: In) => {
        if (w.model) fail('Marketing settings are set by the campaign or by hand');
        const o = outletOf(w, op.outlet);
        if (op.off) { delete o.marketing; return; }
        const m = (o.marketing ??= { sites: [], ads: [] });
        if (op.sites !== undefined) {
            if (!Array.isArray(op.sites)) fail('sites must be a list');
            m.sites = op.sites.map((x: In) => {
                if (!x?.name) fail('Each site needs a name');
                const r: In = { name: String(x.name).slice(0, 60), note: String(x.note ?? '').slice(0, 160), aliases: ([] as unknown[]).concat(x.aliases ?? []).map(String) };
                for (const k of Object.keys(DEFAULT_SITE)) r[k] = x[k] == null ? (DEFAULT_SITE as Record<string, number>)[k] : nonNeg(x[k], `${x.name}.${k}`);
                if (x.limitPerWeek != null) r.limitPerWeek = Math.max(1, Math.round(nonNeg(x.limitPerWeek, `${x.name}.limitPerWeek`)));
                if (x.accounts === false) r.accounts = false;
                if (x.account != null) {
                    r.account = {};
                    for (const k of Object.keys(DEFAULT_ACCOUNT)) if (x.account[k] != null) {
                        const v = nonNeg(x.account[k], `${x.name}.account.${k}`);
                        if (v > 1) fail(`${x.name}.account.${k} is a share from 0 to 1`);
                        r.account[k] = v;
                    }
                }
                return r;
            });
        }
        if (op.default !== undefined) {
            m.default = {};
            for (const k of Object.keys(DEFAULT_SITE)) if (op.default?.[k] != null) m.default[k] = nonNeg(op.default[k], `default.${k}`);
        }
        if (op.ads !== undefined) {
            if (!Array.isArray(op.ads)) fail('ads must be a list');
            m.ads = op.ads.map((x: In) => {
                if (!x?.id || !x?.name) fail('Each ad needs an id and a name');
                const costCents = Math.round(nonNeg(x.costCents, `${x.id}.costCents`));
                const views = nonNeg(x.views, `${x.id}.views`);
                if (!costCents || !views) fail(`${x.id}: costCents and views must be more than 0`);
                // A live ad (cam sites) brings viewers into a running show over `minutes`.
                const live = x.live ? { live: true as const, minutes: Math.max(5, Math.round(nonNeg(x.minutes ?? 30, `${x.id}.minutes`))) } : {};
                return { ...live, id: String(x.id), name: String(x.name).slice(0, 60), site: x.site ? String(x.site).slice(0, 60) : null, note: String(x.note ?? '').slice(0, 160), costCents, views,
                    follow: x.follow == null ? 1 : nonNeg(x.follow, 'follow'), sub: x.sub == null ? 1 : nonNeg(x.sub, 'sub'), buy: x.buy == null ? 1 : nonNeg(x.buy, 'buy'), halfLife: x.halfLife == null ? 12 : Math.max(1, nonNeg(x.halfLife, 'halfLife')) };
            });
        }
        if (op.phrases !== undefined) {
            const post = op.phrases?.post;
            if (post !== undefined && (!Array.isArray(post) || post.some((x: unknown) => typeof x !== 'string'))) fail('phrases.post must be a list of text');
            if (op.phrases) m.phrases = post === undefined ? {} : { post }; else delete m.phrases;
        }
    },
    'social.join': (w: Work, op: In) => {
        const name = String(op.site ?? '').trim();
        if (!name) fail('Name the site');
        const prof = anySite(w, name);
        if (!prof && w.model) {
            const known = [...new Set(Object.values(w.s.outlets).flatMap(o => (o.marketing?.sites ?? []).map(x => x.name)))];
            fail(`Unknown site "${name}".${known.length ? ` Known sites: ${known.join(', ')}` : ''}`);
        }
        if (prof?.accounts === false) fail(`${prof.name} has no accounts to make: posts there are anonymous`);
        const site = prof?.name ?? name.slice(0, 60);
        const k = key(site);
        const was = w.s.socials[k];
        // The same account recorded again (any capitals, with or without @) is nothing new.
        const bare = (h: unknown) => String(h ?? '').trim().replace(/^@/, '').toLowerCase();
        if (was && !was.closed && w.model && (op.handle == null || bare(op.handle) === bare(was.handle))) return;
        if (was && !was.closed && w.model) fail(`They already have an account on ${site}${was.handle ? ` (${was.handle})` : ''}`);
        const handle = op.handle == null ? (was?.handle ?? '') : String(op.handle).trim().slice(0, 60);
        if (op.followers != null && w.model) fail('Followers come from the posts, not from the story');
        const followers = op.followers == null ? (was && !was.closed ? was.followers : 0) : nonNeg(op.followers, 'followers');
        w.s.socials[k] = { site, handle, followers, posts: was?.posts ?? 0, joinedAt: was?.joinedAt ?? w.now, lastPostAt: was?.lastPostAt ?? null };
    },
    'social.set': (w: Work, op: In) => {
        const a = accountOn(w, op.site ?? '') ?? fail(`No account on "${op.site}"`);
        if (op.handle != null) a.handle = String(op.handle).trim().slice(0, 60);
        if (op.followers != null) {
            if (w.model) fail('Followers come from the posts, not from the story');
            a.followers = nonNeg(op.followers, 'followers');
        }
    },
    'social.leave': (w: Work, op: In) => {
        const a = accountOn(w, op.site ?? '');
        if (!a || a.closed) fail(`No account on "${op.site}"`);
        a!.closed = w.now; a!.followers = 0;
    },
    'ads.set': (w: Work, op: In) => {
        const o = outletOf(w, op.outlet ?? firstWithAds(w));
        if (!o.marketing?.ads?.length) fail(`${o.name} has no ad options`);
        const ads = (o.ads ??= { on: false, auto: [] });
        if (op.on !== undefined) ads.on = !!op.on;
        if (op.auto !== undefined) ads.auto = ([] as unknown[]).concat(op.auto ?? []).map(r => {
            const ad = adProduct(o, r) ?? fail(`Unknown ad "${r}". Options: ${o.marketing!.ads.map(a => a.id).join(', ')}`);
            if (ad.live) fail(`${ad.name} runs during a live show, not on releases`);
            return ad.id;
        });
        if (op.account !== undefined) { if (op.account) ads.account = w.account(op.account) ?? fail(`Unknown account "${op.account}"`, 'payload.account', 'not_found'); else delete ads.account; }
    },
    'ad.run': (w: Work, op: In) => {
        const o = outletOf(w, op.outlet ?? firstWithAds(w));
        if (!o.ads?.on) fail(`Paid ads are off for ${o.name}. Switch them on first (ads.set on:true)`);
        const ad = adProduct(o, op.ad) ?? fail(`Unknown ad "${op.ad}". Options: ${(o.marketing?.ads ?? []).map(a => a.id).join(', ')}`);
        if (ad.live) { const r = runLiveAd(w, o, ad); if (r) fail(`The ad could not run: ${r}`); return; }
        const pid = op.project ? lookup(w.s.projects, op.project) : null;
        const p = op.project ? (pid ? w.s.projects[pid] : undefined) : newestRelease(w, o);
        if (!p?.release || p.release.outlet !== o.id) fail(`Nothing released on ${o.name} to advertise`);
        const r = runAd(w, o, p!, ad, 'manual');
        if (typeof r === 'string') fail(`The ad could not run: ${r}`);
    },
    'promo.run': (w: Work, op: In) => {
        const o = outletOf(w, op.outlet ?? Object.values(w.s.outlets).find(x => x.registered)?.id);
        if (!o.registered) fail(`${o.name} is not registered yet`);
        if (!(o.audience as Record<string, number> | undefined)?.['promoViews']) fail(`${o.name} has no promotion settings`);
        const released = Object.values(w.s.projects).filter(p => p.release?.outlet === o.id).sort((a, b) => b.release!.at.localeCompare(a.release!.at));
        const p = op.project ? projectOf(w, op.project) : released[0];
        if (!p?.release || p.release.outlet !== o.id) fail(`Nothing released on ${o.name} to promote`);
        let sites = ([] as unknown[]).concat(op.sites ?? []).map(x => String(x).trim()).filter(Boolean).slice(0, 10);
        if (!sites.length) fail('Name the sites it was posted on ("sites": [...])');
        checkSites(w, o, sites);
        // The tracker re-recording a post that is already in is not a second post: same video, same site, within 2 hours.
        if (w.model) {
            const canon = (x: string) => siteProfile(o, x).name.toLowerCase();
            const recent = (o.promos ?? []).filter(x => !x.ad && x.project === p!.id && diffMinutes(x.at, w.now) < 120).map(x => canon(x.site!));
            sites = sites.filter(x => !recent.includes(canon(x)));
            if (!sites.length) return;
        }
        startPromo(w, o, p!, sites, op.by === 'agent' ? 'agent' : 'manual');
    },
};
