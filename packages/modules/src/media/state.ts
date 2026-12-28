// The media module's state: outlets (platforms and channels), projects (videos, photo sets) and the gallery (every
// photo, video and clip, with each copy), shaped as Continuum Next kept them so their rules port as they were.
import { z } from 'zod';
import { STAMP } from '../when.ts';

const Time = z.string().regex(STAMP);
export const STAGES = ['idea', 'planned', 'recording', 'recorded', 'editing', 'ready', 'released', 'archived'] as const;
export const ACCESS = ['ppv', 'subscribers', 'free'] as const;

// Rates are per view; see audience.ts and v1 src/state/media.js for each key.
export const AUDIENCE_DEFAULTS = {
    discovery: 30, reach: 0.5, halfLife: 36, followRate: 0.03, subRate: 0.008, buyRate: 0.004, churn: 0.15, variance: 0.35, subPriceCents: 0,
    subReach: 0, subRateSubs: null, subBuyRate: null, churnPerPost: 0, churnFloor: null, churnIdle: null, promoViews: 0, promoHalfLife: 24, promoFatigue: 0,
    crowding: 0.5, followerFatigue: 0.5, subFatigue: 0, ppvFatigue: 0,
} as { discovery: number; reach: number; halfLife: number; followRate: number; subRate: number; buyRate: number; churn: number; variance: number; subPriceCents: number;
    subReach: number; subRateSubs: number | null; subBuyRate: number | null; churnPerPost: number; churnFloor: number | null; churnIdle: number | null; promoViews: number; promoHalfLife: number; promoFatigue: number;
    crowding: number; followerFatigue: number; subFatigue: number; ppvFatigue: number };
export const KIT_ROLES = { camera: { max: 5, base: 3, label: 'camera' }, audio: { max: 4, base: 2, label: 'audio' }, light: { max: 3, base: 3, label: 'lighting' } } as const;
/** A wave of views: a release's, or a promotion's (promo, with the post's site and conversion). */
export const Wave = z.strictObject({
    at: Time, total: z.number(), subTotal: z.number(), subBuy: z.number().optional(), views: z.number(), followers: z.number(), subs: z.number(), buys: z.number(), done: z.boolean(),
    half: z.number().optional(), promo: z.literal(true).optional(), ad: z.string().optional(), conv: z.strictObject({ follow: z.number(), sub: z.number(), buy: z.number() }).optional(),
    grossCents: z.number().optional(), adCarry: z.number().optional(), acct: z.string().optional(), project: z.string().nullable().optional(), site: z.string().optional(), by: z.string().optional(), text: z.string().optional(),
    cm: z.number().optional(), cmn: z.number().optional(), adName: z.string().optional(), costCents: z.number().int().optional(), banned: z.literal(true).optional(), grow: z.number().optional(),
    fromAcct: z.number().optional(), live: z.literal(true).optional(), share: z.literal(true).optional(),
});
const N = z.number().min(0);
export const Site = z.strictObject({ name: z.string(), note: z.string(), aliases: z.array(z.string()), reach: N, follow: N, sub: N, buy: N, fatigue: N, limitPerWeek: z.number().int().optional(), accounts: z.literal(false).optional(), account: z.record(z.string(), N).optional() });
export const Ad = z.strictObject({ id: z.string(), name: z.string(), site: z.string().nullable(), note: z.string(), costCents: z.number().int(), views: N, follow: N, sub: N, buy: N, halfLife: N, live: z.literal(true).optional(), minutes: z.number().int().optional() });
export const Marketing = z.strictObject({ sites: z.array(Site), ads: z.array(Ad), default: z.record(z.string(), N).optional(), phrases: z.strictObject({ post: z.array(z.string()).optional() }).optional() });
const Stat = z.strictObject({ site: z.string().nullable().optional(), posts: z.number(), ads: z.number(), views: z.number(), followers: z.number(), subs: z.number(), buys: z.number(), grossCents: z.number(), spendCents: z.number(), comments: z.number() });
export const Social = z.strictObject({ site: z.string(), handle: z.string(), followers: z.number(), posts: z.number().int(), joinedAt: Time, lastPostAt: Time.nullable(), closed: Time.optional() });
export type Social = z.infer<typeof Social>;
export const Show = z.strictObject({ at: Time, minutes: z.number().int(), title: z.string(), who: z.array(z.string()), peak: z.number().int(), tipsCents: z.number().int(), tips: z.number().int(), followers: z.number().int() });
export const Live = z.strictObject({
    outlet: z.string(), who: z.array(z.string()), title: z.string(), since: Time, step: Time, viewers: z.number(), strangers: z.number(), peak: z.number().int(), tipsCents: z.number().int(),
    tips: z.array(z.strictObject({ at: Time, name: z.string(), cents: z.number().int(), ask: z.string() })).max(40), carry: z.number(), followCarry: z.number(), followers: z.number().int(),
    boost: z.strictObject({ ad: z.string(), name: z.string(), from: Time, until: Time, viewers: z.number(), minutes: z.number(), brought: z.number() }).optional(),
});
export type Live = z.infer<typeof Live>;
export type Wave = z.infer<typeof Wave>;
export const Cohort = z.strictObject({ next: Time, n: z.number().int(), carry: z.number().optional() });
export const Receipt = z.strictObject({ project: z.string().nullable(), count: z.number().int(), gross: z.number().int(), net: z.number().int(), at: Time, maturesAt: Time, paid: z.union([z.literal(false), Time]), memo: z.string() });
export const Outlet = z.strictObject({
    id: z.string(), name: z.string().min(1).max(80), registered: z.boolean(), registeredAt: Time.optional(), handle: z.string(), feePct: z.number(), holdHours: z.number(), settleHour: z.number().nullable(),
    minPayoutCents: z.number().int(), payoutAccount: z.string().nullable(), priceCents: z.number().int(), metrics: z.record(z.string(), z.number()), receipts: z.array(Receipt).max(500),
    grossCents: z.number().int(), paidCents: z.number().int(), detail: z.string(), suggested: z.array(z.enum(['price', 'sub'])).optional(), autoPromote: z.array(z.string()).optional(),
    kind: z.string().optional(), audience: z.record(z.string(), z.number().nullable()).optional(), cohorts: z.array(Cohort).optional(), promos: z.array(Wave).max(200).optional(),
    tube: z.record(z.string(), z.unknown()).optional(), fans: z.record(z.string(), z.unknown()).optional(), seed: z.string().optional(),
    marketing: Marketing.optional(), bans: z.record(z.string(), Time).optional(), promoSkipped: z.array(z.strictObject({ at: Time, site: z.string(), project: z.string(), why: z.string() })).max(30).optional(),
    mktArchive: z.record(z.string(), Stat).optional(), ads: z.strictObject({ on: z.boolean(), auto: z.array(z.string()), account: z.string().optional() }).optional(), adSpendCents: z.number().int().optional(),
    adSkipped: z.array(z.strictObject({ at: Time, ad: z.string(), project: z.string(), why: z.string() })).max(20).optional(), shows: z.array(Show).max(50).optional(), platform: z.literal(true).optional(),
    cam: z.record(z.string(), z.unknown()).optional(), inbox: z.array(z.record(z.string(), z.unknown())).max(150).optional(),
    comments: z.array(z.record(z.string(), z.unknown())).max(300).optional(), pastComments: z.array(z.record(z.string(), z.unknown())).max(3000).optional(),
});
export type Outlet = z.infer<typeof Outlet>;
export const Asset = z.strictObject({ kind: z.string(), label: z.string(), at: Time, detail: z.string() });
export const Release = z.strictObject({ outlet: z.string(), at: Time, access: z.enum(ACCESS), priceCents: z.number().int(), title: z.string(), tags: z.array(z.string()).optional() });
export const Project = z.strictObject({
    id: z.string(), title: z.string().min(1).max(120), stage: z.enum(STAGES), kind: z.string(), participants: z.array(z.string()), deal: z.string().nullable(),
    recording: z.boolean(), recordingSince: Time.nullable(), assets: z.array(Asset).max(100), release: Release.nullable(), sales: z.number().int(), grossCents: z.number().int(),
    notes: z.string(), script: z.string(), at: Time, priceCents: z.number().int().optional(), access: z.enum(ACCESS).optional(), quality: z.number().optional(), gear: z.number().optional(),
    custom: z.strictObject({ outlet: z.string(), request: z.string(), user: z.string(), at: Time }).optional(), views: z.number().int().optional(),
    seed: z.string().optional(), wave: Wave.optional(), captured: z.record(z.string(), z.strictObject({ face: z.boolean(), bare: z.array(z.string()) })).optional(), lowLight: z.literal(true).optional(), newSubs: z.number().int().optional(), adCents: z.number().int().optional(), sponsor: z.string().optional(),
});
export type Project = z.infer<typeof Project>;
export const MEDIA_KINDS = ['photo', 'video', 'audio'] as const;
export const PURPOSES = ['private', 'channel', 'other'] as const;
export const Copy = z.strictObject({
    id: z.string(), item: z.string().nullable(), where: z.string(), holder: z.string().nullable(), at: Time, via: z.string().optional(), from: z.string().optional(), online: z.literal(true).optional(), public: z.boolean().optional(),
});
export type Copy = z.infer<typeof Copy>;
export const Media = z.strictObject({
    id: z.string(), kind: z.enum(MEDIA_KINDS), title: z.string().min(1).max(120), at: Time, by: z.array(z.string()), shows: z.array(z.string()), purpose: z.enum(PURPOSES), project: z.string().nullable(),
    minutes: z.number().int().nullable(), detail: z.string(), copies: z.array(Copy), log: z.array(z.strictObject({ at: Time, text: z.string() })).max(40),
});
export type Media = z.infer<typeof Media>;
export const Camera = z.strictObject({
    id: z.string(), name: z.string().min(1).max(60), place: z.string().nullable(), holder: z.string().nullable(), target: z.string().nullable(), shot: z.enum(['wide', 'medium', 'close', 'selfie', 'pov']),
    on: z.boolean(), project: z.string().nullable(), since: Time.nullable(), aimedAt: Time.optional(), startedIn: z.string().nullable().optional(),
    readied: z.strictObject({ at: Time, shows: z.array(z.string()) }).optional(),
    photos: z.array(z.strictObject({ at: Time, people: z.array(z.string()), bare: z.record(z.string(), z.array(z.string())) })).max(20).optional(),
});
export type Camera = z.infer<typeof Camera>;
export const Kit = z.strictObject({ role: z.enum(['camera', 'audio', 'light']), grade: z.number().int().min(1).max(10), cents: z.number().int().optional(), at: Time });
export const Sponsor = z.strictObject({
    id: z.string(), seed: z.string().optional(), name: z.string(), local: z.boolean(), place: z.string().nullable(), business: z.string().nullable(), person: z.string().nullable(), category: z.string(), about: z.string(),
    minFollowers: z.number().int(), pay: z.enum(['cash', 'credit']), rate: z.tuple([z.number(), z.number()]), minCents: z.number().int(), maxCents: z.number().int(),
    deliver: z.strictObject({ kind: z.enum(['photos', 'video']), text: z.string() }), days: z.number().int(), burned: z.boolean(),
});
export const Deal = z.strictObject({
    id: z.string(), seed: z.string().optional(), sponsor: z.string(), outlet: z.string(), to: z.string(), status: z.enum(['scheduled', 'offered', 'accepted', 'declined', 'expired', 'lapsed', 'done']), at: Time,
    respondBy: Time, pay: z.strictObject({ kind: z.enum(['cash', 'credit']), cents: z.number().int() }), deliver: z.strictObject({ kind: z.enum(['photos', 'video']), text: z.string() }),
    who: z.string(), days: z.number().int(), message: z.string().nullable(), countered: z.boolean(), reminded: z.array(z.number().int()), spent: z.array(z.strictObject({ at: Time, what: z.string(), cents: z.number().int() })),
    accepted: Time.optional(), due: Time.optional(), closed: Time.optional(), project: z.string().optional(), credit: z.strictObject({ place: z.string(), left: z.number().int() }).optional(),
});
const Beat = z.strictObject({ text: z.string(), minutes: z.number().optional(), angle: z.string().optional() });
const LIGHT = z.enum(['lit', 'dim', 'dark']);
export const Shoot = z.strictObject({
    id: z.string(), seed: z.string().optional(), title: z.string(), private: z.boolean(), status: z.enum(['planned', 'active', 'wrapped']), idea: z.string(), room: z.string().nullable(), wardrobe: z.string(), props: z.string(),
    cast: z.array(z.string()), crew: z.array(z.string()), beats: z.array(Beat), length: z.number().int().nullable(), beat: z.number().int(),
    takes: z.array(z.strictObject({ n: z.number().int(), at: Time, beat: z.number().int(), beats: z.array(z.number().int()), cams: z.array(z.string()), shots: z.array(z.string()), retake: z.boolean(), light: LIGHT, end: Time.optional(), minutes: z.number().int().optional() })),
    marks: z.array(z.strictObject({ at: Time, beat: z.number().int(), take: z.number().int().nullable(), note: z.string(), thumb: z.boolean() })),
    ooc: z.boolean(), offScript: z.string().nullable(), project: z.string().nullable(), at: Time, concept: z.string().optional(), started: Time.optional(), wrapped: Time.optional(), filmedOutside: z.literal(true).optional(),
    edit: z.strictObject({ by: z.string(), at: Time, thumb: z.number().int().nullable(), score: z.number(), parts: z.array(z.strictObject({ key: z.string(), points: z.number() })), final: z.number(), minutes: z.number() }).optional(),
});
const Weights = z.record(z.string(), z.number());
export const ShootConcept = z.strictObject({
    id: z.string(), name: z.string(), describe: z.string(), direction: z.string(), beats: z.array(Beat), length: z.number().int().nullable(), wardrobe: z.string(), props: z.string(),
    cast: z.number().int(), weights: Weights.nullable(), tags: z.array(z.string()), group: z.string().nullable(),
});
export const State = z.strictObject({ outlets: z.record(z.string(), Outlet), projects: z.record(z.string(), Project), media: z.record(z.string(), Media), kit: z.record(z.string(), Kit), cameras: z.record(z.string(), Camera), socials: z.record(z.string(), Social), live: Live.nullable(), fanSeq: z.number().int().optional(),
    postPlans: z.record(z.string(), z.strictObject({ outlet: z.string(), perWeek: z.number().int(), days: z.array(z.string()), time: z.string(), cast: z.array(z.string()), access: z.string().nullable(), at: Time })),
    postBanks: z.record(z.string(), z.array(z.string())),
    autopilot: z.record(z.string(), z.unknown()).optional(),
    kitOffers: z.record(z.string(), z.record(z.string(), z.strictObject({ role: z.enum(['camera', 'audio', 'light']), grade: z.number().int().min(1).max(10) }))),
    kitPending: z.array(z.strictObject({ name: z.string(), owner: z.string(), role: z.enum(['camera', 'audio', 'light']), grade: z.number().int(), cents: z.number().int(), at: Time })),
    sponsors: z.record(z.string(), Sponsor), sponsorDeals: z.record(z.string(), Deal),
    bizRefs: z.record(z.string(), z.strictObject({ seed: z.string(), told: z.number().int(),
        tags: z.array(z.strictObject({ at: Time, outlet: z.string(), item: z.string().nullable(), project: z.string().nullable(), views0: z.number(), seen: z.number().int() })),
        leads: z.array(z.strictObject({ user: z.string().nullable(), goAt: Time, done: z.boolean() })) })),
    services: z.record(z.string(), z.strictObject({ id: z.string(), name: z.string(), kind: z.string(), owners: z.array(z.string()), ownersKnown: z.boolean(), about: z.string(), place: z.string().nullable(),
        subCents: z.number().nullable(), ppv: z.array(z.unknown()), menu: z.unknown(), chat: z.string().nullable(), stamp: z.number(), since: Time })),
    serviceUses: z.array(z.strictObject({ at: Time, service: z.string(), by: z.string(), action: z.string(), text: z.string(), cents: z.number().int().optional(), kind: z.string().optional() })),
    bizCustomers: z.record(z.string(), z.array(z.strictObject({ at: Time, by: z.string(), action: z.string(), text: z.string(), cents: z.number().int().optional() }))),
    localFansFrom: Time.nullable(),
    shoots: z.record(z.string(), Shoot), shootOn: z.string().nullable(), shootConcepts: z.record(z.string(), ShootConcept), shootScoring: z.strictObject({ weights: Weights }).nullable(),
    platformDefs: z.record(z.string(), z.record(z.string(), z.unknown())), platformConfig: z.strictObject({ speed: z.number(), fees: z.number(), fans: z.number() }).optional(),
    browsing: z.strictObject({ outlet: z.string(), search: z.string(), page: z.number().int(), at: Time, who: z.array(z.string()) }).nullable(),
    watching: z.strictObject({ outlet: z.string(), video: z.record(z.string(), z.unknown()), who: z.array(z.string()), since: Time, until: Time }).nullable() });
export type State = z.infer<typeof State>;
export const INITIAL: State = { outlets: {}, projects: {}, media: {}, kit: {}, cameras: {}, socials: {}, live: null, platformDefs: {}, browsing: null, watching: null, postPlans: {}, postBanks: {}, kitOffers: {}, kitPending: [], sponsors: {}, sponsorDeals: {}, bizRefs: {}, services: {}, serviceUses: [], bizCustomers: {}, localFansFrom: null, shoots: {}, shootOn: null, shootConcepts: {}, shootScoring: null };
