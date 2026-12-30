# Tracking latency, dialogue time and worn clothing

Local follow-up to 5c83c45. See [turn contract](../docs/TURN-CONTRACT.md#conversation-pacing), [narration guidance](../docs/NARRATIVE-INTELLIGENCE.md#worn-clothing), [turn tests](../apps/server/test/pacing.test.ts) and [inventory tests](../packages/intelligence/test/inventory.test.ts).

The saved optional word remainder needs no SQLite schema change. The tracker keeps item identities, grouped by holder when shorter. No provider calls or historical story corrections are needed for this change. Actual provider latency and narrative accuracy need a live check after deployment. No model, budget, or review settings were changed.
