# Wording revisions and alternate timelines

Rewrite reply uses the existing attempt lifecycle to append a generated revision at the same occurrence. It bypasses action resolution, extraction and simulation jobs. An ordinary text-note job refreshes the excerpt. The tracked revision remains valid through repeated rewrites. Alternate timeline uses the previous branch workflow.

See [turn contract](../docs/TURN-CONTRACT.md#wording-only-rewrites) and [campaign play](../docs/START-CAMPAIGN.md#rewriting-or-replaying-a-reply). Tests cover paired input, duplicate requests, corrections, tracking, undo, cancellation, backup restoration and phone-sized browser interaction in apps/server/test/branches.test.ts and apps/web/test/launch.spec.ts. All examples are synthetic. No production save or provider is needed.
