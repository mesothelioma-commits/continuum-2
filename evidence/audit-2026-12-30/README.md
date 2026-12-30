# Continuum 2.0 gameplay audit · 30 December 2026

**Decision — hold sustained gameplay qualification.** Tested main at `a6115adb62213a445540b05e475b0727e6d0b6b5` on Windows with Node 24.24.0. Audit only. No implementation, production, legacy, provider, acceptance or release changes.

## 1. Executive summary

Two release blockers survived the ordinary suite. The solo draft stream emitted an NPC-only fact that the final reply correctly withheld. Two descriptions of a single fictional payment with differently ordered JSON keys debited the account twice. Both crossed application boundaries in reproducible synthetic play. Neither establishes an incident involving a real user or real money.

The clock reminders reach the scripted models. The chain from prose to accepted time is unreliable. One wait could count twice, two separate waits could collapse into one, and a paused clock could cause the checker to introduce an incorrect reading. After delayed extraction the next narrator and extractor could disagree by an hour. Treat the real installation's health and prevalence of these failures as **unable to verify**.

## 2. Overall system health

|Area|Assessment|Decisive evidence|
|---|---|---|
|Output privacy and state integrity|Hold|S, Y, Z, L|
|Clock and narrative correction|Hold|B–E, G–J, Q–T, RT2|
|Pack selection|Verified working in the sampled scenes|25 pinned editions, 26 configuration transitions, one combined lore budget concern|
|Storage and recovery|Positive offline evidence with a retention defect|Integrity checks, crash tests, RT1|
|Long play and browser|Partial|Current Chromium Reading checks and older scripted windows. No real-session performance baseline|

The ledger has 74/95 verified tickets and 10/19 gates. Sixteen tickets are blocked and five planned. P15.2, P16.2–5, P17.2, P17.4–5 and launch remain open. These counts describe project status only.

## 3. Scope, evidence and retention

Reviewed AGENTS and CLAUDE, architecture, roadmap, requirements, turn, memory, orchestration, narrative, security, recovery and deployment specs, ADRs 0001–0007, ledger, R01, the pack guide and register, P16 evidence and recent handoffs. Inspected Reading and clock changes bcc1aec and 898f01b. The initial checkout matched the local origin/main tracking ref. There was no deployed build identifier to compare. The package version 0.0.0 does not identify an installation.

**Real coverage** — 0 accessible stories, campaigns, branches, turns, prompt traces, provider payloads or production log streams inspected. Total populations unknown. No local runtime database or log export was supplied. CN_HOST was unset. The approved [copy runner](../../tools/real_copy_run.sh) lines 20–44 targets the continuum container and checks chats and messages. [2.0 migrations](../../packages/persistence/src/migrations.ts) lines 19–45 create stories, messages and branches, with no chats table. Running that workflow against an assumed host could select the wrong installation or fail after backup. No connection, backup, direct database read or alternate copy path was attempted.

|Source|Availability and lifetime|
|---|---|
|Application, HTTP, worker, startup and container logs|Source and local test output only. app.ts 122–133 records method, route, status, latency and identifiers. Last 30 successful tracked admin actions in process. main.ts 46–93 emits backup, worker and integration errors. External log rotation unknown.|
|SQLite history, revisions, attempts, jobs, reviews, receipts and notes|Disposable databases only. History until owner purge, optional trash policy in application/src/home.ts 14–18. No separate verified job, review, billing or receipt expiry. Discarded attempts are subject to R01. See AUD-10.|
|Trace, manifest, raw draft and token stream|Trace pruning on insertion after 30 days, persistence/src/index.ts 65,275–278. Large manifests use lossless runs in trace.ts 8–32. Token rows removed on discard or commit at 460,521. Draft text can persist separately. No full historical provider requests recovered.|
|Provider, reverse proxy, database service, browser console and device metrics|No real captures. SQLite is embedded. No verified retention for upstream logs, browser diagnostics, OS counters or network timings. Local Reading tests use a fresh mock installation.|
|Backups and archived evidence|R01 daily 14 days, monthly six months. Manual copies have no automatic expiry. No production backups opened. Versioned P16 results persist in Git. Test outputs have no project-wide expiry established.|

**Counting method** — One final run per scenario, excluding development reruns, existing regression fixtures, the browser seed, seven direct context calls and archived P16 windows. All scripted cases were selected deliberately, including malformed or misleading model proposals. Counts are coverage, never estimated gameplay rates.

|Current direct SQLite audit|Count|
|---|---:|
|Independent synthetic stories / branches / launched campaigns|29 / 29 / 0|
|Turn attempts / committed / deliberately incomplete|64 / 63 / 1|
|Attempt traces inspected / additional worker traces counted only|64 / 2|
|Scripted call inputs checked by role|65 narrator, 73 extractor, 71 reviewer = 209|
|Narrator manifest entries counted in A–O and pack run|916 across 41 turns, 0 omitted or withheld in that subset|
|Clock discrepancies in the table below|11 distinct cases including one limit violation|
|Additional non-clock state discrepancies|3 cases L, Y, Z. Combined with the 11 timing cases, 14 continuity or tracking discrepancies, plus the S disclosure|
|Missing narrator/extractor clock reminders in captured calls|0/65 and 0/73 respectively. Ledger cases test the time string only|
|Missing relevant operation descriptions in the separate context sweep|3/6 extractor requests lacked item.give|
|Pack selection or guidance heading mismatches / combined budget concern|0/26 transitions, 1/2 stress budgets|
|Findings|12 confirmed defects, 1 probable defect, 1 suspected issue and 1 maintenance warning. See IDs below|

Use [observations.json](observations.json) for per-case times, call order, edits, counts, usage and outcomes. [probe.mjs](probe.mjs) supplies A–O and the 26-turn pack sequence. [edges.mjs](edges.mjs) supplies P–X, each with a second turn. [retention.mjs](retention.mjs) supplies RT1–2, [ledger.mjs](ledger.mjs) supplies Y, Z, AA and [context.mjs](context.mjs) supplies direct role and lore probes. Run each with Node from this checkout. The harness in apps/server/test/play.ts 26–72 uses SQLite, a fake wall clock, the real director, replay and worker, plus scripted responses. No live requests. The JSON strips random token-event IDs. All dialogue in these files is invented.

## 4. Errors and warnings

The [sanitized test record](checks.txt) preserves case names, timings and outcomes. Three initial failures comprised two EPERM hard-link errors and one HTTP 503 on backup instead of 201. Both affected files passed outside the sandbox. No unresolved backup failure was reproduced. One deliberate malformed extraction in T, one truncated generation in RT1 and one preflight refusal in the context sweep are fault injections. Review holds are expected safeguards. None are production incidents.

**AUD-15 · P3 · Fastify option warning — confirmed maintenance warning, high confidence.** apps/server/src/app.ts 72–76 passes the deprecated disableRequestLogging option. FSTDEP023 occurred 41 times in the full run, once in the rerun and once at mock browser server startup. This is application construction across test processes, not 43 failed turns. Reviewed browser output also contained seven color-environment warnings, two ignored dependency annotations and one bundle-size advisory. Total 53 warning occurrences across these selected logs. No evidence dates their introduction. Migrate the logging option before the next breaking upgrade. Assert one sanitized request record per request and no automatic body logging. Risk is duplicate records or disclosure. Bundle size merits profiling before splitting code.

Source review found a blind spot in application/src/turns.ts 54,75–83. Delivery and checkpoint exceptions are deliberately recoverable, but a broad attempt exception can become a generic discard with little cause information. No rate or production impact can be assigned. No production 4xx, 5xx, authentication failures, provider throttles, worker stalls, database locks, unhandled rejections or restart trends can be counted.

## 5. Chat and narrative continuity

The reference scene has two actors in a kitchen, one carried mug, a Monday clock and no installed pack choices. The player generally looks around. Each script specifies the precise exceptions. The first reply is streamed provisionally, checked, potentially rewritten and re-extracted, staged, then committed with its events. The last message in the authorized story view is the final text in these probes. A rendered browser frame for each synthetic case was unavailable. Cases P–X inspect the next request and final state separately.

**AUD-01 · P0 · A rejected secret reaches the solo stream — confirmed defect, high confidence.** S1, 1/1 planted leaks. A fact known only by the other present character should stay out of the player's output. The first narrator received it with a privacy instruction. Both token events together contained the entire fact. The rewrite omitted it from its prompt and committed a harmless reply. application/src/turns.ts 66–68 publishes immediately for one member. intelligence/src/roles/director.ts 80–97 checks only after streaming. persistence/src/index.ts 499–501,521 removes the tokens too late. apps/web/src/protocol/story.ts 324–329 and story/Transcript.tsx 165 append and render them. This exposes hidden fiction to the player's viewpoint. No cross-account breach was demonstrated. Gate delivery and reconnect snapshots on audience validation, including drafts from cancelled or incomplete replies. Test a slow first pass and a successful rewrite, a second leak, reconnect and party membership changes. Preserve progress feedback while buffering sensitive prose.

**AUD-02 · P1 · Unrelated evidence can change possessions and funds — confirmed defect, high confidence.** L and Y, 2/2 unrelated quotations. A smile supported neither transfer. The mug moved to the player and a separate 1,000-cent account fell to 600 with no review. roles/core.ts 131–149 checks verbatim presence and status. roles/evidence.ts 53–67 allows unrecognized handoffs and payments when the parser finds no relevant action. modules/src/money.ts 268–272 validates payload shape. Require positive actor, action, object and amount evidence or route to review. Test unrelated prose, negation, similar names, gifts, refunds and implicit but legitimate transactions. Avoid erasing legitimate actions when parsing is uncertain.

Nothing here establishes a real character's intentions, style, agency, identity, clothes, whereabouts or relationships. Repeated neutral lines in the pack sequence are scripted controls. They cannot score prose quality.

## 6. Time and calendar

Unless indicated, before, narrator and synchronous extractor start on Monday 2026-03-02 at 15:01. Delta is observed minus expected in minutes. The measured surface is named where different from the committed clock. A policy ceiling is an upper bound. The expected outcome for an unsupported change is to hold it. The time strip uses scene.at with a minute fallback in apps/web/src/shell/Strip.tsx 29–30. Its exact rendered readings were not recorded for these cases.

|Turn|Expected|Observed|Delta|Cause and next state|
|---|---|---|---:|---|
|B|15:01|15:21|+20|Device verb outside detector, +20 committed|
|C|15:11|15:06|−5|Wait 5 then walk 5 collapsed, correct phone text rewritten|
|D|15:11|15:22|+11|One ten-minute wait counted as 10 and 11, watch rewritten|
|E opening phone|15:01|15:11|+10|Player-only quote counted before the walk. End 15:11 correct|
|G|15:01|15:22|+21|Identical player and reply display exempted|
|H|15:11|15:01|−10|Second extraction lost a completed wait, edit reversed again|
|J|15:01|15:11|+10|Hypothetical dialogue promoted to done|
|Q|≤15:11|15:14|+3 over limit|6 + 7 passed a 10-minute cap. Next pair got 15:14|
|R final phone|15:01|15:11|+10|Paused clock rejected +10 after correction. Next pair got 15:01|
|T2 after worker|16:01|15:01 in text|−60|Next narrator saw 15:01, deferred extractor saw 16:01. Final engine 16:01|
|RT2|15:01|16:01|+60|Only a watch reading, clock.set bypassed five-minute cap|

**AUD-03 · P1 · Display evidence and speculative speech become elapsed time — confirmed defect, high confidence.** B, G, J and RT2 each committed once without review. roles/evidence.ts 79–89 matches a limited set of verbs. roles/core.ts 89–93,133–148 defaults missing status to done, exempts matching player words and tests only clock.advance. The scripts explicitly mislabel J as done. No evidence establishes how often providers do that. Require positive completion evidence for relative and absolute changes, distinguish explicit owner time directives from quoted displays, and hold uncertain evidence. Regression pairs should cover reads/displays, player echoes, plans, device timestamps and genuine waits. Preserve intentional time skips and calls or texts that consume no automatic time.

**AUD-04 · P1 · Clock deduplication confuses duration with identity — confirmed defect, high confidence.** C and D, both wrong in opposite directions. roles/evidence.ts 72–76 keys clock candidates by serialized payload without a source span. The existing director.test.ts 117–122 correctly catches a repeated identical wait but misses these cases. Key by normalized occurrence and ordered beat. Merge only proven duplicates and hold conflicting durations. Test equal successive actions, repeated descriptions and disputed duration across midnight. This depends on stable offsets across edits and must preserve retry receipts.

**AUD-05 · P1 · Per-reply limit is enforced per operation — confirmed defect, high confidence.** Q and RT2 bypassed the owner's setting in 2/2 targeted cases. apps/web/src/story/Teller.tsx 68 describes a reply limit. roles/core.ts 143–149 checks each advance separately and modules/src/clock200.ts 23–48 applies a separate model ceiling per command. Resolve the final delta against the starting clock before staging and again on delayed reads. Hold excessive batches intact. Test mixed absolute and relative operations, exact limits, owner overrides and days crossing midnight. Do not partially apply dependent events.

**AUD-06 · P1 · Corrections can use the wrong beat or rejected state — confirmed defect, high confidence.** E and R, 2/2 introduced false readings. roles/evidence.ts 92–123 assigns absent reply quotes position −1 and uses the first occurrence. roles/director.ts 112–140 applies candidate time before application/src/turns.ts 101–113 stages it. In O the independent clock rule changed a reading despite the reviewer returning consistent. That reviewer edit was dropped. The deterministic edit stores a span, before, after and now/time, without a self-contained contradiction, audience, beat or source revision. See docs/TURN-CONTRACT.md 25–26. Stage accepted time first, make ambiguous positions unknown and bind every correction to a dated, audience-scoped verdict. Test paused, player-only, repeated and disputed quotes with reversible diffs. Avoid side effects in preview and duplicate scheduling.

**AUD-07 · P1 · Re-reading a correction can erase elapsed time — confirmed defect, high confidence.** H, 1/1 changing extractor. The first extraction proposed ten minutes. Only the display was edited. Two later explicit empty results removed the wait and restored the original display without a review. roles/director.ts 111–141 replaces the prior candidates every cycle. Compare changes outside the edited span, hold unexplained divergence and preserve each pass for review. Test disappearance, oscillation and a legitimately removed action. Do not union candidates blindly.

**AUD-08 · P1 · Deferred tracking leaves stale prose — confirmed defect, high confidence.** T1–2, 1/1 delayed sequence. A malformed first read deferred the next. The worker recovered the hour in order, but the second reply still showed the prior time with zero open reviews. application/src/turns.ts 61–68,92–100 defers extraction alone. roles/director.ts 105–118,144–150 skips synchronous checking and later tracks without reconciling the prose. Mark pending state before narration and revalidate dependent replies after catch-up. Test delayed success, permanent failure, edit, fork, retry and no duplicate elapsed time. Avoid silent rewrites or blocking unrelated branches.

**Verified working and limits.** A corrected the supported display without advancing. I held a supported display with review disabled. N held an excessive single change. K and V crossed Monday 23:49 to Tuesday 00:09 correctly, including the V2 prompts. M preserved the first reading and advanced the second by five minutes. U and X propagated +10 and +5. All eight edit operations across A–O round-tripped in their reply sequences. F accepted 03:01 at 15:01 under the ambiguous 12-hour comparison at evidence.ts 105–108. Without an AM marker this remains ambiguous and is excluded from the table. Existing tests cover historical references, schedules, travel, deadlines, calls, recurrence, rollback and restart. No independent live sleep, weekday, NPC availability, regeneration or device timeline was available.

## 7. Story pack coverage matrix

The [full 26-row matrix and 57-module inventory](matrix.md) lists versions, baseline dependency changes, expected and observed headings, and matched lore. Its branch M is the pack fixture, separate from clock case M. Each turn replaces the prior choice with a single enabled edition at defaults. The final turn clears all choices. The scene contains the two present actors, no special active contact, and neutral input except for the first key of each lore-bearing pack. No assertion assumes a content catalog gives the player an object.

|Expected contributions|Editions|Observed|
|---|---|---|
|Narrator and extractor|Six content editions and their six chat counterparts, adult-narration, love-languages, own-choices, personalities|16/16 both|
|Extractor alone in this scene|complete-people, creator-platforms, in-bed, npcs, outfits, vices|6/6 extractor only|
|Narrator alone on match|lore-adult, lore-cannabis, lore-lingerie|3/3 narrator only|
|Disabled control|All off|0/1 narrator, 0/1 extractor|

Saved choices matched structurally in 26/26, with 19 narrator and 22 tracker headings, no duplicate headings and first lore titles in 4/4. The probes count headings and selected titles, not every sentence. The register hash tests and P15.3 lifecycle tests passed for all 25 pins. apps/server/test/packs.test.ts additionally exercises custom guidance, owner and revision checks, off, native operation names, registered outlets and hard limits. packages/modules/src/packs/index.ts 50–109 filters enabled choices, collapses canonical definitions and resolves dependencies. Lines 135–151 check removals and changed definitions. Do not infer all conflicting combinations, stage transitions, custom strings, fork/rollback histories or every action from these tests.

roles/packs.ts 29–56,175–216 uses escaped word boundaries, inflections, the previous three lines, latest input and scene summary. Fresh hits sort ahead of total matches and entry order. All four lore sources returned three entries under individual caps and zero on the nonsense control. The final entry's first key selected that entry in three of four stress tests. The fourth is inconclusive because a key can match multiple entries and selection also weights score. This probe did not isolate history versus summary triggers. Matching keys alone never authorize character knowledge.

**AUD-12 · P2 · Combined lore exceeds the displayed character allowance — probable defect, high confidence in measurement, medium in interpretation.** In one of two combined stress probes, 1,000 characters yielded 1,707. Two entry lines totalled 961. At 5,000, six entries yielded 4,468. roles/packs.ts 45–56 counts entry lines, excluding headings, notes and separators, while apps/web/src/story/tools.tsx 127 says “Characters per reply”. The longest current line was 757, so the first-line exemption did not explain this result. Define the allowance for the whole rendered block or clarify entry-only semantics. Test multiple notes, exact boundaries, fresh hits and duplicate entries. Preserve knowledge restrictions and per-pack caps when reserving space.

## 8. Prompt construction

Scripted request objects were captured at the model-double boundary in intelligence/src/gateway/doubles.ts 19–34. The stored trace supplies manifest entries, step results, reasons, edits and usage. It cannot prove adapter serialization or delivery to any live model. The context sweep reconstructs scenes in memory. No production prompt was reconstructed or attributed to a provider.

Narrator rules cover player agency, scene priority, knowledge and time in roles/core.ts 21–32. roles/context.ts 39–68,97–136 reserves output, forces required items, allocates recent talk then ranked context, and sends the newest user message whole and last. State and pack prose share the system message, so untrusted embedded text warrants adversarial tests. No successful instruction override was observed. The extractor uses separate pre-turn time, allowed operations and delimited material. It trims state, message and reply from the front. Review uses pre-turn evidence and the reply tail. The operation guide is generated from model permissions in roles/guide.ts 22–36. The full suite's responsibility tests exercise intent, character, editing, memory, world, NPC, relationship, scene, campaign, simulation and summary roles independently. The direct SQLite probes disabled background generation. Real routing, provider choice, tokenization, stop reasons and background input fidelity remain unknown.

**AUD-11 · P1 · Handoff operation omitted with room remaining — confirmed defect, high confidence.** In context.mjs an explicit mug handoff lacked item.give at 2,048, 4,096 and 8,192 tokens. It appeared at 12,000, 16,000 and 128,000. At 8,192, the estimated request plus actual output reservation used 3,333. At 2,048 it required 2,357, which would fail the gateway check. roles/core.ts 97–112 reserves 6,000 even when the connection allows only 2,000, floors remaining room at 1,500 and ranks common modules together. roles/director.ts 43–47 passes only context size. gateway/gateway.ts 109–111 uses the actual lower output limit. A tracker can miss a completed handoff. This demonstrates omission, not a provider's response. Budget using the effective limit, prioritize operations tied to the action and expose omissions before calling. Test both short and oversized messages against the real gateway estimator. Keep validation and high-quality output capacity.

**AUD-13 · P3 · Diagnostic helper marks a refused prompt as sent — confirmed helper defect, high confidence, UI exposure unverified.** One 1,000-token oversized input produced too-long and zero calls, yet given returned sent=true and fits=true. roles/director.ts 82–85 retains a failure manifest. roles/given.ts 25–29,37–39 treats its existence as proof. application/src/scene.ts 46–53 normally selects committed lines, limiting exposure. Distinguish composed, rejected, attempted and acknowledged states. Test no-call failures and old records without receipts. Preserve unknown status for historical data.

## 9. Tracking and extraction

**AUD-09 · P0 · Reordered payload keys double a debit — confirmed defect, high confidence.** Z and AA began at 1,000 cents with the same single 400-cent ride and two proposals quoting the same span. Z reordered payload fields in the second proposal. Two ledger lines committed, leaving 200 cents. AA repeated identical field order. One proposal was dropped and 600 remained. No review in either case. roles/evidence.ts 72–76 uses JSON.stringify before schema normalization. modules/src/money.ts 83,268–276 applies each accepted movement. This is one corrupted fictional balance in one targeted permutation, separate from transport retry behavior. Canonicalize schema-validated payloads and bind identity to the source action. Test permutations, equivalent optional defaults, true repeat purchases, retries and undo. Share occurrence handling with AUD-04 without merging legitimate identical payments.

The extraction guard checks operation membership, verbatim evidence, status, limits and selected action modes. Missing status defaults to done. roles/core.ts 131–156 can drop invalid entries, hold uncertain changes or return an unreadable result. roles/run.ts 37–57 handles incomplete and invalid responses. An exact quote proves that the words appeared, not that the proposed action happened. The counterexamples show why review needs evidence of the specific consequence. P had a corrected display and no second-turn synchronous extraction after the scripted stale quotation. Its pending queue was not drained. No general queue-health claim follows.

## 10. Memory and retrieval

The current suite passed P07.4 citation and audience checks, rejection of unsupported summaries, invalidation after forgetting or correction, and inheritance before a fork only. roles/context.ts 69–94 retrieves by viewer and conversation and filters notes. application/src/scene.ts 56 onward caches immutable line occurrences by connection. W exercised absence from narrator and reviewer across two turns. See AUD-14 for the different extractor boundary.

Independently aggregated [P16 runs](../P16/runs.json) at a2f842d, an older implementation. Five scripted campaigns covered 100, 500 and three 1,000-turn histories. All 36/36 recorded 100-turn windows report the planted recall marker. These are summary rows for 3,600 synthetic turns, not 3,600 inspected conversations. The solo script repeated 98 openings in the first 100-turn window. Script repetition cannot establish a narrative regression. Marker recall does not measure semantic fidelity, character growth, forgotten obligations or resurfacing private knowledge over real months.

## 11. Engine and database integrity

Each direct story used a fresh, migrated SQLite file. A–O and the pack sequence returned integrity_check ok and zero foreign-key violations on 16/16 stores. Record counts were 15 single traces and 26 pack traces. P–X counted 20 traces across nine stores, including two additional T worker traces. RT1 was inspected before expiry. No integrity result is inferred for files where only rows were read. The clock, holder and ledger discrepancies were valid database writes with incorrect narrative meaning. A successful integrity check cannot detect them.

Tests covered stale heads, fork receipts, retries across crashes, duplicate application, one-use previews, delayed revisions, leases, unknown billing, ledger conservation and rollback. A scheduled payout was held then posted once in the existing 22:00–22:15 fixture. These are positive controls for idempotent commands. AUD-09 occurs inside one command. Replaying a corrupt historical event with changed rules risks silently changing history. Provide explicit review and reversible corrective events for existing saves.

**AUD-10 · P1 · Discarded content outlives the retention decision — confirmed defect, high confidence.** RT1, one truncated attempt. After advancing wall time 31 days, its trace still existed until RT2 inserted another trace. Then the trace was gone but the discarded attempt retained 20 draft and 22 input characters and one discarded event remained. R01 in registers/risks.csv 20 and docs/SECURITY-AND-PRIVACY.md 27 specify 30 days. persistence/src/index.ts 275–278 prunes traces on writes, 455–464 stores discard text and emits player input. Add periodic expiry covering duplicate text surfaces and idle installations, with minimal idempotency receipts. Test days 29–31, idle startup, backups, restored copies and pending retries. Protect committed revisions and avoid breaking replay or recovery.

## 12. Performance and reliability

In the final 41-turn main sample, 138 scripted requests reported estimated 572,690 input and 1,191 output tokens. The 26 pack turns used three calls each. Narration ranged from 405–866 estimated input tokens, extraction 10,848–11,262 and review 346–348. A correction can repeat extraction and review, with seven calls in H. All 57 modules were installed. The operation guide dominates the short-scene extractor workload. Measure before caching stable schema fragments by validated module version and scope. Never drop needed evidence to save calls.

Pack-turn wall time including application and view work ranged from 50 to 1,586 ms, median 1,276 ms in this run. It excludes saving the pack. Sequence, checkpoints, host load and scripted responses confound comparisons. No direct TTFT, database-only commit, provider, network or background latency distribution was captured.

|Archived 1,000-turn run|Turn p95 ms windows 1 / 5 / 10|RSS MiB near turns 25 / 525 / 1,000|
|---|---|---|
|Solo|101 / 73 / 71|229 / 432 / 537|
|Investigation|58 / 53 / 109|231 / 426 / 540|
|Ensemble|58 / 33 / 46|229 / 427 / 545|

In the separate archived load series, cold p95 rose from 16 ms at size 100 to 509 ms at 25,000. Warm p95 was 9 and 55 ms. RSS growth merits heap and fixture-retention profiling. These runs establish neither a leak nor a current regression. Reading's pending-save layout and 1,000-turn viewport tests passed. Real sustained input lag, device thermal effects and long-session CPU remain unmeasured.

## 13. Privacy and isolation

**AUD-14 · P2 · Off-scene fact reaches the story extractor — suspected overexposure, high confidence in routing, authorization unresolved.** W1 and W2 captured the absent actor's synthetic canary in 2/2 extractor requests, 0/2 narrator and 0/2 reviewer requests. roles/director.ts 35–47 flattens sections and module views. roles/core.ts 107 declares this a story-level role. That can intentionally require broader access. No cross-story disclosure or provider transmission was demonstrated. Establish the minimum authorized projection per role, then test off-scene and cross-branch canaries through extraction, retries and summaries. Preserve legitimate off-scene updates with explicit evidence.

S is the higher priority because a rejected secret already crossed the player-output boundary. Existing owner-only trace, party, note, export, hidden-location, world and branch controls passed their synthetic checks. No real-world security assessment or third-party data transfer was performed.

## 14. Regression results

|Executed|Passed|Failed|Skipped|
|---|---:|---:|---:|
|Full Node test globs from package.json, 201.2 s|728|3|0|
|Outside-sandbox rerun of story-file.test.ts and recovery.test.ts, 5.9 s|11|0|0|
|Chromium workspace reading.spec.ts and long.spec.ts, two workers|11|0|3|
|Structural verifier and tracked diff whitespace check|2|0|0|

The 11 rerun cases overlap the full suite. Across 731 unique Node cases, all eventually passed. The first run remains a failed run. The three browser skips are opt-in 20, 1,000 and 10,000-turn timing benchmarks. The mock server lingered after all cases. Stopping only its verified test PID allowed Playwright to finish with 11 passed, three skipped. No production process was stopped. No full cross-browser CI, typecheck, hardware qualification, real-copy run, live provider or deployment test. The five new scripts record observations rather than asserting the current bugs as correct. They are excluded from pass counts.

## 15. Missing diagnostics and observability

Record one privacy-filtered timeline keyed by build, scoped story/branch aliases, base and resulting revision, attempt, operation occurrence and provider receipt. Include before/after canonical time, scene timezone semantics, accepted and rejected deltas, evidence offsets, queue age, retry reason, stage latency, first token, first safe paint, commit and final UI acknowledgement. Distinguish input construction, transmission, response and display. Count withheld or trimmed items by reason and role, including guide operations, pack/version, matched entry ID, rendered characters and summary source revisions. Preserve each correction pass and whether a visible draft was superseded. Log only authorized metadata, with enforced expiration and no blanket raw prompt logging. Count recovered delivery or checkpoint failures without recording sensitive exception bodies.

## 16. Prioritized remediation roadmap

The ten most important findings in recommended order are below. Each should first get a failing regression using the linked case.

1. **AUD-01** — prevent pre-check disclosure in every output path.
2. **AUD-09** — stop duplicate debits within a turn.
3. **AUD-02** — require affirmative evidence for ownership and payments.
4. **AUD-03** — validate actual elapsed time and distinguish explicit instructions.
5. **AUD-04** — identify distinct beats and conflicting proposals.
6. **AUD-05** — enforce one aggregate clock allowance.
7. **AUD-06** — use accepted beat time and complete edit citations.
8. **AUD-07** — reconcile extraction changes after repairs.
9. **AUD-08** — reconcile stale replies after queue recovery.
10. **AUD-10** — enforce the retention decision independently of traffic.

Run retention work in parallel with the state fixes. Resolve AUD-11 before qualifying smaller-context models. Decide extractor scope under AUD-14 before allowing wider use. AUD-12, AUD-13 and AUD-15 can follow the blockers. Add the diagnostics above before measuring live prevalence. Reassess affected P04–08, P10, P14–17 evidence and parity before qualification. No gate, tracker or parity status has been changed by this investigation.

## 17. Unverified areas and final recommendation

Real story content, player intent, actual deployed revision, real provider routing, live model quality, private account boundaries in service, historical warnings, UI delivery, installation recovery and long-term drift remain unverified. The next evidence needed is a confirmed 2.0 target and a compatible approved server-side copy procedure retaining the checked-backup, isolated-copy, offline-container and cleanup safeguards. Collect sanitized build and retention metadata and analyze story-level joins inside that copy. Never export private prose. Separate authorization remains necessary for live calls.

**Readiness** — Continue controlled synthetic play. The tested build correctly propagated ordinary and midnight advances, preserved reversible edits, resolved all pack pins, passed the focused Reading cases and recovered the tested retries. Hold sustained gameplay until the privacy, duplicate-consequence, time and evidence defects have regression coverage and an authorized real-session review confirms behavior. A clean retest alone cannot establish live readiness.
