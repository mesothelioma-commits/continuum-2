# Compare trackers on fictional scenes

1. Open **Administration → AI**. Leave the normal tracker assigned. Add an enabled candidate connection and assign **Comparison tracker** under routing. Save before testing. This role never inherits a default.
2. Expand **Compare trackers**. Check both destinations, the spending settings and whether background work is paused. Each run requests six answers per role, sequentially, with no automatic transport retries. Remote services can charge for these calls. Assigning a candidate alone starts nothing.
3. Choose **Run 12 synthetic requests**. Stay on the page while the comparison runs. Allow up to ten minutes for the entire run. **Stop comparison** cancels unfinished work. Already accepted provider requests may be billed. Ordinary account-wide limits and the background pause apply. There is no story to charge against a per-story allowance.
4. Compare each result. Check failures and review flags first, then timing and tokens. Numbers are request observations, not a prediction about a different story. Changing the tracker is a separate manual routing decision.

## Scope

The server builds an in-memory scene with fictional actors, a clock and an item. It alternates the current and candidate routes on six fixed inputs covering unchanged state, elapsed time, future intent, transfer, cancellation and ordered changes. No story content or author package is read. The gateway records normal receipts, holds capacity and accounts for actual usage. No tracking job, review or story write can result.

The raw proposal count includes operations, elapsed entries and activities. Grounded candidates require matching operations in order and a quote in the synthetic narration. The engine can independently reconstruct a missed duration. The final staged score therefore distinguishes what the simulation would apply from how many changes the model returned. Extra, missing, invalid, held or unsupported outcomes fail the corresponding check. Exact operation matching can reject equivalent phrasings or alternate entity references.

This is a smoke test. It cannot certify long-story recall, private knowledge, complex simulation, narrator quality or reliability across devices. Run broader synthetic comparisons and blind prose review before recommending a model. Existing settings are never changed by the outcome.

## API

Administrator-only `POST /api/v2/admin/models/trial` requires the usual CSRF protection and exactly `{"confirm":"synthetic-only","routingRevision":N}` with the current revision from admin model settings. Only one comparison may run at a time per server. The request expires after ten minutes. A stale revision returns 409. Include no prompts, provider settings or stories. See [result schema](../packages/contracts/src/tracker-trial.ts). The result contains scores and timing only.

Only this comparison uses the ten-minute request deadline. The individual tracker and transport timeouts still apply. The server rechecks the session, administrator access and pinned routing while the comparison runs. A disconnect, sign-out, route change or shutdown can end it early. A stopped comparison leaves the live tracking assignment intact.

The server writes a newline every 15 seconds while it waits. This keeps idle connections active through proxies that forward the response incrementally. Clients should read the entire body as one JSON document, including any leading whitespace. Before streaming starts, errors retain their usual HTTP status. Once the first newline commits HTTP 200, a later failure returns the standard `ErrorBody` in place of the result. Check the body before reporting success. An incomplete response is inconclusive. Check receipts before starting another billable comparison.

For reverse proxies, allow streaming and an overall response time of at least ten minutes plus transport overhead. The server sends `X-Accel-Buffering: no` on streamed replies. An intermediary with a shorter absolute deadline may still close the connection.
