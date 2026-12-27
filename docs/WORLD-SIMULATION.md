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
