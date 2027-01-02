# Server AI assessment observations

1 January 2027, Windows development machine, Node 24.24.0, implementation `a88d96d335287f8cefd8298850bdbda6210b4665`. Synthetic data only. This is an exploratory baseline for the [assessment](../docs/SERVER-AI-ASSESSMENT.md), outside release qualification.

## Application timing

Run each size in its own process from the repository root.

```sh
node --expose-gc tools/p16/load.ts 100
node --expose-gc tools/p16/load.ts 25000
```

Each cell gives median / p95 in milliseconds over 30 samples after warmup. Size counts initial messages, two per turn. The fixture expands a small story through import and replay. A different density of items, facts or rules can produce very different costs.

| Measurement | 100 | 25,000 |
| --- | ---: | ---: |
| Read open story | 5.9 / 7.3 | 16.9 / 37.0 |
| Build scene | 4.2 / 5.0 | 3.5 / 4.2 |
| Reopen store and read | 9.2 / 11.0 | 298.6 / 357.0 |
| Read during another story's delayed response | 5.9 / 6.4 | 13.4 / 19.1 |
| Submit and commit scripted turn | 15.4 / 17.5 | 68.0 / 92.6 |

Peak process RSS was about 186 and 556 MiB respectively, including fixture work. Event loop p95 delay across the mixed exercises was 29.6 and 323.0 ms. These are single runs on a shared development host, with possible concurrent process activity. Reopen retains OS file cache. The independent read uses another story with a delayed scripted response. The append includes application processing with a scripted writer. These operations are separate experiments and their durations cannot be summed to estimate a user's wait.

The largest observed increase was reopening. Profile replay, reads and projection reconstruction separately before attributing that to disk. Repeat with concurrent users and dense worlds. Isolate event loop stalls by stage. No evidence here establishes that hardware, provider inference or the database dominates a live turn.

## Functional probes

From the root, the first command passed 53 tests and the second passed 16.

```sh
node --test --test-concurrency=1 apps/server/test/gateway.test.ts apps/server/test/turn-overlap.test.ts apps/server/test/turn-boundaries.test.ts apps/server/test/slow-tracker.test.ts apps/server/test/tracking-parity.test.ts apps/server/test/campaign.test.ts
node --test packages/intelligence/test/views.test.ts packages/intelligence/test/records.test.ts packages/intelligence/test/efficiency.test.ts
```

These cover existing gateway, campaign, tracking, memory views and context behavior. They do not test the proposed scheduler or local-only policy.

## Browser checks

From `apps/web`, all three Chromium workspace cases passed in the final run. The cases covered 1,000-turn paging and reload, streamed text saved once and reload during a reply.

```sh
npx playwright test story.spec.ts long.spec.ts --project workspace --trace off --workers 1 --grep "a turn streams|1,000 turns|a reload mid-reply"
```

The initial sandbox run could not find Chromium and logged a scheduled backup warning in its temporary server. A retry hit the lingering test listener on port 5290. After stopping that fixture and using the installed browser cache, the clean run passed without that backup warning. Backup reliability was not assessed. Build warnings included large chunks and dependency annotations.

## Remaining measurements

Real model throughput, blind prose quality, actual GPU fit, production storage and browser paint timings remain unmeasured. No live provider, personal data, physical device or production deployment was used. No held-out tuning or release gate changes.
