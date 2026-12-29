# Continuum 2.0 implementation rules

Build a new standalone roleplay engine and web application in this repository. The native web app is the only required client; it does not run in SillyTavern ([ADR-0002](decisions/ADR-0002-standalone-app.md)) and brings in no old saves ([ADR-0007](decisions/ADR-0007-no-old-saves.md)). Study the pinned legacy implementation for observable behavior and compatibility. Keep its production installation operational. Never silently remove capabilities or carry unresolved defects into the new design.

## Before changing code

- Read the [roadmap](docs/DEVELOPMENT-ROADMAP.md), [architecture](docs/ARCHITECTURE.md), [requirements](docs/PRODUCT-REQUIREMENTS.md) and the current ticket's phase specifications. Check repository status and existing decisions. Preserve unrelated work.
- Use [the ledger](registers/backlog.json) for status. Keep its parent IDs. Record smaller tasks in the issue tracker or evidence notes. Store accepted decisions in decisions/, evidence in evidence/ and handoffs in handoffs/. Create these as needed.
- Treat proposed infrastructure as provisional until P02. Escalate decisions that change scope, data ownership, paid providers, deployment exposure or compatibility. Keep working on independent items when blocked.

## Invariants

1. The engine validates commands and owns canonical facts. Narration and AI extraction propose changes. Every writer uses the same authorization, revision, deduplication and transaction rules. A retry cannot repeat a committed consequence.
2. Scope data by world, branch, campaign and audience. Apply knowledge and privacy checks before model input, output delivery, caching and export. Test omission and denial paths. Keep campaign content out of the universal engine.
3. Support any provider's API (OpenAI-compatible or native) and local services through adapters; no provider is built in or privileged (see [ADR-0001](decisions/ADR-0001-providers-and-spending-limits.md)). Prioritize correctness, continuity and narrative quality. No economy preset, mandatory call quota, spend-based downgrade or automatic omission to save money. Provide owner-set spending limits (calls and cost, per day or per story): off by default, visible when on, and they pause or ask rather than silently weaken output. Keep timeouts, cancellation, provider limits, progress detection and diagnostics. Preserve gameplay money and property mechanics.
4. Run synthetic offline tests by default. Tests on the owner's real data run only on a copy on the server, through `tools/real_copy_run.sh` (a fresh checked backup first, a separate copy, a throwaway container with no network that mounts only the copy); the owner approved this on 27 December 2026. Live provider usage, real data import, publishing, pushing and deployment require corresponding owner authorization. Keep secrets and personal material out of fixtures, logs and commits.
5. Preserve backward access and recovery. Use disposable migration inputs, deterministic comparisons and rehearsed rollback. Never mutate the live legacy store.
6. A checker or repair may change a reply's words only on a contradicted verdict that cites the fact, its time, audience and source revision, and the exact span; consistent or unknown verdicts never edit. Validate each moment of a reply against the time it happens. Keep the original text and a reversible diff, and never let explanatory text trigger a change ([ADR-0002](decisions/ADR-0002-standalone-app.md), registers/gameplay-tests.csv).

## Closing work

Set status to planned, active, blocked, verified-offline or verified-live. For blocked work list exact blockers. For verified work list readable relative evidence paths and the tested implementation commit hash, then record verification in a follow-up ledger change. Offline results cannot close an acceptance criterion requiring a live observation. A gate requires all four tickets and its dependencies. Reopen affected gates when code or evidence changes.

Run targeted checks, the relevant regression suite and the structural verifier. Report executed, failed and skipped checks separately. Update affected parity rows and write a dated handoff. Never claim a release from a green structural check.
