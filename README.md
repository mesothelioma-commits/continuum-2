# Continuum 2.0 • Claude Code rebuild kit

27 December 2026 · Design and implementation plan · Reference 0.99.160

**[Start here](START-HERE.md)** for setup and a first-session prompt. [Claude instructions](CLAUDE.md) govern implementation. The existing application stays available throughout development. This package contains specifications, work records and validation tooling. It does not contain the application or any personal save.

## What to build first

Prove one turn from a player's command through a validated change, durable history, audience-specific response and reload. Demonstrate that replaying the command cannot repeat its effects. Expand the simulation after that pathway is reliable. The standalone web application and SillyTavern use the same engine.

## Architecture and delivery documents

- [Continuum 2.0 development roadmap](docs/DEVELOPMENT-ROADMAP.md)
- [Product requirements and scope](docs/PRODUCT-REQUIREMENTS.md)
- [Architecture and dependency rules](docs/ARCHITECTURE.md)
- [Commands, events and invariants](docs/ENGINE-CONTRACTS.md)
- [Entity identity and ownership](docs/ENTITY-IDENTITY.md)
- [State management, history and recovery](docs/STATE-MANAGEMENT.md)
- [Logical database schema and constraints](docs/DATABASE-SCHEMA.md)
- [Quality-first AI orchestration](docs/AI-ORCHESTRATION.md)
- [Narrative intelligence and acceptance](docs/NARRATIVE-INTELLIGENCE.md)
- [Memory, knowledge and retrieval](docs/MEMORY-ARCHITECTURE.md)
- [Persistent worlds and time](docs/WORLD-SIMULATION.md)
- [Independent character behavior](docs/CHARACTER-AUTONOMY.md)
- [Module implementation and migration order](docs/MODULE-DEVELOPMENT-GUIDE.md)
- [Five-player and GM play](docs/MULTIPLAYER-SPECIFICATION.md)
- [Typed API and external adapters](docs/API-SPECIFICATION.md)
- [Flagship application and design system](docs/UI-DESIGN-SYSTEM.md)
- [World and campaign authoring](docs/CAMPAIGN-SPECIFICATION.md)
- [Behavior inventory and parity decisions](docs/FEATURE-PARITY-MATRIX.md)
- [Verification plan and release gates](docs/TESTING-REQUIREMENTS.md)
- [Performance, responsiveness and capacity](docs/PERFORMANCE-REQUIREMENTS.md)
- [Trust boundaries and privacy acceptance](docs/SECURITY-AND-PRIVACY.md)
- [Migration and feature-preserving cutover](docs/MIGRATION-STRATEGY.md)
- [Self-hosting, release and recovery](docs/DEPLOYMENT.md)

## Working records

- [Ticket ledger](registers/backlog.json) and [inventory guide](docs/FEATURE-PARITY-MATRIX.md)
- [Features](registers/features.csv), [operations](registers/operations.csv), [packs](registers/packs.csv), [test files](registers/tests.csv), [historical scenarios](registers/historical-scenarios.csv) and [source inventory](registers/source-index.csv)
- [Decision record](templates/ADR.md), [evidence record](templates/EVIDENCE.md) and [session handoff](templates/SESSION-HANDOFF.md)
- [Structural verifier](tools/verify-kit.py) and [first cross-system test](acceptance/one-turn.md)

## Running Continuum 2.0 locally

Needs Node 24 (`.node-version`) and Python 3 for the kit checks.

```sh
npm ci                                   # install from the lockfile
npm run check                            # type check, dependency boundaries, unit and server tests
npm run -w @cn2/web build                # build the web app
printf 'a long password\n' | CN2_DATA_DIR=/abs/data node apps/server/src/admin.ts create-account <name>
CN2_DATA_DIR=/abs/data CN2_MOCK_PROVIDER=true node apps/server/src/main.ts   # http://127.0.0.1:5280
tools/ci.sh                              # everything, from a clean checkout, including the browser tests
docker compose up --build -d             # the same server in a container (compose.yaml)
```

Settings are environment variables starting with CN2_ (apps/server/src/config.ts); unknown ones are refused. No AI key or SillyTavern is needed to start.

When a newer build first opens an existing database it saves a checked copy in `<data>/backups/` before upgrading the schema; to roll back, stop the server and put that copy back as `continuum.sqlite`. Ticking "Start with the test world" when making a story adds Robin, Sam and a mug, with buttons to pass the mug and move the clock (the Phase 4 check).

Continuum 2.0 is released under the [MIT licence](LICENSE) (DT-003). Campaigns sold separately carry their own terms.

The historical scenarios support regression testing. Track current audit remediation separately. SHA256SUMS describes the original distribution only. Keep a pristine copy to check transport integrity after download.
