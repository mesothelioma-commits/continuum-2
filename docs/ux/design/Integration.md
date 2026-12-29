# Repository integration map

**Read-only baseline**   [Mesothelioma-Commits/continuum-2 at c47f89c](https://github.com/Mesothelioma-Commits/continuum-2/tree/c47f89c448b7c7df1e81985656404ad996763ef4). SHA `c47f89c448b7c7df1e81985656404ad996763ef4`. This is a source inspection. Check the branch, status, installed versions, route handlers, actual responses and permission checks before changing code. Routes.csv records literal declarations and the review verb expansion. Dynamically registered paths may be absent. A declared route alone proves neither user eligibility nor complete screen support.

## Reuse the existing seams

| Existing path | Integration task |
|---|---|
| apps/web/src/main.tsx and app.css | Keep the React entry. Generate CSS variables from the token baseline, retain forced colors, isolate campaign styles to approved slots. |
| apps/web/src/App.tsx | Keep session startup, authenticated Home and /stories/<uuid> deep links. Resolve access before restoring nested destinations. History entries carry opaque IDs and local return state. |
| apps/web/src/StoryPanel.tsx | Extract shell, status, transcript, composer and tools behind the same external-store subscription. Preserve accessible names and existing test hooks. Keep the current world and module functions reachable. |
| apps/web/src/protocol/api.ts | Keep the single /api/v2 boundary, x-cn2-protocol (2.1 at baseline), x-cn2-csrf on writes, session refresh, ApiError and response validation. Check capabilities before enabling dependent actions. |
| apps/web/src/protocol/story.ts | Extend createStoryClient and its load, recover, event subscription and change paths. Carry StoryView.branch through the UI projection. Replace story-only draft, sent and command keys with scoped records. |
| packages/contracts/src/index.ts | Reuse Zod schemas and inferred types. Review capability, version and compatibility impact before adding fields. A presentation example cannot define a server API. |
| apps/server/src/app.ts | Inspect command, revision, fork, view, session, permission and streaming handlers. Extend via authorized application use cases and shared contracts. |
| apps/server/src/story-ai-routes.ts, world-routes.ts and model-routes.ts in the same folder | Verify organization of review, model diagnostics, owner settings, city, plans, skips and world membership. Never relay raw traces to a campaign renderer. |

Suggested boundaries within apps/web/src are shell, story, features, presentation and protocol. Components read a scoped projection and emit typed intents. Protocol code owns transport and reconciliation. Server application logic authorizes and commits. An updated projection feeds all screens. Keep React out of transport and business calculations out of JSX. Avoid a new global store or parallel protocol without an identified need.

## Scope and lifetime

Resolve authenticated account, effective player/persona, audience, world, campaign, playthrough/story and branch on the trusted side. Use opaque identifiers with an unambiguous tuple encoding. Add surface and target for drafts, e.g. Story, Jo thread, or a specific revision editor. Add package and version for presentation caches. Use head for freshness, never as the sole durable draft key. State with unresolved scope stays unavailable. A selected profile never confers visibility.

Each scope activation gets a fresh epoch. On logout, audience loss, fork or identity change, stop old reads, close EventSource, invalidate timers, revoke media URLs and clear rendered text, search, inspector, notifications, counts and assistive announcements before drawing the destination. Discard late results by epoch even on a rapid A → B → A. Gate cache reads behind renewed access. Do not expose prior drafts on shared devices. Resolve storage retention and logout policy with repository privacy rules. Quarantine ambiguous legacy cn2:draft, cn2:sent and cn2:command records until their ownership can be established. Never blindly attach a sent ID to a new branch.

## Turn lifecycle

| Event | UI and invariant |
|---|---|
| Input | Preserve exact source, selection, composition and an increasing draft generation. Persist a small local record independent of the transcript. If storage fails, keep text in memory, show persistent recovery options, and never claim refresh safety. |
| Explicit send | Reject empty text or active IME. Freeze body, commandId, expectedHead, scope and generation before dispatch. Persist the recovery record before clearing anything. Avoid a second outstanding turn per branch. Allow editing the next draft. |
| POST turns | Validate SendTurn and TurnReceipt. Sent means submitted and awaiting final disposition. Running or streamed output is provisional. Associate commandId with attemptId. A delayed response cannot erase edits made since dispatch. |
| Events | Load StoryView with lastEventId, then subscribe to events?after=cursor. Match started and token to the active attempt. Deduplicate event IDs, ignore obsolete epochs and replay only known contiguous events. On reset, unknown history or changed head, refresh the scoped view. |
| Committed | Reconcile committed messages by stable identity and refresh dependent projections. Mark Saved only on authoritative commitment. Retire the matching recovery record once. Preserve newer draft generations. Announce completion once even when HTTP and stream arrive in reverse order. |
| Lost acknowledgement | Preserve frozen input. Read turns/:commandId and the authorized view on reconnect. Running waits, committed reconciles, discarded returns editable text. For confirmed absence preserve the original payload for same-ID retry where supported. Uncertain remains pending. Never infer failure from a timeout. |
| Stale or refused | On 412 fetch the full latest projection, compare, and require user re-confirmation of revised intent with a fresh ID. Restore older text separately if a new draft exists. On forbidden access suppress protected records and reauthorize. Stop and Keep draft follow their own server semantics. |

Current send code trims text and clears draft after receipt. Regression-test multiline fidelity, edit-during-send, two tabs, a lost response before local settlement and a commit preceding HTTP. Preserve the raw source for recovery even where protocol input is normalized. A client lock improves local coordination. Server revision checks and deduplication remain decisive across devices. Persist unresolved consequential actions independently of the transient UI. When an operation lacks status lookup, use a documented idempotent retry or an authoritative history lookup. Block a second transaction if neither is available.

## Commands, reviews and correction

Use EditLine, RestoreRevision, DeleteLine, UndoEvent and ForkBranch with their actual schemas. Use occurrence IDs within the current branch. Preview complex typed operations via commands/preview with expectedHead and ops. Parse PreviewReceipt token, head, expiresAt, affected and events. Project only authorized, recognized effects into grouped before/after rows. Never render raw unknown events. On confirmation send ApplyPreview with commandId and token. Verify ChangeReceipt.head and duplicate, then refresh. Expiry or scope drift invalidates the preview. Never silently apply recalculated effects.

For held work, use reviews, the specific review preview and apply or dismiss handlers. Dismissal must match the intended consequence. Defer leaves the proposal pending. A correction is a separately previewed operation. Distinguish owner-only ReviewItem data from a player-visible fact source. Disclose observation time, source, audience-safe citation, revision and impact. A missing citation needs an explicit unavailable state. Keep raw diagnostics behind an authorized secondary link.

Narration proposes facts. A checker may change words only for a contradicted verdict with cited fact, time, audience, source revision and exact span. Validate each moment against its own time. Preserve the original and a reversible diff. Unknown, consistent and explanatory text never trigger automatic editing. Keep deliberate player edits separate.

## Server gaps

Begin each feature with an allowed and a denied fixture. Inventory current fields, authorization, receipt, undo and omission behavior. Record missing projections or commands alongside their dependent ticket and journey. Add explicit schemas, filtering, synthetic integration tests and compatibility review before binding new operations. A generic ops array is no proof of domain support. Browser-only fixtures belong in test or tutorial mode. No client SQL, direct engine imports, secret material or live legacy writes.
