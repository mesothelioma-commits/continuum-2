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
