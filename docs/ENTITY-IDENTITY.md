# Entity identity and ownership

[Kit index](../README.md) · [Execution order](DEVELOPMENT-ROADMAP.md)

## Canonical keys

Use server-issued UUIDs generated outside reducers, persisted once and never recycled. Retain each world, branch, character, vehicle, organization, location, object instance, message occurrence, alternate, revision, event, memory, agreement, media object, job, AI request, correction and submission as distinct entities. Never use text hashes, names, position, timestamps, swipes or a database row number as primary identity.

| Operation | Preserve | Create or change |
| --- | --- | --- |
| Rename | Entity ID and historical display record | New label and scoped alias |
| Edit | Occurrence ID | Immutable revision and generation invalidation |
| Regenerate | Parent input identity | Alternate ID with a new source receipt |
| Restore old text | Original occurrence | New revision even if characters match |
| Delete and retype | Tombstoned history | New occurrence and clean retry state |
| Fork | Parent references through fork sequence | Branch namespace and independent future |
| Import a copy | Source manifest and origin IDs | Scoped destination map |
| Continue story | World, actor and accepted state | Conversation ID and handoff receipt |
Assign the occurrence owner in the same transaction that creates the turn. A later read must never repair ownership as a side effect. Review entries, lost corrections and overlays store the original occurrence plus version, branch and projection revision. References to tombstones require explicit recovery. Copying a campaign across accounts remaps all private IDs atomically. Shared-world reuse requires an authorized world link.

**Transfer invariant** — A known source ID must map to its own source key and revision, in both directions. A unique but swapped ID is invalid. Files with no historical identity use a labelled legacy reconciliation path. Keep unresolved matches outside live state. Visibility and writer identity survive retirement. Retry budgets and generation receipts belong to an occurrence and its exact input, not its words.
