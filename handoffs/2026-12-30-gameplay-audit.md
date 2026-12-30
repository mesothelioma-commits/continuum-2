# Gameplay audit follow-up

Local working tree based on fc772d9. Offline checks only. This is not a release or a new gate decision.

## Findings and regression evidence

- AUD-01 and AUD-14. Withhold sensitive draft streams and remove raw knowledge and memory views from extraction. Check rejected, interrupted and rewritten passes and an absent actor's fact.
- AUD-02 and AUD-09. Require evidence of transfers, check payment direction and amount and collapse equivalent payment proposals by source. Ambiguity goes to Review.
- AUD-03 through AUD-08. Preview time using model permissions, distinguish elapsed beats, hold conflicting and over-limit changes, retain clock edit evidence, reconcile lost proposals and surface stale readings after delayed tracking.
- AUD-10. Expire trace and discarded text at startup and hourly, including both stream event copies. Preserve idempotency and committed history. Backups have independent retention.
- AUD-11 through AUD-13. Use the configured tracker output reservation and preflight, prioritize handoffs, bound rendered lore and report receipt-based delivery. The supplied 26-row replay showed no pack routing mismatch.
- AUD-15. Use Fastify's log controller. No FSTDEP023 warning appeared on the final run.

See [server tests](../apps/server/test/gameplay-audit.test.ts) and [role tests](../packages/intelligence/test/gameplay-audit.test.ts). The first run failed six existing cases, then the new retention test detected another copy in started events. The final Node suite passed 747 with zero skipped. Type checking, import boundaries, module generation, kit verification and diff checks passed. The workspace browser project passed the Storyteller visibility and diagnostics download checks. The build still reported dependency annotation, color environment and chunk size warnings.

## Limits

No live calls, private saves, production checks, full browser matrix or clean-checkout CI. Scripted evidence does not measure real provider reliability, cross-branch coverage of every module projection or extended sessions. The original audit probe scripts were not attached. The regression tests use new synthetic scenarios. No change to the legacy copy runner. Do not use that runner for Continuum 2.

# Gameplay investigation · 30 December 2026

Tested main at a6115adb62213a445540b05e475b0727e6d0b6b5, Node 24.24.0. [Report, reproduction scripts and decision](../evidence/audit-2026-12-30/README.md) · [raw synthetic observations](../evidence/audit-2026-12-30/observations.json) · [pack matrix](../evidence/audit-2026-12-30/matrix.md) · [checks](../evidence/audit-2026-12-30/checks.txt).

Audit only. No fixes or status changes. Hold qualification pending review of AUD-01 solo draft disclosure and AUD-09 duplicate fictional debit first. Then address unsupported operations, time, retention and missing extractor guidance. Reassess parity and gates when implementing. Each .mjs in the evidence directory runs independently with Node and synthetic inputs.

The full Node suite passed 728 with three sandbox backup failures. Both affected files passed all 11 cases on rerun outside the sandbox. Chromium Reading and long-story suites passed 11 with three optional timings skipped. The disposable mock server needed manual teardown. Structural verification passed. No live deployment, provider or private data access.

Real gameplay review remains blocked. CN_HOST was unset and tools/real_copy_run.sh checks chats rather than the 2.0 stories table. Confirm the target and approve a compatible isolated workflow before any real-data analysis. No production incidence or readiness claim.
