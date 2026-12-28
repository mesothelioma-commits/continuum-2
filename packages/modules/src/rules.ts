// Rules 1.0.0 (P06.4, legacy rule.set, capacity.set, macro, and the rule pass src/rules.js runRules, activeNotes, activeClosing):
// a campaign's "when this holds, do that" and "while this holds, tell the story that". A rule's condition is read from
// the other modules; when it turns true its operations run once (again only after it was false, if it repeats), and its
// note and closing line reach the story for as long as it holds. A condition that names the owner "*" is checked for
// each person separately, and {{owner}}, {{ownerName}}, {{player}} and {{now}} (with +90m, +2h, +30d) in a rule's
// operations and words become that person and that time. The capacity condition says when someone cannot give a sober
// yes. A happening (a shower, a nap) is a named set of operations the story or a button can call with its fields
// ({{who}} is a person); one with a cooldown is not taken from the story twice in a row. Follows Continuum Next 0.99.160
// (src/rules.js, src/state/body.js macro), except that:
// - a happening is all or nothing: one refused operation refuses it (v1 applied what it could, and refused it only
//   when nothing applied);
// - a rule's operations are v2 operations (a campaign's v1 operations are translated when it is imported, P08);
// - rules.run checks one rule at a time, and the engine runs the pass (P07): a rule whose operations are refused is
//   logged with rules.failed and stays as it was, where v1 applied what it could of them and logged the rest;
// - condition kinds whose modules are not built yet (cast, option, stage: packs and narration) do not hold
//   (evidence/P06/follow-ups.md owns them).
import { z } from 'zod';
import type { ModuleDef, Operation, PlanCtx, Reader } from '@cn2/core';
import { no, op } from './shared.ts';
import { addMinutes } from './when.ts';

const Cond: z.ZodType<Record<string, unknown>> = z.record(z.string(), z.unknown());
const Op = z.strictObject({ kind: z.string().min(1).max(80), schema: z.number().int().min(1).max(99), payload: z.unknown() });
const Rule = z.strictObject({
    id: z.string().regex(/^[a-z0-9][a-z0-9-]{1,63}$/), title: z.string().max(120).optional(), when: Cond, then: z.array(Op).max(20).optional(),
    note: z.string().max(600).optional(), closing: z.string().max(240).optional(), repeat: z.boolean().optional(), enabled: z.boolean().optional(),
}).refine(r => (r.then?.length ?? 0) > 0 || !!r.note, 'a rule needs then or note');
type Rule = z.infer<typeof Rule>;
const Log = z.strictObject({ at: z.string(), rule: z.string(), owner: z.string().nullable(), errors: z.array(z.string().max(300)).max(20) });
const PARAM = /^[a-z][a-zA-Z0-9]{0,23}$/;
const Happening = z.strictObject({
    id: z.string().regex(/^[a-z0-9][a-z0-9-]{1,40}$/), label: z.string().max(80).optional(), describe: z.string().min(1).max(300), ops: z.array(Op).min(1).max(30),
    params: z.array(z.string().regex(PARAM)).max(12).optional(), cooldown: z.number().min(0).max(10_080).optional(),
});
type Happening = z.infer<typeof Happening>;
const State = z.strictObject({
    rules: z.array(Rule).max(200), capacity: Cond.nullable(), happenings: z.array(Happening).max(100), runs: z.record(z.string(), z.string()),
    // true: holds and has fired; false: was true, may fire again; 'done': fired and will not again.
    seen: z.record(z.string(), z.union([z.boolean(), z.literal('done')])), log: z.array(Log).max(60),
});
type State = z.infer<typeof State>;
type Ctx = PlanCtx<State>;
const LOG_MAX = 60;

// ---------- conditions ----------
type Named = { id: string; name: string };
const low = (v: unknown) => String(v ?? '').trim().toLowerCase();
/** By id, else by name, case ignored (and a person by first name, as v1 did). */
function lookup<T extends Named>(xs: readonly T[], ref: unknown, firstName = false): T | undefined {
    const r = low(ref);
    return xs.find(x => x.id === ref) ?? xs.find(x => low(x.name) === r) ?? (firstName ? xs.find(x => low(x.name).split(/\s+/)[0] === r) : undefined);
}
const has = (r: Reader, m: string) => r.has(m);
const people = (r: Reader) => r.select<Named[]>('actor', 'all');
const player = (r: Reader) => (has(r, 'scene') ? r.select<string | null>('scene', 'player') : null);
function who(r: Reader, ref: unknown, owner: string | null): string | null {
    if (ref === '*' || ref === '{{owner}}') return owner;
    if (ref === '{{player}}') return player(r);
    return lookup(people(r), ref, true)?.id ?? null;
}
type Range = { atLeast?: number; below?: number; equals?: number };
const cmp = (v: number, c: Range) => (c.atLeast === undefined || v >= c.atLeast) && (c.below === undefined || v < c.below) && (c.equals === undefined || v === c.equals);
const list = (v: unknown) => ([] as unknown[]).concat(v);
const toMs = (t: string) => Date.parse(`${t}Z`);
const norm = (t: string) => (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(t) ? `${t}:00` : t);

/** Does the condition hold (for this owner)? Unknown names make it false; it never throws. */
export function holds(r: Reader, c: unknown, owner: string | null = null): boolean {
    try { return test(r, c as Record<string, any>, owner); } catch { return false; }
}
function test(r: Reader, c: Record<string, any>, owner: string | null): boolean {
    if (!c || typeof c !== 'object') return false;
    if (c['all']) return list(c['all']).every(x => test(r, x as never, owner));
    if (c['any']) return list(c['any']).some(x => test(r, x as never, owner));
    if (c['not']) return !test(r, c['not'], owner);
    const now = r.select<string>('clock', 'at');
    if (c['meter']) {
        if (!has(r, 'meter')) return false;
        const def = r.select<{ id: string; scope: string; rest: number } | null>('meter', 'def', c['meter']);
        if (!def) return false;
        const id = def.scope === 'world' ? 'world' : who(r, c['owner'] ?? '*', owner);
        if (!id) return false;
        return cmp(r.select<number | null>('meter', 'value', id, def.id) ?? def.rest, c);
    }
    if (c['after'] || c['before']) {
        if (c['after'] && toMs(now) < toMs(norm(c['after']))) return false;
        if (c['before'] && toMs(now) >= toMs(norm(c['before']))) return false;
        return true;
    }
    if (c['hour']) {
        const h = new Date(toMs(now)).getUTCHours(), { from, to } = c['hour'];
        return from <= to ? h >= from && h < to : h >= from || h < to;
    }
    if (c['weekday'] !== undefined) return list(c['weekday']).includes(new Date(toMs(now)).getUTCDay());
    if (c['debt']) {
        if (!has(r, 'money')) return false;
        const d = lookup(r.select<Array<Named & { cents: number; due: string | null }>>('money', 'debts'), c['debt']);
        if (!d) return c['missing'] === true;
        if (c['overdue'] && !(d.due && toMs(now) >= toMs(d.due) && d.cents > 0)) return false;
        if (c['dueWithinHours'] != null) {
            const left = d.due ? (toMs(d.due) - toMs(now)) / 60000 : Infinity;
            if (!(d.cents > 0 && left > 0 && left <= c['dueWithinHours'] * 60)) return false;
        }
        return cmp(d.cents, c);
    }
    if (c['account']) {
        if (!has(r, 'money')) return false;
        const a = lookup(r.select<Array<Named & { cents: number }>>('money', 'accounts'), c['account']);
        return !!a && cmp(a.cents, c);
    }
    if (c['event']) {
        if (!has(r, 'schedule')) return false;
        const e = lookup(r.select<Array<Named & { status: string }>>('schedule', 'all'), c['event']);
        return !!e && (c['status'] === undefined || list(c['status']).includes(e.status));
    }
    if (c['cycle']) {
        if (!has(r, 'cycle')) return false;
        const cy = lookup(r.select<Named[]>('cycle', 'all'), c['cycle']);
        const p = cy && r.select<{ day: number; phase: { name: string } | null } | null>('cycle', 'phase', cy.id, now);
        if (!p) return false;
        if (c['dayFrom'] !== undefined && p.day < c['dayFrom']) return false;
        if (c['dayTo'] !== undefined && p.day > c['dayTo']) return false;
        return c['phase'] === undefined || p.phase?.name === c['phase'];
    }
    if (c['mark']) {
        if (!has(r, 'mark')) return false;
        const on = c['on'] === '*' || c['on'] === undefined ? owner : (who(r, c['on'], owner)
            ?? (has(r, 'item') ? lookup(r.select<Named[]>('item', 'all'), c['on'])?.id : undefined)
            ?? lookup(r.select<Named[]>('place', 'all'), c['on'])?.id) ?? null;
        const want = low(c['mark']);
        return r.select<Array<{ on: { id: string }; what: string }>>('mark', 'all').some(m => m.on.id === on && m.what.toLowerCase().includes(want));
    }
    if (c['deal']) {
        if (!has(r, 'consent')) return false;
        const d = lookup(r.select<Named[]>('consent', 'deals'), c['deal']);
        return !!d && (c['status'] === undefined || list(c['status']).includes(r.select<string>('consent', 'status', d.id)));
    }
    if (c['thread']) {
        if (!has(r, 'story')) return false;
        const t = lookup(r.select<Array<{ id: string; title: string; status: string }>>('story', 'threads').map(x => ({ ...x, name: x.title })), c['thread']);
        return !!t && (c['status'] === undefined || list(c['status']).includes(t.status));
    }
    if (c['project']) {
        if (!has(r, 'media')) return false;
        const p = lookup(r.select<Array<{ id: string; title: string; stage: string; recording: boolean; sales: number }>>('media', 'projects').map(x => ({ ...x, name: x.title })), c['project']);
        if (!p) return false;
        if (c['stage'] !== undefined && !list(c['stage']).includes(p.stage)) return false;
        if (c['recording'] !== undefined && p.recording !== !!c['recording']) return false;
        if (c['salesAtLeast'] !== undefined && p.sales < Number(c['salesAtLeast'])) return false;
        return true;
    }
    if (c['outlet']) {
        if (!has(r, 'media')) return false;
        const o = lookup(r.select<Array<{ id: string; name: string; registered: boolean; metrics: Record<string, number> }>>('media', 'outlets'), c['outlet']);
        if (!o) return false;
        if (c['registered'] !== undefined && o.registered !== !!c['registered']) return false;
        if (c['metric']) {
            const v = o.metrics[String(c['metric'])] ?? 0;
            if (c['atLeast'] !== undefined && v < Number(c['atLeast'])) return false;
            if (c['below'] !== undefined && v >= Number(c['below'])) return false;
        }
        return true;
    }
    if (c['shoot']) {
        if (!has(r, 'media')) return false;
        const shoots = Object.values(r.select<{ shoots: Record<string, { status: string }> }>('media', 'state').shoots);
        const on = shoots.some(x => x.status === 'active'), planned = shoots.some(x => x.status === 'planned');
        return c['shoot'] === 'on' ? on : c['shoot'] === 'planned' ? planned : on || planned;
    }
    if (c['fact']) return has(r, 'knowledge') && !!lookup(r.select<Named[]>('knowledge', 'facts'), c['fact']);
    if (c['char']) {
        const id = who(r, c['char'], owner);
        if (!id) return false;
        const at = r.select<string | null>('place', 'placeOf', id);
        if (c['at']) {
            const place = lookup(r.select<Named[]>('place', 'all'), c['at']);
            if (!place || !at || !r.select<boolean>('place', 'within', at, place.id)) return false;
        }
        if (c['with']) {
            const other = who(r, c['with'], owner);
            if (!other || !at || r.select<string | null>('place', 'placeOf', other) !== at) return false;
        }
        if (c['alone'] && at && people(r).some(p => p.id !== id && r.select<string | null>('place', 'placeOf', p.id) === at)) return false;
        if (c['wearing'] || c['carrying']) {
            if (!has(r, 'item')) return false;
            const want = low(c['wearing'] || c['carrying']);
            const things = r.select<Array<{ id: string; name: string; sort: string; detail: string }>>('item', c['wearing'] ? 'wornBy' : 'carriedBy', id);
            if (!things.some(i => i.id === want || i.name.toLowerCase().includes(want) || i.sort.toLowerCase() === want || i.detail.toLowerCase().includes(want))) return false;
        }
        if (c['wearingNothing'] && has(r, 'item') && r.select<unknown[]>('item', 'wornBy', id).length) return false;
        if (c['inContact'] && !(has(r, 'touch') && r.select<boolean>('touch', 'inAny', id, list(c['inContact']).map(String)))) return false;
        return true;
    }
    if (c['bond']) {
        if (!has(r, 'relation')) return false;
        const [a, b] = list(c['bond'].between ?? []).map(x => who(r, x, owner));
        if (!a || !b || !r.select<unknown>('relation', 'pair', a, b)) return false;
        const held = r.select<string[]>('relation', 'statuses', a, b).map(x => x.toLowerCase());
        return list(c['bond'].status ?? []).some(x => held.includes(low(x)));
    }
    if (c['rel']) {
        if (!has(r, 'relation')) return false;
        const from = who(r, c['rel'].from, owner), to = who(r, c['rel'].to, owner);
        const v = from && to ? r.select<{ values: Record<string, number> } | null>('relation', 'tie', from, to)?.values[c['rel'].key] : undefined;
        return typeof v === 'number' && cmp(v, c['rel']);
    }
    return false;
}
/** A happening's fields: {{name}} becomes its value, an unknown one nothing; {{now…}}, {{player}}, {{owner}} are left for fill. */
function substitute(v: unknown, params: Record<string, string>): unknown {
    if (typeof v === 'string') return v.replace(/\{\{(\w+)\}\}/g, (m, k: string) => (params[k] !== undefined ? params[k]! : ['now', 'player', 'owner', 'ownerName'].includes(k) ? m : ''));
    if (Array.isArray(v)) return v.map(x => substitute(x, params));
    if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, substitute(x, params)]));
    return v;
}
const wildcard = (c: unknown) => JSON.stringify(c ?? {}).includes('"*"');

/** {{owner}}, {{ownerName}}, {{player}}, {{now}}, {{now+90m}}, {{now+2h}}, {{now-30d}} in strings, anywhere in v. */
export function fill(r: Reader, v: unknown, owner: string | null): unknown {
    if (typeof v === 'string') {
        return v.replace(/\{\{(\w+)(?:([+-])(\d+)([mhd]))?\}\}/g, (m, k: string, sign?: string, n?: string, unit?: string) => {
            if (k === 'owner') return owner ?? m;
            if (k === 'ownerName') return (owner && people(r).find(p => p.id === owner)?.name) ?? m;
            if (k === 'player') return player(r) ?? m;
            if (k === 'now') {
                const now = r.select<string>('clock', 'at');
                return sign ? addMinutes(now, Number(n) * (unit === 'h' ? 60 : unit === 'd' ? 1440 : 1) * (sign === '-' ? -1 : 1)) : now;
            }
            return m;
        });
    }
    if (Array.isArray(v)) return v.map(x => fill(r, x, owner));
    if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, fill(r, x, owner)]));
    return v;
}
/** Whose notes reach the story: for a wildcard rule only the people in the scene (and the player). */
function noteOwners(r: Reader, rule: Rule): Array<string | null> {
    if (!wildcard(rule.when)) return [null];
    const me = player(r), here = (has(r, 'scene') ? r.select<string | null>('scene', 'place') : null) ?? (me ? r.select<string | null>('place', 'placeOf', me) : null);
    return people(r).map(p => p.id).filter(id => { const at = r.select<string | null>('place', 'placeOf', id); return !!at && (!here || at === here || id === me); });
}
function lines(r: Reader, s: State, k: 'note' | 'closing'): string[] {
    const out: string[] = [];
    for (const rule of s.rules) {
        if (rule.enabled === false || !rule[k]) continue;
        for (const owner of noteOwners(r, rule)) if (holds(r, rule.when, owner)) out.push(fill(r, rule[k], owner) as string);
    }
    return [...new Set(out)];
}

const mine = (r: Reader) => r.select<State>('rules', 'state');
/** Notes of rules that hold now (for the story's prompt). */
export const ruleNotes = (r: Reader) => (r.has('rules') ? lines(r, mine(r), 'note') : []);
/** Closing lines of rules that hold now: at most three, after the player's message. */
export const ruleClosing = (r: Reader) => (r.has('rules') ? lines(r, mine(r), 'closing').slice(0, 3) : []);
/** Would a yes from this person now need a sober re-check? */
export const impaired = (r: Reader, who: string) => { if (!r.has('rules')) return false; const s = mine(r); return !!s.capacity && holds(r, s.capacity, who); };

const TARGETS = ['actor', 'person', 'place', 'scene', 'posture', 'item', 'clothing', 'clock', 'schedule', 'calendar', 'timer', 'awaiting', 'environment',
    'knowledge', 'memory', 'privacy', 'relation', 'text', 'meter', 'mark', 'cycle', 'fluid', 'physique', 'touch', 'bed', 'substance', 'love', 'consent',
    'money', 'work', 'prices', 'order', 'business', 'gear', 'story', 'media'] as const;

export const rules: ModuleDef<State> = {
    id: 'rules', version: '1.0.0', engine: '^1.0.0',
    summary: 'A campaign\'s rules: when a condition holds, do something once; while it holds, tell the story something. And when someone cannot give a sober yes.',
    requires: { actor: '^1.0.0', clock: '^2.0.0', place: '^1.2.0' },
    optional: Object.fromEntries(TARGETS.filter(t => !['actor', 'clock', 'place'].includes(t)).map(t => [t, '>=1.0.0'])),
    state: State, initial: { rules: [], capacity: null, happenings: [], runs: {}, seen: {}, log: [] },
    commands: {
        'rules.load': {
            summary: 'The campaign\'s rules, capacity condition (none if not given) and happenings (when it is loaded or changed; they replace what was there). A rule switched off by hand stays off.',
            schema: 1, payload: z.strictObject({ rules: z.array(Rule).max(200), capacity: Cond.optional(), happenings: z.array(Happening).max(100).optional() }), permissions: ['owner', 'system'],
            plan: (c: Ctx, p: { rules: Rule[]; capacity?: Record<string, unknown>; happenings?: Happening[] }) => {
                const hs = new Set<string>();
                for (const [i, h] of (p.happenings ?? []).entries()) {
                    if (hs.has(h.id)) return no(`payload.happenings.${i}.id`, `happening "${h.id}" is listed twice`);
                    hs.add(h.id);
                    const bad = h.ops.find(o => !(TARGETS as readonly string[]).includes(o.kind.split('.')[0]!));
                    if (bad) return no(`payload.happenings.${i}.ops`, `a happening cannot ${bad.kind}`);
                }
                const ids = new Set<string>();
                for (const [i, r] of p.rules.entries()) {
                    if (ids.has(r.id)) return no(`payload.rules.${i}.id`, `rule "${r.id}" is listed twice`);
                    ids.add(r.id);
                    const bad = (r.then ?? []).find(o => !(TARGETS as readonly string[]).includes(o.kind.split('.')[0]!));
                    if (bad) return no(`payload.rules.${i}.then`, `a rule cannot ${bad.kind}`);
                }
                const off = new Set(c.state.rules.filter(r => r.enabled === false).map(r => r.id));
                const next = p.rules.map(r => (off.has(r.id) ? { ...r, enabled: false } : r));
                return { events: [{ type: 'rules.loaded', data: { rules: next, capacity: p.capacity ?? null, happenings: p.happenings ?? [] } }] };
            },
        },
        'rules.enable': {
            summary: 'Switch a rule on or off. By hand only.',
            schema: 1, payload: z.strictObject({ rule: z.string().min(1), enabled: z.boolean().optional() }), permissions: ['owner', 'player', 'system'],
            plan: (c: Ctx, p: { rule: string; enabled?: boolean }) => {
                const r = c.state.rules.find(x => x.id === p.rule);
                if (!r) return no('payload.rule', `Unknown rule "${p.rule}"`, 'not_found');
                if (p.enabled === undefined) return {};
                return { events: [{ type: 'rules.enabled', data: { rule: r.id, enabled: p.enabled } }] };
            },
        },
        'rules.capacity': {
            summary: 'When someone cannot give a sober yes (a condition, checked for the person answering); without one, never. From the campaign or by hand.',
            schema: 1, payload: z.strictObject({ when: Cond.optional() }), permissions: ['owner', 'system'],
            plan: (_c: Ctx, p: { when?: Record<string, unknown> }) => ({ events: [{ type: 'rules.capacitySet', data: { when: p.when ?? null } }] }),
        },
        'rules.run': {
            summary: 'Check one rule now (the engine, after each turn, rule by rule): where its condition has just turned true, its operations run.',
            schema: 1, payload: z.strictObject({ rule: z.string().min(1) }), permissions: ['system'],
            plan: (c: Ctx, p: { rule: string }) => {
                const rule = c.state.rules.find(x => x.id === p.rule);
                if (!rule) return no('payload.rule', `Unknown rule "${p.rule}"`, 'not_found');
                if (rule.enabled === false) return {};
                const seen: Record<string, boolean | 'done'> = {}, proposals: Operation[] = [], fired: Array<string | null> = [];
                for (const owner of wildcard(rule.when) ? people(c.read).map(x => x.id) : [null]) {
                    const key = owner ? `${rule.id}|${owner}` : rule.id, now = holds(c.read, rule.when, owner), was = c.state.seen[key];
                    if (now && was !== true) {
                        seen[key] = true;
                        if (was === 'done' && !rule.repeat) continue;
                        if (!rule.then?.length) continue;
                        proposals.push(...(fill(c.read, rule.then, owner) as Operation[]));
                        fired.push(owner);
                    } else if (!now && was === true) seen[key] = rule.repeat ? false : 'done';
                }
                if (!Object.keys(seen).length) return {};
                const at = c.read.select<string>('clock', 'at');
                return { events: [{ type: 'rules.checked', data: { seen, fired: fired.map(owner => ({ at, rule: rule.id, owner, errors: [] })) } }], proposals };
            },
        },
        'rules.happen': {
            summary: 'A happening the campaign defines (by its id or label), with its fields (who: a person). From the story, one with a cooldown is refused if it happened that recently.',
            schema: 1, payload: z.strictObject({ id: z.string().min(1).max(80), params: z.record(z.string(), z.union([z.string(), z.number()])).optional() }), permissions: ['owner', 'player', 'system', 'model'],
            plan: (c: Ctx, p: { id: string; params?: Record<string, string | number> }) => {
                const def = c.state.happenings.find(h => h.id === p.id || h.label?.toLowerCase() === p.id.toLowerCase());
                if (!def) return no('payload.id', `Unknown happening "${p.id}"`, 'not_found');
                const params: Record<string, string> = {};
                for (const [k, v] of Object.entries(p.params ?? {})) {
                    if (!PARAM.test(k)) continue;
                    const s = String(v);
                    if (s.length > 100 || /[{}]/.test(s)) return no(`payload.params.${k}`, `Bad value for ${k}`);
                    params[k] = s;
                }
                // The story named only who it landed on: the one person in an act with them is who it was.
                if (params['who'] === undefined && params['on'] !== undefined && JSON.stringify(def.ops).includes('{{who}}') && c.read.has('touch')) {
                    const on = lookup(people(c.read), params['on'], true)?.id;
                    const partners = [...new Set(c.read.select<Array<{ a: string; b: string }>>('touch', 'acts').filter(x => x.a === on || x.b === on).map(x => (x.a === on ? x.b : x.a)))];
                    if (on && partners.length === 1) params['who'] = partners[0]!;
                }
                let owner: string | null = null;
                if (params['who'] !== undefined) {
                    const w = lookup(people(c.read), params['who'], true);
                    if (!w) return no('payload.params.who', `Unknown character "${params['who']}"`, 'not_found');
                    owner = w.id; params['who'] = w.id; params['whoName'] = w.name;
                }
                for (const need of def.params ?? []) if (params[need] === undefined) return no(`payload.params.${need}`, `"${def.id}" needs ${need}`);
                const key = `${def.id}:${owner ?? '*'}`, now = c.read.select<string>('clock', 'at'), last = c.state.runs[key];
                if (c.role === 'model' && def.cooldown && last && Math.abs(toMs(now) - toMs(last)) / 60000 < def.cooldown) return no('payload.id', `"${def.label ?? def.id}" already happened ${Math.round(Math.abs(toMs(now) - toMs(last)) / 60000)} min ago`);
                const ops = fill(c.read, substitute(def.ops, params), owner) as Operation[];
                return { events: [{ type: 'rules.happened', data: { key, at: now } }], proposals: ops };
            },
        },
        'rules.failed': {
            summary: 'A rule\'s operations were refused (the engine): it is logged, and stays as it was.',
            schema: 1, payload: z.strictObject({ rule: z.string().min(1), errors: z.array(z.string().max(300)).min(1).max(20) }), permissions: ['system'],
            plan: (c: Ctx, p: { rule: string; errors: string[] }) => ({ events: [{ type: 'rules.checked', data: { seen: {}, fired: [{ at: c.read.select<string>('clock', 'at'), rule: p.rule, owner: null, errors: p.errors }] } }] }),
        },
    },
    events: {
        'rules.loaded': {
            summary: 'The campaign\'s rules and happenings are as given.', data: z.strictObject({ rules: z.array(Rule), capacity: Cond.nullable(), happenings: z.array(Happening) }),
            reduce: (s, d: { rules: Rule[]; capacity: Record<string, unknown> | null; happenings: Happening[] }) => ({ ...s, rules: d.rules, capacity: d.capacity, happenings: d.happenings }),
        },
        'rules.happened': {
            summary: 'A happening happened (for its cooldown).', data: z.strictObject({ key: z.string(), at: z.string() }),
            reduce: (s, d: { key: string; at: string }) => ({ ...s, runs: { ...s.runs, [d.key]: d.at } }),
        },
        'rules.enabled': {
            summary: 'A rule is on or off.', data: z.strictObject({ rule: z.string(), enabled: z.boolean() }),
            reduce: (s, d: { rule: string; enabled: boolean }) => ({ ...s, rules: s.rules.map(r => (r.id === d.rule ? { ...r, enabled: d.enabled } : r)) }),
        },
        'rules.capacitySet': {
            summary: 'When someone cannot give a sober yes.', data: z.strictObject({ when: Cond.nullable() }),
            reduce: (s, d: { when: Record<string, unknown> | null }) => ({ ...s, capacity: d.when }),
        },
        'rules.checked': {
            summary: 'Which rules hold now, and which fired.', data: z.strictObject({ seen: z.record(z.string(), z.union([z.boolean(), z.literal('done')])), fired: z.array(Log) }),
            reduce: (s, d: { seen: State['seen']; fired: State['log'] }) => ({ ...s, seen: { ...s.seen, ...d.seen }, log: [...s.log, ...d.fired].slice(-LOG_MAX) }),
        },
    },
    selectors: {
        state: s => s,
    },
    invariants: s => { const ids = s.rules.map(r => r.id); return ids.filter((x, i) => ids.indexOf(x) !== i).map(x => `rule ${x} is listed twice`); },
    modelView: () => ({}), modelFields: [],
    examples: (() => {
        const tired = { id: 'tired-note', when: { meter: 'Energy', owner: '*', below: 20 }, note: '{{ownerName}} is exhausted.' };
        const payday = { id: 'payday', when: { after: '2026-01-02T09:00:00' }, then: [op('clock.advance', { minutes: 1 })] };
        return [
            { name: 'a campaign\'s rules', ops: [op('rules.load', { rules: [tired, payday], capacity: { meter: 'Drunk', owner: '*', atLeast: 60 } })], expect: 'ok' as const },
            { name: 'a rule may only act through the story\'s own modules', ops: [op('rules.load', { rules: [{ id: 'x1', when: { after: '2026-01-02T09:00:00' }, then: [op('rules.load', { rules: [] })] }] })], expect: 'refused' as const },
            { name: 'switch a rule off by hand', setup: [op('rules.load', { rules: [tired] })], ops: [op('rules.enable', { rule: 'tired-note', enabled: false })], expect: 'ok' as const },
            { name: 'no such rule', ops: [op('rules.enable', { rule: 'nope', enabled: false })], expect: 'not_found' as const },
            { name: 'the story cannot switch rules', role: 'model' as const, setup: [op('rules.load', { rules: [tired] })], ops: [op('rules.enable', { rule: 'tired-note', enabled: false })], expect: 'forbidden' as const },
            { name: 'only the engine runs a rule', setup: [op('rules.load', { rules: [payday] })], ops: [op('rules.run', { rule: 'payday' })], expect: 'forbidden' as const },
            { name: 'only the engine logs a refused rule', ops: [op('rules.failed', { rule: 'payday', errors: ['clock.advance: refused'] })], expect: 'forbidden' as const },
            { name: 'a shower happens', setup: [op('actor.create', { name: 'Robin' }), op('rules.load', { rules: [], happenings: [{ id: 'shower', describe: 'someone showers', params: ['who'], cooldown: 60, ops: [op('clock.advance', { minutes: 15 })] }] })], ops: [op('rules.happen', { id: 'shower', params: { who: 'Robin' } })], expect: 'ok' as const },
            { name: 'a happening needs its fields', setup: [op('rules.load', { rules: [], happenings: [{ id: 'shower', describe: 'someone showers', params: ['who'], ops: [op('clock.advance', { minutes: 15 })] }] })], ops: [op('rules.happen', { id: 'shower' })], expect: 'refused' as const },
            { name: 'a sober yes, by hand', ops: [op('rules.capacity', { when: { meter: 'Drunk', owner: '*', atLeast: 60 } })], expect: 'ok' as const },
        ];
    })(),
};

/** Rules 1.1.0 (P08.2): the capacity condition is checked when a yes is given, and tells consent 1.1.0 (see there). */
export const rules110: ModuleDef<State> = {
    ...rules, version: '1.1.0',
    summary: 'A campaign\'s rules: when a condition holds, do something once; while it holds, tell the story something. A yes given while someone cannot give a sober one is marked to be asked again.',
    optional: { ...rules.optional, consent: '^1.1.0' },
    hooks: [...(rules.hooks ?? []), {
        on: 'consent.deal_set', summary: 'A yes just given by someone who cannot give a sober one is to be asked again.',
        react: (c, d: { id: string; responses: Record<string, { answer: string; at: string | null; impaired: boolean }> }) => {
            const now = c.read.select<string>('clock', 'at');
            return Object.entries(d.responses).filter(([who, r]) => r.answer === 'yes' && !r.impaired && r.at === now && impaired(c.read, who)).map(([who]) => op('consent.impair', { deal: d.id, who }));
        },
    }],
    migration: { summary: 'Up from 1.0.0 and down again: the same rules.', up: (prev: unknown) => structuredClone(prev), down: (cur: unknown) => structuredClone(cur) },
};
