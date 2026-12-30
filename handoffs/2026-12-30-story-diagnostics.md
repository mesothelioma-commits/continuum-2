# Story diagnostics

Local, uncommitted follow-up to 898f01b. See [owner guide](../docs/STORY-DIAGNOSTICS.md). No live database access, real provider requests, production rollout or public upload.

The application projects paged decision history, per-step latency, validation causes, clock repairs and abnormal work. The story owner can inspect the report in Storyteller and To review. Reports are manual downloads. The reader in tools/diagnose.ts only accepts explicitly supplied report files. Device delay signals disappear at workspace exit. No remote log collection. Model and branch numbers are local to a report page. A retained trace proves which steps ran and does not assign blame.

Verification used synthetic fixtures. npm test passed 736 before the additional expired-lease test and the final label fix for mixed-case catalog commands. The six focused server tests passed with those changes. Chromium diagnostics, corrections, Library, Reading, long-story and workspace selection passed 55, with three optional benchmarks skipped. The reader accepted synthetic output and rejected an unexpected raw field. An early classifier matched a synthetic marker too broadly and was narrowed. Two test type errors were corrected. Run clean-checkout CI on an approved commit before deployment. Real device, real provider, extended play and live report investigation remain untested.
