# Mixed writing systems in dialogue

Local follow-up to c68be9d. The standalone word check previously ignored words containing any Latin letter, and the Han suffix check excluded dialogue. [Language review](../packages/intelligence/src/roles/prose.ts) now checks mixed tokens in narration and speech. [Prompt assembly](../packages/intelligence/src/roles/context.ts) gives a reminder when recent generated replies contain a likely insertion and space permits. It does not copy the suspect text into instructions.

With review enabled, the director requests one fresh narration before extraction. Privacy and language share this second pass. The gateway sends the second request at most once, with normal spending and cancellation checks. No earlier draft is inserted in the retry prompt. The preview pauses on a possible switch. If the replacement is unsafe, incomplete or still flagged, the first safe reply remains available for review. Spending limits pause the turn.

[Regression tests](../packages/intelligence/test/roles.test.ts) cover both orders, author cues and preview behavior. [Server coverage](../apps/server/test/countdown.test.ts) verifies the exact review quote and selection before extraction. No historical rewrite or live provider test.
