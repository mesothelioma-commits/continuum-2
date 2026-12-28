// Creator platforms (Continuum Next 0.99.160 src/state/platforms.js): platforms defined once (by a world, a campaign
// or a switchable pack) and switched on per story. A definition is only a description; switching it on makes the
// outlet with its audience, promotion and fan settings, scaled by the story's platform options. The outlet keeps the
// platform's id as its seed, so its seeded waves, shows and catalogue replay as v1.
import { type Work, fail } from './core.ts';
import { PRODUCTION } from './production.ts';
import { AUDIENCE } from './audience.ts';
import { MARKETING } from './marketing.ts';
import { FAN_OPS } from './fans.ts';

export const PLATFORM_KINDS = ['subscription', 'clips', 'tube', 'cam'];
export const PLATFORM_CONFIG = { speed: 1, fees: 1, fans: 1 };
const OUTLET_KEYS = ['feePct', 'holdHours', 'settleHour', 'minPayoutCents', 'priceCents', 'suggested', 'detail'];
const CHANNEL_KEYS = ['registered', 'handle', 'metrics', 'payoutAccount', 'phrases', 'postPhrases'];
const FAN_RATES = ['commentRate', 'dmPerSubDay', 'dmPerFollowerDay'];
const isObj = (v: unknown) => !!v && typeof v === 'object' && !Array.isArray(v);
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- definitions as a campaign writes them, checked as v1 checked them
type In = any;

/** The account a platform pays into when its channel names none: a business account, else the player's, else any. */
function payoutDefault(w: Work) {
    if (!w.read.has('money')) return null;
    const all = w.read.select<Array<{ id: string; name: string; owner: string | null }>>('money', 'accounts');
    const me = w.player();
    return (all.find(a => /business/i.test(a.name)) ?? all.find(a => a.owner && a.owner === me) ?? all[0])?.id ?? null;
}
const outletBySeed = (w: Work, seed: string) => Object.values(w.s.outlets).find(o => o.seed === seed);

/** Make (or retune) the outlet for one platform definition. */
function enable(w: Work, d: In) {
    const cfg = { ...PLATFORM_CONFIG, ...(w.s.platformConfig ?? {}) };
    const ch = d.channel ?? {};
    const had = outletBySeed(w, d.id);
    if (!had) {
        const out: In = {};
        for (const k of OUTLET_KEYS) if (d[k] !== undefined) out[k] = d[k];
        if (out.feePct != null) out.feePct = Math.min(60, Math.round(out.feePct * cfg.fees * 10) / 10);
        const payout = ch.payoutAccount ?? payoutDefault(w) ?? undefined;
        PRODUCTION['outlet.add'](w, { id: d.id, name: d.name, ...out, registered: !!ch.registered, handle: ch.handle ?? '', metrics: ch.metrics ?? {}, ...(payout !== undefined ? { payoutAccount: payout } : {}) });
        const o = outletBySeed(w, d.id)!;
        if (d.audience) AUDIENCE['audience.config'](w, { outlet: o.id, ...d.audience, discovery: (d.audience.discovery ?? 30) * cfg.speed, ...(d.audience.promoViews != null ? { promoViews: d.audience.promoViews * cfg.speed } : {}) });
        const post = ch.postPhrases ?? d.marketing?.phrases?.post;
        const ads = d.marketing?.ads && cfg.fees !== 1 ? d.marketing.ads.map((a: In) => ({ ...a, costCents: Math.max(100, Math.round(a.costCents * cfg.fees / 100) * 100) })) : d.marketing?.ads;
        if (d.marketing) MARKETING['marketing.config'](w, { outlet: o.id, ...d.marketing, ...(ads ? { ads } : {}), ...(post ? { phrases: { post } } : {}) });
        if (d.fans) {
            const f = { ...d.fans, ...(ch.phrases ? { phrases: { ...(d.fans.phrases ?? {}), ...ch.phrases } } : {}) };
            for (const k of FAN_RATES) if (f[k] != null) f[k] *= cfg.fans;
            FAN_OPS['fans.config'](w, { outlet: o.id, ...f });
        }
        if (ch.registered) o.registeredAt = w.now;
    } else {
        // Already in the story: the story's options still apply.
        const o: In = had;
        if (cfg.fees !== 1) o.feePct = Math.min(60, Math.round(o.feePct * cfg.fees * 10) / 10);
        if (o.audience && cfg.speed !== 1) { o.audience.discovery *= cfg.speed; o.audience.promoViews *= cfg.speed; }
        if (o.fans && cfg.fans !== 1) for (const k of FAN_RATES) if (o.fans[k] != null) o.fans[k] *= cfg.fans;
        if (o.marketing?.ads && cfg.fees !== 1) for (const ad of o.marketing.ads) ad.costCents = Math.max(100, Math.round(ad.costCents * cfg.fees / 100) * 100);
    }
    const o = outletBySeed(w, d.id)!;
    o.kind = d.kind;
    o.platform = true;
    for (const k of ['tube', 'cam'] as const) if (d[k]) o[k] = structuredClone(d[k]); else delete o[k];
}

export const PLATFORMS = {
    'platform.define': (w: Work, op: In) => {
        if (w.model) fail('Platforms are defined by a world, a campaign or a pack');
        const id = String(op.id ?? '').trim();
        if (!/^[a-z0-9][a-z0-9-]{1,40}$/.test(id)) fail('id must be 2–41 lowercase letters, digits or dashes');
        if (!PLATFORM_KINDS.includes(op.kind)) fail(`kind must be one of: ${PLATFORM_KINDS.join(', ')}`);
        if (typeof op.name !== 'string' || !op.name.trim()) fail('Missing name');
        for (const k of ['audience', 'marketing', 'fans', 'tube', 'cam']) if (op[k] != null && !isObj(op[k])) fail(`${k} must be an object`);
        if (op.feePct != null && !(Number(op.feePct) >= 0 && Number(op.feePct) <= 100)) fail(`${op.name}: feePct must be a number from 0 to 100`);
        const d: In = { id, name: op.name.trim().slice(0, 80), kind: op.kind, on: op.on !== false };
        for (const k of [...OUTLET_KEYS, 'audience', 'marketing', 'fans', 'tube', 'cam', 'about']) if (op[k] !== undefined) d[k] = structuredClone(op[k]);
        const ch = w.s.platformDefs[id]?.['channel'];
        if (ch !== undefined) d.channel = ch;
        // Check it by making it once on a copy: a bad setting fails here, not when a story switches it on.
        const real = w.s, before = w.proposals.length;
        w.s = { ...structuredClone(real), outlets: {} };
        try { enable(w, d); } catch (e) { w.s = real; fail(`${d.name}: ${(e as Error).message}`); }
        w.s = real;
        w.dropProposals(before);
        w.s.platformDefs[id] = d;
    },
    'platform.channel': (w: Work, op: In) => {
        if (w.model) fail('A channel on a platform is set up by the campaign or by hand');
        const d = w.s.platformDefs[op.platform] ?? fail(`Unknown platform "${op.platform}"`, 'payload.platform', 'not_found');
        const ch: In = { ...((d['channel'] as object | undefined) ?? {}) };
        for (const k of CHANNEL_KEYS) if (op[k] !== undefined) ch[k] = structuredClone(op[k]);
        if (ch.payoutAccount && !w.account(ch.payoutAccount)) fail(`Unknown account "${ch.payoutAccount}"`, 'payload.payoutAccount', 'not_found');
        if (ch.metrics != null && !isObj(ch.metrics)) fail('metrics must be an object');
        if (ch.phrases != null && (!isObj(ch.phrases) || Object.values(ch.phrases).some(v => !Array.isArray(v) || v.some(x => typeof x !== 'string')))) fail('phrases must be an object of lists of text');
        if (ch.postPhrases != null && (!Array.isArray(ch.postPhrases) || ch.postPhrases.some((x: unknown) => typeof x !== 'string'))) fail('postPhrases must be a list of text');
        d['channel'] = ch;
    },
    'platform.config': (w: Work, op: In) => {
        if (w.model) fail('Platform options are set per story');
        const c = (w.s.platformConfig ??= { ...PLATFORM_CONFIG });
        for (const k of Object.keys(PLATFORM_CONFIG) as Array<keyof typeof PLATFORM_CONFIG>) {
            if (op[k] == null) continue;
            const v = Number(op[k]);
            if (!Number.isFinite(v) || v <= 0 || v > 10) fail(`${k} must be a number above 0 (up to 10)`);
            c[k] = v;
        }
    },
    'platform.enable': (w: Work, op: In) => {
        if (w.model) fail('Platforms are switched on per story');
        for (const id of ([] as unknown[]).concat(op.platforms ?? [])) enable(w, w.s.platformDefs[String(id)] ?? fail(`Unknown platform "${id}"`, 'payload.platforms', 'not_found'));
    },
};
