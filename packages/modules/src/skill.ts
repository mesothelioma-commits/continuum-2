// Skill 1.0.0 (P06.4, legacy skill.set, skill.practice, task.define, task.do, and rust in src/state/gear.js): people's
// skills (0–100, kept as the campaign's hidden "skill-…" meters, so rules and the story read them as meters), practice
// that raises them (about 2 points an hour for a beginner, a fraction of that near the top), the best level and last
// practice of each, and rust: a skill not practised for a month slips 0.02 a day, never below 70% of its best. And
// skilled jobs (solder a kit, bake bread): whether a try goes right is settled before the story tells it, by the
// person's skill against the job's difficulty, and the same try always comes out the same. A try is practice; it uses up
// what it needs from gear (the named item first), costs parts or a shop's price, starts its timer, changes the doer's
// meters (more on a botch), and wears gear. Follows Continuum Next 0.99.160 (src/state/gear.js practice, rustSkills,
// TASK_OPS, useUp, personEffects), except that a habit a job counts toward is counted by the habit module from the
// try (skill.tried), and that gear worn by miles or days by a job is not worn (follow-ups).
import { z } from 'zod';
import type { ModuleDef, Operation, PlanCtx, Reader, Refusal } from '@cn2/core';
import { Ref, Text, findNamed, findPerson, no, op } from './shared.ts';
import { STAMP, addMinutes, toMs } from './when.ts';

const N = z.number().min(-1e9).max(1e9);
/** v1 kept numbers in range rather than refusing them. */
const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));
const round = (n: number, d = 1) => Math.round(n * 10 ** d) / 10 ** d;
const fnv = (t: string) => { let h = 2166136261; for (let k = 0; k < t.length; k++) { h ^= t.charCodeAt(k); h = Math.imul(h, 16777619); } return h >>> 0; };
const rnd = (key: string) => fnv(key) / 4294967296;
const slug = (t: string) => t.toLowerCase().normalize('NFKD').replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-+|-+$/g, '').slice(0, 48) || 'x';
const nowOf = (r: Reader) => r.select<string>('clock', 'at');
const SKILL_WORDS: Record<string, string> = { camerawork: 'film', 'camera-work': 'film', 'camera-operation': 'film', cinematography: 'film', videography: 'film', filming: 'film', 'video-production': 'film', photo: 'photography', 'video-editing': 'editing', 'cooking-and-baking': 'cooking', cook: 'cooking' };
const bare = (name: string) => name.replace(/^skill[-: ]+/i, '');
/** The meter behind a skill ("Camerawork" is the campaign's "film"). */
export const skillMeter = (name: string) => { const k = slug(bare(name)); return `skill-${SKILL_WORDS[k] ?? k}`; };
const BANDS: Array<[number, string]> = [[95, 'master'], [80, 'expert'], [60, 'skilled'], [40, 'competent'], [20, 'learning'], [1, 'beginner'], [0, 'none']];
export const skillBand = (v: number) => BANDS.find(([a]) => v >= a)![1];
export const taskOdds = (level: number, difficulty: number) => Math.min(0.97, Math.max(0.15, 0.6 + (level - difficulty) / 80));

const Log = z.strictObject({ peak: z.number().optional(), last: z.string().optional(), note: z.string().max(200).optional() });
type Log = z.infer<typeof Log>;
const Timer = z.strictObject({ what: z.string().min(1).max(60), minutes: z.number().min(1).max(20_160), overAfter: z.number().min(0).max(1440).optional(), done: z.string().max(120), over: z.string().max(120) });
const UNITS = ['miles', 'hours', 'uses', 'days'] as const;
const Task = z.strictObject({
    id: z.string().min(1).max(48), name: z.string().max(80), skill: z.string().min(1).max(40), difficulty: z.number().min(0).max(100), hours: z.number().min(0.1).max(48),
    tools: z.string().max(160), partsCents: z.number().int(), shopCents: z.number().int().optional(), good: z.string().max(200), botched: z.string().max(200),
    words: z.array(z.string().max(40)).max(20).optional(), consumes: z.record(z.string(), z.number().min(0)).optional(), timer: Timer.optional(),
    effects: z.record(z.string(), z.number().min(-100).max(100)).optional(), botchedEffects: z.record(z.string(), z.number().min(-100).max(100)).optional(),
    wear: z.strictObject({ profile: z.string().max(48), by: z.enum(UNITS), amount: z.number().min(0).max(100) }).optional(), habit: z.array(z.string().max(60)).max(6).optional(),
});
type Task = z.infer<typeof Task>;
const Try = z.strictObject({ at: z.string().regex(STAMP), task: z.string(), who: z.string(), key: z.string(), result: z.enum(['good', 'botched']), item: z.string().optional() });
type Try = z.infer<typeof Try>;
const State = z.strictObject({ logs: z.record(z.string(), z.record(z.string(), Log)), tasks: z.record(z.string(), Task), tries: z.array(Try).max(40) });
type State = z.infer<typeof State>;
type Ctx = PlanCtx<State>;
const ANY = ['owner', 'player', 'system', 'model'] as const;

const level = (r: Reader, who: string, id: string) => (r.has('meter') ? r.select<number | null>('meter', 'value', who, id) ?? 0 : 0);
const defineOp = (r: Reader, id: string, name: string): Operation[] => (r.select<unknown>('meter', 'def', id) ? [] : [op('meter.define', { id, name: `Skill: ${bare(name).toLowerCase()}`.slice(0, 60), min: 0, max: 100, hidden: true })]);
/** Practice: the new level and what records it. */
function practice(c: Ctx, who: string, name: string, hours: number): { id: string; next: number; ops: Operation[]; log: Log } {
    const id = skillMeter(name), v = level(c.read, who, id);
    const next = round(Math.min(100, v + hours * 2 * (1 - v / 100) ** 1.6), 2);
    const log = { ...(c.state.logs[who]?.[id] ?? {}) };
    log.peak = Math.max(log.peak ?? 0, next);
    log.last = nowOf(c.read);
    return { id, next, log, ops: [...defineOp(c.read, id, name), op('meter.set', { meter: id, owner: who, value: next })] };
}
function taskOf(s: State, ref: string): Task | { refuse: Refusal } {
    const r = ref.toLowerCase();
    const t = s.tasks[ref] ?? Object.values(s.tasks).find(x => x.name.toLowerCase() === r || slug(x.name) === slug(r));
    return t ?? no('payload.task', `Unknown job "${ref}"${Object.keys(s.tasks).length ? ` (one of: ${Object.keys(s.tasks).join(', ')})` : ''}`, 'not_found');
}
type Gear = { item: string; profile: string; stats: Record<string, number> };
type Profile = { id: string; stats: Array<{ id: string; name: string; unit: string }> };
const fitted = (r: Reader) => (r.has('gear') ? r.select<Gear[]>('gear', 'fitted') : []);
const profileOf = (r: Reader, g: Gear) => r.select<Profile | null>('gear', 'def', g.profile);
const iname = (r: Reader, id: string) => r.select<{ name: string } | null>('item', 'get', id)?.name ?? id;
/** What a try uses up, from the named item first, then any gear that holds it. Not enough: the try is refused. */
function useUp(c: Ctx, t: Task, item: string | null): Operation[] | { refuse: Refusal } {
    const all = fitted(c.read), first = item ? all.find(g => g.item === item) : undefined, out: Operation[] = [];
    for (const [stat, amount] of Object.entries(t.consumes ?? {})) {
        if (!(amount > 0)) continue;
        const g = [first, ...all].find(x => x && profileOf(c.read, x)?.stats.some(st => st.id === stat));
        if (!g) return no('payload.task', `${t.name} needs ${stat}, and nothing here holds any`);
        const st = profileOf(c.read, g)!.stats.find(x => x.id === stat)!, have = g.stats[stat] ?? 0;
        if (have + 1e-9 < amount) return no('payload.task', `Not enough ${st.name.toLowerCase()} for ${t.name.toLowerCase()}: ${round(have, 1)} ${st.unit} in ${iname(c.read, g.item)}, needs ${amount}`);
        out.push(op('gear.update', { item: g.item, stat, value: round(have - amount, 2) }));
    }
    return out;
}
/** An account by id or name, else the first account of the person named. */
function account(r: Reader, ref: string): { id: string } | { refuse: Refusal } {
    if (!r.has('money')) return no('payload.payFrom', 'paying needs the money module');
    const f = r.select<{ id: string } | { refuse: Refusal }>('money', 'find', ref, 'payload.payFrom');
    if ('id' in f || f.refuse.code === 'ambiguous') return f;
    const who = findPerson(r, ref, 'payload.payFrom');
    const own = 'id' in who ? r.select<Array<{ id: string; owner: string | null }>>('money', 'accounts').find(a => a.owner === who.id) : undefined;
    return own ? { id: own.id } : no('payload.payFrom', `Unknown account "${ref}"`, 'not_found');
}

type TaskIn = {
    id: string; name?: string; skill: string; difficulty?: number; hours?: number; tools?: string; partsCents?: number; shopCents?: number; good?: string; botched?: string; words?: string[];
    consumes?: Record<string, number>; timer?: { what: string; minutes: number; overAfter?: number; done?: string; over?: string }; effects?: Record<string, number>; botchedEffects?: Record<string, number>;
    wear?: { profile?: string; by?: string; amount?: number }; habit?: string | string[];
};
const meterMap = (m: Record<string, number>) => Object.fromEntries(Object.entries(m).slice(0, 8).map(([k, v]) => [k.slice(0, 48), Math.min(100, Math.max(-100, v))]));

export const skill: ModuleDef<State> = {
    id: 'skill', version: '1.0.0', engine: '^1.0.0',
    summary: 'People\'s skills (as hidden 0–100 meters), practice and rust; skilled jobs whose outcome is settled before the story tells it.',
    requires: { actor: '^1.0.0', clock: '^2.0.0', meter: '^1.0.0' },
    optional: { item: '^2.0.0', gear: '^1.0.0', money: '^1.0.0', timer: '^1.0.0' },
    state: State, initial: { logs: {}, tasks: {}, tries: [] },
    commands: {
        'skill.set': {
            summary: 'Someone\'s level at a skill (0–100), with a note and when they last practised it. By the campaign or by hand; practice raises it in the story.',
            schema: 1, payload: z.strictObject({ who: Ref, skill: Text(40).min(1), level: N, note: Text(200).optional(), last: z.string().regex(STAMP).optional() }), permissions: ['owner', 'player', 'system'],
            plan: (c: Ctx, p: { who: string; skill: string; level: number; note?: string; last?: string }) => {
                const w = findPerson(c.read, p.who, 'payload.who');
                if ('refuse' in w) return w;
                const id = skillMeter(p.skill), v = Math.min(100, Math.max(0, p.level));
                const log = { ...(c.state.logs[w.id]?.[id] ?? {}) };
                log.peak = Math.max(log.peak ?? 0, v);
                if (p.note !== undefined) log.note = p.note;
                if (p.last) log.last = p.last;
                return { events: [{ type: 'skill.logged', data: { who: w.id, skill: id, log } }], proposals: [...defineOp(c.read, id, p.skill), op('meter.set', { meter: id, owner: w.id, value: v })] };
            },
        },
        'skill.practice': {
            summary: 'Someone practised a skill for some hours (kept within 0.1–12).',
            schema: 1, payload: z.strictObject({ who: Ref, skill: Text(40).min(1), hours: N }), permissions: [...ANY],
            plan: (c: Ctx, p: { who: string; skill: string; hours: number }) => {
                const w = findPerson(c.read, p.who, 'payload.who');
                if ('refuse' in w) return w;
                const x = practice(c, w.id, p.skill, clamp(p.hours, 0.1, 12));
                return { events: [{ type: 'skill.logged', data: { who: w.id, skill: x.id, log: x.log } }], proposals: x.ops };
            },
        },
        'skill.pass': {
            summary: 'Time passes for skills: one not practised for a month slips (the engine, when the clock moves).',
            schema: 1, payload: z.strictObject({ from: z.string().regex(STAMP), to: z.string().regex(STAMP) }), permissions: ['system'],
            plan: (c: Ctx, p: { from: string; to: string }) => {
                const out: Operation[] = [];
                for (const [who, list] of Object.entries(c.state.logs)) for (const [id, sk] of Object.entries(list)) {
                    const v = c.read.select<number | null>('meter', 'value', who, id);
                    if (typeof v !== 'number' || !sk.last) continue;
                    const idle = (toMs(p.to) - toMs(sk.last)) / 864e5 - 30;
                    if (idle <= 0) continue;
                    const days = Math.min(idle, (toMs(p.to) - toMs(p.from)) / 864e5);
                    const next = round(Math.max((sk.peak ?? v) * 0.7, v - days * 0.02), 2);
                    if (next !== v) out.push(op('meter.set', { meter: id, owner: who, value: next }));
                }
                return { proposals: out };
            },
        },
        'skill.defineTask': {
            summary: 'A skilled job: name, skill, difficulty (0–100), hours, tools, parts or shop price, what going right or wrong looks like, words that bring it up, what a try uses up from gear, a timer it starts, what it does to the doer (more on a botch), gear it wears, and the habit it counts toward.',
            schema: 1,
            payload: z.strictObject({
                id: Text(48).min(1), name: Text(80).optional(), skill: Text(40).min(1), difficulty: N.optional(), hours: N.optional(), tools: Text(160).optional(), partsCents: N.optional(), shopCents: N.optional(),
                good: Text(200).optional(), botched: Text(200).optional(), words: z.array(z.string().max(400)).max(100).optional(), consumes: z.record(z.string().max(200), N).optional(),
                timer: z.strictObject({ what: Text(60).min(1), minutes: N, overAfter: N.optional(), done: Text(120).optional(), over: Text(120).optional() }).optional(),
                effects: z.record(z.string().max(200), N).optional(), botchedEffects: z.record(z.string().max(200), N).optional(),
                wear: z.strictObject({ profile: Text(48).optional(), by: z.string().max(20).optional(), amount: N.optional() }).optional(), habit: z.union([z.string().max(200), z.array(z.string().max(200)).max(40)]).optional(),
            }),
            permissions: ['owner', 'player', 'system'],
            plan: (_c: Ctx, p: TaskIn) => {
                const t: Task = {
                    id: p.id, name: (p.name ?? p.id).slice(0, 80), skill: p.skill, difficulty: clamp(p.difficulty ?? 30, 0, 100), hours: clamp(p.hours ?? 1, 0.1, 48), tools: p.tools ?? '', partsCents: Math.round(p.partsCents ?? 0),
                    ...(p.shopCents ? { shopCents: Math.round(p.shopCents) } : {}), good: p.good ?? '', botched: p.botched ?? '',
                    ...(p.words?.length ? { words: p.words.slice(0, 20).map(w => w.slice(0, 40)).filter(Boolean) } : {}),
                    ...(p.consumes ? { consumes: Object.fromEntries(Object.entries(p.consumes).slice(0, 10).map(([k, v]) => [k.slice(0, 32), Math.max(0, v)])) } : {}),
                    ...(p.timer ? { timer: { what: p.timer.what, minutes: clamp(p.timer.minutes, 1, 20_160), ...(p.timer.overAfter != null ? { overAfter: clamp(p.timer.overAfter, 0, 1440) } : {}), done: p.timer.done ?? '', over: p.timer.over ?? '' } } : {}),
                    ...(p.effects ? { effects: meterMap(p.effects) } : {}), ...(p.botchedEffects ? { botchedEffects: meterMap(p.botchedEffects) } : {}),
                    ...(p.wear?.profile ? { wear: { profile: p.wear.profile, by: (UNITS as readonly string[]).includes(p.wear.by ?? '') ? p.wear.by as typeof UNITS[number] : 'uses', amount: Math.min(100, Math.max(0, p.wear.amount ?? 1)) } } : {}),
                    ...(p.habit ? { habit: ([] as string[]).concat(p.habit).slice(0, 6).map(h => h.slice(0, 60)).filter(Boolean) } : {}),
                };
                return { events: [{ type: 'skill.taskDefined', data: t }] };
            },
        },
        'skill.task': {
            summary: 'Someone tries a skilled job (or a shop does it: by "shop"). The outcome is settled unless the story plainly shows otherwise (outcome). A person\'s try is practice; parts or the shop are paid from payFrom.',
            schema: 1,
            payload: z.strictObject({ task: Text(80).min(1), who: Ref.optional(), by: Text(80).optional(), item: Ref.optional(), outcome: z.enum(['good', 'botched']).optional(), hours: N.optional(), payFrom: Ref.optional() }),
            permissions: [...ANY],
            plan: (c: Ctx, p: { task: string; who?: string; by?: string; item?: string; outcome?: 'good' | 'botched'; hours?: number; payFrom?: string }) => {
                const t = taskOf(c.state, p.task);
                if ('refuse' in t) return t;
                const shop = /^(shop|repair shop|store|pro)$/i.test(p.by ?? '');
                let who: { id: string; name: string } | null = null;
                if (!shop) { const w = findNamed(c.read, p.who ?? p.by ?? '', 'payload.who'); if ('refuse' in w) return w; who = w; }
                let item: string | null = null;
                if (p.item) { const f = c.read.select<{ id: string } | { refuse: Refusal }>('item', 'find', p.item, 'payload.item'); if ('refuse' in f) return f; item = f.id; }
                const out: Operation[] = [];
                if (who && t.consumes) { const u = useUp(c, t, item); if ('refuse' in u) return u; out.push(...u); }
                const key = who ? slug(who.name) : 'shop', tries = c.state.tries.filter(x => x.task === t.id && x.key === key).length;
                const result = shop ? 'good' : p.outcome ?? (rnd(`${t.id}|${key}|${tries}`) < taskOdds(level(c.read, who!.id, skillMeter(t.skill)), t.difficulty) ? 'good' : 'botched');
                const events: Array<{ type: string; data: unknown }> = [];
                if (who) { const x = practice(c, who.id, t.skill, p.hours != null ? clamp(p.hours, 0.1, 24) : t.hours); out.push(...x.ops); events.push({ type: 'skill.logged', data: { who: who.id, skill: x.id, log: x.log } }); }
                const cost = shop ? t.shopCents ?? 0 : t.partsCents;
                if (p.payFrom && cost) { const a = account(c.read, p.payFrom); if ('refuse' in a) return a; out.push(op('money.pay', { account: a.id, cents: -Math.round(cost), memo: `${t.name}${shop ? ' (shop)' : ' (parts)'}`.slice(0, 200) })); }
                if (t.timer && who && c.read.has('timer')) out.push(op('timer.start', { what: t.timer.what, minutes: Math.round(t.timer.minutes), ...(t.timer.overAfter != null ? { overAfter: Math.round(t.timer.overAfter) } : {}), ...(t.timer.done ? { done: t.timer.done } : {}), ...(t.timer.over ? { over: t.timer.over } : {}), who: who.id }));
                if (who) {
                    const all: Record<string, number> = {};
                    for (const src of [t.effects, result === 'botched' ? t.botchedEffects : undefined]) for (const [k, v] of Object.entries(src ?? {})) all[k] = (all[k] ?? 0) + v;
                    for (const [meter, delta] of Object.entries(all)) if (c.read.select<unknown>('meter', 'def', meter)) out.push(op('meter.add', { meter, owner: who.id, delta }));
                    if (t.wear && (t.wear.by === 'hours' || t.wear.by === 'uses')) {
                        const fits = fitted(c.read).filter(g => g.profile === t.wear!.profile), owner = (g: Gear) => c.read.select<{ owner: string | null } | null>('item', 'get', g.item)?.owner ?? null;
                        const mine = (item ? fits.find(g => g.item === item) : undefined) ?? fits.find(g => owner(g) === who!.id) ?? fits.find(g => !owner(g));
                        if (mine) out.push(op('gear.use', { item: mine.item, [t.wear.by]: t.wear.amount }));
                    }
                }
                const at = nowOf(c.read);
                events.push({ type: 'skill.tried', data: { at, task: t.id, who: who?.id ?? 'shop', key, result, ...(item ? { item } : {}) } });
                return { events, proposals: out };
            },
        },
    },
    events: {
        'skill.logged': {
            summary: 'Someone\'s best level, last practice or note for a skill.', data: z.strictObject({ who: z.string(), skill: z.string(), log: Log }),
            reduce: (s, d: { who: string; skill: string; log: Log }) => ({ ...s, logs: { ...s.logs, [d.who]: { ...(s.logs[d.who] ?? {}), [d.skill]: d.log } } }), affected: (d: { who: string }) => [d.who],
        },
        'skill.taskDefined': { summary: 'A skilled job is defined (anew).', data: Task, reduce: (s, d: Task) => ({ ...s, tasks: { ...s.tasks, [d.id]: d } }) },
        'skill.tried': {
            summary: 'A try at a skilled job, and how it went.', data: Try,
            reduce: (s, d: Try) => ({ ...s, tries: [...s.tries, d].slice(-40) }), affected: (d: Try) => (d.who === 'shop' ? [] : [d.who]),
        },
    },
    selectors: {
        state: s => s,
        task: (s, id: string) => s.tasks[id] ?? null,
        tasks: s => Object.values(s.tasks),
        log: (s, who: string, skill: string) => s.logs[who]?.[skillMeter(skill)] ?? null,
    },
    hooks: [
        { on: 'clock.advanced', summary: 'Skills rust with the clock.', react: (c, d: { minutes: number }) => { const to = nowOf(c.read); return d.minutes > 0 && Object.keys(c.read.select<State>('skill', 'state').logs).length ? [op('skill.pass', { from: addMinutes(to, -d.minutes), to })] : []; } },
        { on: 'clock.set', summary: 'Skills rust with the clock.', react: (c, d: { minute: number; from: number }) => (d.minute > d.from && Object.keys(c.read.select<State>('skill', 'state').logs).length ? [op('skill.pass', { from: addMinutes(c.read.select<string>('clock', 'start'), d.from), to: nowOf(c.read) })] : []) },
    ],
    invariants: (s, read) => Object.keys(s.logs).filter(k => !read.select<boolean>('actor', 'exists', k)).map(k => `skills for unknown actor ${k}`),
    modelView: s => ({ tasks: Object.values(s.tasks).map(t => ({ id: t.id, name: t.name, skill: t.skill })) }), modelFields: ['tasks'],
    examples: (() => {
        const robin = [op('actor.create', { name: 'Robin' })];
        const bread = op('skill.defineTask', { id: 'bread', name: 'Bake bread', skill: 'cooking', difficulty: 30, hours: 2, good: 'a good loaf', botched: 'a brick' });
        return [
            { name: 'Robin is a competent cook', setup: robin, ops: [op('skill.set', { who: 'Robin', skill: 'cooking', level: 45 })], expect: 'ok' as const },
            { name: 'the story raises skills by practice, not by fiat', role: 'model' as const, setup: robin, ops: [op('skill.set', { who: 'Robin', skill: 'cooking', level: 90 })], expect: 'forbidden' as const },
            { name: 'two hours at the guitar', role: 'model' as const, setup: robin, ops: [op('skill.practice', { who: 'Robin', skill: 'guitar', hours: 2 })], expect: 'ok' as const },
            { name: 'practice needs someone', ops: [op('skill.practice', { who: 'Nobody', skill: 'guitar', hours: 2 })], expect: 'not_found' as const },
            { name: 'a job: bake bread', ops: [bread], expect: 'ok' as const },
            { name: 'Robin bakes', role: 'model' as const, setup: [...robin, bread], ops: [op('skill.task', { task: 'bread', who: 'Robin' })], expect: 'ok' as const },
            { name: 'no such job', setup: robin, ops: [op('skill.task', { task: 'weld', who: 'Robin' })], expect: 'not_found' as const },
            { name: 'only the engine rusts skills', ops: [op('skill.pass', { from: '2026-01-01T09:00:00', to: '2026-03-01T09:00:00' })], expect: 'forbidden' as const },
        ];
    })(),
};
