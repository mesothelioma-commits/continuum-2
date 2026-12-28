// Business 1.0.0 (P06.3, legacy business.add, business.set, business.buy): businesses in the world (a tattoo studio, a
// café), who runs them and who knows them, the perks they offer regular clients who send others their way, and what
// the characters buy there. Paying uses the best unused perk (a discount, or free) and takes the money from an account
// through the money module. Follows Continuum Next 0.99.160 (src/state/business.js), except that the engine gives the
// ids and an unknown place is refused (v1 dropped it); naming a business to fans (business.tag) and the referrals it
// brings belong with the media modules (P06.4), which unlock perks.
import { z } from 'zod';
import type { ModuleDef, Operation, PlanCtx, Reader, Refusal } from '@cn2/core';
import { Ref, Text, findPerson, no, op } from './shared.ts';
import { STAMP } from './when.ts';

const Time = z.string().regex(STAMP);
const Tier = z.strictObject({ at: z.number().int().positive(), text: z.string().min(1), pct: z.number().min(0).max(100), uses: z.number().int().positive().optional() });
type Tier = z.infer<typeof Tier>;
const Perk = z.strictObject({ at: z.number().int(), text: z.string(), pct: z.number(), uses: z.number().int(), unlocked: Time, usedAt: Time.optional() });
type Perk = z.infer<typeof Perk>;
const Bought = z.strictObject({ at: Time, what: z.string(), priceCents: z.number().int(), paidCents: z.number().int(), perk: z.string().nullable() });
const Business = z.strictObject({
    id: z.string(), name: z.string().min(1).max(80), kind: z.string(), handle: z.string().nullable(), person: z.string().nullable(), about: z.string(), place: z.string().nullable(),
    knownBy: z.union([z.literal('all'), z.array(z.string())]), client: z.string().nullable(), owner: z.string().optional(),
    askConvert: z.number().min(0).max(1).optional(), viewerRate: z.number().min(0).max(1).optional(),
    tiers: z.array(Tier), referrals: z.number().int().min(0), perks: z.array(Perk), bought: z.array(Bought),
});
type Business = z.infer<typeof Business>;
const State = z.strictObject({ businesses: z.record(z.string(), Business) });
type State = z.infer<typeof State>;
type Ctx = PlanCtx<State>;

const TierIn = z.strictObject({ at: z.number(), text: Text(200).min(1), pct: z.number().optional(), uses: z.number().optional() });
type TierIn = z.infer<typeof TierIn>;
function tiersOf(list: TierIn[]): Tier[] | { refuse: Refusal } {
    const out: Tier[] = [];
    for (const t of list) {
        const at = Math.round(t.at);
        if (!(at > 0)) return no('payload.tiers', 'each tier needs "at": referrals needed', 'invalid');
        const pct = t.pct ?? 0;
        if (!(pct >= 0 && pct <= 100)) return no('payload.tiers', 'pct must be 0–100', 'invalid');
        out.push({ at, text: t.text, pct, ...(t.uses ? { uses: Math.max(1, Math.round(t.uses)) } : {}) });
    }
    return out.sort((a, b) => a.at - b.at);
}
const handleOf = (h: string) => `@${h.replace(/^@/, '').slice(0, 40)}`;
const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
/** A business by id or name, else by its handle or its person ("@inkwell", "Mara"); two that answer to it are refused. */
function findBusiness(s: State, ref: string): { id: string } | { refuse: Refusal } {
    if (Object.hasOwn(s.businesses, ref)) return { id: ref };
    const all = Object.values(s.businesses).sort((a, b) => a.id.localeCompare(b.id));
    const low = ref.trim().toLowerCase().replace(/^@/, '');
    for (const hits of [all.filter(b => same(b.name, ref)), all.filter(b => (b.handle ?? '').toLowerCase().replace(/^@/, '') === low || (b.person ?? '').toLowerCase() === low)]) {
        if (hits.length === 1) return { id: hits[0]!.id };
        if (hits.length > 1) return no('payload.business', `${hits.length} businesses answer to ${ref}; name one by id`, 'ambiguous', hits.map(b => ({ id: b.id, name: b.name })));
    }
    return no('payload.business', `no business called ${ref}`, 'not_found');
}
function people(read: Reader, refs: string[], field: string): { ids: string[] } | { refuse: Refusal } {
    const ids: string[] = [];
    for (const r of refs) { const f = findPerson(read, r, field); if ('refuse' in f) return f; ids.push(f.id); }
    return { ids };
}
/** Unused perks, best discount first. */
const openPerks = (b: Business) => b.perks.filter(p => p.uses > 0).sort((a, c) => c.pct - a.pct);
const ANY = ['owner', 'player', 'system', 'model'] as const;
const Fields = {
    kind: Text(60).optional(), handle: Text(41).optional(), person: Text(60).optional(), about: Text(300).optional(), place: Ref.optional(),
    knownBy: z.array(Ref).min(1).max(20).optional(), client: Text(120).optional(), owner: Text(120).optional(),
    askConvert: z.number().optional(), viewerRate: z.number().optional(), tiers: z.array(TierIn).max(20).optional(),
};
const clamp01 = (n: number) => Math.min(1, Math.max(0, n));

export const business: ModuleDef<State> = {
    id: 'business', version: '1.0.0', engine: '^1.0.0',
    summary: 'Businesses in the world: who runs them, who knows them, perks for clients who send others, and what the characters buy there.',
    requires: { actor: '^1.0.0', clock: '^2.0.0', money: '^1.0.0' }, optional: { place: '^1.2.0', scene: '^1.0.0' },
    state: State, initial: { businesses: {} },
    commands: {
        'business.add': {
            summary: 'A business in the world (kind, handle, the person, about, place, who knows it: everyone unless said, its client: the player unless said, owner). Perks (tiers) and rates are the campaign\'s or set by hand.',
            schema: 1, payload: z.strictObject({ name: Text(80).min(1), ...Fields }), permissions: [...ANY],
            plan: (c: Ctx, p: { name: string; kind?: string; handle?: string; person?: string; about?: string; place?: string; knownBy?: string[]; client?: string; owner?: string; askConvert?: number; viewerRate?: number; tiers?: TierIn[] }) => {
                if (Object.values(c.state.businesses).some(b => same(b.name, p.name))) return no('payload.name', `"${p.name}" already exists`);
                if (c.role === 'model' && (p.tiers || p.askConvert !== undefined || p.viewerRate !== undefined)) return no('payload', 'perks and rates are set by the campaign or by hand');
                let place: string | null = null;
                if (p.place) { if (!c.read.has('place')) return no('payload.place', 'places need the place module'); const f = c.read.select<{ id: string } | { refuse: Refusal }>('place', 'find', p.place, 'payload.place'); if ('refuse' in f) return f; place = f.id; }
                let knownBy: Business['knownBy'] = 'all';
                if (p.knownBy) { const k = people(c.read, p.knownBy, 'payload.knownBy'); if ('refuse' in k) return k; knownBy = k.ids; }
                let client: string | null;
                if (p.client) { const f = findPerson(c.read, p.client, 'payload.client'); if ('refuse' in f) return f; client = f.id; }
                else client = c.read.has('scene') ? c.read.select<string | null>('scene', 'player') : null;
                let owner: string | undefined;
                if (p.owner) { const f = findPerson(c.read, p.owner, 'payload.owner'); if ('refuse' in f) return f; owner = f.id; }
                const tiers = tiersOf(p.tiers ?? []);
                if ('refuse' in tiers) return tiers;
                const id = c.newId();
                const b: Business = {
                    id, name: p.name, kind: p.kind || 'business', handle: p.handle ? handleOf(p.handle) : null, person: p.person || null, about: p.about ?? '', place, knownBy, client,
                    ...(owner ? { owner } : {}), ...(p.askConvert !== undefined ? { askConvert: clamp01(p.askConvert) } : {}), ...(p.viewerRate !== undefined ? { viewerRate: clamp01(p.viewerRate) } : {}),
                    tiers, referrals: 0, perks: [], bought: [],
                };
                return { events: [{ type: 'business.added', data: b }] };
            },
        },
        'business.update': {
            summary: 'Change a business (a model may only name its person, once the story has established them); who knows it (["all"]: everyone); referrals by hand; remove: forget it. "" clears the handle, client or owner.',
            schema: 1,
            payload: z.strictObject({ business: Ref, name: Text(80).min(1).optional(), ...Fields, kind: Text(80).min(1).optional(), person: Text(80).min(1).optional(), about: Text(300).min(1).optional(), referrals: z.number().optional(), remove: z.boolean().optional() }),
            permissions: [...ANY],
            plan: (c: Ctx, p: { business: string; name?: string; kind?: string; handle?: string; person?: string; about?: string; place?: string; knownBy?: string[]; client?: string; owner?: string; askConvert?: number; viewerRate?: number; tiers?: TierIn[]; referrals?: number; remove?: boolean }) => {
                const f = findBusiness(c.state, p.business);
                if ('refuse' in f) return f;
                if (c.role === 'model' && Object.keys(p).some(k => k !== 'business' && k !== 'person')) return no('payload', 'business details are set by the campaign or by hand');
                const b: Business = structuredClone(c.state.businesses[f.id]!);
                if (p.name !== undefined) b.name = p.name;
                if (p.kind !== undefined) b.kind = p.kind;
                if (p.person !== undefined) b.person = p.person;
                if (p.about !== undefined) b.about = p.about;
                if (p.owner !== undefined) { if (p.owner) { const o = findPerson(c.read, p.owner, 'payload.owner'); if ('refuse' in o) return o; b.owner = o.id; } else delete b.owner; }
                if (p.handle !== undefined) b.handle = p.handle ? handleOf(p.handle) : null;
                if (p.client !== undefined) { if (p.client) { const o = findPerson(c.read, p.client, 'payload.client'); if ('refuse' in o) return o; b.client = o.id; } else b.client = null; }
                if (p.knownBy !== undefined) {
                    if (p.knownBy.some(x => x === 'all')) b.knownBy = 'all';
                    else { const k = people(c.read, p.knownBy, 'payload.knownBy'); if ('refuse' in k) return k; b.knownBy = k.ids; }
                }
                if (p.tiers !== undefined) { const t = tiersOf(p.tiers); if ('refuse' in t) return t; b.tiers = t; }
                if (p.referrals !== undefined) b.referrals = Math.max(0, Math.round(p.referrals) || 0);
                if (p.remove) return { events: [{ type: 'business.removed', data: { id: b.id } }] };
                return { events: [{ type: 'business.changed', data: b }] };
            },
        },
        'business.buy': {
            summary: 'They pay a business for something: the best unused perk applies (a discount lowers the price, a free one makes it nothing; perk: false to keep it); the money leaves the account.',
            schema: 1, payload: z.strictObject({ business: Ref, what: Text(120).min(1), priceCents: z.number(), perk: z.boolean().optional(), account: Ref.optional() }), permissions: [...ANY],
            plan: (c: Ctx, p: { business: string; what: string; priceCents: number; perk?: boolean; account?: string }) => {
                const f = findBusiness(c.state, p.business);
                if ('refuse' in f) return f;
                const b: Business = structuredClone(c.state.businesses[f.id]!);
                const price = Math.round(p.priceCents);
                if (!(price >= 0)) return no('payload.priceCents', 'priceCents must be 0 or more', 'invalid');
                const perk = p.perk === false ? null : openPerks(b)[0] ?? null;
                const pay = perk ? Math.round(price * (1 - perk.pct / 100)) : price;
                const proposals: Operation[] = [];
                const now = c.read.select<string>('clock', 'at');
                if (pay > 0) {
                    if (!p.account) return no('payload.account', 'say which account pays (account)');
                    proposals.push(op('money.pay', { account: p.account, cents: -pay, memo: `${b.name}: ${p.what}${perk ? ` (${perk.text})` : ''}` }));
                }
                if (perk) { perk.uses -= 1; if (perk.uses <= 0) perk.usedAt = now; }
                b.bought.push({ at: now, what: p.what, priceCents: price, paidCents: pay, perk: perk?.text ?? null });
                return { events: [{ type: 'business.bought', data: b }], proposals };
            },
        },
    },
    events: {
        'business.added': { summary: 'A business was added.', data: Business, reduce: (s, d: Business) => ({ businesses: { ...s.businesses, [d.id]: d } }) },
        'business.changed': { summary: 'A business changed.', data: Business, reduce: (s, d: Business) => ({ businesses: { ...s.businesses, [d.id]: d } }) },
        'business.bought': { summary: 'Something was bought at a business.', data: Business, reduce: (s, d: Business) => ({ businesses: { ...s.businesses, [d.id]: d } }) },
        'business.removed': {
            summary: 'A business was forgotten.', data: z.strictObject({ id: z.string() }),
            reduce: (s, d: { id: string }) => { const b = { ...s.businesses }; delete b[d.id]; return { businesses: b }; },
        },
    },
    selectors: {
        all: s => Object.values(s.businesses),
        get: (s, id: string) => s.businesses[id] ?? null,
        find: (s, ref: string) => findBusiness(s, ref),
        openPerks: (s, id: string) => (s.businesses[id] ? openPerks(s.businesses[id]) : []),
    },
    hooks: [],
    invariants: s => Object.entries(s.businesses).filter(([k, b]) => k !== b.id).map(([k]) => `business ${k} is filed under the wrong id`),
    modelView: s => Object.values(s.businesses).map(b => ({ id: b.id, name: b.name, kind: b.kind, person: b.person, knownBy: b.knownBy })), modelFields: ['id', 'name', 'kind', 'person', 'knownBy'],
    examples: [
        { name: 'a tattoo studio', ops: [op('business.add', { name: 'Inkwell', kind: 'tattoo studio', handle: 'inkwell.ink', person: 'Mara' })], expect: 'ok' },
        { name: 'one of each', setup: [op('business.add', { name: 'Inkwell' })], ops: [op('business.add', { name: 'inkwell' })], expect: 'refused' },
        { name: 'perks are not the story\'s', role: 'model', ops: [op('business.add', { name: 'Inkwell', tiers: [{ at: 3, text: 'a free touch-up', pct: 100 }] })], expect: 'refused' },
        { name: 'the story names the artist', role: 'model', setup: [op('business.add', { name: 'Inkwell' })], ops: [op('business.update', { business: 'Inkwell', person: 'Mara' })], expect: 'ok' },
        { name: 'only the person', role: 'model', setup: [op('business.add', { name: 'Inkwell' })], ops: [op('business.update', { business: 'Inkwell', about: 'Fine-line work' })], expect: 'refused' },
        { name: 'a tattoo, paid', setup: [op('money.account', { name: 'Checking', cents: 50000 }), op('business.add', { name: 'Inkwell' })], ops: [op('business.buy', { business: 'Inkwell', what: 'a small rose', priceCents: 18000, account: 'Checking' })], expect: 'ok' },
        { name: 'who pays', setup: [op('business.add', { name: 'Inkwell' })], ops: [op('business.buy', { business: 'Inkwell', what: 'a small rose', priceCents: 18000 })], expect: 'refused' },
    ],
};

/**
 * 1.1.0: people a business's client sent its way came in (the media module counts them: fans told its name, viewers of
 * a release that tags it). Each is a referral; a perk tier reached unlocks, and the business texts its client, the way
 * a shop would (Continuum Next 0.99.160 simulateBusinesses and textClient).
 */
export const business110: ModuleDef<State> = {
    ...business, version: '1.1.0',
    optional: { ...business.optional, text: '^1.0.0' },
    commands: {
        ...business.commands,
        'business.referred': {
            summary: 'People the client sent came in (count, at): referrals, and any perk tier reached unlocks with a text to the client (the engine).',
            schema: 1, payload: z.strictObject({ business: z.string().min(1), count: z.number().int().min(1).max(10000), at: z.string().regex(STAMP) }), permissions: ['system'],
            plan: (c: Ctx, p: { business: string; count: number; at: string }) => {
                const old = c.state.businesses[p.business];
                if (!old) return no('payload.business', `no business ${p.business}`, 'not_found');
                const b: Business = structuredClone(old);
                const before = b.referrals;
                b.referrals += p.count;
                const proposals: Operation[] = [];
                for (const tier of b.tiers) {
                    if (tier.at > before && tier.at <= b.referrals && !b.perks.some(x => x.at === tier.at)) {
                        b.perks.push({ at: tier.at, text: tier.text, pct: tier.pct, uses: tier.uses ?? 1, unlocked: p.at });
                        const client = b.client ? c.read.select<{ name: string } | null>('actor', 'get', b.client) : null;
                        if (client && c.read.has('text')) proposals.push(op('text.add', { from: b.person ? `${b.person} (${b.name})` : b.name, to: client.name, at: p.at,
                            text: `Hey, ${tier.at} people have booked with me now saying they saw my work on you in your videos. Thank you 🖤 So ${tier.text} is yours, just mention it next time you come in.` }));
                    }
                }
                return { events: [{ type: 'business.changed', data: b }], proposals };
            },
        },
    },
    examples: [...business.examples, { name: 'only the engine counts referrals', setup: [op('business.add', { name: 'Inkwell' })], ops: [op('business.referred', { business: 'x1', count: 1, at: '2026-01-01T09:00:00' })], expect: 'forbidden' }],
    migration: { summary: 'Up from 1.0.0: the same businesses; business.referred is new (the media module counts referrals). Down: the same.', up: (prev: unknown) => structuredClone(prev), down: (cur: unknown) => structuredClone(cur) },
};
