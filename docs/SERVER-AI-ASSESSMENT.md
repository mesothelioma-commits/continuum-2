# Server AI architecture assessment

1 January 2027 · Reviewed at `a88d96d` · [Offline observations](../evidence/server-ai-assessment.md)

**Keep Continuum 2.** Extend the server's model gateway and measure the turn pipeline before changing the engine. The same application can already play a synthetic turn through the director, validate its consequences and reload the result without a vendor dependency. A rewrite would require requalifying historical replay, privacy, campaign initialization and recovery without addressing the time spent waiting for a model. Reconsider an individual boundary only if profiling and a compatibility prototype demonstrate a limitation.

This is the original assessment. For current behavior see [implementation and remaining qualification](../evidence/server-ai-build.md), [routing](AI-ROUTING.md), [runtime capacity](AI-RUNTIMES.md), [guided creation](AI-CREATION.md) and [tracker trials](AI-TRACKER-TRIAL.md). Proposed experiments below are distinct from verified capabilities.

## What to preserve

| Area and source | Decision | Compatibility test for any replacement |
| --- | --- | --- |
| Simulation, `packages/core` and `packages/modules` | Retain deterministic command validation, ordered effects and pinned modules. Advance scheduled activity from story time. Let models suggest intent, duration and evidence. | Replay the same commands after a restart. Compare clock, location, pose, inventory, clothing, accounts, relationships and due events including overlapping activities and cancelled actions. |
| Storage, `packages/persistence` and `packages/application/src/turns.ts` | Retain one transactional writer, revision checks, durable jobs, recovery, undo and branches. Keep model state disposable. | Kill a worker on each side of commit, retry, export and restore. Preserve a single consequence, original text, manual corrections and independent alternate timelines. |
| Direction, `packages/intelligence/src/roles/director.ts` | Extend timing and routing. Preserve review and extraction overlap, rechecks after edits and safe deferred tracking. | Delay, truncate or cancel a read. A stale draft cannot supply effects for revised text. Preserve cited, reversible repairs and unresolved review behavior. |
| Connections, `packages/intelligence/src/gateway/gateway.ts` | Redesign selection policy behind the existing adapters. Retain limits, receipts, timeouts, cancellation and configured purposes. | Verify existing explicit and wildcard assignments in legacy mode. Exercise denied routes before any payload leaves. |
| Recall, `packages/intelligence/src/memory` | Retain viewer filtering before ranking, pinned facts, source revisions, exact identities and optional embeddings. Extend cache isolation. | Compare cold and warm recall across accounts, time, private scenes, edited facts and forks. Hidden records must never reach an embedder or affect visible results. |
| Campaigns and worlds, `apps/web/src/Campaigns.tsx`, `packages/application/src/workshop.ts` | Extend Studio. Today setup asks the narrator for bounded field changes to an existing preset. Separate draft generation from live setup. | Keep legacy imports, approvals, version pins, isolated and shared worlds, rehearsal, playtests, exact openings and repeated launches. |
| Web, PWA and contracts, `apps/web`, `packages/contracts` | Retain the thin client, reading preferences, reconnect, draft recovery and paged history. Add route and progress explanations. | Exercise phone and desktop layouts, offline draft, reload during generation, rewrite and alternate timeline. No model weights or provider keys in browser storage. |
| Server, party play and integrations, `apps/server`, `packages/application` | Retain authentication, scoped publication, shared-world permissions, GM approval and adapter boundaries. | Test disconnected participants, duplicate deliveries and private GM evidence across native and bridge views. Explicitly restrict external bridges for an offline deployment. |
| Operations and diagnostics | Extend existing receipts and review reasons with stage timings. Retain backups, restore checks and manual operation without AI. | A failed inference service leaves saves accessible. Logs and metric exports contain no prose, prompts, private identifiers or credentials. |

## Proposed request path

1. Authenticate and authorize as today. Bind the attempt to story, branch, head, audience, settings revision and role. Resolve a server-side execution policy for that attempt. Recheck revocations on dispatch and resume.
2. Select visible evidence and required state. Reserve room for the output and the exact model's chat template. If required context cannot fit, report the shortfall. Preserve facts, quality settings and owner limits. Never silently drop evidence or substitute a cheaper model.
3. Resolve a permitted connection and reserve runtime capacity. Release capacity on completion, timeout, disconnect cancellation or worker death. Keep the database transaction closed during inference. Queue interactive play ahead of bulk work with aging to prevent starvation.
4. Stream provisional prose through the existing delivery rules. Run independent checks concurrently where safe. Bind each result to its input revision. A wording change invalidates dependent work. Keep the existing inline versus deferred decision until parity tests justify a change.
5. Validate proposals with existing engine commands. Commit once against the expected head and enqueue required work atomically. Use the existing resumption and stale-result rules. Distinguish saved prose, pending tracking, applied changes and unresolved review in the UI.

### Policy boundary

Current `pick` tries an exact purpose and then `*`. A local cost classification alone cannot restrict destinations. Use one policy resolver for availability, context sizing, dispatch, retries, embeddings, background work, setup, optional GM and diagnostics probes.

| Mode | Permitted execution | When unavailable |
| --- | --- | --- |
| Existing configuration | Preserve configured assignments for upgraded installations | Preserve current explicit failure and recovery behavior |
| External | Owner-selected provider adapters for all AI tasks | Wait or report the failed role |
| Hybrid | Explicit role routes, for example external narration and a private tracker | Retry only within authorized routes and limits. Crossing a privacy boundary needs explicit approval. |
| Fully local | Only approved local runtimes or designated private inference hosts, including optional tasks | Deny external defaults, redirects, telemetry, downloads and cloud retries. Pause affected work and retain manual play. |

Keep endpoint trust separate from cost and physical placement. Restrict destination and network egress at the server and runtime, reject unapproved redirects and revalidate resolved addresses. A LAN service with a cloud upstream cannot guarantee local processing. Require a controlled runtime with outbound blocking for strict isolation. External messaging bridges have their own disclosure policy. Test strict mode with outbound traffic denied and counted, including missing assignments and a restarted queue. No automatic provider setup on upgrade.

### Context and speed

Keep reusable instructions and stable authorized material ahead of turn-specific deltas where the role permits it. Key reusable state by deployment, account, audience and permissions, world, campaign, branch, source revisions, role, template, model and tokenizer. Invalidate on edit, branch, permission change, model swap and restore. Bound memory and lifetime. Disable cross-request reuse where the backend cannot isolate sessions. Verify an exact prefix before reuse. Cache hits cannot bypass fresh authorization or validation.

Prepare independent reads while the user types only if authorized and useful. Discard on head changes. Keep speculative work read-only and local. No additional mandatory AI pass. Only background work with no effect on the next required read may be deferred. Track worker backlog alongside visible latency.

## Hardware and deployment choices

| Deployment | First experiment | Constraint to measure |
| --- | --- | --- |
| Low-resource server | Existing external connections, no inference service | Provider queue, context preparation and network time |
| CPU only | Optional resident small structured-output model, bounded threads | Memory bandwidth, prompt processing, latency under concurrent play |
| Single GPU | One resident model with explicit context and slot count | Weights plus per-slot key/value cache, workspace and other GPU users |
| CPU and GPU | Separate tasks by device, then compare partial layer offload | Transfers and contention versus running one model entirely on one device |
| Multiple GPUs | Independent role queues per device first, then test splitting a large model | Interconnect, actual concurrency and residency |
| Multiple hosts | Private authenticated API endpoints with declared capabilities | Network failure, trust, cancellation and duplicate retries |

Allow existing services through adapters. A managed llama.cpp sidecar would be optional, installed separately with explicit approval, pinned runtime and model hashes, license review and a CPU path. Inventory capabilities through explicit configuration or an authorized probe. Record actual context, structured output, streaming, cancellation and concurrency support. Budget resident weights once per loaded copy plus measured peak cache and working memory per active slot and a reserve for the host. Queue when full. Evict idle models only. Keep the server responsive if the runtime disappears.

Use RAM for resident weights, bounded context reuse and filesystem caching. Fast storage is most relevant to cold loads and measured I/O stalls. Keep canonical data on durable storage. Avoid volatile save volumes and scratch copies of private prompts. Compare warm and cold timings before dedicating hardware.

## Development sequence and acceptance

Each row is a proposed work package. Existing release gates remain unchanged.

| Order | Deliverable and dependency | Exit test |
| --- | --- | --- |
| 1 | Instrument the current path using existing receipts and client marks | Correlate send, first paint, final paint, durable commit and tracking completion across reconnects without recording content. Reproduce the offline baseline. |
| 2 | Add policy resolution and role assignments after instrumentation | Existing saves and assignments reload unchanged. A denial matrix covers all callers, wildcard, retry, revoked access and worker restart with zero forbidden outbound requests. |
| 3 | Add optional runtime scheduling after policy enforcement | Test CPU-only, GPU and remote configurations separately. Simulate saturation, cancellation and runtime loss. No duplicate commit or orphan reservation. External-only installs need no new service. |
| 4 | Build guided creation on Studio after role policy, independently of managed hardware | Collect premise, tone, world, cast, boundaries, mechanics and opening. Generate a private structured draft section by section, allow lock, regenerate and undo. Validate IDs, dependencies, visibility, rights and operations. Preview, rehearse, approve and launch twice independently. Manual creation stays available. |
| 5 | Compare tracker candidates after instrumentation and routing | Use isolated synthetic shadow runs with no writes to live state, reviews or prompts. Pass the evaluation below before offering a role switch. Local candidates also require runtime qualification. |
| 6 | Optimize measured bottlenecks individually | Compare identical traces with and without each cache or scheduling change. Require reproducible gains, unchanged deterministic outcomes and no quality regression. Roll back each optimization independently. |

### Evaluation protocol

Freeze a synthetic development set and version its expected state. Include a brief conversation, long history, dense campaign, ambiguous names, timed travel and purchases, simultaneous activities, clothing and posture changes, private facts, conditional events, a correction, a fork and an interrupted generation. Exclude held-out retrieval questions from tuning.

Compare current configuration against one change at a time. Record model revision, quantization, runtime build, device allocation, context size, sampling, prompt version, cache state and concurrency. Start with scripted timing, then separately authorized real calls. Compare small instruction models for extraction and draft sections before testing larger candidates for narration. Test both a single active player and two competing sessions.

* Measure at least 30 warm samples per timing case and report cold starts separately. Report median, p95, worst case, failures and retries. Separate queue time, prompt evaluation, generation, review, recheck, validation, write, delivery and render. Use elapsed wall time for overlapping work. Record tokens, cost when known, peak RAM/VRAM and queue age.
* Score proposed operations against expected entity, value, time and evidence. Count false positives, missed changes, invalid outputs, duplicate effects, unresolved reviews and recall misses. Require zero disclosure, unauthorized effects, lost saves or replay differences. Reject candidates that regress critical cases or reduce precision or recall versus baseline.
* Blind paired prose samples for voice, agency, coherence, repetition and continuity. Review each regression before accepting a switch. Require no drop in any dimension and report uncertainty where samples disagree. A faster result alone cannot qualify a model.
* Preserve the existing route until explicitly selected. Drain or cancel outstanding jobs safely before rollback. Verify reopen and replay on a disposable copy. Never change a story to run an evaluation.
