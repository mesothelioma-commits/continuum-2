# ADR-0007 Old saves are not brought in

28 December 2026 · Owner decision ("We don't need to bring in any old saves") · Accepted · Amends [ADR-0002](ADR-0002-standalone-app.md) (decision 2) and [ADR-0006](ADR-0006-interface-design.md) (C3); tickets P14.1–P14.5

## Decision

1. **No converter for old saves.** Stories, chats, swipes, shared-world histories and pictures of the old engine or of SillyTavern are not converted. Stories in 2.0 start in 2.0, or come from a file 2.0 saved.
2. **The old installation is not touched.** It keeps its stories and stays playable. Nothing here deletes, moves or retires it.
3. **Cards, personas and campaigns are not saves.** They come in with their own screens (U11, P10.2-6) and with campaign packages (P12). Reading a card file there is still allowed; this decision does not ask for it.
4. **P14 keeps its place and its IDs** and becomes the phase that proves 2.0's own data can be kept and recovered: what was left of it once the converter is gone, and the backup part of the retention decision (R01), which had no ticket.
5. **Behavior is still compared.** P15 checks 2.0 against recorded observations of the old engine. That needs its frozen test material, not anyone's saves.

## What this settles

- Gameplay test G08 (importing 1155 positions twice) is retired.
- Rows for importing chats, uploads and world history in `registers/journeys.csv`, `authorization.csv` and `host-dependencies.csv` are retired by this record; P15.5 closes them with a reference to it. Rows about exports, campaigns with the same name and deleted chats are about 2.0's own data and stay.
- The Early-T35 journey of the interface design is not applicable.
- [MIGRATION-STRATEGY](../docs/MIGRATION-STRATEGY.md) stays for its operating rule and for rolling back; its conversion table and steps 1–5 are history.

## If it is wanted later

The old data is still there, `identity_map` and the `imported` revision source stay in the database, and ADR-0002 and MIGRATION-STRATEGY say how it was to be done.
