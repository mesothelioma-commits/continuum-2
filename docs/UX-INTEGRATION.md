# Building the interface design (P10)

[Documentation](README.md) · [Roadmap](DEVELOPMENT-ROADMAP.md) · [The design](ux/README.md) · [ADR-0006](../decisions/ADR-0006-interface-design.md)

**Baseline.** The design is pinned to c47f89c448b7c7df1e81985656404ad996763ef4, which was `main` when it arrived: no drift. Its P04 and P08 dependencies are verified. Its 53 routes match `apps/server/src`.

Decisions are named by their IDs in `ux/design/Index.csv` (UX…), journeys by theirs in `ux/qa/Production.csv` (Early-T…, 9.…, 11-T…, INT-…).

## Slices

Substeps of the existing tickets. A slice with a gap (U…) starts with the gap, and its screen waits for it.

P10.1-1 to P10.1-5 ([evidence](../evidence/P10/P10.1.md)), P10.2-1 to P10.2-6 ([evidence](../evidence/P10/P10.2.md)), P10.3-1 ([evidence](../evidence/P10/P10.3.md)) and P10.4-0 ([evidence](../evidence/P10/P10.4.md)) are built, along with P10.4-1: preferences and the look of the voices, accounts and administration, practice, shared worlds, Home and recovery. Open items are listed in the evidence. See the [P10.5 audit](../evidence/P10/P10.5.md) for the thirteen destinations, rollback and sustained play.

| Slice | What | Needs | Journeys |
| --- | --- | --- | --- |
| P10.1-1 | Turns and drafts that cannot be lost, repeated or shown to someone else: scope, epochs, frozen sends, composition, full storage | | INT-01–05, Early-T03, T05, T09 |
| P10.1-2 | Tokens, themes, shell (rail, status, story, composer, inspector, bottom bar, More), Jump to latest, classic shell kept | | 9.10A, 11-T02, 11-T04, Early-T18, T22, T33 |
| P10.1-3 | Status strip complete: story date, place, who is here, reviews waiting | U01 | UX03-19–25, UX09.10.01 |
| P10.1-4 | Folding, keyboard heights, long stories in pages, reading place kept between visits | U02 | 11-T01, T02, T13, Early-T04, T16, T17 |
| P10.1-5 | Presentation registry; one item in a list, a photograph region and an accessible list | U04 | Early-T26–T29, 9.10B, INT-08 |
| P10.2-1 | Edit, versions, restore, delete, undo, branches, stop, keep | U03, U05 | Early-T06, T07, INT-06, INT-07 |
| P10.2-2 | Character and Inventory | U01, U04, U06 | 9.1A/B, 9.2A/B, Early-T10, T11 |
| P10.2-3 | Phone and Relationships | U01, U04, U07 | 9.3A/B, 9.4A/B, 11-T06–T08, Early-T12 |
| P10.2-4 | Journal, Map, World (city, plans, worlds, merging, skipping) | U01, U04, U08, U09 | 9.5A/B, 9.6A/B, 9.7A/B, Early-T13, T14 |
| P10.2-5 | Home (Assets moved to P13.3) | U05 | 9.9A/B, Early-T02 |
| P10.2-6 | Card, persona, preset, prompt inspection | U11 | Early-T34 |
| P10.3-1 | Preview in words, sources, correction, review queue | U06, U12 | INT-09–11, Early-T08, 11-T12 |
| P10.4-0 | A story as a file and back, backups on Home (brought forward by the owner) | U10 | 11-T11, part of Early-T25 |
| P10.4-1 | Tutorial, appearance and formatting, notifications, owner screens, accounts | U13, U14 | Early-T01, T19–T21, T25, 11-T09–T11, INT-12, INT-13 |
| P10.5 | Gate | all | Early-T36, 11-T14, T15, INT-14 |

`UI-EXT-01` is P10.1-5 for the boundary and P12 for authoring, installing from the app, and marks that are not rectangles. Early-T35 (old saves) does not apply ([ADR-0007](../decisions/ADR-0007-no-old-saves.md)); Early-T23 belongs to P11, Early-T24 and T30 to P12, 9.8A/B and Early-T15 (pictures) to P13.3. INT-07 is met by there being no Continue.

## What the engine lacks

Most of the rules exist in the modules. What is missing is mainly the way out: `GET /stories/{id}/view` carries people, things, places and minutes, and `city`, `plans`, `reviews`, `world` and `skip` have their own routes. Nothing else of a story's state can be read by a screen.

| Gap | Missing | Blocks | Slice that adds it |
| --- | --- | --- | --- |
| U01 | **What one character may know.** Closed for here and now by P10.1-3: the view carries only what the player's character sees or has on them, and their scene (rules in `packages/modules/src/pov.ts`, [API](API-SPECIFICATION.md)). P10.2-2 added what is theirs out of sight, as last known, and what they know, think and remember about someone here (`packages/modules/src/known.ts`). P10.2-3 added whom they know, what is on their phone (`contacts.ts`), what they have with each other (`ties.ts`), a page for people out of sight, and the pages they run with their money (`pages.ts`). P10.2-4 added the rest of what they know and what they lived through (`journal.ts`), the places they have found (`map.ts`), and the world as it is told to them (`world.ts`). Still missing: whose name they have learned (the engine does not record it), and an owner's view of everything for corrections | Every gameplay screen | P10.1-3; the rest P10.2-2 to P10.2-4, P10.3-1 |
| U02 | Closed by P10.1-4: the view and `GET /stories/{id}/lines` give a long story in parts. (Was: the view sends the whole of it) | 1,000 and 10,000 turn targets | P10.1-4 |
| U03 | Closed by P10.2-1: Alternate timeline creates a branch of its own (`POST …/lines/{line}/again`), and a reply names the ones beside it. (Was: alternatives of one reply. Continuing a reply: not wanted, owner, 28 December 2026) | Alternate arrows, choosing between replies, Rewrite reply for the latest generated narration | P10.2-1 |
| U04 | Closed for things by P10.1-5 (`GET /stories/{id}/things/{thing}`, `op: act`): owner, holder, what it is in, the line it came from, what can be done and why not. P10.2-2 added people by id, everything at once, and wearing, taking off, putting in, taking out, lending and giving back. Still missing in the engine: outfits saved by name, using a thing as an action of its own, giving something away for good by hand, and splitting a stack from the page. (Was: no record by ID) | Inventory, photographs, any detail panel | P10.1-5, P10.2-2 |
| U05 | Closed for branches by P10.2-1 (listing, naming, comparing, putting away, switching), for stories by P10.2-5 (`PATCH` and `DELETE /stories/{id}`, last played, `resume`) | Branch picker, Home | P10.2-1, P10.2-5 |
| U06 | Closed for things and people by P10.2-2: each fact names the reply it came with, or that it was set by hand or came with time. Since P10.3-1 it can be put right from there. The source identifies a line. P10.5 shows current words, flags edits and opens earlier versions for comparison. Which revision originally established the fact remains unknown. (Was: ordinary facts carry no source) | "Where did this come from?", correction from a fact | P10.2-2 |
| U07 | Closed by P10.2-3: messages and calls (`GET /stories/{id}/phone`, module `phone`), fan pages, requests, sponsors, payouts and accounts (`GET /stories/{id}/pages`, media 1.1.0 for a post at a set time). Not built: choosing which file of several goes up (the latest take does), a recorded owner of a page, handing in a request or a sponsor's post by hand (it happens in the story), a screen for the autopilot's queue; dates of accepted requests and sponsors came to the calendar with P10.2-4, and so did the least a fan page needs during a skip without autopilot; texts wait for reception (they still arrive), calls started by a campaign's rules, quiet hours (P10.4-1) | Calls | P10.2-3 |
| U08 | Closed by P10.2-4: private notes with tags, people, a marked line, a reminder in story time, pinned and done (`PUT /stories/{id}/notes/{note}`); the narrator learns of one only when told. (Was: private notes, bookmarks, tags) | Journal | P10.2-4 |
| U09 | Closed by P10.2-4: travel 1.1.0 keeps the player's trip under way minute by minute (stopped, gone on with, turned back), and `GET /stories/{id}/map/routes` compares the ways there. News with corrections, public dates and what is followed: `GET /stories/{id}/around` with city 1.2.0. Joining, leaving and merging are on the owner's Shared world page (P10.4-1c). Labelled spots on a photograph (UX09.06.10) are in Library under Assets. (Was: a trip that can be interrupted and resumed, and a route comparison to read) | 9.6B, Map | P10.2-4 |
| U10 | Pictures: storage, import, versions, permissions, jobs. (Export of a story and restoring it as a copy: closed by P10.4-0) | Assets, photographs | P13.3 (ADR-0006 C4) |
| U11 | Closed by P10.2-6: cards, personas and presets in versions for each account (`/library`), taken into a story part by part (`POST /stories/{id}/cast`, module `cast`) or put under its settings (`PUT …/ai/preset`), and what a reply was given (`GET …/given`). Not built: comparing two replies' prompts, reading a card from a file, choosing another existing character as the one played | Those three screens | P10.2-6 |
| U12 | Closed by P10.3-1: every preview also comes in words, written from what the player's character can tell before and after (`packages/application/src/wording.ts`). (Was: previews answer with raw events, which a page must not show) | Every confirmation of a change | P10.3-1, pulled forward to the first screen that changes something |
| U13 | Closed for an account by P10.4-1: `GET` and `PATCH /me/preferences`. Text size and what else depends on the screen or keyboard stays on the device; a story's own settings are its Storyteller page. (Was: a place for preferences on the server) | Settings that follow the account | P10.4-1 |
| U14 | Closed by P10.4-1: `/admin/accounts`, `/admin/server` and the page Administration. Server shows up to 30 recent successful actions since startup. Connections support provider options. Parties (P11), content (P12), updates and persistent history remain separate. (Was: accounts and administrators from a command on the server only) | Administration | P10.4-1 |

Since P10.2-5 a story started from the app has every module at its newest version (`full`), unless something smaller is chosen. P10.4-1c adds section ordering and hiding, optional automatic resume and trash expiry. Campaign Studio supports restarting a playtest (P12). Library includes private pictures in Assets (P13).

U01 is also a rule of this repository (CLAUDE.md, invariant 2). Before stories are shared (P11) one more way out must be closed: a refused or previewed command answers a player with names and raw events that are not filtered.

## Only the owner can test

These stay open until someone runs them; the simulated sizes do not stand in for them: a real folding phone and its keyboard (11-T03), NVDA, TalkBack and VoiceOver (11-T05), iOS Safari, five first-time players (Early-T01; also P16.4).

## P10.5 audit

The fold check now forces a scroll under the modal and verifies the passage on return. [Ten tested destinations and three dependencies](../evidence/P10/destinations.csv) account for all thirteen. INT-14 passed in clean CI. The [prior 11-T14 hour](../evidence/P10/P10.5-hour.txt) needs repeating after the runtime changes. Both readers offer a draft comparison. The workspace also offers a separate receipt check for an interrupted reply. Account changes invalidate older reads. The [state audit](../evidence/P10/states.csv) has 182 observed cells, 42 deferred to later phases and seven inapplicable. The [50 follow-up checks](../evidence/P10/focused-states.csv) are included in the clean run. Browse [fixtures and state evidence](../evidence/P10/gallery.html) locally. The [gallery](../evidence/P10/gallery.md) now includes 200% text, forced colours, RTL, reduced motion and combined recovery examples. Other variants remain open. P10.3 and P10.4 have offline evidence for their parent criteria. The five-player study remains open.

## Recording

Results go to `evidence/P10/`, never into `docs/ux/`. A prototype pass is not a pass here: every journey starts untested.

## P11.1 | Parties

The account bar opens /parties. A GM starts from an owned story. Party pages use /parties/{storyId} and read their own projection. Players get their own action form and a readiness roster. The GM sees the controls and submitted words. P11.1 established the lock. See the subsequent round controls below. The historical P10 gallery and its deferred party rows remain scoped to the P10 build. U01 still applies before exposing story command previews to additional players.

## P11.2 to P11.4 | Round controls and transcript

The Parties page has round rules, optional invitation by ID, standing actions and a shared briefing. The GM resolves against a frozen roster and reviews the shared and individual versions. A separate publication action follows approval. Players receive approved replies in their own transcript. A five-second refresh and Check again reconcile changes. Full history is paged by the recipient cursor. The owner can start the next round after publishing or cancelling. The old P10 gallery reflects the earlier build.

## World Studio

Library links to /library/worlds. The [P12.1 journey](../evidence/P12/P12.1.md) exercises a standalone setting, draft recovery and version review. Campaign Studio remains under P12.2.

## Campaign Studio

/library/campaigns is linked from Library. The creation path covers guided setup, branches, nested room objects, module review, temporary play and reviewed export or install. [Evidence](../evidence/P12/P12.5.md) separates automated Early-T24 and Early-T30 coverage from the nondeveloper gate.

## P13 assets and reconnect

Library links to /library/assets. Recent records have purpose filters, version selection, archive, dimming, a text view, private download and relinking. Label coordinates are percentages of the uncropped picture. The ordered list remains available in safe start and without the file. A picture cannot create a story fact. Local voice transcripts remain drafts. The [P13 journeys](../evidence/P13/P13.5.md) cover G10, 9.8A/B and Early-T15. In P14 Assets can pin a campaign edition. Home previews pictures, missing captions, isolated worlds and the campaign before import. Administrator backup retries reuse the request key on the same page.

## Original story packs

Both shells use the owner Modules panel. [Story packs](STORY-PACKS.md) lists content, switchable and narration editions. Choices belong to the current branch. Draft adds text to the composer. Record commits an action immediately.

## Start Campaign

Home, Library and approval in Studio lead to the same [campaign setup](START-CAMPAIGN.md). Default to isolation and show the role, pairing, module pins, permitted changes and validation summary before launch. The Modules panel offers live campaign actions and playtest controls. Start Again keeps the current story.

## Reading panel responsiveness

Keep the positions of Reading controls stable during normal preference saves. Apply choices locally while the account request is pending. Opening a desktop panel or changing unrelated preferences should reuse the transcript when its inputs are unchanged. The composer must refresh its keyboard hint when Enter preferences change. The long-story browser regression holds the save request open while toggling device options and checks both control position and document-level style changes. Set CN2_READING_TIMINGS=1 to log synchronous click and layout times for diagnosis.

## Device themes

Reading saves Colours immediately for the signed-in account in this browser profile. Each device keeps its cached theme. A new browser or one with cleared site data starts with Follow the device. The app ignores older account-wide theme values and does not send theme changes. Back to the standard look resets the theme here. Line spacing and voice styles still follow the account.

## Transcript boundaries

Player lines use a right-hand accent with the same left text alignment as narration. Reading lets each player set the outside space above and below their messages independently on this device, from 16 to 96 CSS pixels in steps of 8. Changes appear immediately in the story. Back to the standard look restores 48 pixels on each side. Both edges retain a thin horizontal divider and 16 pixels of inside padding. Sent, streaming and saved player messages share these boundaries.

## Story diagnostics

[Story diagnostics](STORY-DIAGNOSTICS.md) loads on demand inside Storyteller and To review. Keep current review actions separate from read-only decision history. Slow browser signals are held in the owner workspace only until the story closes.
