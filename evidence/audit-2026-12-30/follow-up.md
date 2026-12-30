# Lore, extractor scope and request logging

30 December 2026, local working tree based on a6115adb62213a445540b05e475b0727e6d0b6b5. This record supersedes the three open findings in the [first remediation](remediation.md). All inputs were synthetic.

## Findings

- **AUD-12 confirmed.** The displayed character cap excluded notes, separators and the heading, and exempted the first entry. The renderer now reserves the entire block, skips oversized candidates, and counts each distinct rendered line and note once. Fresh mentions retain priority and per-pack caps still apply. If nothing fits, the renderer returns an empty string. The count uses JavaScript string length as before.
- **AUD-14 confirmed for audience-restricted records.** The original absent character's fact reached extraction through the knowledge module view. Filtering scene lines alone would miss it. The shared extraction input now checks both rendered lines and top-level module rows carrying knownBy against the player character and people present. Public and narrator lines remain available. The extractor retains story-wide identifiers and other module data needed for tracking. This change does not classify arbitrary free text or establish a new policy for every story-level worker. No cross-branch disclosure or live transmission was observed.
- **AUD-15 resolved.** Fastify's LogController now disables automatic request logging. The application still writes its own sanitized response record. The test captures startup warnings, counts every log entry for a rejected request and checks the trace ID and absence of a synthetic body marker. The existing successful-request test checks account, route, status and credential omission.

## Reproduction

The initial four targeted cases failed on the previous implementation. The five final targeted cases passed. The [context tests](../../packages/intelligence/test/audit-context.test.ts) include a separate restricted scene line, a second branch and a chapter summary. The [server test](../../apps/server/test/identity.test.ts) exercises the installed Fastify version. Run the following with Node 24 from the repository root.

    node --test --test-name-pattern AUD- packages/intelligence/test/audit-context.test.ts apps/server/test/identity.test.ts
    node evidence/audit-2026-12-30/probe.mjs
    node evidence/audit-2026-12-30/edges.mjs

|Synthetic measurement|Before|After|
|---|---:|---:|
|Combined lore at 1,000 characters|1,707|809|
|Combined lore at 5,000 characters|4,468|4,468|
|W extractor calls with the absent character's fact|2/2|0/2|
|W narrator and reviewer calls with the fact|0/4|0/4|

Both W turns committed. The initial Node run failed one [pack integration case](../../apps/server/test/packs.test.ts) expecting a 1,098-character block to fit in 1,000. The revised test verifies omission at 1,000, inclusion at 2,000 and removal when disabled. This was a test-only change after the Chromium run started. All runtime changes preceded both suites.

## Qualification

[Sanitized final checks](follow-up-checks.txt) cover 749 passing Node tests, 195 standard Chromium passes and three optional timing passes run separately. TypeScript, import checks, generated module checks, structural verification and whitespace checks passed. No executed test remains failed. The three final logs contained zero FSTDEP023 occurrences. The browser build still reported unrelated color and bundling warnings. Six Python guard tests skipped because the separate reference checkout is missing.

P03.3 and gates P03.5 through P07.5 reopened for the telemetry change and its dependencies. The P08 and P09 gates were already active. The earlier commit evidence is historical. Requalification requires a tested implementation commit and a separate ledger update.
