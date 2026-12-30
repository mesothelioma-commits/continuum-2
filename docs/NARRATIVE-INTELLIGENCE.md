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

The lore character allowance covers the rendered reference block, including its heading, unique notes, entry lines and line breaks. A matching entry must fit with its note. Skip entries that would overflow and continue in priority order. The total and each pack's entry limits still apply.

For initial extraction and delayed tracking, include public and narrator lines and audience-restricted lines known by the player character or someone present. Apply the same audience test to module records with knownBy, including knowledge and businesses. Keep story-wide actor and item references so a completed reply can establish an off-scene action. A reference alone does not establish that the action happened.

When continuity review and synchronous tracking succeed, the deterministic time check compares supported present-tense device readings against the starting story time plus preceding tracked advances. A mismatch records a reversible edit of the time span citing now/time, and the revised text passes through tracking again. The check skips quoted device claims and recognized memory, schedule and non-current contexts. It is a narrow English-language check. Live drafts may still display uncorrected text until the turn finishes. Existing turns are unchanged.

The clock check previews relative advances and absolute targets using the installed module. Distinct actions can consume equal durations. Competing estimates for the same passage, refused moves and batches beyond the reply limit wait for review. A change cited only in the player's words cannot locate a device reading inside the reply. Consistent and unknown claims protect their spans from automatic correction. An empty second reading after a time-only repair preserves unchanged, supported elapsed actions.

When earlier turns await tracking, the narrator receives a warning to avoid exact readings. After catch-up, a conflicting reading in an existing reply goes to Review. The worker leaves the saved words intact.
