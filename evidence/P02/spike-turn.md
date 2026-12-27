# P02 spike · one native turn (ADR-0002 first session)

27 December 2026 · Node 22.19.0 (TypeScript by type stripping, no packages) · SQLite (node:sqlite) · offline, synthetic, fixed-playback provider double · reviewer: owner (pending)

The contract is [docs/TURN-CONTRACT.md](../../docs/TURN-CONTRACT.md): random ids for conversation, branch, message, revision, attempt, operation and command; expected-head checks; a reply staged beat by beat at each beat's own time; checks with typed verdicts; repairs only on a cited contradiction with an exact span; one transaction for revision, operations and head; crash recovery by attempt status; undo of state and prose together. The spike is spikes/turn (checker.ts, engine.ts) and may be dropped at the P02 gate.

| Check and command | Expected | Observed | Artifact | Result |
| --- | --- | --- | --- | --- |
| Tests written first, run without the implementation | fail | the test file fails: the checker module does not exist | [spike-turn-before.txt](spike-turn-before.txt) | fail as expected |
| `node --experimental-strip-types --test spikes/turn/test/gameplay.test.ts` | G01–G04, crash recovery at three points, stale refusal pass | 8 of 8 pass | [spike-turn.tap](spike-turn.tap) | pass |
| Each failure the review found put back into a copy, one at a time | the matching tests fail | judging beats at the start time (finding 2): G02, G03 and G04 fail; letting consistent or unknown verdicts edit (finding 1): G01 fails; no citation needed: G01; a past time checked as current: G04; a plan moving the clock: G02; a retry not finding its receipt: the three crash tests; regenerating a stored reply on retry: two crash tests; skipping the head check: the stale test; undo moving the head but not the state: G04 | — | pass (every mutation caught) |

**What this shows.** A reply that crosses an appointment keeps its dialing line; a jump to Tuesday keeps the greeting; a current time is corrected and a historical one is not; a checker that finds nothing wrong cannot delete anything; a crash before or after the commit, retried with the same command, gives one commit and one generated reply; undo restores state and text together.

**What it does not show.** The claims come from the provider double, not a model: how a real checker produces typed verdicts with citations is P08 work. The world model has five kinds of facts. G05–G10 (memory under pressure, branches with stale work, equal room names, import, latency, a fresh install on two devices) are not started; they belong to P07, P04, P05, P14, P16 and P13 (registers/gameplay-tests.csv). SQLite here is not a database decision; P02.1 compares it with PostgreSQL.

**The same two findings in the app the owner plays now.** continuum-next's reply check (src/repair.js and the tracker's continuity check) is where findings 1 and 2 were observed. This spike does not change it; a fix there is separate work needing the owner's approval.
