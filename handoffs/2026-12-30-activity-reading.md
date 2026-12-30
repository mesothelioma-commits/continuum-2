# Checking an ending time against completed activity

Local follow-up to 242ed71. See [timing rules](../docs/TURN-CONTRACT.md#hybrid-activity-timing) and [synthetic tests](../apps/server/test/activity-reading.test.ts). Four cases failed before the change. The synthetic cases cover initial extraction, missing proposals, retries, incomplete activities and unsupported readings. The English wording checks are bounded. Existing reviews still require a decision. No migration or additional model call.
