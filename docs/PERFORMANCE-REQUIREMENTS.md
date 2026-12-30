# Performance, responsiveness and capacity

[Kit index](../README.md) · [Execution order](DEVELOPMENT-ROADMAP.md)

## Measurable starting budgets

The following are design targets pending a fixed-machine baseline. They are not observed v2 performance. Separate model service time from local work and measure both end-to-end and stage latency.

| Workload | Initial candidate target |
| --- | --- |
| 5k / 10k messages, cached view | p95 ≤250 / 600 ms respectively |
| 25k messages, cold / warm | p95 ≤3.5 s / 1 s |
| 25k messages, append / context assembly | p95 ≤250 / 30 ms excluding network |
| Isolated 25k fixture process | Investigate above 600 MiB RSS or steady retained growth |
| Independent read while another story waits two seconds | p95 ≤250 ms |
| 100, 1k and 10k residents | At 10k improve build and hour-advance p95 by 30% against calibrated v1 |
| Ordinary play | Investigate sustained regressions over 10% under identical workload |
| Human-facing progress | Acknowledge accepted work promptly and expose the actual current stage |
## Protocol

Use the target self-hosted machine or a documented replica. Record CPU, memory, competing loads, storage, runtime, database and container limits. Run warm-up, then at least 30 measured repetitions per release case. Alternate test order. Save samples, median, p95, peak RSS, post-GC growth, event-loop delay, active connections, queue depth, lock wait, first streamed token, final text and background settlement. Report host timings separately. Never assume a synthetic test predicts a specific server.

Test 100, 1k, 5k, 10k and 25k histories, two-character and dense campaigns, five concurrent players, unrelated stories, a shared world and bulk population. Compare semantic state and review queues after each optimization. Measure activated residents separately from stored residents. Profile database indexes, projection invalidation, due-event scans, bulk insertion, hot caches and serialization before adding workers. Recheck web-worker clone overhead. Use a bounded work pool and per-story fairness under pressure.

Record AI calls, usage, measured latency, quality delta and failures by purpose. Improve context relevance and parallel execution before sacrificing content. Do not impose a universal call quota or use lower quality as a silent fallback. Measure operating cost for operator visibility and later evidence-based optimization.

## Measured: residents and time (P09.4)

`node tools/p09/population.ts --legacy ../continuum-next-reference --runs 30`: the same made-up city in both engines, alternately, each in a process of its own; 30 single hours, then a day and a week. AMD Ryzen 5 5500, 32 GB, Node 24.24.0, the owner's PC with other programs open; not the server. Samples: `evidence/P09/P09.4-population.json`.

| Residents | Engine | Add them | 1 hour, median | 1 hour, p95 | 1 day | 1 week |
| --- | --- | --- | --- | --- | --- | --- |
| 100 | v2 | 6.4 ms | 0.3 ms | 0.8 ms | 0.3 ms | 0.9 ms |
| 100 | v1 | 3.1 ms | 1.0 ms | 1.6 ms | 0.8 ms | 1.5 ms |
| 1,000 | v2 | 21 ms | 1.0 ms | 1.7 ms | 0.7 ms | 5.7 ms |
| 1,000 | v1 | 124 ms | 3.1 ms | 4.3 ms | 2.7 ms | 14 ms |
| 10,000 | v2 | 120 ms | 10 ms | 13 ms | 9.7 ms | 134 ms |
| 10,000 | v1 | 15.1 s | 40 ms | 51 ms | 38 ms | 778 ms |

At 10,000 the hour's p95 is 74% lower than v1's, and adding them all at once (`resident.many`) takes under 1% of v1's time: the target of 30% is met for both. v1 can only add one at a time. **Adding them one at a time is slower in v2**: 1,000 in 0.16 s (v1 0.12 s), 10,000 in 32 s (v1 15 s), so whatever brings a town must use `resident.many`.

Skipping ahead (`node tools/p09/skip.ts`): a year with 1,000 residents takes 6.8 s; a step holds up other requests for 17 ms at the median, 30 ms at p95, 63 ms at most. 90 days with 10,000 residents: 11.1 s; 87, 285 and 1,064 ms. The last is over the 250 ms wanted for an independent read; stories of that size need the snapshot of a large state to be cheaper (P16).

## P16 local baseline

[Qualification](../evidence/P16/P16.5.md) runs one fresh process per history size with warm-up and 30 samples. Cold reopens SQLite with OS caches intact. Warm and cold order alternates. Independent reads use a second story waiting on a two-second scripted response in the same file. Appends include the director and scripted extraction, with growing history. Scene construction is a partial context measurement. RSS includes fixture creation. Heap growth is a post-GC delta across the whole measured run. Event-loop delay includes setup. Target instrumentation and device testing remain separate.

The P16 long-history follow-up uses the same five process sizes and 30 samples. Compare the [original table and repeated run](../evidence/P16/P16.5.md). Warm reads can reuse immutable rows and replay. Cold reads reopen the store. Include the import high-water mark and report every overrun.

After the first follow-up, profiling still found repeated text joins, full validation replay, unnecessary note and queue scans and large trace writes. Repeat all controls after the second follow-up and migration 22. The 25k sample must include the complete persisted manifest.

The [P16 candidate](../evidence/P16/P16.5.md) measured 109 ms p95 for scripted append, 7 ms scene assembly, 33 ms independent read and 584 MiB peak RSS at 25k messages. Cold reopen rose to 509 ms from 391 ms. Repeat cold-start profiling and RSS on target hardware.
