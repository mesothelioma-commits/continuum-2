# Early-T36 | Development gallery

These are real screens from the synthetic browser suite. Run with CN2_SHOTS pointing to an empty local folder to inspect additional sizes. The suite exercises the production components through their public interactions. Paths below are relative to apps/web/src. Test names are relative to apps/web/test and end in .spec.ts.

Coverage is incomplete. Screenshots show selected examples. The full variant gallery requested in 03-Design-System.md, including RTL, forced colours, 200% text and combined transition states, is still open. See [11-T15](states.csv) for the individual observations and gaps.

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
| Source drawer | Locate a line and return to its fact. | corrections and journal |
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
