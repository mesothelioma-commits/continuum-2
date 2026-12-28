# P06 follow-ups

Legacy behaviour found while rebuilding a domain that belongs to a module built earlier, or to a later ticket. Each
must be owned (built, or recorded as dropped with a reason) before the P06.5 gate.

| Legacy behaviour | Legacy source | Owner | Status |
| --- | --- | --- | --- |
| Something carried in the hands for 12 story hours is set down where the person is | src/state/ops.js settleHands | item | open |
| Cups, food and the like are put down within 30 minutes (phones, bags and keys stay) | src/state/ops.js setDownHeld | item | open |
| A thread nobody touched in 30 story days is dropped (missions and goals stay) | src/state/ops.js settleHands | objectives (P06.4) | open |
| After a night or most of a day, yesterday's clothes go back to the person's bedroom (jewelry and glasses stay); only with upkeep set | src/state/body.js offscreenUpkeep | body / clothing | open |
