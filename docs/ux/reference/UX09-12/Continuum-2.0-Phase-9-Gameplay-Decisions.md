# Continuum 2.0 · Phase 9 gameplay decisions

December 28, 2026 · Design handoff for Claude Code · All ten sections use the recommended answers.

This is the selected design baseline for the next interactive prototypes. It describes intended behavior. It does not report implementation or passed tests. The section numbers refer to interface design, independently of the engine roadmap.

## How to use this handoff

Build vertical slices in section order. Start with the approved [Harbor Lights prototype](https://continuum-harbor-lights-ux8.steelyflamingo9.chatgpt.site). Reuse the Story shell, navigation and preferences. Before connecting a screen, map its actions to the existing engine and permission checks. Use clearly marked local fixtures for missing operations. Record any missing capability alongside its decision ID. Keep production saves, provider calls and real transactions out of the prototype.

**Reference scene.** Sam is in the Kitchen with Robin at Tuesday 9:40 PM. Robin holds Sam’s blue mug. Jo is reachable by phone. The Hall leads outside toward the Harbor district. Sam’s Fansite page has 900 followers. Additional example times, prices and events below are test fixtures. Keep all names, images and business rules in the campaign data.

**Reading convention.** Each numbered question has its selected answer directly below it. The two checks per section are acceptance scenarios for the next build.

## 9.1 · Character

1. **Who opens first?** Open Sam from Character. Tapping a person in the scene opens that person’s known profile directly. Keep a visible switcher for Sam and present people.
2. **What belongs above the fold?** Show name, compact portrait, current condition, activity and the most relevant recent change. Let the player collapse the portrait. Avoid a full-height character illustration on the cover.
3. **How is detail organized?** Use Overview, Body, Abilities and History. Overview links to wardrobe and relationships. On short screens use a section picker with a pinned heading.
4. **How should condition read?** Show plain-language states such as tired, wet or recovering. Expand for onset, cause, effects and any known duration. Show numbers only when the campaign defines a meaningful scale.
5. **How are appearance and physiology separated?** Distinguish lasting features, temporary physical states and visible presentation. Keep sensitive details collapsed, permission-scoped and excluded from notifications. Missing observations stay unknown.
6. **What about personality and mood?** Separate long-term traits from current mood. For other people, show what Sam observed or was told, with attribution. Avoid exposing private motives.
7. **Where do skills live?** Group by campaign category with current proficiency, relevant modifiers and last use. Show a progress bar only for a defined progression threshold.
8. **How do clothing and relationships appear?** Show the visible outfit and a brief connection summary. Open the corresponding item or agreement in its own screen. Return to the same profile section.
9. **How are facts corrected?** Select a fact, open “Where did this come from?”, inspect the dated source and propose a correction with an optional reason. Preview downstream effects before applying.
10. **How do campaigns extend the screen?** Allow typed fields, optional groups, units, visibility rules, portrait slots and pinned summaries. Omit inactive modules and offer a text fallback for every image.

**Checks**

- A. Change Sam’s jacket in Inventory. Character should reflect the new outer layer and link back to that exact item.
- B. Open Robin’s profile with a private mood and a visible expression. Only the expression and its evidence should appear, including in search and source views.

## 9.2 · Inventory and wardrobe

1. **What opens first?** Start with Carried, Worn, Nearby and Stored. Show Shared or Loaned as filters. Remember the last view for each branch.
2. **How should items look?** Use a searchable list with small optional thumbnails, quantity, state and location. Offer a gallery for visual browsing. Keep names and actions available if images fail.
3. **How is possession represented?** Show owner, current holder and physical location separately. Display “Owned by Sam · Held by Robin” for the mug. Passing it changes custody only.
4. **How do containers work?** Show a breadcrumb and one expanded level at a time. Search returns the complete permitted path. Reject circular nesting and inaccessible destinations before committing.
5. **Which actions are offered?** Prioritize the relevant verb, then offer use, move, give, lend, request return, equip, remove, split or inspect as supported. Explain unavailable actions and offer an achievable alternative.
6. **What happens when another character must agree?** Send a request into Story and wait for the outcome. Keep ownership and custody unchanged while waiting. Never assume another character has accepted.
7. **How does dressing work?** Group by body area and layer from inner to outer. Distinguish visible, covered, carried and stored. Explain blockers and preview any required removal order.
8. **How are outfits saved?** Store named sets as item references. Preview missing, unavailable and conflicting pieces. Let the player apply an explicit subset or cancel without moving anything.
9. **How much simulation appears?** Enable weight, capacity, condition, charges, cost and wear only when supported. Preview time, depletion and irreversible effects. Require confirmation for destruction or permanent transfer.
10. **What history is retained?** Keep a dated trail of acquisitions, custody changes, uses, repairs and corrections with actor and source. Show the latest change first.

**Checks**

- A. Request the mug from Robin. A refusal should leave ownership and holder unchanged. An accepted return should update both profiles and Story context once.
- B. Put a key in a bag and the bag in a locker. Search should find the key by path. Moving the locker inside the bag must fail without changing any item.

## 9.3 · In-world phone

1. **How does the phone open?** Use a compact app launcher with recent activity and pinned apps. On the cover use the available screen directly. Avoid a second decorative phone frame. On desktop allow a side panel.
2. **Which apps ship by default?** Messages, Calls, Calendar, Camera or Gallery, and Maps when available. Add creator pages, banking and other services through campaign capabilities.
3. **How do messages work?** Use threaded conversations, separate drafts per contact and branch, dated history, clear sender labels and delivery states. Distinguish incoming unread messages from outgoing messages awaiting a reply.
4. **How do calls affect Story?** Show ringing, connected, missed, declined and ended. An answered call opens a narrative exchange. Record start and end once, with elapsed time supplied by the world clock.
5. **How should connectivity work?** Show in-world reception separately from actual service availability. Save unsent drafts offline. Offer explicit retry and reconcile uncertain deliveries before resending.
6. **How does Fansite work?** Open a summary with followers, recent activity, scheduled posts and available balance. Provide Content, Inbox, Audience and Earnings. Keep comments, private messages and custom requests distinguishable.
7. **How is a project published?** Select a project and assets, check permissions and audience, preview caption, price and scheduled story time, then confirm. Keep draft, scheduled, published and failed states distinct.
8. **How are deals managed?** Each request or sponsor offer shows terms, deliverables, compensation, deadlines and status. Accepting adds linked obligations to Journal and Calendar. Declining records the decision once.
9. **How do finances work?** Separate projected revenue, pending settlement, available payout and bank balance. Show fees and expected release when known. Link each transfer to a single ledger entry.
10. **How do alerts work?** Default to quiet in-app badges for actionable items. Provide per-app controls, quiet hours and one master off switch. Keep the inbox usable when alerts are off.

**Checks**

- A. Draft a reply to Jo, lose connection, reconnect and retry. Confirm one outgoing message, one timestamp and no change to Sam’s Story draft.
- B. Schedule a Fansite post at 10 PM. Advance across 10 PM twice through a reload. Confirm one publication and no premature credit to the bank.

## 9.4 · Relationships

1. **Who appears?** Show people Sam knows, with Present, Recent, Pinned and All filters. Include groups only when the campaign defines them.
2. **What belongs in each row?** Use known name or alias, role, last interaction and any due commitment. Show presence only if Sam can establish it.
3. **What opens on selection?** Present the connection summary, latest meaningful interaction and open commitments. Link to Character, Phone, shared history and items on loan.
4. **Should there be relationship scores?** Default to qualitative descriptions. Allow explicit public game mechanics with named scales. Keep internal AI weights and private feelings hidden.
5. **How are agreements represented?** Show participants, agreed wording, scope, effective dates, evidence and status. Distinguish a proposal, agreement, revision, withdrawal and expiry.
6. **How are boundaries handled?** Show current explicit boundaries separately from preferences and historical events. Withdrawal takes effect immediately. Never infer permission from familiarity, past behavior or a score.
7. **How do conflicting accounts work?** Preserve each attributed statement with a date. Let Sam flag uncertainty, ask in Story or correct a recording error. Leave unresolved claims visible as such.
8. **What are private notes?** Keep player notes separate from world facts and narrator context by default. Require an explicit action before sharing a note with narration.
9. **How does contact work?** Offer Talk when present, Message or Call when reachable, and a reason when unavailable. Open a draft with the correct recipient. Never send automatically.
10. **What survives a branch?** Copy known facts and commitments at the branch point. Keep later changes isolated. Preserve separate aliases until there is evidence linking identities.

**Checks**

- A. A proposed meeting should appear as proposed. After acceptance it becomes a dated commitment with a link to the conversation.
- B. Withdraw an agreement on one branch. The other branch keeps its prior state, and the original entry remains in history.

## 9.5 · Journal and memories

1. **What opens first?** Show active threads, upcoming commitments and items needing clarification. Make Timeline, Memories and Notes directly accessible.
2. **How are goals tracked?** Display objective, origin, next known step, related people and deadline when defined. Allow pinning, pausing, resolving and abandoning with history.
3. **What becomes a memory?** Preserve significant confirmed events and player-pinned passages. Mark generated summaries as summaries and retain exact source links.
4. **Can the player write freely?** Offer private notes, tags, bookmarks and optional links to people, objects or scenes. Autosave drafts separately from story actions.
5. **How does time navigation work?** Group by story day and scene. Filter by date, person, place, item, source and event type. Jump directly to the original passage and return to the previous result.
6. **How are contradictions resolved?** Compare claims and their sources side by side on desktop or stacked on mobile. Offer keep current, correct, distinguish different times, or defer.
7. **How do changes propagate?** Preview affected facts and linked records. Apply related changes together and flag dependent summaries for refresh. Preserve original narration and dated corrections.
8. **Can memories influence narration?** Let players include, exclude or prioritize eligible memories and inspect the next-turn context. Explain omissions due to space or permissions.
9. **How do long campaigns stay usable?** Load a bounded window around the current date, fetch older entries on demand and preserve the selected entry during paging and rotation.
10. **What does completion mean?** Use open, waiting, resolved and archived statuses. Keep manual resolution distinct from an event that actually occurred. Permit reopening.

**Checks**

- A. Compare a statement that Sam owns the mug with evidence that Robin holds it. Both should coexist without a contradiction.
- B. Filter several months down to Jo, visit a source, then return. Retain the filter, selected entry and reading position.

## 9.6 · Map and travel

1. **What is the starting view?** Center on the current known place. Use a searchable places list first on short covers and a map with synchronized list on wider screens. Remember the player’s choice.
2. **How are places organized?** Provide breadcrumbs from room to building, neighborhood and region. Support floor plans, geographic maps and abstract connections.
3. **How much is revealed?** Show known locations and observed access conditions. Keep hidden entrances, private occupants and undiscovered destinations out of labels, search, route hints and alternative text.
4. **How is a route chosen?** Present reachable options with mode, duration, cost, estimated arrival and relevant constraints. Default to fastest viable travel. Let users prefer cheapest or a supported travel mode.
5. **How are room changes handled?** Offer a direct Move for adjacent, free, unrestricted spaces. Use the same movement rules for map actions and narrated movement.
6. **When is confirmation needed?** Preview travel that costs money, crosses a deadline, leaves companions or advances significant time. Display the precise consequences known at departure.
7. **What happens en route?** Advance to the next event or arrival using engine time. Pause for interruptions that need input. Keep elapsed time, current location and costs already incurred.
8. **How do companions work?** List confirmed travelers and those remaining behind. Let Sam invite others without assuming acceptance. Update presence and carried items together on arrival.
9. **How do inaccessible routes behave?** Explain known obstacles and offer alternatives. Mark stale estimates. Recheck availability and price at departure. Require renewed confirmation if terms change.
10. **How can authors use photographs?** Support labeled hotspots positioned relative to the image, with a matching ordered list and keyboard access. Preserve interactive regions across crops or switch to the list.

**Checks**

- A. From the Kitchen move into the Hall. Then compare a 12-minute free walk and a 5-minute $4 ride to the Harbor district. A 9:40 PM departure yields 9:52 or 9:45 PM respectively.
- B. Interrupt the walk after four minutes. Save and reopen at 9:44 PM. Resume the remaining eight minutes without repeating the first four.

## 9.7 · World and events

1. **What appears first?** Start with relevant local events and changes since the last visit. Provide Nearby, Following, Calendar and News. Keep this optional during narration.
2. **Which events are visible?** Show public reports and events Sam learned about through allowed sources. Distinguish personal observations from announcements and rumors.
3. **Which time matters?** Show event time, publication time and when Sam learned the information if they differ. Use story time throughout.
4. **How is credibility communicated?** Use sourced labels such as announced, witnessed, disputed, corrected or unverified. Give access to the evidence Sam can see.
5. **How are updates grouped?** Merge related reports into an event timeline with the newest update first. Preserve older versions, retractions and source attribution.
6. **How are consequences displayed?** Show known effects on travel, opening hours, availability and commitments. Link to affected routes or plans without revealing future plot outcomes.
7. **How does the player respond?** Offer follow, save, open location, add reminder or compose a Story action. Reading an event consumes no story time unless an explicit campaign action says otherwise.
8. **What belongs in notifications?** Respect the global switch. When enabled, prioritize imminent effects on current plans. Batch ordinary news and deduplicate cross-posts.
9. **How should shared worlds work later?** Separate public world events from private branch events. Only expose authorized shared events after synchronization. Keep future multiplayer controls out of solo play.
10. **What happens if updates stop?** Show the last successful refresh and indicate that cached information may be stale. Preserve the last known result and provide retry.

**Checks**

- A. Publish a ferry closure affecting a saved route. Update that route and its linked plan, with one optional notification.
- B. Correct the closure time. Retain the original bulletin and correction. A private event must remain absent from all public surfaces.

## 9.8 · Assets and media

1. **What opens first?** Show recent and scene-linked media with filters for portraits, places, objects, projects and references. Offer a compact list and an adjustable thumbnail grid.
2. **How do assets connect to the world?** Give each asset a stable identity, purpose, version, visibility and links to relevant entities or turns. A picture alone cannot establish a world fact.
3. **How does import work?** Preview selected files, validate supported formats and size, flag duplicate content and capture a label, description, intended audience and source.
4. **How are missing images handled?** Show an accessible placeholder that preserves layout and provides relink, replace or remove reference. Keep story text and controls usable.
5. **How is generation started?** Use an explicit Generate action with selected references, destination, provider, estimated cost when available and a confirmation before paid work. Opening a page makes no generation request.
6. **How are jobs tracked?** Present queued, running, completed, failed, canceled and uncertain states. Provide progress when available, cancellation when supported and reconciliation before retrying a potentially billed job.
7. **How are versions handled?** Keep originals and variants. Let the player compare, choose a current version or revert. Make changes to historical references explicit.
8. **How do photos become interface elements?** Allow campaign backgrounds, portraits, maps and labeled action regions. Provide crop anchors per layout, adjustable dimming and an immediate switch to the standard interface.
9. **How is privacy protected?** Restrict previews, search, source details and export to permitted assets. Show the intended audience before sharing. Keep private references out of public project media by default.
10. **How is cleanup handled?** Show dependent records before removal. Distinguish unlinking, archiving and permanent deletion. Require confirmation for irreversible deletion and identify any remaining broken links.

**Checks**

- A. Remove the Kitchen image from the test fixture. Story and its photo-based actions should remain usable through text. Relink without losing annotations.
- B. Simulate a provider timeout after job acceptance. Reconnect and recover the same job without a second submission or charge.

## 9.9 · Campaign home

1. **What is the primary action?** Put Resume first with campaign name, active branch, player, last story time, location and most recent save status. Keep the artwork secondary on short screens.
2. **How is Home reached?** Offer a direct desktop navigation entry and a configurable mobile shortcut. Include Home in More and the Story quick actions.
3. **Where does Resume land?** Restore the exact branch, reading anchor, unsent draft and relevant open context. Offer Jump to latest separately. Never generate a greeting or fresh narrator turn on resume.
4. **How are multiple campaigns shown?** List recent and pinned campaigns first with search and archive. Keep campaign, world, save and branch identities distinct. Show compatible actions based on ownership.
5. **How are branches managed?** Show name, parent, fork point, latest activity and current selection. Allow create, rename, compare and archive. Preview any unsaved work before switching.
6. **How do alternative replies work?** Preview alternatives at the selected turn. Choosing one with dependent events creates a recoverable branch. Preserve the original future and prevent effects from unselected replies.
7. **What does import do?** Validate format, compatibility, missing dependencies and duplicate identities. Show a dry-run summary. Default to a separate copy and offer a report for unsupported fields.
8. **How do saves and backups differ?** Distinguish current save, local draft and recoverable backup. Show last verified backup time in real-world time with zone. Offer export, verification and restoration into a new copy.
9. **How are custom interfaces selected?** Preview the campaign’s interface against the standard layout. Respect personal accessibility overrides and remember the selection by campaign. Offer safe startup with the standard interface.
10. **How are destructive actions handled?** Keep archive separate from permanent deletion. Identify the affected campaign, saves and branches, offer backup and require explicit confirmation before permanent removal.

**Checks**

- A. Resume after closing mid-draft on a short cover and reopening unfolded. Restore the same passage, text and branch without generating another reply.
- B. Import a duplicate campaign with missing assets. Present the collision and missing references. A canceled import leaves the original save unchanged.

## 9.10 · Cross-screen integration

1. **What stays on screen?** Preserve the Story status strip with time, place, present people, connection and pending review count. On the short cover use compact labels with accessible names and tap-through detail. Keep the composer reachable on Story.
2. **How does navigation adapt?** Default to Story, Character, Phone and More on mobile. Allow users to replace and reorder secondary shortcuts. Keep Story and More reachable. Use one overlay on tablet and collapsible navigation with an optional inspector on desktop.
3. **How does folding work?** Use available width and height, including insets and the visible keyboard. Reflow the current screen without recreating its state. Preserve the selected item, source, reading anchor, draft, selection and focus when usable.
4. **What are the keyboard defaults?** Preserve Auto, Compact and Standard layouts. Keep bottom navigation visible by default with Hide while typing available. Short cover alone simulates opening on draft click, dismissal outside and adjustable 220, 260, 300 or 340 px heights. Use the native keyboard on real devices. Keep Send reachable and allow a scrollable expanded editor.
5. **How is Story text personalized?** Offer light, dark, AMOLED black and high contrast. Keep the 18 px default, adjustable font, size, line spacing and independent colors for plain narration, quoted dialogue and asterisk actions. Support optional font overrides for each style. Preview contrasts against the active surface.
6. **How does an action cross screens?** Distinguish inspect, prepare a draft, propose a change and commit. Reuse one action identity through retries. Check branch, actor, permissions and revision before applying. Refresh all affected views from the accepted result.
7. **How are saves and interruptions handled?** Separate draft, sent, saved and narrator writing with text and icons. Persist each draft locally by campaign, branch, player and surface. Keep a recoverable copy until receipt. On reconnect reconcile pending work before retry. Show a warning when local storage fails.
8. **How does review work?** Open the count to inspect grouped before/after values, source, impact and conflicts. Accept, reject, correct or defer. Keep dependent changes together. Recheck stale proposals and preserve prior evidence. Put raw diagnostics behind a secondary link.
9. **How flexible can a custom interface be?** Support versioned campaign layouts, slots, images, typed data bindings, approved actions and responsive variants. Validate against engine capabilities. Keep core navigation, permissions, confirmations, accessibility controls and standard fallback under app control. Reject executable content in declarative packs.
10. **What is the accessibility baseline?** Use 44 px minimum app targets, visible keyboard focus, named controls, logical traversal, reduced motion, screen-reader status announcements and at least 4.5 to 1 body contrast. Pair colors with text or icons. Preserve user overrides. Keep all notification channels independently mutable with a master off switch.

**Checks**

- A. Start a draft, open a source, change display width twice, return to Story and refresh. Confirm branch, source return path, draft and reading position. Retry one interrupted send and verify one accepted turn.
- B. Use a photo interface with missing imagery, high contrast, enlarged text and alerts disabled. Complete a mug return and review entirely by keyboard, then switch back to the standard interface without losing state.

## Shared acceptance matrix

Use these outcomes for the shell, messages, composer, character chips, sending indicator, source drawer, change review, confirmation sheet, roster, thumbnails and diagnostics wherever applicable. Document any state that cannot occur for a component.

| State | Expected behavior |
|---|---|
| Normal | Display current permitted data and the primary action. |
| Loading | Retain existing content where safe, identify what is loading and prevent duplicate submissions. |
| Empty | Explain what is absent and offer a relevant first action. |
| Offline | Label cached data, preserve drafts and show which operations require reconnection. |
| Unavailable | Explain the missing capability or prerequisite and provide an available route back. |
| Refused | Explain the permitted reason for refusal, retain the draft and leave world state unchanged. |
| Conflict | Compare the current and proposed values. Require a fresh choice before committing. |
| Partial | Identify confirmed and unresolved portions separately. Retry only what remains. |
| Error | Preserve work, give a recovery action and keep technical detail behind a disclosure. |

## Verification and delivery

- **Display coverage.** Exercise 390 × 560 short cover, 420 × 690 cover, 390 × 844 phone, 824 × 618 open fold, tablet overlay and desktop. These are simulated CSS viewports. Also test the physical Galaxy Z Fold 8 Wide closed and open, with native keyboard, browser bars and one-handed portrait use. Record actual usable dimensions.
- **Browser coverage.** Check current Firefox, Chromium and Edge on Windows 11, Chrome and Samsung Internet on Android, and Safari on iOS. Include keyboard-only use, screen reader, reduced motion and enlarged text. Return focus to the invoking control when a panel closes.
- **Prototype coverage.** Reuse one local scenario across screens. Provide reset, simulated offline behavior, a refusal, a stale change and a missing asset. Keep real provider calls disabled. Label fixture behavior in the prototype guide.
- **Review package.** Deliver interactive routes, a screen and state inventory, decision IDs mapped to tests, before/after captures for phone and desktop, and a short list of deviations or missing engine capabilities. Report each test as passed, failed or untested with environment and evidence.
- **Scope.** This phase covers solo gameplay and extension points for future shared play. Full Campaign Studio, World Studio, Administration and multiplayer coordination remain separate work.

