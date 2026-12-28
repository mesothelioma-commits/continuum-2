// Live cam shows (Continuum Next 0.99.160 src/state/live.js): going live on a cam platform. An audience builds over
// the first minutes (followers come back, strangers find the show), tips arrive in 5-minute steps and are paid like
// any sale (fee, hold, payout). Seeded by v1's id for the platform, so the same show replays the same.
import { type Work, fail, lookup } from './core.ts';
import { saleRecord } from './sales.ts';
import { addMinutes, diffMinutes, hash } from '../when.ts';

const STEP = 5;              // minutes per simulation step
const MAX_HOURS = 6;         // a show left running ends by itself
export const CAM_DEFAULTS: Record<string, number> = { discovery: 40, reach: 0.25, leave: 0.08, tipRate: 0.03, tipMinCents: 100, tipMaxCents: 2000, followRate: 0.04 };
const rnd = (k: string) => parseInt(hash(String(k)), 36) / 2 ** 53;
const pick = (list: unknown, k: string) => (Array.isArray(list) && list.length ? String(list[Math.floor(rnd(k) * list.length) % list.length]) : '');
type O = Work['s']['outlets'][string];
const knob = (o: O, k: string) => (o.cam?.[k] as number | undefined) ?? CAM_DEFAULTS[k]!;

function camOf(w: Work, ref: unknown): O {
    const r = ref == null ? '' : String(ref);
    const id = lookup(w.s.outlets, r) ?? Object.values(w.s.outlets).find(o => r && o.seed === r.trim())?.id ?? (ref ? null : Object.values(w.s.outlets).find(o => o.kind === 'cam')?.id ?? null);
    const o = id ? w.s.outlets[id] : undefined;
    if (!o) return fail(`Unknown platform "${ref ?? ''}"`, 'payload.outlet', 'not_found');
    if (o.kind !== 'cam') fail(`${o.name} is not a live cam site`);
    return o;
}
function endShow(w: Work, at = w.now) {
    const l = w.s.live!, o = w.s.outlets[l.outlet];
    if (o) {
        (o.shows ??= []).push({ at: l.since, minutes: Math.round(diffMinutes(l.since, at)), title: l.title, who: l.who, peak: l.peak, tipsCents: l.tipsCents, tips: l.tips.length, followers: l.followers });
        if (o.shows.length > 50) o.shows.shift();
    }
    w.s.live = null;
}

/** Story time passes during a show: viewers come and go, tips arrive. */
export function livePass(w: Work, _from: string, to: string) {
    const l = w.s.live;
    if (!l) return;
    const o = w.s.outlets[l.outlet];
    if (!o) { w.s.live = null; return; }
    const stop = addMinutes(l.since, MAX_HOURS * 60);
    for (let i = 0; i < 200 && diffMinutes(l.step, to) >= STEP; i++) {
        const t = addMinutes(l.step, STEP);
        const k = `${o.seed ?? o.id}|${l.since}|${t}`;
        const age = diffMinutes(l.since, t);
        // Followers and strangers arrive over the first half hour; some leave every step.
        const want = knob(o, 'reach') * (o.metrics['followers'] ?? 0) + knob(o, 'discovery');
        const arrive = age <= 30 ? want * (STEP / 30) * (0.7 + 0.6 * rnd(`${k}a`)) : knob(o, 'discovery') * 0.05 * (0.5 + rnd(`${k}b`));
        // A paid live ad brings its viewers in evenly over its minutes.
        let boosted = 0;
        if (l.boost && diffMinutes(t, l.boost.until) >= 0 && diffMinutes(l.boost.from, t) > 0) {
            boosted = l.boost.viewers * STEP / l.boost.minutes * (0.8 + 0.4 * rnd(`${k}ad`));
            l.boost.brought += boosted;
            const wv = (o.promos ?? []).findLast(x => x.live && x.ad === l.boost!.ad && x.at === l.boost!.from);
            if (wv) wv.views += boosted;
        }
        const before = l.viewers;
        l.viewers = Math.max(0, l.viewers * (1 - knob(o, 'leave')) + arrive + boosted);
        l.strangers += boosted;
        l.followCarry += boosted * knob(o, 'followRate');
        l.strangers += arrive * (knob(o, 'discovery') / Math.max(1, want));
        l.peak = Math.max(l.peak, Math.round(l.viewers));
        // Tips: some viewers tip, a dollar to twenty (the platform's range), named.
        l.carry += ((before + l.viewers) / 2) * knob(o, 'tipRate') * STEP / 60;
        for (let n = 0; l.carry >= 1 && n < 20; n++) {
            l.carry -= 1;
            const lo = knob(o, 'tipMinCents'), hi = Math.max(lo, knob(o, 'tipMaxCents'));
            const cents = Math.round((lo + (hi - lo) * rnd(`${k}t${n}`) ** 2.5) / 100) * 100 || lo;
            const name = `${pick(o.cam?.['names'] ?? ['viewer'], `${k}n${n}`)}${rnd(`${k}d${n}`) < 0.5 ? Math.floor(rnd(`${k}e${n}`) * 90 + 10) : ''}`;
            const ask = rnd(`${k}q${n}`) < 0.35 ? pick(o.cam?.['requests'], `${k}r${n}`) : '';
            l.tips.push({ at: t, name, cents, ask });
            if (l.tips.length > 40) l.tips.shift();
            l.tipsCents += cents;
            saleRecord(w, { outlet: o.id, count: 1, priceCents: cents, memo: `tip from ${name}` }, true);
        }
        l.followCarry += arrive * (knob(o, 'discovery') / Math.max(1, want)) * knob(o, 'followRate');
        const f = Math.floor(l.followCarry);
        if (f) { l.followCarry -= f; l.followers += f; o.metrics['followers'] = (o.metrics['followers'] ?? 0) + f; }
        l.step = t;
        if (diffMinutes(stop, t) >= 0) { endShow(w, t); return; }
    }
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- v1 operations, checked field by field as v1 checked them
type In = any;
export const LIVE = {
    'live.start': (w: Work, op: In) => {
        const o = camOf(w, op.outlet);
        if (w.s.live) fail(`Already live on ${w.s.outlets[w.s.live.outlet]?.name}: end that show first`);
        const who = (op.who != null ? ([] as unknown[]).concat(op.who) : [w.player()]).filter(Boolean).map(x => w.charId(x, 'payload.who'));
        if (!who.length) fail('Say who is on camera');
        if (!o.registered) { o.registered = true; o.registeredAt = w.now; }
        w.s.live = { outlet: o.id, who, title: String(op.title ?? '').trim().slice(0, 120), since: w.now, step: w.now, viewers: 0, strangers: 0, peak: 0, tipsCents: 0, tips: [], carry: 0, followCarry: 0, followers: 0 };
    },
    'live.end': (w: Work) => {
        if (!w.s.live) fail('Nobody is live');
        endShow(w);
    },
};
