# Tracking recovery on a fork

Local follow-up to [scene continuity](2026-12-30-scene-continuity.md). No deployment or live writes.

Resolving a never-read inherited turn on the fork now leaves the parent review open. A successful queued read also preserves the parent failure. Retry prompts for extraction, scene and relationship work specify the expected field types and bounds without copying prior model output or increasing the retry allowance. See the [offline regressions](../apps/server/test/scene-continuity.test.ts).

The approved isolated server workflow verified a manual decision to retain existing effects for an unread inherited turn. Two recent unsupported estimates were replaced by counted speech using effective history before each turn. The correction included normal time-dependent effects and the fractional word remainder. A separate suggestion about a start did not establish completion. The rehearsal rebuilt a narrator-only scene note from known positions and retained original failed jobs. Later relationship reads succeeded. No missing relationship changes were inferred.

The initial rehearsal assumed a clock advance produced only one event, then used a historical snapshot that excluded the previous correction. The final run used the full planned events and effective history. Cold replay, unchanged transcript, parent review, empty affected clock queue, expected changes to clock, meters and equipment, and database integrity passed on the disposable volume. No paid calls. The original provider output was unavailable, so the exact parsing failures and any missed subjective changes remain unknown.

Final checks passed with 845 workspace tests, 204 browser tests and six reference guard tests. Operation register, P06 gate, structural verification and whitespace checks passed. No release status changed.
