# Countdown matching

Local follow-up to abeede5. The [countdown tests](../apps/server/test/countdown.test.ts) use synthetic train departures to cover singular and plural references in either direction, held time advances, reversible edits and competing plans. Both new tests failed before the fix. All 51 targeted checks passed after the change, along with type checking, kit verification and diff checks.

The matcher covers regular English forms. Ambiguous matches remain unchanged. No historical reply rewrite or migration. No live provider, browser or full CI run for this change.
