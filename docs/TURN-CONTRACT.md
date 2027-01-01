# One turn: staged contract, identities, import boundary and trace

[Documentation](README.md) · [Roadmap](DEVELOPMENT-ROADMAP.md) · Proposed in P02 ([ADR-0002](../decisions/ADR-0002-standalone-app.md)); proven by the spike in spikes/turn; pinned at the P02 gate

## Identities

Every id is random and never derived from text. Text hashes are stored beside ids for import matching only.

| Id | Names | Changes when |
| --- | --- | --- |
| conversationId | one story chat | never |
| branchId | one line of history in a conversation | a fork |
| messageId | one place in a branch (a player line or a reply) | never; edits and alternatives are revisions of it |
| revisionId | one text of one message: generated, edited, repaired or imported | each new text; the previous one is kept |
| attemptId | one generation attempt, committed or discarded | each send or other reply (as built, P10.2-1: an other reply runs on a branch of its own; nothing continues a reply) |
| operationId | one state change | never; a retry reuses it |
| commandId | one request from a client | never; a retry sends the same one and gets the same receipt |

The branch head is the latest committed revision. Every write names the head it expects. A write against an older head is refused with the current head (412), never applied.

## The staged turn

1. **Accept.** The client sends `{commandId, branchId, expectedHead, text}`. A known commandId returns its receipt and does nothing else.
2. **Attempt.** An attempt is recorded with its base head. Streaming text is shown as provisional; nothing irreversible happens while it streams.
3. **Stage.** The reply is read as ordered beats. Each beat carries its proposed operations and the claims its words make. The clock is resolved first: beat *i* happens at the start time plus every advance before it, so an event due at 10:00 is due from the beat that reaches 10:00. A plan, promise or hypothetical is not a time jump.
4. **Check.** Each claim is judged against the facts at its own beat's time, for its audience. A verdict is `consistent`, `unknown` or `contradicted`. Only `contradicted` may propose an edit, and only with a citation (the fact or invariant, its time, its audience and source revision) and the exact span. A consistent or unknown verdict that carries an edit is refused. Explanatory text never triggers a change. A character may lie, guess or speak of the past: a spoken claim is not a canonical fact, and a past time named as past is not checked as current.
5. **Commit.** One transaction writes the selected revision (the original stays, any repair is a reversible diff), the operations, the events they consume and the new head, only if the head is still the attempt's base. Otherwise the attempt is discarded as stale.
6. **After.** Background work goes through an outbox keyed by attempt. Each job checks the head when it runs, and a job from a discarded or superseded attempt does nothing.

**Recovery.** An attempt is `planned`, `generated`, `committed` or `discarded`. On restart a committed attempt is never redone; a generated one is checked and committed or discarded; a planned one is retried with the same attemptId and operationIds. A retried command after a crash returns the receipt of the one commit.

**As built (audit ce9ebc9).** The expected head is `s<seq>@<branch>`, so a send names its branch as well (A01). Discarding is allowed only for an attempt that has not committed: an error raised after the commit (delivering it to pages, a checkpoint) never discards it (A03). A retried command answers with the attempt's status (`running`, `committed`, `discarded` and why); an interrupted turn is never silently restarted under the same command id, and the app gives the player their text back (A04). In the P02 spike, an edit's inverse diffs undo in reverse order, and an edit needs a non-empty audience and a citation that resolves to a current fact with the cited value, visible to that audience and the reader (A15, A16); P08 carries both tests into the production checker.

**As built (P08.3).** The staged turn above is `runAttempt` (`packages/application/src/turns.ts`), tested end to end on a real database with scripted models (`apps/server/test/director.test.ts`, which names the historical scenario each case stands for). To regenerate a reply, undo its turn and send again: the first reply stays in history. A stopped turn keeps its draft, and `keep` makes it the reply while the story is still where the turn began.

**Undo.** Undoing a commit restores the previous head: the state and the selected text together.

## Import boundary

Not built: old saves are not brought in ([ADR-0007](../decisions/ADR-0007-no-old-saves.md)). Stories saved by 2.0 come back as described in [API-SPECIFICATION](API-SPECIFICATION.md), "Story files". The rules below hold for any importer made later.

The importer reads SillyTavern files and legacy saves read-only and writes a versioned neutral bundle: conversations, branches, messages with every revision and its source lineage (file, position, legacy id if any, text hash), operations with their legacy turn keys, assets with fingerprints. Matching never uses position or text alone. An uncertain match is quarantined for review. Importing the same bundle twice changes nothing.

## Trace

Each turn records, by attemptId: queue wait, retrieval, prompt assembly, first token, last token, staging, each check (claim, verdict, citation), each repair or veto, commit, and each background job's start, end and outcome. Context selection records each fact id included or left out, with the reason. Times are per stage, never summed across attempts.

## P15.2 ordered extraction

If an earlier active reply still needs tracking, save the new reply and its first extraction job together. A deferred reply has used zero attempts. The oldest outstanding reply runs first. An exhausted occurrence waits for a person without holding later work unless a manual retry is pending. A replacement gets its own three tries. The queue is checked in the foreground and again by each worker.

Before accepting a late result or recording a failure, compare the active player and reply revisions and the prior tracking revision. A superseded result cannot produce a retry, Review entry or correction. A matching result can survive unrelated changes in line position. Deleting a line hides it. Undo remains the way to take back its effects.

A partially refused re-read preserves the original changes. New valid operations wait together in Review, excluding operations already applied by that turn. An unchanged retry cannot create another identical finding. A complete empty operations array explicitly clears previous tracking. A truncated or malformed answer cannot. Deferred reads respect conflicting claims.

## Tracking evidence, December 2026

The tracker checks the citation in context before accepting money, handoffs or elapsed time. Uncertain evidence goes to Review. Payments and time proposals use validated payloads and overlapping source spans to distinguish a duplicate from another action. Repeated text with ambiguous offsets is held.

Inline and queued reads preview relative and absolute clock changes with model permissions. The reply limit applies to the sum. A current display correction requires unambiguous positions and records the source revision, audience, beat and contradicted time. An unchanged wait lost after a display-only edit remains with a review notice. Conflicting re-reads require a decision. Delayed tracking flags stale display text without editing committed prose.

## Scheduled countdowns

A minutes-remaining claim can be corrected against a uniquely matched upcoming plan in the audience's schedule lines. The matcher considers regular English singular and plural forms together. If the two forms identify different plans, neither deadline is assumed. Explicit references and short spoken readings after a clock check use story-local time at the cited span, including only validated earlier clock beats. Held advances contribute zero. The correction stores the schedule citation, time, audience, branch revision and reversible span. Ambiguous matches and rescheduled plans are left alone. A delayed read raises a conflict instead of rewriting a saved line.

A single clear completed activity with an explicit minute duration may supply a missing advance on a successful read, including one that extracted other changes. The citation must be unique and orderable among those changes. A clock or schedule proposal, even one held for review, prevents this fallback. It uses the same model permissions, pause and per-reply limit as other changes. This does not assign arbitrary minutes for gestures, conversation or real time between requests. Model-proposed time slips are filtered, including old time slips during narration composition. Existing history and review decisions remain intact.

Narration guidance asks for explicit elapsed transitions and consistent language. With review enabled, an isolated short run of Han characters joined to a Latin word outside direct speech can raise a suggestion. Recent player input and style guidance containing Han suppress this heuristic. A generated insertion alone does not turn off the check. It never rewrites the text or requests another generation.

### Conversation pacing

When tracking is enabled and the story uses Clock 2.0.0, each 150 spoken words advances the clock one minute at the end of the exchange, before due work. Count the player's message and final reply once. Count only paired double quotes, including curly quotes and guillemets on one line. A contraction or hyphenated word counts once. Quoted writing can resemble speech. Unquoted dialogue is not counted.

The optional speechCarry value (0 to 149) on turn.committed and event.corrected holds leftover words for that branch. Old turns need no migration or backfill. An explicit clock set resets the fraction. Pauses and disputed displays suppress dialogue timing. An unsupported activity estimate alone preserves independent speech. Timed activity shares the longer interval with speech. Count dialogue on both sides of a separate transition when the combined advance fits the limit. The normal model planner and advance limit apply. Undo follows the effective history. A delayed read uses the same staging path. Editing an earlier turn does not reschedule later committed events.

Tracking sends large item lists grouped by holder when that reduces size. Each row retains the item ID, name, quantity and remaining attributes. The current clock follows the state instead of changing the prompt prefix. Identical replacement text does not require another pass. A changed reply still goes through extraction and review again.

### Overlapping checks on a corrected draft

When the first review or style edit changes wording and the draft contains no clock reading or minute reference, the first extraction cannot affect that edit. Start the required checks on the revised text as soon as review and style finish. Consume both passes in draft order and compare their evidence before committing. Time-sensitive corrections and later passes still wait for their preceding extraction. The same review, retry, cancellation and spending controls apply. Calls may overlap, so summing their durations overstates elapsed time.

When all proposed operations are unusable, retain only fixed diagnostic categories for unsupported operations and missing source quotes. The failed read remains eligible for normal tracking recovery. No raw proposal or unmatched quote is needed in the failure trace.

### Independent elapsed time

A held advance citing an earlier display does not block a separate, uniquely cited completed duration later in the reply. Only one validated clock advance can qualify, and its minutes must match the explicit duration. Competing durations, ambiguous citations, rejected operations, pauses and limits retain their safeguards. The display stays in Review unless a single held advance matches both the minute earned through completed dialogue before that display and the displayed time. A display cannot supply elapsed time. Automatic display and countdown edits wait when the baseline is disputed. The same checks apply during delayed tracking. Display checks and countdowns include only completed quotations before the check.

### Tracking interruptions

On a failed or deferred extraction, the saved turn may contain engine timing and a fractional word count even with tracked set to false. Use only final text, never failed model proposals. One unambiguous completed duration can pass the normal evidence, planning and limit checks. Other changes and due work wait for successful tracking. Timing alone does not mark the turn read. A retry stages from before the exchange and replaces its effects in place. If a retry disputes the provisional clock, preserve it and ask for review. Dismissing the unread review keeps recorded time. No background job retimes old saves.

### Hybrid activity timing

With tracking enabled and Clock 2.0.0 running, the existing extraction request can estimate completed tasks. The estimate is advisory. The engine matches it to a unique verbatim passage in the player's message or final narration and checks an activity-specific range. Explicit clock operations, disputed timing, and scheduled catch-up take precedence. A clock display alone supplies no duration. Pauses and the story advance limit still apply.

Common English actions have whole-minute defaults even when the tracker fails. Examples include making coffee or tea (4), getting dressed (3), taking a shower (10), cleaning a room (12) and cooking a meal (15). A cited estimate can shorten or lengthen these within bounds. Less predictable work such as assembling furniture needs a supported estimate. A brief gesture, spoken plan or unrecognized action has no default. The rules are conservative English heuristics and can miss unusual phrasing. They do not infer travel from a destination.

Distinct sequential tasks add. Overlap cues such as "while" and "meanwhile" share the longer interval. Count each activity category once per exchange to avoid charging for an echo of the player's action. The exchange's dialogue shares the task interval at 150 words per minute. Only excess words contribute to the prior dialogue remainder. Clock checks and countdowns use work completed before that point in the text. A single ordinary clock command represents the estimated work, with the same validation, replay and undo as other advances. A delayed successful read can replace a default with a better estimate at the original turn. No historical backfill.

A single completed interval described as spending, burning, killing, passing or wasting a stated number of minutes can establish elapsed time. The subject and duration must be explicit. Uncertain statements, quoted speech, multiple minute amounts in the same cited sentence and mismatched proposals remain subject to validation.

A single standalone current phone, watch, display or clock reading after recognized activities can refine their total within the combined activity bounds and story limit. Concurrent bounds overlap just like the estimates. The reading cannot create a new interval or imply a change of day. A held advance must agree with the same reading and interval. Multiple clock proposals, an implausible jump, a stated duration for the activity or an unresolved conflict still prevent automatic reconciliation. Entering a shower needs a follow-up completion cue such as getting out or drying off.

When the tracker estimates a single completed task using a held clock advance, an independent activity estimate can confirm it. Both durations must agree and the unique citation must cover the same action. A bare gesture or a disputed duration stays unresolved. Review checks for an identical standalone clock advance after the reply and before the next turn to prevent counting a manual correction twice. Undo reopens the decision.

### Movement and posture

Leaving a room ends activity and posture descriptions tied to that room. On a room change only standing and walking can carry over as poses. The scene follows the player's move without carrying bystanders and drops a previous room's summary unless a replacement was supplied. A single tracked move can cover both people when the player's whole action explicitly moves the pair to that destination, only those two are present and there are no competing movement proposals.

When an unknown seat prevents recording a valid pose, the tracker retries the pose without the seat through the same permissions and validation. The unresolved seat stays in review. A full or misplaced seat still blocks the combined proposal. Character views and narration use the structured pose when it contradicts descriptive text. Matching descriptions keep their own timestamp.

## Review after wording changes

When both extractions contain exactly one posture.set or exactly one item.move with the same payload and nested, uniquely located quotations in the same source, the final extraction proceeds through normal validation. A different payload or ambiguous evidence retains the prior guard. See NARRATIVE-INTELLIGENCE.md for owner review levels and the distinction between historical flags and pending decisions.

## Continuity of changing state

During tracking, a room transition clears stale free-text posture using the installed person command. The resulting event belongs to that turn and follows its undo and correction. A proposed move to a worn slot needs evidence of dressing. The extractor should place an actor in a room before a dependent exchange and keep furniture in posture fields.

Count dialogue on both sides of separate minute transitions, carrying the remainder at 150 words per minute. Speech concurrent with an activity contributes only time beyond its duration. Respect pauses and owner limits. Reject backwards movement in the director preview. An open background time estimate overtaken by sufficient subsequent progress or an explicit clock reset is retained as routine history, without replay. No retroactive retiming or prose edits.

## Saved replies, rereads and the clock (31 December 2026)

A saved reply and a tracker result have separate lifetimes. An interrupted or inconclusive read does not regenerate narration. A plain empty ops list, a false no-change flag, a malformed optional interval, contradictory timing and an unsupported elapsed-only answer cannot retract previous effects. An explicit true no-change declaration can remove a wait after its support is gone. A validated elapsed-only answer is an action. A partial replacement keeps the earlier set and sends unresolved evidence to Review. Count each previous operation once when comparing unchanged source text. Repeating just a clock change cannot undo a handoff. A manual reread with a single validated interval can update that interval subject to the same replay checks. A later call or other recorded time dependency can block a replacement even when the resulting module data passes schema checks.

The two clock previews in a correction cycle are diagnostic. Never add them. Compare the action in the previous draft with the ordered final candidates. A unique completed interval can survive an unrelated edit if its span maps across the edits, the final sentence proves it and the normal authority checks still pass. A surviving number alone cannot resolve competing estimates. A display repair spends no time. Apply the combined advance limit after staging, including schedule catch-up. Count eligible dialogue once on final text. Unread turns may keep independently validated timing while waiting for a tracker decision.

The worker checks the branch, occurrence, paired player and reply revisions, prior correction and intervening history before accepting late work. It validates the replacement against the later history, commits against the checked head and settles only its own branch's holds. Sibling reviews never suppress a read. Intentional inherited unresolved reviews remain visible on the source lineage. An expired handoff or uncertain dispatch needs an explicit recovery decision.

## Completed trips and checkout timing

For a tracked response with a running clock, a single successful travel.go for the player can supply the missing interval from travel.went. Explicit time changes, disputed timing, active journeys and ambiguous trip sequences suppress that fallback. Use the recorded route minutes only within the turn allowance. Conversation can overlap the trip. A trip without a duration supplies no estimate. Direct world commands and authored campaign steps keep their own time semantics.

A completed checkout with retail evidence can support a short interval. A single current display can constrain it, including a dashboard in 12-hour notation. The activity must independently support the interval. A clock reading alone never authorizes an advance. Payment amount and destination require separate evidence.

## Wording-only rewrites

POST /api/v2/stories/{id}/lines/{occ}/rewrite accepts the command ID and expected head. The current writer must have turn access. Only the last generated reply with its paired player message is eligible. Fixed campaign lines and practice scripts are excluded. Wait for tracking to settle first. The normal attempt lock, stop, receipt, budget, privacy and stale-write checks apply.

The director receives the original player message, the quoted reply, the current world including corrections, and the original start time. It writes replacement prose with review enabled according to the story settings. No campaign action is planned, no tracker is called and no simulation operations are committed. Success records a generated revision with the prior revision as parent, refreshes the text note and publishes a changed event. The previous reply remains visible until the transaction commits. A stopped or conflicting draft leaves history untouched.

The optional rewriteFrom field on revision.added identifies the prior revision. The read queue follows wording-only ancestry for the same player message. A normal edit still needs its own read. Undo restores the earlier text. Use Alternate timeline for a different outcome or an earlier turn. That forks before the turn, leaving later corrections on the original branch.
