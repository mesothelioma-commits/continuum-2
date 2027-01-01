# Continuity recovery | 2026-12-31

Parent work P06.1, P08.2-4 and P10.4. This maintenance pass uses existing commands and prompt projections. No new module versions, database schema changes, provider calls or automatic save conversions.

## Current state and evidence

The prompt builder omits a superseded scene description after a material change without a replacement. It consults effective events including corrected and undone turns. Tracking, lore matching and narration consume the same decision. The authored summary remains in history. Deferred tracking warns the narrator about provisional positions. Existing revision and branch fences still apply. Background memory checks source evidence against outstanding findings and checks for changes after the asynchronous read. A conflicting quote does not invalidate an unrelated sentence.

The review flag counts important decisions. When there are none, the review log shows its separate diagnostics count. Routine and advisory entries remain inspectable with existing source links. No permissions or automatic approvals change.

## Space, objects and time

Use relative orientation, leg posture, distance, visible seat and occupied hands in context. Missing support is unknown. Named seats are places, never newly invented furniture. Gaze and limb details use the existing activity field. Within tracked turns, standing ends dependent lap support. Explicit separation ends contact. Unsupported prior poses can clear without choosing a new player action. Use one exact carried item and one present recipient for a simple first-person pass. The normal planner checks hands and reach. A release already generating the same mark needs no second mark from the same citation.

Order completed intervals against unique citations before planning. Split cumulative activity time by the completed steps and account for overlapping speech once. Time earned by dialogue before a call precedes ringing. Later dialogue can still time it out. The clock keeps fractional word carry at 150 words per minute. Clip lengths alone establish no passage of time.

## Evidence and residual limits

Run apps/server/test/recovery-continuity.test.ts and packages/intelligence/test/rhythm.test.ts with Node 24. Include role budget, worker race, tracking, edit, replay, privacy and browser suites in qualification. Keep tests synthetic. The new tests cover the two ends of a timed activity, an estimated task, prior dialogue, independent memories, handoff, posture, contact and on-screen movement. The initial regression caught an oversized mandatory prompt. The compact wording keeps the small-window test intact.

Hedged history, quoted claims, recaps and screen action require attribution. Sentence-frame and gesture guidance uses frequencies without repeating source prose. These checks cannot establish intent, model every joint, identify every metaphor or reconstruct missing records. A short quote may be ambiguous. Do not rewrite historical text, backfill doses, infer permission or apply queued effects without separate approval. Validate narrative quality on an authorized live session. The offline suite exercises behavior with scripted responses.

The first clean checkout caught five visibility wording failures. Restored the per-site jewelry instruction and verified the combined visibility and prompt suite (29 passed). No test expectations changed.

The browser regression requires the quiet review confirmation to remain recognizable. Keep that confirmation with a separate explanation of the available background log.

Synthetic 1,000-message comparison, tools/p16/load.ts, 30 samples per process. Baseline abac867 versus da58d80. Scene median 1.01 ms versus 1.00 and 1.03 ms. Scripted append median 11.97 ms versus 12.30 and 12.17 ms, p95 17.16 versus 18.76 and 20.75 ms. Tail latency increased in these local samples. This is not provider latency. At da58d80 all 897 unit/server checks passed and 202 browser checks passed with one wording failure. The three optional measurements require CN2_MEASURE.

At 97ba30acc9e5b3f4bac8fa05620a33a4d39e84f5 clean CI passed (897 unit and server, 203 browser). Three optional browser measurements passed separately at 20, 1,000 and 10,000 turns. A follow-up synthetic reproduction found a dropped dialogue remainder when an unsupported duration was held. It failed before the fix. Retain independently earned speech time and keep a held estimate out of one-click application when time was already recorded. The four targeted timing suites passed 46 tests. The change is prospective only.

The full suite at 5bae3a0 caught a retry losing its untracked warning for a disputed clock display. Treat a display conflict separately from a duration estimate and retain the retry warning.
