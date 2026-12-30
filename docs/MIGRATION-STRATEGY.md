# Migration and feature-preserving cutover

[Kit index](../README.md) · [Execution order](DEVELOPMENT-ROADMAP.md)

**Old saves are not brought in** (owner, 28 December 2026, [ADR-0007](../decisions/ADR-0007-no-old-saves.md)). The operating rule and steps 6 and 7 still hold; the table and steps 1–5 are kept as a record of how it was to be done.

## Operating rule

Never run v2 schema changes in the legacy database. Freeze a copy and record its checksum, application version, schema, user counts, media and package inventory. Require an independent restore before conversion. Preserve the legacy service for rollback. No dual authoritative writes.

| Legacy input | Target and transformation | Reconciliation |
| --- | --- | --- |
| users and sessions | Account and role map, re-enrol or use approved compatible identity migration | No inherited sessions or silently broadened roles |
| connections, user_settings, calibration | Safe preferences and model capabilities, reconfigure credentials | No secret copying; daily call and cost limits carried over as owner-set spending limits (off unless they were on) |
| characters, personas | Templates, scoped actors and versioned portrayal | Check duplicates, avatars, private profiles and boundaries |
| chats, messages, metadata | Stories, occurrences, alternates, revisions, corrections | Text, order, ownership, selected version and clock |
| replay, replay_chunks | Reference evidence only, rebuild v2 projections | Cold and warm comparison |
| files, packs and shared worlds | Pinned dependencies, origins and historical publications | Claims, fork horizons and missing dependencies |
| images and media | Asset manifest with source, ownership and fingerprint | Byte-level match or visible unresolved record |
| jobs and metrics | Redacted historical evidence where useful | No automatic resubmission of old requests |
| parties | Membership, round state, approval and permitted receipts | Reauthorize ambiguous in-progress rounds |
| SillyTavern JSONL, cards, personas, pictures, library and world history | Optional read-only converter to a versioned neutral bundle, imported into staging ([ADR-0002](../decisions/ADR-0002-standalone-app.md)) | No live synchronization or writes to the source; a second import changes nothing; no silent acceptance of missing live ownership |
## Sequence

1. Discover source format. Require explicit support for .156, .157, .158, .159 and .160 samples plus older ID-less and ordinary SillyTavern files. Unknown versions stay in staging. Keep a report for every file and every owner.
2. Allocate scoped identity maps in a restartable import session. Record immutable origin relationships. Validate ID uniqueness and key-to-owner correspondence in both directions. Keep alternate versions and tombstones separate. Never merge solely by name, prompt or raw text.
3. For ID-less material use position, provenance and verified source evidence. Preview ambiguities with candidate counts. A .157 copy that already lost active operations is not automatically repairable. Prefer the intact source. Quarantine uncertainty, preserve both inputs and require a manual resolution record.
4. Resolve modules and convert canonical event units. Replay in isolation. Compare exact text, selected versions, action totals and owners, clocks, holders, knowledge, clothing, balances, objectives, claims, visibility, media and unresolved work. A correct count alone cannot certify parity.
5. Dry-run twice with the same source namespace. Validate no extra entities or deliveries. Interrupt after each batch and resume. Apply only a reviewed plan matching original source digest and target head. Fail atomically or keep staging inaccessible.
6. Reopen from disk, export, import again and continue a turn. Restore a new full backup and compare. Record approved differences. During cutover stop v1 writes, capture a final snapshot, verify delta, redirect one cohort and keep the original read-only.
7. On rollback stop v2 writes and outbound jobs. Preserve the v2-only event tail and media. Reconcile with a tested compatible translator or return new history separately for owner review. Never silently discard it. Restore v1 with its own database and prove a controlled continuation before reopening.

**Exit** — Zero unmatched active references, unexplained state differences, permission expansions, duplicate charges or live writes during rehearsal. Record explicit user decisions on genuinely unrecoverable legacy data.

## P14 native recovery

[Recover a native snapshot](RECOVERY.md) in isolation. Story files accept native versions 1 and 2. ADR-0007 excludes old saves. Rollback keeps newer play separately and requires explicit reconciliation before service resumes.
