// Gear 1.0.0 (P06.3, legacy gear.define, gear.fit, gear.set, gear.fill, gear.service, gear.use): what a kind of thing
// has and how it wears. A profile (from a pack, the campaign or by hand) names stats such as fuel or an odometer, and
// parts that wear by miles, hours of use, uses or days, each with the symptom it shows when due, what happens when it
// fails, and how it is fixed (at a shop, or by hand with a skill). Fitting a profile on an item gives it readings.
// Days-worn parts and stats that change by themselves (a plant drying out) move with the clock; always-on gear runs up
// hours unless switched off. Whether a worn part fails, and whether a repair by hand goes right, is decided from a
// hash of the situation, so a replay gives the same result. Follows Continuum Next 0.99.160 (src/state/gear.js);
// travel, skills and skilled jobs are other modules' (see the register).
// Gear 1.1.0 (P06.4) adds gear.drive: a trip (the travel module's) burns fuel, runs up the odometer and wears parts
// that count miles.
import { z } from 'zod';
import type { ModuleDef, Operation, PlanCtx, Reader, Refusal } from '@cn2/core';
import { Ref, Text, findPerson, no, op } from './shared.ts';
import { STAMP, addMinutes, diffMinutes } from './when.ts';

const Time = z.string().regex(STAMP);
const UNITS = ['miles', 'hours', 'uses', 'days'] as const;
type Unit = typeof UNITS[number];
const Stat = z.strictObject({
    id: z.string().min(1), name: z.string(), unit: z.string(), max: z.number().optional(), min: z.number(), low: z.number().optional(),
    perDay: z.number().optional(), elsePerDay: z.number().optional(), while: z.strictObject({ stat: z.string(), atLeast: z.number().optional(), below: z.number().optional() }).optional(),
    lowText: z.string().optional(), zeroText: z.string().optional(), ready: z.number().optional(), readyText: z.string().optional(), unitCents: z.number().int().optional(), price: z.string().optional(),
});
type Stat = z.infer<typeof Stat>;
const Fix = z.strictObject({ work: z.string(), hours: z.number(), partsCents: z.number().int(), shopCents: z.number().int(), skill: z.string(), difficulty: z.number(), tools: z.string() });
const Part = z.strictObject({
    id: z.string().min(1), name: z.string(), by: z.enum(UNITS), life: z.number().positive(), warnAt: z.number().optional(), failAt: z.number().optional(), failRate: z.number().optional(),
    symptom: z.string(), failure: z.string(), blocks: z.literal(true).optional(), fix: Fix.optional(),
});
type Part = z.infer<typeof Part>;
const Profile = z.strictObject({
    id: z.string().min(1), name: z.string(), kind: z.string(), stats: z.array(Stat), parts: z.array(Part), economy: z.strictObject({ city: z.number(), highway: z.number() }).optional(),
    fuelStat: z.string(), fuelPrice: z.string(), describe: z.string(), words: z.array(z.string()).optional(), alwaysOn: z.literal(true).optional(),
});
type Profile = z.infer<typeof Profile>;
const Wear = z.strictObject({ used: z.number().min(0), failed: Time.optional(), done: z.strictObject({ at: Time, by: z.string(), result: z.enum(['good', 'botched']) }).optional() });
type Wear = z.infer<typeof Wear>;
const News = z.strictObject({ at: Time, text: z.string() });
/** key: what wear and repair draws are keyed on, made once from the item's name as v1 made item ids (so both engines draw alike). */
const Fit = z.strictObject({ item: z.string(), profile: z.string(), key: z.string(), stats: z.record(z.string(), z.number()), parts: z.record(z.string(), Wear), news: z.array(News).max(20), notes: z.string().optional(), off: z.literal(true).optional() });
type Fit = z.infer<typeof Fit>;
const State = z.strictObject({ defs: z.record(z.string(), Profile), fitted: z.record(z.string(), Fit) });
type State = z.infer<typeof State>;
type Ctx = PlanCtx<State>;

const round = (n: number, d = 1) => Math.round(n * 10 ** d) / 10 ** d;
const fnv = (t: string) => { let h = 2166136261; for (let k = 0; k < t.length; k++) { h ^= t.charCodeAt(k); h = Math.imul(h, 16777619); } return h >>> 0; };
const rnd = (key: string) => fnv(key) / 4294967296;
const clampN = (n: number, min = -Infinity, max = Infinity) => Math.min(max, Math.max(min, n));
const slug = (t: string) => t.toLowerCase().normalize('NFKD').replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-+|-+$/g, '').slice(0, 48) || 'x';
const ANY = ['owner', 'player', 'system', 'model'] as const;
const nowOf = (r: Reader) => r.select<string>('clock', 'at');
const itemName = (r: Reader, id: string) => r.select<{ name: string } | null>('item', 'get', id)?.name ?? id;

// ---------- parts ----------
const wearOf = (def: Part, p: Wear) => p.used / def.life;
function partState(def: Part, p: Wear) {
    const w = wearOf(def, p);
    if (p.failed) return 'failed';
    if (w >= (def.failAt ?? 1.5)) return 'failing';
    if (w >= 1) return 'due';
    if (w >= (def.warnAt ?? 0.85)) return 'soon';
    return 'ok';
}
/** Wear parts that count `unit`; a part past its life may fail (a hash of item, part and amount decides). Changes g. */
function wear(g: Fit, prof: Profile, name: string, unit: Unit, amount: number, why: string, now: string) {
    if (!(amount > 0)) return;
    const news: string[] = [];
    for (const def of prof.parts) {
        if (def.by !== unit) continue;
        const p = (g.parts[def.id] ??= { used: 0 });
        const before = partState(def, p);
        p.used = round(p.used + amount, 2);
        const after = partState(def, p);
        if (!p.failed && def.failure && wearOf(def, p) > 1) {
            const over = wearOf(def, p) - 1;
            const chance = Math.min(0.9, over * (def.failRate ?? 0.6) * (amount / (def.life * 0.05)));
            if (rnd(`${g.key}|${def.id}|${p.used}|${why}`) < chance) { p.failed = now; news.push(`${name}: ${def.failure}`); continue; }
        }
        if (before !== after && def.symptom && after === 'due') news.push(`${name}: ${def.symptom}`);
        if (before !== after && after === 'failing') news.push(`${name}: ${def.name.toLowerCase()} getting worse (${def.symptom || 'badly worn'})`);
    }
    g.news.push(...news.map(text => ({ at: now, text })));
    if (g.news.length > 20) g.news.splice(0, g.news.length - 20);
}
/** Stats that change by themselves, in steps of at most six hours. Changes g. */
function drift(g: Fit, prof: Profile, name: string, days: number, now: string) {
    const moving = prof.stats.filter(st => st.perDay !== undefined || st.elsePerDay !== undefined);
    if (!moving.length) return;
    const v = g.stats;
    const zeroBefore = moving.filter(st => st.zeroText && (v[st.id] ?? 0) <= st.min).map(st => st.id);
    for (let left = days; left > 1e-9; left -= 0.25) {
        const step = Math.min(0.25, left);
        const next: Record<string, number> = {};
        for (const st of moving) {
            const w = st.while, x = w ? v[w.stat] ?? 0 : 0;
            const holds = !w || ((w.atLeast === undefined || x >= w.atLeast) && (w.below === undefined || x < w.below));
            const rate = holds ? st.perDay ?? 0 : st.elsePerDay ?? 0;
            next[st.id] = Math.min(st.max ?? Infinity, Math.max(st.min, (v[st.id] ?? 0) + rate * step));
        }
        for (const [k, x] of Object.entries(next)) v[k] = round(x, 2);
    }
    for (const st of moving) if (st.zeroText && !zeroBefore.includes(st.id) && v[st.id]! <= st.min) g.news.push({ at: now, text: `${name}: ${st.zeroText}` });
    if (g.news.length > 20) g.news.splice(0, g.news.length - 20);
}
const ages = (p: Profile) => !!p.alwaysOn || p.parts.some(x => x.by === 'days') || p.stats.some(st => st.perDay !== undefined || st.elsePerDay !== undefined);

// ---------- skills (the campaign's 0–100 skill meters) ----------
const SKILL_WORDS: Record<string, string> = { camerawork: 'film', 'camera-work': 'film', 'camera-operation': 'film', cinematography: 'film', videography: 'film', filming: 'film', 'video-production': 'film', photo: 'photography', 'video-editing': 'editing', 'cooking-and-baking': 'cooking', cook: 'cooking' };
const bare = (name: string) => name.replace(/^skill[-: ]+/i, '');
const skillMeter = (name: string) => { const k = slug(bare(name)); return `skill-${SKILL_WORDS[k] ?? k}`; };
const skillLevel = (r: Reader, who: string, name: string) => (r.has('meter') ? r.select<number | null>('meter', 'value', who, skillMeter(name)) ?? 0 : 0);
/** Practice: about 2 points an hour for a beginner, a fraction of that near the top; the meter is made when first needed. */
function practice(r: Reader, who: string, name: string, hours: number): Operation[] {
    if (!r.has('meter')) return [];
    const id = skillMeter(name);
    const out: Operation[] = [];
    if (!r.select<unknown>('meter', 'def', id)) out.push(op('meter.define', { id, name: `Skill: ${bare(name).toLowerCase()}`.slice(0, 60), min: 0, max: 100, hidden: true }));
    const v = skillLevel(r, who, name);
    out.push(op('meter.set', { meter: id, owner: who, value: round(Math.min(100, v + hours * 2 * (1 - v / 100) ** 1.6), 2) }));
    return out;
}

// ---------- paying ----------
/** An account by id or name, else the first account of the person named. */
function payFrom(r: Reader, ref: string): { id: string } | { refuse: Refusal } {
    if (!r.has('money')) return no('payload.payFrom', 'paying needs the money module');
    const f = r.select<{ id: string } | { refuse: Refusal }>('money', 'find', ref, 'payload.payFrom');
    if ('id' in f || f.refuse.code === 'ambiguous') return f;
    const who = findPerson(r, ref, 'payload.payFrom');
    const own = 'id' in who ? r.select<Array<{ id: string; owner: string | null }>>('money', 'accounts').find(a => a.owner === who.id) : undefined;
    return own ? { id: own.id } : no('payload.payFrom', `no account called ${ref}`, 'not_found');
}
const charge = (account: string, cents: number, memo: string) => op('money.pay', { account, cents: -Math.round(cents), memo: memo.slice(0, 200) });
const priceOf = (r: Reader, name: string) => (r.has('prices') ? r.select<Array<{ item: string; cents: number }>>('prices', 'all').find(x => x.item.toLowerCase() === name.toLowerCase())?.cents ?? null : null);

// ---------- input ----------
const N = z.number();
const StatIn = z.strictObject({
    id: Text(32).min(1), name: Text(60).optional(), unit: Text(20).optional(), max: N.optional(), min: N.optional(), low: N.optional(), perDay: N.optional(), elsePerDay: N.optional(),
    while: z.strictObject({ stat: Text(32).min(1), atLeast: N.optional(), below: N.optional() }).optional(), lowText: Text(120).optional(), zeroText: Text(120).optional(),
    ready: N.optional(), readyText: Text(120).optional(), unitCents: N.optional(), price: Text(60).optional(),
});
const PartIn = z.strictObject({
    id: Text(40).min(1), name: Text(80).optional(), by: z.enum(UNITS), life: N, warnAt: N.optional(), failAt: N.optional(), failRate: N.optional(), symptom: Text(200).optional(), failure: Text(200).optional(), blocks: z.boolean().optional(),
    fix: z.strictObject({ work: Text(80).optional(), hours: N.optional(), partsCents: N.optional(), shopCents: N.optional(), skill: Text(40).optional(), difficulty: N.optional(), tools: Text(160).optional() }).optional(),
});
type StatIn = z.infer<typeof StatIn>;
type PartIn = z.infer<typeof PartIn>;
const statOf = (x: StatIn): Stat => ({
    id: x.id, name: x.name ?? x.id, unit: x.unit ?? '', ...(x.max !== undefined ? { max: x.max } : {}), min: x.min ?? 0, ...(x.low !== undefined ? { low: x.low } : {}),
    ...(x.perDay !== undefined ? { perDay: x.perDay } : {}), ...(x.elsePerDay !== undefined ? { elsePerDay: x.elsePerDay } : {}),
    ...(x.while ? { while: { stat: x.while.stat, ...(x.while.atLeast !== undefined ? { atLeast: x.while.atLeast } : {}), ...(x.while.below !== undefined ? { below: x.while.below } : {}) } } : {}),
    ...(x.lowText ? { lowText: x.lowText } : {}), ...(x.zeroText ? { zeroText: x.zeroText } : {}),
    ...(x.ready !== undefined ? { ready: x.ready, readyText: x.readyText || 'ready' } : {}), ...(x.unitCents !== undefined ? { unitCents: Math.round(x.unitCents) } : {}), ...(x.price ? { price: x.price } : {}),
});
const partOf = (p: PartIn): Part => {
    const name = p.name ?? p.id;
    return {
        id: p.id, name, by: p.by, life: Math.max(0.01, p.life), ...(p.warnAt !== undefined ? { warnAt: p.warnAt } : {}), ...(p.failAt !== undefined ? { failAt: p.failAt } : {}), ...(p.failRate !== undefined ? { failRate: p.failRate } : {}),
        symptom: p.symptom ?? '', failure: p.failure ?? '', ...(p.blocks ? { blocks: true as const } : {}),
        ...(p.fix ? { fix: { work: p.fix.work || `replace ${name}`, hours: p.fix.hours ?? 1, partsCents: Math.round(p.fix.partsCents ?? 0), shopCents: Math.round(p.fix.shopCents ?? 0), skill: p.fix.skill ?? '', difficulty: p.fix.difficulty ?? 30, tools: p.fix.tools ?? '' } } : {}),
    };
};
function fitOf(c: Ctx, ref: string): { g: Fit; prof: Profile; name: string } | { refuse: Refusal } {
    const f = c.read.select<{ id: string } | { refuse: Refusal }>('item', 'find', ref, 'payload.item');
    if ('refuse' in f) return f;
    const g = c.state.fitted[f.id];
    const name = itemName(c.read, f.id);
    if (!g) return no('payload.item', `${name} has no gear profile`);
    const prof = c.state.defs[g.profile];
    if (!prof) return no('payload.item', `${name}'s gear profile ${g.profile} is gone`);
    return { g: structuredClone(g), prof, name };
}
const findPart = (prof: Profile, ref: string, work = false) => prof.parts.find(p => p.id === ref || p.name.toLowerCase() === ref.toLowerCase() || (work && p.fix?.work.toLowerCase() === ref.toLowerCase()));
const fitted = (g: Fit) => ({ type: 'gear.changed', data: g });

export const gear: ModuleDef<State> = {
    id: 'gear', version: '1.0.0', engine: '^1.0.0',
    summary: 'What a kind of thing has and how it wears: stats such as fuel, parts that wear by miles, hours, uses or days, failures, fuelling up and repairs.',
    requires: { clock: '^2.0.0', item: '^2.0.0', actor: '^1.0.0' }, optional: { money: '^1.0.0', prices: '^1.0.0', meter: '^1.0.0' },
    state: State, initial: { defs: {}, fitted: {} },
    commands: {
        'gear.define': {
            summary: 'A gear profile: id, name, kind, stats (fuel, odometer, a plant\'s water, with daily drift), parts that wear (by miles, hours, uses or days; life, symptom, failure, whether a failure stops it, the fix), fuel economy, fuel stat and price, words, always on.',
            schema: 1,
            payload: z.strictObject({
                id: Text(48).min(1), name: Text(80).optional(), kind: Text(40).optional(), stats: z.array(StatIn).max(12).optional(), parts: z.array(PartIn).max(30).optional(),
                economy: z.strictObject({ city: N, highway: N.optional() }).optional(), fuelStat: Text(32).optional(), fuelPrice: Text(60).optional(), describe: Text(300).optional(),
                words: z.array(Text(40)).max(40).optional(), alwaysOn: z.boolean().optional(),
            }),
            permissions: ['owner', 'player', 'system'],
            plan: (c: Ctx, p: { id: string; name?: string; kind?: string; stats?: StatIn[]; parts?: PartIn[]; economy?: { city: number; highway?: number }; fuelStat?: string; fuelPrice?: string; describe?: string; words?: string[]; alwaysOn?: boolean }) => {
                const stats = (p.stats ?? []).map(statOf);
                const words = (p.words ?? []).filter(Boolean);
                const d: Profile = {
                    id: p.id, name: p.name ?? p.id, kind: p.kind ?? '', stats, parts: (p.parts ?? []).map(partOf),
                    ...(p.economy ? { economy: { city: Math.max(1, p.economy.city), highway: Math.max(1, p.economy.highway ?? p.economy.city) } } : {}),
                    fuelStat: p.fuelStat ?? (stats.some(x => x.id === 'fuel') ? 'fuel' : ''), fuelPrice: p.fuelPrice ?? '', describe: p.describe ?? '',
                    ...(words.length ? { words } : {}), ...(p.alwaysOn ? { alwaysOn: true as const } : {}),
                };
                return { events: [{ type: 'gear.defined', data: d }] };
            },
        },
        'gear.fit': {
            summary: 'Put a gear profile on an item, with its current readings (stats: full if not said) and parts\' wear (new if not said); notes.',
            schema: 1, payload: z.strictObject({ item: Ref, profile: Ref, stats: z.record(z.string(), N).optional(), parts: z.record(z.string(), N).optional(), notes: Text(300).optional() }),
            permissions: ['owner', 'player', 'system'],
            plan: (c: Ctx, p: { item: string; profile: string; stats?: Record<string, number>; parts?: Record<string, number>; notes?: string }) => {
                const f = c.read.select<{ id: string } | { refuse: Refusal }>('item', 'find', p.item, 'payload.item');
                if ('refuse' in f) return f;
                const prof = c.state.defs[p.profile];
                if (!prof) return no('payload.profile', `no gear profile ${p.profile}`, 'not_found');
                const odd = [...Object.keys(p.stats ?? {}).filter(k => !prof.stats.some(x => x.id === k)), ...Object.keys(p.parts ?? {}).filter(k => !prof.parts.some(x => x.id === k))];
                if (odd.length) return no('payload', `${prof.name} has no ${odd.join(', ')}`);
                const stats: Fit['stats'] = {};
                for (const st of prof.stats) stats[st.id] = p.stats?.[st.id] ?? st.max ?? st.min;
                const parts: Fit['parts'] = {};
                for (const x of prof.parts) parts[x.id] = { used: Math.max(0, p.parts?.[x.id] ?? 0) };
                const old = c.state.fitted[f.id];
                let key = old?.key;
                if (!key) { const taken = new Set(Object.values(c.state.fitted).map(g => g.key)); const base = slug(itemName(c.read, f.id)); key = base; for (let i = 2; taken.has(key); i++) key = `${base}-${i}`; }
                return { events: [fitted({ item: f.id, profile: prof.id, key, stats, parts, news: [], ...(p.notes ? { notes: p.notes } : {}) })] };
            },
        },
        'gear.update': {
            summary: 'Readings by hand or from the story: stats (or stat and value), a part\'s wear (used) or failure (failed: true, or false when it works again), notes, on (false: switched off).',
            schema: 1,
            payload: z.strictObject({ item: Ref, stats: z.record(z.string(), N).optional(), stat: Text(32).min(1).optional(), value: N.optional(), part: Text(80).min(1).optional(), used: N.optional(), failed: z.boolean().optional(), notes: Text(300).optional(), on: z.boolean().optional() }),
            permissions: [...ANY],
            plan: (c: Ctx, p: { item: string; stats?: Record<string, number>; stat?: string; value?: number; part?: string; used?: number; failed?: boolean; notes?: string; on?: boolean }) => {
                const f = fitOf(c, p.item);
                if ('refuse' in f) return f;
                const { g, prof } = f;
                if (p.stat !== undefined && p.value === undefined) return no('payload.value', 'value must be a number', 'invalid');
                const stats = { ...p.stats, ...(p.stat !== undefined ? { [p.stat]: p.value! } : {}) };
                for (const [k, v] of Object.entries(stats)) {
                    const st = prof.stats.find(x => x.id === k);
                    if (!st) return no('payload.stats', `unknown stat ${k}`, 'not_found');
                    g.stats[k] = clampN(v, st.min, st.max ?? Infinity);
                }
                if (p.part !== undefined) {
                    const def = findPart(prof, p.part);
                    if (!def) return no('payload.part', `unknown part ${p.part}`, 'not_found');
                    const w = (g.parts[def.id] ??= { used: 0 });
                    if (p.used !== undefined) w.used = Math.max(0, p.used);
                    if (p.failed === false) delete w.failed; else if (p.failed) w.failed = nowOf(c.read);
                }
                if (p.notes !== undefined) g.notes = p.notes;
                if (p.on === false) g.off = true; else if (p.on === true) delete g.off;
                return { events: [fitted(g)] };
            },
        },
        'gear.fill': {
            summary: 'Fuel up or top off (a stat, the fuel if not said): an amount, or to full; paid from an account or a person\'s (payFrom), at cents a unit or the price list\'s.',
            schema: 1, payload: z.strictObject({ item: Ref, stat: Text(32).min(1).optional(), amount: N.optional(), cents: N.optional(), payFrom: Ref.optional() }), permissions: [...ANY],
            plan: (c: Ctx, p: { item: string; stat?: string; amount?: number; cents?: number; payFrom?: string }) => {
                const f = fitOf(c, p.item);
                if ('refuse' in f) return f;
                const { g, prof, name } = f;
                const stat = prof.stats.find(x => x.id === (p.stat ?? prof.fuelStat));
                if (!stat) return no('payload.stat', `${name} has nothing to fill`);
                const cur = g.stats[stat.id] ?? 0, max = stat.max ?? Infinity;
                const amount = p.amount !== undefined ? Math.min(Math.max(0, p.amount), max - cur) : max - cur;
                if (!(amount > 0)) return no('payload.amount', `${name} is already full`);
                g.stats[stat.id] = round(cur + amount, 2);
                const fuel = stat.id === prof.fuelStat;
                const per = p.cents !== undefined ? Math.round(p.cents) : fuel ? priceOf(c.read, prof.fuelPrice || 'Gas') ?? stat.unitCents ?? null : stat.price ? priceOf(c.read, stat.price) ?? stat.unitCents ?? null : stat.unitCents ?? null;
                const proposals: Operation[] = [];
                if (p.payFrom && per) {
                    const a = payFrom(c.read, p.payFrom);
                    if ('refuse' in a) return a;
                    proposals.push(charge(a.id, amount * per, `${fuel ? prof.fuelPrice || 'Fuel' : stat.name}: ${round(amount, 1)} ${stat.unit} for ${name}`));
                }
                return { events: [fitted(g)], proposals };
            },
        },
        'gear.service': {
            summary: 'A part fixed (by id, name or the work), at a shop (if not said) or by a person: a person\'s skill against the job decides how it goes unless the outcome is said, and the work is practice; parts or the shop paid from payFrom.',
            schema: 1, payload: z.strictObject({ item: Ref, part: Text(80).min(1), by: Text(120).optional(), payFrom: Ref.optional(), outcome: z.enum(['good', 'botched']).optional() }), permissions: [...ANY],
            plan: (c: Ctx, p: { item: string; part: string; by?: string; payFrom?: string; outcome?: 'good' | 'botched' }) => {
                const f = fitOf(c, p.item);
                if ('refuse' in f) return f;
                const { g, prof, name } = f;
                const def = findPart(prof, p.part, true);
                if (!def) return no('payload.part', `unknown part ${p.part} (one of: ${prof.parts.map(x => x.id).join(', ')})`, 'not_found');
                const shop = !p.by || /shop|mechanic|garage/i.test(p.by);
                const now = nowOf(c.read);
                const proposals: Operation[] = [];
                let result: 'good' | 'botched' = 'good';
                let by = 'shop';
                if (!shop) {
                    const w = findPerson(c.read, p.by!, 'payload.by');
                    if ('refuse' in w) return w;
                    const person = c.read.select<{ name: string }>('actor', 'get', w.id).name;
                    by = person;
                    const skill = def.fix?.skill;
                    const level = skill ? skillLevel(c.read, w.id, skill) : 50;
                    const odds = Math.min(0.97, Math.max(0.15, 0.6 + (level - (def.fix?.difficulty ?? 30)) / 80));
                    result = p.outcome ?? (rnd(`${g.key}|${def.id}|${now}|${slug(person)}`) < odds ? 'good' : 'botched');
                    if (skill) proposals.push(...practice(c.read, w.id, skill, def.fix?.hours ?? 1));
                }
                const cost = shop ? def.fix?.shopCents ?? 0 : def.fix?.partsCents ?? 0;
                if (p.payFrom && cost) {
                    const a = payFrom(c.read, p.payFrom);
                    if ('refuse' in a) return a;
                    proposals.push(charge(a.id, cost, `${def.fix?.work ?? def.name}${shop ? ' (shop)' : ' (parts)'}: ${name}`));
                }
                const w = (g.parts[def.id] ??= { used: 0 });
                delete w.failed;
                w.used = result === 'good' ? 0 : round(def.life * 0.9, 2);
                w.done = { at: now, by, result };
                g.news.push({ at: now, text: `${name}: ${def.fix?.work ?? def.name} ${shop ? 'done at a shop' : `done by ${by}`}${result === 'botched' ? ', but not quite right (it will need another look soon)' : ''}` });
                if (g.news.length > 20) g.news.splice(0, g.news.length - 20);
                return { events: [fitted(g)], proposals };
            },
        },
        'gear.use': {
            summary: 'Use that wears parts without travel: hours (up to 48), uses (up to 100).',
            schema: 1, payload: z.strictObject({ item: Ref, hours: N.optional(), uses: N.optional() }), permissions: [...ANY],
            plan: (c: Ctx, p: { item: string; hours?: number; uses?: number }) => {
                const f = fitOf(c, p.item);
                if ('refuse' in f) return f;
                const { g, prof, name } = f;
                const now = nowOf(c.read);
                if (p.hours) wear(g, prof, name, 'hours', clampN(p.hours, 0, 48), `${now}|h`, now);
                if (p.uses) wear(g, prof, name, 'uses', clampN(p.uses, 0, 100), `${now}|u`, now);
                return { events: [fitted(g)] };
            },
        },
        'gear.pass': {
            summary: 'Time passes for gear: parts that wear by days age, stats drift, always-on gear runs up hours (the engine, when the clock moves).',
            schema: 1, payload: z.strictObject({ from: Time, to: Time }), permissions: ['system'],
            plan: (c: Ctx, p: { from: string; to: string }) => {
                const days = diffMinutes(p.from, p.to) / 1440;
                if (!(days > 0)) return {};
                const now = nowOf(c.read);
                const events: Array<{ type: string; data: unknown }> = [];
                for (const old of Object.values(c.state.fitted)) {
                    const prof = c.state.defs[old.profile];
                    if (!prof || !ages(prof)) continue;
                    const g = structuredClone(old), name = itemName(c.read, g.item);
                    wear(g, prof, name, 'days', days, p.to, now);
                    drift(g, prof, name, days, now);
                    if (prof.alwaysOn && !g.off) wear(g, prof, name, 'hours', days * 24, `${p.to}|on`, now);
                    events.push(fitted(g));
                }
                return { events };
            },
        },
        'gear.drop': {
            summary: 'An item that is gone takes its gear readings with it (the engine, when an item is removed).',
            schema: 1, payload: z.strictObject({ item: z.string().min(1) }), permissions: ['system'],
            plan: (c: Ctx, p: { item: string }) => (c.state.fitted[p.item] ? { events: [{ type: 'gear.removed', data: { item: p.item } }] } : {}),
        },
    },
    events: {
        'gear.defined': { summary: 'A gear profile was defined (anew).', data: Profile, reduce: (s, d: Profile) => ({ ...s, defs: { ...s.defs, [d.id]: d } }) },
        'gear.changed': { summary: 'An item\'s gear readings, wear or news changed.', data: Fit, reduce: (s, d: Fit) => ({ ...s, fitted: { ...s.fitted, [d.item]: d } }) },
        'gear.removed': {
            summary: 'An item with gear is gone, and its readings with it.', data: z.strictObject({ item: z.string() }),
            reduce: (s, d: { item: string }) => { const f = { ...s.fitted }; delete f[d.item]; return { ...s, fitted: f }; },
        },
    },
    selectors: {
        state: s => s,
        defs: s => Object.values(s.defs),
        def: (s, id: string) => s.defs[id] ?? null,
        fitted: s => Object.values(s.fitted),
        of: (s, item: string) => s.fitted[item] ?? null,
        /** Parts and their state (ok, soon, due, failing, failed) for an item. */
        parts: (s, item: string) => { const g = s.fitted[item], prof = g && s.defs[g.profile]; return prof ? prof.parts.map(d => ({ id: d.id, name: d.name, state: partState(d, g.parts[d.id] ?? { used: 0 }) })) : []; },
    },
    hooks: [
        { on: 'item.removed', summary: 'Gear goes with its item.', react: (c, d: { id: string }) => (c.read.select<Fit | null>('gear', 'of', d.id) ? [op('gear.drop', { item: d.id })] : []) },
        {
            on: 'clock.advanced', summary: 'Gear ages with the clock.',
            react: (c, d: { minutes: number }) => { const s = c.read.select<State>('gear', 'state'), to = nowOf(c.read); return d.minutes > 0 && Object.values(s.fitted).length ? [op('gear.pass', { from: addMinutes(to, -d.minutes), to })] : []; },
        },
        {
            on: 'clock.set', summary: 'Gear ages with the clock.',
            react: (c, d: { minute: number; from: number }) => (d.minute > d.from && Object.values(c.read.select<State>('gear', 'state').fitted).length ? [op('gear.pass', { from: addMinutes(c.read.select<string>('clock', 'start'), d.from), to: nowOf(c.read) })] : []),
        },
    ],
    invariants: (s, read) => [
        ...Object.entries(s.defs).filter(([k, d]) => k !== d.id).map(([k]) => `gear profile ${k} is filed under the wrong id`),
        ...Object.keys(s.fitted).filter(k => !read.select<boolean>('item', 'exists', k)).map(k => `gear readings on ${k}, which is gone`),
        ...Object.entries(s.fitted).filter(([k, g]) => k !== g.item).map(([k]) => `gear on ${k} is filed under the wrong item`),
        ...Object.values(s.fitted).filter(g => !s.defs[g.profile]).map(g => `gear on ${g.item} has an unknown profile ${g.profile}`),
    ],
    modelView: s => Object.values(s.fitted).map(g => ({ item: g.item, profile: g.profile, stats: g.stats, news: g.news.slice(-3).map(n => n.text) })), modelFields: ['item', 'profile', 'stats', 'news'],
    examples: [
        { name: 'a car', ops: [op('gear.define', { id: 'car', name: 'Car', stats: [{ id: 'fuel', unit: 'gal', max: 12 }], parts: [{ id: 'brakes', by: 'miles', life: 30000 }], economy: { city: 25 } })], expect: 'ok' },
        { name: 'wear counts something', ops: [op('gear.define', { id: 'car', parts: [{ id: 'brakes', by: 'years', life: 3 }] })], expect: 'invalid' },
        { name: 'the story cannot make gear', role: 'model', ops: [op('gear.define', { id: 'car' })], expect: 'forbidden' },
        { name: 'fitted to the hatchback', setup: [op('gear.define', { id: 'car', stats: [{ id: 'fuel', max: 12 }] }), op('item.create', { name: 'Hatchback' }, 2)], ops: [op('gear.fit', { item: 'Hatchback', profile: 'car', stats: { fuel: 3 } })], expect: 'ok' },
        { name: 'no such profile', setup: [op('item.create', { name: 'Hatchback' }, 2)], ops: [op('gear.fit', { item: 'Hatchback', profile: 'car' })], expect: 'not_found' },
        { name: 'running low', setup: [op('gear.define', { id: 'car', stats: [{ id: 'fuel', max: 12 }] }), op('item.create', { name: 'Hatchback' }, 2), op('gear.fit', { item: 'Hatchback', profile: 'car' })], ops: [op('gear.update', { item: 'Hatchback', stat: 'fuel', value: 2 })], expect: 'ok' },
        { name: 'topped off', setup: [op('gear.define', { id: 'car', stats: [{ id: 'fuel', max: 12 }] }), op('item.create', { name: 'Hatchback' }, 2), op('gear.fit', { item: 'Hatchback', profile: 'car', stats: { fuel: 3 } })], ops: [op('gear.fill', { item: 'Hatchback' })], expect: 'ok' },
        { name: 'already full', setup: [op('gear.define', { id: 'car', stats: [{ id: 'fuel', max: 12 }] }), op('item.create', { name: 'Hatchback' }, 2), op('gear.fit', { item: 'Hatchback', profile: 'car' })], ops: [op('gear.fill', { item: 'Hatchback' })], expect: 'refused' },
        { name: 'new brakes at the garage', setup: [op('gear.define', { id: 'car', parts: [{ id: 'brakes', by: 'miles', life: 30000 }] }), op('item.create', { name: 'Hatchback' }, 2), op('gear.fit', { item: 'Hatchback', profile: 'car', parts: { brakes: 31000 } })], ops: [op('gear.service', { item: 'Hatchback', part: 'brakes', by: 'garage' })], expect: 'ok' },
        { name: 'an hour on the sander', setup: [op('gear.define', { id: 'sander', parts: [{ id: 'pad', by: 'hours', life: 20 }] }), op('item.create', { name: 'Sander' }, 2), op('gear.fit', { item: 'Sander', profile: 'sander' })], ops: [op('gear.use', { item: 'Sander', hours: 1 })], expect: 'ok' },
        { name: 'the hatchback is scrapped', setup: [op('gear.define', { id: 'car' }), op('item.create', { name: 'Hatchback' }, 2), op('gear.fit', { item: 'Hatchback', profile: 'car' })], ops: [op('item.remove', { item: 'Hatchback' })], expect: 'ok' },
        { name: 'only the engine drops gear', ops: [op('gear.drop', { item: 'x1' })], expect: 'forbidden' },
        { name: 'only the engine ages gear', ops: [op('gear.pass', { from: '2026-01-01T09:00:00', to: '2026-01-02T09:00:00' })], expect: 'forbidden' },
    ],
};

/** 1.1.0: a trip (travel's) burns fuel, runs up the odometer and wears parts by miles. */
export const gear110: ModuleDef<State> = {
    ...gear, version: '1.1.0',
    summary: `${gear.summary} Trips wear parts by miles.`,
    commands: {
        ...gear.commands,
        'gear.drive': {
            summary: 'A trip in a vehicle: miles driven, fuel used (refused when there is not enough), the odometer run up and parts that count miles worn; why: what the failure draws are keyed on (the travel module, as role system).',
            schema: 1, payload: z.strictObject({ item: z.string().min(1), miles: N.min(0).max(3000), fuel: N.min(0).optional(), why: z.string().min(1).max(200) }), permissions: ['system'],
            plan: (c: Ctx, p: { item: string; miles: number; fuel?: number; why: string }) => {
                const f = fitOf(c, p.item);
                if ('refuse' in f) return f;
                const { g, prof, name } = f;
                const fs = prof.fuelStat;
                if (fs && p.fuel && p.fuel > (g.stats[fs] ?? 0)) return no('payload.fuel', `${name} has ${round(g.stats[fs] ?? 0, 1)} gal, not enough for ${p.miles} mi (needs about ${p.fuel})`);
                if (fs && p.fuel != null) g.stats[fs] = round((g.stats[fs] ?? 0) - p.fuel, 2);
                if ('odometer' in g.stats) g.stats['odometer'] = Math.round(g.stats['odometer']! + p.miles);
                wear(g, prof, name, 'miles', p.miles, p.why, nowOf(c.read));
                return { events: [fitted(g)] };
            },
        },
    },
    examples: [
        ...gear.examples,
        { name: 'only a trip drives gear', ops: [op('gear.drive', { item: 'x1', miles: 3, why: 'x' })], expect: 'forbidden' },
    ],
    migration: { summary: 'Up from 1.0.0: the same profiles and readings; gear.drive is new. Down: the same.', up: (prev: unknown) => structuredClone(prev), down: (cur: unknown) => structuredClone(cur) },
};
