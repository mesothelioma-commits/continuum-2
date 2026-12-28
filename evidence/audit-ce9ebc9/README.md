# Audit ce9ebc9 · remediation record

27 December 2026 · audited commit ce9ebc9, reproduced at e849af6 (P06.2 complete), remediated at dc8fe3c · Node 24.24.0, SQLite 3.54.1 · reviewer: owner (pending)

The independent audit package is kept unchanged in [package/](package/) (README, findings.csv, roadmap-review.csv, probe map, probes, bench). It reported 16 findings (A01–A16) and two named gameplay obligations of closed phases (G06, G07). The owner paused Phase 6 expansion until they were resolved.

**Method.** Each finding was first reproduced at e849af6 with the audit's own probes ([probes-before.txt](probes-before.txt): 16 of 16 fail), then written as a permanent regression test that fails at e849af6 ([regression-before.txt](regression-before.txt)), and only then fixed. No existing validation was weakened, no functionality removed, no released module version changed, and no historical fixture regenerated to make a test pass. Nothing was deployed, no personal save was imported, and nothing was pushed.

**Disagreements.** None. All 16 findings reproduced as described. The notes column below records where the reproduction or the fix differs in detail from the audit's wording, with evidence.

## Findings

| ID | Finding (short) | Regression test | Fix | Notes |
| --- | --- | --- | --- | --- |
| A01 | A head named only a sequence, so a page on the parent could write into a child forked at the same sequence | persistence `A01 …` (3 tests); server `A01 A02 over HTTP …`; browser `A01: a fork at the same point …` | Heads are `s<seq>@<branch>` everywhere; a receipt is looked up on the branch the head names; only the current branch's current version is fresh; a bare `s<seq>` is always stale. Protocol 2.1; a 2.0 page is told to reload (426) | Existing tests that wrote literal heads (`s0`, `s1`) now build the versioned head; no assertion removed. |
| A02 | A fork had no command id: a retry made a second child; creation, selection and notice were separate steps | persistence `A02 …`; server `A01 A02 over HTTP …` | `forkStory` is a command: receipt, expected head, fork, optional selection and the `changed` notice in one transaction (`history.forkCommand`). 201 new, 200 duplicate, 409, 412 | `history.fork` kept for internal callers. |
| A03 | A publish error after the commit discarded a committed turn (both committed and discarded, two lines) | persistence `A03 …` (+ control) | Discard moves only a `planned` attempt (guarded by affected rows; returns null otherwise); errors after the commit are swallowed; only provider or commit errors discard | |
| A04 | A retried interrupted turn was a duplicate with nothing running, and the page had already cleared its text | persistence `A04 …` (2); server `A04 over HTTP …`; browser `A04: a turn this page sent …` | Receipts carry `status` and `reason`; GET `/stories/{id}/turns/{commandId}`; the web app keeps the last sent text per story and gives it back when the turn was interrupted or never received | |
| A05 | Import identity was looked up without the story, so another story's import was skipped; checks ran after dedupe | persistence `A05 …` (2) | `history.mapped(storyId, …)`; imports run inside `commitChange`, so role, receipt and head checks come first | |
| A06 | A model's reach "no" was not enforced when no plan suggestion existed | modules `A06 …` (+ controls) | `reachBlock` refuses whenever the answer is no; the plan only adds a hint | |
| A07 | A second Kitchen under another parent was refused (names were global) | modules `A07 G07 …` (2) | New **place 1.3.0**: names unique among siblings; path lookup (`South/Kitchen`); an ambiguous bare name lists candidates by path; rename, reparent and remove clash checks; identity up-migration, down-migration refuses duplicates; core `migrate()` reports a refusing migration as an invalid event | place 1.2.0 is unchanged and its histories replay unchanged. See "Example bundles" below. |
| A08 | A creation key reused with another body returned the first story; the story and its starting world were separate writes | persistence `A08 …` (2); server `A08 over HTTP …` | The creation key is bound to a digest of the request (409 `CreateConflict` otherwise); the initial event commits in the story's transaction. Legacy stories (no stored digest) keep the old behaviour | `apps/server/test/identity.test.ts` retried key reuse with a different title and expected the first story. That is the behaviour A08 forbids: the test now retries the identical request (same story) and checks a different title is 409 and leaves the first story unchanged. |
| A09 | A retried edit of a line deleted since answered not-found instead of its receipt | persistence `A09 …` | `editLine` finds the line inside the build, after the receipt | |
| A10 | Revision counts and lists mixed branches; another branch's revision could be restored | persistence `A10 …` | `branchRevisions(events)`; view and list are branch-local (bulk `history.revisions`); restore only within the branch | Also faster: see "Long stories". |
| A11 | A queued note used the reply as first written, after an edit | persistence `A11 …` | Notes record `sourceRevision`; the worker uses the active revision; an edit queues a note for the new revision; `turnNotes` marks which are current. Migration 6 backfills the source of existing notes | |
| A12 | A count-neutral split inside a full box was refused | modules `A12 …` | `checkContainer` subtracts what is leaving the same box | |
| A13 | A source id twice in one batch hit a UNIQUE error | persistence `A13 …` | Rows are classified (`imported`, `repeated`, `unchanged`, `changed`, `conflicting`); a conflicting or changed row refuses the batch with a reason per row; an all-known batch is a no-op | |
| A14 | A changed text at a known source id was silently skipped | persistence `A14 …` | Held back as `changed` for review; never replaces the selected revision. Texts are compared with line endings normalised and ends trimmed | |
| A15 | Spike: inverse diffs undid adjacent deletions in the wrong order (ABC → BAC) | spike `A15 …` (2) | `undoDiffs` undoes in reverse application order | The randomised round-trip test passes before the fix as well (it rarely draws adjacent edits); the adjacent case fails before and passes after. Both are kept. |
| A16 | Spike: an empty audience or an unresolvable citation still allowed an edit | spike `A16 …` | `applyVerdicts` takes evidence: an edit needs a non-empty audience and a cited fact that exists, is current, has the cited value and is visible to that audience and to the reader | The spike's G01–G04 tests pass the beat's facts; their expectations are unchanged. |
| G06 | Named obligation of P04 | persistence `G06 …` | (covered by A01–A04, A10, A11) | Two identical messages keep distinct ids; a discarded generation leaves nothing; a late note from the parent changes nothing in the active branch; switching back restores the edited revision. |
| G07 | Named obligation of P05 | modules `A07 G07 …` | place 1.3.0 | Met in the current place module, as the audit required, not by changing 1.2.0. |

## Results

| Check | Before (e849af6) | After (dc8fe3c) |
| --- | --- | --- |
| The audit's probes | 16 fail ([probes-before.txt](probes-before.txt)) | 16 pass ([probes-after.txt](probes-after.txt)) |
| Regression tests | 2 pass, 10 fail; the persistence file does not load (the API it tests does not exist yet) ([regression-before.txt](regression-before.txt)) | 29 of 29 pass ([regression-after.txt](regression-after.txt)) |
| `npm run check` (types, boundaries, reference drift, all tests) | 114 tests at P06.2 | 151 of 151 pass, boundaries 0 problems ([all-tests.txt](all-tests.txt)) |
| Browser tests (Chromium, real server, simulated replies) | 9 | 11 of 11 pass ([browser.txt](browser.txt)) |
| CI from a clean checkout | | PASS: 151 tests, 11 browser tests, kit structure ([ci.txt](ci.txt)) |
| Legacy recordings, operation register, kit structure | | 0 problems; 100 of 263 operations parity-verified; structure OK ([checks.txt](checks.txt)) |
| P05 planted bugs | 22 of 22 caught | 22 of 22 caught; two moved to the changed code, same bugs ([mutants-p05.txt](mutants-p05.txt)) |
| viewStory p95 at 5k / 10k / 25k messages (same PC, audit's bench) | 956 / 1677 / 5770 ms ([bench-before.txt](bench-before.txt)) | 70–87 / 124–154 / 608–630 ms ([bench-after.txt](bench-after.txt), two runs) |

**Probe adaptations.** The audit's probes call the API as it was. After the fixes some of those calls are refused on purpose (a fork with no head is stale, so the probe's later write goes, correctly, to the parent). [probes/](probes/) keeps the originals and an `-adapted` copy of each, with a header listing every change: forks pass a command id and the head; the creation-key probe expects `CreateConflict` and a versioned head; the duplicate-fork probe retries one request; G07 runs with a place 1.3.0 bundle; the spike passes evidence. No expected outcome was changed.

## Decisions taken in the fix

- **Versioned heads are an additive widening of the protocol** (ADR-0003 point 7): `Head` accepts `s<seq>` and `s<seq>@<branch>`, every response sends the versioned form, and a bare head is treated as stale rather than refused as malformed. Because a 2.0 page would compare heads wrongly, the server now serves protocol 2.1 and tells a 2.0 page to reload.
- **Example bundles use the oldest version a range allows** (`packages/modules/src/reference.ts`). Before, adding place 1.3.0 would have moved fourteen other modules' generated fixtures to a different place version. Now a new release adds its own fixture and moves nothing else; only `fixtures/modules/place@1.3.0.json` was added, and `docs/modules/OPERATIONS.md` gained the place 1.3.0 lines with none removed.
- **The parity bundle stays on place 1.2.0**, which is what the legacy engine does (one name per world). Place 1.3.0 is a deliberate improvement, available by updating the module.
- **Migration 6** (`creation digests and note sources`) only adds columns and an index, and backfills note sources from the stored turn events. Released migrations were not edited.

## Known limits (not defects of this fix)

- `identity_map` is per story, not per branch. A reimport on a sibling branch forked before the first import reports its rows as `unchanged` and adds nothing there. The full converter test (G08) belongs to P14, which owns branch-aware import review.
- A15 and A16 are fixed in the spike (P02 prototype); the production checker is P08 work and must carry both tests forward.
- The physical restore drill (P00.4) and the database bake-off were not repeated; nothing in this fix touches them.
