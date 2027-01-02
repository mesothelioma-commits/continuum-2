# Long administrator comparisons

The administrator comparison used a ten-minute timer alongside the ordinary one-minute request signal. The first signal to expire stopped the entire comparison. Only the comparison now opts into a ten-minute request context. Individual model deadlines, spending limits and live assignments are unchanged.

The comparison returns a single JSON document. It starts sending whitespace every 15 seconds if still active. Once HTTP 200 has been sent, the client distinguishes a final error from a scored result by its [response shape](../docs/AI-TRACKER-TRIAL.md). The server checks the current session, administrator role and routing on heartbeats, before dispatch and before returning results. Losing the client or shutting down cancels the run. The client can still stop a comparison after receiving headers.

## Verification

The working tree based on `eda41cf` passed the [server comparison cases](../apps/server/test/models.test.ts) with scripted responses, including expiry at ten minutes, cancellation, logout, shutdown and release of the comparison slot. A separate loopback check ran twelve scripted six-second responses through a forwarding proxy with a 30-second idle limit. It received one byte near 15, 30, 45 and 60 seconds and parsed all six cases after 72.4 seconds. The [browser case](../apps/web/test/admin.spec.ts) simulates a delayed body after headers, a late error and an explicit stop.

The targeted Node suites for models, routing, runtime scheduling and gateway behavior passed. TypeScript, import boundaries, generated module checks, structural verification and whitespace checks passed. The browser sandbox could not locate Chromium. With the installed browser, all seven tests in `admin.spec.ts` passed on the workspace project with tracing off, including the long comparison after a scheduled private route was saved.

No database change or module regeneration is needed. Release requires a reviewed commit and a deployment check through the target proxy. The local forwarding check does not establish any production proxy's absolute deadline. No full regression, clean-checkout CI or release was run for this working-tree fix. This follow-up leaves the existing release gates unchanged.
