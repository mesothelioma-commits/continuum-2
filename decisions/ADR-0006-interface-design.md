# ADR-0006 The interface: the owner's design, on this engine's rules

28 December 2026 · The owner approved the design and asked for it to be built into the roadmap · Accepted for its architecture and requirements; the three open points (C1, C3, C4) decided by the owner the same day · for P10 · Builds on [ADR-0003](ADR-0003-sessions-trust-and-api.md), [ADR-0005](ADR-0005-web-client.md)

## Problem

The interface was designed outside this repository (UX phases 1–13, [docs/ux](../docs/ux/README.md)) against commit c47f89c. Some of it assumes things the engine does not do, and a few of its rules differ from this repository's.

## Decision

1. **The design is the specification for P10's screens.** Its ticket mapping (P10.1–P10.5, UI-EXT-01) goes under the existing tickets; no ticket ID, order or gate changes. The slices and the gaps are in [UX-INTEGRATION](../docs/UX-INTEGRATION.md).
2. **This repository's rules win** on execution, authorization and data. Later approved UX decisions replace earlier ones; the package says which.
3. **A screen shows only what the server sent for it.** Filtering what a person may know happens in the application layer, never in the browser. A screen whose data is not filtered yet is not shipped.
4. **Drafts and sent turns are kept per account, story, branch and place they were typed.** This narrows ADR-0003 point 5 ("per story").
5. **Two shells, one client.** Until the new shell has everything the first one has, `?shell=classic` opens the first one. Both use the same protocol client and the same stored drafts.
6. **Interface packages stay declarative.** The registration vocabulary in the design is an example, not an API.

## Where the design and the engine differ

| | The design | The engine | What is built |
| --- | --- | --- | --- |
| C1 | A player's action is saved, then the narration; a stopped reply is resumed | A turn is saved whole or not at all (TURN-CONTRACT 2 and 5); a stopped turn can be kept as it is or sent again | The engine's rule. Labels: Draft, Sent, Writing, Saved. After Stop: "Keep what was written" or the text back in the box. *Decided:* a stopped reply is not continued; there is no Continue |
| C2 | An item changes hands only when the other person agrees | A change by hand is a correction and takes effect at once | Two different actions: *Ask in the story* prepares a draft; *Correct* changes the record, with preview and undo |
| C3 | Import, export, backup and restore on Home in P10 | Import of old saves is P14; backups are made by the server at upgrades | *Decided: now.* A story as a file and back as a new story, and Back up now for the installation, are built ([evidence](../evidence/P10/P10.4.md)). Old saves are not brought in ([ADR-0007](ADR-0007-no-old-saves.md)) |
| C4 | Assets and picture jobs in P10.2 | No pictures at all; picture providers are P13.3 | *Decided:* everything about pictures is P13.3, the library too. Until then the app has no Assets |
| C5 | Private notes never reach the narrator | `notes` are continuity notes the narrator is given | Shown as "Notes for the narrator". Private notes are new (U08) |
| C6 | Speaks of player, persona and audience as separate from the account | One account plays one character; seats come in P11 | Scope is account, story, branch. P11 adds the seat |
| C7 | Usage and cost visible to authorized roles | Any member of a story reads its calls | The screen shows cost to the owner; the route is reviewed in P10.4 |

## Alternatives

Changing the engine to save the player's half of a turn first would let a turn half happen, which the staged turn exists to prevent. Building screens on unfiltered data and hiding things in the browser would put secrets in the page.

## Verification and rollback

Each slice records its journeys under `evidence/P10/`. To go back, open the classic shell (no data changes), or serve the previous web build: the protocol only grows.
