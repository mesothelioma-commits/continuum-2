# Recovery, elapsed time and prompt measurements, 31 December 2026

## Scope

Active local work on main at `298a35790eef5ba98e00bcad213fc80567164093` plus the uncommitted implementation below. All rows share that base. No implementation commit or release qualification yet. The pre-existing edit in CLAUDE.md is independent. No live inference, customer data, production services or changes to old saves. Inputs below are synthetic. Raw diagnostic archives and the supplied tokenizer stay outside the repository.

The exporter baseline was 97ba30a. Speech credit from 5bae3a0 and the display dispute change at 8a1ce88740846bd87310009a9b1bb6edf575954c already existed. The current base also had a prose check. Those fixes, the existing bounded length retry and the durable job queue remain in place. The supplied recent successful receipts and older exception-linked traces have different selection rules. Count unique dispatches within scope. Never use the latter population as a current failure rate. A clock preview alone is insufficient evidence for any correction.

## Work register

Each row applies to the local revision above. A means active with offline results below, B means blocked or intentionally deferred. Next identifies the dependent check or remaining work. Parent status lives in [the ledger](../../registers/backlog.json). P08.2 to P08.5 and dependent P09.5 require requalification.

| Work | Parent tickets | State | Change, evidence and limit | Next |
|---|---|---|---|---|
| B1 | P04.2 P08.1 P08.3 | A | Compared the exporter, reference and checkout. Baseline focused suite green. | B2 |
| B2 | P05.2 P08.3 P15.2 | A | Added two-pass, removal and continuous delayed-call reproductions. See effective outcomes below. | D1 |
| D1 | P03.3 P04.4 P08.1 P08.4 | A | Track request stages, counts, attempts, work and receipt coverage. One dispatch counts once even if referenced twice. Missing dispatch detail stays incomplete. | D2 |
| D2 | P05.2 P08.3 P08.4 | A | Trace the preview, comparison, staged and effective minutes, carry, due count, holds and replacement delta at the write boundary. Distinguish cancellation and replay refusal. | D3 |
| D3 | P08.4 P10.3 P10.4 | A | Keep v1, add opt-in v2, owner download, review text and offline CLI. Narrow viewport and keyboard tested. Physical device and screen reader outstanding. | Q3 |
| R1 | P05.2 P08.3 | A | Distinguish a complete explicit removal from malformed, missing, contradicted or unproven evidence. Test T06 includes elapsed-only replacement. | R2 |
| R2 | P04.2 P04.3 P04.4 P08.3 | A | Check branch, occurrence, revision, head and downstream dependencies before replacing effects. Hold on conflict. Preserve independent sibling reviews. | C2 |
| R3 | P08.1 P08.3 P08.4 | A | Classify truncated, canceled, invalid object, schema, unsupported and uncited results. No salvage from broken envelopes or automatic resend of uncertain work. Retain the reply. | R4 |
| R4 | P08.1 P08.3 | A | Check ordinary and expanded tracker capacity and optional wire fields using a test transport. No narrator override. Model behavior unknown. | E1 |
| C1 | P05.2 P05.3 P08.3 | A | Compare surviving sentence spans and edits across passes. Require independent final evidence, including context outside a short citation. | C2 |
| C2 | P04.3 P05.2 P05.3 P08.3 | A | Reconcile proven movement once, bound effects alongside speech and schedule catch-up, check carry and refuse unsafe replay. | C3 |
| C3 | P05.3 P06.2 P08.3 | A | Exercise crossing multiple deadlines and distinguish pending, due and completed plans from phone transitions. | C4 |
| C4 | P06.2 P07.1 P07.2 P07.4 P08.2 | A | Project explicitly linked terms for their parties and preserve admitted sources. Requires an explicit link. No automatic retrospective linking. | E3, Q1 |
| E1 | P08.1 P08.2 P08.4 | A | Separate local serialized counts from receipt coverage, cost and cache. Account for the background retry. | E2 |
| E2 | P06.1 P08.2 P08.3 | A | Trial homogeneous inventory rows with exact inverse and fallback on mixed or larger forms. No live encoding change. | Q2 |
| E3 | P07.2 P07.3 P07.4 P08.2 | A | Compare eligible chapter-covered history using supplied synthetic anchors. Retain source pairs, neighbors and newest input. No live omission change. | E4 |
| E4 | P07.4 P08.2 P08.4 | A | Compare historical suffixes after refill. One tested window grew. No bulk modification of stored summaries. | Q2 |
| E5 | P08.2 P08.3 P08.4 | B | No demonstrated safe operation routing or removal of a second check. Leave capability and rereads intact. | Q2 |
| E6 | P08.1 P08.2 | B | No matched provider evidence. No role, sampling, caching or provider change. | Q2 |
| Q1 | P08.5 P15.2 P15.4 | A | Local deterministic suite and browser run below. These cover selected paths across the case families. | Q2, Q3 |
| Q2 | P08.5 P15.4 | B | No blinded paired responses or matched metered workloads. Do not claim equivalent writing, lower cost or faster play. | Q2 |
| Q3 | P08.5 P10.3 P15.4 | A | Live prompt experiments disabled. Legacy download and safe failure tested. Release and recovery rehearsal still open. | Q3 |

## Effective results

See [reading-evidence.test.ts](../../apps/server/test/reading-evidence.test.ts). Two passes refer to extraction previews, in minutes. All six clock fixtures begin at 09:56 with zero carried words. An independent follow-up turn checks the next narrator input. The reversible edit returns the exact draft. The saved version contains the evidence-backed color or display correction.

| Case | Before | Current offline result |
|---|---|---|
| 8 | 2 then 0 lost the wait after a separate correction. A narrow surviving citation also stalled. | 09:58 once, zero carry. No second actionable clock entry. An incomplete read can still require review for other changes. |
| 33 | 0 then 2 worked for completed action. A short excerpt from a plan could also advance. | Completed wait reaches 09:58. The plan remains at 09:56. |
| 26 | Display correction without movement | 09:56 in saved display and narrator state. |
| 30 | No movement | Still 09:56. |
| T06 | Five unsafe rereads could erase a prior hour. | Omitted or false confirmation, malformed timing, contradictions and unsupported elapsed evidence retain 16:01 and an untracked review. Confirmed removal after an edit returns 15:01. A supported 15-minute replacement reaches 15:16 with net −45. A later dependent call blocks retiming, leaves 16:01 and records a replay conflict. |
| C03, C05 | Deadline and call could be conflated in a prompt. | A 35-minute completed interval from 09:45 crosses two due items. One supported completion leaves the other due. Planned activity leaves both pending. No automatic call. |
| P01–P05 | No joined reminder for an agreement conditional on completion. | 09:58 pending, 10:00 due, 10:04 ringing then connected, 10:07 hangup. Agreement remains active through connection. A different session does not end it. Check cancellation and withdrawal separately. |

An accepted deal can have an exact term plus `through-call:<plan-id>`. The plan can carry `call:<session-id>` as its complete detail. Use only an independently established link and leave unrelated detail intact. This convention relies on validated IDs, a participating party and compatible chronology. It cannot authenticate the intent of an arbitrary user-provided link. It neither infers consent from dialogue nor grants permission on hangup. Unlinked existing stories receive no invented linkage. More lifecycle cases and an author-facing way to link without replacing free text remain open.

## Case coverage and files

* C01–C06, T01–T06 and P01–P05 use [the service scenarios](../../apps/server/test/reading-evidence.test.ts), [clock sync](../../apps/server/test/clock-sync.test.ts), [countdowns](../../apps/server/test/countdown.test.ts), [tracker capacity](../../apps/server/test/tracker-budget.test.ts), [gateway](../../apps/server/test/gateway.test.ts) and [tracking parity](../../apps/server/test/tracking-parity.test.ts). Coverage includes ordinary and expanded wire limits, malformed versus absent evidence, partial output, cancellation, duplicate/restarted work, branch isolation, capped catch-up, explicit elapsed times and replay conflicts. The six isolated two-pass controls all have zero speech carry. Separate tests exercise nonzero carry.
* M01–M06, S01–S04, P06 and V01–V04 have partial offline coverage. [Comparison checks](../../packages/intelligence/test/request-comparison.test.ts) exercise 47, 48, 125, 160 and 1,953 messages, optional rows, source coverage, withdrawal, aliasing, stale references, branch and audience controls, newest input and context pressure. A scripted service test verifies no payment from a quoted denial, a same-name remote item remains untouched, a local transfer succeeds by ID and a reminder leaves the schedule unchanged. The additional paired-input checks below do not assert that a real narrator obeys the evidence.
* D1–D3 touch application director, decisions, diagnostics, turns, ports, tracking and work under [application](../../packages/application/src), [persistence selection](../../packages/persistence/src/index.ts), [diagnostic contracts](../../packages/contracts/src/diagnostics.ts), [role runs](../../packages/intelligence/src/roles/run.ts), [test receipts](../../packages/intelligence/src/gateway/doubles.ts), [owner route](../../apps/server/src/story-ai-routes.ts), [Diagnostics](../../apps/web/src/story/Diagnostics.tsx), [Reviews](../../apps/web/src/story/Reviews.tsx) and [CLI](../../tools/diagnose.ts). Opt-in detail keeps old rows nullable. A page is not a complete longitudinal data set. Avoid summing pages with overlapping references or treating repeat transports as separately metered without their receipts.
* R1–R4 and C1–C3 use [read queue](../../packages/application/src/read-queue.ts), [reviews](../../packages/application/src/reviews.ts), [tracking](../../packages/application/src/tracking.ts), [staging](../../packages/application/src/stage.ts) and [roles](../../packages/intelligence/src/roles) including core, text, activities, evidence, timing, intervals, director and run. C4 uses [prompt projection](../../packages/modules/src/prompt.ts), [context](../../packages/intelligence/src/roles/context.ts) and [background](../../packages/intelligence/src/roles/background.ts). No new released command, event, migration or provider dependency.
* E1–E4 use [offline builders](../../packages/intelligence/test/request-comparison.ts). Production does not import these trials. Guidance is in [AI orchestration](../../docs/AI-ORCHESTRATION.md), [the API](../../docs/API-SPECIFICATION.md), [the turn contract](../../docs/TURN-CONTRACT.md) and [story diagnostics](../../docs/STORY-DIAGNOSTICS.md). The roadmap and gameplay and feature registers track the affected parent work.

## Matched offline accounting

One scripted accepted turn per run, six dispatches, two deliberately malformed results. One inline format retry and one memory retry. No waiting work or unresolved review after draining the worker. The supplied offline counter measured serialized final message arrays, including JSON wrappers. It cannot measure the provider's chat template, network latency, reasoning, price or actual cache reuse.

| Role and dispatch | Local input count |
|---|---:|
| Narration | 821 |
| Extraction | 13,457 |
| Review | 622 |
| Extraction format retry | 13,498 |
| Memory | 271 |
| Memory retry | 297 |
| Total | 28,966 |

The second fresh story used 28,887 with 13,421, 615 and 13,462 for extraction, review and retry respectively. The first and second counts use regenerated identifiers and are separate observations of the same script. They are unsuitable for a paired savings claim. One historical pending trace remains in the exported sequence after its successor completes. Consult current work status for backlog.

Measured receipt coverage was 0 of 6. Provider input, fresh input, cached reads, output and actual charge are unknown. Scripted time is not inference latency. The report can expose priced estimates and measured subtotals separately. The supplied offline verification script checks its own different fixtures. Do not compare its numbers as a treatment arm for this workload.

| Trial | Baseline | Candidate effect | Disposition |
|---|---:|---|---|
| E2, 4 / 12 / 32 homogeneous inventory rows | 191 / 511 / 445 | Net reduction 31 / 135 / 0 after existing packing | Require exact inverse. Revert to baseline when no smaller. |
| E3, 160 messages, 8k and 32k windows | 3,331 | 114 messages omitted, content-only gross 741, net 1,575 including serialization, output room 1,600 retained | Synthetic anchors known in advance. No proof of safe real retrieval. |
| E4, 8k, 250 optional rows | 6,156 | Gross 198. Refilled 16 rows. Final 6,163, seven more. | Reject as a saving. |
| E4, 32k, same optional rows | 8,863 | Gross 198. No refill. Final 8,665. | Local comparison only. |

The two refill cases lost no baseline manifest entries and kept the same output allowance. These are isolated comparisons. Do not add their savings together or extrapolate them to the six-dispatch workload. The baseline serializer already groups some inventories. Different sizes need not be monotonic.

## Execution record

Tested on Windows, Node 24.24.0. The implementation digest for the last local run is `59822b21057c5507c9123b575d3f4b4a6897db03146e3274dc637e696a6de2a3`. SHA-256 over 34 sorted modified and new paths under apps, packages and tools, each as UTF-8 path, NUL, then raw file bytes. Documentation and the unrelated working-tree edit are excluded. Retain the base SHA above until a separate verification commit can identify the exact revision.

1. Ran `node verify.mjs` in the extracted package after review. Passed. The baseline command `node --test apps/server/test/director.test.ts apps/server/test/tracker-budget.test.ts apps/server/test/clock-sync.test.ts apps/server/test/countdown.test.ts apps/server/test/recovery-continuity.test.ts packages/intelligence/test/efficiency.test.ts packages/intelligence/test/rhythm.test.ts` passed 83 tests.
2. The controlled pre-fix subset failed 9 of 13. An early harness had repeated the same reply on a follow-up. The reproduction counts use a distinct follow-up. The failures were the five unsafe T06 answers, 8, 8 narrow, 33 plan and the linked call. An intermediate focused suite passed 129 of 131 before a wait and projection fix restored 131. Type errors during development were corrected before the full run.
3. `npm run check` initially passed 931 tests with five failures. Resolved missing diagnostic handling and a missing static thread. Three regression expectations previously permitted an hour to vanish when its supporting text remained or the tracker gave no explicit declaration. Preserved the original inputs, asserted retention and added separate positive edited-away cases. Focused reruns passed 96 and 71. Subsequent full runs passed 940, then 942 as coverage grew. The two new focused test files passed 36 at that point.
4. A final omission probe showed a successful reread that returned only the clock could silently undo an accepted item transfer in unchanged prose. R2 now compares prior and proposed operations with multiplicity, including automatic consequences. A complete later read clears the unresolved review without adding time. The first version also blocked the manual interval update in ST-304 (66 of 67 passed). Kept that test unchanged. A single explicitly supported manual interval may replace its own duration. Both probes then passed. On the final working tree, `npm run check` passed type checking, import boundaries, module generation and all 943 tests with zero skipped (124.9 seconds for the Node test step).
5. `node tools/gen-modules.ts --write`, `node tools/gen-modules.ts`, `python -I tools/verify-kit.py` and `git diff --check` checked local structure. CLI file parsing succeeded for separate v1 and v2 synthetic exports. No kit verification implies a live pass.
6. In apps/web, `npx playwright test --trace off` first passed 202, failed one and skipped three. The test looked for a dispatch before any was recorded. It now checks the empty case separately and waits for a populated run. The [diagnostics spec](../../apps/web/test/diagnostics.spec.ts) passed in isolation. A repeat passed 203 with three opt-in long-story measurement runs skipped (20, 1,000 and 10,000 turns). Includes keyboard use and small viewports. After the final R2 change, `npx playwright test test/corrections.spec.ts test/diagnostics.spec.ts --trace off` passed all 13 tests. The 203-pass suite predates the last R2 guard. No real mobile device, assistive software or native file picker observation.
7. Supplemental offline helpers are delivered outside this checkout. They accept the original package separately. On simplified scenes each of the 16 exact paired inputs passed two window sizes and both scripted paths, benign and adversarial. In each run all 16 unsupported clock changes were refused and produced a review. S01 and S04 returned holds on ambiguous citations. A second run with direct evidence moved the selected items and preserved the other identity. No answer key was sent. A preliminary harness incorrectly looked for a place among actors. Its corrected assertion checks the place store. These are targeted checks. Full fixture permutations, authorized recipient views for every scene, all retry and restart combinations and paired model quality are still open.
8. Q3 used a disposable corrected turn and five separate processes. Cold replay and fresh prompt composition passed with new builders, old prompt projection only, old context only, both old builders and the new pair again. Compared world, messages, reversible draft and the next 09:58 prompt. The two older builders were read directly from the tested base without changing the checkout. No unsafe write path was restored. This checks local builder rollback only.

## Remaining qualification

Q1 remains active. Finish the independent lifecycle and cross-product cases, including mixed old and new trace retention, permissions, pressure, genuine retrospective requests, privacy decoys and a fully matched request-by-request trial. Keep E2–E4 out of production. E5 and E6 need evidence to justify any candidate. Do not use an inferred clock delta for a save. Q2 needs 48 blind pairs across 16 scenes, hard-state and privacy checks, and matched coverage of dispatches, retries, background work, provider usage, cost, cache, refusal and latency. Q3 still requires release authorization, a committed clean-checkout run and applicable real-device checks. See [handoff](../../handoffs/2026-12-31-read-recovery.md).
