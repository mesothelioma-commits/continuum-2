# Narration cutoffs

Local follow-up to 3a0aa46 for P08.2. Isolated server copy diagnostics found repeated length stops at the same output count. The checked backup remains on the server. The disposable diagnostic returned aggregate receipt statistics only.

[Prompt assembly](../packages/intelligence/src/roles/context.ts) keeps the existing minimum reservation, then allows up to four tokens per target word after priority context fits. The additional allowance can reduce the space for older history and increase estimated spending reservations. Configured limits still apply. [Draft handling](../packages/intelligence/src/roles/director.ts) distinguishes length stops from stream interruptions. No automatic retry or acceptance.

[Offline regression cases](../packages/intelligence/test/roles.test.ts) cover long history, output limits, recent dialogue, unchanged word targets, accurate manifests and exact draft retention. No live provider request or deployment. Check the frequency of length stops after a future release.
