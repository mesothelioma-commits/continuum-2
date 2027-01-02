# Server AI implementation record

Development tree based on `a88d96d335287f8cefd8298850bdbda6210b4665` · 1 January 2027 · Windows with Node 24.24.0. See the [original assessment](../docs/SERVER-AI-ASSESSMENT.md). This follow-on work has no new numbered release gate.

| Phase | Local implementation | Offline evidence |
| --- | --- | --- |
| 1 | [Turn and device timing](../docs/STORY-DIAGNOSTICS.md), correlated owner snapshot and numeric export | [Slow read](../apps/server/test/slow-tracker.test.ts), [stream and reload](../apps/web/test/story.spec.ts), [diagnostic UI](../apps/web/test/diagnostics.spec.ts) |
| 2 | [Gateway policy](../docs/AI-ROUTING.md), explicit private destinations and revocation controls | [Routing tests](../apps/server/test/routing.test.ts) and [admin HTTP](../apps/server/test/models.test.ts) |
| 3 | [CPU, GPU and host queues](../docs/AI-RUNTIMES.md) plus optional offline service configuration | [Resource and restart tests](../apps/server/test/model-runtime.test.ts), [preflight](../tools/test/ai-runtime.test.ts), [admin UI](../apps/web/test/admin.spec.ts) |
| 4 | [Guided native creation](../docs/AI-CREATION.md), editable proposals, rehearsal and explicit approval | [Creation tests](../apps/server/test/guided.test.ts), [browser lifecycle](../apps/web/test/guided.spec.ts) |
| 5 | [Paired tracker comparison](../docs/AI-TRACKER-TRIAL.md) against synthetic staged outcomes | [Admin-only comparison](../apps/server/test/models.test.ts), scripted answers, unchanged assignments |
| 6 | Compact transcript reads and attempt-local recheck context | [Paired reopen comparison](P16/reopen.md), [catalogue comparison](../tools/p16/tracker-context.ts) |

## Measurements

Run `node tools/p16/turn-stages.ts` for a scripted writer, reviewer and extractor in independent temporary stores. After warmup, one session completed 30 turns and two concurrent sessions completed 30 each. Median / p95 time from attempt start through save was 33 / 93 ms and 63 / 111 ms respectively with other test activity on the host. All of these cases completed tracking inline. The single event loop includes time spent servicing the other session even during an await in a short stage. This measures orchestration, not provider latency or physical devices.

Run `node tools/p16/tracker-context.ts` for a synthetic inventory of 753 items, two different drafts per case. Each pair checks byte equality against independent generation, with five warmups and 30 alternating measurements. Median preparation for both drafts at 128,000 tokens fell from 2.56 to 1.34 ms. At 32,000 tokens the median was 2.76 vs 2.54 ms. The smaller context retains per-reply prioritization. The larger context reuses only reply-independent state in the same invocation. These are microbenchmarks. Initial drafts still build their own context. No cross-player model cache was enabled.

## Browser evidence

From `apps/web`, `npx playwright test --project workspace --trace off --workers 2 admin.spec.ts guided.spec.ts diagnostics.spec.ts story.spec.ts long.spec.ts` passed 25 checks. The three opt-in benchmarks were skipped by that command and then passed with `CN2_MEASURE=1` and `--workers 1 long.spec.ts --grep measured`. The server used fresh synthetic accounts. Generation responses in the Studio browser case were scripted. The separate application suite tests the actual proposal handler. Approval, installation and launch used the actual server in the browser test.

Each table cell is median / p95 in milliseconds for 30 measurements with the same running test server. Open measures navigation through first visible story text. Earlier is the time to page backward. Key estimates a frame after inserting text.

| Turns | Open | Earlier | Key |
| --- | --- | --- | --- |
| 20 | 130 / 150 | one page | 5 / 7 |
| 1,000 | 138 / 181 | 30 / 41 | 5 / 18 |
| 10,000 | 133 / 177 | 31 / 48 | 7 / 15 |

## Qualification limits

The initial sandbox run passed 991 of 994 tests with three failures in backup publication, including two explicit EPERM hard-link failures. The same suite passed 994/994 outside the restricted temporary directory. After adding the campaign-planning routing fence and its test, the final `npm test` run passed 995/995 with no skips. The routing, guided creation, diagnostic download and mid-reply reload browser cases were rerun on the final changes and passed 4/4. TypeScript, import boundaries, generated modules, structural verification and whitespace checks passed. Browser builds retained the dependency annotation and chunk-size warnings.

This is working-tree evidence. No commit-based CI, publication, deployment, full browser matrix or new release gate was run.

No live provider, model weights, host service, production story, private campaign or held-out tuning was used. Live qualification of model suitability, egress isolation, hardware fit, latency and blind roleplay quality is outstanding. No real device or screen reader results are implied.
