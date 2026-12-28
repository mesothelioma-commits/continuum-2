// Productions and business (Continuum Next 0.99.160 src/state/production.js): outlets (platforms), projects (videos,
// photo sets…), recording, releases, sales and payouts.
import { ACCESS, STAGES, type Outlet, type Project } from './state.ts';
import { type Work, fail, lookup, num, str } from './core.ts';
import { GALLERY, addMedia } from './gallery.ts';
import { addMinutes, diffMinutes, toMs, fromMs } from '../when.ts';

const METRIC_KEYS = /^[a-z][a-z0-9 _-]{0,29}$/;
export const SIMULATED = ['views', 'followers', 'subscribers'];
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
export function formatLong(t: string) {
    const d = new Date(toMs(t)), h = d.getUTCHours(), m = d.getUTCMinutes();
    return `${DAYS[d.getUTCDay()]}, ${MONTHS[d.getUTCMonth()]} ${d.getUTCDate()}, ${d.getUTCFullYear()}, ${h % 12 || 12}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
}

export function outletOf(w: Work, ref: unknown): Outlet {
    const id = lookup(w.s.outlets, ref);
    if (!id) return fail(`Unknown outlet "${ref}"`, 'payload.outlet', 'not_found');
    return w.s.outlets[id]!;
}
export function projectOf(w: Work, ref: unknown): Project {
    const id = lookup(w.s.projects, ref) ?? sameProject(w, ref);
    if (!id) return fail(`Unknown project "${ref}"`, 'payload.project', 'not_found');
    return w.s.projects[id]!;
}
// The tracker names one video several ways ("X", "X — take 1", "x-take-1"): the same unreleased project.
const plain = (v: unknown, ref = false) => {
    let t = String(v ?? '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim().replace(/\b(take|part|version)\s*\d+$/, '').trim();
    if (ref) t = t.replace(/\s+\d+$/, '').trim();
    return t;
};
function sameProject(w: Work, ref: unknown, { title = false } = {}): string | null {
    const want = plain(ref, !title);
    if (!want) return null;
    const open = Object.values(w.s.projects).filter(p => p.stage !== 'released' && p.stage !== 'archived');
    const hits = open.filter(p => plain(p.title) === want);
    return hits.length ? hits.sort((a, b) => a.at.localeCompare(b.at))[0]!.id : null;
}
function dealOf(w: Work, ref: string): { id: string; name: string; parties: string[] } {
    const all = w.read.has('consent') ? w.read.select<Array<{ id: string; name: string; parties: string[] }>>('consent', 'deals') : [];
    const id = lookup(Object.fromEntries(all.map(d => [d.id, d])), ref);
    return all.find(d => d.id === id) ?? fail(`Unknown agreement "${ref}"`, 'payload.deal', 'not_found');
}

/** Keep at most 500 receipts, dropping only ones already paid, oldest first. */
function trimReceipts(o: Outlet, max = 500) {
    let over = o.receipts.length - max;
    if (over <= 0) return;
    o.receipts = o.receipts.filter(r => !(r.paid && over-- > 0));
}
/** Pay out matured receipts between two clock times (daily at the settle hour, or as each matures). */
export function settleOutlets(w: Work, from: string, to: string) {
    for (const o of Object.values(w.s.outlets)) {
        const unpaid = o.receipts.filter(r => !r.paid);
        if (!unpaid.length) continue;
        const moments: string[] = [];
        if (o.settleHour == null) {
            for (const r of unpaid) if (diffMinutes(from, r.maturesAt) > 0 && diffMinutes(r.maturesAt, to) >= 0) moments.push(r.maturesAt);
        } else {
            let day = new Date(toMs(from));
            day.setUTCHours(o.settleHour, 0, 0, 0);
            for (let i = 0; i < 400; i++) {
                const t = fromMs(day.getTime());
                if (diffMinutes(t, to) < 0) break;
                if (diffMinutes(from, t) > 0) moments.push(t);
                day = new Date(day.getTime() + 86400000);
            }
        }
        for (const t of [...new Set(moments)].sort()) {
            const due = o.receipts.filter(r => !r.paid && diffMinutes(r.maturesAt, t) >= 0);
            const total = due.reduce((a, r) => a + r.net, 0);
            if (!due.length || total < (o.minPayoutCents || 0)) continue;
            if (w.credit(o.payoutAccount, total, `${o.name} payout`, t)) {
                for (const r of due) r.paid = t;
                o.paidCents += total;
            }
        }
    }
}

const SUGGESTABLE = ['price', 'sub'] as const;
function setSuggested(o: Outlet, v: unknown) {
    if (v === undefined) return;
    const list = v === true ? [...SUGGESTABLE] : v === false || v == null ? [] : ([] as unknown[]).concat(v);
    for (const k of list) if (!(SUGGESTABLE as readonly unknown[]).includes(k)) fail(`suggested takes ${SUGGESTABLE.join(', ')}`);
    if (list.length) o.suggested = [...new Set(list)] as Outlet['suggested']; else delete o.suggested;
}
function unsuggest(o: Outlet, k: 'price' | 'sub') {
    if (!o.suggested) return;
    o.suggested = o.suggested.filter(x => x !== k);
    if (!o.suggested.length) delete o.suggested;
}
/** Prices on this outlet that are still only a suggestion. */
export function unchosenPrices(o: Outlet, { video = true } = {}) {
    const out: string[] = [];
    if (video && o.suggested?.includes('price')) out.push('video price');
    if (o.suggested?.includes('sub') && o.audience) out.push('subscription price');
    return out;
}
/** When the next held sale clears, or null. */
const nextClear = (o: Outlet, now: string) => o.receipts.filter(r => !r.paid && diffMinutes(r.maturesAt, now) < 0).map(r => r.maturesAt).sort()[0] ?? null;

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- v1 operations, checked field by field as v1 checked them
type In = any;
export const PRODUCTION = {
    'outlet.add': (w: Work, op: In) => {
        if (w.model) fail('Outlets are set up by the campaign or by hand');
        const name = str(op.name, 'name', 80, false)!;
        if (lookup(w.s.outlets, name)) fail(`Outlet "${name}" already exists`);
        const id = w.newId();
        const o: Outlet = {
            id, name, registered: !!op.registered, handle: str(op.handle, 'handle', 80) ?? '',
            feePct: op.feePct != null ? num(op.feePct, 'feePct', 0, 100) : 0, holdHours: op.holdHours != null ? num(op.holdHours, 'holdHours', 0, 24 * 120) : 0,
            settleHour: op.settleHour != null ? num(op.settleHour, 'settleHour', 0, 23) : null,
            minPayoutCents: op.minPayoutCents != null ? Math.round(num(op.minPayoutCents, 'minPayoutCents', 0, 1e9)) : 0,
            payoutAccount: op.payoutAccount ? (w.account(op.payoutAccount) ?? fail(`Unknown account "${op.payoutAccount}"`, 'payload.payoutAccount', 'not_found')) : null,
            priceCents: op.priceCents != null ? Math.round(num(op.priceCents, 'priceCents', 0, 1e8)) : 0,
            metrics: {}, receipts: [], grossCents: 0, paidCents: 0, detail: str(op.detail, 'detail', 500) ?? '',
        };
        for (const [k, v] of Object.entries(op.metrics ?? {})) o.metrics[k] = num(v, k, 0, 1e12);
        setSuggested(o, op.suggested);
        w.s.outlets[id] = o;
    },
    'outlet.set': (w: Work, op: In) => {
        const o = outletOf(w, op.outlet);
        const locked = ['feePct', 'holdHours', 'settleHour', 'minPayoutCents', 'payoutAccount'].filter(k => op[k] !== undefined);
        if (w.model && locked.length) fail(`${locked.join(', ')} can only be changed by hand or by the campaign`);
        if (w.model && op.suggested !== undefined) fail('Whether a price is only a suggestion is set by hand or by the campaign');
        if (op.suggested !== undefined) setSuggested(o, op.suggested);
        if (op.registered !== undefined) { if (op.registered && !o.registered) o.registeredAt = w.now; o.registered = !!op.registered; }
        if (op.handle !== undefined) o.handle = str(op.handle, 'handle', 80) ?? '';
        if (op.priceCents !== undefined) { o.priceCents = Math.round(num(op.priceCents, 'priceCents', 0, 1e8)); unsuggest(o, 'price'); }
        if (op.subPriceCents !== undefined && ['clips', 'tube', 'cam'].includes(o.kind ?? '')) fail(`${o.name} has no subscriptions`);
        if (op.subPriceCents !== undefined) { if (!o.audience) fail(`${o.name} has no audience simulation`); o.audience!['subPriceCents'] = Math.round(num(op.subPriceCents, 'subPriceCents', 0, 1e7)); unsuggest(o, 'sub'); }
        if (!w.model) {
            if (op.feePct !== undefined) o.feePct = num(op.feePct, 'feePct', 0, 100);
            if (op.holdHours !== undefined) o.holdHours = num(op.holdHours, 'holdHours', 0, 24 * 120);
            if (op.settleHour !== undefined) o.settleHour = op.settleHour === '' ? null : num(op.settleHour, 'settleHour', 0, 23);
            if (op.minPayoutCents !== undefined) o.minPayoutCents = Math.round(num(op.minPayoutCents, 'minPayoutCents', 0, 1e9));
            if (op.payoutAccount !== undefined) o.payoutAccount = op.payoutAccount ? (w.account(op.payoutAccount) ?? fail('Unknown account', 'payload.payoutAccount', 'not_found')) : null;
        }
    },
    'outlet.metric': (w: Work, op: In) => {
        const o = outletOf(w, op.outlet);
        const k = str(op.key, 'key', 30, false)!.toLowerCase();
        if (w.model && o.audience && SIMULATED.includes(k)) fail(`${o.name} ${k} come from the audience simulation`);
        if (!METRIC_KEYS.test(k)) fail('Bad metric name');
        if (!o.registered) fail(`${o.name} is not registered yet`);
        if (op.value !== undefined) o.metrics[k] = num(op.value, 'value', 0, 1e12);
        else o.metrics[k] = Math.max(0, (o.metrics[k] ?? 0) + num(op.delta, 'delta', -1e9, 1e9));
    },
    'project.add': (w: Work, op: In): string => {
        const title = str(op.title, 'title', 120, false)!;
        if (w.model) { const same = sameProject(w, title, { title: true }); if (same) return same; }
        if (Object.values(w.s.projects).some(p => p.stage !== 'archived' && p.title.toLowerCase() === title.toLowerCase())) fail('That project already exists');
        const stage = op.stage ?? 'idea';
        if (!(STAGES as readonly string[]).includes(stage) || stage === 'released') fail(`stage must be one of ${STAGES.filter(x => x !== 'released').join(', ')}`);
        const id = w.newId();
        w.s.projects[id] = {
            id, title, stage, kind: str(op.kind, 'kind', 40) ?? 'video', participants: ([] as unknown[]).concat(op.participants ?? []).map(p => w.charId(p, 'payload.participants')),
            deal: op.deal ? dealOf(w, op.deal).id : null, recording: false, recordingSince: null, assets: [], release: null, sales: 0, grossCents: 0,
            notes: str(op.notes, 'notes', 600) ?? '', script: str(op.script, 'script', 1500) ?? '', at: w.now,
        };
        return id;
    },
    'project.set': (w: Work, op: In) => {
        const p = projectOf(w, op.project);
        if (w.model && p.release && op.title !== undefined && op.title !== p.title) fail(`"${p.title}" is already released. A new video is a new project: project.add it first`);
        if (op.title !== undefined) { p.title = str(op.title, 'title', 120, false)!; if (p.release) p.release.title = p.title; }
        if (op.priceCents !== undefined) { const c = Math.round(num(op.priceCents, 'priceCents', 0, 1e8)); if (p.release) p.release.priceCents = c; else p.priceCents = c; }
        if (op.notes !== undefined) p.notes = str(op.notes, 'notes', 600) ?? '';
        if (op.script !== undefined) p.script = str(op.script, 'script', 1500) ?? '';
        if (op.access !== undefined) {
            if (!(ACCESS as readonly string[]).includes(op.access)) fail(`access must be one of: ${ACCESS.join(', ')}`);
            if (p.release) {
                if (w.model) fail('How a released video is sold is fixed; change it by hand');
                p.release.access = op.access;
                if (op.access === 'subscribers') p.release.priceCents = 0;
            } else p.access = op.access;
        }
        if (op.kind !== undefined) p.kind = str(op.kind, 'kind', 40) ?? p.kind;
        if (op.deal !== undefined) p.deal = op.deal ? dealOf(w, op.deal).id : null;
        if (op.participants !== undefined) p.participants = ([] as unknown[]).concat(op.participants).map(x => w.charId(x, 'payload.participants'));
        if (op.stage !== undefined) {
            if (!(STAGES as readonly string[]).includes(op.stage)) fail(`stage must be one of ${STAGES.join(', ')}`);
            if (op.stage === 'released' && !p.release) fail('Use project.release to release a project');
            if (op.stage === 'recording') fail('Use project.record to start recording');
            p.stage = op.stage;
        }
    },
    'project.record': (w: Work, op: In) => {
        if (op.on && op.project && !lookup(w.s.projects, op.project) && !sameProject(w, op.project)) {
            let deal: { id: string; name: string; parties: string[] } | null = null;
            try { deal = dealOf(w, op.project); } catch { deal = null; }
            const title = deal ? deal.name : String(op.title ?? op.project).replace(/-/g, ' ').slice(0, 120);
            const id = PRODUCTION['project.add'](w, { title, kind: op.kind ?? 'video', deal: deal?.id, participants: deal ? deal.parties : undefined });
            op = { ...op, project: id };
        }
        const p = projectOf(w, op.project);
        if (op.on) {
            if (p.recording) fail('Already recording');
            if (p.stage === 'released') fail('This project is already released');
            p.recording = true; p.recordingSince = w.now; p.stage = 'recording';
        } else {
            if (!p.recording) fail('Not recording');
            const mins = Math.max(0, Math.round(diffMinutes(p.recordingSince!, w.now)));
            const devices: string[] = [];
            const label = `Take ${p.assets.filter(a => a.kind === 'take').length + 1}`;
            p.assets.push({ kind: 'take', label, at: w.now, detail: `${mins} min` });
            try {
                const saved = structuredClone(w.s.media);
                try { addMedia(w, { kind: p.kind === 'photos' ? 'photo' : 'video', title: `${p.title} — ${label}`, project: p.id, shows: [], minutes: mins, on: devices[0] ?? 'the camera it was shot on', unheld: !devices.length }); }
                catch (e) { w.s.media = saved; throw e; }
            } catch { /* the take is logged either way */ }
            p.recording = false; p.recordingSince = null; p.stage = 'recorded';
        }
    },
    'project.asset': (w: Work, op: In) => {
        const p = projectOf(w, op.project);
        p.assets.push({ kind: str(op.kind, 'kind', 30) ?? 'file', label: str(op.label, 'label', 120, false)!, at: w.now, detail: str(op.detail, 'detail', 300) ?? '' });
        if (p.assets.length > 100) p.assets.splice(0, p.assets.length - 100);
    },
    'project.release': (w: Work, op: In) => {
        const p = projectOf(w, op.project);
        const o = outletOf(w, op.outlet);
        if (p.release) fail('Already released');
        if (p.recording) fail('Stop recording before releasing');
        if (p.custom && w.model) fail(`"${p.title}" was ${p.custom.user}'s custom, sent to them ${formatLong(p.custom.at)}: customs are not posted on the channel`);
        if (w.model && p.deal && w.read.has('consent')) {
            const st = w.read.select<string | null>('consent', 'status', p.deal);
            if (st === 'declined' || st === 'withdrawn') fail(`Release agreement "${dealOf(w, p.deal).name}" is ${st}: someone said no to posting it`);
        }
        const access = o.kind === 'tube' ? 'free' : (op.access ?? p.access ?? 'ppv');
        if (o.kind === 'clips' && access === 'subscribers') fail(`${o.name} sells single videos only: no subscriptions there`);
        if (access === 'free' && o.kind !== 'tube') fail(`Only a free tube site posts free videos; ${o.name} sells them`);
        if (o.kind === 'cam') fail(`${o.name} is for live shows: go live there instead of posting a video`);
        if (w.model && access !== 'free') {
            const open = unchosenPrices(o, { video: access === 'ppv' && !(op.priceCents > 0) && !((p.priceCents ?? 0) > 0) });
            if (open.length) fail(`No ${open.join(' or ')} chosen yet on ${o.name}: they decide it first (outlet.set${p.priceCents ? '' : ' or project.set priceCents'}); nothing goes up until they have`);
        }
        if (!(ACCESS as readonly string[]).includes(access)) fail(`access must be one of: ${ACCESS.join(', ')}`);
        const given = op.priceCents != null ? Math.round(num(op.priceCents, 'priceCents', 0, 1e8)) : null;
        const price = access === 'subscribers' || access === 'free' ? 0 : given || (p.priceCents || o.priceCents || given || 0);
        const handle = str(op.handle, 'handle', 80);
        if (!o.registered) { o.registered = true; o.registeredAt = w.now; if (handle && !o.handle) o.handle = handle; }
        p.release = { outlet: o.id, at: w.now, access, priceCents: price, title: str(op.title, 'title', 120) ?? p.title };
        p.stage = 'released';
        const take = Object.values(w.s.media).filter(m => m.project === p.id && m.copies.length).at(-1);
        if (take) { const saved = structuredClone(take); try { GALLERY['media.upload'](w, { media: take.id, to: o.name, public: true }); } catch { w.s.media[take.id] = saved; } }
    },
    'sale.record': (w: Work, op: In) => {
        const p = op.project ? projectOf(w, op.project) : null;
        const o = p?.release ? w.s.outlets[p.release.outlet] : outletOf(w, op.outlet);
        if (!o) return fail('sale.record needs a released project or an outlet');
        if (w.model && o.audience) fail(`Sales on ${o.name} come from the audience simulation`);
        if (p && !p.release) fail(`"${p.title}" is not released yet`);
        const count = Math.round(num(op.count ?? 1, 'count', 1, 1e6));
        const price = op.priceCents != null ? Math.round(num(op.priceCents, 'priceCents', 0, 1e8)) : (p?.release?.priceCents ?? o.priceCents);
        const gross = count * price;
        if (gross <= 0) fail('Sale amount is zero');
        const net = Math.round(gross * (100 - o.feePct) / 100);
        o.receipts.push({ project: p?.id ?? null, count, gross, net, at: w.now, maturesAt: addMinutes(w.now, o.holdHours * 60), paid: false, memo: str(op.memo, 'memo', 120) ?? '' });
        trimReceipts(o);
        o.grossCents += gross;
        if (p) { p.sales += count; p.grossCents += gross; }
    },
    'outlet.payout': (w: Work, op: In) => {
        const o = outletOf(w, op.outlet);
        const due = o.receipts.filter(r => !r.paid && diffMinutes(r.maturesAt, w.now) >= 0);
        const total = due.reduce((a, r) => a + r.net, 0);
        if (!total) { const next = nextClear(o, w.now); fail(`Nothing has cleared yet${next ? `; the next sales clear ${formatLong(next)}` : ''}`); }
        if (o.minPayoutCents && total < o.minPayoutCents) fail(`Only $${(total / 100).toFixed(2)} has cleared; ${o.name} pays out from $${(o.minPayoutCents / 100).toFixed(2)}`);
        if (!w.accountExists(o.payoutAccount)) fail('Set a payout account first');
        w.credit(o.payoutAccount, total, `${o.name} cash-out`);
        for (const r of due) r.paid = w.now;
        o.paidCents += total;
    },
};
