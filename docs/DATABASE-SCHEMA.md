# Logical database schema and constraints

[Documentation](README.md) · [Roadmap](DEVELOPMENT-ROADMAP.md)

## Storage contract

PostgreSQL was the preferred multiuser candidate pending the P02 comparison; ADR-0004 (accepted) chose SQLite with one writer per server, keeping SQL in a repository layer so PostgreSQL stays possible. This is a logical design, not deployable DDL. Use UUID keys, non-null scope columns, UTC operational timestamps, separate integer game minutes and an explicit world calendar. Use exact minor currency units with currency codes and higher precision for provider receipts. Version structured payloads and validate them at both application and migration boundaries.

| Relation family | Essential columns | Constraints and common access |
| --- | --- | --- |
| accounts, users, memberships | account, user, role, scope, authorization_epoch | Unique membership per scope and user |
| sessions, connections | user, token_digest, expires_at, connection_ref, secret_ref | No raw tokens in story data |
| worlds, campaigns, branches | account, world, campaign, branch, parent, fork_seq, head, world_rev | Composite tenant FKs, immutable fork point, monotonic heads |
| entities, aliases | world, entity, kind, canonical_name, retired_seq | Search scoped aliases, allow duplicate names |
| conversations, occurrences | branch, conversation, occurrence, author, ordinal, tombstone | Unique ordinal within conversation, persistent owner |
| revisions, alternatives | occurrence, revision, parent, alternate, text_ref, selected | At most one active selection per occurrence |
| commands, receipts | principal, branch, key, body_digest, status, result_ref | Unique principal plus branch plus key |
| events | branch, seq, event, type, version, effective_minute, cause, payload | Primary branch and seq, unique event ID, indexed causes |
| snapshots, projections | branch, seq, reducer_version, digest, payload | Immutable snapshots and revision-keyed caches |
| memories, evidence, access | subject, source_revision, valid_range, scope, audience | Index by authorized subject then time, invalidate derivatives |
| publications, claims | world, revision, writer, resource, effective_time, dependencies | World sequence orders ties, unique live exclusive claim |
| party_rounds, submissions | party, round, seat, revision, input_ref, locked | Unique active seat revision, frozen roster |
| generations, deliveries | input_revision, perspective, request, finish, approval, recipient, cursor | Unique approved delivery per recipient and resolved version |
| jobs, outbox | scope, work_key, state, lease_until, fence, attempts, due | Unique logical work, indexed due and lease |
| reviews, corrections | id, occurrence, revision, source, proposal, resolution | Explicit stable ID, versioned pending state |
| assets, packages | account, object_key, digest, origin, version, permissions | No cross-account access via digest |
| imports, identity_map | import_id, source_namespace, source_id, target_id, status | Uniqueness both directions within import |
| usage, diagnostics | request, purpose, model, tokens, stage_ms, status | No message bodies in metrics, indexed retention date |
All child lookups include authorized scope through composite keys or explicit joins. Use restrictive deletion for referenced history. Account erasure must follow the approved retention plan including derivatives, exports and backup expiry. Do not model a world as a single JSON document updated by competing clients.

**Migration sequence** — Create additive tables and indexes. Backfill through a restartable journal. Count and validate references, compare canonical projections, then switch readers. Remove superseded structures only after rollback windows and approval. Run migrations twice on a fresh install, an upgraded copy and an interrupted copy. Test constraint violations, conflicting writers, backup consistency and restore before launch.

**As built (P04, schema version 4).** SQLite tables: `branches` (parent, fork point, head), `story_current`, `events` (immutable, by trigger), `occurrences` and `revisions` (composite story keys so a revision cannot cross stories; revision text is immutable and carries a SHA-256 hash), `commands` (receipts: principal, branch, key, body digest, result), `jobs` (work key, state, fence, lease, attempts), `derivations` (job results, rebuilt from history), `snapshots` (branch, seq, reducer version, digest, payload) and `identity_map` (unique in both directions within a story). The P03 `messages` and `story_heads` tables were folded into these by migration 4; `story_events` remains the delivery stream for open pages. Entities, worlds, memories and the rest of the table above arrive with their phases.

**As built (P05, schema version 5).** `previews` (token, story, branch, author, head, planned event, expiry, when used); a commit that applies a preview marks it used in the same transaction and is refused if it was already used. World state lives in history: module slices are rebuilt from events and checkpointed in `snapshots` (reducer version 2).

**As built (audit ce9ebc9, schema version 6).** Migration 6 adds `stories.create_digest` (the request a creation key was used for; empty for older stories, which keep the old behaviour), `derivations.source_revision` (the revision a note was written from, backfilled from each turn event) and an index of attempts by command. `identity_map` lookups always name the story.

**As built (P08, schema versions 7 and 8).** Migration 7 adds the AI connections, purposes, limits, pause and `model_calls` (one receipt per call: day, story, purpose, estimate and cost, no message text). Migration 8 adds `reviews` (story, branch, line and the exact revisions it is about, the finding with its proposed operations, status `open`, `applied`, `dismissed` or `settled`), `traces` (a turn's or a piece of work's account of itself, deleted after 30 days), `story_settings` (what the owner chose for a story's AI) and `attempts.message`. Both only add: a schema-6 database is copied before the upgrade, and rollback is that copy.

**As built (P09, schema version 9).** `worlds` (name, owner, revision, paused), `world_members` (one row per branch in a world: mode, the revision an alternate timeline stays at, its name in the world, watermarks, what a person settled in a merge), `world_acks` (the revision a branch had read when it came to each point of its history) and `world_log` (what was published, one revision a row; database triggers refuse changes and deletions). A fork copies its parent's membership as an alternate timeline in the transaction that makes the branch.

**As built (P10.2-1, schema version 10).** Migration 10 adds to `branches`: `name`, `archived_at` (put away) and `again` (made for another reply). Which replies belong together is not stored: it is read from where the `again` branches begin. A branch whose other reply never came stays as an empty row that no list shows. Story files carry the three as optional fields, so older files still open.

**As built (P10.2-4, schema version 11).** Migration 11 adds `player_notes`: one account's private notes on a story (id, story, account, revision, body as JSON). They stand beside the history, not in it, so they belong to every branch and undo does not touch them. The body names the memories the narrator was told, on any branch. They go with their story.

**As built (P10.2-4, schema version 12).** Migration 12 adds `player_watching`: for one account and story, what is followed in the world and which news it has seen (JSON: at most 200 followed, the last 2,000 seen). Like notes it stands beside the history, on no branch, and goes with its story. The writer's own story file carries it.

**As built (P10.2-5, schema version 13).** Migration 13 adds `stories.trashed_at` and, for each member, `story_members.pinned`, `archived_at` and `played_at` (when they last did something there; filled in from the history, for a turn from whoever wrote it, and kept by the trigger `story_played` when a branch gets a new event). No job of a story in the trash is claimed. Deleting for good removes every row of the story in one transaction, foreign keys checked at its end; `model_calls` keeps what it cost and `world_log` what it told a shared world.

**As built (P10.2-6, schema version 14).** Migration 14 adds `library` (one row for each card, persona or preset of an account: kind, newest version, put away, standard) and `library_versions` (the body of each version, which a trigger keeps from being changed). At most one preset of an account is the standard one. They belong to the account, not to a story: a story file does not carry them, a backup does. What a story took from a card is in its history, with the card's id, version and a fingerprint of each part in the module `cast`; the preset it uses is in `story_settings`, with the values it had, so a story's file is whole without the library.

**As built (P10.4-1, schema version 15).** Migration 15 adds `preferences`: one row for each account that chose something (`rev`, `body` as JSON, when), gone with the account. Only what was chosen is in it; what is missing is the standard. No story, file or backup of a story holds it; a backup of the database does.

## Schema 16 | Party collection

Migration 16 adds parties (one live collection per story, unique round ID), party_commands (per-story, per-account command key, request digest, action and resulting revision) and party_locks (immutable snapshots by story and increasing lock generation). The transaction uses BEGIN IMMEDIATE to read permissions, compare revisions, update the collection and write the receipt and optional lock. The tables cascade on permanent story deletion. Trash hides the party. Submitted actions and GM notes are in the database and its backups. Story file exports exclude these tables. This migration leaves existing stories and roles untouched.

## Schema 17 | Approved party delivery

Migration 17 adds a round lookup on party_commands and three tables scoped by story and immutable lock generation. party_resolutions stores adjudication and the resulting story head. party_versions stores one immutable version per audience and attempt. party_delivery has a unique key across story, generation, account and seat with an index for authorized cursor reads. The public GM row uses an empty seat key. Update triggers protect recorded rows. Permanent story deletion cascades. Old schema 16 collections default to round one and simultaneous wait-for-everyone play. A backup contains restricted drafts and receipts. Ordinary story exports omit them.

The schema-3 upgrade regression checks each migration through 23, the existing transcript and receipts, and the absence of party membership and deliveries for the original story.

## Schema 18 | World Studio

Migration 18 creates world_templates. The primary key combines account, template UUID and positive version. Each JSON body is a complete edition. Updates are prohibited. Deleting the owning account cascades to its editions. A world template has no story, party or campaign foreign key.

## Schema 19 | Campaign Studio

campaign_editions stores a private JSON scenario and approval receipt under account, UUID and version. A composite foreign key pins an edition of world_templates owned by the same account. Updates are forbidden. Approved imports append the public world copy and scenario in one transaction. A new edition can restore earlier content. No live story tables participate.

## Schema 20 | Pictures and group delivery

picture_jobs binds request IDs, provenance, captions, version families, labels and status to owner, story and branch. picture_data stores validated PNG bytes as base64, keyed by story and SHA-256. Removing a link prunes bytes only when no ready picture in the story still needs them. group_dispatch records a published receipt ID, account, story, destination fingerprint and delivery status. All three cascade on story deletion. Startup changes interrupted jobs and sends to unknown. The model ledger separately reconciles open reservations. No endpoint tokens enter these tables.

**Schema 21 (P14)** story_packages pins at most one campaign edition per story. A composite foreign key selects the owner, campaign and edition. Updates are prohibited. Story deletion cascades. Import writes the new edition and pin in the same transaction as the story and private assets.

**Schema 22 (P16)** adds nullable traces.entry_runs. Original JSON rows are unchanged. For manifests of 500 or more entries, consecutive equal sections, statuses and explanations are stored once with ordered ids and token counts. The trace reader reconstructs every entry. Replacing a long trace with a short one clears the column. The same transaction, expiry, membership checks and story deletion apply. Roll back to a checked pre-upgrade snapshot in isolation, preserving subsequent play separately.

## Migration 23

simulation_editions stores the immutable normalized account edition and checksum. simulation_runs associates a story with its edition, time zone, initialization boundary, playtest flags, narration guidance and branch script. simulation_worlds binds a shared world to a template fingerprint. Existing stories have no implicit campaign. State lives in ordinary story event history.

## Migration 24

campaign_setups keys immutable revisions by owner, setup id and revision. Each row references the approved simulation_editions owner, campaign and version. The row stores name, validated draft JSON and the reviewed prologue. setup_plays attaches each launched story to one revision. Cascades remove links when a story is purged. Existing editions and story event logs are unchanged. Queries filter by session owner, campaign and version and exclude trashed stories from resume links.
