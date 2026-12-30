# P16 local qualification

Read [the qualification packet](../evidence/P16/P16.5.md) before running the profiles. Keep the target isolated. The profile runner requires a second local volume. Repeat only on synthetic installations. No live permission is implied.

Complete P15 historical coverage and prerequisite gates. Keep live quality, target-device and staging results separate. Use the review tool with independently labelled windows and five distinct testers only after the corresponding approvals. Recheck the ledger and the gate before independent acceptance. Retain failed seeds and report missed budgets.

Implementation e557c980307c06b5a5c7feccd44dcdba3ae1c529 passed clean CI with 686 Node tests, 191 Chromium passes and 3 optional skips. Four planted faults were caught. The five campaigns passed. Check [local tails](../evidence/P16/P16.5-gate.txt) before choosing optimization work. P16.2 through P16.5 remain blocked. No release or real-device qualification.

All three optional Chromium measurements passed separately. At 25k messages the scripted append p95 was 6.51 seconds and RSS peaked at 698 MiB. Reproduce and profile this locally before a prolonged device trial. The gate reader now accepts Playwright padding for two-digit result numbers. It still checks the workload against the recorded build.

Long-history follow-up replaces repeated transcript freezing and redundant full reads. The prior measurements remain the baseline. Repeat the qualification packet before relying on the optimized build. No data migration is needed to revert.

The first optimization missed two timing budgets and clean CI failed during browser startup. The second pass introduces schema 22. Preserve an isolated pre-upgrade backup for rollback. See the repeated measurements and P17 acceptance packet before making any readiness claim.

Local candidate a2f842dacbeffca4678e733387120daf17c12627 passed 690 Node tests and 191 Chromium cases, with 3 optional skips. The 25k workload met local budgets, with limited RSS margin and a slower cold reopen. Keep the earlier failed runs for comparison. P16.2 through P16.5 remain open.
