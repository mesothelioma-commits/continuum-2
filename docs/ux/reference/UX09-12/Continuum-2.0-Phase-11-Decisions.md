# Continuum 2.0 · Phase 11
## Usability, accessibility and gameplay validation

**Decision record · December 28, 2026**  
**Applies to** [Harbor Lights, Phase 10](https://continuum-harbor-lights-ux8.steelyflamingo9.chatgpt.site) · Continuum 2.0 only

Each question below has a selected answer. Use these recommendations to plan the next test pass and decide which changes to carry into implementation. The thresholds are proposed product targets. This document does not certify the prototype or change the live site.

**First decision.** Retain the approved compact Story layout. Before changing it again, measure how much prose a player can read while typing on the closed Galaxy Z Fold 8 Wide. Treat a missing draft, duplicate turn or unexpected change of branch as more serious than saving an extra line of space.

## 11.1 · Scope and evidence

1. **What is the primary task?** Read the latest narration, write an action as Sam, send it once and follow the reply. Run this before opening any supporting screen.
2. **Whose experience takes priority?** Start with a solo player in a long-running story. Include a returning player, a first-time player and someone unfamiliar with SillyTavern. Keep multiplayer coordination out of this round.
3. **Which prior decisions remain in force?** Preserve Phase 9 unless a reproducible usability problem justifies a change. Reference the original decision, the problem, and the affected test in each change proposal.
4. **What is the test baseline?** Record the deployed version, date, device, browser, theme, viewport, keyboard, text settings and branch before each run. Keep the same fixture when comparing layouts.
5. **Where should tests run?** Use separate disposable campaigns and a clean baseline branch. Preserve the owner’s existing campaign, saves, drafts and preferences.
6. **What counts as evidence?** Record expected and observed outcomes, exact steps and relevant before/after values. Use a sanitized screenshot or short recording only when visual evidence helps.
7. **How should earlier results be used?** Carry forward Phase 10 observations as leads. Give a test a fresh pass only after its entire expected outcome is observed on the named build and environment.
8. **How many people should participate?** Start with the owner and four additional volunteers spanning different device sizes and input methods. Use individual findings for iteration. Avoid treating five sessions as population estimates.
9. **How long should a session take?** Aim for 25–35 minutes for core tasks, followed by optional specialized checks. Run the long-session test separately.
10. **What should a tester know beforehand?** Give the story premise, a fictional account and the goal of each task. Withhold navigation instructions until help is needed, then record where help became necessary.

## 11.2 · Closed cover, folding and responsive layout

1. **Which device goes first?** Use the owner’s Galaxy Z Fold 8 Wide, closed in portrait with the usual browser and keyboard. Test the normal one-handed grip first, then two hands.
2. **Which preview sizes are useful?** Use 390 × 560 for the shortest case, 420 × 690 for the cover, 390 × 844 for a taller phone and 824 × 618 for an open fold. These are CSS test sizes. Record physical device measurements separately.
3. **What other widths matter?** Add 320, 360, 600, 720, 768, 1024 and 1440 CSS pixels. Sweep slowly across layout breakpoints and check one pixel on either side for flicker, clipped actions and duplicate panels.
4. **How should Auto behave?** Keep the existing compact threshold below 720 px wide and at most 760 px high as the starting point. Base layout on the usable viewport. Avoid switching layout styles repeatedly as browser chrome moves.
5. **How much reading space should remain?** At 390 × 560 with the default one-line composer, aim for at least 390 px of story viewport closed and 135 px with the 260 px simulated keyboard and visible navigation. Measure actual visible prose separately.
6. **What should folding preserve?** The same passage, editing caret, selection, draft, active branch, inspected record and return path. Allow the panel to change shape without dismissing the task.
7. **How should the fold stress test work?** Run ten closed → open → closed cycles. Alternate between typing, a half-read passage, an item detail, a confirmation sheet and a streaming reply. Require zero lost drafts or duplicate actions.
8. **What should happen on rotation or split screen?** Recalculate the available rectangle and preserve the nearest visible paragraph. Keep critical controls reachable around cutouts, hinges, navigation bars and browser controls.
9. **What is the mobile navigation rule?** Keep Story and More reachable. Retain both configurable shortcuts and visible bottom navigation by default. Test the optional Hide while typing preference separately.
10. **When should layout change again?** If the player cannot read the latest response or reach Send, first reduce ornamental spacing and collapse secondary passage actions. Preserve the chosen type size and touch targets.

## 11.3 · Writing, keyboard and narration

1. **How should the simulated keyboard behave?** Only Short cover should open it on a composer click. Outside clicks and Escape dismiss it. Inside taps, selection changes and height adjustments should leave it open.
2. **How should native keyboards be tested?** Use the normal keyboard with suggestions enabled, then enlarged keys and voice input where available. Verify only one keyboard appears. Include browser address bars expanded and collapsed.
3. **Which draft lengths matter?** Try empty, one line, three lines, a 500-word passage and pasted text containing emoji, smart quotes, asterisks and paragraph breaks. Compare exact text after every transition.
4. **What if the keyboard is especially tall?** Test 220, 260, 300 and 340 px. At the tallest size, prioritize usable editing, Send and a way to dismiss the keyboard. Offer the expanded editor when inline space runs out.
5. **What should Enter do?** Preserve the existing default of Enter to send on desktop and newline on mobile. Support Shift+Enter for a newline and Ctrl/Cmd+Enter for explicit send. Add a user preference if testers need a consistent cross-device rule.
6. **How should composition input behave?** Do not send on Enter while an input method is choosing a word. Test dictation, autocorrect, emoji, multiline paste and replacement of a selected phrase.
7. **How do we verify draft survival?** Reload during typing, reopen after backgrounding, visit another screen, switch branches and return. The most recently saved draft should appear only in its original context.
8. **How does the player know a turn is safe?** Distinguish Draft, Sent, Saved and Writing with visible words or accessible descriptions. Define Saved in the prototype as a successful local write. Never imply server receipt from a local timer.
9. **How should scrolling behave?** Follow new narration only when the player was already at the latest passage. While reading older prose, preserve that position and expose Jump to latest without covering the current line.
10. **What is a successful interrupted reply?** Stop a reply, reload, reconnect and resume. Require one player turn, one elapsed-time adjustment, one completed reply and no repeated world changes.

## 11.4 · Readability, accessibility and personalization

1. **What is the accessibility target?** Use WCAG 2.2 AA as the review target and 44 × 44 CSS pixels as the product target for app controls. Record exceptions, including miniature keyboard simulation keys, and verify equivalent input.
2. **What type defaults should be tested?** Start with 18 px phone prose, approximately 1.55 line spacing and a desktop column near 65–80 characters. Repeat with the largest available type settings.
3. **Which themes need coverage?** Include light, dark, AMOLED black, high contrast and every additional shipped palette. Check drawers, dialogs, selected controls, links, focus rings, disabled states and photo overlays.
4. **How should custom colors be evaluated?** Measure rendered text against its actual background. Target 4.5 to 1 for normal text. Warn on hard-to-read choices and provide an accessible reset without erasing other preferences.
5. **How should narration styles be tested?** Use plain text, straight and curly quotes, asterisk actions, nested punctuation, unmatched delimiters and multiple paragraphs. Confirm independent settings and preservation of the user’s original draft.
6. **Which input paths must work?** Complete primary flows with touch, mouse and keyboard alone. Check forward and reverse tab order, Escape, visible focus and return to the invoking control.
7. **Which assistive technologies take priority?** Test NVDA with Firefox on Windows 11, TalkBack with Chrome on Android and VoiceOver with Safari on iOS. Record device and software versions used.
8. **What should a screen reader announce?** Announce meaningful state transitions and completion once. Avoid reading every streamed fragment, decorative image or repeated count.
9. **How should zoom and motion be checked?** Test 200% zoom and reflow at a 320 CSS pixel width. Enable reduced motion and verify that no action depends on animation, timing, dragging or hover alone.
10. **How should one-handed use be judged?** Repeat Send, dismiss, Jump to latest, Phone and return to Story with each hand. Record grip changes and accidental neighboring taps before recommending a mirrored layout.

## 11.5 · Character, possessions and relationships

1. **Which character details must be immediately clear?** The selected character, current condition, activity, location and latest relevant change. Ask the tester to describe each without opening raw diagnostics.
2. **How do we verify viewpoint limits?** Give Robin a visible expression and a hidden motive in a test fixture. Check profile, search, timeline, context, image labels and source previews for accidental disclosure.
3. **What should a condition change affect?** Update the profile and relevant next-turn context with cause, start and known duration. Preserve historical facts after the condition ends. Treat missing observations as unknown.
4. **How should the mug test work?** Begin with Sam owning the mug and Robin holding it. Request return, simulate refusal, then acceptance. Only acceptance changes custody. Confirm ownership throughout.
5. **How is transfer distinguished from lending?** Compare a loan with a permanent gift on two branches. Verify the confirmation wording, owner, holder, loan filter and item history on each.
6. **What proves nested storage works?** Put the key in the bag and the bag in the locker. Locate the key by name and path. Reject a cycle, inaccessible move or duplicate item without corrupting the original path.
7. **How should wardrobe be tested?** Remove a covered shirt, review the raincoat adjustment, cancel, then accept. Compare Character, Inventory and Story context after each step.
8. **What should partial outfits do?** Move one saved piece out of reach. Show the missing piece and exact available changes. Cancel leaves every item untouched. Applying the subset affects only available pieces.
9. **Which relationship transitions matter?** Propose, agree, revise, withdraw and expire a commitment. Check linked reminders and history. A prior agreement must never silently reinstate a withdrawn boundary.
10. **How should a correction be tested?** Open the source, propose a different fact, change the underlying value independently and attempt approval. Require a fresh comparison before applying a stale change.

## 11.6 · Phone, creator business and economy

1. **What must be distinct about the in-world phone?** Keep fictional app actions and account balances clearly within Sam’s world. Opening Messages, Bank or Fansite must never contact a real service.
2. **How should messaging isolation be tested?** Write three different drafts in Story, Jo’s thread and Robin’s thread. Switch between them, fold the device and refresh. Verify the exact recipient and text in each.
3. **Which outage types matter?** Test fictional signal loss independently of application connectivity. Where available, also test browser network loss after the page loads. Record which failure was simulated.
4. **What counts as a successful retry?** One outgoing message with one delivery timestamp. Test two quick taps, a lost acknowledgement and reconnect. Preserve the draft if delivery cannot be established.
5. **How should calls affect time?** Exercise ringing, missed, declined, connected and ended states. Confirm the call log, conversation and elapsed time agree. End the same call twice and check that the clock does not advance again.
6. **How should scheduled publishing be verified?** Schedule one post for Tuesday 10 PM, cross the threshold, refresh twice and revisit the queue. Expect one published post. Check that a missing asset yields a recoverable failure.
7. **What do we check before publishing?** Inspect audience, caption, media permissions, price and story time. Attempt a private reference. Block unauthorized sharing and leave the draft editable.
8. **How should creator obligations work?** Accept one sponsor offer and decline another request. Verify only accepted work produces a dated obligation in both Journal and Calendar. Reopening either offer must preserve its outcome.
9. **What is the reference payout calculation?** Gross sales of $185 less $45 in fees release $140 at 10:15 PM. With no other spending, $1,250 becomes $1,390 after one transfer. A prior $4 ride yields $1,386 instead. Verify the ledger.
10. **What should muting silence?** Master off suppresses optional alerts across every app. Keep inbox records, actionable errors and save failures available. Test quiet hours across midnight and each app’s individual switch.

## 11.7 · Journal, travel, world and time

1. **What is the canonical starting state?** Use a fresh Harbor Lights fixture at Tuesday 9:40 PM in the Kitchen. Record any later starting time for a migrated save and shift relative arrival expectations accordingly.
2. **How should alternate ways of moving compare?** Move to the Hall via Map and via an explicit Story action on parallel branches. Compare place, participants, possessions and elapsed time. Document any independent narration cost.
3. **What are the route benchmarks?** From a 9:40 PM Hall departure, a free 12-minute walk ends at 9:52 PM. A $4 five-minute ride ends at 9:45 PM. Confirm arrival and ledger exactly.
4. **How should interruption recovery work?** Pause after four minutes at 9:44 PM, refresh, and resume eight minutes. With no other actions, arrival stays 9:52 PM. Retain accrued time and charge only once.
5. **How should travel affect people and objects?** Compare traveling alone with an accepted invitation. Reconcile presence, current place and custody. Robin’s possessions stay with Robin when Robin stays behind.
6. **How should a corrected public report propagate?** Change the pier closure from 10 PM to 10:30 PM. Verify the bulletin history, arrival warning, linked plan and reminder show the corrected time. Suppress duplicate alerts.
7. **How should conflicting evidence appear?** Allow a scheduled departure and a sighting of cabin lights to coexist. Keep a reported claim separate from a verified event. Do not label different observation times as contradictory by default.
8. **How should long-term recall be tested?** Seed at least 90 story days. Search for Jo, restrict by place and event type, open a source and return. Preserve filters, selected entry, time window and reading position.
9. **How should memory privacy work?** Pin one passage, exclude another, add a private note and inspect the next context. Verify only eligible material appears. Require an explicit action to include the note.
10. **Which time boundaries need additional cases?** Cross midnight, a month boundary, simultaneous deadlines and a long skip. Verify chronological ordering, one execution per event and clear distinction between story time and backup time.

## 11.8 · Assets, campaign interfaces and resilience

1. **What must work without images?** Remove the Kitchen photo. Read the scene, inspect the mug and key, complete the return and access all critical controls through labels or lists.
2. **How should import be tested?** Use small PNG, JPEG and WebP fixtures, then a duplicate, unreadable file and oversized image. Show the limit, preserve active media and explain each refusal.
3. **What proves replacement is safe?** Replace the active image, compare with the original, revert and relink. Verify references and hotspot identities survive. Confirm historical references change only when explicitly requested.
4. **How should custom layouts be evaluated?** Test the standard interface, photo mode and a declarative preset with changed shortcuts and action positions. Confirm personal typography, contrast and navigation remain accessible.
5. **What if a preset is incompatible?** Reject unsupported versions, executable content, invalid actions and invalid positions before applying anything. Explain the issue and retain a route back to Standard.
6. **How do we verify hotspot placement?** Move the mug, key and ferry targets. Check closed, open, portrait, landscape and zoomed layouts. Compare each target with the corresponding list action and image crop.
7. **How should simulated jobs be tested?** Run queued, running, completed, failed, canceled and uncertain paths. Reconcile a timeout to the original job. Require one resulting asset and no real provider call.
8. **What if local storage fills?** Use an isolated test profile to force a failed write. Show a persistent warning, retain current text in memory and offer a local export. Do not report an unsuccessful save as durable.
9. **How should a campaign author recover?** Offer a standard-interface launch, explain which override failed, and allow the preset to be repaired or removed independently of the campaign save.
10. **What is outside the present fixture?** Arbitrary campaign modules, live generation, provider billing and server permissions need dedicated integration tests. Mark those checks blocked until a suitable test environment exists.

## 11.9 · Saves, branches, performance and recovery

1. **What does Resume promise?** Restore the same campaign, branch, passage, unsent text and relevant panel. Never create another greeting, charge, turn or character merely by opening a save.
2. **What is the branch isolation test?** Fork before the mug return, travel, agreement and payout. Complete those actions on one branch, then compare both. The untouched branch retains its earlier values.
3. **How should alternatives be validated?** Preview and cancel first. Then choose a different reply after later events exist. Preserve the original future and identify any dependent facts needing replay or review.
4. **How do we test duplicate imports?** Import a copy with matching identifiers and missing references. Cancel once, then import separately. Verify collision reporting, new identity and unchanged original data.
5. **What counts as a verified backup?** Export a known fixture and restore it in a clean browser profile. Compare branch identity mapping, events, balances, notes, drafts, item paths and media. Reading back a local snapshot alone is insufficient.
6. **How do we test two open windows?** Open the same disposable branch twice. Make conflicting edits. Detect stale writes or warn that only one editor is supported. Treat silent overwrites as a blocking defect.
7. **What performance fixtures should we prepare?** Use a short baseline, 1,000 turns, then 10,000 turns across at least 90 story days. Include nested inventory, 100 contacts and media metadata. Use synthetic text and small images.
8. **Which performance targets should guide review?** Aim for typing feedback within 100 ms, ordinary panels within 250 ms and warm resume within two seconds at the 95th percentile. Measure at least 30 samples per task and device. Report small samples as observations only.
9. **How should sustained play be checked?** Run a 60-minute session with repeated panel changes, typing, fold transitions and media previews. Compare responsiveness and retained memory before, during and after. Investigate continuing growth after cleanup.
10. **What failure modes must be demonstrated?** Cover normal, loading, empty, offline, unavailable, refused, conflict, partial and error states where applicable. Record unsupported paths explicitly and verify recovery does not repeat confirmed work.

## 11.10 · Findings, prioritization and handoff

1. **How should results be labeled?** Use Pass, Fail, Blocked, Untested or Not applicable. Record a reason for the last three. Do not average partial observations into a pass.
2. **What is a P0 issue?** Lost saves, unrecoverable drafts, private information exposure, wrong-branch updates or duplicated irreversible transactions. Stop the affected test, preserve evidence and isolate the cause.
3. **What is a P1 issue?** An inaccessible essential action, incorrect story time, unusable cover layout, silent overwrite or repeatable failure of a core journey. Resolve before calling that flow ready.
4. **What are P2 and P3 issues?** P2 covers recoverable friction or incorrect secondary behavior. P3 covers visual polish and wording. Escalate a recurring issue if it prevents independent use.
5. **What metrics should be reported?** Track independent task completion, assistance, retries, accidental activations, lost drafts, duplicate events, time to resume and visible lines of prose. Separate simulated and physical results.
6. **How should recommendations be revised?** Reproduce the problem, compare one change at a time against the same scenario and retain the better-performing accessible choice. Preserve user preferences during experiments.
7. **What qualifies the prototype for engineering handoff?** Each of the 20 Phase 9 scenarios needs a recorded disposition. Resolve open P0/P1 defects in scope and attach a named follow-up for blocked checks. Treat engineering handoff and production readiness as separate decisions.
8. **What is required before a device-specific claim?** Run the relevant task on that physical configuration and record the OS, browser, keyboard and viewport. A responsive preview supports layout findings only.
9. **What should Claude Code receive?** Supply the versioned decision record, result register, reproduction steps, sanitized evidence, expected values, affected screens, regression coverage and unresolved dependencies. Keep prototype UI work separate from engine changes.
10. **What follows Phase 11?** Run the validation plan, then use verified failures to scope Phase 12 remediation and regression tests. Keep untested work visible. Do not reopen settled visual choices without evidence.

## First playtest · Participant prompts

Use one clean, private fixture and one spare branch. Give the participant one prompt at a time. The facilitator records assistance and checks the expected outcomes above.

1. Read the latest passage. Begin a two-paragraph response, unfold the device, return to the cover and continue writing.
2. Find out who owns the blue mug and who is holding it. Ask for it back and check what changed.
3. Put the brass key somewhere safe. Find it again from the character’s belongings.
4. Message Jo while keeping the Story draft intact. Recover from a connection interruption.
5. Agree to meet Jo. Find the commitment and check whether you can arrive in time.
6. Schedule a Fansite post for 10 PM, then travel toward the harbor. Resume after the interruption.
7. Check the publication, advance to settlement and transfer the available fictional payout once.
8. Return to the branch you started from and explain which changes traveled with you.
9. Switch to a photo interface, remove its image in the simulation and recover the standard controls.
10. Resume after a refresh and locate the original draft.

Finish by asking which action was hardest to find, where the participant felt unsure whether something was saved, and which control they would move for one-handed use. Keep their wording separate from the facilitator’s interpretation.

## Evidence boundary

Phase 10 demonstrated selected paths in desktop Chrome, including a simulated short cover, a returned mug, interrupted travel, scheduled publication, a fictional payout, private-note exclusion, a reconciled job and a branch comparison. These observations inform the test order. They do not establish full scenario coverage, physical foldable behavior, backup portability or production integration.

The companion CSV starts with all Phase 11 executions marked Untested. Duplicate rows per environment and run. Preserve the prior row when retesting a defect.

