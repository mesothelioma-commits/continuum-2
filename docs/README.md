# Continuum 2.0 documentation

[Project home](../README.md) · [Install](LOCAL-SETUP.md) · [Troubleshoot](LOCAL-SETUP.md#troubleshooting) · [Contribute](../CONTRIBUTING.md)

[Server AI architecture assessment](SERVER-AI-ASSESSMENT.md) · [Implementation evidence](../evidence/server-ai-build.md)

## Play and create

| Goal | Guide |
| --- | --- |
| Take a first turn | [Practice, start a story and recover drafts](PLAY.md) |
| Choose external, hybrid or local AI | [Routing](AI-ROUTING.md) · [Host capacity and optional inference service](AI-RUNTIMES.md) · [Compare trackers](AI-TRACKER-TRIAL.md) |
| Create a campaign from a brief | [Guided creation](AI-CREATION.md) |
| Host a game | [Run a party](PLAY.md#run-a-party) · [Choose a narrator](LOCAL-SETUP.md#connect-a-narrator) |
| Investigate review flags and delays | [Story diagnostics and private reports](STORY-DIAGNOSTICS.md) |
| Launch a campaign | [Play The Clock Shop](START-CAMPAIGN.md#play-the-clock-shop) · [Campaign file format](START-CAMPAIGN.md#creating-an-edition) |
| Create a setting | [World Studio and Campaign Studio](CAMPAIGN-SPECIFICATION.md) · [Pictures and voice](OPTIONAL-INTEGRATIONS.md) |
| Customize a branch | [Story packs](STORY-PACKS.md) · [Module operations](modules/OPERATIONS.md) |

## Administer an installation

Start with [local setup and server settings](LOCAL-SETUP.md). Read [backup and recovery](RECOVERY.md) before an upgrade. Use [optional integrations](OPTIONAL-INTEGRATIONS.md) for services outside the core app. The [deployment plan](DEPLOYMENT.md) describes rollout requirements beyond the local stack.

## Understand the system

The documents below mix implemented behavior with design targets. Check the [ticket ledger](../registers/backlog.json), [standalone app decision](../decisions/ADR-0002-standalone-app.md) and [acceptance evidence](../evidence/P17/P17.5.md) before treating a requirement as available.

### Follow one turn

1. The [web client](UX-INTEGRATION.md) sends a player's action through the [API](API-SPECIFICATION.md). [Party rules](MULTIPLAYER-SPECIFICATION.md) determine who can act and see a reply.
2. [AI orchestration](AI-ORCHESTRATION.md) uses [memory and knowledge](MEMORY-ARCHITECTURE.md) to assemble context. [Narrative requirements](NARRATIVE-INTELLIGENCE.md) describe how to judge a reply.
3. The [turn contract](TURN-CONTRACT.md) and [engine rules](ENGINE-CONTRACTS.md) separate proposed changes from accepted facts. [Identity](ENTITY-IDENTITY.md) determines which people and objects they affect.
4. [State and history](STATE-MANAGEMENT.md) explain what persists. Read the [logical schema](DATABASE-SCHEMA.md) alongside the [SQLite implementation](../packages/persistence/src/index.ts).

### Explore a subsystem

- [Architecture and dependencies](ARCHITECTURE.md) · [Module development](MODULE-DEVELOPMENT-GUIDE.md) · [First cross-system scenario](../acceptance/one-turn.md)
- [World simulation](WORLD-SIMULATION.md) · [Character autonomy](CHARACTER-AUTONOMY.md)
- [Interface design system](UI-DESIGN-SYSTEM.md) · [Design archive](ux/README.md) · [Desktop reader preview](../evidence/P10/gallery/reader-new.png). The archive references a private prototype excluded from this checkout.
- [Security and privacy requirements](SECURITY-AND-PRIVACY.md) · [Testing](TESTING-REQUIREMENTS.md) · [Performance targets](PERFORMANCE-REQUIREMENTS.md)

## Check project status

- **Scope** — [Product requirements](PRODUCT-REQUIREMENTS.md), [roadmap](DEVELOPMENT-ROADMAP.md) and [migration strategy](MIGRATION-STRATEGY.md).
- **Evidence** — [Regression audit](../evidence/audit-ce9ebc9/README.md), [parity review](../evidence/P15/P15.5.md), [gameplay qualification](../evidence/P16/P16.5.md), [local acceptance](../evidence/P17/P17.5.md) and [campaign launch checks](../evidence/P12/start-campaign.md). Each record describes its own revision.
- **Inventory** — [Parity matrix](FEATURE-PARITY-MATRIX.md), [features](../registers/features.csv), [operations](../registers/operations.csv), [packs](../registers/packs.csv), [tests](../registers/tests.csv), [historical scenarios](../registers/historical-scenarios.csv) and [source index](../registers/source-index.csv).
- **History** — [Original rebuild instructions](../START-HERE.md), [campaign handoff](../handoffs/2026-12-29-start-campaign.md) and [evidence template](../templates/EVIDENCE.md). The root checksum list belongs to the original distribution.

[Narrated campaign setup](NARRATED-CAMPAIGN-SETUP.md) covers player choices, authoring, revision history and privacy.
