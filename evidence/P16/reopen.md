# Full transcript reopen experiment

1 January 2027. Offline working tree based on `a88d96d`, Windows development host, Node 24.24.0. Exploratory result outside the release gate.

An inspector profile over twelve cold reopens of a 25,000-message synthetic story identified bulk revision reads as a major cost. The displayed transcript used the full revision query even though it only needed ID and text. The new SQLite projection requests those two columns in batches of up to 500 revision IDs. It retains the current cache size, invalidation, transaction isolation and full-record fallback.

Run at the repository root with Node 24 first on PATH.

```sh
node tools/p16/reopen.ts 100
node tools/p16/reopen.ts 25000
node --test apps/server/test/long-history.test.ts
```

Each size uses one synthetic store. One warm-up pair and 30 measured pairs alternate execution order. Each sample opens a new SQLite connection and requests the whole story view. The OS file cache stays warm. Each pair checks deep equality of the full result. Times in milliseconds exclude close and equality checks.

| Messages | Query | Median | p95 | Maximum |
| ---: | --- | ---: | ---: | ---: |
| 100 | Full records | 12.1 | 17.1 | 18.7 |
| 100 | Text projection | 11.4 | 15.0 | 15.8 |
| 25,000 | Full records | 333.5 | 395.6 | 408.0 |
| 25,000 | Text projection | 243.4 | 303.6 | 305.4 |

All pairs matched. The long history tests passed, including edits, undo, fork isolation, denied access, full-record fallback, unknown and duplicate IDs, and purge from a second connection. These timings include contention on the development host. They do not predict the latency of a paginated browser view or a real model call. No production data or provider was used.
