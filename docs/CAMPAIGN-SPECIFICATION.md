# World and campaign authoring

[Documentation](README.md) · [Roadmap](DEVELOPMENT-ROADMAP.md)

For a playable example, [install The Clock Shop](START-CAMPAIGN.md#play-the-clock-shop). For simulation commands, use the [module reference](modules/OPERATIONS.md).

## Separation

A world defines geography, calendar, institutions, reusable inhabitants, global rules and publication policy. A campaign pins a world version and defines a starting horizon, cast access, objectives, initial state, schedules, optional packs, narrative guidance and visibility. A live save is a separate instance referencing immutable package versions. Never mutate a template during play.

**Proposed bundle** — Versioned manifest, module lock, world references, actor definitions, initial operations, objective graph, schedule, scoped lore, style, map and asset manifests, migration notes and tests. Keep source IDs stable within a namespace. Verify checksums and rights metadata. Treat imported bundles as data only. No executable scripts, infrastructure settings, provider grants or secrets.

**Authoring workflow** — Create a world, define routes and time, place actors, select systems, create initial conditions through operations, give characters independent objectives, set private/public knowledge, design hooks, simulate and export. Lint missing references, impossible travel, time contradictions, dependency cycles, contradictory permissions, orphan objectives, duplicate IDs and unsatisfied entry conditions. Warn on uncertain narrative outcomes instead of silently inventing facts.

**Example vertical slice** — Harbor View, a missing delivery van and a borrowed depot key. One player can interview a courier or follow the van's last route. Another can inspect the depot if they have permission and a key. An NPC starts a scheduled shift. Recovering the vehicle publishes only its return. A private tip remains restricted. A failed search opens an alternate lead. The reward settles once. A second campaign in the same city sees the public event. No engine rules name this scenario.

**Publishing** — Resolve all dependencies, conflicts and module options on a copy. Show what will be activated and what data must migrate. Commit the approved immutable plan atomically. Import on an empty installation, upgrade an older copy and intentionally fail a dependency. Refusal leaves the previous version playable. Retain historical module versions for replay. Public exports require a separate privacy and licensing review.

## World Studio (P12.1)

Open Library and choose World Studio. Give the world a name and at least one place. Define the starting year, days per week and month lengths. Routes have a direction and a positive travel time. Residents reference a home and can name an institution. Rules start private. The preview lists visible places and rules marked for sharing. It is an author preview only.

The tab keeps one unsaved draft per account when session storage is available. Save a copy to keep conflicting edits separately. Reviewing an earlier edition loads it into the editor, and saving makes a new edition. Campaigns will pin an exact world ID and version in P12.2. Packaging and publication review remain separate.

## Campaign Studio (P12.2 through P12.4)

In Library choose Campaign Studio, then Start in a saved world. The world version stays pinned. Choose a visible starting place, day, rights statement, roles, goals and shift hours. Replace the example scenes, choices, effects and endings. The first scene starts the path. A choice may return a named vehicle or complete the optional objective. Every scene must be reachable, loops are refused and there must be two distinct reachable endings.

The optional room editor places circular or square markers at numeric percentages. Nest one level of objects inside a room marker. The playtest includes numbered controls and a text list. Module versions lets an author choose exact pins. Preview campaign checks the graph and dependencies before the temporary sandbox opens. Restarting clears all choices and effects. Approval saves a new immutable campaign edition. Restoring a prior edition also needs preview and approval. This is an author rehearsal of the objective graph. It does not create a live save or advance an NPC simulation.

Review public export shows the complete outgoing data before download. Share only material cleared for distribution. Branches, consequences, cast goals, descriptive text and rights are public. The author secret, hidden locations, routes touching them, unshared rules, noncast residents and all save data stay out. A cast member whose home is hidden prevents export. Literal checks cannot recognize paraphrases. No external upload is made.

A continuum-2/scenario@1 file contains a world projection and scenario with exact module pins and a SHA-256 checksum of canonical payload data. Choose a new campaign or an upgrade target before selecting a package. Inspect the preview and approve. Every import makes a separately pinned world copy. No credentials or executable extensions are accepted. Legacy installations and saves remain separate.

## Live campaigns

[Guided campaign creation](AI-CREATION.md) converts an editable creative brief and structured section proposals into an author edition. It rehearses the same initialization commands as native launch. Approval remains explicit.

The branching requirements above apply to scenario@1. The [campaign@2 specification](START-CAMPAIGN.md) defines a separate open-ended simulation package with an embedded world, declarative initialization, optional scenes, approval, pinning and full playtests. Attaching an edition to an existing story does not initialize it.

## Optional interview for campaign@2

Use the [authoring and validation guide](NARRATED-CAMPAIGN-SETUP.md). The interview belongs to an immutable approved edition. Named setups belong to one owner and carry intentional changes to that baseline. A run pins its revision. Role and world are chosen on launch. The scene graph and scenario@1 remain optional, separate workflows.
