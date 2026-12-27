# Typed API and external adapters

[Kit index](../README.md) · [Execution order](DEVELOPMENT-ROADMAP.md)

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
| POST /parties/{id}/submissions | Seat, input and visibility | Only own seat before lock |
| POST /rounds/{id}/actions | Lock, resolve, approve, publish, recover | GM authorization at every transition |
| POST /imports | Staged manifest, mode and source version | Dry run cannot mutate live history |
| POST /exports | Scope and asset policy | Download requires current permission |
| GET /jobs/{id} | Progress, pending prerequisites and error code | Deferred is distinct from complete |
| GET /admin/health | Redacted timing, queue and recovery summary | Owner only |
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

The routes in use today, under `/api/v2`. Each change names `expectedHead` (`s<seq>`, the branch head it was made against) and a `commandId`. A retry with the same id and body answers `{head, duplicate: true}`; the same id with a different body is 409; an old head is 412 with the current head; while a reply is being written a change is 409 `busy`.

| Route | Body | Effect |
| --- | --- | --- |
| POST /stories | `title`, `template` (`blank` or `mug`) | A story with a main branch; `mug` adds Robin, Sam and a mug held by Robin |
| GET /stories/{id}/view | | Branch, head, world (clock and entities), lines with their current revision, any running reply |
| POST /stories/{id}/world | `op: transfer` with `item`, `to`; or `op: advance` with `minutes` | A world event |
| POST /stories/{id}/lines/{line}/revisions | `text` | A new revision of the line |
| GET /stories/{id}/lines/{line}/revisions | | Every revision of the line, oldest first |
| POST /stories/{id}/lines/{line}/restore | `revision` | A new revision with an old revision's text |
| POST /stories/{id}/lines/{line}/delete | | The line is hidden by an event (undoable) |
| POST /stories/{id}/undo | `seq` | Undoes that event; aimed at an undo, redoes |
| POST /stories/{id}/forks | `atSeq`, `makeCurrent` | A new branch from the current one; the parent is unchanged |

| POST /stories/{id}/commands | `ops`: a list of module operations | One event with all their effects, or 422 with `problems` (code, input index, field, candidates) and nothing written |
| POST /stories/{id}/commands/preview | `expectedHead`, `ops` | The planned events and a single-use `token` (10 minutes); nothing written to the story |
| POST /stories/{id}/commands/apply | `token` | Commits exactly the previewed events, once, if the head has not moved; otherwise 412 or 422 |
| POST /stories/{id}/modules | `action` (`install`, `update`, `disable`, `rollback`), `modules` (`id`, optional `version`) | The whole new module set is checked and committed as one event, or 422 with the reasons; owners only |
| GET /modules | | Every module version this build can run, and the base bundle |

Since P05, `template` may also be `bare` (only the clock module) and the view carries `modules` (installed, dormant, whether a rollback is possible) and places. The `world` route is kept for the app's buttons and runs the same module operations. Operations and their payloads: [docs/modules/OPERATIONS.md](modules/OPERATIONS.md) (generated).

Open pages receive a `changed` event on the story's stream after each change and reload the view.

## Clients and import

The native web app is the only required client ([ADR-0002](../decisions/ADR-0002-standalone-app.md)). Several tabs or devices on one story share the server's accepted history: each request names its expected revision, duplicate deliveries are recognized by their IDs, an interrupted stream resumes or is reported, and a stale edit is refused with the current revision. SillyTavern files are read only by the optional importer, which writes a versioned neutral bundle into staging; the app has no runtime connection to SillyTavern. Any later external client uses the same public API and owns no generation.

Slack or another transport maps external accounts to approved seats. Deduplicate events, validate audience and keep GM content out of public channels. Disabled by default. Use mocks until external communication is explicitly authorized. Media jobs require a scoped reference manifest, content eligibility, cancellation, expiry and owner-controlled storage. Local TTS and ComfyUI are optional.
