// P09.4: how long a skip ahead of a year takes, and how long one step holds up everything else. A made-up story on a
// real SQLite file (a new temporary folder).   node tools/p09/skip.ts [days] [residents]
import { skipHandler, startSkip, workOnce } from '@cn2/application';
import { op, setup } from '../../apps/server/test/play.ts';

const days = Number(process.argv[2] ?? 365), n = Number(process.argv[3] ?? 1000), e = setup({});
e.run(op('resident.many', { people: Array.from({ length: n }, (_, i) => ({ name: `Res${i} Kim`, age: 20 + (i % 50), inWorld: true })) }), op('goal.set', { who: 'Robin Vale', title: 'mend the net', auto: true, needs: { minutes: 60 } }));
const r = startSkip(e.ctx(), e.p, e.story, { ...e.cmd(), until: days * 1440 });
if (r.kind !== 'ok') throw new Error(JSON.stringify(r));
const held: number[] = []; let last = performance.now();
const tick = () => { const t = performance.now(); held.push(t - last); last = t; if (going) setImmediate(tick); };
let going = true; setImmediate(tick);
const t = performance.now(), how = await workOnce(e.p, 'w', { leaseMs: 60_000, handlers: { skip: skipHandler(e.publish) } }), took = performance.now() - t;
going = false; held.sort((a, b) => a - b);
console.log(`${days} days, ${n} residents: ${how} at ${e.now()} in ${(took / 1000).toFixed(1)} s; one step holds up the server p50 ${held[held.length >> 1]!.toFixed(0)} ms, p95 ${held[Math.floor(held.length * 0.95)]!.toFixed(0)} ms, most ${held.at(-1)!.toFixed(0)} ms`);
