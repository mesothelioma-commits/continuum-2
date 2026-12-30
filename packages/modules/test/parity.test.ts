// P06 differential parity: every scenario in parity/<family>.json runs here through the v2 modules, step by step, and is
// compared with what the frozen legacy engine (Continuum Next 0.99.160) did, as recorded in fixtures/parity/<family>.json
// by tools/p06/legacy-record.mjs. Each step must be accepted or refused as v1 did it, unless the scenario records a
// deliberate difference (differs, with the reason and the v2 outcome); each observation (places, doors, people, things,
// clothing, answers to questions about space) must be equal, by names. A scenario edited without recording it again
// fails, as does a family whose listed legacy operations are not all exercised. Each scenario's recorded events, replayed
// by the reducers alone, must rebuild the world the plans produced.
import { fingerprint } from './compare.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { changeBundle, plan, reduceEvent, runtime, type Bundle, type ModuleEvent, type Operation, type Role, type World } from '@cn2/core';
import { CATALOG, goalConflicts, goalOptions, expectedMl, markWet, space, when, willingness } from '../src/index.ts';

const ROOT = new URL('../../../', import.meta.url);
export const P06_BUNDLE: Bundle = [
    { id: 'actor', version: '1.1.0' }, { id: 'clock', version: '2.0.0' }, { id: 'place', version: '1.2.1' }, { id: 'item', version: '2.1.0' },
    { id: 'posture', version: '1.1.0' }, { id: 'scene', version: '1.0.0' }, { id: 'clothing', version: '1.1.0' }, { id: 'person', version: '1.0.0' },
    { id: 'schedule', version: '1.0.0' }, { id: 'calendar', version: '1.0.0' }, { id: 'timer', version: '1.0.0' }, { id: 'await', version: '1.0.0' }, { id: 'environment', version: '1.0.0' },
    { id: 'knowledge', version: '1.0.0' }, { id: 'memory', version: '1.0.0' }, { id: 'privacy', version: '1.0.0' },
    { id: 'relation', version: '1.0.0' }, { id: 'love', version: '1.0.0' }, { id: 'consent', version: '1.0.0' }, { id: 'text', version: '1.0.0' },
    { id: 'meter', version: '1.1.0' }, { id: 'mark', version: '1.0.0' }, { id: 'cycle', version: '1.0.0' }, { id: 'fluid', version: '1.0.0' },
    { id: 'physique', version: '1.0.0' }, { id: 'touch', version: '1.0.0' }, { id: 'bed', version: '1.0.0' }, { id: 'substance', version: '1.0.0' },
    { id: 'money', version: '1.1.0' }, { id: 'work', version: '1.0.0' }, { id: 'prices', version: '1.0.0' }, { id: 'order', version: '1.1.0' }, { id: 'business', version: '1.1.0' }, { id: 'gear', version: '1.1.0' },
    { id: 'rules', version: '1.0.0' }, { id: 'voice', version: '1.0.0' }, { id: 'skill', version: '1.0.0' }, { id: 'habit', version: '1.0.0' }, { id: 'notes', version: '1.0.0' }, { id: 'game', version: '1.0.0' },
    { id: 'resident', version: '1.0.0' }, { id: 'trait', version: '1.0.0' }, { id: 'goal', version: '1.0.0' }, { id: 'profile', version: '1.0.0' }, { id: 'story', version: '1.0.0' }, { id: 'city', version: '1.0.0' }, { id: 'travel', version: '1.0.0' }, { id: 'floorplan', version: '1.0.0' }, { id: 'hours', version: '1.0.0' }, { id: 'encounter', version: '1.0.0' }, { id: 'media', version: '1.0.0' },
];

/** P07 families (senses): knowledge and memory 1.1.0, and the senses module. */
export const P07_BUNDLE: Bundle = [...P06_BUNDLE.map(b => (b.id === 'knowledge' || b.id === 'memory' ? { ...b, version: '1.1.0' } : b)), { id: 'senses', version: '1.0.0' }];

/** P09 families: the living world's module versions. */
const P09_VERSIONS: Record<string, string> = { resident: '1.1.0', city: '1.1.0', hours: '1.1.0', goal: '1.1.0' };
export const P09_BUNDLE: Bundle = [...P06_BUNDLE.map(b => (P09_VERSIONS[b.id] ? { ...b, version: P09_VERSIONS[b.id]! } : b)), { id: 'queue', version: '1.0.0' }, { id: 'tier', version: '1.0.0' }];

type Step = { legacy: { op: string }; src: string; role: Role; v2: Operation[]; differs?: string; v2expect?: 'ok' | 'refused'; v2seen?: Record<string, unknown>; observe?: string[]; ask?: Array<Record<string, string>>; note?: string };
type Spec = { family: string; ops: string[]; bundle?: 'P07' | 'P09'; scenarios: Array<{ name: string; steps: Step[] }> };
type Recorded = { family: string; source: string; scenarios: string; recorded: Array<{ name: string; steps: Array<{ ok: boolean; code?: string; reason?: string; seen?: Record<string, unknown> }> }> };

/** A reader over a whole world: every installed module's selectors. */
export function readerOf(bundle: Bundle, world: World): space.Ask {
    const rt = runtime(CATALOG, bundle);
    return {
        has: m => rt.active.has(m),
        select: <T>(m: string, s: string, ...a: unknown[]): T => {
            const x = rt.active.get(m);
            if (!x) throw new Error(`module ${m} is not installed`);
            return x.def.selectors[s]!(world[m], ...a) as T;
        },
    };
}

type Holder = { kind: string; id: string } | null;
type Thing = { id: string; name: string; sort: string; detail: string; condition: string; owner: string | null; qty: number; unit?: string; capacity?: number; open?: boolean; holder: Holder; inHand?: number; pocketed?: true; lent?: { to: string; by: string }; tentative?: unknown };
type PlaceRec = { id: string; name: string; parent: string | null; sort: string; detail: string; seats?: number; reach?: string[]; hidden?: true };
const sortJson = <T>(xs: T[]) => xs.sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)));

/** The same observation as tools/p06/legacy-record.mjs makes of the legacy state, made of the v2 world. */
export function observe(r: space.Ask, keys: readonly string[], asks?: ReadonlyArray<Record<string, string>>): Record<string, unknown> {
    const actors = r.select<Array<{ id: string; name: string }>>('actor', 'all');
    const aname = (id: string | null) => (id === null ? null : r.select<{ name: string } | null>('actor', 'get', id)?.name ?? `?${id}`);
    const pname = (id: string | null) => (id === null ? null : r.select<{ name: string } | null>('place', 'get', id)?.name ?? `?${id}`);
    const iname = (id: string) => r.select<{ name: string } | null>('item', 'get', id)?.name ?? `?${id}`;
    const holder = (h: Holder) => (!h ? 'nowhere' : h.kind === 'place' ? `place:${pname(h.id)}` : h.kind === 'in' || h.kind === 'on' ? `${h.kind}:${iname(h.id)}` : `${h.kind}:${aname(h.id)}`);
    const now = r.has('clock') ? r.select<number>('clock', 'now') : null;
    const acname = (id: string) => r.select<{ name: string } | null>('money', 'account', id)?.name ?? `?${id}`;
    const find = (table: Array<{ id: string; name: string }>, name: string) => table.find(x => x.name === name)?.id ?? '';
    const OBSERVE: Record<string, () => unknown> = {
        places: () => sortJson(r.select<PlaceRec[]>('place', 'all').map(p => ({
            name: p.name, parent: pname(p.parent), sort: p.sort, ...(p.detail ? { detail: p.detail } : {}), ...(p.seats !== undefined ? { seats: p.seats } : {}),
            ...(p.reach ? { reach: p.reach.map(x => pname(x)).sort() } : {}), ...(p.hidden ? { hidden: true } : {}),
        }))),
        doors: () => sortJson(r.select<Array<{ a: string; b: string; name: string; kind: string; state: string; see: string; sound: string }>>('place', 'doors').map(d => ({ between: [pname(d.a), pname(d.b)].sort(), name: d.name, kind: d.kind, state: d.state, see: d.see, sound: d.sound }))),
        map: () => {
            const m = r.select<{ districts: Record<string, unknown>; streets: unknown[]; traffic?: string } | null>('place', 'map');
            return m ? { districts: Object.fromEntries(Object.entries(m.districts).map(([k, v]) => [pname(k), v])), streets: m.streets, ...(m.traffic ? { traffic: m.traffic } : {}) } : null;
        },
        people: () => Object.fromEntries(actors.map(a => {
            const p = r.has('posture') ? r.select<Record<string, string> | null>('posture', 'get', a.id) ?? {} : {};
            return [a.name, {
                place: pname(r.select<string | null>('place', 'placeOf', a.id)),
                ...Object.fromEntries(['pose', 'legs', 'facing', 'distance'].filter(k => p[k]).map(k => [k, p[k]])),
                ...(p['to'] ? { to: aname(p['to']) } : {}), ...(p['seat'] ? { seat: pname(p['seat']) } : {}),
            }];
        })),
        scene: () => ({ place: pname(r.select<string | null>('scene', 'place')), summary: r.select<string>('scene', 'summary') }),
        items: () => sortJson(r.select<Thing[]>('item', 'all').map(i => {
            const g = r.has('clothing') ? r.select<{ covers?: string[]; sheer?: boolean } | null>('clothing', 'garment', i.id) : null;
            return {
                name: i.name, holder: holder(i.holder), owner: aname(i.owner), qty: i.qty,
                ...(i.sort ? { sort: i.sort } : {}), ...(i.detail ? { detail: i.detail } : {}), ...(i.condition ? { condition: i.condition } : {}),
                ...(i.unit ? { unit: i.unit } : {}), ...(i.capacity !== undefined ? { capacity: i.capacity } : {}), ...(i.open !== undefined ? { open: i.open } : {}),
                ...(i.inHand ? { inHand: i.inHand } : {}), ...(i.pocketed ? { pocketed: true } : {}),
                ...(i.lent ? { lent: { to: aname(i.lent.to), by: aname(i.lent.by) } } : {}),
                ...(i.tentative ? { picked: true } : {}), ...(g?.covers ? { covers: g.covers } : {}), ...(g?.sheer !== undefined ? { sheer: g.sheer } : {}),
            };
        })),
        dress: () => Object.fromEntries(actors.map(a => [a.name, r.select('clothing', 'exposure', a.id, r.select<Thing[]>('item', 'wornBy', a.id), now)])),
        prefs: () => Object.fromEntries(actors.filter(a => r.select('clothing', 'pref', a.id)).map(a => [a.name, r.select('clothing', 'pref', a.id)])),
        outfits: () => {
            const c = r.select<{ on: boolean; auto: boolean }>('clothing', 'config');
            return { on: c.on, auto: c.auto, tried: Object.keys(r.select<Record<string, unknown>>('clothing', 'tried')).map(a => aname(a)).sort() };
        },
        clock: () => ({ now: at(), paused: r.select<boolean>('clock', 'paused'), weather: r.select<{ text: string }>('environment', 'weather').text }),
        plans: () => sortJson(r.select<Array<{ name: string; at: string; status: string; detail: string }>>('schedule', 'all').map(e => ({ title: e.name, at: e.at, status: e.status, detail: e.detail }))),
        calendar: () => sortJson(r.select<Array<Record<string, unknown> & { name: string; place: string | null; cancelled?: string[] }>>('calendar', 'all').map(e => ({
            title: e.name, when: e['when'], ...(e['from'] ? { from: e['from'] } : {}), ...(e['to'] ? { to: e['to'] } : {}), place: pname(e.place), about: e['about'],
            ...(e['price'] ? { price: e['price'] } : {}), ...(e.cancelled?.length ? { cancelled: e.cancelled } : {}),
        }))),
        climate: () => r.select('environment', 'climate'),
        timers: () => r.select<Array<{ what: string; minutes: number; until: string; overAfter?: number; done: string; over: string; who: string | null; status: string }>>('timer', 'at', at()).map(t => ({
            what: t.what, minutes: t.minutes, until: t.until, ...(t.overAfter !== undefined ? { overAfter: t.overAfter } : {}), done: t.done, over: t.over, who: aname(t.who), status: t.status,
        })),
        light: () => {
            const ls = r.select<Record<string, { own?: string; now?: string }>>('environment', 'lights');
            return Object.fromEntries(Object.entries(ls).map(([id, l]) => [pname(id), l]).sort());
        },
        waits: () => waits(false),
        waitsChosen: () => waits(true),
        // Who knows each fact (P07.2): v1 kept how they learned it apart from the fact; v2 keeps it in the fact.
        knows: () => Object.fromEntries(r.select<Array<{ name: string; knownBy: 'all' | string[] }>>('knowledge', 'facts').map(f => [f.name, f.knownBy === 'all' ? 'all' : f.knownBy.map(k => aname(k)).sort()] as [string, unknown]).sort((a, b) => a[0].localeCompare(b[0]))),
        facts: () => {
            const scene = r.has('scene') ? r.select<string | null>('scene', 'place') : null;
            type F = { id: string; name: string; knownBy: 'all' | string[]; tags: string[]; keys: string[]; played: boolean; about?: string; zone?: string; until?: string; scene?: string | null; learned?: Record<string, { from?: string; how?: string; at: string }> };
            return sortJson(r.select<F[]>('knowledge', 'facts').map(f => ({
                text: f.name, knownBy: f.knownBy === 'all' ? 'all' : f.knownBy.map(k => aname(k)).sort(), tags: f.tags, keys: f.keys, played: f.played,
                ...(f.about ? { about: aname(f.about) } : {}), ...(f.zone ? { zone: f.zone } : {}), ...(f.until ? { until: f.until } : {}),
                ...(f.scene !== undefined ? { scene: pname(f.scene) } : {}), live: r.select<boolean>('knowledge', 'live', f.id, scene, at()),
                ...(f.learned ? { learned: Object.fromEntries(Object.entries(f.learned).map(([k, v]) => [aname(k), { ...(v.from ? { from: aname(v.from) } : {}), ...(v.how ? { how: v.how } : {}), at: v.at }]).sort()) } : {}),
            })));
        },
        beliefs: () => sortJson(r.select<Array<{ who: string; name: string; certainty: string; source: string; wrong: boolean | null; truth: string; fact: string | null; from?: string; outdated?: true }>>('knowledge', 'beliefs').map(b => ({
            who: aname(b.who), text: b.name, certainty: b.certainty, source: b.source, wrong: b.wrong, truth: b.truth,
            fact: b.fact ? r.select<{ name: string } | null>('knowledge', 'fact', b.fact)?.name ?? `?${b.fact}` : null, ...(b.from ? { from: aname(b.from) } : {}), ...(b.outdated ? { outdated: true } : {}),
        }))),
        memories: () => r.select<Array<{ name: string; weight: number; at: string; about?: string[]; event?: string; pinned?: true; archived?: true; archivedAt?: string; autoArchived?: true; again?: number; lastAt?: string }>>('memory', 'all').map(m => ({
            text: m.name, weight: m.weight, at: m.at, ...(m.about ? { about: m.about.map(k => aname(k)) } : {}), ...(m.event ? { event: r.select<{ name: string } | null>('schedule', 'get', m.event)?.name ?? `?${m.event}` } : {}),
            ...(m.pinned ? { pinned: true } : {}), ...(m.archived ? { archived: true, archivedAt: m.archivedAt } : {}), ...(m.autoArchived ? { autoArchived: true } : {}),
            ...(m.again ? { again: m.again } : {}), ...(m.lastAt ? { lastAt: m.lastAt } : {}),
        })),
        memoryPolicy: () => r.select('memory', 'policy'),
        privacy: () => Object.fromEntries(Object.entries(r.select<Record<string, unknown>>('privacy', 'all')).map(([k, v]) => [aname(k), v]).sort()),
        relationships: () => Object.fromEntries(r.select<Array<{ from: string; to: string; summary: string; values: Record<string, number> }>>('relation', 'ties').map(x => [`${aname(x.from)}>${aname(x.to)}`, { summary: x.summary, values: x.values }]).sort()),
        bonds: () => Object.fromEntries(r.select<Array<{ a: string; b: string; status: string; since: string | null; because?: string; dropped?: string[]; firsts: unknown[] }>>('relation', 'pairs').map(p => [[aname(p.a), aname(p.b)].sort().join('+'), {
            status: p.status, since: p.since, ...(p.because ? { because: p.because } : {}), ...(p.dropped?.length ? { dropped: p.dropped } : {}), firsts: p.firsts, statuses: r.select('relation', 'statuses', p.a, p.b),
        }]).sort()),
        track: () => r.select('relation', 'track'),
        meters: () => Object.fromEntries(Object.entries(r.select<{ values: Record<string, Record<string, number>> }>('meter', 'state').values).map(([k, v]) => [k === 'world' ? 'world' : aname(k), Object.fromEntries(Object.entries(v).sort())]).sort()),
        meterDefs: () => r.select<Array<{ id: string }>>('meter', 'defs').map(d => Object.fromEntries(Object.entries(d).sort())).sort((a, b) => String(a['id']).localeCompare(String(b['id']))),
        offscreen: () => r.select<{ text: string } | null>('meter', 'offscreen')?.text ?? null,
        substances: () => {
            const x = r.select<{ config: unknown; defs: Record<string, unknown>; levels: Record<string, Record<string, number>>; intake: Record<string, Record<string, unknown>>; profiles: Record<string, Record<string, string>>; stashes: Record<string, { substance: string; stash: string; left: number }> }>('substance', 'state');
            const sortObj = <T,>(o: Record<string, T>) => Object.fromEntries(Object.entries(o).sort());
            return {
                config: x.config, defs: Object.keys(x.defs).sort(),
                levels: Object.fromEntries(Object.entries(x.levels).map(([k, v]) => [aname(k), sortObj(v)]).filter(([, v]) => Object.keys(v as object).length).sort()),
                intake: Object.fromEntries(Object.entries(x.intake).map(([k, v]) => [aname(k), JSON.parse(JSON.stringify(sortObj(v)))]).sort()),
                profiles: Object.fromEntries(Object.entries(x.profiles).map(([k, v]) => [aname(k), sortObj(v)]).sort()),
                stashes: Object.entries(x.stashes).map(([id, v]) => ({ name: r.select<{ name: string } | null>('item', 'get', id)?.name ?? id, substance: v.substance, stash: v.stash, left: v.left })).sort((a, b) => a.name.localeCompare(b.name) || a.left - b.left),
            };
        },
        upkeep: () => r.select('meter', 'upkeep'),
        marks: () => sortJson(r.select<Array<{ on: { kind: 'actor' | 'item' | 'place'; id: string }; what: string; where: string; clearedBy: string[]; expiresAt: string | null; drops?: Array<{ at: string; ml: number }>; fluid?: { who: string; kind: string } }>>('mark', 'all').map(m => ({
            on: m.on.kind === 'actor' ? aname(m.on.id) : r.select<{ name: string } | null>(m.on.kind, 'get', m.on.id)?.name ?? m.on.id, what: m.what, where: m.where, clearedBy: m.clearedBy, expiresAt: m.expiresAt,
            ...(m.drops ? { drops: m.drops, fluid: `${aname(m.fluid!.who)} ${m.fluid!.kind}`, wet: markWet(r, m) } : {}),
        }))),
        contacts: () => sortJson(r.select<Array<{ a: string; b: string; kind: string; until: string }>>('touch', 'contacts').map(c => ({ a: aname(c.a), b: aname(c.b), kind: c.kind, until: c.until }))),
        acts: () => sortJson(r.select<Array<{ a: string; b: string; act: string; label: string; family: string; contact: string | null; position: unknown; mods: unknown[]; until: string }>>('touch', 'acts').map(x => ({ a: aname(x.a), b: aname(x.b), act: x.act, label: x.label, family: x.family, contact: x.contact, position: x.position, mods: x.mods, until: x.until }))),
        bodies: () => Object.fromEntries(Object.entries(r.select<Record<string, { values: Record<string, number>; anatomy?: string[] }>>('physique', 'all')).map(([k, b]) => [aname(k), { values: Object.fromEntries(Object.entries(b.values).sort()), ...(b.anatomy ? { anatomy: b.anatomy } : {}) }]).sort()),
        physical: () => r.select('physique', 'config'),
        bed: () => { const b = r.select<{ config: unknown; profiles: Record<string, unknown>; came: Record<string, string>; current: Record<string, string>; revealed: Record<string, string[]> }>('bed', 'state'); const by = <T>(o: Record<string, T>) => Object.fromEntries(Object.entries(o).map(([k, v]) => [aname(k), v]).sort()); return { config: b.config, profiles: by(b.profiles), came: by(b.came), current: by(b.current), revealed: by(b.revealed) }; },
        fluids: () => Object.fromEntries(Object.entries(r.select<Record<string, Record<string, unknown>>>('fluid', 'all')).map(([k, v]) => [aname(k), v]).sort()),
        fluidLog: () => r.select<Array<{ who: string; kind: string; ml: number; stated: boolean }>>('fluid', 'log').map(x => ({ who: aname(x.who), kind: x.kind, ml: x.ml, stated: x.stated })),
        cycles: () => sortJson(r.select<Array<{ id: string; owner: string; name: string; length: number; day1: string | null; phases: unknown[]; private: boolean }>>('cycle', 'all').map(c => ({
            owner: aname(c.owner), name: c.name, length: c.length, day1: c.day1, phases: c.phases, private: c.private, today: (({ day, phase }: { day: number; phase: { name: string } | null }) => ({ day, phase: phase?.name ?? null }))(r.select('cycle', 'phase', c.id, r.select<string>('clock', 'at')) ?? { day: 0, phase: null }),
        }))),
        texts: () => r.select<Array<{ from: { actor: string } | { name: string }; to: { actor: string } | { name: string }; text: string; at: string; read: boolean }>>('text', 'all').map(x => ({
            from: 'actor' in x.from ? aname(x.from.actor) : x.from.name, to: 'actor' in x.to ? aname(x.to.actor) : x.to.name, text: x.text, at: x.at, read: x.read,
        })),
        love: () => ({ on: r.select<boolean>('love', 'on'), people: Object.fromEntries(Object.entries(r.select<Record<string, unknown>>('love', 'all')).map(([k, v]) => [aname(k), v]).sort()) }),
        deals: () => sortJson(r.select<Array<{ id: string; name: string; by: string; parties: string[]; terms: string[]; responses: Record<string, { answer: string; note: string }> }>>('consent', 'deals').map(d => ({
            title: d.name, by: aname(d.by), parties: d.parties.map(x => aname(x)).sort(), status: r.select<string>('consent', 'status', d.id), terms: d.terms,
            answers: Object.fromEntries(Object.entries(d.responses).map(([k, v]) => [aname(k), v.note ? `${v.answer}: ${v.note}` : v.answer]).sort()),
        }))),
        limits: () => sortJson(r.select<Array<{ who: string; name: string; firm: boolean }>>('consent', 'limits').map(l => ({ who: aname(l.who), text: l.name, firm: l.firm }))),
        stances: () => Object.fromEntries(actors.map(a => [a.name, sortJson(r.select<Array<{ what: string; stance: string; act: string | null; words: string[]; note: string; shifts: Array<{ from: string; to: string; why: string }> }>>('consent', 'stances', a.id).map(x => ({
            what: x.what, stance: x.stance, act: x.act, words: x.words, note: x.note, shifts: x.shifts.map(y => ({ from: y.from, to: y.to, why: y.why })),
        })))]).filter(([, v]) => (v as unknown[]).length).sort()),
        pushes: () => r.select<Array<{ who: string; by: string; what: string; n: number; hard: boolean; ends: boolean }>>('consent', 'pushes').map(p => ({ who: aname(p.who), by: aname(p.by), what: p.what, n: p.n, hard: p.hard, ends: p.ends })),
        // ---- P06.3 money ----
        accounts: () => sortJson(r.select<Array<{ name: string; owner: string | null; cents: number; growth?: unknown }>>('money', 'accounts').map(a => ({ name: a.name, owner: aname(a.owner), cents: a.cents, ...(a.growth ? { growth: a.growth } : {}) }))),
        ledger: () => r.select<Array<{ at: string; account: string; cents: number; memo: string }>>('money', 'ledger').map(e => ({ at: e.at, account: acname(e.account), cents: e.cents, memo: e.memo })),
        debts: () => sortJson(r.select<Array<{ name: string; owner: string | null; cents: number; due: string | null; min?: number | null }>>('money', 'debts').map(d => ({ name: d.name, owner: aname(d.owner), cents: d.cents, due: d.due, min: d.min ?? null }))),
        bills: () => sortJson(r.select<Array<{ name: string; cents: number; every: string; day: number; hour?: number; account?: string | null; autopay?: boolean; debt?: string | null; graceDays?: number; noticeDays?: number; min?: boolean; owner?: string | null; next: string | null; last?: string }>>('money', 'bills').map(b => ({
            name: b.name, cents: b.cents, every: b.every, day: b.day, hour: b.hour ?? null, account: b.account ? acname(b.account) : null, autopay: !!b.autopay,
            debt: b.debt ? r.select<{ debts: Record<string, { name: string }> }>('money', 'state').debts[b.debt]?.name ?? `?${b.debt}` : null,
            graceDays: b.graceDays ?? 0, noticeDays: b.noticeDays ?? 0, min: !!b.min, owner: aname(b.owner ?? null), next: b.next, last: b.last ?? null,
        }))),
        splits: () => sortJson(r.select<Array<{ account: string; shares: Array<{ to: string; pct: number }>; reserveDays: number; kept: number; at: string; last?: { at: string; extra: number; reserve: number; moved: Array<{ to: string; cents: number }> } }>>('money', 'splits').map(sp => ({
            account: acname(sp.account), shares: sp.shares.map(x => ({ to: acname(x.to), pct: x.pct })), reserveDays: sp.reserveDays, kept: sp.kept, at: sp.at,
            last: sp.last ? { at: sp.last.at, extra: sp.last.extra, reserve: sp.last.reserve, moved: sp.last.moved.map(m => ({ to: acname(m.to), cents: m.cents })) } : null,
        }))),
        jobs: () => sortJson(r.select<Array<{ name: string; place: string | null; payCents: number; shiftHours: number | null; schedule: string; about: string; payday: string; open: boolean }>>('work', 'jobs').map(j => ({
            title: j.name, place: pname(j.place), payCents: j.payCents, shiftHours: j.shiftHours, schedule: j.schedule, about: j.about, payday: j.payday, open: j.open,
        }))),
        work: () => Object.fromEntries(Object.entries(r.select<Record<string, Array<{ job: string; since: string; account: string | null; owed: number; shifts: number; last?: string }>>>('work', 'employment')).map(([who, l]) => [aname(who), l.map(e => ({
            job: r.select<{ name: string } | null>('work', 'job', e.job)?.name ?? `?${e.job}`, since: e.since, account: e.account ? acname(e.account) : null, owed: e.owed, shifts: e.shifts, last: e.last ?? null,
        }))]).sort()),
        wagesOwed: () => r.select<Array<{ who: string; title: string; cents: number; since: string }>>('work', 'wagesOwed').map(w => ({ who: aname(w.who), title: w.title, cents: w.cents, since: w.since })),
        prices: () => sortJson(r.select<Array<{ item: string; cents: number; per: string; note?: string; where?: string }>>('prices', 'all').map(p => ({ item: p.item, cents: p.cents, per: p.per, note: p.note ?? '', where: p.where ? pname(p.where) : null }))),
        venues: () => Object.fromEntries(Object.entries(r.select<Record<string, { priceLevel?: string; offers: Record<string, { item: string; cents: number; note?: string }> }>>('prices', 'venues')).map(([place, v]) => [pname(place), {
            priceLevel: v.priceLevel ?? null, offers: Object.fromEntries(Object.entries(v.offers).map(([k, o]) => [k, { item: o.item, cents: o.cents, note: o.note ?? '' }]).sort()),
        }]).sort()),
        orders: () => sortJson(r.select<Array<{ items: string[]; from: string; cents: number; arrives: string; to: string | null; status: string }>>('order', 'all').map(o => ({ items: o.items, from: o.from, cents: o.cents, arrives: o.arrives, to: pname(o.to), status: o.status }))),
        businesses: () => sortJson(r.select<Array<{ name: string; kind: string; handle: string | null; person: string | null; about: string; place: string | null; knownBy: 'all' | string[]; client: string | null; owner?: string; askConvert?: number; viewerRate?: number; tiers: unknown[]; referrals: number; perks: unknown[]; bought: unknown[] }>>('business', 'all').map(b => ({
            name: b.name, kind: b.kind, handle: b.handle, person: b.person, about: b.about, place: pname(b.place), knownBy: b.knownBy === 'all' ? 'all' : b.knownBy.map(k => aname(k)).sort(),
            client: aname(b.client), owner: aname(b.owner ?? null), askConvert: b.askConvert ?? null, viewerRate: b.viewerRate ?? null, tiers: b.tiers, referrals: b.referrals, perks: b.perks, bought: b.bought,
        }))),
        gearDefs: () => sortJson(r.select<unknown[]>('gear', 'defs')),
        gear: () => Object.fromEntries(r.select<Array<{ item: string; profile: string; stats: Record<string, number>; parts: Record<string, unknown>; news: unknown[]; notes?: string; off?: true }>>('gear', 'fitted').map(g => [
            r.select<{ name: string }>('item', 'get', g.item).name, { profile: g.profile, stats: g.stats, parts: g.parts, news: g.news, notes: g.notes ?? null, off: !!g.off },
        ]).sort()),
        ruleset: () => { const x = r.select<{ rules: Array<{ id: string; enabled?: boolean }>; capacity: unknown }>('rules', 'state'); return { rules: x.rules.map(y => ({ id: y.id, enabled: y.enabled !== false })), capacity: x.capacity }; },
        ruleLog: () => r.select<{ log: Array<{ rule: string; owner: string | null; errors: string[] }> }>('rules', 'state').log.map(x => ({ rule: x.rule, owner: x.owner ? aname(x.owner) : null, errors: x.errors.length })),
        notes: () => r.select<string>('notes', 'text'),
        voices: () => Object.fromEntries(actors.map(a => [a.name, r.select<unknown>('voice', 'of', a.id)] as const).filter(([, v]) => v).sort()),
        narration: () => r.select<unknown>('voice', 'narration'),
        skills: () => Object.fromEntries(Object.entries(r.select<{ logs: Record<string, Record<string, unknown>> }>('skill', 'state').logs).map(([k, v]) => [aname(k), v]).sort()),
        tasks: () => r.select<Array<{ id: string }>>('skill', 'tasks').map(x => Object.fromEntries(Object.entries(x).sort())).sort((x, y) => String(x['id']).localeCompare(String(y['id']))),
        tries: () => r.select<{ tries: Array<{ at: string; task: string; who: string; result: string }> }>('skill', 'state').tries.map(x => ({ at: x.at, task: x.task, who: x.who === 'shop' ? 'shop' : aname(x.who), result: x.result })),
        habits: () => { const x = r.select<{ habits: Record<string, Record<string, unknown> & { id: string; who: string; place: string | null }>; log: Record<string, string[]> }>('habit', 'state'); return sortJson(Object.values(x.habits).map(h => ({ ...Object.fromEntries(Object.entries(h).filter(([k]) => k !== 'id').sort()), who: aname(h.who), place: pname(h.place), log: x.log[h.id] ?? [] }))); },
        games: () => { const last = r.select<{ winners: string[] } & Record<string, unknown> | null>('game', 'last'); return { last: last ? { ...last, winners: last.winners.map(aname) } : null, tally: Object.fromEntries(Object.entries(r.select<Record<string, number>>('game', 'tally')).map(([k, n]) => [aname(k), n]).sort()) }; },
        residents: () => sortJson(r.select<Array<Record<string, any>>>('resident', 'all').map(({ id: _id, ...x }) => ({ ...x, home: pname(x['home']), work: pname(x['work']), routine: x['routine'].map((y: Record<string, any>) => ({ ...y, place: pname(y['place']) })) }))),
        population: () => { const p = r.select<{ population: { count: number; seed: string; met: Record<string, string> } | null }>('resident', 'state').population; return p ? { count: p.count, seed: p.seed, met: Object.fromEntries(Object.entries(p.met).map(([n, id]) => [n, r.select<{ name: string }>('resident', 'get', id).name])) } : null; },
        traits: () => Object.fromEntries(Object.entries(r.select<{ traits: Record<string, unknown> }>('trait', 'state').traits).map(([k, v]) => [aname(k), v]).sort()),
        development: () => { const x = r.select<{ dev: Record<string, unknown>; rules: unknown }>('trait', 'state'); return { people: Object.fromEntries(Object.entries(x.dev).map(([k, v]) => [aname(k), v]).sort()), rules: x.rules }; },
        drives: () => Object.fromEntries(Object.entries(r.select<{ drives: Record<string, Record<string, unknown>> }>('trait', 'state').drives).filter(([, v]) => Object.keys(v).length).map(([k, v]) => [aname(k), v]).sort()),
        goals: () => {
            const needs = (n: Record<string, any> | undefined) => (n ? { ...n, ...(n['place'] ? { place: pname(n['place']) } : {}), ...(n['with'] ? { with: n['with'].map(aname) } : {}) } : n);
            return sortJson(r.select<Array<Record<string, any>>>('goal', 'goals').map(({ id: _id, ...g }) => ({ ...g, who: aname(g['who']), ...(g['needs'] ? { needs: needs(g['needs']) } : {}), ...(g['alternatives'] ? { alternatives: g['alternatives'].map((a: Record<string, any>) => ({ ...a, needs: needs(a['needs']) })) } : {}) })));
        },
        away: () => r.select<Array<Record<string, any>>>('goal', 'away').map(({ id: _id, account: _a, items: _i, wears: _w, ...e }) => ({ ...e, who: aname(e['who']), where: pname(e['where']), with: e['with'].map(aname), knownBy: e['knownBy'].map(aname) })),
        outlets: () => {
            const accts = Object.fromEntries(r.select<Array<{ id: string; name: string }>>('money', 'accounts').map(x => [x.id, x.name]));
            const ptitle = (id: string | null) => (id === null ? null : r.select<Array<{ id: string; title: string }>>('media', 'projects').find(p => p.id === id)?.title ?? `?${id}`);
            return Object.fromEntries(r.select<Array<Record<string, any>>>('media', 'outlets').map(({ id: _id, seed: _seed, ...o }) => [o['name'], { ...o, payoutAccount: o['payoutAccount'] === null ? null : accts[o['payoutAccount']] ?? `?${o['payoutAccount']}`, receipts: o['receipts'].map((x: any) => ({ ...x, project: ptitle(x.project) })),
                ...(o['promos'] ? { promos: o['promos'].map((x: any) => (x.project === undefined ? x : { ...x, project: ptitle(x.project) })) } : {}), ...(o['promoSkipped'] ? { promoSkipped: o['promoSkipped'].map((x: any) => ({ ...x, project: ptitle(x.project) })) } : {}),
                ...(o['adSkipped'] ? { adSkipped: o['adSkipped'].map((x: any) => ({ ...x, project: ptitle(x.project) })) } : {}), ...(o['ads']?.account ? { ads: { ...o['ads'], account: accts[o['ads'].account] ?? `?${o['ads'].account}` } } : {}),
                ...(o['comments'] ? { comments: o['comments'].map((x: any) => ({ ...x, project: ptitle(x.project), ...(x.tags ? { tags: x.tags.map((b: string) => r.select<{ name: string } | null>('business', 'get', b)?.name ?? `?${b}`) } : {}) })) } : {}),
                ...(o['inbox']?.some((x: any) => x.tags || x.local) ? { inbox: o['inbox'].map((x: any) => ({ ...x, ...(x.tags ? { tags: x.tags.map((b: string) => r.select<{ name: string } | null>('business', 'get', b)?.name ?? `?${b}`) } : {}), ...(x.local ? { local: r.select<{ name: string } | null>('resident', 'get', x.local)?.name ?? `?${x.local}` } : {}) })) } : {}),
                ...(o['shows'] ? { shows: o['shows'].map((x: any) => ({ ...x, who: x.who.map(aname) })) } : {}),
                ...(o['fans']?.people ? { fans: { ...o['fans'], people: Object.fromEntries(Object.entries(o['fans'].people).map(([k, v]) => [k, aname(v as string)])) } } : {}) }]).sort());
        },
        socials: () => r.select<Record<string, any>>('media', 'state')['socials'],
        platforms: () => {
            const st = r.select<Record<string, any>>('media', 'state');
            const accts = Object.fromEntries(r.select<Array<{ id: string; name: string }>>('money', 'accounts').map(a => [a.id, a.name]));
            return { defs: Object.fromEntries(Object.entries(st['platformDefs'] as Record<string, any>).map(([k, d]) => [k, d.channel?.payoutAccount ? { ...d, channel: { ...d.channel, payoutAccount: accts[d.channel.payoutAccount] ?? d.channel.payoutAccount } } : d])), config: st['platformConfig'] ?? null };
        },
        postplans: () => {
            const st = r.select<Record<string, any>>('media', 'state');
            const on = (id: string) => r.select<Array<{ id: string; name: string }>>('media', 'outlets').find(o => o.id === id)?.name ?? `?${id}`;
            const pt = (id: string) => r.select<Array<{ id: string; title: string }>>('media', 'projects').find(p => p.id === id)?.title ?? `?${id}`;
            return { plans: Object.fromEntries(Object.values(st['postPlans'] as Record<string, any>).map(p => [on(p.outlet), { ...p, outlet: on(p.outlet), cast: p.cast.map(aname) }]).sort()),
                banks: Object.fromEntries(Object.entries(st['postBanks'] as Record<string, string[]>).map(([k, v]) => [on(k), v.map(pt)]).sort()) };
        },
        autopilot: () => { const a = r.select<Record<string, any>>('media', 'state')['autopilot']; return a ? { ...a, ...(a.voice ? { voice: aname(a.voice) } : {}) } : null; },
        sponsors: () => {
            const st = r.select<Record<string, any>>('media', 'state');
            const pl = (id: string | null) => (id === null ? null : r.select<{ name: string } | null>('place', 'get', id)?.name ?? `?${id}`);
            const sps = st['sponsors'] as Record<string, any>;
            const sp = Object.fromEntries(Object.values(sps).map(({ id: _id, seed: _seed, ...x }) => [x.name, { ...x, place: pl(x.place), business: x.business === null ? null : r.select<{ name: string } | null>('business', 'get', x.business)?.name ?? `?${x.business}` }]).sort());
            const on = (id: string) => r.select<Array<{ id: string; name: string }>>('media', 'outlets').find(o => o.id === id)?.name ?? `?${id}`;
            const pt = (id: string) => r.select<Array<{ id: string; title: string }>>('media', 'projects').find(p => p.id === id)?.title ?? `?${id}`;
            const deals = Object.values(st['sponsorDeals'] as Record<string, any>).map(({ id: _id, seed: _seed, ...d }) => ({ ...d, sponsor: sps[d.sponsor]?.name ?? `?${d.sponsor}`, outlet: on(d.outlet), to: aname(d.to),
                ...(d.project ? { project: pt(d.project) } : {}), ...(d.credit ? { credit: { ...d.credit, place: pl(d.credit.place) } } : {}) })).sort((x, y) => `${x.sponsor}|${x.at}`.localeCompare(`${y.sponsor}|${y.at}`));
            return { sponsors: sp, deals };
        },
        shoots: () => {
            const st = r.select<Record<string, any>>('media', 'state');
            const pt = (id: string) => r.select<Array<{ id: string; title: string }>>('media', 'projects').find(p => p.id === id)?.title ?? `?${id}`;
            const list = Object.values(st['shoots'] as Record<string, any>).map(({ id: _id, seed: _seed, ...x }) => ({ ...x, cast: x.cast.map(aname), crew: x.crew.map(aname), project: x.project ? pt(x.project) : null,
                room: x.room ? r.select<{ name: string } | null>('place', 'get', x.room)?.name ?? `?${x.room}` : null, ...(x.edit ? { edit: { ...x.edit, by: aname(x.edit.by) } } : {}) })).sort((a, b) => `${a.title}|${a.at}`.localeCompare(`${b.title}|${b.at}`));
            return { shoots: list, on: st['shootOn'] ? st['shoots'][st['shootOn']]?.title ?? `?${st['shootOn']}` : null, concepts: st['shootConcepts'], scoring: st['shootScoring'] };
        },
        services: () => {
            const st = r.select<Record<string, any>>('media', 'state');
            return { services: st['services'], uses: st['serviceUses'], localFansFrom: st['localFansFrom'],
                customers: Object.fromEntries(Object.entries(st['bizCustomers'] as Record<string, unknown[]>).filter(([, v]) => v.length).map(([k, v]) => [r.select<{ name: string } | null>('business', 'get', k)?.name ?? `?${k}`, v])) };
        },
        referrals: () => {
            const st = r.select<Record<string, any>>('media', 'state');
            const on = (id: string) => r.select<Array<{ id: string; name: string }>>('media', 'outlets').find(o => o.id === id)?.name ?? `?${id}`;
            const pt = (id: string) => r.select<Array<{ id: string; title: string }>>('media', 'projects').find(p => p.id === id)?.title ?? `?${id}`;
            return Object.fromEntries(Object.entries(st['bizRefs'] as Record<string, any>).filter(([, x]) => x.tags.length || x.leads.length).map(([k, x]) => [r.select<{ name: string } | null>('business', 'get', k)?.name ?? `?${k}`,
                { told: x.told, tags: x.tags.map((g: any) => ({ ...g, outlet: on(g.outlet), project: g.project ? pt(g.project) : null })), leads: x.leads }]));
        },
        screen: () => {
            const st = r.select<Record<string, any>>('media', 'state');
            const on = (x: any) => (x ? { ...x, outlet: r.select<Array<{ id: string; name: string }>>('media', 'outlets').find(o => o.id === x.outlet)?.name ?? `?${x.outlet}`, who: x.who.map(aname) } : null);
            return { browsing: on(st['browsing']), watching: on(st['watching']) };
        },
        live: () => {
            const l = r.select<Record<string, any>>('media', 'state')['live'];
            return l ? { ...l, outlet: r.select<Array<{ id: string; name: string }>>('media', 'outlets').find(o => o.id === l.outlet)?.name ?? `?${l.outlet}`, who: l.who.map(aname) } : null;
        },
        projects: () => {
            const oname = (id: string) => r.select<Array<{ id: string; name: string }>>('media', 'outlets').find(o => o.id === id)?.name ?? `?${id}`;
            const dname = (id: string | null) => (id === null ? null : r.select<Array<{ id: string; name: string }>>('consent', 'deals').find(d => d.id === id)?.name ?? `?${id}`);
            return Object.fromEntries(r.select<Array<Record<string, any>>>('media', 'projects').map(({ id: _id, seed: _seed, ...p }) => [p['title'], { ...p, ...(p['sponsor'] ? { sponsor: (() => { const st = r.select<Record<string, any>>('media', 'state'); const d = st['sponsorDeals'][p['sponsor']]; return d ? st['sponsors'][d.sponsor]?.name ?? '?' : `?${p['sponsor']}`; })() } : {}), ...(p['custom'] ? { custom: { ...p['custom'], outlet: oname(p['custom'].outlet) } } : {}), participants: p['participants'].map(aname), ...(p['captured'] ? { captured: Object.fromEntries(Object.entries(p['captured'] as object).map(([k, v]) => [aname(k), v]).sort()) } : {}), deal: dname(p['deal']), release: p['release'] ? { ...p['release'], ...(p['release'].tags ? { tags: p['release'].tags.map((b: string) => r.select<{ name: string } | null>('business', 'get', b)?.name ?? `?${b}`) } : {}), outlet: oname(p['release'].outlet) } : null }]).sort());
        },
        cameras: () => {
            const who = (x: string | null | undefined) => (x == null ? x : aname(x));
            const pl = (x: string | null | undefined) => (x == null ? x : r.select<{ name: string } | null>('place', 'get', x)?.name ?? `?${x}`);
            const ptitle = (id: string | null) => (id === null ? null : r.select<Array<{ id: string; title: string }>>('media', 'projects').find(p => p.id === id)?.title ?? `?${id}`);
            return Object.fromEntries((Object.values(r.select<Record<string, any>>('media', 'state')['cameras']) as Array<Record<string, any>>).map(({ id: _id, ...c }) => [c['name'], { ...c, place: pl(c['place']), holder: who(c['holder']), target: who(c['target']), project: ptitle(c['project']),
                ...(c['startedIn'] !== undefined ? { startedIn: pl(c['startedIn']) } : {}), ...(c['readied'] ? { readied: { ...c['readied'], shows: c['readied'].shows.map(who) } } : {}),
                ...(c['photos'] ? { photos: c['photos'].map((p: any) => ({ ...p, people: p.people.map(who), bare: Object.fromEntries(Object.entries(p.bare).map(([k, v]) => [who(k), v])) })) } : {}) }]).sort());
        },
        kit: () => Object.fromEntries(Object.entries(r.select<Record<string, unknown>>('media', 'state')['kit'] as Record<string, object>).map(([id, k]) => [r.select<{ name: string } | null>('item', 'get', id)?.name ?? `?${id}`, k]).sort()),
        gallery: () => {
            const iname = (id: string | null) => (id === null ? null : r.select<{ name: string } | null>('item', 'get', id)?.name ?? `?${id}`);
            const who = (x: string | null) => (x !== null && r.select<boolean>('actor', 'exists', x) ? aname(x) : x);
            const ptitle = (id: string | null) => (id === null ? null : r.select<Array<{ id: string; title: string }>>('media', 'projects').find(p => p.id === id)?.title ?? `?${id}`);
            return r.select<Array<Record<string, any>>>('media', 'media').map(({ id: _id, ...m }) => ({ ...m, by: m['by'].map(who), shows: m['shows'].map(who), project: ptitle(m['project']), copies: m['copies'].map((c: any) => ({ ...c, item: iname(c.item), holder: who(c.holder), ...(c.from ? { from: who(c.from) } : {}) })) }) as Record<string, any>).sort((a, b) => `${a['title']}|${a['at']}`.localeCompare(`${b['title']}|${b['at']}`));
        },
        hours: () => Object.fromEntries(Object.entries(r.select<Record<string, string>>('hours', 'all')).map(([k, v]) => [pname(k), { hours: v, now: r.select<unknown>('hours', 'status', k, r.select<string>('clock', 'at')) }]).sort()),
        encounters: () => {
            const x = r.select<{ defs: Record<string, any>; encounters: Record<string, any>; visit: { place: string; since: string } | null }>('encounter', 'state');
            return {
                defs: Object.fromEntries(Object.entries(x.defs).map(([k, d]) => [k, { ...d, places: d.places.map(pname), needs: d.needs.map(aname), drawnTo: d.drawnTo.map((w: any) => ({ ...w, who: aname(w.who) })) }])),
                encounters: Object.values(x.encounters).map(({ id: _id, ...e }) => ({ ...e, place: pname(e.place) })).sort((a, b) => String(a.key).localeCompare(String(b.key))),
                visit: x.visit ? { ...x.visit, place: pname(x.visit.place) } : null,
            };
        },
        floorplans: () => Object.fromEntries(Object.entries(r.select<Record<string, any>>('floorplan', 'plans')).map(([b, p]) => [pname(b), {
            ...p, rooms: Object.fromEntries(Object.entries(p.rooms).map(([k, v]) => [pname(k), v])), anchors: Object.fromEntries(Object.entries(p.anchors).map(([k, v]: [string, any]) => [pname(k), { ...v, room: pname(v.room) }])),
            portals: p.portals.map((x: any) => ({ ...x, between: x.between.map(pname) })), ...(p.entrance ? { entrance: pname(p.entrance) } : {}),
        }]).sort()),
        trips: () => {
            const x = r.select<{ map: { coords: Record<string, number[]>; road?: number; local?: number; fares?: unknown }; trips: Array<{ at: string; who: string[]; from: string | null; to: string; by: string; miles: number; minutes: number | null }> }>('travel', 'state');
            return {
                coords: Object.fromEntries(Object.entries(x.map.coords).map(([k, v]) => [pname(k), v]).sort()), road: x.map.road ?? null, local: x.map.local ?? null, fares: x.map.fares ?? null,
                trips: x.trips.map(t => ({ ...t, who: t.who.map(aname), from: pname(t.from), to: pname(t.to), by: r.select<{ name: string } | null>('item', 'get', t.by)?.name ?? t.by })),
            };
        },
        threads: () => r.select<Array<Record<string, unknown>>>('story', 'threads').map(({ id: _id, ...x }) => x).sort((a, b) => String(a['title']).localeCompare(String(b['title']))),
        slips: () => r.select<unknown[]>('story', 'slips'),
        city: () => {
            const x = r.select<{ log: Array<Record<string, string>>; news: Array<Record<string, string>>; claims: Record<string, unknown>; releases: Record<string, unknown>; life: unknown }>('city', 'state');
            const named = (e: Record<string, string>) => (e['place'] ? { ...e, place: pname(e['place']) } : e);
            return { log: x.log.map(named), news: x.news.map(named), claims: x.claims, releases: x.releases, life: x.life };
        },
        cityLife: () => {
            const x = r.select<{ life: { since: string; through?: string } | null; lived: Array<Record<string, unknown>> }>('city', 'state');
            return x.life ? { since: x.life.since, through: x.life.through ?? null, log: x.lived.map(e => (e['place'] ? { ...e, place: pname(e['place'] as string) } : e)) } : null;
        },
        cityPeople: () => Object.fromEntries(r.select<Array<{ id: string; name: string; home: string | null }>>('resident', 'all').map(x => {
            const { partner, ...life } = r.select<{ partner?: { id: string } }>('city', 'personOf', x.id), { id: _id, ...mate } = partner ?? { id: '' };
            return [x.name, { home: pname(x.home), ...life, ...(partner ? { partner: mate } : {}) }];
        }).sort()),
        closures: () => Object.fromEntries(Object.entries(r.select<Record<string, { by: string }>>('hours', 'closures')).map(([k, { by: _b, ...x }]) => [pname(k), x]).sort()),
        profiles: () => {
            const x = r.select<{ npc: Record<string, any>; npcs: Record<string, unknown>; people: Record<string, any>; persons: Record<string, unknown>; persona: Record<string, any>; personas: Record<string, unknown> }>('profile', 'state');
            const byWho = (m: Record<string, unknown> | undefined) => (m ? Object.fromEntries(Object.entries(m).map(([k, v]) => [aname(k), v]).sort()) : null);
            return {
                npc: { on: !!x.npc['on'], auto: !!x.npc['auto'], skip: (x.npc['skip'] ?? []).map(aname).sort(), tried: byWho(x.npc['tried']) }, npcs: byWho(x.npcs),
                people: { on: !!x.people['on'], auto: !!x.people['auto'], tried: byWho(x.people['tried']) }, persons: byWho(x.persons),
                persona: { on: !!x.persona['on'], auto: !!x.persona['auto'], canon: (x.persona['canon'] ?? []).map(aname).sort(), tried: byWho(x.persona['tried']), suggestions: (x.persona['suggestions'] ?? []).map((g: Record<string, string>) => ({ ...g, who: aname(g['who']!) })) },
                personas: byWho(x.personas),
            };
        },
        details: () => Object.fromEntries(actors.map(a => {
            const d = r.select<Record<string, string> | null>('person', 'get', a.id);
            return [a.name, { ...Object.fromEntries(['posture', 'appearance', 'mood', 'activity', 'notes', 'description', 'visual'].map(k => [k, d?.[k] ?? ''])), profile: d?.['profile'] ?? null }];
        }).sort()),
        player: () => { const p = r.select<string | null>('scene', 'player'); return p ? [aname(p)] : []; },
        permits: () => sortJson(r.select<Array<{ who: string; from: string; name: string; every: number; uses: number; lastUsed: string | null }>>('consent', 'permits').map(x => ({ who: aname(x.who), from: aname(x.from), what: x.name, every: x.every, uses: x.uses, lastUsed: x.lastUsed }))),
    };
    function at() { return r.select<string>('clock', 'at'); }
    function waits(chosen: boolean) {
        type P = { actor: string } | { name: string };
        const party = (p: P) => ('actor' in p ? aname(p.actor) : p.name);
        return sortJson(r.select<Array<{ who: P; from: P; about: string; kind: string; since: string; at: string; status: string; answeredAt?: string; how?: string }>>('await', 'all').map(w => ({
            who: party(w.who), from: party(w.from), about: w.about, kind: w.kind, since: w.since, status: w.status,
            ...(chosen ? { fits: fits(w) } : { at: w.at }), due: w.status === 'waiting' && when.diffMinutes(w.at, at()) >= 0,
            ...(w.answeredAt ? { answeredAt: w.answeredAt } : {}), ...(w.how ? { how: w.how } : {}),
        })));
    }
    function fits(w: { at: string; since: string; kind: string }) {
        const d = new Date(Date.parse(`${w.at}Z`)), h = d.getUTCHours(), day = d.getUTCDay();
        if (when.diffMinutes(w.since, w.at) < 40) return false;
        return w.kind === 'business' ? day >= 1 && day <= 5 && h >= 9 && h < 17 : h >= 8 && h < 23;
    }
    const out: Record<string, unknown> = Object.fromEntries(keys.map(k => [k, OBSERVE[k]!()]));
    if (asks?.length) {
        const items = r.has('item') ? r.select<Array<{ id: string; name: string }>>('item', 'all') : [];
        const places = r.select<Array<{ id: string; name: string }>>('place', 'all');
        out['answers'] = asks.map(q => {
            const who = find(actors, q['who'] ?? '');
            const goals = q['q'] === 'plan' || q['q'] === 'clashes' ? r.select<Array<{ id: string; title: string; who: string }>>('goal', 'goals') : [];
            const answer = q['q'] === 'plan' ? goalOptions(r as never, goals.find(g => g.title === q['goal'])!.id, q['from']!, q['to']!).map(o => ({ ...o, ask: o.ask.map(aname), place: pname(o.place) }))
                : q['q'] === 'clashes' ? goalConflicts(r as never).map(x => x.why).sort()
                : q['q'] === 'reach' ? space.canReach(r, who, find(items, q['item']!)).answer
                : q['q'] === 'see' ? space.canSee(r, who, find(actors, q['target']!) || find(items, q['target']!)).answer
                    : q['q'] === 'hear' ? space.canHear(r, who, find(actors, q['other']!)).answer
                        : q['q'] === 'go' ? space.canTraverse(r, who, find(places, q['to']!)).answer
                            : q['q'] === 'hands' ? space.freeHands(r, who).free
                                : q['q'] === 'light' ? space.lightAt(r, find(places, q['place']!))
                                    : q['q'] === 'expected' ? expectedMl(r, who, q['kind']!)
                                    : q['q'] === 'willing' ? (({ answer, score }) => ({ answer, score }))(willingness(r, who, find(actors, q['by']!), q['what']!, { how: q['how'] as 'ask' | 'narrate' }))
                                    : space.availableSeats(r, find(places, q['place']!)).free;
            return { ...q, answer };
        });
    }
    return out;
}

const hash = (x: unknown) => createHash('sha256').update(JSON.stringify(x)).digest('hex').slice(0, 16);
const families = readdirSync(new URL('parity/', ROOT)).filter(f => f.endsWith('.json')).map(f => f.slice(0, -5)).sort();

for (const family of families) {
    test(`P06 parity: ${family} matches the legacy engine step by step`, t => {
        const spec = JSON.parse(readFileSync(new URL(`parity/${family}.json`, ROOT), 'utf8')) as Spec;
        const rec = JSON.parse(readFileSync(new URL(`fixtures/parity/${family}.json`, ROOT), 'utf8')) as Recorded;
        assert.equal(rec.scenarios, hash(spec.scenarios), `parity/${family}.json changed since it was recorded: record it again (tools/p06/legacy-record.mjs --write) and review the diff`);
        assert.deepEqual([spec.family, rec.family, rec.source], [family, family, '67383a69bcd762fcce3e435f8f2b3c081781d5ff']);
        assert.deepEqual(rec.recorded.map(s => [s.name,s.steps.length]),spec.scenarios.map(s => [s.name,s.steps.length]));
        const used = new Set(spec.scenarios.flatMap(sc => sc.steps.map(st => st.legacy.op)));
        assert.deepEqual(spec.ops.filter(o => !used.has(o)), [], 'every listed legacy operation is exercised');
        const B = spec.bundle === 'P07' ? P07_BUNDLE : spec.bundle === 'P09' ? P09_BUNDLE : P06_BUNDLE;
        for (const [si, sc] of spec.scenarios.entries()) {
            const empty = changeBundle(CATALOG, {}, {}, [], B).world as World;
            const expected: unknown[] = [], actual: unknown[] = [];
            let world = empty;
            const events: ModuleEvent[] = [];
            let n = 0;
            const newId = () => `x${++n}`;
            for (const [k, st] of sc.steps.entries()) {
                const at = `${family} / ${sc.name} / step ${k + 1} (${st.legacy.op}${st.note ? `: ${st.note}` : ''})`;
                const legacy = rec.recorded[si]!.steps[k]!;
                const r = plan(CATALOG, B, world, { ops: st.v2, role: st.role, actorId: null, newId });
                const want = st.differs ? st.v2expect === 'ok' : legacy.ok;
                assert.equal(r.ok, want, `${at}: v1 ${legacy.ok ? 'accepted it' : `refused it (${legacy.reason})`}${st.differs ? `; v2 is meant to ${st.v2expect} it (${st.differs})` : ''}; v2 ${r.ok ? 'accepted it' : `refused it: ${r.errors.map(e => `${e.code} ${e.message}`).join('; ')}`}`);
                if (r.ok) { world = r.world; events.push(...r.events); }
                // A deliberate difference may say what v2 is meant to show instead (v2seen), observation by observation.
                const seen = legacy.seen ? observe(readerOf(B, world), st.observe ?? [], st.ask) : null;
                const target = legacy.seen ? (st.v2seen ? { ...legacy.seen, ...st.v2seen } : legacy.seen) : null;
                assert.deepEqual(seen,target,at);
                expected.push([want,target]);
                actual.push([r.ok,seen]);
            }
            const a = fingerprint({ value: expected }), b = fingerprint({ value: actual });
            assert.equal(b,a,sc.name);
            if (process.env['P15_TRACE'] === '1') t.diagnostic(['P15',family,si,actual.length,a,b].join(' '));
            const again: Record<string, unknown> = { ...empty };
            for (const ev of events) reduceEvent(runtime(CATALOG, B), again, ev);
            assert.deepEqual(again, world, `${family} / ${sc.name}: replaying the recorded events gives another world`);
        }
    });
}
