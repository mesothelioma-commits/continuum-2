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

**What is said in public** (city 1.2.0, P10.2-4). `city.report` keeps an announcement, a report or a rumour, who says it, and what it is about. A report about an earlier one is an update, a correction, a dispute or a retraction, and joins it as one matter; nothing said before is changed. One that shuts a line or a place shuts it in `travel` or `hours`, a correction moves the time and a retraction opens it again, in the same change. The same words again are nothing new. At most 400 are kept, the oldest matters dropped whole. In a shared world reports travel like other public events, dated when they were made; one about a place that is not public stays at home.

## As built (P09.3): worlds several stories share

**What leaves a story** (`packages/modules/src/public.ts`). Everything is private unless an operation is on the list there, and then only the fields the list names, rebuilt one by one. Places count as public when they are a district or stand in one and are not still to be found; homes never do. Public: happenings, news, claims, new places in a district, their hours, closures and reopenings, businesses everyone knows, residents (not their routines or ties) and what is noticed about them, jobs going and residents taking or leaving them, prices, the calendar, and services a story runs. A closure is published without its reason, also the one on the notice. Something that happens at a place that is not public is not told at all. A story publishes only what happens after it joins, unless its owner chooses "from the start".

**The log** (`world_log`, `packages/application/src/worlds.ts`, `world-log.ts`). Each row has a revision, its story, event and part, the time it happened by that story's clock, who it is for, what it depends on, and the row it takes back or replaces. Rows are never changed: undoing or correcting an event in a story adds a row that withdraws or replaces the old one. So the world at a revision (`GET /worlds/{id}?rev=`) reads the same for every story, whenever it is asked. A story's name in the world is what its owner gives it, or none ("another story").

**Scarce things.** Rows are added at a checked revision; if another story published in between, everything is decided again. Stories that both have something to tell are taken in the order they did it. The first claim holds the thing until its story lets go. A later claim is kept as a conflict, is never given to other stories, and its owner is told once, in Review, with letting go as the proposal. Someone who tries to claim what the world already gave away is refused at once. Taking back a release after someone else claimed the thing changes nothing for them.

**Reading.** A publication reaches a story when its clock does, as an event of its own history written by the engine (`took` names the publication). In one jump of the clock, what happened on the way arrives at its end; skipping ahead goes in steps for this reason (P09.4). One that does not fit (no such place here) waits, with the reason shown to the owner, and is tried again when the story changes. A publication that is withdrawn is taken back by an undo; when the story has built on it, its owner is asked instead. What a person undoes here does not come back.

**Modes.** `shared` reads and publishes. `readonly` reads. `alternate` keeps the world as it was at one revision and publishes nothing. (Continuum Next's independent and test modes are a story in no world; its sandbox is `alternate` at a chosen revision.) A fork is always `alternate`: made at the head, at the revision read so far; made earlier, at the revision its story had read when it came to that point.

**Merging** (`GET` and `POST /stories/{id}/world/merge`). Shown first: what it would publish, what would arrive, what the story's other line published since and would withdraw, and every conflict (the same place, business, person, event or price changed on both sides; a scarce thing someone else holds). It is refused until each is settled as mine or theirs (a lost claim only as theirs), and when the story or the world has moved on since the preview.

**Stopping.** `POST /worlds/{id}/pause` stops all exchange in a world. Resuming has every shared story look again at its history since it joined. Which rows a story has published and taken is worked out from the two histories, so this repeats nothing: it is also how a world is replayed after a fault.

**Limits.** Only the account that made a world can use it, and only for stories it owns; sharing a world between accounts waits for sharing stories between accounts. A site that closes stays listed until the event that listed it is undone.

## As built (P09.4): what a jump keeps, and skipping ahead

**What a jump keeps.** However the clock is moved (one long jump, days, hours, uneven steps), these end the same: what came due, when and how it ended; money, bills, debts and interest dates; who has what, who owns it and where it was set down; goals, plans, asks and texts; people's tiers and how long they were away; the city's weeks, moves and closures; every other module's state. `packages/modules/test/segments.test.ts` checks it for what every module's examples leave behind, over twelve days, and for a full story over three months.

What may differ, all of it about when the engine looked and not about what is so:

- the queue's bookmark (`through`), and when something held too long was set down (`movedAt`);
- the order ledger lines were written in (each has its own date);
- where someone stands between their doings, and interest on a balance before a purchase inside the same long jump (docs/CHARACTER-AUTONOMY.md, "The longitudinal test");
- what arrives from other stories of the world, and what the engine does after a turn (the campaign's rules, chance meetings, cameras, the page's autopilot): these happen where the clock stops. Skipping ahead therefore stops every day.

A life of the city that nobody dated begins six weeks before the time the clock first moves from, however far it goes.

**Skipping ahead** (`packages/application/src/skip.ts`, `POST /stories/{id}/skip`). A durable job, a year at most, one at a time in a timeline. Each step is one event (`work: 'skip'`): the clock, what came due, and the engine's passes as after a turn; then the story and its world catch up. A step ends a day on, at the end of the skip, or when something published in the world happens, whichever is first, so news arrives at its own time. The next step is taken from where the clock stands, so a server that stopped goes on from there and repeats nothing. It waits for turns still to be read and for a reply being written, and ends when a person changes the story, another timeline is made the current one, or someone stops it; what it did stays. To go back to before it, fork at `before`. A page from before a skip is out of date.

**Many residents at once.** `resident.many` (owner or engine) brings up to 20,000 people in one operation, each as `resident.add` would. Costs are in docs/PERFORMANCE-REQUIREMENTS.md.

**Fan pages in a skip (P10.2-4).** With `pages`, and only for pages without an autopilot, the engine does the least at each step (`leastPlan` in `packages/modules/src/media/plan.ts`): it takes on made-to-order requests up to the autopilot's price, sends what is ready and pays what is owed. The skip says how many of each. The promise had been to film as well. That is left to the player: filming puts people in front of a camera and calls and meetups take the character somewhere, so none of it is decided for them. Sponsors are too. Since P10.2-3 a post can be set for a time (media 1.1.0) and goes up at that time inside a skip.
