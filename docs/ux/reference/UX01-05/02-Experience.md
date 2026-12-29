# 02 · Experience and screen contract

Design for an owner playing solo narrated roleplay across months of fictional time, multiple daily visits and sessions beyond six hours. Support inexperienced users, GMs, authors and future audiences without a channel-based chat layout. The same journey must work on a closed phone, an open foldable and desktop. Support an entire session without a mouse.

## Navigation model

Global workspaces group tasks. They are not extra tabs competing with story destinations. Home resumes, Play contains Story and contextual tools, Library owns templates and playthroughs, Create opens specialized editors, Multiplayer manages shared sessions, Settings owns personal preferences, Administration is permission controlled. Search respects scope before ranking, including recents, autocomplete and counts. Keep location, filters, selected entity, anchor and draft when drilling down. History should close one layer per Back press, then return to the previous task. A direct link with no previous view offers a logical parent.

World → versioned setting. Campaign → pinned scenario. Playthrough → separate live state. Chapter → organizational boundary with continuous state. Branch → alternate history. Scene → current situation. Turn → submitted action with processing and receipts. Never mutate authored templates while playing. Clearly identify shared world consequences versus starting a fresh copy. An alternate narration does not silently create an independent timeline.

| Screen | Primary path | Secondary controls, preservation and recovery | QA |
|---|---|---|---|
| Home | Resume explicitly identified playthrough | Branch, last save and last backup with distinct timestamps, recent list, pins, Quick Play, import staging, privacy mode. Empty offers mock tutorial or New. | T01, T02 |
| Story | Read and act | Edit, alternatives, continue, compare, context, bookmark, correct, branch. Preserve raw text, revisions and anchor. Never obscure incomplete replies. | T03–T09 |
| Character | Inspect Sam | Condition, looks, mood, skills, traits, gear, memory, portrayal. Link permitted sources, distinguish proposed from saved. Player and NPC share structure with different permissions. | T10 |
| Inventory | Use, lend or move | Separate owner, holder and location. Show nested containers, stacks, worn layers, condition and history. Explain refusal with a permitted next action. | T11 |
| Phone | Communicate and access active campaign services | Calls, texts, contacts, bank, schedule, platform, sponsors, requests, jobs, comments, sales, payouts. Distinguish fictional offline, no answer and app connection. No wasted device bezel. | T12 |
| Map | Select route with time and cost | Accessible place list, floor plans, known occupants, exits and route alternatives. Recheck prerequisites before travel. | T13 |
| Journal | Follow threads, goals and memories | Notes, commitments, bookmarks, timeline filters and contradictions with evidence. Unknown stays unknown. | T14 |
| Relationships | Inspect known people and agreements | Authorized history and known shared experiences. No hidden motives or unauthorized counts, even in graphs. | T14 |
| World | Read public developments | Source and effective date. Preserve private causes across campaigns. | T14 |
| Assets | Manage pictures and references | Track pending jobs, cancel when possible, relink missing files, inspect authorized origin, preserve work on provider errors. | T15 |
| Campaign Studio | Build and playtest scenario | Validate cast, schedules, goals, visibility, versions, packs and export on copy. | T24 |
| World Studio | Design places, routes, rules and clocks | Preview downstream consequences, explicitly publish versions, roll back safely. | T24 |
| Administration | Manage users, providers, limits and recovery | Permission boundary, jobs, revoke, pause, backups, restore verification, redacted diagnostics. | T16, T25 |

## Placement and adaptation

- Desktop left rail 240 px, adjustable 200–360, compact 64, overlay/hidden options. Logo/Home, switcher, Story, pins, groups, assets, then search/settings/account/collapse. Put labels on expanded destinations and supply accessible names plus a visible way to expand compact mode. No hover dependence.
- Status at top of active gameplay. In order show in-world date/time, place, present names, available space, generation/save, connection and labeled pending count. Open the relevant panel on activation. Show all required meanings on phones by wrapping and summarizing presence. Keep review count separate from optional notices. Preserve status even if artwork is missing.
- Center the reading measure within the remaining workspace. On wide screens use optional margins or a second inspector without stretching prose. Inspector starts closed. Remember pinned width 360 px within 300–520 when viable. Use Scene or last selection, tabs and inspector Back. Do not move the current passage when the panel changes.
- Tablet uses one overlay. Portrait phone defaults to Story, Character, Phone or equivalent, More. Two middle destinations are pins. More opens a searchable grouped sheet with Home, settings, favorites and remaining tools. Support full page at large text. Native Back, Escape, visible close and accessible alternative to gestures. Respect safe areas.
- Use container fit using real text size, minimum controls, remaining height and visible viewport. Prefer Story over an extra panel when width is inadequate. No device sniffing or fixed fold breakpoints. On unfolding transform an existing active task into an adjacent panel when it fits. Do not open an unrelated inspector. On folding, preserve the detail editor as a sheet or page. Keep focus, selected range, IME composition, scroll anchor, draft and audience stable. Offer manual tabletop split, avoid reported obstructions and support ordinary resizing without posture APIs.
- Use bottom-anchored composer in the story region. Grow to available height then expose an expanded editor with the same draft. Keep active line and Send above virtual keyboard, hide lower navigation by default, keep status compact and avoid double-counting keyboard insets. Restore layout on dismissal. Left-handed mode moves frequent controls without reversing reading order.
- One-tap rule means pinned actions and direct desktop destinations. Extra phone destinations may take More then select. Never squeeze ten targets into a single phone row. Ensure a non-gesture route for every action.

## Story lifecycle and recovery

1. Identify identity, story, player, branch and audience before loading private content. Clear old projection, assets, UI caches and announcements before switching. Bind async responses to that identity. Gate protected activity on valid membership.
2. Restore a local draft independently of server view refresh. Scope by user, story, branch, character and audience. Support draft revisions, explicit discard, optional authorized cross-device sync and side-by-side conflict resolution. Distinguish unsaved memory, locally saved draft and committed world state. Surface quota failures with recovery text.
3. Enter submits on desktop and Shift+Enter adds newline. Mobile inserts newline. Expanded editor uses Ctrl/Cmd+Enter. Respect composition events and remaps. Keep Send inside lower action area without overlaying text. Separate Stop from Send. Pending action may coexist with a new editable draft.
4. Transition draft → sent awaiting receipt → saved on authoritative acknowledgement. Track narration independently as waiting, writing, complete or interrupted. Show labels and distinct cues. Continue navigation and writing while waiting. Allow optional queue only after revalidating resulting state. Silence optional alerts independently of durable inline state.
5. Anchor by passage and position when away from latest. Show new-content count and centered Jump to Latest above composer. Auto-follow only while already at latest. Announce completed chunks and status changes without token-by-token speech. Preserve speech and scroll behavior on late images and font swaps.
6. Latest response exposes regenerate, count and alternate arrows, edit, continue, correct and More. Group actions responsively. Separate destructive commands and preview affected later history. A changed response always retains a reversible revision. Distinguish text undo from world history restoration.
7. Fact → source drawer → authorized message and effective time → proposed correction → before/after consequences → apply or dismiss → receipt and refreshed view → return focus. Plain-language and direct correction converge on this flow. Keep diagnostic detail behind an explicit link. Mark uncertain provenance instead of inventing a source.

## Cross-cutting journeys

- Onboarding offers mock key transfer, time change, secret and correction. Then connection, profile, accessibility and backup. Explicit mock/live state at the moment of sending. Quick Play may construct defaults. Existing campaigns support fast replay after checking world sharing.
- Library preview and staging precede conflicts, dependencies and authorized import. Template version updates never silently alter active history. Preserve an archive, recoverable deletion, deliberate permanent deletion and named checkpoints.
- Settings show current scope and reset target. Master mute immediately suppresses optional in-app, push, sound, haptics and categories. Keep failure and recovery affordances in place. Hide artwork, title, previews and notification text according to privacy choices. Test resume shielding separately from OS thumbnail controls.
- Multiplayer adds a roster, explicit audience, revision before lock, public/private drafts, round state and GM review. Wait for missing seats by default. After lock freeze membership, input, branch and audience. Review public and private output separately. Invalidate approval on edits, never publish during pause and do not repeat committed resolution to repair wording.
