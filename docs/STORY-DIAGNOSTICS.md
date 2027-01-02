# Story diagnostics

Open **Storyteller / Story diagnostics** as the story owner. The same panel is in **To review**, even after the last item is resolved while the panel is open. Opening the panel reads a snapshot. Refresh to see newer decisions or calls. There is no background upload, remote support account or automatic approval. Viewing a report never sends a model request.

## Reply timing

Expand **Model runs** and select a recent turn. Server times begin when the accepted attempt starts executing. Scene includes the initial state and prior-read checks. Campaign includes any action interpretation. Direction includes memory construction, context assembly, narration and overlapping checks. Validation includes staging and preparation of jobs. Commit is the transaction. Saved is elapsed time through durable commit. Tracking complete can be later for a deferred read. Look at the decision as well, since held proposals still require review. Queue time for a scheduled model is included in that request's total.

First text frame and Saved frame estimate the next display opportunity in the sending tab using two animation frames. They are approximate and can be absent, for example if the document is hidden, the view is away from the end or privacy rules withhold streaming. Save received measures delivery of the confirmation. These durations start on the device when a turn is submitted. Network time, scheduling and reconnects can all contribute. Avoid adding nested or parallel stages.

Only recent AI runs have these timings. Server samples occupy a ring of up to 512 attempts per installation process. The tab retains at most 50 send records in session storage, ignores records older than a day and can link an in-progress reply through a reload. These records contain random request references and times. Storage denial does not block play. The owner snapshot uses `detail=3` for this correlation. The browser discards the identifiers before export. Only timing numbers are added to the v2 detail rows. `node tools/diagnose.ts report.json` summarizes measured page rows by median, p95, maximum and count. Missing stages stay missing. Reconnects, restarts and historical reports may offer only the existing receipts.

## Investigating an incident

1. Note when it happened. Download the report before leaving the story if the problem involves browser responsiveness. The device log lives only in memory.
2. Expand Signals for the most frequent categories and checks to try. One incident can produce several signals. For example, a timeout can leave an unread reply and a queued retry.
3. Look under Review decisions. Each flag shows the time, branch number, source, operation names, cause category and decision. New rejected operations include the engine validation code when available. For not_found check the target exists on this branch. For ambiguous check whether several targets share the same name. For forbidden check permissions. A suggestion alone does not indicate a malfunction.
4. Use the run number to find the exact recorded steps. The narrator writes the reply, extract proposes changes, review checks claims and edit may adjust wording. The engine can refuse a proposal even when the model call succeeded. Several models may have contributed to the same turn. A link records provenance and does not prove fault.
5. Look for repeated failed steps, filtered proposals, clock corrections or retries. Check the connection before resubmitting an uncertain call. A request with an unknown result may already have been billed. First text and total times measure model calls. They do not measure rendering time.
6. For menu lag compare slow clicks with delayed requests and offline events. A repeated browser delay without a matching request points toward local work. An HTTP failure is a separate signal. Neither observation alone proves a cause.
7. Use the normal review controls to inspect active proposals and decide what to do. Diagnostics cannot change them.

## Scope and retention

The owner sees records across all branches of one story, newest first within each list. Review totals reflect stored status across the whole story. An open record on another branch or an older revision need not appear in the active review queue. Applied and dismissed are explicit decisions. Settled means the engine closed the flag, for example after tracking succeeded. The report reflects the stored status, not a replay of every subsequent undo.

Each page includes up to 25 flags, 25 traces and 25 exceptional or pending tasks, plus any additional available traces directly linked to those flags and tasks. This includes discarded turns, queued, running, failed, cancelled and uncertain work, and completed retries. Page numbers use offsets. Changing activity can move items between pages and linked runs can repeat. Treat each page independently. Run, branch and model numbers are local to the downloaded page.

Reviews follow story retention. Traces are pruned on trace writes after 30 days. Older records may lack a trace link, validation code or detailed provider timings. No model is attributed by guessing from nearby timestamps. Traces are local to this installation and their links are omitted from story file exports. The historical app build for each turn is unknown. The report build identifies the server generating it.

The owner workspace keeps the latest 50 device signals for this open story. Slow clicks measure at least 100 ms from the event timestamp to the next animation frame, coalesced per frame. This is a diagnostic approximation. It excludes hidden tabs and delays over a minute. Resource timing observes same-origin story and preferences fetches lasting at least 1.5 seconds or returning HTTP errors where supported. It does not inspect request data. The panel name at observation time is context and may differ from where a request began. Browser support varies. Slow model calls are flagged at 30 seconds. These thresholds never change model quality, budgets or timeouts.

## Sharing a report

**Download diagnostic report** saves one continuum-2/diagnostics@1 JSON page. Inspect the file before attaching it to a support conversation. Keep it outside a public repository. Reports include precise dates, timing and token counts, system names, operation kinds, review status and numbered model references. These can reveal patterns of activity. The download excludes model names, connection details, account, story and branch identifiers, prompt content, player and narrator text, operation arguments, raw errors, event targets, URLs and secrets. Model names are visible separately in the owner panel. Do not send a save, database, credentials or raw server logs for routine triage.

For an offline frequency and latency summary with Node 24, run `node tools/diagnose.ts <path-to-report.json>`. It accepts one validated report up to 16 MiB. It needs no network, database or provider. The summary groups decisions by source, operation, code and status, model-step issues by role, jobs by outcome and device symptoms by panel. Compare separate pages by role and failure type, not by page-local numbers.

## Implementation

GET /api/v2/stories/:id/diagnostics?page=0 requires an authenticated story owner. The server sends private, no-store responses. The response contains the exportable report and separate owner model labels. The client adds local device signals only when preparing the snapshot. Static cause categories are derived from structured codes where available and otherwise from known reason patterns. These categories can miss unfamiliar reasons. They are investigation hints. This is not a complete system log or a cross-account monitoring service.

## Clock previews

Each successful new extraction step can show how many minutes passed validation, how many clock proposals were held and the sum of their explicitly proposed relative minutes. Absolute targets do not contribute to the held minute count. Each row describes one pass. Do not add passes together. A preview can be superseded or discarded before commit. Clock corrections include both displayed readings and scheduled countdowns. Exports contain aggregate numbers without the appointment, dialogue or story date.

## Detailed report

**Download detailed report (v2)** includes an extra details list. The ordinary download stays at version 1. The owner endpoint accepts `?page=0&detail=2` to include details beside its v1 report. Omitting the parameter preserves the original response shape. The CLI reads either downloaded format. For example, run `node tools/diagnose.ts path/to/report.json`. Only share a redacted file after checking it. Model labels stay outside both downloads.

Run, branch, turn, paired revision, parent and receipt numbers are local to one page. Page rows come from the requested time slice. Linked rows are historical context appended for a job or review. Never join these numbers across pages or use the linked exceptions as a current failure rate. A missing field in historical data means unknown. A successful model step may still end in refused staging or failed replay. A pending record is a snapshot when the reply was saved. Follow its queued read and refresh the current Review list to determine whether work remains.

Per-pass clocks are proposals. The recorded interval comes from the committed events for this reading. Net is the signed difference from the previous effective interval when replacing it. Check speech carry and due counts separately. A zero preview differs from an unavailable one. The owner can expand a saved untracked reply already on screen in Review or open its source. Requesting another read can contact the configured tracker. Downloading a report never does.

Estimates use the local content estimate and per-message allowance, before aliases and after the retry hint. The reported provider usage remains separate. The CLI deduplicates physical receipt references within this file, marks multiple transport attempts or missing usage incomplete and separates measured input, cached reads, known fresh input, output and priced estimates. Reasoning belongs within output. Configured prices cannot prove actual billing. A page can omit earlier attempts, discarded drafts or future jobs, so its accepted count does not by itself establish a cost or savings rate per player turn.
