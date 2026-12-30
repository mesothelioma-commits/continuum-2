# Overlapping checks

Local follow-up to e20d9fd. [Turn contract](../docs/TURN-CONTRACT.md#overlapping-checks-on-a-corrected-draft) and [offline tests](../apps/server/test/turn-overlap.test.ts) cover a blocked first read, a display that must wait for clock validation, and redacted diagnostic reasons. The extraction prompt reinforces exact operation names and verbatim citations. The review prompt asks for all contradictions together.

Type checking and 166 selected tests passed with the local equipment changes. No live provider benchmark. Benefits depend on provider concurrency and the relative duration of review and tracking. A stopped turn may already have started the next required read. No change to the point at which the reply is committed.
