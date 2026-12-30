# Independent elapsed time

Local change following e20d9fd. See [turn contract](../docs/TURN-CONTRACT.md#independent-elapsed-time). Two [synthetic regression cases](../apps/server/test/countdown.test.ts) froze the clock before this change and now pass on initial extraction and delayed retry. A disputed elapsed activity still blocks a conflicting sequence. Historical replies are not rewritten.
