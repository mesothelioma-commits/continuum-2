# ADR-0001 Any AI provider, and owner-set spending limits

27 December 2026 · Owner decision · Accepted · Amends the kit's CLAUDE.md invariant 3, PRODUCT-REQUIREMENTS, AI-ORCHESTRATION, ARCHITECTURE, MIGRATION-STRATEGY and roadmap tickets P08.1 and P13.3 as issued.

## Problem and constraints

The kit as issued made VeniceAI the only approved paid provider, and read the owner's rejection of a quality-cutting "Economy" mode as the retirement of all spend restrictions. The owner corrected both when reviewing the kit.

Affected tickets: P02.3 (trust boundary and host matrix), P08.1 (AI gateway), P13.3 (image adapters), P14 (migration of connection settings), P15 (parity of the legacy daily limits).

## Alternatives and evidence

- Venice only, no limits (the kit as issued): rejected by the owner.
- A preset "Economy" mode that lowers quality to save money: rejected by the owner; it limits the engine.
- Provider-neutral gateway, with optional limits the owner sets: chosen.

## Decision

1. **Providers.** The AI gateway talks to any provider's API (an OpenAI-compatible adapter first, native adapters as needed) and to local services (for example koboldcpp, Ollama, ComfyUI). No provider, model name or price is built into the engine; each connection is configured by the operator, and its capabilities are discovered or recorded before a role uses it. Venice is the connection in use today, not a rule.
2. **Spending limits.** The owner can set limits on model calls and cost, per day and per story. They are off by default and visible when on. Near a limit, optional background work (fan comments, profiles, news) waits and the owner is told; the story reply and tracking are never silently weakened, shortened or skipped to save money. Reaching a hard limit asks the owner instead of degrading output. The legacy settings `dailyBackgroundCalls` and `dailyBackgroundCents` migrate to these limits with the same values (off if they were 0).
3. **Not kept.** No Economy preset, per-turn call quota, forced cheaper pipeline or automatic omission of context to save money.

Rollback trigger: none expected; the owner may revise this at any time. Revisit at P08 when the gateway is built.
