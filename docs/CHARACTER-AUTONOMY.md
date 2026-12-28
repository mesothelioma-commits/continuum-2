# Independent character behavior

[Kit index](../README.md) · [Execution order](DEVELOPMENT-ROADMAP.md)

## Decision model

Maintain authored identity, personality, values, relationships, resources, commitments, routines, current needs, beliefs and private goals as separate inputs. Track stable traits independently from transient mood. A character may refuse a request, misunderstand evidence, pursue a goal, change an opinion, initiate contact or leave. Never decide an unchosen player action.

1. Gather authorized observations only. Select due obligations and candidate goals. Reject infeasible actions before prioritization.
2. Weigh urgency, personality fit, relationship context, risk, available time and competing goals. Include waiting, rescheduling and declining. AI can propose alternatives and dialogue at meaningful decisions.
3. Validate route, access, schedule, money, possession and permissions. Reserve necessary resources against a snapshot revision. Store chosen outcome and short evidence codes, never hidden reasoning.
4. Emit scheduled effects and observable consequences. Deliver private thoughts only through authorized viewpoints. Apply personality development gradually with a source and reversible review.

## Required activity coverage

Attendance, work, appointments, friendships, dating, personal pursuits, changes in occupation, relocation, purchases, selling, independent communication, remembered encounters, changing opinions and reputation. Characters may have goals that conflict with the player. The platform must not optimize every character toward pleasing the player.

**Longitudinal test** — An NPC plans to collect keys, accepts an earlier shift, cannot be at two places, suggests an alternative and later follows through. Compare a second run with no access to the keys. Advance a week in one skip and in daily segments. Require equivalent reservations, agreed deadlines, money and final ownership. Permit explicitly documented aggregate differences. Reopen before the meeting and ensure the NPC does not send the same message twice.

## As built (P09.2)

`packages/modules/src/goal.ts` (1.1.0) and `planning.ts`; tests in `packages/modules/test/autonomy.test.ts`. No model is needed for any of it.

- **Who acts.** People other than the player's character, on goals the world or a hand marked `auto`, while they are not with the player; people put away (dormant) do nothing until something concerns them. Four times a story day each looks back over the last six hours, or the part of it since they left the scene or since the goal was set.
- **Feasible first.** The hour (their appointments, time away, habits with hours, a resident's routine, sleep), the place's hours and closures, travel, money in one of their own accounts as it stood then, things they have, things to fetch that they can get at, and facts they know. Then by priority, deadline and title; the goal itself before its alternatives. What cannot be done waits with one short reason, said once, and never repeats what the person does not know.
- **Others are asked, never assumed.** Someone the engine plays answers after an hour (in the morning if that is at night) from their own calendar and feelings: yes; no, because they would rather not (trust, affection or respect at -20 or lower); or no with the first time that suits them, which holds at once if it suits the asker. They do not say what they are busy with. At most three rounds, not twice in a day.
- **The player** is asked by a text when they are apart (the same words never twice) and by the scene when they are together. Only the player answers: by hand, or in the story when the player's own message says it (the tracker sends anything else to Review). No answer by the time asked about is no answer, not a yes.
- **One place at a time.** Two appointments of one person that clash: the less important one that may be moved is moved, and the others in it are asked for the new time. An agreed meeting with the player brings the person to the place when its time comes; if the player does not come, they waited.
- **The NPC Director** (a model role) may propose what someone did and that they ask someone; the module checks both. It can never answer for anyone.

**The longitudinal test** passes in one skip of a week, in days, in six-hour steps and in steps of 95 minutes with the same goals and history, time away, asks and answers, texts, money, ledger and holders of things. Documented differences between long and short moves: where someone stands between their doings (they are walked to a meeting with the player only when the clock stops during it), interest worked out on a balance before a purchase inside the same long move, and the order of record keeping (ids, the queue's own notes).

Not built: changes of occupation, relocation of the cast, dating, selling and reputation as goals of their own; they are the story's or a hand's to record with the modules that hold them. The city's own residents move and pair up in the city's life (P09.1).
