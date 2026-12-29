# Flagship application and design system

[Kit index](../README.md) · [Execution order](DEVELOPMENT-ROADMAP.md)

The owner's design ([docs/ux](ux/README.md)) is the detail behind this page and wins where the two differ, within the limits of [ADR-0006](../decisions/ADR-0006-interface-design.md). Order of work and gaps: [UX-INTEGRATION](UX-INTEGRATION.md).

**As built (P10.2-3, third part).** The phone opens the pages the character runs and their bank (`present/Pages.tsx`). A page has Summary, Content, Inbox, Audience and Earnings. Inbox keeps paid requests, sponsors and private messages apart; comments are under Audience. Before something is posted the form says in full what goes up, where, when, for whom and for how much, which file, who is in it and what they agreed, and what the page keeps. A post is Scheduled, Posted or Did not go up, in words, with the reason. Earnings tells expected, held, ready to cash out and paid out apart. The bank shows each account with its lines and where each came from. Both say that this is the story's money and reaches no real site or bank. Half-written answers are kept on the device. The number on Phone counts requests and sponsors that wait; it can be switched off on its own.

**As built (P10.2-3, second part).** Relationships (`present/Relations.tsx`) lists the people the character knows: here, recent (the last seven story days), pinned (on the device) or all, with their status, when they last met or spoke, the next thing agreed, and a number for what waits for an answer. A person's page has Talk (writes in the box, sends nothing), Message or call, and Character, then meetings, agreements, go-aheads, things lent and firsts, each with where it came from. Yes, No, Maybe, Another time and Step out of it count at once and only for the character. The character's own limits stand apart from likes and dislikes, which are folded and said to be no yes to anything. Character has a page for people out of sight too, and says so.

**As built (P10.2-3, first part).** Phone (`present/Phone.tsx`) has Messages and Calls, and a page for each contact. A message is written in a box of its own for that contact and branch; the story's draft has no part in it. While it is on its way it has a dashed frame. If the answer is lost the page says that it is not known whether it was sent and offers Try again, which never sends it twice; if it was refused, the words are back in the box with the reason. "No reception here" is the story's and "This device is offline" is the device's; they are never one message. A call can be made, answered, declined and ended by hand; "Go on in the story" puts words in the story's box and sends nothing. Opening a thread marks it read. News is a number on Phone (on More when Phone is not in the bottom bar) and "is calling" in the strip; both can be switched off, together or one by one, on the page itself. What is on the phone stays, and so do warnings about unsaved text.

**As built (P10.2-2).** Character (`present/Character.tsx`) and Inventory (`present/Inventory.tsx`) are in the rail, in More and, by choice, in the bottom bar. Character opens on the player's own; buttons switch to whoever is here, and a name in Scene opens that person. Overview, Body, Abilities and History (only the first two for someone else). A fact opens to how it is known, since when and where it came from, with the way to that reply; private ones are folded under a count. Something worn opens that thing in Inventory, and Back returns to the same part of the page with the focus where it was: a step further in is one step in the browser's history, however deep. Inventory finds things by name or by what they are in, shows worn things by part of the body from the skin out, and keeps the chosen view for each branch on the device. "Ask Robin for it" writes words in the box and changes nothing. The two buttons between Story and More are the player's (Reading). There are no portraits or thumbnails before pictures are stored (P13.3).

**As built (P10.2-1).** Every line has an options button (44 px) in its corner. They are one stop for Tab; the arrow keys, Home and End go between them. It opens This line (`story/LineOptions.tsx`): new words here or on a new branch, earlier words, another reply, a branch from here, the turn taken back, the line taken out. Each says beforehand what happens to the lines after it, and half-written words are kept on the device. Under a reply with others: arrows and "2 of 3". At the end of the story: Another reply, and the undoing of the last thing done by hand. Branches (`story/Branches.tsx`) is in the rail and More. Stop appears beside the box while a reply is written, never in the place of Send. What a stopped reply had is shown in a dashed frame as not in the story, to keep or leave out; nothing offers to continue it.

**As built (P10.1-5).** `present/`: a thing's list, picture and own page (`Things.tsx`), the picture (`Picture.tsx`), its geometry (`geometry.ts`), and what a replaceable look may contain (`packs.ts`). The list is always there, and is the large enough way to everything a picture marks. A look describes one slot and nothing else: the shell, status, review, permissions and the thing's own page are the app's. It is given names and ids and answers with the one chosen. Refused or failing, it is off for the visit, with its reason and the version before; `?safe` in a story's address starts without reading any. Nothing in the app makes or installs one yet (P12), so nothing offers to.

**As built (P10.1-4).** A story opens where the account was reading on this device, or at its end. Lines are fetched ahead of the reader in both directions, and by the buttons at either end; the passage in front of them does not move when lines, a panel, a fold or another text size change the layout. The height an on-screen keyboard leaves is taken once, from the visible part of the page (`--app-h`).

**As built (P10.1-3).** The status strip (`shell/Strip.tsx`): time, place and people, in an order the player sets under Reading; then what waits for review (owner) and the connection. Each opens its detail: Scene (`story/Here.tsx`), To review (`story/Waiting.tsx`, for reading only until P10.3-1), Connection. Under 720 px the words shorten and the full ones stay in the accessible name. Story dates carry no time zone (`story/when.ts`).

**As built (P10.1-1, P10.1-2).** `apps/web/src/`: `protocol/` (client and what is kept on the device), `shell/` (workspace, panels, preferences), `story/` (transcript, voices, composer, tools). `tokens.css` is generated from the design's tokens: `node tools/gen-tokens.ts --write`. The rail and the bottom bar offer only what works; the rest is named in More. Theme, text size, line spacing and hand are kept per account on the device. `?shell=classic` opens the first shell for that tab, `?shell=new` returns.

## Interaction principles

Put the story, current speakers and player choice first. Keep debugging tools behind source links. Show a concise clock, location, present characters, connection and pending review count. Always distinguish a draft, submitted action, committed action and incomplete response. Never replace a player draft after a background refresh.

| Destination | Primary action | Required secondary or recovery action |
| --- | --- | --- |
| Home | Resume a campaign | Choose branch, import, inspect last save |
| Story | Read and act | Edit, alternate, view context, review changes |
| Character | Inspect condition and progression | Trace source, configure portrayal |
| Inventory | Use, lend or move | Show owner, holder, layering and history |
| Phone | Call, message or use in-world services | Offline and unanswered states |
| Map | Find a route | Accessible place list and travel cost |
| Journal | Inspect objectives and memories | Resolve contradictions, filter timeline |
| Relationships | Review known contacts and agreements | Respect viewpoint and hidden information |
| World | See authorized public developments | Inspect source and effective date |
| Assets | Manage pictures and references | Resolve missing assets or cancel jobs |
| Campaign Studio | Build and playtest a scenario | Validate, version, export and revert |
| World Studio | Design locations, calendars and rules | Preview cross-campaign effects |
| Administration | Manage users, models and backups | Revoke, diagnose, pause and restore |
## Layout and components

Use 4/8/12/16/24/32 px spacing tokens, adjustable reading size and line height, semantic surface/ink/accent/positive/warning/error colors and visible focus rings. Target 4.5:1 body-text contrast and 44 px touch controls. Pair color with labels. Keep prose width near 65–80 characters. Support high contrast, reduced motion, zoom, safe areas and keyboard-only access.

Desktop uses collapsible navigation, centered story and optional inspector. Tablet uses one overlay panel. Phones prioritize story and composer, bottom navigation and a More sheet. Preserve scroll anchors while paging. Offer a return-to-latest action. Keep the composer usable above the soft keyboard. Screen readers announce completed chunks or statuses without flooding on every token.

Define app shell, story bubble, composer, character chip, pending state, source drawer, revision diff, confirmation sheet, party roster, asset thumbnail and diagnostic card. For each, specify loading, empty, offline, unavailable, denied, conflict, partial and recoverable error states. Never display a cached private projection while switching users.

**Onboarding** — Offer a mock tutorial with a key transfer, time change, secret and correction. Then configure connection, profile, accessibility and first backup. Five new users should attempt first play, identify the holder, correct a fact, resume and find recovery guidance. Target four of five unaided in ten minutes and all five able to tell when live generation is enabled.
