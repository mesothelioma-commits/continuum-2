# Continuum 2.0   /   Production UI handoff
**UX Phase 13   ·   28 December 2026   ·   Owner-approved direction   ·   Implementation pending**

Use this folder alongside the [standalone repository](https://github.com/Mesothelioma-Commits/continuum-2). The design sequence and engineering ledger use separate numbers. Implement under **P10.1–P10.5**. Engineering P13 covers different work. Keep the existing ticket IDs.

## Give Claude Code this prompt

> Read this package's START-HERE.md and the repository's CLAUDE.md. Compare the current checkout, decisions, phase specs and ledger to the pinned baseline in design/Integration.md. Report drift and identify the next eligible P10 slice. Work on that slice in the native web client, preserving unrelated changes. Start with the end-to-end Story journey in design/Delivery.md when P10.1 is eligible. Use the supplied prototype as behavioral reference only. Preserve server authorization, the existing story protocol and every reversible recovery path. Link the relevant decision IDs and write failing tests before changing behavior. Record actual checks, skips, open dependencies, rollback instructions and evidence for the tested commit. Follow the repository gate rules. Use synthetic offline data. This handoff grants no permission for external actions, live calls, real imports, publication, pushes or deployment.

## Reading order

1. [Delivery](design/Delivery.md) defines work order, boundaries, acceptance and rollback.
2. [Experience](design/Experience.md) resolves the early design against UX06–08 interactions and UX09–12 revisions.
3. [Integration](design/Integration.md) maps repository files, command handling and recovery. [HTTP inventory](design/Routes.csv) gives source locations for the inspected route declarations.
4. [Screens](design/Screens.md) and [custom interfaces](design/Interfaces.md) cover projections, user actions, missing contracts and fallback rules.
5. [Decision index](design/Index.csv) links 518 recorded decisions to their source. [Validation](qa/Validation.md) explains the new [production test register](qa/Production.csv) and [state grid](qa/States.csv).
6. [Prototype](prototype/dist/index.html) contains the revised Harbor Lights UI. For local review, run `python -m http.server 8093 --bind 127.0.0.1 --directory prototype/dist` here and visit http://127.0.0.1:8093 in a disposable profile. Keep that origin isolated from other saves. Use Ctrl+C to stop.

## Authority and provenance

Repository constraints and accepted ADRs govern execution, authorization and data contracts. Explicit user choices and later approved UX decisions supersede earlier defaults for the same behavior. This guide specifies production translation. Proposed module names, sequencing, code examples and QA mappings are implementation guidance. Flag incompatible requirements explicitly. A demo shortcut cannot override an approved requirement.

- `reference/UX01-05` preserves the original architecture package with its own historical entry point, checksums, two visual studies, tokens, contracts, 318 decisions and 36 journeys. Use the root instructions here for current sequencing.
- UX06–08 are represented by the consolidated interaction notes and evolved build. Separate original UX06 and UX07 questionnaires were unavailable. No answers have been assigned to missing IDs.
- `reference/UX09-12` preserves 100 gameplay decisions, 100 validation decisions, original test plan, audit and outcome register. UX10 behavior survives in the revised UX12 source. Earlier screenshots and instructions are historical.
- `prototype/dist` and `prototype/tests` are copied from the private Site revision 17d8d51d5d2bbabc578ac24584a5c1145bbc0985. Keep font and icon licenses with the files. Campaign artwork and sample facts stay in fixtures. Check rights before product redistribution.

Run `python qa/verify.py` from this directory after extraction with Python 3.10+ and Node 24. It verifies the packaged snapshot and runs offline examples. Copy registers elsewhere before recording results. Re-running after editing signed-off reference files will detect drift. No repository code, credentials or live data are required to verify this package.
