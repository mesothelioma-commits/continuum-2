# Continuum 2.0 development roadmap

[Documentation](README.md) · [Ticket ledger](../registers/backlog.json)

The [server AI assessment](SERVER-AI-ASSESSMENT.md) describes six extensions. See [implementation and remaining qualification](../evidence/server-ai-build.md). Existing ticket IDs and gate status remain authoritative.

## How to execute

This is a clean implementation in a new repository. Use the working legacy installation for comparison and fallback. Build a thin playable path before expanding domains. Stage migrations on copies. No feature is implicitly retired. The legacy Economy mode (automatic quality-cutting presets) is superseded by the owner; owner-set spending limits are kept as an optional control, off by default ([ADR-0001](../decisions/ADR-0001-providers-and-spending-limits.md)).

Every phase has four implementation tickets and an evidence gate. The JSON ledger is the status authority. The Markdown plan is generated from the same initial work breakdown. Keep IDs stable. A dependency names a phase whose gate must pass before the dependent gate closes. Work on independent prototypes may overlap, especially the UX and data-model spikes. Work in ticket order inside a phase unless a recorded dependency requires otherwise.

S, M, L and XL describe relative engineering uncertainty. Split large tickets into PRs that fit one session, retaining the parent acceptance criterion. Give a calendar forecast only after the P03 and P04 vertical slices supply actual velocity. Start near 50% shared engine, 35% app, 15% integration effort. Reallocate for evidence gaps.

## Status (31 December 2026)

Copied from [the ledger](../registers/backlog.json), which decides if the two differ. A ticked box is a verified ticket.

- P00 through P07 are closed. The [read recovery work](../evidence/P08/2026-12-31-read-recovery.md) reopens P08.2 through P08.5 and the dependent P09 gate. Prior evidence and commit references describe the previous qualification. The [audit requalification](../evidence/audit-2026-12-30/qualification.md) records offline checks at baec2e1. The ledger records 69 of 95 tickets and 8 of 19 gates verified.
- **Active:** P08 to P17. See [local acceptance](../evidence/P17/P17.5.md) and [gameplay qualification](../evidence/P16/P16.5.md). P10.1 has its 5 slices built ([evidence](../evidence/P10/P10.1.md)); P10.4 has story files and backups from Home, preferences that follow the account with a look for each voice, and accounts and administration ([evidence](../evidence/P10/P10.4.md)). P10.2 has its 6 slices built: editing, other replies and branches; Character and Inventory; Phone (messages, calls, fan pages, bank) and Relationships; Journal, Map, and World with skipping ahead; Home; the library, cards in a story, how it is told, and the keyboard ([evidence](../evidence/P10/P10.2.md)). P10.1 and P10.2 remain blocked on physical input, sustained play and assistive technology. See the [observation procedures](../evidence/P10/observations.md). P10.3 has its one slice built: changes shown in words, putting facts right, and deciding what waits ([evidence](../evidence/P10/P10.3.md)). P10.4-1c adds practice, shared worlds, Home settings, trash expiry and safe start. The [P10.5 audit](../evidence/P10/P10.5.md) tracks gallery and state gaps. The recovery follow-up covers read-only drafts, pending submissions, delayed corrections and failed checks. Source tracing now checks the active branch and compares edited lines. A competing revision requires review before saving. The [next batch](../handoffs/2026-12-29-P10-checks.md) adds presence checks, correction recovery and timestamped diagnostics. The [draft and session batch](../handoffs/2026-12-29-P10-drafts.md) covers conflicting tabs, interrupted reply reads and account changes. Clean CI and the state matrix have been refreshed. The current runtime still needs its hour of sustained play. The [interface and recovery batch](../evidence/P10/P10.5.md) adds turn receipts, retries, recent administrator activity and provider options. The gate remains open. The slices are listed in [UX-INTEGRATION](UX-INTEGRATION.md).
- **Planned:** P18.

## Milestone decisions

- **P00–02, design baseline.** Capture real behavior and settle technology, hosting, privacy and migration decisions.
- **P03–05, first playable slice.** One command through storage, replay and a module using an offline model double. No real campaign depends on it.
- **P06–09, simulation alpha.** Domain parity, knowledge isolation, narration and a living world. First authorized personal pilot on a disposable copy.
- **P10–14, integrated beta candidate.** UI, group play, authoring, adapters and repeatable migration.
- **P15–18, qualification.** Parity, endurance, independent review and reversible rollout. Promotion is a separate owner decision.

## Audit ce9ebc9 (27 December 2026)

An independent audit of commit ce9ebc9 reported 16 findings and two open gameplay obligations of closed phases (G06, G07). Phase 6 expansion was paused; each finding became a regression test and was fixed at dc8fe3c ([record](../evidence/audit-ce9ebc9/README.md)). The affected tickets were reopened and re-verified with their earlier evidence kept: P03.4 (A04), P04.1 (A05, A13, A14), P04.2 (A01, A02, A08, A09), P04.3 (A10), P04.4 (A03, A04, A11, G06), the P04.5 gate (repeated), P05.2 (A01), the P05.5 gate (G07 by place 1.3.0) and P06.1 (A06, A07, A12); P06.2 was checked again unchanged. A15 and A16 are fixed in the P02 spike and remain prerequisites of P08. Phase 6 resumes at P06.3.

## Quick index

| Phase | Outcome | Needs | Lead | Size | Status |
| --- | --- | --- | --- | --- | --- |
| P00 | Freeze the reference | Start | Release | S | Done |
| P01 | Inventory behavior | P00 | QA | L | Done |
| P02 | Approve architecture | P01 | Architecture | M | Done |
| P03 | Build the foundation | P02 | Platform | M | Done |
| P04 | Create durable history | P03 | Core | XL | Done |
| P05 | Create the module system | P04 | Core | L | Done |
| P06 | Rebuild gameplay domains | P05 | Simulation | XL | Done |
| P07 | Build memory and knowledge | P05 P06 | Core | L | Done |
| P08 | Orchestrate narration | P07 | AI | XL | Active |
| P09 | Simulate a living world | P06 P07 P08 | Simulation | XL | Active |
| P10 | Deliver the flagship app | P04 P08 | Web | XL | Active |
| P11 | Support multiplayer | P09 P10 | Platform | XL | Active |
| P12 | Ship creation tools | P05 P09 P10 | Authoring | L | Active |
| P13 | Recover sessions and connect integrations | P08 P10 P11 | Adapters | L | Active |
| P14 | Keep and recover data safely | P06 P11 P12 P13 | Data | XL | Active |
| P15 | Prove functional parity | P14 | QA | XL | Active |
| P16 | Qualify gameplay | P15 | QA | XL | Active |
| P17 | Independent acceptance | P16 | Review | L | Active |
| P18 | Launch Continuum 2.0 | P17 | Release | L | Planned |

## P00 · Freeze the reference

Read [PRODUCT-REQUIREMENTS](PRODUCT-REQUIREMENTS.md), [DEPLOYMENT](DEPLOYMENT.md).

- [x] **P00.1** Create a separate v2 workspace and mount a disposable legacy checkout read-only. **Pass when** path and SHA guards reject the production directory.
- [x] **P00.2** Record supported runtimes, actual host versions and installed module versions. **Pass when** a repeatable environment manifest exists without keys.
- [x] **P00.3** Run reference tests and capture canonical public fixtures. **Pass when** failures and skips are explicit and golden files remain unedited.
- [x] **P00.4** Rehearse backup and restore on a separate volume. **Pass when** messages, assets and histories survive a restart.
- [x] **P00.5** Run the phase gate and archive evidence. **Pass when** A second operator can reproduce the reference run and restore.

**Rollback** — Discard the disposable workspace and keep v1 serving.

## P01 · Inventory behavior

Read [FEATURE-PARITY-MATRIX](FEATURE-PARITY-MATRIX.md), [TESTING-REQUIREMENTS](TESTING-REQUIREMENTS.md).

- [x] **P01.1** Triage every indexed file and user journey including undocumented commands. **Pass when** every entry has a disposition and owner.
- [x] **P01.2** Map each operation, authorization, pack and setting to a contract. **Pass when** every row has a migration or approval path.
- [x] **P01.3** Turn all historical failure cases into test obligations. **Pass when** each scenario has an owner and executable-test target.
- [x] **P01.4** Capture paired host outputs and representative saves. **Pass when** sanitized fixtures cover empty, duplicate, branched and group states.
- [x] **P01.5** Run the phase gate and archive evidence. **Pass when** No unknowns lack a decision ticket and no feature is silently removed.

**Rollback** — Restore the immutable manifest and repeat only affected captures.

## P02 · Approve architecture

Read [ARCHITECTURE](ARCHITECTURE.md), [PRODUCT-REQUIREMENTS](PRODUCT-REQUIREMENTS.md), [SECURITY-AND-PRIVACY](SECURITY-AND-PRIVACY.md).

- [x] **P02.1** Compare PostgreSQL and SQLite with identical concurrent updates and recovery. **Pass when** record lock wait, portability and operator effort.
- [x] **P02.2** Prototype the same streaming story panel in React and Svelte. **Pass when** accessibility, reconnection and maintenance comparison recorded.
- [x] **P02.3** Approve native session ownership, trust boundaries, offline behavior, reconnect and API versioning. **Pass when** the app boots and plays with no SillyTavern directory, cookie, endpoint, SDK or plugin; decision record signed off.
- [x] **P02.4** Model failures and review privacy, content, data retention and licensing. **Pass when** release-blocking uncertainties have owners.
- [x] **P02.5** Run the phase gate and archive evidence. **Pass when** Record ADRs, acceptance budgets and supported runtime pins before irreversible choices.

**Rollback** — Drop spikes and revise contracts.

## P03 · Build the foundation

Read [ARCHITECTURE](ARCHITECTURE.md), [API-SPECIFICATION](API-SPECIFICATION.md), [DEPLOYMENT](DEPLOYMENT.md).

- [x] **P03.1** Create strict TypeScript workspace, dependency boundaries and lockfile. **Pass when** clean install, type check and import lint pass.
- [x] **P03.2** Add environment validation, local Compose and isolated database. **Pass when** fresh boot and readiness check pass without AI secrets.
- [x] **P03.3** Wire request identity, authorization, telemetry and mock provider. **Pass when** two accounts cannot read each other's stories.
- [x] **P03.4** Implement a minimal story input and streamed mock response. **Pass when** browser reconnect shows the same response once.
- [x] **P03.5** Run the phase gate and archive evidence. **Pass when** CI launches from a clean checkout and exercises a complete fake turn.

**Rollback** — Return to empty scaffold without touching legacy.

## P04 · Create durable history

Read [ENTITY-IDENTITY](ENTITY-IDENTITY.md), [STATE-MANAGEMENT](STATE-MANAGEMENT.md), [DATABASE-SCHEMA](DATABASE-SCHEMA.md).

- [x] **P04.1** Implement versioned records, immutable revisions and owner constraints. **Pass when** equal text survives edit, deletion and reimport.
- [x] **P04.2** Implement expected-head checks, command receipts and transactional outbox. **Pass when** two matching requests yield one committed result.
- [x] **P04.3** Build checkpoint rebuild, fork and correction. **Pass when** cold, warm and branch replay agree at each boundary.
- [x] **P04.4** Build worker leases, cancellation and uncertain result recovery. **Pass when** crash at each boundary conserves committed events.
- [x] **P04.5** Run the phase gate and archive evidence. **Pass when** Transfer a mug, advance time, restart and recover one exact state under concurrent tabs.

**Rollback** — Disable writes and restore the paired pre-migration snapshot.

## P05 · Create the module system

Read [ENGINE-CONTRACTS](ENGINE-CONTRACTS.md), [MODULE-DEVELOPMENT-GUIDE](MODULE-DEVELOPMENT-GUIDE.md).

- [x] **P05.1** Define schemas, reducers, selectors, hooks, permissions and dependency graph. **Pass when** cycles, conflicts and undeclared writes are refused.
- [x] **P05.2** Build shared validation for preview and commit. **Pass when** stale and malformed requests mutate nothing.
- [x] **P05.3** Implement clock, item, place and actor exemplar modules. **Pass when** golden handoff and ambiguous-item controls pass.
- [x] **P05.4** Generate operation docs, fixtures and contract tests from definitions. **Pass when** CI detects drift and unknown fields.
- [x] **P05.5** Run the phase gate and archive evidence. **Pass when** Install, update, disable and roll back a dependency chain atomically.

**Rollback** — Pin previous module bundle and restore compatible history.

## P06 · Rebuild gameplay domains

Read [MODULE-DEVELOPMENT-GUIDE](MODULE-DEVELOPMENT-GUIDE.md), [WORLD-SIMULATION](WORLD-SIMULATION.md), [FEATURE-PARITY-MATRIX](FEATURE-PARITY-MATRIX.md).

- [x] **P06.1** Implement spatial, physical, inventory and clothing systems. **Pass when** location, reach, layering and containers agree.
- [x] **P06.2** Implement time, health, relationships, privacy and communication. **Pass when** private observations and scheduled consequences occur once.
- [x] **P06.3** Implement economies, business, property, equipment and vehicles. **Pass when** ledger balances and ownership invariants survive transfers.
- [x] **P06.4** Implement creator systems, media references, objectives, habits, skills, games and remaining packs. **Pass when** every operation has a test route.
- [x] **P06.5** Run the phase gate and archive evidence. **Pass when** All registered legacy operation families have differential fixtures and no unowned behavior.

**Rollback** — Disable one module at its version boundary without deleting records.

## P07 · Build memory and knowledge

Read [MEMORY-ARCHITECTURE](MEMORY-ARCHITECTURE.md), [SECURITY-AND-PRIVACY](SECURITY-AND-PRIVACY.md).

- [x] **P07.1** Implement scoped memory records and sources. **Pass when** a forgotten or corrected fact cannot silently return.
- [x] **P07.2** Build observer and audience logic and separate beliefs. **Pass when** observers, absent actors and overhearers see different facts.
- [x] **P07.3** Add lexical retrieval, optional semantic search and ranking evaluation. **Pass when** private material is excluded before ranking.
- [x] **P07.4** Add AI-assisted consolidation and branch-aware invalidation. **Pass when** summaries keep citations and revoke stale dependencies.
- [x] **P07.5** Run the phase gate and archive evidence. **Pass when** Reconstruct a six-month callback for one actor without exposing the same fact to another.

**Rollback** — Disable derived indexes and rebuild from visible sources.

## P08 · Orchestrate narration

Read [AI-ORCHESTRATION](AI-ORCHESTRATION.md), [NARRATIVE-INTELLIGENCE](NARRATIVE-INTELLIGENCE.md), [API-SPECIFICATION](API-SPECIFICATION.md).

- [x] **P08.1** Implement the provider-neutral AI gateway (OpenAI-compatible, native and local adapters), owner-set spending limits and deterministic model doubles. **Pass when** request receipts normalize stream, usage, errors and termination.
- [ ] **P08.2** Compose the role graph, intent, context and actor views. **Pass when** active instructions and newest player action survive trimming.
- [ ] **P08.3** Stage extraction, continuity review and corrections before commit. **Pass when** interrupted or stale proposals cannot replace accepted actions.
- [ ] **P08.4** Add independent background work and diagnostics. **Pass when** out-of-order results rescope or expire with no hidden writes.
- [ ] **P08.5** Run the phase gate and archive evidence. **Pass when** All 14 responsibilities have input, output, failure and evaluation cases.

**Rollback** — Pin the previous prompt graph and stop new dispatch while preserving drafts.

## P09 · Simulate a living world

Read [WORLD-SIMULATION](WORLD-SIMULATION.md), [CHARACTER-AUTONOMY](CHARACTER-AUTONOMY.md).

- [x] **P09.1** Implement six tiers and a deterministic event queue. **Pass when** promotion and demotion preserve identity and debts.
- [x] **P09.2** Implement NPC goals, schedules and independent decision proposals. **Pass when** actors can decline or initiate within knowledge and resources.
- [x] **P09.3** Implement scoped world publications, claims and historical views. **Pass when** competing campaigns agree at a fixed revision.
- [x] **P09.4** Profile population updates and time jumps. **Pass when** documented equivalent invariants survive segmented and bulk advancement.
- [ ] **P09.5** Run the phase gate and archive evidence. **Pass when** Two campaigns share a public closure while its private cause stays private.

**Rollback** — Pause world workers and replay from last consistent watermark.

## P10 · Deliver the flagship app

Read [UI-DESIGN-SYSTEM](UI-DESIGN-SYSTEM.md), [PRODUCT-REQUIREMENTS](PRODUCT-REQUIREMENTS.md), [UX-INTEGRATION](UX-INTEGRATION.md) (the owner's design, its slices under these tickets, and what the engine must gain first).

- [ ] **P10.1** Build design tokens, navigation, responsive story workspace and identity switch. **Pass when** mobile and keyboard journeys pass.
- [ ] **P10.2** Build chat (edit, alternatives, branch), character card, persona, preset, prompt inspection, character, inventory, phone, relationships, journal, map and world screens. **Pass when** every action resolves through API receipts, with undo and accessible pending states.
- [x] **P10.3** Add revision-aware preview, review, source tracing and safe recovery. **Pass when** a user can locate and correct a discrepancy without JSON.
- [x] **P10.4** Implement onboarding, preferences, owner controls, story files, backups and accessible setup. **Pass when** tutorial works without credentials and private controls stay restricted.
- [ ] **P10.5** Run the phase gate and archive evidence. **Pass when** Complete all 13 navigation areas or link their tracked dependencies: the studios for P12, Assets for P13.

**Rollback** — Keep previous UI build compatible with the API during rollback. While the new shell is being built, `?shell=classic` opens the first one on the same client and drafts.

## P11 · Support multiplayer

Read [MULTIPLAYER-SPECIFICATION](MULTIPLAYER-SPECIFICATION.md), [SECURITY-AND-PRIVACY](SECURITY-AND-PRIVACY.md).

[Party collection](../evidence/P11/P11.1.md), resolution, audience review and recipient delivery passed offline verification at 532ba19. [P11.5](../evidence/P11/P11.5.md) tracks verification. The gate retains both dependencies including the open Phase 10 gate.

- [x] **P11.1** Create party membership, GM controls, submissions and locking. **Pass when** stale submit, late join and revocation tests pass.
- [x] **P11.2** Resolve conflicting simultaneous actions on a frozen roster. **Pass when** ties and failures replay identically.
- [x] **P11.3** Produce public plus actor-specific views with authorization receipts. **Pass when** private sentinel stays out of unauthorized prompts and devices.
- [x] **P11.4** Exercise retries, alternates, interrupted streams and multiple campaigns. **Pass when** each approved perspective is delivered once.
- [ ] **P11.5** Run the phase gate and archive evidence. **Pass when** 50 simulated five-player rounds and two independent worlds have zero isolation violations.

**Rollback** — Close new submissions and resume from an approved round boundary.

## P12 · Ship creation tools

Read [CAMPAIGN-SPECIFICATION](CAMPAIGN-SPECIFICATION.md), [MODULE-DEVELOPMENT-GUIDE](MODULE-DEVELOPMENT-GUIDE.md), [UI-DESIGN-SYSTEM](UI-DESIGN-SYSTEM.md).

[World Studio](../evidence/P12/P12.1.md) and [Campaign Studio](../evidence/P12/P12.5.md) passed offline verification. The [gate](../evidence/P12/P12.5-gate.txt) still requires a nondeveloper sharing exercise. P10 remains a prerequisite for the phase gate.

- [x] **P12.1** Build World Studio for places, routes, calendars, population and shared rules. **Pass when** world template validates without a campaign.
- [x] **P12.2** Build Campaign Studio for cast, roles, objectives, secrets and consequences. **Pass when** two paths reach distinct outcomes.
  - [ ] [Start Campaign](START-CAMPAIGN.md) implemented locally. [Acceptance and remaining checks](../evidence/P12/start-campaign.md). Release verification pending.
- [x] **P12.3** Add module resolver, preview, lint, upgrade and packaging. **Pass when** broken dependency leaves the live library unchanged.
- [x] **P12.4** Build a clean import and author playtest sandbox. **Pass when** exported content installs on an empty instance without private data.
- [ ] **P12.5** Run the phase gate and archive evidence. **Pass when** A nondeveloper builds and shares a branching scenario with a vehicle and optional side objective.

**Rollback** — Return to a prior immutable bundle revision.

## P13 · Recover sessions and connect integrations

Read [API-SPECIFICATION](API-SPECIFICATION.md), [ARCHITECTURE](ARCHITECTURE.md), [SECURITY-AND-PRIVACY](SECURITY-AND-PRIVACY.md).

[Native recovery and optional integrations](../evidence/P13/P13.5.md) passed offline verification. The [gate](../evidence/P13/P13.5-gate.txt) awaits P10 and P11 closure.

- [x] **P13.1** Implement native session recovery across browser tabs and devices. **Pass when** the selected revision, permissions and pending events survive a tab or device switch.
- [x] **P13.2** Support offline reconnect, duplicate event delivery and interrupted streaming between two native clients. **Pass when** both clients agree on accepted history and stale edits are resolved explicitly.
- [x] **P13.3** Implement the picture library with its Assets screen, optional image adapters (any provider, local ComfyUI) and local voice adapters. **Pass when** consent, cancellation and missing asset cases pass.
- [x] **P13.4** Implement optional Slack or other group transport via scoped adapter. **Pass when** mocked deliveries respect audience and idempotency.
- [ ] **P13.5** Run the phase gate and archive evidence. **Pass when** A clean standalone install plays a full session with every optional integration absent (G10) and contacts no legacy build or endpoint.

**Rollback** — Disable adapters and preserve queued work for explicit reconciliation.

## P14 · Keep and recover data safely

Read [MIGRATION-STRATEGY](MIGRATION-STRATEGY.md), [DATABASE-SCHEMA](DATABASE-SCHEMA.md). Old saves are not brought in ([ADR-0007](../decisions/ADR-0007-no-old-saves.md)).

[Recovery and retention](../evidence/P14/P14.5.md) passed offline verification. The [gate](../evidence/P14/P14.5-gate.txt) awaits P11, P12 and P13 closure.

- [x] **P14.1** Make backups by the clock, daily and monthly, and let them expire as the owner decided (R01). **Pass when** daily copies last 14 days and monthly ones 6 months, each is checked, and a backup made by hand is never removed.
- [x] **P14.2** Keep story files whole as the engine grows: pictures, worlds and packages they depend on. **Pass when** a file from every released version comes back, and what is missing is named.
- [x] **P14.3** Interrupt backups, exports and restores at every step. **Pass when** nothing half done is ever listed or opened, and a retry makes nothing twice.
- [x] **P14.4** Rehearse putting a backup back, and going back to the build before. **Pass when** no rollback silently discards new play.
- [ ] **P14.5** Run the phase gate and archive evidence. **Pass when** Two independent recovery rehearsals end with the same story, state and totals.

**Rollback** — Turn scheduled backups off; those already made stay.

## P15 · Prove functional parity

Read [FEATURE-PARITY-MATRIX](FEATURE-PARITY-MATRIX.md), [TESTING-REQUIREMENTS](TESTING-REQUIREMENTS.md).

[Local parity evidence](../evidence/P15/P15.5.md) distinguishes executed controls from accepted equivalence. The phase is open. [Original pack implementation](../evidence/P15/original-packs.md) adds source and replay evidence.

- [x] **P15.1** Implement runners that compare frozen legacy observations with v2 and canonicalize the results. **Pass when** timing noise is excluded but semantic drift fails, with no running legacy host required.
- [ ] **P15.2** Port legacy test intent and all historical scenarios. **Pass when** each accepted difference has a signed decision and replacement test.
- [x] **P15.3** Exercise clients, packs, commands and every permission case. **Pass when** unverified rows block the release report.
- [x] **P15.4** Publish diff dashboard and evidence manifest. **Pass when** each result resolves to a test, build and artifact.
- [ ] **P15.5** Run the phase gate and archive evidence. **Pass when** Every required parity obligation passes or has explicit approved replacement or retirement.

**Rollback** — Reopen failing module gates and keep old baseline unchanged.

## P16 · Qualify gameplay

Read [TESTING-REQUIREMENTS](TESTING-REQUIREMENTS.md), [PERFORMANCE-REQUIREMENTS](PERFORMANCE-REQUIREMENTS.md), [NARRATIVE-INTELLIGENCE](NARRATIVE-INTELLIGENCE.md).

- [x] **P16.1** Run 100, 500 and 1,000-turn profiles and fault matrix. **Pass when** independent replay and recovery agree.
- [ ] **P16.2** Measure authorized live narration and score 100-turn windows. **Pass when** quality metrics include sample sizes and human review.
- [ ] **P16.3** Run target-machine concurrency, load, mobile and network tests. **Pass when** tail latency and memory reports include failures.
- [ ] **P16.4** Complete five-user onboarding and 20 human party rounds on an approved staging copy. **Pass when** private projections and recovery meet criteria.
- [ ] **P16.5** Run the phase gate and archive evidence. **Pass when** Attach evidence per client and device for every mandatory outcome including blocked checks.

**Rollback** — Reduce rollout scope, retain failed seeds and rerun affected profiles.

## P17 · Independent acceptance

Read [TESTING-REQUIREMENTS](TESTING-REQUIREMENTS.md), [SECURITY-AND-PRIVACY](SECURITY-AND-PRIVACY.md), [DEPLOYMENT](DEPLOYMENT.md).

- [x] **P17.1** Freeze candidate and evidence hashes. **Pass when** clean build matches tested artifact.
- [ ] **P17.2** Request independent engineering and privacy review. **Pass when** reviewer receives synthetic repros and full limitations.
- [x] **P17.3** Review migrations, restore, operations, access and release terms. **Pass when** unresolved findings have an owner and severity.
- [ ] **P17.4** Repeat failed controls and independent holdout scenarios. **Pass when** original and adjacent cases pass.
- [ ] **P17.5** Run the phase gate and archive evidence. **Pass when** No unresolved critical or high-impact defect, privacy failure or unverified mandatory check.

**Rollback** — Reject the candidate and return affected tickets to active.

## P18 · Launch Continuum 2.0

Read [DEPLOYMENT](DEPLOYMENT.md), [MIGRATION-STRATEGY](MIGRATION-STRATEGY.md).

- [ ] **P18.1** Prepare release notes, support boundaries and compatibility table. **Pass when** owners can identify breaking changes and restore paths.
- [ ] **P18.2** Obtain explicit launch approval and take final backups. **Pass when** recorded checkpoint, decision and rollback operator exist.
- [ ] **P18.3** Deploy first to a disposable canary then approved personal and trusted cohorts. **Pass when** each cohort clears health, correctness and privacy checks.
- [ ] **P18.4** Observe and reconcile post-cutover history before wider launch. **Pass when** 24-hour and seven-day reports record restart, drift and incident results.
- [ ] **P18.5** Run the phase gate and archive evidence. **Pass when** Separate owner sign-off for each rollout ring and any eventual retirement of legacy.

**Rollback** — Stop writes, archive new events, restore matching stack and route back under the runbook.

P06.1, P08.2-4 and P10.4 have a continuity maintenance pass awaiting live qualification. See [continuity recovery](../handoffs/2026-12-31-continuity-recovery.md).

The P12.2 and P12.4 extension for [narrated setup](NARRATED-CAMPAIGN-SETUP.md) is verified offline. The P12 gate remains open pending the original human checks and release evidence. See the [handoff](../handoffs/2027-01-01-narrated-campaign-setup.md).

The [checkout consolidation](../handoffs/2027-01-01-checkout-consolidation.md) brings the deployed continuity modules, campaign actions, private world recall and technical story packs into the main development tree. The existing phase gates and live verification requirements still apply.
