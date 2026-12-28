# Persistent worlds and time

[Kit index](../README.md) · [Execution order](DEVELOPMENT-ROADMAP.md)

## Clock and schedule

Each world has a calendar, time-zone rules and a monotonic publication sequence. Each campaign owns a branch clock and a shared-world policy. Distinguish actual elapsed time, narrative time and recorded order. Never advance a story merely because a real device slept. Offer paused, explicit skip and opt-in real-time progression. Record all resolved times and inputs for replay.

Use an indexed due queue. Order by game instant, domain priority and stable sequence. Every task has a durable occurrence key, preconditions, expiry, audience and terminal reason. Process due effects once, including those exactly on an endpoint. Detect cycles. Checkpoint long skips and resume without repeating effects. Resolve ambiguous local times using an explicit calendar rule.

## Simulation relevance

| Tier | Processing | Example transition |
| --- | --- | --- |
| Active | Full spatial, dialogue and physical simulation | Actor enters the scene |
| Important | Detailed routine, memories and independent reasoning | Close contact becomes relevant |
| Recurring | Individual commitments and meaningful periodic events | Regular contact schedules a meeting |
| Background | Simplified schedule and event-driven checks | Known shop employee is off duty |
| Population | Aggregate demographic and economic movement | Cohort member becomes individually identified |
| Dormant | Preserved personal state and outstanding deadlines | Archived character receives a relevant event |
Tiers control relevance and responsiveness. No tier may erase a named person's assets, obligations, privacy or appointments. Promote before direct interaction. Reconcile aggregate representation once. Keep deterministic reactivation checkpoints. AI may evaluate meaningful off-screen choices at any appropriate tier.

## Shared publication protocol

Private branch state stays local by default. Publish allowlisted facts with writer ID, world revision, origin branch, effective time, audience, dependencies and previous version. Writer names are display data. Reserve contested resources at a checked world head. Two claims cannot both succeed. Resolve simultaneous publication by revision, preserving causality. Record conflicts explicitly. Use correction events for withdrawals and never rewrite an old fork using a later dependency.

A campaign behind world time sees only facts appropriate to its selected horizon. Require a merge preview for divergent ownership, death, permanent closures or double-booked resources. Reject an automatic merge with unresolved conflicts. An unrelated world receives no publication.

**Demonstration** — A workshop closes in one campaign. An authorized second campaign sees the closure after its effective time and can reroute. The private reason is absent from public output. A fork before closure remains open. An unrelated city is unchanged. Reopening the workshop is a new publication.

## As built (P09.1)

**The queue** (`packages/modules/src/queue.ts`). Things due are taken by story instant, then by what they concern (calendar, place, work, money, person, message, other), then by when they were asked for. Something exactly at the end of a move of the clock is due. A key comes up once for good, also after the clock was set back. Something can wait for other keys to be done, lapse, come round again, and be for certain readers only; whatever ends is kept as done, refused, expired, cancelled or stopped, with why. What comes up during a long move takes its place among what was already waiting. One move takes at most 500 at a time, twice; the queue then says how far it got (`through`) and carries on at the next move or with `queue.run`, repeating nothing. Something that causes itself eight times at one instant is stopped. Story times have no time zone (a naive calendar), so no local time is ever ambiguous or skipped; time moves only by a command, never because a device slept.

**Tiers** (`packages/modules/src/tier.ts`). Active: in the scene, and the player's character. Important: the story's people elsewhere. Recurring: residents tied to them, or met or introduced in the last 14 days. Background: every other resident (not stored). Population: the crowd, a count and a seed. Dormant: put away by hand or the world. Up at once; down an hour after they stopped qualifying, dated from that moment. Dormant people wake when they enter the scene, someone texts them, a debt or something in the queue of theirs comes due, or by hand; how long they were away is kept. A resident who walks into the scene is linked to that person for good. The module writes only its own notes, so no tier can change what anyone has, owes, knows or has promised.

**The city's life** (`packages/modules/src/city.ts`, 1.1.0). Week by week from a fixed Monday, what happens is a function of the world's name, the week and the person or place, by name: every story of a world sees the same city, however its clock moved. Short renovations shut places through hours 1.1.0. A closure says only what a notice on the door would; a private reason is a fact some people know.
