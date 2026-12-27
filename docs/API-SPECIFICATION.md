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

## Host compatibility

SillyTavern maps each chat and occurrence to explicit server IDs. Negotiate capabilities before enabling interception. Preserve chat creation, generation, edits, swipes, hide, delete and continuation. Choose one generation owner per chat to prevent duplicate narration or paid calls. If the host generates, record its supported completion evidence and disclose gaps. Do not claim enforcement over a host-owned provider. On lost connectivity retain drafts, stop authoritative writes and reconcile before resuming. A normal host chat must work after disabling the adapter.

Slack or another transport maps external accounts to approved seats. Deduplicate events, validate audience and keep GM content out of public channels. Disabled by default. Use mocks until external communication is explicitly authorized. Media jobs require a scoped reference manifest, content eligibility, cancellation, expiry and owner-controlled storage. Local TTS and ComfyUI are optional.
