# Hybrid activity timing

Verified offline against scripted models and synthetic stories. See [timing rules](../docs/TURN-CONTRACT.md#hybrid-activity-timing) and [tests](../apps/server/test/hybrid-time.test.ts). The tracker can suggest estimates in its normal response. The engine validates and combines them, with common activity defaults during failed reads. No data migration or historical retiming.

247 tests passed across the selected server, intelligence, core and persistence suites. TypeScript, import boundaries, generated module checks and kit verification passed. Full CI, browser regression, real provider behavior and device play remain untested for this change. The text rules recognize a bounded set of English activity descriptions. Unrecognized actions can still rely on explicit elapsed time.
