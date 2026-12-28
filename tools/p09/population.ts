// P09.4: how the engine's time costs grow with the number of residents, side by side with Continuum Next 0.99.160 on the
// same made-up city (its tools/population-budget.mjs). Nothing is saved. Runs the two alternately, so both see the same machine.
// `--singly` adds residents one by one, as a story does, and not all at once, as its world does.
//   node tools/p09/population.ts [--legacy ../continuum-next-reference] [--runs 30] [100 1000 10000] [--out file.json]
import { spawnSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { cpus, totalmem } from 'node:os';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import { changeBundle, emptyState, plan, replay, type Bundle, type EventBody, type HistoryEvent, type ModuleEvent, type Operation, type Role, type World } from '@cn2/core';
import { CATALOG } from '@cn2/modules';

const args = process.argv.slice(2), flag = (n: string) => { const i = args.indexOf(n); return i < 0 ? null : args.splice(i, 2)[1]!; };
const legacy = flag('--legacy'), runs = Number(flag('--runs') ?? 30), out = flag('--out'), one = flag('--one'), singly = args.includes('--singly'), counts = args.map(Number).filter(Boolean);
const op = (kind: string, payload: unknown): Operation => ({ kind, schema: Math.max(...CATALOG.modules.filter(m => m.commands[kind]).map(m => m.commands[kind]!.schema)), payload });
const HOURS = 60, FIRST = 9;

type Sample = { build: number; hours: number[]; day: number; week: number; replay?: number; stateBytes: number };
/** Where each resident works and when: every tenth has a routine, as in the legacy tool. */
const routine = (i: number) => (i % 10 === 0 ? [{ days: 'mon-fri', from: '08:00', to: '16:00', place: `Venue ${i % 20}`, doing: 'works' }] : undefined);

function v2(n: number): Sample {
    const bundle: Bundle = [...new Set(CATALOG.modules.map(m => m.id))].map(id => ({ id, version: CATALOG.versions(id).at(-1)! }));
    let world: World = changeBundle(CATALOG, emptyState(CATALOG).world, {}, CATALOG.base, bundle).world, k = 0;
    const events: HistoryEvent[] = [{ seq: 1, id: 'e1', body: { type: 'modules.changed', action: 'set', bundle: [...bundle] } as EventBody }];
    const run = (ops: Operation[], role: Role = 'owner') => {
        const r = plan(CATALOG, bundle, world, { ops, role, actorId: null, newId: () => `x${++k}` });
        if (!r.ok) throw new Error(r.errors.map(e => e.message).join('; '));
        world = r.world; events.push({ seq: events.length + 1, id: `e${events.length + 1}`, body: { type: 'module', ops: [...r.ops], events: [...r.events] as ModuleEvent[] } });
    };
    run([op('clock.begin', { at: '2026-10-05T09:00' }), op('place.create', { name: 'Bayside', sort: 'city' }), op('place.create', { name: 'Harbor View 804', parent: 'Bayside', sort: 'apartment' })]);
    for (let v = 0; v < 20; v++) run([op('place.create', { name: `Venue ${v}`, parent: 'Bayside', sort: v % 2 ? 'cafe' : 'shop' }), op('hours.set', { place: `Venue ${v}`, hours: '8–20' })]);
    run([op('actor.create', { name: 'Sam Carter' }), op('actor.create', { name: 'Robin Hale' }), op('scene.player', { actor: 'Sam Carter' }), op('place.move', { actor: 'Sam Carter', to: 'Harbor View 804' }), op('place.move', { actor: 'Robin Hale', to: 'Venue 1' })]);
    let t = performance.now();
    const people = Array.from({ length: n }, (_, i) => { const r = routine(i); return op('resident.add', { name: `Res${i} Kim`, age: 20 + (i % 50), inWorld: true, ...(r ? { routine: r } : {}) }); });
    if (singly) for (let i = 0; i < n; i += 50) run(people.slice(i, i + 50));
    else run([op('resident.many', { people: people.map(x => x.payload) })]);
    const build = performance.now() - t;
    run([op('city.life', { since: '2026-08-24' }), op('resident.population', { count: n * 10, seed: 'budget' })]);
    const time = (minutes: number) => { t = performance.now(); run([op('clock.advance', { minutes })]); return performance.now() - t; };
    time(60);
    const hours = Array.from({ length: runs }, () => time(HOURS)), day = time(1440), week = time(7 * 1440);
    t = performance.now(); const again = replay(CATALOG, events); const replayMs = performance.now() - t;
    if (JSON.stringify(again.world) !== JSON.stringify(world)) throw new Error('the replay differs');
    return { build, hours, day, week, replay: replayMs, stateBytes: JSON.stringify(world).length };
}
async function v1(n: number, root: string): Promise<Sample> {
    const load = (f: string) => import(pathToFileURL(resolve(root, f)).href), { applyOp } = await load('src/state/ops.js'), { emptyState: empty } = await load('src/state/model.js'), ctx = { src: 'user', limits: { maxAdvanceMinutes: 1e9 } }, s = empty();
    s.clock.now = '2026-10-05T09:00:00'; s.campaign = { id: 'budget', title: 'Budget', world: { id: 'budget-city', title: 'Budget City' } };
    const run = (o: object) => { const r = applyOp(s, o, ctx); if (!r.ok) throw new Error(r.reason); };
    run({ op: 'place.add', name: 'Bayside', kind: 'city' }); run({ op: 'place.add', name: 'Harbor View 804', parent: 'Bayside', kind: 'apartment' });
    for (let v = 0; v < 20; v++) { run({ op: 'place.add', name: `Venue ${v}`, parent: 'Bayside', kind: v % 2 ? 'cafe' : 'shop' }); run({ op: 'place.set', place: `Venue ${v}`, hours: '8–20' }); }
    run({ op: 'char.add', name: 'Sam Carter', player: true, location: 'Harbor View 804' }); run({ op: 'char.add', name: 'Robin Hale', location: 'Venue 1' });
    let t = performance.now();
    for (let i = 0; i < n; i++) { const r = routine(i); run({ op: 'resident.add', name: `Res${i} Kim`, age: 20 + (i % 50), inWorld: true, ...(r ? { routine: r } : {}) }); }
    const build = performance.now() - t;
    run({ op: 'citylife.start', since: '2026-08-24' }); run({ op: 'population.set', count: n * 10, seed: 'budget' });
    const time = (minutes: number) => { t = performance.now(); run({ op: 'clock.advance', minutes }); return performance.now() - t; };
    time(60);
    return { build, hours: Array.from({ length: runs }, () => time(HOURS)), day: time(1440), week: time(7 * 1440), stateBytes: JSON.stringify(s).length };
}

if (one) {
    const n = Number(one);
    console.log(JSON.stringify(legacy ? await v1(n, legacy) : v2(n)));
} else {
    const p95 = (l: number[]) => [...l].sort((a, b) => a - b)[Math.min(l.length - 1, Math.ceil(l.length * 0.95) - 1)]!, mid = (l: number[]) => p95(l.length ? [[...l].sort((a, b) => a - b)[Math.floor(l.length / 2)]!] : [0]), f = (x: number) => (x < 10 ? x.toFixed(1) : String(Math.round(x)));
    const results: Array<{ n: number; engine: string } & Sample> = [];
    const child = (n: number, which: string | null): Sample => {
        const r = spawnSync(process.execPath, [import.meta.filename, '--one', String(n), '--runs', String(runs), ...(which ? ['--legacy', which] : [])], { encoding: 'utf8', maxBuffer: 1e8 });
        if (r.status !== 0) throw new Error(r.stderr);
        return JSON.parse(r.stdout) as Sample;
    };
    console.log(`${cpus()[0]!.model}, ${Math.round(totalmem() / 2 ** 30)} GB, Node ${process.versions.node}; ${runs} hours each, first ${FIRST}:00\n`);
    console.log('| Residents | Engine | Add them | 1 hour, median | 1 hour, p95 | 1 day | 1 week | Replay | State |\n|---|---|---|---|---|---|---|---|---|');
    for (const n of counts.length ? counts : [100, 1000, 10_000]) for (const which of legacy ? [null, legacy] : [null]) {
        const s = child(n, which); results.push({ n, engine: which ? 'v1' : 'v2', ...s });
        console.log(`| ${n} | ${which ? 'v1' : 'v2'} | ${f(s.build)} ms | ${f(mid(s.hours))} ms | ${f(p95(s.hours))} ms | ${f(s.day)} ms | ${f(s.week)} ms | ${s.replay ? `${f(s.replay)} ms` : ''} | ${(s.stateBytes / 1e6).toFixed(2)} MB |`);
    }
    if (out) writeFileSync(out, `${JSON.stringify({ cpu: cpus()[0]!.model, node: process.versions.node, runs, results }, null, 1)}\n`);
}
