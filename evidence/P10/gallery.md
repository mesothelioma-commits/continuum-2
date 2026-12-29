# Early-T36 | Development gallery

These are real screens from the synthetic browser suite. Run with CN2_SHOTS pointing to an empty local folder to inspect additional sizes. The suite exercises the production components through their public interactions. Paths below are relative to apps/web/src. Test names are relative to apps/web/test and end in .spec.ts.

Open the [offline gallery](gallery.html) from the checkout. Search the component name, state or test. Combine a search with the evidence selector, expand the states and follow the source, suite or full-size image link. The index includes the 20 implemented families and three later dependencies. Inputs come from the component signatures. Events and expected results come from the design contract. Each family has a manual exercise below.

Rebuild with `python -I tools/p10/gallery.py --write` after changing the matrix, fixtures or captions. Run the same command without the flag to detect drift. Run `node tools/p10/gallery_check.mjs` separately from other browser checks. It opens the local file offline, exercises keyboard and combined filters, decodes all captures, then expands the full index at four widths with standard and doubled text.

Visual coverage remains incomplete. The full set of visual variants from 03-Design-System.md has not been captured per family. The states suite exercises session change during load, selection across a stale refresh and a lost reply during disconnection. Read-only chips, source links and diagnostic cards have no save action. Send status reports a result and has no selectable value. These account for the seven inapplicable cues in [11-T15](states.csv).

| Family | Example and interaction | Test or dependency |
| --- | --- | --- |
| Shell | App.tsx binds the signed-in account. Sign out with a draft and return. | workspace |
| Navigation | shell/Workspace.tsx opens a panel and returns focus with Back. | workspace |
| Button | Home.tsx moves a section up. Check the visible order. | shared |
| Selection | story/Shared.tsx requires each conflict to have an allowed resolution. | shared |
| Form | Home.tsx takes the trash duration and waits for confirmation. | shared |
| Text editor | Type an offline draft, reload and reconnect. | story |
| Data view | Journal filters by person and restores the source position. | journal |
| Chart | Map route drawing and equivalent list. Other chart variants untested. | map |
| Overlay | Find or do opens by shortcut and dismisses by keyboard. | library |
| Story message | Move between replies and restore the prior branch. | branches |
| Composer | Resize while typing and check selection. | long |
| Send status | Follow an interrupted turn into the other shell. | picture INT-14 |
| Character chip | Open a nearby person from the strip. | workspace |
| Gameplay record | Follow worn clothing from Character to Inventory. | character |
| Source drawer | Locate a line, inspect versions and return to the fact. | source, corrections and journal |
| Change review | Preview a correction, move the item elsewhere and try the old approval. | corrections |
| Confirmation | Cancel a proposed change and compare the original. | corrections |
| Party roster | Seats require multiplayer. | P11 |
| Asset thumbnail | Library requires picture storage. | P13.3 |
| Diagnostic card | Open server health and check access after losing administration. | admin |
| Photo region | Choose a marked item by its equivalent text row. | picture |
| Studio canvas | Requires authoring tools. | P12.1 and P12.2 |
| Notification | Open news and clear its mark. | world |

## Home and Shared world

![Arranged Home](gallery/home-390x560.png)
![Merge choices](gallery/shared-390x560.png)

## Recovery

![Standard presentation with a draft](gallery/safe.png)

## Current facts and corrections

![Character](gallery/character-390x560.png)
![Correction](gallery/changes-390x560.png)

## 11-T15 | Recovery and access

Run states.spec.ts with CN2_SHOTS. The tests hold selected HTTP responses and observe the real controls before releasing each request. Viewer and denial responses are simulated on a disposable installation. The tests do not change a real account.

| Action | What to check | Capture |
| --- | --- | --- |
| Start another draft while a send waits | Send stays disabled until the first answer | [Waiting](gallery/waiting.png) |
| Refuse that turn | The two texts remain separate until combined by hand | [Refused](gallery/refused.png) |
| Lose a send response | The original command ID is checked before retry | [Checking the receipt](gallery/receipt.png) |
| Block writes and clipboard access, then go offline | The page and Connection agree the draft is at risk | [Storage and offline](gallery/storage.png) |
| Change access to read-only | Existing text remains selectable, sending stays disabled | [Workspace](gallery/reader-new.png), [classic](gallery/reader-classic.png) |
| Approve a correction | Show the saving status, prevent a second approval, then undo | [Saving](gallery/applying.png) |
| Fail a server check | Loading ends and a retry is offered | [Retry](gallery/diagnostics.png) |

## Text, keyboard and direction

The same story and draft are retained while changing dimensions. Chromium emulates reduced motion throughout this sequence. The second capture doubles the root font size. The third sets document direction to RTL and checks English and Hebrew draft directions. This does not establish translation or native input support.

![Keyboard focus in forced colours at 390 by 844](gallery/forced.png)
![200 percent text at 824 by 618](gallery/large.png)
![RTL layout with Hebrew input](gallery/rtl.png)

## Following sources and comparing words

In source.spec.ts the scripted turn supplies real lines. The item response attaches a synthetic source. The disconnect is simulated. At 1280 × 720 the item stays open. At 390 × 844 the item closes to make room for the passage. The comparison uses a second write through the story API.

![Lookup in progress with Cancel and keyboard focus](gallery/source-pending.png)
![Offline source marked as a saved copy](gallery/source-offline.png)
![Edited source and Compare versions on a narrow screen](gallery/source-revised.png)
![Competing words, local draft and disabled Save](gallery/source-comparison.png)

## Connection and turn recovery

The scripted workspace at 1280 by 720 keeps both saved lines visible when the tool refresh fails. A full read restores the strip. The expanded receipt gives an outcome without repeating the prose. Both captures were reviewed. These are two additional Early-T36 examples.

![Saved lines and a retry after the tools failed to update](gallery/stale-tools.png)
![Connection with a saved turn receipt and a separate refresh button](gallery/turn-receipt.png)

## Review and interrupted turns

These four examples were captured with scripted data during the 00f4696 interface batch, before the status regions received distinct accessible names. The folded strip collapses the location and retains the people count. On a narrow screen the line editor keeps the revision action below the text. The selected review shows the prior and proposed holder together. At desktop width a stopped reply, returned turn and newer draft remain separate.

![Folded empty story with a compact location and people count](gallery/strip-cover.png)

![Editing a reply at 320 pixels with Save disabled before changes](gallery/line-narrowest.png)

![Selected review with Apply and Cancel at cover size](gallery/decide-390x560.png)

![Unfinished reply with returned words and a separate newer draft](gallery/stopped.png)
