// Bed 1.0.0 (P06.2, legacy bed.config, bed.profile, bed.reveal): arousal over an intimate scene. After each turn,
// arousal rises for the minutes that passed (twenty at most) in what each person is doing (their act, or their
// contact), faster or slower by their profile; someone who cannot come from what they are doing stays close, never
// over; an orgasm (arousal falling hard from close) is noted, and someone with multiple orgasms stays worked up, while
// others need their recovery time. A profile (set by the campaign or by hand) says how quickly someone gets there, what
// makes them come, what they want next at each stage, their tells, likes, noes and how they talk; in discover mode the
// player finds these out as they show. Follows Continuum Next 0.99.160 (src/state/bed.js), except that numbers must be
// numbers and a recovery out of 0 to 240 minutes is refused.
import { z } from 'zod';
import type { ModuleDef, Operation, PlanCtx, Reader } from '@cn2/core';
import { Ref, Text, findPerson, no, op } from './shared.ts';
import { STAMP, diffMinutes } from './when.ts';

export const BANDS = [{ id: 'edge', at: 95, label: 'on the edge' }, { id: 'close', at: 80, label: 'close' }, { id: 'worked', at: 60, label: 'worked up' }, { id: 'warm', at: 30, label: 'warming up' }] as const;
export const bandOf = (v: number) => BANDS.find(b => v >= b.at) ?? null;
const FAMILY_RATE: Record<string, [number, number]> = { penetration: [2.2, 1.8], oral: [0.6, 2.6], hands: [0.4, 2.2], rub: [1.5, 1.5], breasts: [1, 1.8], mutual: [2, 2], watch: [2, 0.8] };
const CONTACT_RATE: Record<string, [number, number]> = { intercourse: [2, 1.8], oral: [0.6, 2.6], 'hand-penis': [0.4, 2.2], 'hand-pussy': [0.4, 2.2], 'hand-breast': [0.5, 1.2], kiss: [0.6, 0.6], lap: [0.6, 0.6], touch: [0.4, 0.4] };
const SPEED: Record<string, number> = { quick: 1.35, average: 1, slow: 0.7 };
const MAX_GAP = 20;
const CAP_WITHOUT = 89;
const INTIMATE = ['intercourse', 'oral', 'hand-penis', 'hand-pussy', 'hand-breast'];

const Profile = z.strictObject({
    speed: z.enum(['quick', 'average', 'slow']).optional(), comesFrom: z.array(z.string().max(60)).max(12).optional(), fast: z.array(z.string().max(60)).max(12).optional(), slow: z.array(z.string().max(60)).max(12).optional(),
    multiple: z.boolean().optional(), recovery: z.number().min(0).max(240).optional(), moves: z.array(z.string().max(200)).max(16).optional(), tells: z.array(z.string().max(200)).max(16).optional(),
    likes: z.array(z.string().max(200)).max(16).optional(), noes: z.array(z.string().max(200)).max(16).optional(), talk: z.string().max(300).optional(),
});
type Profile = z.infer<typeof Profile>;
const Config = z.strictObject({ on: z.boolean().optional(), climax: z.enum(['mixed', 'player', 'body']).optional(), discover: z.boolean().optional(), playerArousal: z.boolean().optional() });
type Config = z.infer<typeof Config>;
const Stamps = z.record(z.string(), z.string().regex(STAMP));
const State = z.strictObject({
    config: Config, profiles: z.record(z.string(), Profile), lastAt: z.string().regex(STAMP).nullable(), seen: z.record(z.string(), z.number()), came: Stamps,
    current: z.record(z.string(), z.string()), shown: z.record(z.string(), z.array(z.string())), revealed: z.record(z.string(), z.array(z.string())),
});
type State = z.infer<typeof State>;
type Ctx = PlanCtx<State>;
type Doing = { role: 'a' | 'b'; act: string | null; family: string | null; contact: string | null; label: string };

/** "close: flat of the tongue" → { band: 'close', text }; no prefix: any band. */
export function staged(line: string) {
    const m = /^(warm|worked|close|edge|any)\s*:\s*(.+)$/i.exec(line.trim());
    return m ? { band: m[1]!.toLowerCase(), text: m[2]!.trim() } : { band: 'any', text: line.trim() };
}
const matches = (entry: string, x: Doing) => { const e = entry.toLowerCase().trim(); return !!e && [x.act, x.family, x.contact, x.label.toLowerCase()].some(v => !!v && (v === e || v.toLowerCase().includes(e))); };
/** What someone is in right now: their acts, then contact not part of an act. */
function doingNow(read: Reader, id: string): Doing[] {
    if (!read.has('touch')) return [];
    const out: Doing[] = [], seen = new Set<string>();
    for (const x of read.select<Array<{ a: string; b: string; act: string; family: string; contact: string | null; label: string }>>('touch', 'acts')) {
        if (x.a !== id && x.b !== id) continue;
        out.push({ role: x.a === id ? 'a' : 'b', act: x.act, family: x.family, contact: x.contact, label: x.label });
        seen.add([x.a, x.b].sort().join('+'));
    }
    for (const c of read.select<Array<{ a: string; b: string; kind: string }>>('touch', 'contacts')) {
        if ((c.a !== id && c.b !== id) || seen.has([c.a, c.b].sort().join('+')) || !CONTACT_RATE[c.kind]) continue;
        out.push({ role: c.a === id ? 'a' : 'b', act: null, family: null, contact: c.kind, label: c.kind });
    }
    return out;
}
function rateFor(p: Profile, x: Doing): number {
    const base = x.family ? FAMILY_RATE[x.family] : x.contact ? CONTACT_RATE[x.contact] : undefined;
    if (!base) return 0;
    let r = base[x.role === 'a' ? 0 : 1] * (SPEED[p.speed ?? 'average'] ?? 1);
    if ((p.fast ?? []).some(e => matches(e, x))) r *= 1.6;
    if ((p.slow ?? []).some(e => matches(e, x))) r *= 0.5;
    return r;
}
const canFinish = (p: Profile, now: Doing[]) => !(p.comesFrom ?? []).length || now.some(x => p.comesFrom!.some(e => matches(e, x)));
const recovering = (p: Profile, came: string | undefined, now: string) => { if (!came) return 0; const left = (p.multiple ? 0 : p.recovery ?? 0) - diffMinutes(came, now); return left > 0 ? Math.ceil(left) : 0; };
const list = (v: string | readonly string[], n: number, max: number) => (typeof v === 'string' ? v.split(/;|\n/) : v).map(x => x.trim().slice(0, max)).filter(Boolean).slice(0, n);
const Lines = z.union([Text(4000), z.array(Text(400)).max(40)]);
const FIELDS = ['speed', 'comesFrom', 'fast', 'slow', 'multiple', 'recovery', 'moves', 'tells', 'likes', 'noes', 'talk'] as const;

export const bed: ModuleDef<State> = {
    id: 'bed', version: '1.0.0', engine: '^1.0.0',
    summary: 'Arousal over an intimate scene, orgasms and recovery, and each person\'s profile of what works for them.',
    requires: { actor: '^1.0.0', clock: '^2.0.0', meter: '^1.0.0' }, optional: { touch: '^1.0.0', scene: '^1.0.0' },
    state: State, initial: { config: {}, profiles: {}, lastAt: null, seen: {}, came: {}, current: {}, shown: {}, revealed: {} },
    commands: {
        'bed.config': {
            summary: 'The pack\'s options: on, who decides climaxes (mixed, player or body), discover (the player finds out profiles as they show), and whether the player\'s own arousal is shown.',
            schema: 1, payload: z.strictObject({ on: z.boolean().optional(), climax: z.enum(['mixed', 'player', 'body']).optional(), discover: z.boolean().optional(), playerArousal: z.boolean().optional() }),
            permissions: ['owner', 'system'],
            plan: (c: Ctx, p: Config) => ({ events: [{ type: 'bed.configured', data: { ...c.state.config, ...p } }] }),
        },
        'bed.profile': {
            summary: 'Someone\'s profile: speed (quick, average, slow; "" none), comesFrom, fast, slow (acts, families or words), multiple, recovery (minutes; "" none), moves and tells (each may start with a stage: "warm:", "worked:", "close:", "edge:"), likes, noes, talk; or clear it. By the campaign or by hand.',
            schema: 1,
            payload: z.strictObject({
                who: Ref, clear: z.literal(true).optional(), speed: z.union([z.enum(['quick', 'average', 'slow']), z.literal('')]).optional(), comesFrom: Lines.optional(), fast: Lines.optional(), slow: Lines.optional(),
                multiple: z.boolean().optional(), recovery: z.union([z.number().min(0).max(240), z.literal('')]).optional(), moves: Lines.optional(), tells: Lines.optional(), likes: Lines.optional(), noes: Lines.optional(), talk: Text(300).optional(),
            }),
            permissions: ['owner', 'player', 'system'],
            plan: (c: Ctx, p: { who: string; clear?: true; speed?: Profile['speed'] | ''; comesFrom?: string | string[]; fast?: string | string[]; slow?: string | string[]; multiple?: boolean; recovery?: number | ''; moves?: string | string[]; tells?: string | string[]; likes?: string | string[]; noes?: string | string[]; talk?: string }) => {
                const w = findPerson(c.read, p.who, 'payload.who');
                if ('refuse' in w) return w;
                if (p.clear) return { events: [{ type: 'bed.profiled', data: { who: w.id, profile: null } }] };
                const pr: Record<string, unknown> = { ...c.state.profiles[w.id] };
                if (p.speed === '') delete pr['speed']; else if (p.speed !== undefined) pr['speed'] = p.speed;
                for (const k of ['comesFrom', 'fast', 'slow'] as const) if (p[k] !== undefined) pr[k] = list(p[k]!, 12, 60);
                for (const k of ['moves', 'tells', 'likes', 'noes'] as const) if (p[k] !== undefined) pr[k] = list(p[k]!, 16, 200);
                if (p.multiple !== undefined) pr['multiple'] = p.multiple;
                if (p.recovery === '') delete pr['recovery']; else if (p.recovery !== undefined) pr['recovery'] = p.recovery;
                if (p.talk !== undefined) pr['talk'] = p.talk;
                for (const k of FIELDS) if (pr[k] === '' || (Array.isArray(pr[k]) && !(pr[k] as unknown[]).length)) delete pr[k];
                return { events: [{ type: 'bed.profiled', data: { who: w.id, profile: pr } }] };
            },
        },
        'bed.reveal': {
            summary: 'The player found out a line of someone\'s profile (or, with no text, all of it).',
            schema: 1, payload: z.strictObject({ who: Ref, text: Text(400).min(1).optional() }), permissions: ['owner', 'player', 'system'],
            plan: (c: Ctx, p: { who: string; text?: string }) => {
                const w = findPerson(c.read, p.who, 'payload.who');
                if ('refuse' in w) return w;
                const pr = c.state.profiles[w.id] ?? {};
                const r = [...(c.state.revealed[w.id] ?? [])];
                const add = (t: string) => { if (t && !r.includes(t)) r.push(t); };
                if (p.text) add(p.text);
                else { for (const k of ['moves', 'tells', 'likes', 'noes'] as const) for (const x of pr[k] ?? []) add(staged(x).text); if (pr.talk) add(pr.talk); }
                return { events: [{ type: 'bed.revealed', data: { who: w.id, lines: r } }] };
            },
        },
        'bed.pass': {
            summary: 'After a turn: arousal rises with what each person is doing, orgasms are noted, and what each wants next is chosen (the engine).',
            schema: 1, payload: z.strictObject({}), permissions: ['system'],
            plan: (c: Ctx) => {
                const s = c.state;
                if (!s.config.on || !c.read.select('meter', 'def', 'arousal')) return {};
                const now = c.read.select<string>('clock', 'at');
                const mins = s.lastAt ? Math.max(0, Math.min(MAX_GAP, diffMinutes(s.lastAt, now))) : 0;
                const max = c.read.select<{ max: number }>('meter', 'def', 'arousal').max;
                const seen = { ...s.seen }, came = { ...s.came }, current = { ...s.current }, shown = { ...s.shown }, revealed = { ...s.revealed };
                const proposals: Operation[] = [];
                for (const a of c.read.select<Array<{ id: string }>>('actor', 'all')) {
                    const id = a.id;
                    const was = c.read.select<number | null>('meter', 'value', id, 'arousal');
                    if (typeof was !== 'number') continue;
                    let v = was;
                    const pr = s.profiles[id] ?? {};
                    const before = s.seen[id];
                    if (before != null && before >= 75 && v <= before - 35) {
                        came[id] = now;
                        if (pr.multiple && !(c.read.has('scene') && c.read.select<boolean>('scene', 'isPlayer', id))) v = Math.max(v, 60);
                    }
                    const doing = doingNow(c.read, id);
                    if (mins && doing.length && !recovering(pr, came[id], now)) {
                        const gain = Math.max(...doing.map(x => rateFor(pr, x))) * mins;
                        const cap = canFinish(pr, doing) ? max : Math.min(max, CAP_WITHOUT);
                        if (v < cap) v = Math.min(cap, Math.round((v + gain) * 10) / 10);
                    }
                    if (v !== was) proposals.push(op('meter.set', { meter: 'arousal', owner: id, value: v }));
                    seen[id] = v;
                    const band = bandOf(v)?.id ?? null;
                    const inScene = doing.some(x => x.family || INTIMATE.includes(x.contact ?? '')) || v >= 60;
                    if (!inScene) { delete current[id]; delete shown[id]; }
                    else {
                        if (current[id] && !(shown[id] ?? []).includes(current[id]!)) shown[id] = [...(shown[id] ?? []), current[id]!];
                        const wants = (pr.moves ?? []).map(staged).filter(x => x.band === band || (x.band === 'any' && band));
                        const next = wants.length ? (wants.find(w => !(shown[id] ?? []).includes(w.text)) ?? wants[wants.length - 1]!).text : null;
                        if (next) current[id] = next; else delete current[id];
                    }
                    if (s.config.discover && inScene && s.profiles[id]) {
                        const pick = (arr?: string[]) => (arr ?? []).map(staged).filter(x => x.band === band || x.band === 'any').map(x => x.text);
                        const lines = [...pick(pr.tells), ...(current[id] ? [current[id]!] : []), ...(pr.likes ?? []), ...(pr.noes ?? []), ...(pr.talk ? [pr.talk] : [])].filter(Boolean);
                        if (lines.length) {
                            const r = [...(revealed[id] ?? [])];
                            for (const t of lines) if (!r.includes(t)) r.push(t);
                            revealed[id] = r;
                        }
                    }
                }
                return { events: [{ type: 'bed.passed', data: { lastAt: now, seen, came, current, shown, revealed } }], proposals };
            },
        },
    },
    events: {
        'bed.configured': { summary: 'The pack\'s options.', data: Config, reduce: (s, d: Config) => ({ ...s, config: d }) },
        'bed.profiled': {
            summary: 'Someone\'s profile (null: cleared).', data: z.strictObject({ who: z.string(), profile: Profile.nullable() }),
            reduce: (s, d: { who: string; profile: Profile | null }) => { const profiles = { ...s.profiles }; if (d.profile) profiles[d.who] = d.profile; else delete profiles[d.who]; return { ...s, profiles }; },
            affected: (d: { who: string }) => [d.who],
        },
        'bed.revealed': { summary: 'Profile lines the player has found out.', data: z.strictObject({ who: z.string(), lines: z.array(z.string()) }), reduce: (s, d: { who: string; lines: string[] }) => ({ ...s, revealed: { ...s.revealed, [d.who]: d.lines } }) },
        'bed.passed': {
            summary: 'Where everyone stands after a turn.', data: State.pick({ lastAt: true, seen: true, came: true, current: true, shown: true, revealed: true }),
            reduce: (s, d: Pick<State, 'lastAt' | 'seen' | 'came' | 'current' | 'shown' | 'revealed'>) => ({ ...s, ...d }),
        },
    },
    selectors: { config: s => s.config, profile: (s, who: string) => s.profiles[who] ?? null, state: s => s },
    modelView: s => ({ on: !!s.config.on, current: s.current }), modelFields: ['on', 'current'],
    examples: [
        { name: 'the pack is on, in discover mode', ops: [op('bed.config', { on: true, discover: true })], expect: 'ok' },
        { name: 'Robin\'s profile', setup: [op('actor.create', { name: 'Robin' })], ops: [op('bed.profile', { who: 'Robin', speed: 'slow', comesFrom: 'oral', moves: 'close: slower; edge: don\'t stop', multiple: true })], expect: 'ok' },
        { name: 'not a speed', setup: [op('actor.create', { name: 'Robin' })], ops: [op('bed.profile', { who: 'Robin', speed: 'glacial' as 'slow' })], expect: 'invalid' },
        { name: 'a profile is the campaign\'s', role: 'model', setup: [op('actor.create', { name: 'Robin' })], ops: [op('bed.profile', { who: 'Robin', multiple: true })], expect: 'forbidden' },
        { name: 'found out', setup: [op('actor.create', { name: 'Robin' })], ops: [op('bed.reveal', { who: 'Robin', text: 'likes it slow' })], expect: 'ok' },
        { name: 'only the engine passes a turn', ops: [op('bed.pass', {})], expect: 'forbidden' },
    ],
};
