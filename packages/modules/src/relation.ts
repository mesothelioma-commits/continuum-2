// Relation 1.0.0 (P06.2, legacy rel.set, rel.add, rel.status, rel.keep, milestone.config, milestone.add,
// milestone.remove): how one person stands towards another (a summary and values such as trust, -100 to 100), and what
// two people are to each other: a status on the campaign's track (best friends, then attraction recognized, then …) and
// the firsts they have shared. A model cannot skip steps on the track unless both said it outright (declared), and says
// what in the story changed it (because). Statuses the campaign keeps (best friends) still hold further along, unless
// dropped. Follows Continuum Next 0.99.160 (src/state/ops.js rel.set, rel.add; src/state/bonds.js; src/state/stances.js
// push.record's effect), except that both people are always named as a pair (between) and times are checked.
import { z } from 'zod';
import type { ModuleDef, PlanCtx, Reader } from '@cn2/core';
import { Ref, Text, findPerson, no, op } from './shared.ts';
import { STAMP, diffMinutes, stamp } from './when.ts';

const Ties = z.strictObject({ from: z.string(), to: z.string(), summary: z.string().max(600), summaryAt: z.string().regex(STAMP).optional(), values: z.record(z.string(), z.number().min(-100).max(100)), valuesAt: z.record(z.string(), z.string().regex(STAMP)) });
type Ties = z.infer<typeof Ties>;
const First = z.strictObject({ what: z.string().min(1).max(200), at: z.string().regex(STAMP).nullable(), when: z.string().max(80), before: z.boolean() });
const Pair = z.strictObject({ key: z.string(), a: z.string(), b: z.string(), status: z.string().max(80), since: z.string().regex(STAMP).nullable(), because: z.string().max(300).optional(), dropped: z.array(z.string()).optional(), firsts: z.array(First) });
type Pair = z.infer<typeof Pair>;
const Track = z.strictObject({ track: z.array(z.string()).max(20), keep: z.array(z.string()).max(10).optional(), watch: z.array(z.string()).max(30), aliases: z.record(z.string(), z.string()).optional() });
type Track = z.infer<typeof Track>;
const State = z.strictObject({ ties: z.record(z.string(), Ties), pairs: z.record(z.string(), Pair), track: Track.nullable() });
type State = z.infer<typeof State>;
type Ctx = PlanCtx<State>;

export const tieKey = (from: string, to: string) => `${from}>${to}`;
export const pairKey = (a: string, b: string) => [a, b].sort().join('+');
const nowOf = (read: Reader) => read.select<string>('clock', 'at');
const isEnding = (name: string) => /\b(end|ended|ending|over|broke|broken|split)\b/i.test(name);
const tie = (s: State, from: string, to: string): Ties => s.ties[tieKey(from, to)] ?? { from, to, summary: '', values: {}, valuesAt: {} };
const pairOf = (s: State, a: string, b: string): Pair => s.pairs[pairKey(a, b)] ?? { key: pairKey(a, b), a, b, status: '', since: null, firsts: [] };

function two(c: Ctx, from: string, to: string, field: string, what = 'a relationship'): { ids: [string, string] } | { refuse: never } {
    const a = findPerson(c.read, from, `${field}`); if ('refuse' in a) return a as never;
    const b = findPerson(c.read, to, `${field}`); if ('refuse' in b) return b as never;
    if (a.id === b.id) return no(field, `${what} needs two different people`) as never;
    return { ids: [a.id, b.id] };
}
/** Every status a pair holds, foundation first: kept ones further back on the track (unless dropped), then the status. */
export function statusesOf(track: Track | null, p: Pair | null): string[] {
    if (!p?.status) return [];
    const t = track?.track ?? [], lower = t.map(x => x.toLowerCase()), at = lower.indexOf(p.status.toLowerCase());
    const kept = (track?.keep ?? []).filter(k => { const i = lower.indexOf(k.toLowerCase()); return i >= 0 && at > i && !(p.dropped ?? []).some(d => d.toLowerCase() === k.toLowerCase()); });
    return [...kept, p.status];
}
/** A status as the track spells it: itself, another name for it, or either one inside "name (other name)"; unknown names unchanged. */
function statusName(track: Track | null, raw: string): string {
    const lower = (track?.track ?? []).map(x => x.toLowerCase()), al = track?.aliases ?? {};
    const known = (x: string) => { const k = x.trim().toLowerCase(); return lower.includes(k) ? x.trim() : al[k] ?? null; };
    if (!raw || known(raw)) return raw && (known(raw) ?? raw);
    for (const x of raw.split(/[()/,;]+/).map(y => y.trim()).filter(Boolean)) if (known(x)) return known(x)!;
    return raw;
}
const Between = z.tuple([Ref, Ref]);
const Values = z.record(Text(40).min(1), z.number().min(-100).max(100)).refine(v => Object.keys(v).length <= 30, 'at most 30 values');

export const relation: ModuleDef<State> = {
    id: 'relation', version: '1.0.0', engine: '^1.0.0',
    summary: 'How one person stands towards another (a summary, and values such as trust), and what two people are to each other: a status on the campaign\'s track and the firsts they have shared.',
    requires: { actor: '^1.0.0', clock: '^2.0.0' },
    state: State, initial: { ties: {}, pairs: {}, track: null },
    commands: {
        'relation.set': {
            summary: 'How one person (from) stands towards another (to): a summary ("" clears) and values from -100 to 100 (trust, attraction…).',
            schema: 1, payload: z.strictObject({ from: Ref, to: Ref, summary: Text(600).optional(), values: Values.optional() }),
            permissions: ['owner', 'player', 'system', 'model'],
            plan: (c: Ctx, p: { from: string; to: string; summary?: string; values?: Record<string, number> }) => {
                const ids = two(c, p.from, p.to, 'payload.to');
                if ('refuse' in ids) return ids;
                const at = nowOf(c.read);
                const t = { ...tie(c.state, ...ids.ids) };
                if (p.summary !== undefined) { t.summary = p.summary; t.summaryAt = at; }
                if (p.values) { t.values = { ...t.values, ...p.values }; t.valuesAt = { ...t.valuesAt, ...Object.fromEntries(Object.keys(p.values).map(k => [k, at])) }; }
                return { events: [{ type: 'relation.tie_set', data: t }] };
            },
        },
        'relation.add': {
            summary: 'Move one value of how one person stands towards another by delta (-200 to 200); it stays within -100 to 100.',
            schema: 1, payload: z.strictObject({ from: Ref, to: Ref, key: Text(40).min(1), delta: z.number().min(-200).max(200) }),
            permissions: ['owner', 'player', 'system', 'model'],
            plan: (c: Ctx, p: { from: string; to: string; key: string; delta: number }) => {
                const ids = two(c, p.from, p.to, 'payload.to');
                if ('refuse' in ids) return ids;
                const t = tie(c.state, ...ids.ids);
                const v = Math.max(-100, Math.min(100, (t.values[p.key] ?? 0) + p.delta));
                return { events: [{ type: 'relation.tie_set', data: { ...t, values: { ...t.values, [p.key]: v }, valuesAt: { ...t.valuesAt, [p.key]: nowOf(c.read) } } }] };
            },
        },
        'relation.adjust': {
            summary: 'Move values of how one person stands towards another, each from its own starting point when not yet set (the engine, after a push).',
            schema: 1, payload: z.strictObject({ from: z.string(), to: z.string(), changes: z.array(z.strictObject({ key: z.string(), delta: z.number(), base: z.number() })).min(1) }),
            permissions: ['system'],
            plan: (c: Ctx, p: { from: string; to: string; changes: Array<{ key: string; delta: number; base: number }> }) => {
                const t = tie(c.state, p.from, p.to), values = { ...t.values };
                for (const x of p.changes) values[x.key] = Math.max(-100, Math.min(100, (values[x.key] ?? x.base) + x.delta));
                return { events: [{ type: 'relation.tie_set', data: { ...t, values } }] };
            },
        },
        'relation.status': {
            summary: 'What two people are to each other now, on the campaign\'s track (if it has one). since: when ("" not known; now if not said). A model says what changed it (because) and moves one step at a time unless both said it outright (declared).',
            schema: 1, payload: z.strictObject({ between: Between, status: Text(200).min(1), since: z.union([Text(40).min(1), z.literal('')]).optional(), because: Text(300).optional(), declared: z.boolean().optional() }),
            permissions: ['owner', 'player', 'system', 'model'],
            plan: (c: Ctx, p: { between: [string, string]; status: string; since?: string; because?: string; declared?: boolean }) => {
                const ids = two(c, ...p.between, 'payload.between', 'a status');
                if ('refuse' in ids) return ids;
                const pr = pairOf(c.state, ...ids.ids), tr = c.state.track, t = tr?.track ?? [], lower = t.map(x => x.toLowerCase());
                const next = statusName(tr, p.status);
                if (t.length && !lower.includes(next.toLowerCase())) return no('payload.status', `status must be one of: ${t.join(', ')}`);
                const name = t.length ? t[lower.indexOf(next.toLowerCase())]! : next.slice(0, 80);
                if (name === pr.status) return no('payload.status', 'that is already their status');
                if (c.role === 'model') {
                    if (!p.because) return no('payload.because', 'say what in the story changed it ("because")');
                    const from = lower.indexOf(pr.status.toLowerCase()), to = lower.indexOf(name.toLowerCase());
                    if (t.length && from >= 0 && to > from + 1 && !isEnding(name) && !p.declared) return no('payload.status', `too big a step: from "${pr.status}" the next status is "${t[from + 1]}" (declared: true only if both said it outright)`);
                }
                let since: string | null = nowOf(c.read);
                if (p.since !== undefined) { if (p.since === '') since = null; else { since = stamp(p.since); if (!since) return no('payload.since', 'since must be a time like 2026-10-05T09:15, or "" when it is not known', 'invalid'); } }
                return { events: [{ type: 'relation.pair_set', data: { ...pr, status: name, since, ...(p.because ? { because: p.because } : {}) } }] };
            },
        },
        'relation.keep': {
            summary: 'A status the campaign keeps (best friends) ends on its own, or holds again (keep). A model says what changed it (because).',
            schema: 1, payload: z.strictObject({ between: Between, status: Text(200).min(1), keep: z.boolean().optional(), because: Text(300).optional() }),
            permissions: ['owner', 'player', 'system', 'model'],
            plan: (c: Ctx, p: { between: [string, string]; status: string; keep?: boolean; because?: string }) => {
                const ids = two(c, ...p.between, 'payload.between', 'a status');
                if ('refuse' in ids) return ids;
                const pr = pairOf(c.state, ...ids.ids), tr = c.state.track;
                const name = statusName(tr, p.status);
                const k = (tr?.keep ?? []).find(x => x.toLowerCase() === name.toLowerCase());
                if (!k) return no('payload.status', `"${p.status}" is not a status that stays (kept: ${(tr?.keep ?? []).join(', ') || 'none'})`);
                const on = p.keep !== false;
                if (c.role === 'model' && !p.because) return no('payload.because', 'say what in the story changed it ("because")');
                const dropped = (pr.dropped ?? []).filter(d => d.toLowerCase() !== k.toLowerCase());
                if (on === !(pr.dropped ?? []).some(d => d.toLowerCase() === k.toLowerCase())) return no('payload.keep', on ? 'that status already holds' : 'that status is already dropped');
                return { events: [{ type: 'relation.pair_set', data: { ...pr, dropped: on ? dropped : [...dropped, k] } }] };
            },
        },
        'relation.track': {
            summary: 'The campaign\'s track of statuses (in order), statuses that stay once reached (keep), firsts to watch for, and other names for statuses (aliases). By hand or the campaign.',
            schema: 1,
            payload: z.strictObject({ track: z.array(Text(80).min(1)).max(20).optional(), keep: z.array(Text(80).min(1)).max(10).optional(), watch: z.array(Text(200).min(1)).max(30).optional(), aliases: z.record(Text(80).min(1), Text(80).min(1)).optional() }),
            permissions: ['owner', 'system'],
            plan: (c: Ctx, p: { track?: string[]; keep?: string[]; watch?: string[]; aliases?: Record<string, string> }) => {
                const t: Track = { ...(c.state.track ?? { track: [], watch: [] }) };
                if (p.track !== undefined) t.track = p.track;
                if (p.keep !== undefined) t.keep = p.keep;
                if (p.watch !== undefined) t.watch = p.watch;
                if (p.aliases !== undefined) t.aliases = Object.fromEntries(Object.entries(p.aliases).map(([k, v]) => [k.toLowerCase(), v]));
                return { events: [{ type: 'relation.track_set', data: t }] };
            },
        },
        'relation.first': {
            summary: 'Something two people did for the first time: what, when (at, a time not in the future; now if not said; when: in words), or before the story began (before, by hand or the campaign).',
            schema: 1, payload: z.strictObject({ between: Between, what: Text(200).min(1), at: Text(40).min(1).optional(), when: Text(80).optional(), before: z.boolean().optional() }),
            permissions: ['owner', 'player', 'system', 'model'],
            plan: (c: Ctx, p: { between: [string, string]; what: string; at?: string; when?: string; before?: boolean }) => {
                const ids = two(c, ...p.between, 'payload.between', 'a milestone');
                if ('refuse' in ids) return ids;
                const pr = pairOf(c.state, ...ids.ids);
                if (pr.firsts.some(f => f.what.toLowerCase() === p.what.toLowerCase())) return no('payload.what', 'that milestone is already recorded');
                const before = !!p.before;
                if (before && c.role === 'model') return no('payload.before', 'past history is set by the campaign or by hand');
                let at: string | null = before ? null : nowOf(c.read);
                if (!before && p.at !== undefined) { at = stamp(p.at); if (!at) return no('payload.at', 'at must be a time like 2026-10-05T09:15', 'invalid'); }
                if (at && diffMinutes(nowOf(c.read), at) > 0) return no('payload.at', 'a milestone cannot be in the future');
                return { events: [{ type: 'relation.pair_set', data: { ...pr, firsts: [...pr.firsts, { what: p.what, at, when: p.when ?? '', before }] } }] };
            },
        },
        'relation.unfirst': {
            summary: 'Take a milestone back out, by hand.',
            schema: 1, payload: z.strictObject({ between: Between, what: Text(200).min(1) }), permissions: ['owner', 'player', 'system'],
            plan: (c: Ctx, p: { between: [string, string]; what: string }) => {
                const ids = two(c, ...p.between, 'payload.between', 'a milestone');
                if ('refuse' in ids) return ids;
                const pr = pairOf(c.state, ...ids.ids);
                const i = pr.firsts.findIndex(f => f.what.toLowerCase() === p.what.toLowerCase());
                if (i < 0) return no('payload.what', `no milestone "${p.what}"`, 'not_found');
                return { events: [{ type: 'relation.pair_set', data: { ...pr, firsts: pr.firsts.filter((_, k) => k !== i) } }] };
            },
        },
    },
    events: {
        'relation.tie_set': { summary: 'How one person stands towards another, as it now stands.', data: Ties, reduce: (s, d: Ties) => ({ ...s, ties: { ...s.ties, [tieKey(d.from, d.to)]: d } }), affected: (d: Ties) => [d.from, d.to] },
        'relation.pair_set': { summary: 'What two people are to each other, as it now stands.', data: Pair, reduce: (s, d: Pair) => ({ ...s, pairs: { ...s.pairs, [d.key]: d } }), affected: (d: Pair) => [d.a, d.b] },
        'relation.track_set': { summary: 'The campaign\'s track of statuses.', data: Track, reduce: (s, d: Track) => ({ ...s, track: d }) },
    },
    selectors: {
        tie: (s, from: string, to: string) => s.ties[tieKey(from, to)] ?? null,
        ties: s => Object.values(s.ties),
        pair: (s, a: string, b: string) => s.pairs[pairKey(a, b)] ?? null,
        pairs: s => Object.values(s.pairs),
        track: s => s.track,
        statuses: (s, a: string, b: string) => statusesOf(s.track, s.pairs[pairKey(a, b)] ?? null),
    },
    invariants: s => [
        ...Object.entries(s.ties).filter(([k, t]) => k !== tieKey(t.from, t.to)).map(([k]) => `relationship ${k} is filed under the wrong pair`),
        ...Object.entries(s.pairs).filter(([k, p]) => k !== pairKey(p.a, p.b) || p.key !== k).map(([k]) => `pair ${k} is filed under the wrong key`),
    ],
    modelView: s => ({ ties: Object.values(s.ties).map(t => ({ from: t.from, to: t.to, summary: t.summary, values: t.values })), pairs: Object.values(s.pairs).map(p => ({ a: p.a, b: p.b, status: p.status })) }), modelFields: ['ties', 'pairs'],
    examples: [
        { name: 'Sam trusts Robin', setup: [op('actor.create', { name: 'Sam' }), op('actor.create', { name: 'Robin' })], ops: [op('relation.set', { from: 'Sam', to: 'Robin', summary: 'Old friends', values: { trust: 70 } })], expect: 'ok' },
        { name: 'nobody stands towards themselves', setup: [op('actor.create', { name: 'Sam' })], ops: [op('relation.set', { from: 'Sam', to: 'Sam', summary: 'x' })], expect: 'refused' },
        { name: 'trust grows', setup: [op('actor.create', { name: 'Sam' }), op('actor.create', { name: 'Robin' })], ops: [op('relation.add', { from: 'Sam', to: 'Robin', key: 'trust', delta: 5 })], expect: 'ok' },
        { name: 'only the engine adjusts after a push', ops: [op('relation.adjust', { from: 'a', to: 'b', changes: [{ key: 'trust', delta: -4, base: 50 }] })], expect: 'forbidden' },
        { name: 'best friends', setup: [op('actor.create', { name: 'Sam' }), op('actor.create', { name: 'Robin' }), op('relation.track', { track: ['friends', 'best friends', 'dating'] })], ops: [op('relation.status', { between: ['Sam', 'Robin'], status: 'best friends' })], expect: 'ok' },
        { name: 'a model cannot rush it', role: 'model', setup: [op('actor.create', { name: 'Sam' }), op('actor.create', { name: 'Robin' }), op('relation.track', { track: ['friends', 'best friends', 'dating'] }), op('relation.status', { between: ['Sam', 'Robin'], status: 'friends' })], ops: [op('relation.status', { between: ['Sam', 'Robin'], status: 'dating', because: 'a kiss' })], expect: 'refused' },
        { name: 'the friendship itself ends', setup: [op('actor.create', { name: 'Sam' }), op('actor.create', { name: 'Robin' }), op('relation.track', { track: ['friends', 'best friends', 'dating'], keep: ['best friends'] }), op('relation.status', { between: ['Sam', 'Robin'], status: 'dating' })], ops: [op('relation.keep', { between: ['Sam', 'Robin'], status: 'best friends', keep: false })], expect: 'ok' },
        { name: 'the track is the campaign\'s', role: 'model', ops: [op('relation.track', { track: ['strangers'] })], expect: 'forbidden' },
        { name: 'their first kiss', setup: [op('actor.create', { name: 'Sam' }), op('actor.create', { name: 'Robin' })], ops: [op('relation.first', { between: ['Sam', 'Robin'], what: 'first kiss' })], expect: 'ok' },
        { name: 'taken back out', setup: [op('actor.create', { name: 'Sam' }), op('actor.create', { name: 'Robin' }), op('relation.first', { between: ['Sam', 'Robin'], what: 'first kiss' })], ops: [op('relation.unfirst', { between: ['Sam', 'Robin'], what: 'First kiss' })], expect: 'ok' },
    ],
};
