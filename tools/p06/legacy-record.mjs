// P06: record how the frozen legacy engine (Continuum Next 0.99.160) handles each parity scenario.
//
//   node tools/p06/legacy-record.mjs <reference checkout> [family ...]           check: recorded fixtures still match
//   node tools/p06/legacy-record.mjs <reference checkout> --write [family ...]   record (review the diff before committing)
//
// The checkout must pass tools/reference_guard.py (the pinned commit, clean, read-only). Scenarios live in
// parity/<family>.json; each step names the legacy operation and the v2 operations that mean the same thing. This tool
// runs only the legacy side and writes fixtures/parity/<family>.json: every step's outcome (accepted, or refused with
// the legacy reason and its refusal code) and, where a step asks, an observation of the world by names. The v2 side
// is checked by packages/modules/test/parity.test.ts against these files. Expected outputs are never regenerated to
// make a failing v2 test pass (docs/FEATURE-PARITY-MATRIX.md, "Comparison protocol").
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { readFileSync, readdirSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const args = process.argv.slice(2);
const ref = args.shift();
const write = args.includes('--write');
const only = args.filter(a => a !== '--write');
if (!ref) { console.error('usage: node tools/p06/legacy-record.mjs <reference checkout> [--write] [family ...]'); process.exit(2); }

const guard = spawnSync('python', ['-I', join(ROOT, 'tools/reference_guard.py'), ref], { encoding: 'utf8' });
if (guard.status !== 0) { console.error(guard.stdout + guard.stderr); process.exit(1); }
const sha = JSON.parse(readFileSync(join(ROOT, "registers/backlog.json"), "utf8")).baseline;

const load = p => import(pathToFileURL(join(resolve(ref), p)).href);
const { applyOp, factLive } = await load('src/state/ops.js');
const { emptyState } = await load('src/state/model.js');
const space = await load('src/state/space.js');
const physical = await load('src/state/physical.js');
const { diffMinutes } = await load('src/clock.js');
const life = await load('src/state/life.js');
const bonds = await load('src/state/bonds.js');
const body = await load('src/state/body.js');
const fluids = await load('src/state/fluids.js');
const bedjs = await load('src/state/bed.js');
const stances = await load('src/state/stances.js');
const goals = await load('src/state/goals.js');
const { dealStatus, OPS: LEGACY_OPS } = await load('src/state/ops.js');
const { runRules } = await load('src/rules.js');
const encounters = await load('src/state/encounters.js');
const mediajs = await load('src/state/media.js');
const shootjs = await load('src/state/shoot.js');

// ---- an observation of the legacy state, by names (ids differ between engines) ----
const pt = (s, id) => (id == null ? null : s.projects?.[id]?.title ?? `?${id}`);
const byName = (table, id) => (id == null ? null : table?.[id]?.name ?? `?${id}`);
const sortJson = xs => xs.sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)));
const holderOf = (s, h) => {
    if (!h || h.type === 'nowhere') return 'nowhere';
    if (h.type === 'place') return `place:${byName(s.places, h.ref)}`;
    if (h.type === 'in' || h.type === 'on') return `${h.type}:${byName(s.items, h.ref)}`;
    return `${h.type}:${byName(s.characters, h.ref)}`;
};
const OBSERVE = {
    places: s => sortJson(Object.values(s.places).map(p => ({
        name: p.name, parent: byName(s.places, p.parent), sort: p.kind ?? '', ...(p.detail ? { detail: p.detail } : {}),
        ...(p.seats != null ? { seats: p.seats } : {}), ...(p.reach ? { reach: p.reach.map(r => byName(s.places, r)).sort() } : {}),
        ...(p.discovered === false ? { hidden: true } : {}),
    }))),
    doors: s => sortJson(Object.values(s.doors ?? {}).map(d => ({ between: [byName(s.places, d.a), byName(s.places, d.b)].sort(), name: d.name, kind: d.kind, state: d.state, see: d.see, sound: d.sound }))),
    map: s => s.cityMap ? { districts: Object.fromEntries(Object.entries(s.cityMap.districts ?? {}).map(([k, v]) => [byName(s.places, k), v]).sort()), streets: s.cityMap.streets ?? [], ...(s.cityMap.traffic ? { traffic: s.cityMap.traffic } : {}) } : null,
    people: s => Object.fromEntries(Object.values(s.characters).map(c => [c.name, {
        place: byName(s.places, c.location),
        ...Object.fromEntries(['pose', 'legs', 'facing', 'distance'].filter(k => c.position?.[k]).map(k => [k, c.position[k]])),
        ...(c.position?.to ? { to: byName(s.characters, c.position.to) } : {}), ...(c.position?.seat ? { seat: byName(s.places, c.position.seat) } : {}),
    }]).sort()),
    scene: s => ({ place: byName(s.places, s.scene.location), summary: s.scene.summary ?? '' }),
    items: s => sortJson(Object.values(s.items).map(i => ({
        name: i.name, holder: holderOf(s, i.holder), owner: byName(s.characters, i.owner), qty: i.qty ?? 1,
        ...(i.kind ? { sort: i.kind } : {}), ...(i.detail ? { detail: i.detail } : {}), ...(i.condition ? { condition: i.condition } : {}),
        ...(i.unit ? { unit: i.unit } : {}), ...(i.capacity != null ? { capacity: i.capacity } : {}), ...(i.open !== undefined ? { open: !!i.open } : {}),
        ...(i.inHand ? { inHand: i.inHand } : {}), ...(i.pocketed ? { pocketed: true } : {}),
        ...(i.lent ? { lent: { to: byName(s.characters, i.lent.to), by: byName(s.characters, i.lent.by) } } : {}),
        ...(i.picked ? { picked: true } : {}), ...(i.covers ? { covers: i.covers } : {}), ...(i.sheer !== undefined ? { sheer: !!i.sheer } : {}),
    }))),
    dress: s => Object.fromEntries(Object.values(s.characters).map(c => [c.name, physical.exposure(s, c.id)]).sort()),
    prefs: s => Object.fromEntries(Object.entries(s.dressPrefs ?? {}).map(([k, v]) => [byName(s.characters, k), v]).sort()),
    outfits: s => ({ on: !!s.outfitConf?.on, auto: !!s.outfitConf?.auto, tried: Object.keys(s.outfitConf?.tried ?? {}).map(k => byName(s.characters, k)).sort() }),
    // ---- P06.2 time ----
    clock: s => ({ now: s.clock.now, paused: !!s.clock.paused, weather: s.clock.weather ?? '' }),
    plans: s => sortJson(Object.values(s.schedule).map(e => ({ title: e.title, at: e.at, status: e.status, detail: e.detail ?? '' }))),
    calendar: s => sortJson(Object.values(s.calendar ?? {}).map(e => ({
        title: e.title, when: e.when, ...(e.from ? { from: e.from } : {}), ...(e.to ? { to: e.to } : {}), place: byName(s.places, e.place), about: e.about ?? '',
        ...(e.price ? { price: e.price } : {}), ...(e.cancelled?.length ? { cancelled: e.cancelled } : {}),
    }))),
    climate: s => { const { seed, ...months } = s.climate ?? {}; return { months, ...(seed ? { seed } : {}) }; },
    timers: s => (s.timers ?? []).map(t => {
        const left = diffMinutes(s.clock.now, t.until);
        return { what: t.what, minutes: t.minutes, until: t.until, ...(t.overAfter != null ? { overAfter: t.overAfter } : {}), done: t.done ?? '', over: t.over ?? '', who: byName(s.characters, t.who), status: left > 0 ? 'running' : t.overAfter != null && -left > t.overAfter ? 'over' : 'done' };
    }),
    light: s => Object.fromEntries(Object.values(s.places).filter(p => p.light || p.lightNow).map(p => [p.name, { ...(p.light ? { own: p.light } : {}), ...(p.lightNow ? { now: p.lightNow } : {}) }]).sort()),
    waits: s => waits(s, false),
    // The engine's own choice of reply time comes from each engine's record keys: compare its kind, not its minute.
    waitsChosen: s => waits(s, true),
    // ---- P06.2 knowledge ----
    knows: s => Object.fromEntries(Object.values(s.facts).map(f => [f.text, f.knownBy.includes('all') ? 'all' : f.knownBy.map(k => byName(s.characters, k)).sort()]).sort((a, b) => a[0].localeCompare(b[0]))),
    facts: s => sortJson(Object.values(s.facts).map(f => ({
        text: f.text, knownBy: f.knownBy.includes('all') ? 'all' : f.knownBy.map(k => byName(s.characters, k)).sort(), tags: f.tags ?? [], keys: f.keys ?? [], played: !!f.played,
        ...(f.about ? { about: byName(s.characters, f.about) } : {}), ...(f.zone ? { zone: f.zone } : {}), ...(f.until ? { until: f.until } : {}),
        ...(f.scene !== undefined ? { scene: byName(s.places, f.scene) } : {}), live: factLive(s, f),
        ...(f.learned ? { learned: Object.fromEntries(Object.entries(f.learned).map(([k, v]) => [byName(s.characters, k), { ...(v.from ? { from: byName(s.characters, v.from) } : {}), ...(v.how ? { how: v.how } : {}), at: v.at }]).sort()) } : {}),
    }))),
    beliefs: s => sortJson(Object.values(s.beliefs ?? {}).map(b => ({
        who: byName(s.characters, b.who), text: b.text, certainty: b.certainty, source: b.source ?? '', wrong: b.wrong ?? null, truth: b.truth ?? '',
        fact: b.fact ? s.facts[b.fact]?.text ?? `?${b.fact}` : null, ...(b.from ? { from: byName(s.characters, b.from) } : {}), ...(b.outdated ? { outdated: true } : {}),
    }))),
    memories: s => s.memories.map(m => ({
        text: m.text, weight: m.weight, at: m.at, ...(m.about ? { about: m.about.map(k => byName(s.characters, k)) } : {}), ...(m.event ? { event: s.schedule[m.event]?.title ?? `?${m.event}` } : {}),
        ...(m.pinned ? { pinned: true } : {}), ...(m.archived ? { archived: true, archivedAt: m.archivedAt } : {}), ...(m.autoArchived ? { autoArchived: true } : {}),
        ...(m.again ? { again: m.again } : {}), ...(m.lastAt ? { lastAt: m.lastAt } : {}),
    })),
    memoryPolicy: s => s.memoryPolicy ?? null,
    privacy: s => Object.fromEntries(Object.entries(s.privacy ?? {}).map(([k, v]) => [byName(s.characters, k), v]).sort()),
    // ---- P06.2 relationships ----
    relationships: s => Object.fromEntries(Object.values(s.relationships).map(x => [`${byName(s.characters, x.from)}>${byName(s.characters, x.to)}`, { summary: x.summary, values: x.values }]).sort()),
    bonds: s => Object.fromEntries(Object.values(s.bonds ?? {}).map(p => [[byName(s.characters, p.a), byName(s.characters, p.b)].sort().join('+'), {
        status: p.status, since: p.since ?? null, ...(p.because ? { because: p.because } : {}), ...(p.dropped?.length ? { dropped: p.dropped } : {}), firsts: p.firsts, statuses: bonds.statusesOf(s, p),
    }]).sort()),
    track: s => s.bondConfig ?? null,
    // v1 keeps substance levels as meters too; v2 keeps them in substance, so they are compared under substances.
    meters: s => Object.fromEntries(Object.entries(s.meters ?? {}).map(([k, v]) => [k, Object.entries(v).filter(([m]) => !s.substances?.[m])]).filter(([k, v]) => v.length || !Object.keys(s.meters[k]).some(m => s.substances?.[m]))
        .map(([k, v]) => [k === 'world' ? 'world' : byName(s.characters, k), Object.fromEntries(v.sort())]).sort()),
    substances: s => ({
        config: s.substanceConfig ?? {}, defs: Object.keys(s.substances ?? {}).sort(),
        levels: Object.fromEntries(Object.entries(s.meters ?? {}).map(([k, v]) => [byName(s.characters, k), Object.fromEntries(Object.entries(v).filter(([m]) => s.substances?.[m]).sort())]).filter(([, v]) => Object.keys(v).length).sort()),
        intake: Object.fromEntries(Object.entries(s.intake ?? {}).map(([k, v]) => [byName(s.characters, k), JSON.parse(JSON.stringify(Object.fromEntries(Object.entries(v).sort())))]).sort()),
        profiles: Object.fromEntries(Object.entries(s.substanceProfiles ?? {}).map(([k, v]) => [byName(s.characters, k), Object.fromEntries(Object.entries(v).sort())]).sort()),
        stashes: Object.values(s.items).filter(i => i.stash).map(i => ({ name: i.name, substance: i.stash.substance, stash: i.stash.id, left: i.stash.left })).sort((a, b) => a.name.localeCompare(b.name) || a.left - b.left),
    }),
    meterDefs: s => Object.values(s.meterDefs ?? {}).filter(d => !d.substance).map(d => Object.fromEntries(Object.entries(d).sort())).sort((a, b) => a.id.localeCompare(b.id)),
    offscreen: s => s.offscreen?.text ?? null,
    upkeep: s => s.upkeep ?? null,
    marks: s => sortJson(Object.values(s.marks ?? {}).map(m => ({ on: body.targetName(s, m.on), what: m.what, where: m.where, clearedBy: m.clearedBy, expiresAt: m.expiresAt,
        ...(m.drops ? { drops: m.drops, fluid: `${byName(s.characters, m.fluid.who)} ${m.fluid.kind}`, wet: fluids.markWet(s, m) } : {}) }))),
    contacts: s => sortJson(Object.values(s.contacts ?? {}).map(c => ({ a: byName(s.characters, c.a), b: byName(s.characters, c.b), kind: c.kind, until: c.until }))),
    acts: s => sortJson(Object.values(s.acts ?? {}).map(x => ({ a: byName(s.characters, x.a), b: byName(s.characters, x.b), act: x.act, label: x.label, family: x.family, contact: x.contact, position: x.position, mods: x.mods, until: x.until }))),
    bodies: s => Object.fromEntries(Object.entries(s.bodies ?? {}).map(([k, b]) => [byName(s.characters, k), {
        values: Object.fromEntries(Object.entries(b).filter(([f]) => !['anatomy', 'nude', 'nudeAt'].includes(f)).sort()), ...(b.anatomy ? { anatomy: b.anatomy } : {}),
    }]).sort()),
    physical: s => s.physical ?? {},
    bed: s => ({
        config: s.bed?.config ?? {}, profiles: Object.fromEntries(Object.entries(s.bed?.profiles ?? {}).map(([k, v]) => [byName(s.characters, k), v]).sort()),
        came: Object.fromEntries(Object.entries(s.bed?.came ?? {}).map(([k, v]) => [byName(s.characters, k), v]).sort()),
        current: Object.fromEntries(Object.entries(s.bed?.current ?? {}).map(([k, v]) => [byName(s.characters, k), v]).sort()),
        revealed: Object.fromEntries(Object.entries(s.bed?.revealed ?? {}).map(([k, v]) => [byName(s.characters, k), v]).sort()),
    }),
    fluids: s => Object.fromEntries(Object.entries(s.fluids ?? {}).map(([k, v]) => [byName(s.characters, k), v]).sort()),
    fluidLog: s => (s.fluidLog ?? []).map(x => ({ who: byName(s.characters, x.who), kind: x.kind, ml: x.ml, stated: x.stated })),
    cycles: s => sortJson(Object.values(s.cycles ?? {}).map(c => ({ owner: byName(s.characters, c.owner), name: c.name, length: c.length, day1: c.day1, phases: c.phases, private: c.private,
        today: (x => ({ day: x?.day ?? 0, phase: x?.phase?.name ?? null }))(body.cyclePhase(s, c)) }))),
    texts: s => (s.texts ?? []).map(x => ({ from: s.characters[x.from]?.name ?? x.from, to: s.characters[x.to]?.name ?? x.to, text: x.text, at: x.at, read: x.read })),
    love: s => ({ on: !!s.loveConf?.on, people: Object.fromEntries(Object.entries(s.love ?? {}).map(([k, v]) => [byName(s.characters, k), v]).sort()) }),
    deals: s => sortJson(Object.values(s.deals ?? {}).map(d => ({
        title: d.title, by: byName(s.characters, d.by), parties: d.parties.map(x => byName(s.characters, x)).sort(), status: dealStatus(d), terms: d.terms,
        answers: Object.fromEntries(Object.entries(d.responses).map(([k, v]) => [byName(s.characters, k), v.note ? `${v.answer}: ${v.note}` : v.answer]).sort()),
    }))),
    limits: s => sortJson(Object.values(s.limits ?? {}).map(l => ({ who: byName(s.characters, l.who), text: l.text, firm: l.firm }))),
    stances: s => Object.fromEntries(Object.entries(s.stances ?? {}).map(([k, v]) => [byName(s.characters, k), sortJson(Object.values(v).map(x => ({
        what: x.what, stance: x.stance, act: x.act, words: x.words, note: x.note, shifts: x.shifts.map(y => ({ from: y.from, to: y.to, why: y.why })),
    })))]).filter(([, v]) => v.length).sort()),
    pushes: s => (s.pushes ?? []).map(p => ({ who: byName(s.characters, p.who), by: byName(s.characters, p.by), what: p.what, n: p.n, hard: p.hard, ends: p.ends })),
    // ---- P06.3 money ----
    accounts: s => sortJson(Object.values(s.accounts ?? {}).map(a => ({ name: a.name, owner: byName(s.characters, a.owner ?? null), cents: a.cents, ...(a.growth ? { growth: a.growth } : {}) }))),
    ledger: s => (s.ledger ?? []).map(e => ({ at: e.at, account: byName(s.accounts, e.account), cents: e.cents, memo: e.memo })),
    debts: s => sortJson(Object.values(s.debts ?? {}).map(d => ({ name: d.name, owner: byName(s.characters, d.owner ?? null), cents: d.cents, due: d.due ?? null, min: d.min ?? null }))),
    bills: s => sortJson(Object.values(s.bills ?? {}).map(b => ({
        name: b.name, cents: b.cents, every: b.every, day: b.day, hour: b.hour ?? null, account: byName(s.accounts, b.account ?? null), autopay: !!b.autopay, debt: byName(s.debts, b.debt ?? null),
        graceDays: b.graceDays ?? 0, noticeDays: b.noticeDays ?? 0, min: !!b.min, owner: byName(s.characters, b.owner ?? null), next: b.next ?? null, last: b.last ?? null,
    }))),
    splits: s => sortJson(Object.values(s.splits ?? {}).map(sp => ({
        account: byName(s.accounts, sp.account), shares: sp.shares.map(x => ({ to: byName(s.accounts, x.to), pct: x.pct })), reserveDays: sp.reserveDays, kept: sp.kept, at: sp.at,
        last: sp.last ? { at: sp.last.at, extra: sp.last.extra, reserve: sp.last.reserve, moved: sp.last.moved.map(m => ({ to: byName(s.accounts, m.to), cents: m.cents })) } : null,
    }))),
    jobs: s => sortJson(Object.values(s.jobs ?? {}).map(j => ({ title: j.title, place: byName(s.places, j.place), payCents: j.payCents, shiftHours: j.shiftHours, schedule: j.schedule, about: j.about, payday: j.payday, open: j.open }))),
    work: s => Object.fromEntries(Object.entries(s.employment ?? {}).map(([who, l]) => [byName(s.characters, who), l.map(e => ({
        job: s.jobs?.[e.job]?.title ?? `?${e.job}`, since: e.since, account: byName(s.accounts, e.account ?? null), owed: e.owed, shifts: e.shifts, last: e.last ?? null,
    }))]).sort()),
    wagesOwed: s => (s.wagesOwed ?? []).map(w => ({ who: byName(s.characters, w.who), title: w.title, cents: w.cents, since: w.since })),
    prices: s => sortJson(Object.values(s.prices ?? {}).map(p => ({ item: p.item, cents: p.cents, per: p.per, note: p.note ?? '', where: byName(s.places, p.where ?? null) }))),
    venues: s => Object.fromEntries(Object.values(s.places).filter(p => p.priceLevel || Object.keys(p.offers ?? {}).length).map(p => [p.name, {
        priceLevel: p.priceLevel ?? null, offers: Object.fromEntries(Object.entries(p.offers ?? {}).map(([k, o]) => [k, { item: o.item, cents: o.cents, note: o.note ?? '' }]).sort()),
    }]).sort()),
    orders: s => sortJson(Object.values(s.orders ?? {}).map(o => ({ items: o.items, from: o.from, cents: o.cents, arrives: o.arrives, to: byName(s.places, o.to ?? null), status: o.status }))),
    businesses: s => sortJson(Object.values(s.businesses ?? {}).map(b => ({
        name: b.name, kind: b.kind, handle: b.handle, person: b.person, about: b.about, place: byName(s.places, b.place), knownBy: b.knownBy.includes('all') ? 'all' : b.knownBy.map(k => byName(s.characters, k)).sort(),
        client: byName(s.characters, b.client), owner: byName(s.characters, b.owner ?? null), askConvert: b.askConvert ?? null, viewerRate: b.viewerRate ?? null, tiers: b.tiers, referrals: b.referrals, perks: b.perks, bought: b.bought ?? [],
    }))),
    gearDefs: s => sortJson(Object.values(s.gearDefs ?? {})),
    gear: s => Object.fromEntries(Object.values(s.items).filter(i => i.gear).map(i => [
        i.name, { profile: i.gear.profile, stats: i.gear.stats, parts: i.gear.parts, news: i.gear.news ?? [], notes: i.gear.notes ?? null, off: !!i.gear.off },
    ]).sort()),
    ruleset: s => ({ rules: (s.ruleDefs ?? []).map(r => ({ id: r.id, enabled: r.enabled !== false })), capacity: s.capacityWhen ?? null }),
    ruleLog: s => (s.ruleLog ?? []).map(x => ({ rule: x.rule, owner: x.owner ? byName(s.characters, x.owner) : null, errors: x.errors.length })),
    notes: s => s.notes ?? '',
    voices: s => Object.fromEntries(Object.entries(s.voices ?? {}).map(([k, v]) => [byName(s.characters, k), v]).sort()),
    narration: s => s.narration ?? null,
    skills: s => Object.fromEntries(Object.entries(s.skillLog ?? {}).map(([k, v]) => [byName(s.characters, k), v]).sort()),
    tasks: s => Object.values(s.taskDefs ?? {}).map(x => Object.fromEntries(Object.entries(x).sort())).sort((a, b) => String(a.id).localeCompare(String(b.id))),
    tries: s => (s.taskLog ?? []).map(x => ({ at: x.at, task: x.task, who: x.who === 'shop' ? 'shop' : byName(s.characters, x.who), result: x.result })),
    habits: s => sortJson(Object.values(s.habits ?? {}).map(h => ({ ...Object.fromEntries(Object.entries(h).filter(([k]) => k !== 'id').sort()), who: byName(s.characters, h.who), place: byName(s.places, h.place), log: (s.habitLog?.[h.id] ?? []).map(t => (t.length === 16 ? `${t}:00` : t)) }))), // v1 wrote a skipped habit's time without seconds
    games: s => { const g = s.games?.[s.games.length - 1]; return { last: g ? { ...g, winners: g.winners.map(w => byName(s.characters, w)) } : null, tally: Object.fromEntries(Object.entries(s.gameTally ?? {}).map(([k, n]) => [byName(s.characters, k), n]).sort()) }; },
    residents: s => sortJson(Object.values(s.residents ?? {}).map(({ id, ...x }) => ({ ...x, home: byName(s.places, x.home), work: byName(s.places, x.work), routine: x.routine.map(y => ({ ...y, place: byName(s.places, y.place) })) }))),
    population: s => (s.population ? { count: s.population.count, seed: s.population.seed, met: Object.fromEntries(Object.entries(s.population.met ?? {}).map(([n, id]) => [n, byName(s.residents, id)])) } : null),
    traits: s => Object.fromEntries(Object.entries(s.traits ?? {}).map(([k, v]) => [byName(s.characters, k), v]).sort()),
    development: s => ({ people: Object.fromEntries(Object.entries(s.development ?? {}).map(([k, v]) => [byName(s.characters, k), v]).sort()), rules: s.traitRules ?? null }),
    drives: s => Object.fromEntries(Object.entries(s.drives ?? {}).filter(([, v]) => Object.keys(v).length).map(([k, v]) => [byName(s.characters, k), v]).sort()),
    goals: s => {
        const needs = n => (n ? { ...n, ...(n.place ? { place: byName(s.places, n.place) } : {}), ...(n.with ? { with: n.with.map(w => byName(s.characters, w)) } : {}) } : n);
        return sortJson(Object.values(s.goals ?? {}).map(({ id, ...g }) => ({ ...g, who: byName(s.characters, g.who), ...(g.needs ? { needs: needs(g.needs) } : {}), ...(g.alternatives ? { alternatives: g.alternatives.map(a => ({ ...a, needs: needs(a.needs) })) } : {}) })));
    },
    away: s => (s.absences ?? []).map(({ id, account, items, wears, ...e }) => ({ ...e, who: byName(s.characters, e.who), where: byName(s.places, e.where), with: e.with.map(w => byName(s.characters, w)), knownBy: e.knownBy.map(w => byName(s.characters, w)) })),
    outlets: s => Object.fromEntries(Object.values(s.outlets ?? {}).map(({ id: _id, ...o }) => [o.name, { ...o, payoutAccount: o.payoutAccount === null ? null : s.accounts?.[o.payoutAccount]?.name ?? `?${o.payoutAccount}`, receipts: o.receipts.map(x => ({ ...x, project: pt(s, x.project) })),
        ...(o.promos ? { promos: o.promos.map(x => (x.project === undefined ? x : { ...x, project: pt(s, x.project) })) } : {}), ...(o.promoSkipped ? { promoSkipped: o.promoSkipped.map(x => ({ ...x, project: pt(s, x.project) })) } : {}),
        ...(o.adSkipped ? { adSkipped: o.adSkipped.map(x => ({ ...x, project: pt(s, x.project) })) } : {}), ...(o.ads?.account ? { ads: { ...o.ads, account: s.accounts?.[o.ads.account]?.name ?? `?${o.ads.account}` } } : {}),
        ...(o.comments ? { comments: o.comments.map(x => ({ ...x, project: pt(s, x.project), ...(x.tags ? { tags: x.tags.map(b => s.businesses?.[b]?.name ?? `?${b}`) } : {}) })) } : {}),
        ...(o.inbox?.some(x => x.tags || x.local) ? { inbox: o.inbox.map(x => ({ ...x, ...(x.tags ? { tags: x.tags.map(b => s.businesses?.[b]?.name ?? `?${b}`) } : {}), ...(x.local ? { local: s.residents?.[x.local]?.name ?? `?${x.local}` } : {}) })) } : {}), ...(o.pastComments ? { pastComments: o.pastComments.map(x => ({ ...x, project: pt(s, x.project) })) } : {}),
        ...(o.shows ? { shows: o.shows.map(x => ({ ...x, who: x.who.map(w => byName(s.characters, w)) })) } : {}),
        ...(o.fans?.people ? { fans: { ...o.fans, people: Object.fromEntries(Object.entries(o.fans.people).map(([k, v]) => [k, byName(s.characters, v)])) } } : {}) }]).sort()),
    socials: s => s.socials ?? {},
    platforms: s => ({ defs: Object.fromEntries(Object.entries(s.platformDefs ?? {}).map(([k, d]) => [k, JSON.parse(JSON.stringify(d.channel?.payoutAccount ? { ...d, channel: { ...d.channel, payoutAccount: s.accounts?.[d.channel.payoutAccount]?.name ?? d.channel.payoutAccount } } : d))])), config: s.platformConfig ?? null }),
    postplans: s => { const on = id => s.outlets?.[id]?.name ?? `?${id}`;
        return { plans: Object.fromEntries(Object.values(s.postPlans ?? {}).map(p => [on(p.outlet), { ...p, outlet: on(p.outlet), cast: p.cast.map(w => byName(s.characters, w)) }]).sort()),
            banks: Object.fromEntries(Object.entries(s.postBanks ?? {}).map(([k, v]) => [on(k), v.map(id => pt(s, id))]).sort()) }; },
    autopilot: s => (s.autopilot ? { ...s.autopilot, ...(s.autopilot.voice ? { voice: byName(s.characters, s.autopilot.voice) } : {}) } : null),
    sponsors: s => {
        const pl = id => (id == null ? null : s.places?.[id]?.name ?? `?${id}`);
        const sp = Object.fromEntries(Object.values(s.sponsors ?? {}).map(({ id: _id, ...x }) => [x.name, { ...x, place: pl(x.place), business: x.business == null ? null : s.businesses?.[x.business]?.name ?? `?${x.business}` }]).sort());
        const deals = Object.values(s.sponsorDeals ?? {}).map(({ id: _id, ...d }) => ({ ...d, sponsor: s.sponsors?.[d.sponsor]?.name ?? `?${d.sponsor}`, outlet: s.outlets?.[d.outlet]?.name ?? `?${d.outlet}`, to: byName(s.characters, d.to),
            ...(d.project ? { project: pt(s, d.project) } : {}), ...(d.credit ? { credit: { ...d.credit, place: pl(d.credit.place) } } : {}) })).sort((x, y) => `${x.sponsor}|${x.at}`.localeCompare(`${y.sponsor}|${y.at}`));
        return { sponsors: sp, deals };
    },
    shoots: s => {
        const nm = id => byName(s.characters, id);
        const list = Object.values(s.shoots ?? {}).map(({ id: _id, ...x }) => ({ ...x, cast: x.cast.map(nm), crew: x.crew.map(nm), project: x.project ? pt(s, x.project) : null,
            room: x.room ? s.places?.[x.room]?.name ?? `?${x.room}` : null, ...(x.edit ? { edit: { ...x.edit, by: nm(x.edit.by) } } : {}) })).sort((a, b) => `${a.title}|${a.at}`.localeCompare(`${b.title}|${b.at}`));
        return { shoots: list, on: s.shootOn ? s.shoots?.[s.shootOn]?.title ?? `?${s.shootOn}` : null, concepts: s.shootConcepts ?? {}, scoring: s.shootScoring ?? null };
    },
    services: s => ({ services: s.services ?? {}, uses: s.serviceUses ?? [], localFansFrom: s.localFansFrom ?? null,
        customers: Object.fromEntries(Object.values(s.businesses ?? {}).filter(b => b.customers?.length).map(b => [b.name, b.customers])) }),
    referrals: s => Object.fromEntries(Object.values(s.businesses ?? {}).filter(b => b.tags?.length || b.leads?.length).map(b => [b.name, { told: b.told,
        tags: b.tags.map(x => ({ ...x, outlet: s.outlets?.[x.outlet]?.name ?? `?${x.outlet}`, project: x.project ? pt(s, x.project) : null })), leads: b.leads }])),
    screen: s => { const on = x => (x ? { ...x, outlet: s.outlets?.[x.outlet]?.name ?? `?${x.outlet}`, who: x.who.map(w => byName(s.characters, w)) } : null); return { browsing: on(s.browsing), watching: on(s.watching) }; },
    live: s => (s.live ? { ...s.live, outlet: s.outlets?.[s.live.outlet]?.name ?? `?${s.live.outlet}`, who: s.live.who.map(w => byName(s.characters, w)) } : null),
    projects: s => Object.fromEntries(Object.values(s.projects ?? {}).map(({ id: _id, ...p }) => [p.title, { ...p, ...(p.sponsor ? { sponsor: s.sponsors?.[s.sponsorDeals?.[p.sponsor]?.sponsor]?.name ?? `?${p.sponsor}` } : {}), ...(p.custom ? { custom: { ...p.custom, outlet: s.outlets?.[p.custom.outlet]?.name ?? `?${p.custom.outlet}` } } : {}), participants: p.participants.map(w => byName(s.characters, w)), ...(p.captured ? { captured: Object.fromEntries(Object.entries(p.captured).map(([k, v]) => [s.characters[k]?.name ?? `?${k}`, v]).sort()) } : {}), deal: p.deal === null ? null : s.deals?.[p.deal]?.title ?? `?${p.deal}`, release: p.release ? { ...p.release, ...(p.release.tags ? { tags: p.release.tags.map(b => s.businesses?.[b]?.name ?? `?${b}`) } : {}), outlet: s.outlets?.[p.release.outlet]?.name ?? `?${p.release.outlet}` } : null }]).sort()),
    cameras: s => {
        const who = x => (x == null ? x : s.characters[x]?.name ?? `?${x}`), pl = x => (x == null ? x : s.places[x]?.name ?? `?${x}`);
        return Object.fromEntries(Object.values(s.cameras ?? {}).map(({ id: _id, ...c }) => [c.name, { ...c, place: pl(c.place), holder: who(c.holder), target: who(c.target), project: c.project === null ? null : s.projects?.[c.project]?.title ?? `?${c.project}`,
            ...(c.startedIn !== undefined ? { startedIn: pl(c.startedIn) } : {}), ...(c.readied ? { readied: { ...c.readied, shows: c.readied.shows.map(who) } } : {}),
            ...(c.photos ? { photos: c.photos.map(p => ({ ...p, people: p.people.map(who), bare: Object.fromEntries(Object.entries(p.bare).map(([k, v]) => [who(k), v])) })) } : {}) }]).sort());
    },
    kit: s => Object.fromEntries(Object.entries(s.kit ?? {}).map(([id, k]) => [s.items?.[id]?.name ?? `?${id}`, k]).sort()),
    gallery: s => {
        const who = x => (x !== null && s.characters[x] ? s.characters[x].name : x);
        return Object.values(s.media ?? {}).map(({ id: _id, ...m }) => ({ ...m, by: m.by.map(who), shows: m.shows.map(who), project: m.project === null ? null : s.projects?.[m.project]?.title ?? `?${m.project}`, copies: m.copies.map(c => ({ ...c, item: c.item === null ? null : s.items?.[c.item]?.name ?? `?${c.item}`, holder: who(c.holder), ...(c.from ? { from: who(c.from) } : {}) })) })).sort((a, b) => `${a.title}|${a.at}`.localeCompare(`${b.title}|${b.at}`));
    },
    hours: s => Object.fromEntries(Object.values(s.places).filter(p => p.hours).map(p => [p.name, { hours: p.hours, now: life.openStatus(s, p.id) }]).sort()),
    encounters: s => ({
        defs: Object.fromEntries(Object.entries(s.encounterDefs ?? {}).map(([k, d]) => [k, { ...d, places: d.places.map(p => byName(s.places, p)), needs: d.needs.map(w => byName(s.characters, w)), drawnTo: d.drawnTo.map(w => ({ ...w, who: byName(s.characters, w.who) })) }])),
        encounters: Object.values(s.encounters ?? {}).map(({ id: _id, ...e }) => ({ ...e, place: byName(s.places, e.place) })).sort((a, b) => String(a.key).localeCompare(String(b.key))),
        visit: s.visit ? { ...s.visit, place: byName(s.places, s.visit.place) } : null,
    }),
    floorplans: s => {
        const pn = k => byName(s.places, k);
        return Object.fromEntries(Object.entries(s.plans ?? {}).map(([b, p]) => [pn(b), {
            ...p, rooms: Object.fromEntries(Object.entries(p.rooms).map(([k, v]) => [pn(k), v])), anchors: Object.fromEntries(Object.entries(p.anchors).map(([k, v]) => [pn(k), { ...v, room: pn(v.room) }])),
            portals: p.portals.map(x => ({ ...x, between: x.between.map(pn) })), ...(p.entrance ? { entrance: pn(p.entrance) } : {}),
        }]).sort());
    },
    trips: s => {
        const m = s.travelMap ?? { coords: {} };
        return {
            coords: Object.fromEntries(Object.entries(m.coords ?? {}).map(([k, v]) => [byName(s.places, k), v]).sort()), road: m.road ?? null, local: m.local ?? null, fares: m.fares ?? null,
            trips: (s.trips ?? []).map(t => ({ ...t, who: t.who.map(w => byName(s.characters, w)), from: byName(s.places, t.from), to: byName(s.places, t.to), by: s.items?.[t.by]?.name ?? t.by })),
        };
    },
    threads: s => Object.values(s.threads ?? {}).map(({ id: _id, ...x }) => x).sort((a, b) => String(a.title).localeCompare(String(b.title))),
    slips: s => s.slips ?? [],
    city: s => {
        const named = e => (e.place ? { ...e, place: byName(s.places, e.place) } : e);
        return { log: (s.city?.log ?? []).map(named), news: (s.news ?? []).map(named), claims: s.claims ?? {}, releases: s.claimReleases ?? {}, life: s.citylife ?? null };
    },
    // ---- P09.1 the city's weekly life ----
    cityLife: s => s.citylife ? { since: s.citylife.since ?? null, through: s.citylife.through ?? null, log: (s.citylife.log ?? []).map(e => (e.place ? { ...e, place: byName(s.places, e.place) } : e)) } : null,
    cityPeople: s => Object.fromEntries(Object.values(s.residents ?? {}).map(r => [r.name, { home: byName(s.places, r.home), ...(r.city ?? {}) }]).sort()),
    closures: s => Object.fromEntries(Object.values(s.places).filter(p => p.closed).map(p => [p.name, p.closed]).sort()),
    profiles: s => {
        const byWho = m => (m ? Object.fromEntries(Object.entries(m).map(([k, v]) => [byName(s.characters, k), v]).sort()) : null);
        const n = s.npcConf ?? {}, p = s.peopleConf ?? {}, q = s.personaConf ?? {};
        return {
            npc: { on: !!n.on, auto: !!n.auto, skip: (n.skip ?? []).map(k => byName(s.characters, k)).sort(), tried: byWho(n.tried) }, npcs: byWho(s.npcs ?? {}),
            people: { on: !!p.on, auto: !!p.auto, tried: byWho(p.tried) }, persons: byWho(s.people ?? {}),
            persona: { on: !!q.on, auto: !!q.auto, canon: (q.canon ?? []).map(k => byName(s.characters, k)).sort(), tried: byWho(q.tried), suggestions: (q.suggestions ?? []).map(g => ({ ...g, who: byName(s.characters, g.who) })) },
            personas: byWho(s.personas ?? {}),
        };
    },
    details: s => Object.fromEntries(Object.values(s.characters).map(c => [c.name, {
        ...Object.fromEntries(['posture', 'appearance', 'mood', 'activity', 'notes', 'description', 'visual'].map(k => [k, c[k] ?? ''])), profile: c.profile ?? null,
    }]).sort()),
    player: s => Object.values(s.characters).filter(c => c.player).map(c => c.name).sort(),
    permits: s => sortJson(Object.values(s.permits ?? {}).map(x => ({ who: byName(s.characters, x.who), from: byName(s.characters, x.from), what: x.what, every: x.every, uses: x.uses ?? 0, lastUsed: x.lastUsed }))),
};
function waits(s, chosen) {
    return sortJson(Object.values(s.awaits ?? {}).map(w => ({
        who: life.partyName(s, w.who), from: life.partyName(s, w.from), about: w.about, kind: w.kind, since: w.since, status: w.status,
        ...(chosen ? { fits: fits(w) } : { at: w.at }), due: w.status === 'waiting' && diffMinutes(w.at, s.clock.now) >= 0,
        ...(w.answeredAt ? { answeredAt: w.answeredAt } : {}), ...(w.how ? { how: w.how } : {}),
    })));
}
/** A reply time of the right kind: at least 40 minutes on; a person's in waking hours (8 AM to 11 PM), a business's in office hours. */
export function fits(w) {
    const d = new Date(Date.parse(`${w.at}Z`)), h = d.getUTCHours(), day = d.getUTCDay();
    if (diffMinutes(w.since, w.at) < 40) return false;
    return w.kind === 'business' ? day >= 1 && day <= 5 && h >= 9 && h < 17 : h >= 8 && h < 23;
}
// Questions about space, asked by names.
const idOf = (table, name) => Object.values(table).find(r => r.name === name)?.id ?? null;
const ASK = {
    reach: (s, q) => space.canReach(s, idOf(s.characters, q.who), idOf(s.items, q.item)).answer,
    see: (s, q) => space.canSee(s, idOf(s.characters, q.who), idOf(s.characters, q.target) ?? idOf(s.items, q.target)).answer,
    hear: (s, q) => space.canHear(s, idOf(s.characters, q.who), idOf(s.characters, q.other)).answer,
    go: (s, q) => space.canTraverse(s, idOf(s.characters, q.who), idOf(s.places, q.to)).answer,
    hands: (s, q) => space.freeHands(s, idOf(s.characters, q.who)).free,
    seats: (s, q) => space.availableSeats(s, idOf(s.places, q.place)).free,
    light: (s, q) => physical.lightAt(s, idOf(s.places, q.place)),
    expected: (s, q) => fluids.expectedMl(s, idOf(s.characters, q.who), q.kind),
    // P09.2: what someone could do about a goal in a window, and where goals get in each other's way.
    plan: (s, q) => goals.planOptions(s, Object.values(s.goals).find(g => g.title === q.goal).id, q.from, q.to).map(o => ({ ...o, ask: o.ask.map(id => s.characters[id].name), place: o.place ? s.places[o.place].name : null })),
    clashes: s => goals.goalConflicts(s).map(x => x.why).sort(),
    willing: (s, q) => (({ answer, score }) => ({ answer, score }))(stances.willingness(s, idOf(s.characters, q.who), idOf(s.characters, q.by), q.what, { how: q.how })),
};

export function observe(s, keys, asks) {
    // A copy: an observation must not change when the state does later.
    const out = Object.fromEntries(keys.map(k => [k, structuredClone(OBSERVE[k](s))]));
    if (asks?.length) out.answers = asks.map(q => ({ ...q, answer: ASK[q.q](s, q) }));
    return out;
}

const hash = x => createHash('sha256').update(JSON.stringify(x)).digest('hex').slice(0, 16);
const files = readdirSync(join(ROOT, 'parity')).filter(f => f.endsWith('.json')).map(f => f.slice(0, -5)).filter(f => !only.length || only.includes(f)).sort();
let problems = 0;
for (const family of files) {
    const spec = JSON.parse(readFileSync(join(ROOT, 'parity', `${family}.json`), 'utf8'));
    const scenarios = spec.scenarios.map(sc => {
        const s = emptyState();
        const steps = sc.steps.map((st, n) => {
            // "@turn": the passes that run after each message's operations (touch, then arousal).
            // "@campaign": what loading a campaign sets (its rules, capacity condition and happenings); "@rules": the rule pass after a message.
            const r = st.legacy.op === '@turn' ? (physical.physicalPass(s), bedjs.bedPass(s), { ok: true })
                : st.legacy.op === '@campaign' ? (s.ruleDefs = structuredClone(st.legacy.rules ?? []), s.capacityWhen = structuredClone(st.legacy.capacity ?? null), s.macroDefs = structuredClone(st.legacy.macros ?? []), { ok: true })
                : st.legacy.op === '@rules' ? (runRules(s), { ok: true })
                : st.legacy.op === '@encounters' ? (encounters.encounterPass(s), { ok: true })
                : st.legacy.op === '@localFans' ? (s.localFansFrom = s.clock.now, { ok: true })
                : st.legacy.op === '@cameras' ? (mediajs.cameraPass(s), shootjs.shootPass(s, LEGACY_OPS), { ok: true })
                : applyOp(s, structuredClone(st.legacy), { src: st.src ?? 'user' });
            const outcome = r.ok ? { ok: true } : { ok: false, code: r.code, reason: r.reason };
            if (st.expect && (st.expect === 'ok') !== r.ok) throw new Error(`${family} / ${sc.name} step ${n + 1}: legacy ${r.ok ? 'accepted' : `refused (${r.reason})`}, scenario says ${st.expect}`);
            return { ...outcome, ...(st.observe || st.ask ? { seen: observe(s, st.observe ?? [], st.ask) } : {}) };
        });
        return { name: sc.name, steps };
    });
    const out = JSON.stringify({ family, source: sha, scenarios: hash(spec.scenarios), recorded: scenarios }, null, 2) + '\n';
    const path = join(ROOT, 'fixtures/parity', `${family}.json`);
    const had = existsSync(path) ? readFileSync(path, 'utf8') : null;
    if (write) { if (had !== out) { writeFileSync(path, out); console.log(`wrote fixtures/parity/${family}.json`); } }
    else if (had !== out) { problems++; console.log(`DRIFT fixtures/parity/${family}.json: ${had === null ? 'missing' : 'differs from the legacy engine'}`); }
    const steps = scenarios.reduce((n, sc) => n + sc.steps.length, 0);
    console.log(`${family}: ${spec.scenarios.length} scenarios, ${steps} steps, ${spec.ops.length} legacy operations`);
}
console.log(`legacy-record: ${problems} problems`);
process.exit(problems ? 1 : 0);
