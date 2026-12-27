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
