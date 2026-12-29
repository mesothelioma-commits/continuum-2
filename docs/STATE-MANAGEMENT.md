# State management, history and recovery

[Kit index](../README.md) · [Execution order](DEVELOPMENT-ROADMAP.md)

## Commit protocol

```mermaid
flowchart TD
 A[Authenticated input] --> B[Persist receipt and input revision]
 B --> C[Build immutable snapshot]
 C --> D[Interpret and plan on scratch state]
 D --> E[Generate draft and evaluate]
 E --> F{Valid and current?}
 F -->|Yes| G[Atomic event and outbox commit]
 F -->|Stale| H[Hold proposal and rescope]
 F -->|Incomplete| I[Keep prior state and offer recovery]
 G --> J[Authorized delivery and background work]
```

A durable input is not proof of a resolved outcome. For immediate explicit gameplay commands, commit the authorized action once before narration and include its receipt as already applied. For actions requiring adjudication, stage the result until resolution. Extraction may add only genuinely new effects. A generation failure must not reverse a separately confirmed payment or perform it twice.

## Transaction recipe

- Authenticate and look up the idempotency receipt under the principal and branch. Same key and same canonical body returns the prior result. A reused key with different input conflicts.
- Plan against a frozen revision outside the lock. Acquire affected world and branch rows in stable ID order, recheck membership, selection, correction fingerprint and expected heads. Revalidate or refuse stale writes.
- Append immutable events, update the head and materialized projections, record jobs, receipt and outbox delivery in one transaction. A failed compare-and-swap rolls back every write.
- Deliver after commit with a durable unique delivery ID. Consumers deduplicate. A missed event resumes from the last visible cursor. Network execution can repeat, while committed logical effects must be unique.

## Replay and workers

A snapshot identifies branch, sequence, world revision, event schema, reducer bundle and integrity digest. Rebuild from the newest verified compatible snapshot, otherwise replay earlier history. Never silently drop a failed event. Bound caches independently from history. An old fork sees the original publications and dependencies even when a later campaign corrects its timeline.

A worker claims a lease with fencing token. Track queued, running, waiting, completed, cancelled, failed and unknown outcomes independently. A later lease invalidates the earlier writer. Persist the reason for deferral. Never mark a skipped dependent task complete. Hold a dependent action behind in-flight, stale or retryable work. Terminal failures require an explicit decision to continue, review or restart. Keep terminal markers until their live relationships expire.

Editing supersedes a revision and invalidates affected summaries, proposals and notifications. Preview downstream differences first. Restore groups atomically. Never discard a refused remainder. Branch irreversible published history through a compensating event rather than rewriting another player's past.

## As built (P04)

The first slice of this design is in code. What exists, and what is still to come:

- **History.** Each story has branches. A branch's history is a numbered list of immutable events (`events`, primary key branch and seq); database triggers refuse updates and deletes. A fork records its parent and fork point; its history is the parent's events up to that point, then its own. The pure reducer (`packages/core/src/history.ts`, version 1) turns events into state: who holds what, the game clock in minutes, and the story's lines. Undo, redo (an undo of an undo) and correction are new events; nothing is rewritten.
- **Lines and revisions.** A line (occurrence) has revisions. An edit adds a revision, even with the same text, naming the revision it replaced; restoring adds another. Deleting a line is an event, so it can be undone. Imports map each source id to the line it created (`identity_map`), so a second import of the same bundle adds only new lines, and lines with equal text stay separate.
- **Other replies (P10.2-1).** Another reply is a branch from just before the turn, made current, and the same words sent as a turn there. So nothing taken from the first reply (its changes, memories, work under way) can reach the second, and the first keeps all that followed it. In a shared world such a branch is an alternate timeline, like any fork.
- **Commits.** Every change goes through one recipe (`packages/application`, `commitChange`): check the command's receipt (principal, branch and key; same body returns the first result, a different body is a conflict), check the expected head, validate the event against the branch with the reducer, then write the event, its new rows, the head, the receipt, any background jobs and the delivery notice in one SQLite transaction. A turn's reply commits the same way when it finishes.
- **Checkpoints.** Every 50 events a checkpoint of the state is stored with a SHA-256 digest of its canonical form. A rebuild starts from the newest checkpoint whose digest is right and that no later undo or correction reaches behind; otherwise it replays from the start. Checkpoints of a parent are used by its forks within the shared history.
- **Jobs.** Background work is recorded with the commit that causes it (the outbox). A worker claims a job with a lease; each claim raises the job's fence, and only the current fence can renew or finish it, so a worker that wakes up late cannot write. When a lease runs out, work that is safe to repeat goes back to the queue; anything else becomes `unknown` and waits for the owner to retry or fail it. A job's result (a derivation) is written in the same transaction that finishes it. The worker runs inside the server for now.
- **Upgrade.** Migration 4 moves schema-3 stories into this model (each saved turn becomes one event, message ids are kept, old turn receipts still answer). The server takes a checked backup (`VACUUM INTO`, then an integrity check) before migrating an existing database.

- **Modules (P05).** The world is one slice per installed module. A branch runs a bundle of module versions, which changes only through a `modules.changed` event; each event is replayed with the bundle in force at its position, and schema-4 world events are read through a legacy adapter. The reducer is version 2, so P04 checkpoints are ignored and rebuilt. World changes are batches of module operations planned at the head (`docs/ENGINE-CONTRACTS.md`, "As built (P05)"); a correction is planned against the state just before the event it replaces, with the modules then in force, and refused if later history would no longer replay. Command receipts are checked before the expected head, so a retry of a committed command gets its first result even after the head moved.
- **Gameplay modules (P06).** Places, the scene, posture, items and clothing are modules (`docs/MODULE-DEVELOPMENT-GUIDE.md`, "As built (P06.1)"), and so are time, plans, the calendar, timers, waits, weather and light, knowledge, memories, privacy, relationships, consent, texts, meters, marks, cycles, fluids, bodies, touch, arousal and substances ("As built (P06.2)"), money, jobs, prices, orders, businesses and gear ("As built (P06.3)"), people, residents, personality, goals, threads, the city, rules, skills, habits, hours, travel, encounters and the creator's media business ("As built (P06.4)"), and what time does to things held, yesterday's clothes and old threads ("As built (P06.5)"). A balance changes only through the money module's events, each with its ledger lines; other modules pay by proposing to money in the same batch. What happens because time passed (a plan coming due, a timer done, a meter drifting, a dose coming on) is a hook on the clock's event that proposes a system operation, so it is recorded once, in the same batch as the clock change, and a replay never runs it again. A module proposes operations to the modules it depends on and never writes their state: clothing takes a garment off through the item module, and a hook in the item module empties a place that is removed, and the meter module's upkeep proposes `item.changeClothes` after a night. Each rebuilt operation is checked against recordings of the legacy engine.

- **Memory (P07).** A branch's memory records are not stored: they are rebuilt from its history as it stands (`buildRecords`), so an undone or corrected event leaves no record and a fork holds only what happened in it. Each record names the event that last set it (sequence and id), its story, branch, knower, audience, how each person learned it, its validity in story time and a fingerprint of its meaning. Anything derived from records (a summary, an embedding, a cache) keeps the fingerprints it used and is checked against the records before it is read; a summary that no longer holds is revoked with everything built on it. Words a person takes out or corrects by hand leave only fingerprints in the knowledge and memory modules (1.1.0); the same words from the story model or the engine are refused. Rollback: drop the derived summaries and caches and rebuild them from the history.

- **Audit remediation (ce9ebc9, [record](../evidence/audit-ce9ebc9/README.md)).** A head names its branch as well as its sequence (`s<seq>@<branch>`): a receipt is looked up on the branch the head names, and only the current branch's current version is fresh, so a page that saw the parent can never write into a child forked at the same sequence; a bare `s<seq>` is always stale. A fork is a command like any other (receipt, expected head, creation, selection and the change notice in one transaction). Every change checks the receipt before reading anything that may have changed since (a deleted line, a moved head). A committed turn is never discarded: discarding moves only a `planned` attempt, and a delivery fault after the commit leaves it committed. A turn's receipt says whether it is running, committed or discarded (and why), and can be asked for by command id. Imports run through the same recipe, look identity up within the story, and classify each row (imported, repeated, unchanged, changed, conflicting); a changed or conflicting row refuses the batch. A creation key is bound to its request, and a story is written with its starting world in one transaction. Revisions are counted and listed per branch, and only a revision in the branch can be restored. A background note records the revision it was written from; an edit queues a note for the new revision, and older notes show as out of date.

- **Turns that change the world (P08.3).** `turn.committed` carries the operations and events its text caused, or `tracked: false` when it was not read. `event.corrected` may replace what a turn changed (with `revision`, the exact text it was read from); the turn's lines stay. A correction is planned on the state just before that event as it stands now (`before`), with every later correction, undo and edit of what came before it. A send accepts a head that is behind only by the engine's own work (events marked `work` or corrections with a `revision`), so reading a reply never makes the player's next message stale; anything a person did still does.

- **Background results (P08.4).** A `module` event written by the engine's own work carries `work`, the kind of work. It is planned at the head it is written to, by the engine's own principal and the job's key, so a piece of work commits once whatever happens to its worker. A fork gets none of its parent's unfinished work.

- **Asks and appointments (P09.2).** An ask, its answer, and what was agreed are goal records in the branch's history. Reopening the story, or a fork, keeps them as they stood; an ask that was sent is not sent again.
- **What is due (P09.1).** Work that a story time brings is in the queue module, in the branch's history like everything else: a fork keeps what was waiting at its fork point, an undone move of the clock puts back what came up in it, and a replay runs none of it again.

- **Skipping ahead (P09.4).** A `module` event with `work: 'skip'` is one step. The job's key is the person's command; each step's key adds the time it reaches, and the engine's receipt lets it commit once. The job is safe to run again, so a lease that ran out puts it back in the queue. The lease is asked for just before each step: one stopped by hand takes no further step. Unlike other work, its steps do make a player's page out of date.
- **Shared worlds (P09.3).** A world's log is outside any story's history; what a story takes from it is inside. A `module` event with `work: 'world'` and `took` (the publication's id and revision; `kept` when there was nothing to do) applies one publication; `event.undone` with `work: 'world'` takes one back. Neither makes a player's turn stale. A branch's membership holds its watermarks: what was published up to (`published_seq`), and which revision it had read at which head (`synced_seq`, `read_rev`, and `world_acks` for every point it came to, which is what a fork starts from).

Not yet built: staged adjudication, previews of downstream changes beyond one batch, dependent-job holds (later phases).
