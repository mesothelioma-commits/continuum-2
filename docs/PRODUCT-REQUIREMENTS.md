# Product requirements and scope

[Kit index](../README.md) · [Execution order](DEVELOPMENT-ROADMAP.md)

## Product promise

A player can close a device in the middle of a scene, resume elsewhere and encounter the same people, possessions, knowledge, obligations and consequences. Two campaigns may inhabit one world without leaking a private cause into another story. A creator can author a new setting without editing engine code.

**Product names** — Continuum 2.0 is the platform. Continuum Core is the reusable engine. Continuum Web is the flagship app. SillyTavern is not a host ([ADR-0002](../decisions/ADR-0002-standalone-app.md)), and old saves are not brought in ([ADR-0007](../decisions/ADR-0007-no-old-saves.md)). These are working names. Confirm branding before publishing.

## People and acceptance journeys

| Role | Core journey | Observable outcome |
| --- | --- | --- |
| Solo player | Resume, speak, travel, inspect and correct | Correct clock, location and items with traceable sources |
| Returning player | Continue in a new chat | Unfinished commitments, knowledge, relationships and items survive without a repeated opening |
| GM | Lock submissions, adjudicate and approve | Once-only outcomes and properly separated views |
| Participant | Make a secret action and reconnect | Only authorized recipients see the action or its evidence |
| Author | Create a location, character, quest and consequence | A second user can play without touching JSON |
| Operator | Restore a tested replica | Verified history, media, permissions and in-progress jobs |
## Decision order

Resolve tradeoffs in this order. Integrity and privacy, simulation correctness, narrative quality and immersion, character intelligence and consistency, memory and continuity, reliability and recovery, usability, responsiveness, maintainability, then operational cost. Treat privacy and preservation as release gates. Measure player quality directly instead of treating test count as a proxy.

## AI policy replacing prior plans

No Economy mode, model-call quota per exchange, mandatory local-first routing, default spend ceiling or feature suppression based on cost. Any provider's API or a local service can be connected; none is privileged ([ADR-0001](../decisions/ADR-0001-providers-and-spending-limits.md)). The owner can set spending limits (calls and cost, per day or per story), and the product must offer them. The operator chooses permitted models by capability. Background reasoning, deep retrieval, quality review and targeted revisions may run automatically when justified by the scene. Track usage. Any spending safeguard is optional, explicit, visible and disabled until chosen by an administrator. Existing Economy-mode presets are outside parity; the legacy daily call and cost limits are preserved as owner-set limits.

## Boundary

Build a clean application, storage model and host layer. Preserve behavior using tests and documented mappings. Review reusable pure algorithms individually for rights, fitness and invariants. No blanket source import. No forced public SaaS, paid subscription system, native mobile binary or infrastructure cluster in the first release. A responsive browser client is mandatory. The legacy installation keeps running unchanged until the owner chooses to move play to v2; v2 never depends on it. Mature campaign features remain optional, private and scoped to eligible participants. Ship generic examples only.
