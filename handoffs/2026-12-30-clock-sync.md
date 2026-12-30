# Clock progression during tracking interruptions

See the [turn contract](../docs/TURN-CONTRACT.md#tracking-interruptions) and [synthetic regressions](../apps/server/test/clock-sync.test.ts). No migration, history rewrite or extra provider call. Existing time corrections remain in place. Review a historical turn before explicitly requesting another read if its elapsed time was already applied by hand.

The tests cover immediate and deferred speech, independent jumps, matching and disputed readings, dismissal, retry, undo, editing, disabled tracking, pauses and limits. They use scripted models. No production data or live provider was used.
