# Typed API and external adapters

[Documentation](README.md) · [Roadmap](DEVELOPMENT-ROADMAP.md)

## Transport

Generate OpenAPI from shared schemas and generate client bindings in CI. Start with HTTPS JSON under /api/v2 and resumable server-sent events for reads. Use WebSockets only for justified presence or bidirectional interactions. Browser writes use authenticated sessions with CSRF protection. Adapters use revocable scoped grants. Never trust a supplied account, role or actor without membership validation.

| Method and proposed route | Contract | Required test |
| --- | --- | --- |
| GET /capabilities | Protocol range, modules and safe availability | No secret fields |
| POST /stories | Create from pinned template and ruleset | Repeat key returns same story |
| GET /stories/{id}/view | Authorized projection, cursor and head | No data from other stories |
| GET /stories/{id}/messages | Opaque before cursor and bounded page | Changed revision forces reload |
| POST /stories/{id}/turns | Input, occurrence, expected revision, command key | Disconnect and resend exactly once |
| GET /stories/{id}/events | Authorized SSE with Last-Event-ID | Gap forces safe snapshot |
| POST /turns/{id}/alternatives | Parent input revision and manual reason | Alternate never overwrites a sibling |
| POST /revisions/{id}/changes | Edit, hide, remove or select with revision proof | Changed attached action refuses stale removal |
| POST /reviews/{id}/preview | Resolve target from stored review plus proposed changes | Matches apply at same head |
| POST /reviews/{id}/apply | Preview token, version and exact proposal | All-or-nothing validation |
| POST /branches/{id}/fork | Source sequence and world horizon | Immutable parent |
| PUT /stories/{id}/party | OpenParty with commandId, expectedHead and party name | Story owner becomes GM |
| GET /parties | PartyList of accessible parties | Names and GM flags for this account |
| GET /parties/{id} | PartyView with readiness and role-specific words | GM or current seat only |
| POST /parties/{id}/submissions | PartySubmission with roundId, seatId, epoch, seat revision, commandId and words | Own seat before lock |
| POST /parties/{id}/join | PartyJoin with a public label | Signed-in account, joining enabled, capacity and ban checked |
| POST /parties/{id}/leave | PartyLeave with seatId | Current seat only |
| POST /parties/{id}/standing | PartyStanding with seatId, epoch, revision and text | Own standing action before lock |
| GET /parties/{id}/feed | PartyFeed after an exclusive numeric cursor, up to 50 results and more flag | Own seat only. GM defaults to public receipts and can request as=seat for a seat they occupy |
| POST /rounds/{id}/actions | PartyControl with commandId and revision. See the action list below | GM, with expectedHead for lock and reopen |
| POST /imports | Staged manifest, mode and source version | Dry run cannot mutate live history |
| POST /exports | Scope and asset policy | Download requires current permission |
| GET /jobs/{id} | Progress, pending prerequisites and error code | Deferred is distinct from complete |
| GET /admin/server | Storage, disk space, background work and optional `activity` (up to 30 recent successful operations on this instance, newest first, each with action category, ISO time `at` and caller-relative boolean `you`) | Administrators only |
### Example turn

```http
POST /api/v2/stories/11111111-1111-4111-8111-111111111111/turns
Content-Type: application/json
Idempotency-Key: ddc2663b-4d17-4df2-9da6-c1fd9a469019
If-Match: "branch-42"

{"actorId":"22222222-2222-4222-8222-222222222222","text":"I return the borrowed key."}
```

Return 202 with a durable receipt, turn ID, current state and authorized event cursor. Reuse the same receipt for identical retries. Errors include stable code, safe message, trace ID, retryability and row-level details. Use 400 for malformed requests, 401 for expired authentication, 403 or non-disclosing 404 for denied access, 409 for conflicting keys, 412 for stale revisions, 422 for domain refusal and 503 for unavailable dependencies. Never send raw provider errors to players.

### As built (P04, P05)

The routes in use today, under `/api/v2`. Each change names `expectedHead` (`s<seq>@<branch>`, the version it was made against: the branch and its head) and a `commandId`. Every response gives heads in this form; a bare `s<seq>` (protocol 2.0) is accepted on the wire but always answered as stale. A retry with the same id and body answers `{head, duplicate: true}` from the receipt, even if the line it changed was deleted or the story moved on since; the same id with a different body is 409; an old head is 412 with the current head; while a reply is being written a change is 409 `busy`.

| Route | Body | Effect |
| --- | --- | --- |
| POST /stories | `title`, `template` (`full`, `blank`, `bare`, `mug` or `practice`), with `full` also `start` (`you`, `persona` with its `id` and `version`, `place`, `at`) and `world` (an `id` with `mode` shared or readonly, or the `name` of a new one); optional `Idempotency-Key` header | A story with a main branch; `full` has every module of this build at its newest version, and the caller's standard preset if they chose one; `practice` provides a scripted story without AI (view field `practice.done` lists observed steps, `practice` is null otherwise), `mug` adds Robin, Sam and a mug held by Robin, written with the story. The same key with the same body returns the first story; with another body, 409 and nothing changes |
| GET /stories | | `stories` (last played first; `playedAt`, `pinned`, `archived`, the current branch and how many), `trash` (the owner's, with how much is in each and `goes`, the earliest deletion timestamp or null), `trashDays` (null by default), `resume` (where the newest that is not archived was left, as far as its character knows) |
| PATCH /stories/{id} | any of `title`, `pinned`, `archived`, `trashed` | The story as listed. Pinned and archived are each member's own; title and trash the owner's (422 to others). 422 while a reply is written or time is skipped, for `trashed` |
| DELETE /stories/{id} | `title`, written out | 204: deleted for good, with everything in it. Only from the trash and only with its title (422) |
| POST /stories/import/check | a file from `export` | What bringing it back would do, and nothing written: what is in it, `same` (stories here it is a copy of, or that were made from it), `unknown` parts that would be left out. 422 as for `import` |
| GET /stories/{id}/view | `lines` (1 to 1,000), with `from` or `around` (a line's id); nothing: every line | Branch, head, what this member may know of the world, the scene, how many decisions wait, lines with their current revision, any running reply (see "What a page may know") |
| GET /stories/{id}/lines | `lines`, and `before` or `after` (a line's id) | The lines next to one the page has |
| GET /stories/{id}/things | | Everything the player's character can tell about: worn, carried, near, and theirs elsewhere (`group`), each with where it is and whether it is lent |
| GET /stories/{id}/people/{person} | | Someone as the player's character knows them: themself, someone here with them, or someone they know who is not in sight (`here: false`, `met`: when they were last together, and only what the character has in mind); 404 for anyone else |
| GET /stories/{id}/phone | | The character's phone: `reception`, `on`, `threads`, `calls` and `people` they know; `phone` is null in a story without one; 404 for anyone who is not a member |
| GET /stories/{id}/relationships | | The people the character knows, each with what they are to each other, agreements, meetings, go-aheads, things lent and firsts; and the character's own limits. 404 for anyone who is not a member |
| GET /stories/{id}/journal | | What is coming, the character's goals, threads the story named, the account's own notes, and what the entries can be narrowed to (people, places, first and last day). 404 for anyone who is not a member |
| GET /stories/{id}/journal/entries | `part` (lived, known), `lines` (1 to 200), one of `before`, `after`, `around` (an entry's id), and `kind`, `who`, `place`, `thing`, `by` (story, hand, time), `from`, `to` (days), `q` | A stretch of entries, oldest first, with how many that fit lie before and after; `gone` when the entry asked about is not there any more |
| GET /stories/{id}/map | | The places the character has found (what each is in, point, outline, hours now, who is seen there, whether they can step straight there), plans, streets, the trip under way with what stopped it, and who is with them |
| GET /stories/{id}/map/routes | `to` (a place), `with` (people, comma-separated) | The ways there, the fastest that can be taken first: minutes, price, arrival, why not, and what it would mean. 404 for a place they do not know of |
| GET /stories/{id}/around | | The world as the character can know it: `matters` (each with its versions, newest first), `lines`, `shut` places, public `dates` of the next 21 days, `coming` (their own), what this account `follows`, `fresh` versions, `alerts` and `pages`. 404 for anyone who is not a member |
| PUT /stories/{id}/around | `follow` (`key`: `matter:`, `line:`, `place:` or `event:` and an id; `on`), `seen` (ids of versions) | This account follows something or stops, and has seen these; answers like GET. Asked again it comes to the same. 422 past 200 followed things |
| PUT /stories/{id}/notes/{note} | `rev` (0: a new one), `text`, `tags`, `who`, `line`, `remind`, `pinned`, `done` | The account's own note, saved over the version it was written from. The page makes the id, so asking again saves once. 409 with `note` when it was changed elsewhere |
| DELETE /stories/{id}/notes/{note} | | 204. What the narrator was told of it stays until it is taken back |
| GET /stories/{id}/pages | | The pages the character runs (`pages`: posts, what is set to go up, comments, messages, paid requests, sponsors, money), what is made and not posted (`drafts`), whether a post can be set for a time (`canSet`), and their `bank` (accounts with their lines, what they owe, bills). 404 for anyone who is not a member |
| GET /stories/{id}/things/{thing} | | One thing: what it is, whose, where, the line that last said where, and what the player's character can do with it or why not; 404 for one they cannot know of |
| POST /stories/{id}/world | `op: act` with `thing`, `act` (give, take, drop, wear, remove, stow, lend, return) and, to give, stow or lend, `to`; `op: text` with `to`, `text`; `op: call`, `answer`, `decline`, `hangup` or `seen` with `to` (a contact's `key`); `op: respond` with `deal`, `say` (yes, no, maybe), `op: withdraw` with `deal`, `op: reply` with `ask`, `say` (yes, no, later) and for later `at`, `op: revoke` with `goAhead`; `op: post` with `project`, `page`, `access` (ppv, subscribers, free), `priceCents`, `title` and `at` (null: now), `op: unpost` with `project`, `op: cashOut` with `page`, `op: pageSeen` with `page`, `what` (comments, inbox), `op: answerFan` with `page`, `item`, `text`, `op: request` with `page`, `request`, `op: goal` with `goal` (null: a new one), `title`, `motive`, `deadline`, `state` (open, paused, done, dropped), `why`, `op: move` with `to`, `op: setOut` with `to`, `by`, `with`, `for` (minutes until a stop, null: none) and the `minutes` and `cents` that were shown, `op: travelOn` with `for`, `op: standStill`, `op: turnBack`, `op: thread` with `thread`, `state`, `op: tell` with `note`, `how` (when, always; null: forget it) and `op: sponsor` with `page`, `deal`, both with `say` (accept, decline, counter) and for counter `cents`; `op: transfer` with `item`, `to`; or `op: advance` with `minutes` | A world event |
| POST /stories/{id}/lines/{line}/revisions | `text` | A new revision of the line |
| GET /stories/{id}/lines/{line}/revisions | | Every revision of the line in the current branch, oldest first |
| POST /stories/{id}/lines/{line}/restore | `revision` | A new revision with an old revision's text; a revision from another branch is refused |
| POST /stories/{id}/lines/{line}/delete | | The line is hidden by an event (undoable) |
| POST /stories/{id}/undo | `seq` | Undoes that event; aimed at an undo, redoes |
| POST /stories/{id}/forks | `commandId`, `expectedHead`, `atSeq`, `makeCurrent` | A new branch from the current one; the parent is unchanged. Answers `{branchId, head, duplicate}`: 201 for a new branch, 200 for a retry (the same branch), 409 or 412 as other changes |
| POST /stories/{id}/lines/{line}/again | `commandId`, `expectedHead` | Another reply to the turn this reply answers, on a new branch that begins just before the turn. 202 with a turn's receipt; followed like any turn. The first reply and all that came after it stay on their branch |
| GET /stories/{id}/branches | | The branches in the order they were made: number, name, whether put away, current or made for another reply, own lines, the words each begins after and ends with |
| POST /stories/{id}/branches/{branch}/current | `expectedHead` | Goes on with that branch; one that was put away is taken out again. 409 while a reply is being written |
| PUT /stories/{id}/branches/{branch} | `name` (1 to 80 characters, or null), `archived` | Names it, or puts it away; the one being played cannot be put away |
| GET /stories/{id}/branches/{branch}/compare | | The next 20 lines on each side after the two part, and what differs now, only as far as the player's character can tell on each |
| GET /stories/{id}/turns/{commandId} | | What became of a turn this account sent: `running`, `committed`, `discarded` (with the reason, such as `interrupted`), or 404 if the server never received it |

| POST /stories/{id}/commands | `ops`: a list of module operations | One event with all their effects, or 422 with `problems` (code, input index, field, candidates) and nothing written |
| POST /stories/{id}/commands/preview | `expectedHead`, `ops` | The planned events, the same in `words` (below) and a single-use `token` (10 minutes); nothing written to the story |
| GET /stories/{id}/corrections/things/{id} | | Where a thing can be said to be and whose, of what the player's character knows of (P10.3-1). The owner only (404 to others) |
| POST /stories/{id}/corrections/preview | `expectedHead`, `of`: a thing with what is so (`where`, `owner`, `name`, `detail`, `condition`, `count`, or `gone`), or one fact on a person's page (`id`, `fact`, `name`) with its `text` (empty: take it out) | `words` and a `token` for `commands/apply`; never the events. The owner only. 422 when it is so already, cannot be, or is not a matter of words (`fix` on each fact of a person says which); the engine's own reason is not repeated, for it can name what the character does not know |
| POST /stories/{id}/commands/apply | `token` | Commits exactly the previewed events, once, if the head has not moved; otherwise 412 or 422 |
| POST /stories/{id}/modules | `action` (`install`, `update`, `disable`, `rollback`), `modules` (`id`, optional `version`) | The whole new module set is checked and committed as one event, or 422 with the reasons; owners only |
| GET /admin/models | | Administrators see AI connections, key presence, assignments, [routing and routingRevision](AI-ROUTING.md), limits, pause and today's spending. Other members receive 403. |
| PUT /admin/models/connections | `connection`, optional `key` | Adds or changes a connection. No `key` keeps the one there; `""` removes it; a new address needs the key again |
| DELETE /admin/models/connections/{id} | | Removes the connection, its key and what used it |
| PUT /admin/models/assignments | `assignments`, optional `routing` and `routingRevision` | Replaces assignments. Changing routing requires the current revision. Conflicts return 409. |
| PUT /admin/models/limits, pause | `limits` or `paused` | Replaces limits or sets the pause (`off`, `background`, `all`) |
| POST /admin/models/trial | `confirm` and `routingRevision` | [Synthetic tracker comparison](AI-TRACKER-TRIAL.md), administrator only. Up to ten minutes. After a whitespace heartbeat, HTTP 200 contains either `TrackerTrial` or `ErrorBody`. |
| POST /campaigns/guide | `generate` or `rehearse` | [Guided draft proposals and initialization preview](AI-CREATION.md), authenticated, no install |
| GET /admin/models/calls, GET /stories/{id}/calls | | Receipts of the last 200 model calls: all of them (administrators), or one story's (its members) |
| POST /stories/{id}/stop | | Stops the reply being written; `stopped` is false when there is none. Not for viewers |
| POST /stories/{id}/turns/{commandId}/keep | `commandId`, `expectedHead` | Keeps a stopped turn's draft as the reply, once, only while the story is where that turn began; it is then read for changes. In a shared story, the owner only |
| POST /stories/{id}/lines/{line}/track | | Reads a reply again for what it changed: 202, or 422 if the line is not such a reply |
| GET /stories/{id}/reviews | | What waits for a decision: changes held back, contradictions, replies that could not be read. The owner only (404 to others), as the next three |
| POST /stories/{id}/reviews/{id}/preview | `expectedHead` | What applying it would do now, in events and in `words`, or 422 with why it still does not fit |
| POST /stories/{id}/reviews/{id}/apply, dismiss | `commandId`, `expectedHead` | Applies the stored proposal whole, or closes it. An open dismissal checks the current branch and head before writing. A proposal whose source no longer stands is refused. A decision is made once; a retry gets the first answer |
| GET /stories/{id}/traces/{key} | | A turn's account of itself (key: its attempt id) or a piece of work's (key: from the list of work): what each line of the prompt was given for, each step, correction and veto. Kept 30 days; the owner only |
| GET /stories/{id}/work | | What the engine has been doing on the current branch: each piece of work, whether it is `waiting` (and until when), `running`, `done`, `failed` or `unknown`, why, how many tries, and whether it has an account under its `key`. The owner only |
| GET /stories/{id}/ai, PUT /stories/{id}/ai | the settings | How the story's AI works (reading replies, checking, background work, reply length, `style` in the owner's words) and how many replies are unread. `from` says for each value whether it is the standard, the preset's or the story's own; `inherited` is what holds without the story's own; `preset` is the one in use and the newest version of it; `models` (the owner only) is which model does what. A value sent that is what would hold anyway follows the preset or the standard again. Members read, the owner changes |
| PUT /stories/{id}/ai/preset | `preset`: `id` and `version`, or null | Puts a preset of the owner's under the story's own settings, with its values as they are in that version. The owner only |
| GET /stories/{id}/given | `line` (a reply; without it, the next one) | What a reply was written from: the model, the room, the rules, the lines the player's character may know with whether each fitted, how many others there were (`unseen`), and each step. `sent` is false when it is built again because no account of that turn is kept. The owner only |
| GET /library | | The account's cards, personas and presets, newest version of each |
| GET /library/{id}/versions | | Every version of one |
| PUT /library/{id} | `kind`, `base` (the version it was written over, 0 for a new one), `body` | Writes the next version; the id is made by the caller. The same words again make none. 409 with the newer `item` when it was changed since. At most 500 in an account |
| PATCH /library/{id} | `archived`, `standard` | Puts it away or back; `standard`: new stories start with this preset (one at a time) |
| DELETE /library/{id} | | It and its versions. Stories keep what they took |
| GET /me | | Who is signed in, the token for changes, and `admin`: what to offer. Each request is asked again |
| GET /me/preferences | | What the signed-in account chose in the app (P10.4-1): `rev` (0: nothing yet) and `chosen`. There is no address for anyone else's |
| PATCH /me/preferences | any of `theme`, `leading`, `strip`, `pins`, `news`, `keys`, `voices`, `marks`, `home` (order, hidden, last), `trashDays` (1 to 3650 or null to stop automatic deletion) | Each one named is replaced, null takes it back to the standard, the others stay. Never a conflict: two devices that change different things keep both, and the later of two changes to one thing counts. An unknown name is 400 |
| PUT /me/password | `current`, `password` (10 or more) | A new password for one's own account. A wrong `current` is 422 and counted: 429 after ten in a quarter of an hour. This session goes on, every other one ends |
| DELETE /sessions/others | | Ends every other session of this account |
| GET /admin/accounts | | Every account: name, `admin`, `closed`, made and last signed in, how many stories it owns (never which) |
| POST /admin/accounts | `name`, `password` | Makes one. 422 when the name is taken, whatever its capitals |
| PATCH /admin/accounts/{id} | any of `admin`, `closed`, `password` | Closing one, or a new password, ends its sessions at once; its stories stay. 422 for one's own account closed or its password set here, and for whatever would leave no open administrator |
| GET /stories/{id}/cast | | Who was written from which card or persona, whether there is a newer version, which parts the story has changed since; the player's own character as a persona. The owner only, as the next two |
| POST /stories/{id}/cast/preview | `card`, `version`, `who` (null: someone new), `expectedHead` | What each part would do: `new`, `same`, `card` (still as the card wrote it) or `story` (the story has its own). What the story has about someone else is not in the answer |
| POST /stories/{id}/cast | the same with `commandId`, `parts`, `here` | Takes those parts as one change, which can be undone. A persona goes to the player's character only, a card to anyone else |
| GET /stories/{id}/quality | | How the last replies have been written: length against the wish, questions at the end, repeated openings, the last ten against the last thirty; `trend` is null below ten |
| GET /stories/{id}/export | | The story as one file: every branch, line, revision and event, its notes, reviews and AI settings. The owner only (403 to other members): it holds everything private in it |
| POST /stories/import | a file from `export`, at most 256 MB; Idempotency-Key | Adds it as a new story of the caller's, named "… (copy)", and answers `story`, `turns`, `branches`, `duplicate`. 422 with the reason, and nothing written, if the file is damaged, from a newer build, or does not replay here |
| GET, POST /admin/backups | | The checked copies of the database kept on the server; makes one. Administrators only |
| GET /modules | | Every module version this build can run, and the base bundle |
| GET, POST /worlds | `name` | The account's own shared worlds; a new one |
| GET /worlds/{id} | `?rev=` | The world at a revision (its newest if not given): facts, who holds each scarce thing, claims that lost. Its owner only (404 to others). The same revision always answers the same |
| POST /worlds/{id}/pause | `paused` | Stops or resumes all exchange between its stories |
| GET /stories/{id}/world | | Which world, mode and name; for the owner also what was taken, what waits and why, what lies ahead, what was published, claims that lost |
| PUT /stories/{id}/world | `worldId`, `mode` (shared, readonly, alternate), `writer`, `from` (now, start), `atRev` | Joins the current branch to a world, or changes how. Owner only |
| POST /stories/{id}/world/leave | `takeBack` | Leaves; with `takeBack`, what it published is withdrawn |
| GET /stories/{id}/world/merge | | What bringing an alternate timeline back would do, with every conflict |
| POST /stories/{id}/world/merge | `expectedHead`, `revision`, `settle` (what it is about: mine or theirs) | Merges exactly as previewed; 409 if the story or the world moved, 422 naming what is not settled |
| GET /stories/{id}/city | | What is public in town in this story: happenings, news, closures, calendar, claims |
| GET /stories/{id}/skip | | The latest skip ahead on this timeline: waiting, running, done or stopped and why, from, to, where the clock is, the head before it, and what it `did` for the pages (`accepted`, `sent`, `paid`). `skip` is null if there was none |
| POST /stories/{id}/skip | commandId, expectedHead, minutes or to, `pages` (see to what the fan pages owe) | Asks for a skip ahead of at most a year (202); the same command asks once. 422: a viewer, no clock, not later, one already going; 412: out of date; 409: a reply being written |
| POST /stories/{id}/skip/stop | | Stops it where it is; what it did stays |
| GET /stories/{id}/plans | | Each person's goals with their options and why not, what was asked, what clashes. Owner only (422 to players) |

Since P05, `template` may also be `bare` (only the clock module) and the view carries `modules` (installed, dormant, whether a rollback is possible) and places. The `world` route is kept for the app's buttons and runs the same module operations. Operations and their payloads: [docs/modules/OPERATIONS.md](modules/OPERATIONS.md) (generated).

**What a page may know (P10.1-3).** `world` and `scene` hold what the player's character can tell of here and now, for the owner as for any member; nothing else of the story's state is in the answer, not even a count of what was left out.

**Other replies and branches (P10.2-1).** A reply with others carries `alternates`: `n` of `of`, and the branches the ones beside it are read on (`before`, `after`); going there is a switch of branch. The view adds the branch's `name`, how many `branches` there are, and `undo`: the newest change, edit or deletion made by hand with nothing after it, as the `seq` to send to `/undo` (`redo`: it was undone, and the same call does it again). A turn is taken back by a fork at the event before it, not by an undo. If another reply does not come, or is stopped, the story returns to the branch it was asked from in the same transaction, and `discarded` carries that `head`; its draft cannot be kept. No route continues a stopped reply.

| Part | In it | Left out |
| --- | --- | --- |
| People | Those in the same room with light to see by, or seen through an open door; in the dark, whoever is touching them | Everyone else, by name and by id |
| Things | On themselves; in sight; what others hold or visibly wear | Put away, in something closed, under other clothes, an outfit pick the story has not shown, someone else's thing slipped into their closed bag |
| Places | Those found, and where they are | Hidden places and what is inside them |
| `scene` | `at`, `you`, `place` (`within`: what it is in), `light`, `weather`, `exits`, `people` (posture, activity, looks) | A date the story never gave (`at` is null), weather older than four hours, looks older than two; the name of a door to a place not found (`to` is null) |

`words` (P10.3-1) is a change as the player's character could tell it: `rows` of `kind`, `name`, `what`, `was` and `then` (`what` empty: the whole of it is new or goes; `time`: both are story times), and `more` when it also changes something they could not tell, without saying what.

`scene` is null, and `world` is everything, for the owner of a story that has not said who the player's character is; any other member of such a story gets only the time. `reviews` counts what waits for the owner and is null for others. All of this is added to protocol 2.1; an older page ignores it.

**Things and people as the character knows them (P10.2-2).** The rules are in `packages/modules/src/known.ts`.

- *Out of sight.* What is theirs, lent or borrowed but not in view is listed with `away: true` and nothing but its name and where they **last knew** it to be. That is worked out from what they did or saw themselves (it left or reached their hands, or it lay openly where they were, with no place dark at the time), never by comparing it with where it is now. So the page stays the same to the letter when someone moves it behind their back; an unknown place is an empty `where`. Taking it from something put away where they are is offered on that belief, and refused with "It is not where you last knew it to be." if it has gone. What is out of sight and was removed from the story altogether does leave the list.
- *Dressing.* `under` names what is worn over a thing, the outermost first; taking off or putting on is refused with what has to come off first. Handing something over never changes who owns it, and lending is an action of its own.
- *Their own page.* Moods, states, looks, traits, body, skills. A state is said in the campaign's words; without words, with its unit; without either, as so much of its range. Hidden meters are left out. `private` marks what a page keeps folded: private meters, intimate measurements and marks, a cycle.
- *Someone else's page.* Posture, activity, looks, clothes and marks that show, and what the character knows, thinks or remembers about them, each with `how` they know it. Never their mood, states, skills, traits, notes or description. A mark on a part of the body the rules cannot place is left out.
- *Where a fact came from (U06).* `source` on a fact, a thing and each change: the reply it came with (`line`), or none when it was set by hand (`story: false`), came with time (`time: true`) or its line was taken out; `at` is the story's time.

**The phone (P10.2-3).** Rules in `packages/modules/src/contacts.ts`; calls are the module `phone`, texts the module `text`.

- *Whom they know.* Whoever they have been in the same place with (in the light), wrote to or called, or have a tie to. A `key` is a person's id, or `~name` for someone the story only names. A key that is not in `people` is refused, so nobody can be reached by guessing an id.
- *What they can tell.* A text they sent is sent; whether it was read is not in the answer. A call of theirs that was declined, missed or never rang is `missed` for all three, without the time it stopped ringing. A text that has not arrived yet is not mentioned.
- *Sending once.* A text goes out with a `commandId` like any change. Asked again after a lost answer with the same body, it answers as the first time (`duplicate: true`), wherever the story has got to; a 412 or 422 means it was not sent.
- *Time.* A call lasts from `answered` to `over` by the story's clock, and neither texting nor calling moves that clock. `scene.phone` in the view has the number unread, who is calling, and `waiting`: requests and sponsors to answer on the character's pages. `apps` in the phone names those pages and says whether they have a bank account.

**Relationships (P10.2-3).** Rules in `packages/modules/src/ties.ts`.

- *What is in it.* The pair's status and since when, firsts, how the character stands towards them in the story's words, agreements the character is part of (terms, everyone's answer, every step with its reply), meetings asked for or agreed, go-aheads between the two, and things lent.
- *What is not.* Any number, why the story model changed something, how the other person feels, a note given with an answer, someone else's limits or likes, and what others have agreed among themselves. What someone wants and has not asked is not told either.
- *Answers.* Always the character's own: no body names who answers. A meeting (`goal` 1.1.0) is `proposed` until answered; when everyone said yes it is `agreed`, with its date. An agreement that was declined, withdrawn or closed takes no answer from here; it is proposed again in the story.
- *Statuses of an agreement.* `revised`: its terms changed and somebody has yet to answer. `recheck`: a yes has to be asked again; whose state caused that is not said.

**Fan pages and the bank (P10.2-3).** Rules in `packages/modules/src/pages.ts`; pages are the module `media`, accounts the module `money`. All of it is the story's: no real site, bank or payment is reached.

- *Whose.* A page is the character's unless its payouts go to someone else's account; the engine records no other owner. Accounts, debts and bills are theirs alone.
- *Money, told apart.* `expectedCents`: what accepted requests and sponsors pay once they are done; it is in no other number. `heldCents`: sold, and held by the page until `clears`. `availableCents`: can be cashed out now (`can`, or `why` not). `paidCents`: has reached the account. `grossCents` is before fees.
- *A post at a set time* (media 1.1.0). `op: post` with `at` tries the post on a copy first and refuses in the words it would refuse with then. It goes up once, at that moment of the story, also inside a long jump. If it cannot go up when its time comes, it stays in `dated` with `failed` saying why. `op: unpost` takes it off.
- *Answers* are the character's and count once: a second one is refused. `cents` in a counter is all of it, also for a call or a meetup. A sponsor can be asked for more once.
- *What is not in it.* How good a video is, how a post spreads, which follower is rich, who in the story a follower is, and when a follower will answer.

**The map and trips (P10.2-4).** Rules in `packages/modules/src/map.ts` and `packages/application/src/map.ts`.

- *Leaving.* A trip leaves only on the terms that were shown: when the minutes or the price are others now, it is refused with the new ones. Every way offered has been tried on the engine first.
- *Going on* moves the clock in one change to the arrival, to the minute asked for, or to the first plan, meeting or message for the player, whichever comes first. What is left of the trip stays in the story; the narrator is told where they are and how many minutes are left.
- *Not known.* Where the world's map has no point for a place, no time or price is made up (`unmapped`).

**The world (P10.2-4).** Rules in `packages/modules/src/world.ts` and `packages/application/src/around.ts`. Reading it takes no time in the story.

- *A matter* is everything said about one thing. The newest version stands first; what was said before stays below it as it was said. `as` tells how sure it is (announced, reported, rumour, or seen and talked about in town); `change` is what a later version does to the earlier (update, correction, dispute, retraction). `at` is when it was made public, `learned` when the character was told if that was later, `from` the story of the same world it came from.
- *`affects`* names the character's own plans that a closed line or place stands in the way of, with the reason in words. The journal shows the same under `notes`.
- *`alerts`* has each matter once while it touches a plan and this account has not looked. Somebody who looks for the first time is not told that everything is new.
- *Not in it*: anything at a place the character has not found, any line to one, and residents' private lives. Not a count of them either.

**The journal (P10.2-4).** Rules in `packages/modules/src/journal.ts`; entries come from the same reading of the history as sources (`known.ts`).

- *Lived*: where the character came to, how they changed, what went through their hands, what they learned, asks, answers and agreements, texts and calls, each with who was there then. *Known*: what they know, believe and remember now. A fact taken out by hand is gone from both; words put right by hand replace the old ones.
- *Not in it*: the story's memories, its summaries, and what the campaign or the owner set in motion, which are the narrator's. A thread or a plan is there only when a reply said it in so many words. Other people's goals never are. A detail that holds only for a while about someone else's body is not, for its coming and going would tell.
- *Two facts side by side.* Whose a thing is and who has it are different facts. Neither corrects the other, and neither waits for a review.
- *Notes* are one account's: no other member, not the owner either, gets them, and nothing that writes the story reads them. `op: tell` makes a memory of the note's words (at most 600 characters) on the current branch, which is part of the story from then on; `told` gives the words the narrator has, which stay the old ones until told again. `quote` is how a marked line begins, null when it is not on this branch.
- *Goals.* The character's own only. A goal put off is taken up again with goal 1.2.0 (`canPause`).

**One thing (P10.1-5).** `actions` says what the player's character can do themselves: give what they carry to someone here, put it down, pick up what lies where they are, and since P10.2-2 wear it, take it off, put it in a container, take it out, lend it and give a borrowed thing back. An action that cannot be done has `ok: false` and `why`. `op: act` works the same answer out again and refuses in the same words, so what a page believed never decides. Every name in the answer is one the view already gives; an owner out of sight is `null`, like no owner. `source.line` is `null` when the thing was put there by hand (`story: false`) or its line was taken out. `op: transfer` stays as it was: it moves a thing for anyone who holds it.

**Long stories (P10.1-4).** Both answers say how many lines come before (`earlier`) and after (`later`) the ones they carry. A line that is not on the current branch gives the newest lines instead of an error. A page asks for 60 lines at a time and keeps at most 300 while someone pages; a `committed` event for a page that does not show the end of the story only adds to its count.

Open pages receive a `changed` event on the story's stream after each change and reload the view. With `refresh: true` the head is the same and only what surrounds the lines changed (what waits for the owner). After a `committed` event a page reads the view again for time, place and people. A turn's receipt carries `status` and `reason`; a page that reloads asks about the last turn it sent and gives its text back when the turn was interrupted or never arrived. The protocol is 2.1 (`GET /capabilities` gives `minMinor`); a page from a 2.0 build is told to reload (426), since it cannot read versioned heads.

Since P08 a turn's receipt also carries `message` (why it stopped, in words for the player) and, where the account may see it, `text` (the draft). Reasons are `stale`, `interrupted`, `failed`, `incomplete` (the answer was cut or broke off), `withheld` (the provider's filter), `limit` (the owner's limit or pause), `clarify` (what they wrote could be read two ways; `message` asks which) and `too-long`. `GET /capabilities` names the kind of connection that writes, never its id or address.

## Story files

`continuum-2-story`, version 2 (also reads version 1, `packages/contracts/src/story-file.ts`), is JSON with a SHA-256 of the story and of each branch's state. Bringing one back checks the shape, the checksum and every reference, replays each branch and compares its state, gives every row a new id, replays the copy and compares again, and then writes it in one transaction. No model is asked anything. Left out: who is signed in or a member, drafts, stopped replies, accounts of turns, what calls cost, work that was waiting (a reply not yet read for changes shows as unread) and live membership in a shared world. What it had already taken from that world stays in its history. Since P10.2-4 the file also carries the private notes of the one who makes it (`journal`, optional), and nobody else's. The checksum finds damage; it does not prove who made the file.

## Clients and import

The native web app is the only required client ([ADR-0002](../decisions/ADR-0002-standalone-app.md)). Several tabs or devices on one story share the server's accepted history: each request names its expected revision, duplicate deliveries are recognized by their IDs, an interrupted stream resumes or is reported, and a stale edit is refused with the current revision. Old saves are not brought in ([ADR-0007](../decisions/ADR-0007-no-old-saves.md)). Any later external client uses the same public API and owns no generation.

Slack or another transport maps external accounts to approved seats. Deduplicate events, validate audience and keep GM content out of public channels. Disabled by default. Use mocks until external communication is explicitly authorized. Media jobs require a scoped reference manifest, content eligibility, cancellation, expiry and owner-controlled storage. Local TTS and ComfyUI are optional.

## Party writes (P11.1)

The party ID equals the story ID. Round actions use the round ID from the view. Each success returns a PartyReceipt with roundId, revision and duplicate. Use the same command ID and body after a lost response. A different payload for a used ID returns 409. A stale revision or branch returns 412. A missing seat or unauthorized party returns 404. A blocked transition returns 422. Normal session, origin and CSRF checks apply. Use the strict schemas in packages/contracts for the action fields.

### GM actions

Use seat, revoke, bind, rules, brief, pause, lock and reopen during setup and collection. Resolve takes one decision per acting seat. Write and generate take a target seat ID or null for the group. Interrupt discards the pending reservation. Choose names a previous complete version. Approve names the complete list of selected version IDs. Publish requires its approval ID. Cancel retains the committed resolution. Next creates a new round ID after publication or cancellation. Read the party after a receipt for the current revision, including asynchronous completion. The feed uses ?after=0 for the first page and the last returned cursor for subsequent pages.

## World templates (P12.1)

Authenticated GET /api/v2/templates lists the owner's latest template IDs, titles and versions. GET /api/v2/templates/{id} reads the latest edition, with optional ?version=1 to select a historical edition. A missing edition returns 404. PUT to the same path accepts SaveWorld with base 0 on creation or the current version on edit, and a WorldTemplate body. Equal content returns the current edition. A different stale revision returns 409 and malformed input returns 400. IDs are local to the account. These endpoints never create a story.

## Campaign Studio (P12.2 through P12.4)

The authenticated GET /api/v2/studio lists the owner's latest editions and the engine module catalog. GET /api/v2/studio/{id}?version=1 reads a specific edition. Adding &file=public requests a shareable projection and can fail for a private reference. POST /api/v2/studio takes StudioRequest (up to 1 MiB). The author source pins an existing world version. The import source carries a strict continuum-2/scenario@1 package. API clients must check the result kind. A refused result supplies reasons. A preview returns the proposed world, scenario, activation order, changes and an approval digest. Submit the same request with approve equal to that digest to commit. Stale approvals are refused. Retrying the same approved request against the saved head returns that edition.

## P13 recovery, pictures and transport

A native view can send X-CN2-Account and the event stream may supply account alongside after. These are account consistency checks. Session authentication still determines access.

Under /api/v2/stories/{story}/assets an owner can GET the current branch collection or POST PictureInput. GET /{id} returns authorized PNG bytes with no-store. POST /{id} takes AssetAction. Label, archive, restore and version selection include a revision. A check polls an existing request. A cancel prevents late completion. POST /album/restore accepts a strict cn2-pictures-1 collection in one transaction. POST /voice/local takes a consented VoiceRequest. Upload bodies are limited to 6 MiB and album bodies to 24 MiB. [Operator interfaces](OPTIONAL-INTEGRATIONS.md) describe optional services.

GET /api/v2/parties/{story}/destination returns configured seat scopes for the signed-in account only. POST /api/v2/parties/{story}/deliver takes the published receipt ID, cursor, asSeat flag and consent. The application derives all words and the recipient from the authorized transcript. Repeated requests return the recorded status or check the same receipt.

## P14 private dependencies and recovery

Under /api/v2, POST /stories/{id}/package takes { id, version } for an owner-selected immutable campaign edition. GET /stories/{id}/export includes exact module references, a public scenario snapshot if pinned, paused-world references and private pictures with content keyed by SHA-256. Use ?pictures=references to omit PNG bytes. The file limit is 256 MiB. POST /stories/import/check previews pictures, missing captions, worlds and campaign. Missing bytes can be relinked. Invalid bytes or unavailable module versions prevent installation. A successful import creates separate paused worlds and new local identifiers. Version 1 carries no dependency manifest.

POST /admin/backups accepts an optional UUID Idempotency-Key. Repeating the key returns the checked copy while retained. GET /admin/backups excludes partial and invalid snapshots. See [recovery](RECOVERY.md).

## Original packs

GET /api/v2/modules includes packs with id, version, kind, title, adult marker, description (describe), options, defaults, actions and source. Only the owner receives modules.packs and modules.lore in the story view. Under /api/v2/stories/{id}, POST /packs takes commandId, expectedHead, packs (the complete list of id, version, on and options) and optional lore (loreTotal and loreChars). POST /pack-action takes commandId, expectedHead and action (a bundled action id). Both require the owner. Definitions, operations and the player identity come from server state. See [Story packs](STORY-PACKS.md).

## Campaign launch

Authenticated GET /api/v2/campaigns lists account editions. POST /api/v2/campaigns accepts a strict action and up to 16 MiB. Use install with file or author with payload, then repeat with approve set to the returned approval digest. Use edit with id and version for author source. Use preview or launch with CampaignSetup. Retry launch with the identical setup and key. The response contains summary, story or error as applicable. Use inspect, keep or discard with story for owned playtests. GET /api/v2/stories/:id/campaign returns the current menu and run metadata. POST /api/v2/stories/:id/campaign-move uses CampaignMove with commandId, expectedHead, mode and index. See [package semantics](START-CAMPAIGN.md).

Authenticated `GET /api/v2/stories/:id/private-recall` returns up to 100 recent `{at, text}` records in chronological order with `Cache-Control: private, no-store`. The account must own the story, the active world and each source story. The current player must be the controlled role with an explicit identity shared by the source. Only other shared branches qualify. Facts must carry the `world-memory` tag, name that character as a knower, have no end date and already be known at the current clock. Ineligible reads return an empty list. Reading this view does not publish facts or add them to narrator context.

## Story diagnostics

Owner-only GET /api/v2/stories/:id/diagnostics?page=0 returns Diagnostics from packages/contracts/src/diagnostics.ts. See [scope, pagination and download policy](STORY-DIAGNOSTICS.md). Only the report object is downloadable. Model labels are separate.

## Party channels

GET and POST /api/v2/parties/:id/chat use session, protocol and normal write CSRF checks. ChatStatus lists channel IDs, activation, mode and viewer link state. ChatCommand accepts connect, register (Discord), disconnect, pair or unlink. Only pair returns a short-lived code. Secrets are write-only. POST /hooks/chat/slack accepts signed form bytes. POST /hooks/chat/discord accepts signed JSON bytes including PING. Both cap bodies at 64 KiB, reject cookies, require fresh signatures and scope commands to application, workspace or guild, channel and linked sender. See [command details](OPTIONAL-INTEGRATIONS.md#discord-and-slack-parties).

### Optional diagnostic detail

GET /api/v2/stories/:id/diagnostics accepts detail=2 with the existing page parameter. The default owner response is unchanged. See [Story diagnostics](STORY-DIAGNOSTICS.md) for versioned downloads and page-local references.

The optional `detail=3` adds recent process-local durations and an owner-only array of transient attempt IDs aligned to the detail rows. Only durations enter the detailed download. Admin model settings can include optional `runtime` declarations on individual connections and a `runtimeStatus` array of scheduling observations.

## Narrated setup

POST /api/v2/campaigns/setup uses the authenticated session and the ordinary origin check. Limit 512 KiB. Supply id, version and action. open returns owner-only topics, private profile defaults and the latest named revisions with resume links. ask adds message, optional history, suggest and draft. It returns a single proposed follow-up and typed changes. Only an explicit ask invokes the configured narration adapter. Disconnect cancels the request. An invalid proposal cannot change state.

A draft contains values, per-answer sources (player or suggestion) and per-role private patches. Omitted values inherit the edition. review plans every playable role and returns prologue and review digest. save requires the same draft and digest plus name, optionally base with id and revision for optimistic concurrency. Omit base to duplicate. The response saved contains id and revision. Supply that pair as savedSetup in the normal preview and launch setup. Never include free edits alongside an interview setup. Invalid requests return error without a draft write. See [setup guide](NARRATED-CAMPAIGN-SETUP.md).
