# ADR-0002 A standalone app; SillyTavern only through an optional read-only importer

27 December 2026 · Owner decision · Accepted · Amends CLAUDE.md, acceptance/one-turn.md, ARCHITECTURE, API-SPECIFICATION, PRODUCT-REQUIREMENTS, MIGRATION-STRATEGY, TESTING-REQUIREMENTS, the roadmap and ledger tickets P02.3, P10.2, P13.1, P13.2, P13.5, P14.1, P14.3, P15.1, P15.3 and P16.5. Resolves DT-001. Decision 2 narrowed by [ADR-0007](ADR-0007-no-old-saves.md): old saves are not brought in.

## Problem and constraints

The kit as issued kept SillyTavern as a supported host: an adapter that intercepts its chats, a capabilities handshake, paired-host acceptance and evidence on a real SillyTavern build. The owner no longer plays in SillyTavern; they play in the Continuum app. An outside gameplay review of their playthrough exports (27 December 2026, "Continuum 2.0 Gameplay evidence and Phase 2 decisions", supplied by the owner; private inputs not in this repository) recommended a native app as the only required client, and found that the most urgent problem is not the host: the reply checker can delete valid dialogue and judge a later moment by an earlier time, and moving the interface would leave that intact.

## Alternatives and evidence

- Keep the SillyTavern adapter as a supported host (the kit as issued): rejected. It doubles acceptance work (P13, paired-host evidence) for a host the owner does not use, and ties v2 to SillyTavern's release cycle.
- Drop SillyTavern entirely: rejected. Years of cards, personas, chats, pictures and campaigns live in its files.
- A standalone app, with an optional read-only importer: chosen. The P01 inventory (registers/host-dependencies.csv) shows every SillyTavern dependency is either behavior the app already owns natively, a one-time import, or an integration that only exists to run inside SillyTavern.

## Decision

1. **One required client.** The native web app is the only required client. v2 installs, boots and plays a full session with no SillyTavern directory, cookie, endpoint, SDK or plugin present.
2. **Import only.** SillyTavern material (character cards, personas, chats, pictures, the campaign library, world history) comes in through an optional, read-only converter that writes a versioned neutral bundle, imported into staging, validated and reconciled. No live synchronization, no writes to SillyTavern or the legacy store, no runtime dependency. A second import changes nothing.
3. **Retired integrations.** The in-SillyTavern extension (its panels, dashboard, action bar, /cn and /cnd, prompt injection, swipe interception) is not rebuilt. A SillyTavern client may be built later as an ordinary API client, by separate decision; nothing in v2 may depend on it.
4. **Native session recovery replaces the host adapter.** Two browser tabs or devices on the same story agree on the active revision, permissions and pending events, after duplicate delivery and interrupted streaming; stale edits are resolved explicitly.
5. **Unchanged.** Phase 0 and Phase 1 work, commits, evidence and ids stay. The P01.4 paired-host capture stays as a record of legacy behavior; it is no longer an acceptance requirement for v2. ADR-0001 stands: any provider's API or local service (Venice is today's connection, not a rule), and optional owner-set spending limits. The review's "Venice as the only paid provider" line was not adopted.
6. **Gameplay findings become requirements.** The review's findings (reply checker verdicts, event-time validation, explained memory selection, import identity, semantic replay diffs, per-stage latency, blind quality comparison) and its fixtures G01–G10 are tracked in registers/gameplay-tests.csv, owned by the phases that build them.

## Consequences

- P13 becomes native session recovery and optional media and group integrations. P14 becomes an optional importer. P15 compares v2 against frozen legacy observations, not a running legacy host.
- The legacy production installation (continuum-next and SillyTavern) keeps running unchanged. Moving play to v2 is a separate owner decision, which the owner has said waits until v2 is much further along. Retiring the legacy installation is a further separate decision.
- Findings 1 and 2 also describe the app the owner plays now. Fixing them in continuum-next is separate work needing its own approval.

## Verification and rollback

`python -I tools/verify-kit.py` passes; a search of the kit for paired-host and live-extension obligations finds only historical references; registers/host-dependencies.csv classifies every dependency. Rollback: revert this ADR's commit; no code depends on it yet.
