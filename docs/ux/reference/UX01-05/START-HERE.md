# Continuum 2.0 · Claude Code architectural handoff

**Design baseline 1.0 • 27 December 2026 • Owner approved UX01–UX05 • UI-EXT-01 included**

## First instruction for Claude Code

Read this file, the decision register and the work order before coding. Apply this baseline to the standalone Continuum 2.0 project. First compare your checkout, current ticket, accepted ADRs and live contracts with the snapshot below. Report material drift and preserve unrelated work. Map the approved design into the existing engineering ledger with subordinate tasks and evidence. Keep the current engineering sequence. Prepare the shared presentation contracts before building the production shell. Implement only within the engineering work the owner has authorized. If another phase is active, record dependencies and proceed with that work. Do not merge, deploy, migrate live data or close gates on the strength of this packet.

Your first response should identify the checkout SHA, current ticket, relevant dependencies, affected files, what can be reused, any conflict and the first testable slice. For a completed slice provide implementation SHA, tests run/failed/skipped, screenshots, accessible interaction evidence, remaining limitations and an evidence path.

## Read in order

1. **01-Work-Order.md** — repository fit, sequencing, evidence and ownership.
2. **02-Experience.md** — ten initial screens, three additional roadmap destinations, navigation and end-to-end behavior.
3. **03-Design-System.md** — component contract, accessibility, tokens and narrative formatting. See contracts/ and qa/.
4. **04-Custom-Interfaces.md** — UI-EXT-01, renderers, packages, photos, Studio and recovery.
5. **05-Verification.md** and **qa/Acceptance.csv** — integration and manual tests.
6. **Decisions.csv** — all 318 numbered decisions in questionnaire order. Filter by Phase and Question. These are compact paraphrases of the in-chat approvals, including the owner's Phase 1 corrections. UX01–05 never denote engineering P01–05.

## Authority and limits

The owner has final design authority. Approved capabilities include future work. A design approval does not imply implementation, runtime verification, release or funding. The engineering roadmap controls ticket dependencies. The accepted project invariants control persistence, audience and provider behavior. Where two sources truly conflict, identify the exact decision and affected ticket, preserve safe existing behavior and escalate that decision only. Do not reopen settled questions wholesale.

The two PDFs in reference/ are visual examples. The first study predates the full approvals. Use the Phase 4 recommended variant on pages 1–7 (A, A, A, A, B, B, B). The 360 px inspector supersedes the 344 px study. The 21-state contract expands the nine-state sheet. Phase 5 radii override preliminary tokens. Text controls, two mobile pins and narrative preferences remain configurable. Retain the status strip and essential recovery even in immersive modes. More may take two taps. No fixed viewport in these studies is a measured phone specification.

**Proposals for engineering review** include local type names, package schema, fixture paths, storage mechanics, QA IDs, new theme swatches and scheduling of sub-tasks. They illustrate how to deliver approved behavior. Final screen-level designs follow in UX06–08. No production code, operating credentials, private playthroughs, campaign imagery or unrelated audit findings are included.
