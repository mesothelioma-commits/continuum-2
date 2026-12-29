# 01 · Repository integration and work order

Reviewed the published [continuum-2 snapshot](https://github.com/mesothelioma-commits/continuum-2/tree/70832003e5d103fd2212f0c64beea567ecb238cd) at 70832003e5d103fd2212f0c64beea567ecb238cd. This was a documentation, ledger and manifest comparison. Recheck HEAD before planning. At this snapshot P07 tickets read verified-offline, P08 and P10 read planned. P10 depends on P04 and P08. No ticket status is changed here.

Read CLAUDE.md, registers/backlog.json, relevant decisions/, docs/DEVELOPMENT-ROADMAP.md, PRODUCT-REQUIREMENTS.md, ARCHITECTURE.md, API-SPECIFICATION.md, UI-DESIGN-SYSTEM.md, TESTING-REQUIREMENTS.md, SECURITY-AND-PRIVACY.md and PERFORMANCE-REQUIREMENTS.md under docs/. Follow the live API and schemas over proposed route tables. Inspect apps/web/src and packages under the current checkout before naming new files. Do not assume the apps/web package export exists. A lookup of apps/web/src/index.ts at the snapshot returned 404.

## Constraints to preserve

- ADR-0002 establishes a standalone app with optional read-only SillyTavern import. Keep the existing production installation intact. No second host runtime. Preserve behavior through parity cases.
- Respect ADR-0004 SQLite writer ownership and ADR-0005 React with a framework-independent protocol client. apps/web owns presentation. Reuse @cn2/contracts, client receipts and project schemas. No direct authoritative writes, private engine imports or parallel gameplay store in the UI.
- ADR-0001 supersedes legacy provider preferences. Respect authorized capabilities, no privileged provider, automatic spend ceilings or economy preset. Owner limits off until selected. Keep usage visible to authorized roles. Rendering, simulated previews and default fallbacks require no generation. Ask explicitly for asset generation. Never show fictional funds as model costs.
- Preserve model-quality, memory, authority, correction and historical revision rules. Reading, hovering or viewing a diagnostic must never mutate the simulation. No credentials, raw hidden records or arbitrary package execution in presentation.
- Do not use this packet to skip parity, live tests, private-data review, operator restore or owner release approval. Future commercial distribution is an architectural consideration only.

## Work sequence

| Sequence and parent | Delivery and dependencies | Exit evidence |
|---|---|---|
| Prepare before production UI | Compare actual capabilities against the ten-screen map. Define typed authorized view, intent, receipt, component registration, semantic tokens and protected shell boundaries. Capture any accepted API amendments through the repo decision process. | One typed example of the same item in the standard list, a photo region and accessible list. All resolve to the same entity and permission result. No new authoritative state. |
| P10.1 after P04 and P08 | Start with tokens, accessible primitives, gallery, account switch, shell, responsive Story and draft recovery. Use fixtures for unavailable contracts. | Keyboard and phone resume journeys, no cross-account flash, six theme captures and contrast evidence. |
| P10.2 | Complete Story actions, presets, character cards, personas, authorized context and all player destinations. Reuse the component registry. Include a minimal static photo adapter early to expose assumptions. | Receipt and recovery per action. Standard, accessible, apartment, photographic inventory and broken-package exercises. Add minimal text early where feasible. Track remaining framework proofs separately if necessary. |
| P10.3 | Fact provenance, review, revision preview, alternatives, branches and recovery. | Find, preview, apply and audit a correction without JSON. A second tab changing the head invalidates preview. |
| P10.4 | Tutorial, identity, appearance, notification master switch, privacy, owner setup and controls. | No keys needed to try tutorial. Demonstrate no private data or commercial call in mock mode. |
| P10.5 | Preserve the ledger's 13-destination accounting. Link tracked studio dependencies to P12 per the gate. Identify an owner/ticket for any missing Administration work. | All parent tickets and dependencies checked. Do not mark a destination complete for a link or placeholder. |
| P11 after P09/P10 | Party overlay, readiness, privacy, GM preview, interruption, reconnect and authorization. | Existing 50-round, two-world isolation gate plus UX tests. |
| P12 after P05/P09/P10 | World and Campaign Studio, package resolver, validation and sandbox. Propose Interface Studio as tracked additional scope, retaining existing parent IDs. | Author creates and exports a branching example. Clean import, failed update and private-data exclusion demonstrated. |
| Subsequent approved work | Complete Interface Studio, full photo tooling, custom Phone, fantasy, finance and fold examples. Plan panoramas, SDK review and distribution separately. | All ten interface fixtures and accessibility fallback before declaring framework complete. Original roadmap acceptance gates still apply. |

## API integration checks

The snapshot documents protocol 2.1 at /api/v2. Negotiate capabilities. A 426 requires compatible client reload with safe draft preservation. Bind every mutation to its authorized story, branch-specific expectedHead such as s32@main and stable commandId. Use the actual server format. Never derive authority from display names.

1. Read GET /stories/{id}/view. Persist anchor using stable line identity, revision and intra-passage position. Treat changed stream events as invalidations. Refresh authorized view on gaps. Reject late results for a previous account, audience, branch or request generation.
2. Preserve pending payload and ID through network uncertainty. Query GET /stories/{id}/turns/{commandId} for turn reconciliation. A never-received result permits recovery of text. Reuse identical ID and payload for legitimate retries. Duplicate receipts refresh the view. Distinguish 409 busy from mismatched ID reuse. For 412 re-read and compare. For 422 show field problems and permitted candidates. Preserve user input.
3. For supported corrections use POST /stories/{id}/commands/preview with expectedHead and ops. Show effects and scope. Apply via /commands/apply with the returned single-use token under the actual contract. Snapshot lifetime is ten minutes. Stale or expired previews require a new preview and confirmation. A refusal leaves the old facts intact.
4. Preserve /lines/{line}/revisions, restore, delete, /undo and /forks semantics. A fork leaves parent intact. Never retry committed effects to repair incomplete narration. For missing operations open scoped contract dependencies. No local success simulation outside explicit fixtures.

## Working agreement

Follow project tooling and lockfile. The snapshot root declares Node >=24.11.0 <25 and npm 11.21.3. In the authorized checkout run targeted tests first, then npm run check (includes module generation, inspect its diff), npm run build --workspace @cn2/web, npm run test:e2e --workspace @cn2/web with configured browsers and the repository structural verifier per current instructions. Preserve failures and skipped cases. These are future engineering checks.

Record evidence under evidence/, implementation SHA then follow-up ledger verification, affected parity rows and dated handoffs under handoffs/. Keep parent IDs. Reopen affected gates on implementation or evidence changes. Claude implements, independent design review compares rendered work to approvals, owner decides release.
