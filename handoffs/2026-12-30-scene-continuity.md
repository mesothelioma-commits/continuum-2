# Scene continuity and clock review

Local changes based on 73ac25f. No deployment, live corrections or provider requests.

1. Movement clears stale descriptions, stationary poses and previous room summaries. Character views and narration agree about posture. An unresolved furniture reference can be reviewed separately from a valid pose. Explicit two-person moves have a narrowly scoped fallback.
2. Check a current device reading at the elapsed beat. Count independently supported matching activity estimates once. Protect against repeating a matching manual advance before the next turn.
3. The relationship example now uses valid JSON. Diagnostics distinguish malformed responses from invalid fields without recording response content.

See the [turn contract](../docs/TURN-CONTRACT.md#movement-and-posture), [regression tests](../apps/server/test/scene-continuity.test.ts) and deliberate differences in [spatial](../parity/spatial.json) and [character](../parity/characters.json) scenarios. Original legacy outcomes were retained. The initial type error and spatial expectation mismatch were resolved before the final run.

The full offline check passed all 843 tests, including type and dependency checks in the same run. Both browser projects passed all 204 tests on port 5290. Six Python reference guard tests passed. The operation register and P06 gate reported zero problems. The structural verifier matched 480 reference blobs. No release status changed.

The approved server copy workflow ran the changed scene and application sources in an isolated container. An owner command cleared obsolete descriptions and replaced invalid poses using only supported evidence. Display, prompt, transcript preservation, clock, unrelated modules, duplicate command handling, stale head rejection, cold replay, undo and SQLite integrity passed. The disposable work volume was removed. The checked backup remains server-side. Historical extraction failures and unsupported elapsed estimates were left for review. A later repair requires fresh evidence at the current branch head.
