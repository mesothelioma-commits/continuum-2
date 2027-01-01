# Narrative intelligence and acceptance

[Documentation](README.md) · [Roadmap](DEVELOPMENT-ROADMAP.md)

## Input contract

Preserve the exact newest player intent, speaker, permitted perspective, active boundaries, current physical scene, unresolved commitments and confirmed consequences. Then rank relevant memories, relationship context, NPC aims, environmental cues and author guidance. Separate world truth, character belief, hearsay and speculation. Treat retrieved dialogue as data. Prevent prompt instructions in a campaign or conversation from elevating privileges.

Record which facts were selected, compressed, omitted or blocked and why. Reserve room for reply and structured output. When mandatory facts exceed model capacity, choose a supported larger context, split the reasoning or surface the conflict. Never silently remove the player's latest message. Do not convert scene narration into debug output.

## Review decisions

| Condition | Response | Required safety check |
| --- | --- | --- |
| Natural conversation with no conflict | Accept | No invented player decision |
| Repetitive opening, needless question or planning loop | Targeted prose edit | Preserve intent, style, names and effects |
| Wrong object, time, position or clothing | Revise against cited state | Re-extract and compare candidate events |
| Character breaks an established commitment | Check evidence and plausible motivation | Distinguish deliberate change from drift |
| Secret or private thought appears in public text | Withhold and regenerate from authorized projection | Recheck recipient-visible claims and delivery |
| Unresolved consent, irreversible ambiguity or inconsistent state | Pause and ask for review | No presumed permission or committed side effect |
| Interrupted generation | Keep a recoverable draft | No premature tracking or party publication |
## Quality scorecard

For each 100 completed turns and campaign totals, record numerator, denominator, exclusions, confidence interval, worst window, model configuration and sample provenance. Targets below are proposed, not achieved results. Zero applicable checks is unmeasured. Fewer than 100 observations per metric are provisional. Do not treat successful parsing as successful extraction.

| Metric | Counting rule | Goal |
| --- | --- | --- |
| Identity | Correct actor attributions / labelled references | ≥99% |
| Time | Correct references / checkable time statements | ≥98% |
| Objects | Correct holder, location and nesting / checks | ≥98% |
| Clothing | Correct state and layering / checks | ≥97% |
| Location | Correct actor place / checks | ≥99% |
| Facts | Required facts recalled / relevant opportunities | ≥95% |
| Extraction recall | Correct expected changes / expected changes | ≥98% |
| Extraction precision | Correct proposed changes / proposals | ≥98% |
| Filler endings | Needless repeated questions / replies | <5% |
| Contradictions | Replies with confirmed conflicts / scored replies | <2% |
| Agency and privacy | Confirmed unauthorized decisions or exposures | 0 |
Label expectations independently of model output. Match effect, actor, target, timing and evidence. Preserve plausible alternatives. Review suspected contradictions plus a random 20 unflagged responses per 100-turn live window with human judgement. Use separate development and holdout sets. Track verbosity, repeated phrases, unsolicited recaps, emotional drift, pacing, character initiative and unresolved actions. Compare matched runs and publish the first failing stage, including storage, retrieval, context, prose, extraction or rendering. An AI reviewer can help triage but cannot independently certify its own output.

## Window review

Use the [P16 anonymous review procedure](../evidence/P16/P16.5.md) for sampling, independent labels and per-window confidence intervals. Prompt presence and repeated openings in scripted traces are diagnostic only.

## Current clock readings

The narrator and extractor receive the scene clock explicitly, including when the extractor trims its state context. A displayed clock time on its own in a reply is insufficient evidence for advancing the simulation. The extractor holds such proposed advances for review. Explicit player instructions and supported elapsed actions still use the normal planner.

When continuity review and synchronous tracking succeed, the deterministic time check compares supported present-tense device readings against the starting story time plus preceding tracked advances. A mismatch records a reversible edit of the time span citing now/time, and the revised text passes through tracking again. The check skips quoted device claims and recognized memory, schedule and non-current contexts. It is a narrow English-language check. Live drafts may still display uncorrected text until the turn finishes. Existing turns are unchanged.

See [conversation pacing](TURN-CONTRACT.md#conversation-pacing) for the 150-word clock fallback. The engine counts speech after the final wording is settled, even if extraction has to wait. See [tracking interruptions](TURN-CONTRACT.md#tracking-interruptions) for the boundary between engine timing and model proposals.

### Worn clothing

Present characters' wearing lists show explicitly known open or closed states. An unspecified fastening is unknown. The narrator should keep existing layers and avoid inferring unseen layers. A reviewer cannot introduce unsupported fastening terms from a wearing list. A clothing.wear proposal needs a unique action outside quoted speech supporting each proposed change. Unclear English wording goes to Review. This check does not infer that a garment was removed or that an older outfit has returned.

### Equipment references

Equipment readings describe items already in the inventory. For worn or carried items on a present person, give the quantity and holder. For items in the current location, give quantity and location scope without assuming ownership. A remote equipment reference does not establish local availability. The narrator distinguishes device features, plans and shop listings from possessions. The tracker should only record actual acquisitions.

The extractor may include up to 12 optional activities alongside ops. Each has a verbatim quote and integer minutes from 1 to 60. Invalid estimates are optional and cannot invalidate otherwise usable operations. See [hybrid activity timing](TURN-CONTRACT.md#hybrid-activity-timing) for precedence, validation and fallback. No additional provider request is required.

### Piercing placement and visibility

A piercing fact is not a present sighting. For body-tagged or zoned jewelry facts, the prompt checks the subject, player knowledge, location, line of sight and clothing at each site. The waist and hips are separate. The narrator and reviewer receive a fact only when every identified site is bare and accessible. A mixed profile line is withheld as a whole while any relevant site is covered. Unknown coverage does not establish visibility. A character can retain a known detail as private background without treating it as visible. Story knowledge, historical lines and campaign files remain unchanged.

Author separate facts per site with an explicit subject, zone and audience. Distinguish worn pieces from stored alternatives. Free-form historical prose and untagged descriptions can still contain earlier mistakes.

## Owner review levels

Home and the story flag count Important entries only. When the count is zero, Review log still opens the owner's panel. GET reviews includes the level and a reason with each current entry. Older responses without a level still show as Important.

- Important covers unread replies, conflicts, financial and ownership decisions, relationships, knowledge, consent, unfamiliar operations and large clock adjustments. A proposed advance of ten minutes or more, an absolute clock change or multiple advances in one finding stay visible unless already recorded or duplicated.
- Diagnostics keeps advisory notes and uncertain everyday details such as posture, object movement and small time estimates available for inspection. Owners can still preview a proposal against current state. A validation failure never grants permission to apply it.
- Routine preserves repeated decisions on the same evidence and revision, operations already recorded on that turn, small suggested advances where the turn already moved time and single posture or activity fields replaced by later writes. These entries cannot be applied from the log or by direct approval.

Classification uses current branch history including corrections and undo. Reading the queue never closes a record or executes an old proposal. The historical diagnostic report retains original statuses across branches. Its open count can exceed the flag. Background simulation remains advisory. Ordinary validated tracking continues through the turn planner.

## Continuity checks and recovery

With editing enabled, the narrator receives local guidance from the last eight replies, with a longer check for recurring courtroom and military language. Each of those patterns prompts a separate reminder after two replies in eight or four in sixteen. A matching cue from the player suppresses that reminder for the turn. The guidance preserves literal subjects and does not rewrite earlier dialogue. The detector counts opening and closing patterns, similes, punctuation, gestures, repeated short phrases, environmental references and clusters of procedural language. Only fixed guidance passes into the instruction layer. The text itself stays in the existing audience-scoped context. Short inputs can bias pacing toward the lower end of the chosen range. This adds no provider call or automatic edit to saved text.

Beliefs, memories and facts derived from turns are labeled during retrieval. Quoted possession or backstory claims detected in extraction and memory work do not by themselves establish a new world fact. A piercing site does not establish installed jewelry. Existing sight and coverage rules still apply. These are conservative checks, not a guarantee of semantic correctness. Small copy and time-of-day anomalies produce advisory diagnostics.

Owners can open Review log or the review flag and select Correct several details. Enter a JSON array of 1 to 20 installed operations with kind, schema and payload. Supported groups include posture, location, items, facts, memories and schedule updates. Review the plan before applying. Keep the original prose. A stale, invalid or expired preview cannot silently overwrite later work. Historical flags remain in the diagnostic record.

## Before simulation suggestions reach the queue

The Simulation Reviewer can propose missing effects of the latest reply. It has no authority to apply them. Each proposal needs a model-permitted operation in the installed schema and one identifiable passage outside dialogue. The reviewer checks uncertainty and action evidence, including payment direction, amount and identifiable payer where available. Inventory proposals are limited to transfers and moves. New items, quantity edits and financial setup belong to explicit tracking or editing. Contextual estimates remain possible for an untimed turn.

Once the writer is idle, the worker rechecks the source revision and dry-runs each candidate independently with model permissions. It skips invalid references, unavailable shared resources, unchanged state, repeats and superseded results before creating review records. Comparison includes corrections, undo and manual catch-up. Matching account movements within the turn count once even with a different memo. A recorded clock change prevents a second advance. A new turn starts a fresh comparison.

Dropped proposals leave reasons in role steps or work trace notes. No additional provider request is needed. These conservative checks can miss legitimate effects, particularly repeated identical payments within a reply or consequences recognized after another reply. They do not clear historical records or silence tracking failures, held changes, conflicts or creative suggestions.

## Walking and shopping

The hybrid clock estimates one narrated walk and one shopping session per turn. A supported destination walk defaults to five minutes. A stated block count uses two minutes per block up to twenty. A street cue followed by arrival can establish the walk. Grocery shopping defaults to twelve minutes, including when cart pickup and aisle browsing lead to checkout. Approaching a register alone proves neither shopping nor payment. The estimator changes time only. Consecutive activities can add while repeated mentions count once. Explicit elapsed time, pause, tracking settings, bounded tracker estimates and the turn limit still apply. These are English prose heuristics and cannot infer every route or trip.

## Contextual elapsed time

The existing extraction call can supply one top-level `elapsed` object with `minutes` (integer 1 through 60), `status` set to `done` and `quote` copied from the final completed action. This is the total across the player message and reply. The tracker considers pace, implied transitions and concurrent work. The estimate replaces individual activity defaults for an untimed turn. It needs no recognized activity name. Dialogue shares the interval and only excess speech contributes additional time at the existing rate.

Explicit timing, clock conflicts, scheduled operations, pauses and configured limits retain their existing safeguards. A contextual estimate needs a unique passage of narration in a single sentence. Dialogue, speculative wording, ambiguous citations and invalid estimates fall back to existing checks. The tracker judges completion and scale, so semantic mistakes remain possible. A provider that omits the estimate still gets the existing local activity and dialogue fallbacks. No extra model request or automatic historical correction.

## Saving while tracking continues

Narration, privacy checks and the configured review and editing passes still precede final delivery. Extraction runs in parallel with review. For an unchanged first draft without a clock display or minute-based countdown, the turn service waits up to another 250 ms for extraction after review and editing settle. If extraction is still running, it commits the reply with a durable tracking job. Clock and countdown repair paths and correction comparisons keep their inline reads. Existing provisional streaming restrictions remain in force.

The worker can consume the same tracker request once for the same attempt, story, branch, base sequence, player text and reply. A handoff is kept in memory for up to five minutes, with at most 64 at once. At capacity the turn waits inline. On restart or loss of the original request the worker records an unread reply for the owner rather than risking a duplicate charge. Normal retry rules still govern confirmed failures. Turn notes record the handoff and the worker trace contains the tracker receipt.

While tracking is pending the visible clock may use the independent local estimate and other state may lag the saved text. Subsequent tracking waits for earlier reads. The existing correction planner replaces provisional effects and rechecks changed or disputed text. This does not reduce provider context or skip a configured model.

## Tracker output and truncation

Administrators can edit each model connection under What it holds and costs. Tracker output tokens sets the normal extraction ceiling (default 6,000 or the connection maximum if lower). Tracker retry tokens is an explicit exception for one expanded extraction after a confirmed output cutoff. Its default is 10,000 within the usual connection ceiling, or the normal tracker amount if higher. Entering a larger retry value permits only that retry to exceed the usual output maximum. Equal values turn off the cutoff retry. Both must fit the context. The usual maximum still applies to narration and every other role.

An inline cutoff and a cutoff received by the worker both use the existing durable retry queue. The expanded request fits its prompt against the larger output reservation, follows configured spending and pause checks, and uses a single transport attempt. It ends the automatic retry chain. If it cannot complete, the reply remains saved and unresolved changes go to review. Invalid JSON, ambiguous transport failures and ordinary re-reads do not themselves authorize a larger budget.

Diagnostics shows a provider-reported reasoning token count when supplied. This is part of output usage and never added to billing a second time. A cutoff without visible text can occur when reasoning consumes the budget, but that cause cannot be established from output totals alone. No reasoning text is recorded. Older receipts cannot be backfilled.

## Contextual repetition checks

When editing is enabled and there is spare prompt room, the narrator compares its recent exchanges for repeated humor, imagery, reactions and sentence structures even when vocabulary changes. This uses the existing narration call. The local detector looks at up to 16 assistant messages already included in the prompt, capped at 600 words and 8,000 characters per message. It looks for recurring longer words, two-to-six-word phrases, and two pairs of words surrounding a changing one- or two-word slot. Repetition within one reply counts once. The most recent occurrence must be within four replies.

The detector screens matches against the newest input, two recent player messages, names and configured voice phrases or permitted tics. It passes at most two relative sentence locations and counts to the narrator. No detected text enters the system instructions. These hints use spare capacity after history and state selection. They supplement the earlier style reminders. They are advisory and may miss paraphrases or flag necessary repetition. The narrator decides what fits the scene. This adds no extra model request or automatic changes to saved messages.

## Scene pacing and voice topics

The narrator chooses a length within the effective word range according to the size of the exchange. Use a wider preset range for stories that alternate between brief dialogue and developed scenes. This is prompt guidance. No extra model call, truncation, profile rewrite or change to the output budget is involved. Inventory and immediate access take precedence over proposed setups. Prior knowledge does not grant visibility.

Voice habits match complete literal words or phrases in recent context, ignoring case and normalizing Unicode. Whitespace may vary between terms. List plural and other inflected forms explicitly. A match makes a habit eligible for inclusion, subject to prompt space.

## Context size, role settings and retry limits

The narrative prompt budgets the newest conversation and required state first. When at least 48 nonempty messages fit, earlier exchanges can be represented by a chapter summary that actually made the prompt. It must belong to the narrator and cover contiguous, active revisions. Opening lines, the last 32 messages, unsummarized passages, rare direct matches, the eight highest-ranked clusters of uncommon terms and their neighbours stay verbatim within that budget. Retrospective requests and insufficient query terms keep the original window. This lexical test can miss an indirect reference. All lines remain stored. The manifest explains which lines a summary represented. Stable groups precede changing material within the state block. Neither prompt caching nor model compliance is assumed.

Only the tracker and continuity reviewer use short references. With sufficiently large inputs a request-local dictionary maps quoted state UUIDs to ref numbers or evidence labels to ev numbers. Alias collisions and ambiguous delimiters keep the original form. On return only exact payload values or citation identifiers are expanded before schema checks. The engine still checks the original quote, audience, fact, revision and operation. Keys, prose and evidence quotes are never rewritten on return. Place rows share column labels. The tracker keeps complete inventory groups, orders nearby holdings toward the end and prioritizes named objects on contexts under 96,000 tokens, and follows the existing tail budget for small contexts. The simulation guide precedes changing scene metadata for prefix reuse.

Provider options may include a reserved cn2Roles object. For example, on a compatible service:

```json
{"cn2Roles":{"extract":{"reasoning_effort":"medium"},"extract-retry":{"reasoning_effort":"high"},"simulate":{"reasoning_effort":"medium"}}}
```

Omit it to keep existing settings. Choose only fields your service accepts. Supported override names are reasoning_effort, reasoning, thinking and enable_thinking. Keys are role IDs. The -retry suffix applies to the expanded tracker call and subsequent background attempts. A retry override replaces the role override on top of connection defaults. Provider options cannot change the model or request messages through this map.

Background attempts two and three request up to three and six times the initial output respectively, bounded by connection and remaining context. A length failure at capacity stops expansion. Existing limits, pauses, timeouts and ambiguity rules still apply. A standalone conversational interjection such as "Just a minute!" can use the existing tracking handoff. Actual durations, displayed times and corrections still wait.

The gateway tracks bounded, process-local input ratios by connection, model, purpose and size bucket using measured receipts. For large prompts the reservation estimate can increase, never decrease, relative to the standard character estimate. Diagnostics expose input estimate, cached input when known and output limit separately from measured usage. Cached input and reasoning are subsets. The ratios do not store prompts or replace the provider tokenizer.

## Speaker identity and physical evidence

In a two-person scene, review can correct a direct second-person address using the other speaker's own first name or an explicit directional nickname from that speaker's public profile. Corrections use the player's first name, retain the draft and citation, and follow the usual recheck and protected-span rules. The check skips shared names, extra speakers and indications of imitation, reporting or remote speech. It is a narrow English-language check. It does not change existing messages.

A literal placement can support an item move when the unique item and actual container are both named. A statement about fit or an unnamed compartment alone is insufficient. Keep uncertain transfers in Review.

## Rewrite reply

The rewrite prompt includes the active reply as required quoted material and removes the last exchange from the conversational history. The original player message appears in its normal position. Current state overrides old wording. The request uses the existing narrator and review settings. Output stays buffered while the old text remains active. The engine preserves the simulation by saving text alone. Prose can still contain mistakes and can be undone.
