# Architecture and dependency rules

[Documentation](README.md) · [Roadmap](DEVELOPMENT-ROADMAP.md)

## Runtime architecture

The [model gateway](AI-ROUTING.md) resolves permitted endpoints. The [runtime scheduler](AI-RUNTIMES.md) controls admission to optional inference services. Only application services validate and commit story effects. A [tracker trial](AI-TRACKER-TRIAL.md) builds its own synthetic scene without a storage port. Tracker rechecks may reuse an authorized catalogue within the same director call. Short-context item priority is recomputed from the revised wording. No new prompt cache survives a turn.

Continuum is a TypeScript modular monolith. The [React client](../decisions/ADR-0005-web-client.md) uses a framework-independent protocol layer to talk to the Node.js server. The server runs background work in process and uses [SQLite with one writer per server](../decisions/ADR-0004-database.md). Local setup needs no separate database, Redis or vector service.

### How a change reaches the story

The server authenticates a request before the application checks access to the story. The engine validates proposed changes, including suggestions from a narrator. The application commits accepted changes through persistence. See the [turn contract](TURN-CONTRACT.md) for ordering and retries.

The following design rules include targets. Consult the [source map](../CONTRIBUTING.md#find-the-right-place) and [ledger](../registers/backlog.json) for implementation status.

```mermaid
flowchart TD
 W[Responsive web UI] --> API[Versioned API]
 X[Group and media adapters] --> API
 API --> A[Authorization and sessions]
 A --> U[Application services]
 U --> C[Pure engine and modules]
 U --> D[Transactional storage and outbox]
 D --> J[Durable jobs]
 J --> U
 J --> G[AI gateway]
 G --> V[Provider adapters: any API]
 G --> L[Local services]
```

## Workspace responsibilities

| Path | Responsibility | Forbidden dependency |
| --- | --- | --- |
| apps/server | HTTP, auth, streaming, lifecycle | Direct model decisions |
| apps/worker | Claim and execute durable work | Process-global current story |
| apps/web | Accessible browser UI | Authoritative state writes |
| packages/contracts | Wire and state schemas, error codes | Runtime host imports |
| packages/core | Immutable context, command planning, pure reduction | Network, storage, ambient clock |
| packages/modules | Domain rules, commands and events | Direct cross-domain writes; importing another module's file; I/O |
| packages/application | Story turns, permissions, views and background work | DOM and UI callbacks |
| packages/persistence | Repository, transactions, migrations, leases | Narrative prompts |
| packages/intelligence | Memory, context and provider orchestration | Unvalidated commit access; reading another viewer's records |
| packages/testkit | Factories, goldens, fake clocks and providers | Production credentials |

<details>
<summary>Implementation notes by package</summary>

**packages/modules**

Domain contracts and event handlers (one package; one file per module version since P05; helper files shared by modules without being modules since P06: space.ts answers questions about space, when.ts about times, words.ts about names, willing.ts about willingness, anatomy.ts about bodies, sight.ts about what can be seen and felt of a body, forgotten.ts about words taken out by hand, planning.ts about what people can do and when, public.ts about what other stories may be told; the media module alone is a folder of files, media/, which import each other and the shared helpers only). Since P08 prompt.ts reads every installed module's state into lines, each with who may know it; like index.ts it may import modules, and no module may import it

**packages/application**

Use cases and ports; since P08 the turn (turns.ts), staging a reply's changes on a copy (stage.ts), reading replies again (tracking.ts), Review (reviews.ts), what a member's page may know (`viewStory`, things.ts for things and people, phone.ts for the phone, ties.ts for relationships, pages.ts for fan pages and the bank, journal.ts for the journal and private notes, map.ts for the map and trips, around.ts for the world and home.ts for the list of stories and opt-in trash expiry, practice.ts for the scripted guide, library.ts for cards, personas and presets and taking them into a story, settings.ts and ai-view.ts for how a story is told, preview.ts and wording.ts for a change shown before it is made, corrections.ts and fixes.ts for putting a fact right, by the rules in packages/modules/src/pov.ts, known.ts, contacts.ts, ties.ts, pages.ts, journal.ts, map.ts and world.ts since P10) and background work (work.ts); since P09 worlds several stories share (worlds.ts, world-log.ts) the city and plans as a story has them (living.ts), and skipping ahead (skip.ts)

**packages/intelligence**

Context and provider orchestration; since P07 a story's memory (`src/memory/`): records rebuilt from a branch's history with their sources (records.ts), what each viewer may be shown (view.ts), retrieval that chooses the viewer's records before ranking (retrieve.ts), cited summaries from a model and their revocation (consolidate.ts), and the cited memory block a prompt is given (context.ts). Since P08 the gateway to any model (`src/gateway/`), what the talk brings to mind (`src/memory/recall.ts`) and the role graph (`src/roles/`): the prompt a turn is written from, the fourteen responsibilities and their checks

</details>

## Runtime boundaries

Construct a fresh context containing account, world, campaign, branch, actor, principal, authorization epoch, base revision, cancellation and trace ID for every unit of work. No ambient mutable host, active chat, global generator or global transaction. Account and branch caches require full namespace and revision. Invalidate on membership or content changes.

Serialize conflicting writes at aggregate boundaries, never across unrelated stories. Keep transactions short. Do not hold locks while generating. Workers accept immutable snapshots and submit checked proposals through application services. Long computations move to a bounded worker pool only after profiling. API and worker may run together for development.

## First slice

Create a story with two actors and one mug. Accept a transfer command. Render a mock reply. Reopen in a second browser. Duplicate the command, undo it in a fork and prove the parent remains unchanged. Hold one model response open and show another account can read an unrelated story. This vertical slice exercises every boundary before bulk domain migration.

## Party collection

Party routes use the authenticated context and the application party use cases. The SQLite party port serializes authorization, current branch reads and command receipts. Party state is separate from the story transcript, event stream, prompt inputs and story membership. The React Parties page uses the shared contracts and reads the authorized projection after a write. [Collection rules](MULTIPLAYER-SPECIFICATION.md) define the lock boundary.

## Party resolution and publication

The party application orchestrates synchronous decisions through round.ts and the same validated story change machinery as owner commands. Nested writes share the outer SQLite transaction. Story notifications are buffered until it succeeds. Model work runs outside the transaction between reservation and a fenced completion. The durable per-seat outbox serves a pull transcript with cursor recovery. The browser reads contracts only. No alternate is selected from the latest chat row.

## World Studio

The Library port keeps private world templates separate from story worlds and cards. The application validates a complete edition with the shared contract. A writer transaction compares the latest version, returns an identical edition on retry or appends the next version. All lookups include the authenticated account. The editor computes its preview locally. Saving publishes nothing to stories, other accounts or providers.

## Campaign editions and sandbox

A campaign edition references an exact owner-scoped world edition. The editor holds a tab-local draft, and the server rechecks schema, graph, references, module resolution and approval on every proposed write. SQLite provides the hashing and writer ports. Preview exercises the installed module implementations on fresh state. Only a confirmed scenario plan can append an edition. Browser rehearsal traverses choices in memory without access to story commands or model calls. A public package is a separate projection. The checksum detects changes and does not establish authorship.

## Native recovery and optional adapters

A restored tab closes its old stream, reloads the authenticated branch snapshot including selected revisions and any pending attempt, and follows numbered events from that snapshot. A repeated event is ignored. A missing token causes a fresh read. The server checks membership on stream delivery and the page binds its view and stream to the expected account. Pending command receipts are queried without resending text. Edits retain their expected head.

Assets use the application owner and character projection, SQLite asset port and explicit server adapter interfaces. Files and group deliveries are separate from canonical story changes. See [adapter contracts](OPTIONAL-INTEGRATIONS.md).

## Long history reads

The optional history port `revisionTexts` reads only revision IDs and text for dialogue. SQLite joins bounded batches of IDs to the revision table, leaving unrelated metadata out of the transcript read. The existing connection cache can hold either immutable text or a complete record. A request for full metadata always fetches a full row on a text-only hit. Storage adapters without this projection continue to use `revisions`. The [paired reopen measurement](../evidence/P16/reopen.md) compares both paths on the same synthetic history.

SQLite connections reuse immutable events for one branch (250 to 30,000 events) and at most 32,000 revisions for bulk reads. Transactions bypass this reuse. External writes invalidate it through SQLite data_version and local purge clears it. A frozen prefix tip keys the last replay state per history port. Undo and correction tails still pass canContinue before incremental replay. Cold replay reads the database directly. Dialogue is keyed by history port and individual frozen lines. Appending can reuse unchanged lines. Only immutable scene state is used for final module replay and invariant checks. The queue scan is skipped only for unedited, already tracked transcripts. The memory builder may reuse the exact scene head after its last record change. Every request still checks membership and builds current settings, notes, audience projections and reviews. No prompt selection or provider policy changes.

## Story packs

The catalog configuration hook runs at bundle transitions before removed slices become dormant. The packs module stores a reversible field difference. It validates the pinned settings and plans trusted data through native owner commands during replay. The intelligence layer reads enabled guidance for the current scene. [Details](STORY-PACKS.md).

## Native campaign launch

[Guided creation](AI-CREATION.md) keeps a private draft in the current browser tab. The application accepts typed content proposals for one section at a time. Only application code assigns IDs, assembles commands, resolves pins and runs a campaign preview. The existing campaign approval transaction installs the reviewed payload.

[Campaign editions](START-CAMPAIGN.md) are account-owned immutable input. Application launch.ts resolves exact pins and plans the complete sequence against fresh in-memory state before persistence. The library transaction encloses story creation and its creation receipt, initial events, settings, authored transcript revision, run pin, optional shared membership and replacement of a restarted test. Replay consumes normal module events. Preview discards the plan. Only selected public fields reach the shelf. Guidance enters narration, while author notes and unrevealed choices stay out of ordinary story views. The launch boundary protects initialization from history changes.

## Diagnostics

The [owner diagnostic projection](STORY-DIAGNOSTICS.md) reads existing reviews, traces, jobs and discarded attempts. New local review bodies carry an optional trace key. New step receipts include first text time, attempt count, failure category and uncertainty. No new table, migration, prompt copy or telemetry service is needed. The application projects a bounded report through the direction port without replaying the story or expanding compressed entry runs.

## Narrated setup

The web editor holds a draft until explicit review and save. The application workshop resolves baseline topics, role references, private patches and conditional commands. Both review and launch pass through the existing module planner. The configured story model can propose ordinary answers on request without a story, tracker or history write. Only the launch transaction creates a story, opening, revision link and optional world membership. See [setup guide](NARRATED-CAMPAIGN-SETUP.md).
