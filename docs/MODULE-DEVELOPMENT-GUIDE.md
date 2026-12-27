# Module implementation and migration order

[Kit index](../README.md) · [Execution order](DEVELOPMENT-ROADMAP.md)

## Contract

Register a unique module ID, semantic version, compatible engine range, required and optional dependencies, conflicts, state schema, settings, commands, projections, migrations, hooks, permissions, model-visible field subset and test fixtures. Resolve the full graph before activation. Content packs are data. Only reviewed engine packages can execute code. Keep the op compatibility map separate from canonical v2 commands.

| Wave and module | Responsibilities | Minimum positive and negative proof |
| --- | --- | --- |
| A · Time | Calendar, time advancement, appointments and deadlines | Due at boundary, unrelated return remains pending |
| A · Geography | Cities, districts, buildings, interiors and routes | Connected walk, no passage through blocked door |
| A · Characters | Identity, names, attributes and roles | Rename preserves references, ambiguity refused |
| A · Spatial | Position, visibility, occupancy, reach and contact | Nearby handoff, no pickup through wall |
| A · Inventory | Instances, stacks, lending, nesting and clothing | Transfer keeps owner, reject cycle and impossible layer |
| B · Personality | Disposition, traits, motivation and emotion | Mood changes without rewriting base identity |
| B · Relationships | Agreements, boundaries and interpersonal history | Explicit agreement and withdrawal, no inferred permission |
| B · Physiology | Physical conditions, needs and bodily continuity | Consequences persist, planned activity changes nothing |
| B · Health | Injuries, treatment records and recovery | Due fictional recovery, no unsupported diagnosis |
| B · Environment | Climate, weather, season and lighting | Local variation, hidden observer remains unseen |
| B · Knowledge | Beliefs, memories and evidence | Overhearing in range, no private leakage |
| C · Economy | Accounts, debts, taxonomies and transactions | Exact balances, reject duplicate settlement |
| C · Property | Ownership, tenancy, customization and access | Tenant access, unavailable space refused |
| C · Vehicles | Fuel, location, travel, ownership and parts | Travel consumes fuel once, unavailable vehicle refused |
| C · Communication | Calls, messages, contacts and platforms | Correct recipient and timing, no repeated delivery |
| C · Society | Factions, organizations, reputation and networks | Public consequence, private cause withheld |
| D · Autonomy | Goals, plans, routines and off-screen decisions | Independent initiative, no double booking |
| D · Narrative | Context, perspectives, extraction and corrections | Facts retained after edit, stale proposal refused |
| D · Objectives | Missions, choice, failure and progression | Alternative resolution, no duplicate reward |
| D · Multiplayer | Seats, submissions, conflict resolution and delivery | One round result, private projection isolated |
| D · Media | Assets, visual references, creator platforms and publications | Exact asset match, missing association explicit |
Migrate skills, gear, substances, hobbies, games, services, creator analytics, production, sponsorship, fan activity, plans and domain-specific rules using the operations and pack registers. Do not collapse detailed existing mechanics into generic prose without a parity decision.

**Recipe** — Start with a fixture and failing test. Define named operations and units. Implement pure validation and reduction. Add safe projection, authorization and generated reference. Add migration and rollback. Prove refusal immutability, replay, branch isolation, duplicate handling, old export compatibility and UI discoverability. Publish compatibility metadata.

**Example transaction** — A returns B's borrowed key. Inventory validates current holder and proximity. Relationships resolves only the linked agreement. Access recalculates and knowledge records only witnesses. If the key has already moved, refuse the complete operation and leave the agreement open.
