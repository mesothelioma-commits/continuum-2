// Substance 1.0.0 (P06.2, legacy substance.define, substance.use, substance.stock, substance.set, substance.config,
// substance.profile): alcohol, cannabis and the like. A substance (defined by a pack, the campaign or by hand) has
// forms to take it in (a beer, a shot, an edible), each an amount that comes on at once or over its onset, and effects
// on other meters; the body clears it at a steady rate or by half-life, in five-minute steps as time passes. Bands say
// how it feels, after tolerance; a high enough peak leaves an after-effect (a hangover); regular use builds tolerance,
// which fades. With supply tracked, a use draws on the nearest stash (on them, where they are, or on someone with
// them), and stocking up adds the bottle or bag as a thing. Follows Continuum Next 0.99.160 (src/state/substances.js),
// except that levels are this module's (v1 also made each a meter), and numbers must be numbers.
import { z } from 'zod';
import type { ModuleDef, Operation, PlanCtx, Reader } from '@cn2/core';
import { Ref, Text, findPerson, no, op } from './shared.ts';
import { STAMP, addMinutes, diffMinutes, stamp } from './when.ts';

const STEP = 5;
const TOL_DELAY = 6 * 60;
const ID = /^[a-z0-9][a-z0-9-]{0,47}$/;
const r2 = (v: number) => Math.round(v * 100) / 100;

const Band = z.strictObject({ atLeast: z.number(), text: z.string().max(300) });
const Form = z.strictObject({ id: z.string().regex(ID), name: z.string().max(60), amount: z.number(), onsetMin: z.number(), effects: z.record(z.string(), z.number()).optional() });
type Form = z.infer<typeof Form>;
const Def = z.strictObject({
    id: z.string().regex(ID), name: z.string().max(60), unit: z.string().max(20), max: z.number(), describe: z.string().max(300), clearPerHour: z.number().optional(), halfLifeMin: z.number().optional(),
    bands: z.array(Band), forms: z.record(z.string(), Form), after: z.array(z.strictObject({ peakAtLeast: z.number(), hours: z.number(), text: z.string() })),
    tolerance: z.strictObject({ perUse: z.number(), max: z.number(), fadeDays: z.number(), text: z.string().optional() }).nullable(),
    mixes: z.array(z.strictObject({ with: z.string(), text: z.string() })), stashes: z.record(z.string(), z.strictObject({ id: z.string(), name: z.string(), holds: z.number(), forms: z.array(z.string()), cents: z.number().optional() })),
    cravings: z.array(z.strictObject({ afterHours: z.number(), text: z.string() })), dependentAt: z.number().optional(),
});
type Def = z.infer<typeof Def>;
const Pending = z.strictObject({ amount: z.number(), at: z.string().regex(STAMP), onsetMin: z.number(), done: z.number(), form: z.string() });
const Intake = z.strictObject({
    pending: z.array(Pending), tol: z.number(), peak: z.number(), lastUse: z.string().regex(STAMP).optional(), tolNext: z.array(z.strictObject({ gain: z.number(), at: z.string().regex(STAMP) })).optional(),
    after: z.strictObject({ text: z.string(), until: z.string().regex(STAMP), from: z.string().regex(STAMP) }).optional(),
});
type Intake = z.infer<typeof Intake>;
const Stash = z.strictObject({ substance: z.string(), stash: z.string(), left: z.number() });
type Stash = z.infer<typeof Stash>;
const Config = z.strictObject({ afterScale: z.number().min(0).max(3).optional(), supply: z.boolean().optional(), cravings: z.boolean().optional() });
type Config = z.infer<typeof Config>;
const State = z.strictObject({
    defs: z.record(z.string(), Def), levels: z.record(z.string(), z.record(z.string(), z.number())), intake: z.record(z.string(), z.record(z.string(), Intake)),
    config: Config, profiles: z.record(z.string(), z.record(z.string(), z.string())), stashes: z.record(z.string(), Stash),
    waiting: z.array(z.strictObject({ name: z.string(), substance: z.string(), stash: z.string(), holds: z.number() })),
});
type State = z.infer<typeof State>;
type Ctx = PlanCtx<State>;
type Holder = { kind: string; id: string } | null;
type Item = { id: string; name: string; holder: Holder };
type Levels = State['levels'];
type Intakes = State['intake'];

const nowOf = (read: Reader) => read.select<string>('clock', 'at');
const fresh = (): Intake => ({ pending: [], tol: 0, peak: 0 });
/** A substance by id or name. */
const subOf = (s: State, ref: string) => s.defs[ref] ?? Object.values(s.defs).find(d => d.name.toLowerCase() === ref.trim().toLowerCase()) ?? null;
const formOf = (d: Def, ref: string) => d.forms[ref] ?? Object.values(d.forms).find(f => f.name.toLowerCase() === ref.trim().toLowerCase()) ?? null;
function resolveUse(s: State, p: { substance?: string; form?: string }): { sub: Def; form: Form } | { refuse: never } {
    if (p.substance !== undefined) {
        const sub = subOf(s, p.substance);
        if (!sub) return no('payload.substance', `unknown substance "${p.substance}" (one of: ${Object.keys(s.defs).join(', ') || 'none'})`, 'not_found') as never;
        if (p.form === undefined) return { sub, form: Object.values(sub.forms)[0]! };
        const form = formOf(sub, p.form);
        return form ? { sub, form } : no('payload.form', `${sub.name} has no form "${p.form}" (one of: ${Object.keys(sub.forms).join(', ')})`, 'not_found') as never;
    }
    if (p.form === undefined) return no('payload', 'give substance or form', 'invalid') as never;
    for (const sub of Object.values(s.defs)) { const form = formOf(sub, p.form); if (form) return { sub, form }; }
    return no('payload.form', `unknown form "${p.form}" (forms: ${Object.values(s.defs).flatMap(x => Object.keys(x.forms)).join(', ') || 'none'})`, 'not_found') as never;
}
/** A level rises: within its max, and the peak follows; anything in them ends an after-effect. */
function raise(levels: Levels, who: string, sub: Def, r: Intake, amount: number) {
    const v = Math.min(sub.max, (levels[who]?.[sub.id] ?? 0) + amount);
    levels[who] = { ...levels[who], [sub.id]: r2(v) };
    if (v > r.peak) r.peak = r2(v);
    if (v > 0) delete r.after;
}
/** Time passes: doses come on, the body clears them, after-effects start and end, tolerance fades. */
function pass(s: State, from: string, to: string): { levels: Levels; intake: Intakes } {
    const mins = diffMinutes(from, to);
    const levels: Levels = Object.fromEntries(Object.entries(s.levels).map(([k, v]) => [k, { ...v }]));
    const intake: Intakes = Object.fromEntries(Object.entries(s.intake).map(([k, v]) => [k, Object.fromEntries(Object.entries(v).map(([q, r]) => [q, structuredClone(r)]))]));
    for (const [who, all] of Object.entries(intake)) for (const [sid, r] of Object.entries(all)) {
        const sub = s.defs[sid];
        if (!sub) continue;
        const m = (levels[who] ??= {});
        if ((m[sid] ?? 0) > r.peak) r.peak = r2(m[sid]!);
        const floor = sub.clearPerHour ? 0.005 : Math.min(0.1, (sub.bands[0]?.atLeast ?? 0.2) / 2);
        let t = from;
        for (let left = mins; left > 0;) {
            if ((levels[who]![sid] ?? 0) <= 0 && !r.pending.length) break;
            const step = Math.min(STEP, left);
            const next = addMinutes(t, step);
            for (const p of r.pending) {
                const frac = Math.min(1, Math.max(0, diffMinutes(p.at, next) / p.onsetMin));
                const add = p.amount * frac - p.done;
                if (add > 0) { raise(levels, who, sub, r, add); p.done += add; }
            }
            r.pending = r.pending.filter(p => p.done < p.amount - 1e-9);
            const cur = levels[who]![sid] ?? 0;
            const cleared = sub.clearPerHour ? cur - (sub.clearPerHour * step) / 60 : cur * 0.5 ** (step / sub.halfLifeMin!);
            levels[who]![sid] = Math.max(0, cleared < floor ? 0 : cleared);
            if (levels[who]![sid]! <= 0 && !r.pending.length && r.peak > 0) {
                const a = [...sub.after].reverse().find(x => r.peak >= x.peakAtLeast);
                const scale = s.config.afterScale ?? 1;
                if (a && scale > 0) r.after = { text: a.text, until: addMinutes(next, Math.round(a.hours * 60 * scale)), from: next };
                r.peak = 0;
            }
            t = next; left -= step;
        }
        if (typeof levels[who]![sid] === 'number') levels[who]![sid] = r2(levels[who]![sid]!);
        if (r.after && diffMinutes(r.after.until, to) >= 0) delete r.after;
        if (r.tol && sub.tolerance) r.tol = r2(r.tol * 0.5 ** (mins / (sub.tolerance.fadeDays * 24 * 60)));
        if (r.tolNext?.length && sub.tolerance) {
            const tl = sub.tolerance;
            const due = r.tolNext.filter(x => diffMinutes(x.at, to) >= TOL_DELAY);
            const fade = (x: { at: string }) => 0.5 ** ((diffMinutes(x.at, to) - TOL_DELAY) / (tl.fadeDays * 24 * 60));
            if (due.length) r.tol = r2(Math.min(tl.max, r.tol + due.reduce((acc, x) => acc + x.gain * fade(x), 0)));
            r.tolNext = r.tolNext.filter(x => !due.includes(x));
        }
    }
    return { levels, intake };
}
/** The level as it feels, after tolerance. */
export const feltLevel = (s: State, who: string, sid: string) => (s.levels[who]?.[sid] ?? 0) / (1 + (s.intake[who]?.[sid]?.tol ?? 0));

const Num = (min: number, max: number) => z.number().min(min).max(max);
const FormIn = z.strictObject({ id: Text(48).min(1), name: Text(60).min(1), amount: Num(0.01, 1e4), onsetMin: Num(0, 1440).optional(), effects: z.record(Text(48), Num(-1e4, 1e4)).optional() });
const DefIn = z.strictObject({
    id: Text(48).min(1), name: Text(60).min(1), unit: Text(20).optional(), max: Num(1, 1e4).optional(), describe: Text(300).optional(), clearPerHour: Num(0.001, 1e4).optional(), halfLifeMin: Num(1, 1e5).optional(),
    bands: z.array(z.strictObject({ atLeast: Num(0, 1e4), text: Text(300).min(1) })).max(40).optional(), forms: z.array(FormIn).min(1).max(40),
    after: z.array(z.strictObject({ peakAtLeast: Num(0, 1e4), hours: Num(0.1, 168), text: Text(300).min(1) })).max(20).optional(),
    tolerance: z.strictObject({ perUse: Num(0, 10), max: Num(0, 10).optional(), fadeDays: Num(0.5, 365).optional(), text: Text(200).optional() }).optional(),
    mixes: z.array(z.strictObject({ with: Text(48).min(1), text: Text(300).min(1) })).max(20).optional(),
    stashes: z.array(z.strictObject({ id: Text(48).min(1), name: Text(60).min(1), holds: Num(0.1, 1e4), forms: z.array(Text(48).min(1)).max(20).optional(), cents: Num(0, 1e7).optional() })).max(20).optional(),
    cravings: z.array(z.strictObject({ afterHours: Num(0.25, 720), text: Text(300).min(1) })).max(10).optional(), dependentAt: Num(0, 10).optional(),
});

export const substance: ModuleDef<State> = {
    id: 'substance', version: '1.0.0', engine: '^1.0.0',
    summary: 'Alcohol, cannabis and the like: how much is in someone, coming on and clearing over time, how it feels after tolerance, after-effects, cravings, and supply.',
    requires: { actor: '^1.0.0', clock: '^2.0.0' }, optional: { meter: '^1.0.0', item: '^2.0.0', place: '^1.2.0' },
    state: State, initial: { defs: {}, levels: {}, intake: {}, config: {}, profiles: {}, stashes: {}, waiting: [] },
    commands: {
        'substance.define': {
            summary: 'A substance: id, name, unit, max (20), describe, clearPerHour (steady, like alcohol) or halfLifeMin, bands (how it feels from a level up), forms (id, name, amount, onsetMin, effects on meters), after-effects by peak, tolerance, mixes, stashes (supply), cravings and dependentAt. By a pack, the campaign or by hand.',
            schema: 1, payload: DefIn, permissions: ['owner', 'system'],
            plan: (c: Ctx, p: z.infer<typeof DefIn>) => {
                if (!ID.test(p.id)) return no('payload.id', 'id: lowercase letters, digits and dashes', 'invalid');
                if ((p.clearPerHour === undefined) === (p.halfLifeMin === undefined)) return no('payload.clearPerHour', 'give either clearPerHour (cleared at a steady rate, like alcohol) or halfLifeMin (half gone every so often)', 'invalid');
                const forms: Record<string, Form> = {};
                for (const f of p.forms.slice(0, 20)) {
                    if (!ID.test(f.id)) return no('payload.forms', `form id "${f.id}": lowercase letters, digits and dashes`, 'invalid');
                    forms[f.id] = { id: f.id, name: f.name, amount: f.amount, onsetMin: f.onsetMin ?? 0, ...(f.effects && Object.keys(f.effects).length ? { effects: f.effects } : {}) };
                }
                const stashes: Def['stashes'] = {};
                for (const x of (p.stashes ?? []).slice(0, 10)) {
                    if (!ID.test(x.id)) return no('payload.stashes', `stash id "${x.id}": lowercase letters, digits and dashes`, 'invalid');
                    const bad = (x.forms ?? []).find(f => !forms[f]);
                    if (bad) return no('payload.stashes', `stash ${x.id}: no form "${bad}"`, 'invalid');
                    stashes[x.id] = { id: x.id, name: x.name, holds: x.holds, forms: x.forms ?? Object.keys(forms), ...(x.cents !== undefined ? { cents: Math.round(x.cents) } : {}) };
                }
                const cravings = (p.cravings ?? []).slice(0, 4).sort((a, b) => a.afterHours - b.afterHours);
                if (cravings.length && (p.dependentAt === undefined || !p.tolerance)) return no('payload.cravings', 'cravings need dependentAt and tolerance: they come to regulars, whose tolerance shows it', 'invalid');
                const t = p.tolerance;
                const d: Def = {
                    id: p.id, name: p.name, unit: p.unit ?? '', max: p.max ?? 20, describe: p.describe ?? '', ...(p.clearPerHour ? { clearPerHour: p.clearPerHour } : { halfLifeMin: p.halfLifeMin! }),
                    bands: (p.bands ?? []).slice(0, 12).sort((a, b) => a.atLeast - b.atLeast), forms, after: (p.after ?? []).slice(0, 6).sort((a, b) => a.peakAtLeast - b.peakAtLeast),
                    tolerance: t ? { perUse: t.perUse, max: t.max ?? 1, fadeDays: t.fadeDays ?? 14, text: t.text ?? '' } : null,
                    mixes: (p.mixes ?? []).slice(0, 10), stashes, cravings, ...(p.dependentAt !== undefined ? { dependentAt: p.dependentAt } : {}),
                };
                return { events: [{ type: 'substance.defined', data: d }] };
            },
        },
        'substance.use': {
            summary: 'The story shows someone drink, smoke or take something: a substance and a form (a form\'s id or name alone is enough), count of them (1).',
            schema: 1, payload: z.strictObject({ who: Ref, substance: Ref.optional(), form: Ref.optional(), count: Num(0.1, 50).optional() }), permissions: ['owner', 'player', 'system', 'model'],
            plan: (c: Ctx, p: { who: string; substance?: string; form?: string; count?: number }) => {
                const w = findPerson(c.read, p.who, 'payload.who');
                if ('refuse' in w) return w;
                const u = resolveUse(c.state, p);
                if ('refuse' in u) return u;
                const { sub, form } = u;
                const count = p.count ?? 1, now = nowOf(c.read), amount = form.amount * count;
                const levels: Levels = { ...c.state.levels, [w.id]: { ...c.state.levels[w.id] } };
                const r = structuredClone(c.state.intake[w.id]?.[sub.id] ?? fresh());
                if (form.onsetMin > 0) r.pending.push({ amount, at: now, onsetMin: form.onsetMin, done: 0, form: form.id });
                else raise(levels, w.id, sub, r, amount);
                r.lastUse = now;
                if (sub.tolerance) r.tolNext = [...(r.tolNext ?? []), { gain: sub.tolerance.perUse * amount, at: now }];
                const proposals: Operation[] = [];
                const meters = c.read.has('meter') ? new Set(c.read.select<Array<{ id: string }>>('meter', 'defs').map(d => d.id)) : new Set<string>();
                for (const [m, d] of Object.entries(form.effects ?? {})) if (meters.has(m)) proposals.push(op('meter.add', { meter: m, owner: w.id, delta: d * count }));
                const events: Array<{ type: string; data: unknown }> = [{ type: 'substance.taken', data: { who: w.id, substance: sub.id, level: levels[w.id]![sub.id] ?? null, intake: r } }];
                if (c.state.config.supply && c.read.has('item')) {
                    // The nearest open stash it can come from: on them, where they are, on someone with them; nothing near: nothing taken.
                    const here = c.read.has('place') ? c.read.select<string | null>('place', 'placeOf', w.id) : null;
                    const near = (id: string) => !!here && c.read.select<string | null>('place', 'placeOf', id) === here;
                    const fits = Object.entries(c.state.stashes).filter(([, x]) => x.left > 0 && x.substance === sub.id && (sub.stashes[x.stash]?.forms ?? []).includes(form.id)).map(([id, x]) => {
                        const h = c.read.select<Item | null>('item', 'get', id)?.holder ?? null;
                        const rank = h?.kind === 'carried' && h.id === w.id ? 0 : h?.kind === 'place' && h.id === here ? 1 : h?.kind === 'carried' && near(h.id) ? 2 : -1;
                        return { id, x, rank };
                    }).filter(y => y.rank >= 0).sort((a, b) => a.rank - b.rank || a.x.left - b.x.left);
                    let left = amount;
                    for (const { id, x } of fits) {
                        if (left <= 0) break;
                        const take = Math.min(left, x.left);
                        let rest = r2(x.left - take);
                        left = r2(left - take);
                        if (rest <= 0.01) { rest = 0; proposals.push(op('item.update', { item: id, condition: 'empty' })); }
                        events.push({ type: 'substance.drawn', data: { item: id, left: rest } });
                    }
                }
                return { events, proposals };
            },
        },
        'substance.stock': {
            summary: 'Someone gets a bottle, a bag, a pack (a stash, by id or name): carried by who, or left at a place; count (1).',
            schema: 1, payload: z.strictObject({ stash: Ref, who: Ref.optional(), at: Ref.optional(), count: Num(1, 20).optional() }), permissions: ['owner', 'player', 'system', 'model'],
            plan: (c: Ctx, p: { stash: string; who?: string; at?: string; count?: number }) => {
                if (!c.state.config.supply) return no('payload', 'supply is not tracked in this story (switch it on in the pack\'s options)');
                const all = Object.values(c.state.defs).flatMap(x => Object.values(x.stashes).map(st => ({ sub: x, st })));
                const hit = all.find(x => x.st.id === p.stash.toLowerCase()) ?? all.find(x => x.st.name.toLowerCase() === p.stash.toLowerCase());
                if (!hit) return no('payload.stash', `unknown stash "${p.stash}" (one of: ${all.map(x => x.st.id).join(', ') || 'none'})`, 'not_found');
                let who: string | null = null;
                if (p.who) { const w = findPerson(c.read, p.who, 'payload.who'); if ('refuse' in w) return w; who = w.id; }
                if (!who && p.at === undefined) return no('payload.at', 'give who (it is with them) or at (a place)', 'invalid');
                const count = Math.round(p.count ?? 1);
                const holder = p.at !== undefined ? { kind: 'place', ref: p.at } : { kind: 'carried', ref: who! };
                const make = { name: hit.st.name, sort: 'supply', ...(who ? { owner: who } : {}), holder };
                return {
                    events: [{ type: 'substance.ordered', data: { waiting: Array.from({ length: count }, () => ({ name: hit.st.name, substance: hit.sub.id, stash: hit.st.id, holds: hit.st.holds })) } }],
                    proposals: Array.from({ length: count }, () => op('item.create', make, 2)),
                };
            },
        },
        'substance.link': {
            summary: 'A stash bought is the thing just made (the engine, when the thing is created).',
            schema: 1, payload: z.strictObject({ item: z.string(), name: z.string() }), permissions: ['system'],
            plan: (c: Ctx, p: { item: string; name: string }) => {
                const i = c.state.waiting.findIndex(x => x.name === p.name);
                return i < 0 ? {} : { events: [{ type: 'substance.linked', data: { item: p.item, at: i } }] };
            },
        },
        'substance.set': {
            summary: 'A correction by hand: someone\'s level of a substance, their tolerance, when they last had some ("now" or a time), or clear it.',
            schema: 1, payload: z.strictObject({ who: Ref, substance: Ref, level: z.number().min(0).optional(), tolerance: z.number().min(0).optional(), lastUse: Text(40).min(1).optional(), clear: z.literal(true).optional() }),
            permissions: ['owner', 'player', 'system'],
            plan: (c: Ctx, p: { who: string; substance: string; level?: number; tolerance?: number; lastUse?: string; clear?: true }) => {
                const w = findPerson(c.read, p.who, 'payload.who');
                if ('refuse' in w) return w;
                const sub = subOf(c.state, p.substance);
                const sid = sub?.id ?? p.substance.trim().toLowerCase();
                if (!sub && (p.level !== undefined || p.clear || !ID.test(sid))) return no('payload.substance', `unknown substance "${p.substance}" (one of: ${Object.keys(c.state.defs).join(', ') || 'none yet'})`, 'not_found');
                if (p.level !== undefined && p.level > sub!.max) return no('payload.level', `level must be a number from 0 to ${sub!.max}`, 'invalid');
                if (p.tolerance !== undefined && p.tolerance > (sub?.tolerance?.max ?? 10)) return no('payload.tolerance', `tolerance must be a number from 0 to ${sub?.tolerance?.max ?? 10}`, 'invalid');
                let last: string | null = null;
                if (p.lastUse !== undefined) { last = p.lastUse === 'now' ? nowOf(c.read) : stamp(p.lastUse); if (!last) return no('payload.lastUse', 'lastUse is "now" or a time like 2026-10-05T20:00', 'invalid'); }
                const r = structuredClone(c.state.intake[w.id]?.[sid] ?? fresh());
                let level = c.state.levels[w.id]?.[sid];
                if (p.clear) { r.pending = []; delete r.after; r.peak = 0; level = 0; }
                if (p.level !== undefined) { level = p.level; r.peak = p.level; }
                if (p.tolerance !== undefined) r.tol = p.tolerance;
                if (last) r.lastUse = last;
                return { events: [{ type: 'substance.taken', data: { who: w.id, substance: sid, level: level ?? null, intake: r } }] };
            },
        },
        'substance.config': {
            summary: 'How hard after-effects hit (afterScale: 0 none, 1 as defined, up to 3), and whether supply and cravings are tracked.',
            schema: 1, payload: Config, permissions: ['owner', 'system'],
            plan: (c: Ctx, p: Config) => ({ events: [{ type: 'substance.configured', data: { ...c.state.config, ...p } }] }),
        },
        'substance.profile': {
            summary: 'How someone is on a substance, in words ("" removes it). By the campaign or by hand.',
            schema: 1, payload: z.strictObject({ who: Ref, substance: Ref, text: Text(500) }), permissions: ['owner', 'player', 'system'],
            plan: (c: Ctx, p: { who: string; substance: string; text: string }) => {
                const w = findPerson(c.read, p.who, 'payload.who');
                if ('refuse' in w) return w;
                const sid = subOf(c.state, p.substance)?.id ?? p.substance.trim().toLowerCase();
                if (!subOf(c.state, p.substance) && !ID.test(sid)) return no('payload.substance', `unknown substance "${p.substance}"`, 'not_found');
                const mine = { ...c.state.profiles[w.id] };
                if (p.text) mine[sid] = p.text; else delete mine[sid];
                return { events: [{ type: 'substance.profiled', data: { who: w.id, profile: mine } }] };
            },
        },
        'substance.pass': {
            summary: 'Time passed: doses come on, the body clears them, after-effects start and end, tolerance fades (the engine, as the clock moves).',
            schema: 1, payload: z.strictObject({ from: z.string().regex(STAMP), to: z.string().regex(STAMP) }), permissions: ['system'],
            plan: (c: Ctx, p: { from: string; to: string }) => (diffMinutes(p.from, p.to) <= 0 || !Object.keys(c.state.defs).length ? {} : { events: [{ type: 'substance.passed', data: pass(c.state, p.from, p.to) }] }),
        },
    },
    events: {
        'substance.defined': { summary: 'A substance is defined.', data: Def, reduce: (s, d: Def) => ({ ...s, defs: { ...s.defs, [d.id]: d } }) },
        'substance.taken': {
            summary: 'Someone\'s level and intake of a substance, as they now are.', data: z.strictObject({ who: z.string(), substance: z.string(), level: z.number().nullable(), intake: Intake }),
            reduce: (s, d: { who: string; substance: string; level: number | null; intake: Intake }) => ({
                ...s, levels: d.level === null ? s.levels : { ...s.levels, [d.who]: { ...s.levels[d.who], [d.substance]: d.level } }, intake: { ...s.intake, [d.who]: { ...s.intake[d.who], [d.substance]: d.intake } },
            }),
            affected: (d: { who: string }) => [d.who],
        },
        'substance.drawn': { summary: 'What is left in a stash.', data: z.strictObject({ item: z.string(), left: z.number() }), reduce: (s, d: { item: string; left: number }) => ({ ...s, stashes: { ...s.stashes, [d.item]: { ...s.stashes[d.item]!, left: d.left } } }) },
        'substance.ordered': { summary: 'Stashes on their way to being things.', data: z.strictObject({ waiting: State.shape.waiting }), reduce: (s, d: { waiting: State['waiting'] }) => ({ ...s, waiting: [...s.waiting, ...d.waiting] }) },
        'substance.linked': {
            summary: 'A stash is this thing.', data: z.strictObject({ item: z.string(), at: z.number().int() }),
            reduce: (s, d: { item: string; at: number }) => { const w = s.waiting[d.at]!; return { ...s, waiting: s.waiting.filter((_, i) => i !== d.at), stashes: { ...s.stashes, [d.item]: { substance: w.substance, stash: w.stash, left: w.holds } } }; },
        },
        'substance.configured': { summary: 'Substance settings.', data: Config, reduce: (s, d: Config) => ({ ...s, config: d }) },
        'substance.profiled': { summary: 'How someone is on each substance.', data: z.strictObject({ who: z.string(), profile: z.record(z.string(), z.string()) }), reduce: (s, d: { who: string; profile: Record<string, string> }) => ({ ...s, profiles: { ...s.profiles, [d.who]: d.profile } }) },
        'substance.passed': { summary: 'Levels and intake after time passed.', data: z.strictObject({ levels: State.shape.levels, intake: State.shape.intake }), reduce: (s, d: { levels: Levels; intake: Intakes }) => ({ ...s, levels: d.levels, intake: d.intake }) },
    },
    selectors: { state: s => s, level: (s, who: string, sid: string) => s.levels[who]?.[sid] ?? 0, felt: (s, who: string, sid: string) => feltLevel(s, who, sid) },
    hooks: [
        { on: 'clock.advanced', summary: 'Doses come on and clear as time passes.', react: (c, d: { minutes: number }) => { const to = c.read.select<string>('clock', 'at'); return [op('substance.pass', { from: addMinutes(to, -d.minutes), to })]; } },
        { on: 'clock.set', summary: 'Doses come on and clear as time passes.', react: (c, d: { minute: number; from: number }) => (d.minute > d.from ? [op('substance.pass', { from: addMinutes(c.read.select<string>('clock', 'start'), d.from), to: c.read.select<string>('clock', 'at') })] : []) },
        { on: 'item.created', summary: 'A stash bought becomes the thing made for it.', react: (c, d: { id: string; name: string; sort: string }) => (d.sort === 'supply' && c.read.select<State>('substance', 'state').waiting.some(x => x.name === d.name) ? [op('substance.link', { item: d.id, name: d.name })] : []) },
    ],
    invariants: s => Object.entries(s.levels).flatMap(([who, m]) => Object.entries(m).filter(([sid, v]) => s.defs[sid] && (v < 0 || v > s.defs[sid].max)).map(([sid]) => `${who}'s ${sid} is out of range`)),
    modelView: s => ({ substances: Object.values(s.defs).map(d => ({ id: d.id, forms: Object.keys(d.forms) })), levels: s.levels }), modelFields: ['substances', 'levels'],
    examples: [
        { name: 'alcohol', ops: [op('substance.define', { id: 'alcohol', name: 'Alcohol', unit: 'drinks', clearPerHour: 1, forms: [{ id: 'beer', name: 'Beer', amount: 1 }] })], expect: 'ok' },
        { name: 'clears one way or the other', ops: [op('substance.define', { id: 'alcohol', name: 'Alcohol', forms: [{ id: 'beer', name: 'Beer', amount: 1 }] })], expect: 'invalid' },
        { name: 'the story cannot define substances', role: 'model', ops: [op('substance.define', { id: 'alcohol', name: 'Alcohol', clearPerHour: 1, forms: [{ id: 'beer', name: 'Beer', amount: 1 }] })], expect: 'forbidden' },
        { name: 'a beer', setup: [op('actor.create', { name: 'Sam' }), op('substance.define', { id: 'alcohol', name: 'Alcohol', clearPerHour: 1, forms: [{ id: 'beer', name: 'Beer', amount: 1 }] })], ops: [op('substance.use', { who: 'Sam', form: 'beer' })], expect: 'ok' },
        { name: 'no such form', setup: [op('actor.create', { name: 'Sam' })], ops: [op('substance.use', { who: 'Sam', form: 'beer' })], expect: 'not_found' },
        { name: 'supply is off', ops: [op('substance.stock', { stash: 'six-pack', at: 'Kitchen' })], expect: 'refused' },
        { name: 'only the engine links stashes', ops: [op('substance.link', { item: 'x', name: 'x' })], expect: 'forbidden' },
        { name: 'sober again, by hand', setup: [op('actor.create', { name: 'Sam' }), op('substance.define', { id: 'alcohol', name: 'Alcohol', clearPerHour: 1, forms: [{ id: 'beer', name: 'Beer', amount: 1 }] })], ops: [op('substance.set', { who: 'Sam', substance: 'alcohol', clear: true })], expect: 'ok' },
        { name: 'hangovers off', ops: [op('substance.config', { afterScale: 0 })], expect: 'ok' },
        { name: 'how Sam is drunk', setup: [op('actor.create', { name: 'Sam' })], ops: [op('substance.profile', { who: 'Sam', substance: 'alcohol', text: 'gets loud and affectionate' })], expect: 'ok' },
        { name: 'only the engine passes time', ops: [op('substance.pass', { from: '2026-01-01T09:00:00', to: '2026-01-01T10:00:00' })], expect: 'forbidden' },
    ],
};
