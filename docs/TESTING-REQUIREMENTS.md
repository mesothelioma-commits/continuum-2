# Verification plan and release gates

[Documentation](README.md) · [Roadmap](DEVELOPMENT-ROADMAP.md)

## Test pyramid

- Pure modules run table and generated property tests for determinism, no mutation on refusal, serialization, units, cross-module effects and version compatibility. Use seeded generation and record shrinking evidence.
- Contract tests cover every operation, adapter and API error. Differential tests compare shared observations on paired, disposable data. A known legacy defect gets a corrected expectation.
- Integration tests use a real database, staged restoration and loopback service with deterministic provider doubles. Inject crashes before and after durable boundaries, lock conflicts, lease loss, provider refusal, unknown submission status, malformed deltas and a cancelled request.
- Browser tests run on Chromium and WebKit with keyboard, touch, zoom and reduced motion. Exercise 360×800, 390×844, 768×1024 and 1280×800. Include physical Android and iOS devices before certification. Distinguish device and emulation evidence.
- Gameplay regression fixtures G01–G10 ([registers/gameplay-tests.csv](../registers/gameplay-tests.csv)) use synthetic names and values. Each asserts the selected text or a semantic outcome, the state delta, the audience view and the result of repeating it. Quality comparisons of repaired passages are blind, with equal unchanged controls.
- CI denies ordinary outbound network and uses no real keys. Authorized live staging uses isolated synthetic stories. Record exact model, runtime, host and adapter versions and any exclusions. Do not send real player content without an appropriate data decision.

## Continuous campaign profiles

| Run | Frequency | Obligation |
| --- | --- | --- |
| 100 turns | Pull requests plus changed-domain controls | Continuous solo play and state equality every 25 turns |
| 500 turns | Pilot and scheduled runs | Recovery, first fork, long recall and transfer |
| 1,000 turns × three seeds | Candidate qualification | Solo, investigation and group stories, long-term consequences, repeatable comparisons |
| 50 simulated rounds | Multiplayer changes | Five seats, conflicting actions and authorized delivery |
| 20 human rounds | Trusted staging | Five participants, private views, pause, reconnect and GM recovery |
A turn means completed input and response. Count retries, generated candidates and independent group submissions separately. Use seeds 16001, 16002 and 16003 as initial deterministic fixture seeds. At every 25 turns compare cold and cached worlds. Every 100 turns capture quality windows, save, reopen, export to another authorized test account and reopen again. At 250 and 500 fork, change an earlier action and compare unaffected prefixes. At 500 and 1,000 restore a backup on a separate volume and play one more turn. Verify saved media separately. Include a long real-time interruption. AI doubles test orchestration, never creative writing quality.

## Non-negotiable cases

Fail on any lost acknowledged change, unauthorized disclosure, duplicate committed mutation, unresolved accounting discrepancy or silent wrong-target correction. Test switched and duplicate IDs, wholly ID-less exports, private edits followed by text restoration, response termination conflicts, delayed prerequisites, 105 failures, partial group restore, historical claim withdrawal and actor-specific memories. Use all rows in historical-scenarios.csv plus the new journey list.

## Evidence policy

Keep an immutable result per SHA with command, status, duration, environment, seed, fixture digest, counts, exclusions, expected and observed values, trace path and rollback. Mark pass, fail, blocked or unmeasured. A blocked mandatory check prevents that release claim. Report branch coverage by module, mutation results on critical reducers and missed user journeys. Require tests for behavior changes. Do not reuse a green aggregate as proof of privacy, mobile readiness or load tolerance.

Use the P17 reviewer packet independently of the implementer's report. The owner approves exceptions to product scope. Privacy and unrecoverable data loss cannot be averaged away.

## As built (P09.4)

Moving time is tested by comparing whole states, not chosen fields: `packages/modules/test/segments.test.ts` runs what every module's examples leave behind through one jump, days, seven-hour steps and uneven steps. A module that stores when it last looked must be added to `LOOKED` there **and** to the list in docs/WORLD-SIMULATION.md, with why it does not matter; anything else that differs is a bug. `apps/server/test/skip.test.ts` stops the worker in the middle of a skip and compares the end with one that ran through.

## As built (P09.5)

`apps/server/test/p09-gate.test.ts` holds the phase's demonstrations whole: two campaigns share a closure whose cause is looked for, and not found, in the second story's history, state, prompt, plans and pages, in the world's tables, and in the world at every revision; a plan asked, agreed and moved is followed through a restart in the middle of a skip with the same end; a world is stopped and started again from its watermark. `apps/server/test/town.ts` makes the stories. Planted bugs for the phase are named `p09a` to `p09e` in `tools/p05/mutants.py`.

## P15 local runner

With Node 24 first, run the following in Git Bash on a committed implementation. Keep the browser port exclusive. The clean checkout runs both native clients with scripted data. Only the optional projection audit reads a pinned source directory.

~~~sh
python -I tools/p06/register.py
node --test packages/modules/test/parity.test.ts packages/modules/test/compare.test.ts apps/server/test/parity.test.ts tools/test/parity.test.ts
P15_TRACE=1 bash tools/ci.sh "$(git rev-parse HEAD)"
python -I tools/p05/mutants.py track15
python -I tools/p15/report.py
python -I tools/p15/report.py --release
python -I tools/p15/gate_check.py
~~~

For the initial archive review and save clean output as evidence/P15/P15.5-ci.txt and mutant output as P15.5-mutants.txt. Use report.py --write once to create the dashboard and manifest. Preserve earlier snapshots in Git. Regeneration refuses different existing artifacts. Plain report validation checks evidence integrity. The release switch also refuses any open obligation. The gate adds the ticket ledger, prior gate and mutation checks. To audit source origins independently, run python -I tools/p15/verify_sources.py with the read-only reference folder as its single argument. No running legacy service is needed.

For the tracking follow-up use the four track15 faults. The earlier p15 batch remains available separately. To refresh the current snapshot after archiving a different clean commit, first replace the two reviewed text logs, then run python -I tools/p15/report.py --refresh. It checks that Git holds the previous dashboard and manifest unchanged. Validate again without flags, check --release separately and record the gate output. Prior evidence remains in Git.

The P15 tracking gate requires a matching clean build ID and four unique fault blocks. Each must name its own P15.2 regression among the tests that caught it. Output order is irrelevant. Duplicate, borrowed or missing detectors fail.

## P16 execution

Follow the [qualification packet](../evidence/P16/P16.5.md) for the five campaign runs, recovery, human observations and evidence gate. Run the p16 batch of four planted faults against the committed build. The checker requires each fault to trip the qualification regression.

Run node --test apps/server/test/long-history.test.ts when changing replay, history reads or dialogue caching. Compare cold replay against the original database rows. The P16 reader excludes subsequent P17 review tools only in addition to itself.

P16 also checks schema 21 to 22 trace compatibility and exact reconstruction of 25,000 entries, including repeated IDs and replacement. Allow three minutes for the local Vite build and server readiness on slow hosts. Individual journey deadlines are unchanged.

## Independent acceptance

Use the [P17 protocol](../evidence/P17/P17.5.md) to reproduce candidate hashing, clean rebuild and adjacent repeats. Named tests and synthetic adjacent cases provide engineering evidence only. Keep reviewer-selected cases independent. Do not consult retrieval holdouts while optimizing.

## Bundled story packs

Check [pack sources, replay, model inputs and browser controls](../evidence/P15/original-packs.md) whenever pack data, settings, commands or role prompts change. The archived P15 report describes its original build.

## Start Campaign

Use the [acceptance ledger](../evidence/P12/start-campaign.md). Keep campaign fixtures synthetic. Verify replay, two independent starts, role visibility, duplicate creation keys, rollback and version isolation. Browser journeys must cover Home, Library, Studio and disposable playtests. Keep private acceptance files outside the checkout.

## Diagnostic reports

Run apps/server/test/diagnostics.test.ts and apps/web/test/diagnostics.spec.ts with synthetic inputs. Cover owner checks, decision retention, exact trace links, missing traces, pagination, redaction, provider failures, local browser signals and the exported file. Never add private reports to the repository.
