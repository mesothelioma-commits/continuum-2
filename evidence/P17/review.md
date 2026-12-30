# Local review request (draft, unsent)

To the independent engineering and privacy reviewers

Please verify the local Continuum 2 candidate identified in candidate.json. Start with the synthetic cases below. Record your own expected outcomes and a separate unseen case per risk before reading the implementer's results. Use a separate clean checkout of the candidate, Node 24 and locked dependencies. No private stories, customer data, live model requests, production infrastructure, network integrations, deployment or external delivery are authorized by this packet. Keep any review-only scenarios separate from development inputs and retrieval evaluation questions.

## Engineering review

1. Verify the commit and the frozen source, database migrations, dependency lock, browser distribution and evidence hashes. Run clean CI on the exact candidate. Compare the complete distribution to the recorded tested files. Review all migrations through 22 and inspect rejection of newer databases and rollback of a failed migration.
2. From the review checkout run `bash tools/p17/repeat.sh <candidate> <unused-output-directory>` with an unchanged candidate runtime. Review receipts after an interrupted turn, worker lease loss, uncertain provider billing, interrupted exports, corrupt media, occupied restore directories and rollback after continued play. Verify atomic restoration and journal identity. Never run an older executable against an incompatible restored database.
3. Repeat the long profiles on two isolated volumes per the P16 protocol. Exercise short and long histories, edits, undo, branch switches, changing settings, monitoring another story, restored copies and separate database writers. Compare cold state, visible messages, receipts, reviews and prompt audience. Record peak and retained memory separately. Compare all 30 readings and report failed cases without dropping outliers.
4. Inspect readiness, graceful shutdown and recoverability, migration journal, owner-approved backup controls, network egress, secrets outside the database, rollback staffing, service limits and third-party license obligations. Record missing observations separately from defects.

## Privacy review

Use a synthetic owner, a different account, a removed seat, an observer and a GM. Plant a different private marker for each. Exercise moved actors, private edits followed by identical text, suspended sessions, delayed work and revoked access while a turn is pending. Check UI, HTTP responses, subscriptions, prompt construction, retrieval, diagnostics, media, export, backup boundaries and notifications. Require omission or denial, including warmed paths. Confirm that out-of-sight information remains last known. Review the operating system administrator's access separately. No real credentials or raw private content belong in a report.

## Required response

Return a role, independent reviewer reference, reviewed SHA and manifest digest, receipt time, commands, environment, expected and observed results, evidence hashes, exclusions and each finding with impact, owner, remediation and retest. Report every failure and repeat the original plus adjacent cases after fixes. No aggregate score can waive an exposure or unrecoverable data loss. Do not approve any changed runtime without a new freeze.

## Limits of this submission

Source and static browser files only. No container image, staging approval, target backup, target recovery objective, physical devices, assistive technology, real network impairment, live narration, human party or independent holdout evidence. Automated controls use synthetic local storage, scripted providers and Chromium. Long-load append includes scripted director processing and scene timing covers only part of context construction. The original 25,000-message failure and samples remain in Git. Earlier historical differences, individual parity obligations, external distribution rights and all findings in findings.json must be reviewed before acceptance. This request has no release authority.
