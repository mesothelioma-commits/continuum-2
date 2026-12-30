# Clearer narration

Local follow-up to 3a0aa46 under P08.2 and P08.3. The [narrator and editor](../packages/intelligence/src/roles/core.ts) now check whether modifiers fit the action and simplify unclear imagery. No new calls, automatic text replacements or changes to saved turns.

The [prompt regression](../packages/intelligence/test/roles.test.ts) checks both system messages, player wording, speech protection and owner style. Offline Node 24.24.0 passed 827 tests with zero failures or skips. Root TypeScript and structural checks passed against 480 reference blobs. No gate status changed. The effect on live prose remains unmeasured.
