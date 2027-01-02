# Quality-first AI orchestration

[Documentation](README.md) · [Roadmap](DEVELOPMENT-ROADMAP.md)

## Dispatch policy

See [AI routing](AI-ROUTING.md) for the operating modes, approval rules, per-attempt checks and private service setup.

Paid AI goes through whatever connections the operator adds: any provider's API (OpenAI-compatible or a native adapter) or a local service ([ADR-0001](../decisions/ADR-0001-providers-and-spending-limits.md)). Models are administrator-configurable per capability and per connection. Discover or manually verify supported context, tools, structured response, streaming and media behavior before assigning a role. Never bake a model slug, pricing assumption, private key or campaign into the engine. Local inference and ComfyUI are connections like any other. No connection is used unless the operator configured it.

There is no Economy switch, paid-request ceiling per exchange, forced two-call pipeline, compulsory local-first rule or suppressed background reasoning. A role describes responsibility. It can share a call, run independently, or use deterministic evidence according to the task. Parallelize only independent roles with compatible permissions. Use additional calls freely when they improve the outcome within the authorized operating environment. Performance and safety boundaries prevent runaway processing. Owner-set spending limits (off by default) are honored: near a limit, optional background work waits and the owner is told; core turns are never silently degraded.

| Responsibility | When and inputs | Output and failure behavior |
| --- | --- | --- |
| Narrative Director | Accepted player intent, authorized context and confirmed effects | Draft prose and scene anchors. Keep interrupted output provisional |
| Intent Interpreter | Ambiguous requests or multi-action turns | Actor, action, object, tense, certainty. Clarify unresolved ambiguity |
| State Extractor | Completed draft and current plan | Evidence-linked candidate operations. Reject malformed batches |
| Continuity Reviewer | New claims against facts, physical constraints and schedule | Contradictions with sources. Hold significant conflicts |
| Character Director | Dialogue or difficult choice | Actor-specific motivations and plausible responses. Preserve agency |
| Memory Manager | Significant experience, consolidation or retrieval need | Scoped memory proposals with evidence. Fall back to source records |
| World Director | World tick or public consequence | Dated event proposals. Never advance unrelated private stories |
| NPC Director | Due routine or meaningful choice | Feasible independent decisions. Defer expired suggestions |
| Relationship Analyst | Meaningful interpersonal event | Reasoned relationship delta. Never assume reciprocity or permission |
| Narrative Editor | Style drift or repetitive prose | Targeted text revision. Revalidate changed claims |
| Scene Director | Scene transition or requested illustration | Physical blocking, camera, lighting and permitted references |
| Campaign Director | Objective change or stalled pace | Optional hooks and consequences. Never declare unearned success |
| Simulation Reviewer | Cross-domain or ambiguous consequences | Missing effects for validation. No direct writes |
| Summary Manager | Context pressure, handoff or completed chapter | Source-linked summary. Preserve unresolved commitments |
## Scheduling and reconciliation

1. Persist player input and scope. Classify statements as attempted, planned, remembered, hypothetical, negated or completed. Resolve certain rules directly. Ask for clarification when an ambiguous target would cause an irreversible effect.
2. Freeze branch, revision, recent context, module versions, audience and authorization epoch. Independently retrieve memories, actor goals, environment, open objectives and clocks. Separate private contexts by actor.
3. Assemble the smallest sufficient context without dropping meaningful facts to save money. Generate a draft. Optional streaming is explicitly provisional for authorized solo users. Never stream unapproved private content to a party.
4. Run extraction, continuity and prose review concurrently on the same candidate revision. Resolve factual conflicts against canonical state. When a revision changes facts, re-extract and recheck. Invalidate work for superseded drafts.
5. Validate proposals against scratch state. Recheck the receipt before changing Review, committing or publishing. Never replace an accepted action set with a partial, ambiguous or interrupted one. Permit a deliberate complete empty retraction with an explicit source.
6. Commit approved state and text, then schedule memory, summaries, NPCs, world consequences and media as scoped independent jobs. Block dependent work until prerequisites resolve. Stale proposals require fresh data.

**Loop control** — Initial proposal of two automatic correction cycles per flawed draft, adjustable for quality and latency. Afterward hold for review with reasons. This is a recursion guard, not a general request limit. Use per-stage timeouts, cancellation, jittered transient retry, provider backpressure and circuit breaking. Do not silently repeat an ambiguous submission. Reconcile a known receipt or expose a retry decision.

**Provider signal contract** — Normalize case, top-level and choice status, native and normalized finish reason, filtering, truncation, malformed streaming chunks and end markers. Incomplete evidence wins conflicting success signals. Keep draft, accepted record and delivery state distinct. Validate nonstreaming responses identically. Store purpose, request identity, model, timing, attempts, result and usage. Unknown cost remains unknown. Display optional alerts and administrator pause controls. Never suppress mandatory tracking silently.

**As built (P08.1)** — `packages/intelligence/src/gateway/`. Every step asks for work by purpose through one port, `Models.ask` (`packages/application/src/models.ts`), and gets text and one receipt of one shape: purpose, lane, connection, model, timing, requests sent, how it ended, usage (measured or estimated), cost (null when unknown) and a safe error. It never throws for a provider's failure. Three adapters translate: `openai` (any OpenAI-compatible service, local ones included), `anthropic` (its Messages API) and `ollama` (its chat API). Only `stop` is a complete answer: any sign of truncation, filtering or an unfinished status wins over a claim of success, and a stream with a damaged piece, no end marker or no known reason is `incomplete`. A request is sent again (at most twice) only when the provider certainly did not take it: 429, 503 or 529, or never reached. Anything else may have been billed, so it is reported as ambiguous and never repeated. After five failures in a row a connection rests for 30 seconds. A redirect is refused, so a key goes only to the address it was entered for.

**Spending limits (P08.1)** — None exist until the owner adds one: a number of calls or a cost, per UTC day, for all stories or one, for every call or background work only. Each call reserves the most it can cost in the same transaction that checks the limits, so two askers cannot both take the last of it; its receipt replaces the reservation. A call whose cost no one reported keeps weighing as its estimate. A refused call says so; nothing is ever answered by a smaller model or a shorter prompt instead. `pause` holds background work, or everything. Under a cost limit a billed connection needs its prices entered.

**As built (P08.2)** — `packages/intelligence/src/roles/`. A role is a prompt, the shape of its answer, what of an answer may be used, and what stands when there is none (`run.ts`). The newest message is read by rules first (`intent.ts`): what it does, says, asks, plans, remembers, imagines, refuses or only tries. A model is asked only when several acts stand in one message or a word fits two things; its reading is used only where it quotes the message and names what exists, and it can never raise a plan or a memory to a deed. An act that cannot be undone, on a word that fits two things, stops the turn with a question and nothing is written. Since P10.2-6 the rules also carry the owner's style in their words, under what is true in the story, and the prompt says what is known of whom the player plays (section `voices`). Settings come in layers (`packages/application/src/settings.ts`): the standard, a preset at one version, the story's own; presets hold what is wanted of the writing, never which model or what it may cost. `roles/given.ts` lays out what a turn was given for the page that shows it.

The prompt (`context.ts`) is built from the state's own lines (`packages/modules/src/prompt.ts`) and from memory. Each line says who may know it. What everyone here knows stands under its subject; what only some know stands under their names, with the instruction that nobody else acts on it; what nobody here knows is not in the prompt, and the account of the prompt names it only by id. First come the lines that never give way: the writing rules, the time, place and people, limits, agreements, core facts, pinned memories, and the newest message, which always goes out whole, last and as the player's own. The last four lines of talk come next, then the rest by worth, then older talk. If what must be there does not fit the model, nothing is sent and the player is told how much room is missing. Every line given, left out or kept back is recorded with its reason. A role that thinks as one person is given that person's view and nothing else.

**As built (P08.3)** — `packages/application/src/turns.ts`, `stage.ts`, `tracking.ts`, `reviews.ts`. A draft is read for what it changed, each proposed change with the words it came from. The proposals are planned one by one on a copy of the state, with a model's permissions and the modules' own rules; then the engine's passes run on the copy (the campaign's rules, what is now seen, cameras, chance meetings). Text, changes, what was held back, the turn's account of itself and the work that follows are one commit, only if the branch is still where the turn began. A stop, a limit, a cut or filtered answer, or a stale head commits nothing; the draft is kept with the reason, and its player may keep it as the reply.

What cannot be used is never dropped in silence. A change the story refuses goes to Review with the story's reason; an over-budget time sequence holds the batch to avoid committing dependent changes. An answer that cannot be read, or in which no entry can be used, is a failure and never "nothing changed". The text then stands, marked not read, and is read again up to three times in all (after 20 and 40 seconds), however often the server restarts. After that only a person asks again. A call that may have been billed is not repeated by itself.

An edited reply is read again on the state just before it as it stands now, and what it changed is replaced in place, whole or not at all: a reading that failed, was cut, or was refused in part leaves the earlier changes and says so in Review. "Nothing changed" takes changes back only when the answer says so outright. The same words read before bring their own changes back without a model. Replies are read oldest first, and one waits while an earlier one is unread. What was read from words since changed touches neither the story nor Review.

The continuity check may correct only what it contradicts with a citation that is really there, within the exact words it quotes. A wrong time given as now is corrected by the clock alone; a remembered time, a past time and a countdown are left. Every correction is kept with its inverse. In a shared story no draft is streamed before it is checked, and only the owner sees Review, a turn's account and a stopped draft, since they can quote what others may not know.

**As built (P08.4)** — `packages/intelligence/src/roles/background.ts`, `packages/application/src/work.ts`. Which work a turn calls for is decided from the state, without a model. Each piece names the reply, and the exact revisions, it follows from. It is given the story as it is when it runs; what it proposes is planned again on the story as it is when it is done, so results that come back out of order are rescoped, and one whose reply was undone, edited or taken out expires. It waits while an earlier reply is unread and while a reply is being written, and it never makes the player's next message stale.

What each kind may change by itself is a fixed list (`MAY`): memories, feelings and traits with their evidence, small public happenings, what someone away did, a profile, an answer to a fan. Everything else it proposes goes to Review, and the Scene Director, Campaign Director, Simulation Reviewer, Summary Manager and the writers of fan words and posting ideas change nothing at all: they leave notes or suggestions. Every change is one event that names its work and can be undone. A note stands only while the lines it was written from do. The owner's limit or pause makes work wait and costs no tries; a failure that is safe to repeat is tried three times in all; one that may have been billed, once.

The fan page's autopilot needs no model to plan: it runs with the engine's passes after each turn (`packages/modules/src/media/plan.ts`), so what it did commits with the turn and is undone with it. An Auto item waits two hours of story time on the list; an Ask item, store credit and a call that is due wait for a person.

**The fourteen responsibilities** each have an input, an output, a failure and an evaluation case in `packages/intelligence/test/responsibilities.test.ts`, whose list is read from the table above.

**Example** — A simple greeting may need narrative, extraction and quality review. A disputed vehicle handoff with hidden witnesses may require separate actor reasoning, knowledge checks, adjudication, perspective-specific narration and an additional continuity pass. Never combine prompts if that exposes private facts.

**As built (P09.2)** — The NPC Director may also have someone ask others for a time (`goal.ask`), for an aim of theirs that needs them; the goal module checks that they are free and have not asked already. What the other says is never the Director's: people the engine plays answer from their own calendar and feelings without a model, and an answer for the player's character is taken from a turn only when its quote stands in the player's own message; anything else goes to Review.

## Connection options in Administration

Provider options accepts a JSON object for existing connection settings. Use only non-secret settings. The editor and server reject credential-like field names inside arrays and objects, with exceptions for supported token counts. The check cannot detect a secret pasted into an ordinary value. Use the separate key field. The server hides the entire options object if an older configuration contains a restricted field. Saving a replacement overwrites those options. Editing does not invoke a provider or change spending defaults.

## Party narration

Party resolution creates a public account and personal results without a model. A GM can request a distinct version from the configured narrate assignment. Only public actions and the selected recipient's generic recorded result are sent. The existing gateway applies its configured provider, pause, practice and spending controls. No extra calls are triggered by publication or reconnect. A request receipt prevents automatic repeat during an uncertain result. Regeneration is an explicit new call. Incomplete answers cannot be approved.

## P15.2 delayed extraction

[Turn ordering](TURN-CONTRACT.md) applies before inline extraction too. A missing quote or unknown command makes a mixed result partial. Successful siblings cannot replace a previously tracked turn on their own. Background extraction rechecks the source before recording failures. Loopback tests cover top-level and native completion disagreements, limits during fallback, and uncertain usage. A certain refusal frees the reserved estimate. A possibly billed attempt retains its estimate while usage is unknown. This changes no provider defaults or owner limits.

## Gameplay checks, December 2026

When private facts, character notes or campaign guidance are in play, the narrator draft stays off the player stream. The ordinary writing indicator remains. A rejected pass and an interrupted pass that discloses a detected secret are withheld from recovery. The secret detector uses text overlap and does not guarantee detection of paraphrases.

The extractor receives audience-filtered section lines and skips the raw knowledge and memory modules. It retains other module views for story-level operations. It budgets the configured output ceiling up to the role maximum, prioritizes handoffs and checks the estimated request size before the call. Steps can record the number of omitted operations. Prompt diagnostics distinguish composition, preflight refusal, unknown historical delivery, attempted calls and completed replies. A receipt does not prove what a browser displayed.

For [scheduled countdowns](TURN-CONTRACT.md#scheduled-countdowns), the clock and schedule take precedence over model-proposed continuity notes. The extractor is asked to cite completed activity and the narrator is asked to use the schedule even in speech. Deterministic changes are limited to supported English phrases with a single identifiable plan.

## Continuity checks at settlement

Resolve unique installed platform, form and typographic place references before normal model validation. A single explicit elapsed interval can fill a missing clock proposal, subject to the clock version, pause, limit and conflicting evidence. Do not add playback length or remaining time to the clock. For simple first-person clothing removal with a unique worn match and no competing proposal, use the same floor destination as stripping. Flag unresolved garments after planning. Never infer consent from a recording or an action from a screen.

Campaign guidance emphasizes holder and location continuity, elapsed activity, public versus private captures and active physical definitions. Rhythm advice detects repeated direct address, formulaic reactions and procedural metaphors without quoting history. Single stray Han characters use the existing language guard. Copy warnings are advisory. Repeated recent unscoped memory text can be skipped, while distinct details and speaker scopes are retained.

Use effective scene history for prompt freshness, preserve the timing of interruptions, and isolate disputed memory evidence. See [continuity recovery](../handoffs/2026-12-31-continuity-recovery.md).

A held duration alone no longer suppresses confirmed dialogue carry. If the turn already recorded time, inspect a held estimate as a routine entry and preview any independent adjustment separately. Paused clocks and disputed actual movements remain protected.

### Dialogue quality

The existing reviewer may return an optional wording array alongside claims. Each entry uses a short exact quote and an issue code (selection, imagery, voice, payoff or meaning). Invalid advice is ignored. These signals and the local repetition and spacing checks cover speech and narration. They produce up to three non-actionable diagnostics per reviewed reply. They never authorize an edit or trigger a model call. The narrator receives general guidance and, when space allows, feedback on recurring spoken endings. See [verification and limitations](../handoffs/2026-12-31-wording.md).

## Call commitments and chapter history

The prompt projection reads current agreement, schedule and phone state on each branch. An agreement stays voluntary. An author can supply an explicit reference as a separate consent term `through-call:<plan-id>` alongside the exact terms. When an actual call has a known identity, its plan can carry `call:<call-id>` as the entire schedule detail. These are optional read-only conventions for already accepted data. Keep existing free-form details intact. No operation, grant, consent response, session or link is synthesized by the renderer.

Only an agreed proposal can receive the live reminder. Current plan time follows the same plan ID across rescheduling. Due means the deadline was reached. An identified participant must be in the referenced call. A matched, answered call ending normally reaches the condition. A missed, canceled, declined, unreachable or dropped call leaves the next decision open. Withdrawal, impairment and changed terms take precedence. A contact name or a similar title alone has no authority. The projection cannot infer a missing link from ordinary dialogue. Unlinked remarks remain speech. Do not automatically move anyone, grant permission or publish a private outcome.

The renderer scopes terms to the parties. Admitted matching exchanges and surrounding turns are protected from chapter replacement within the existing history budget. New summaries retain static open threads as chapter history. They do not append changing schedule or phone reminders or copy private terms into narrator-wide notes. Earlier summaries remain historical. Retain the original revisions. Use the current projection for outstanding obligations.

## Tracker diagnostics and experiments

Use the [turn contract](TURN-CONTRACT.md) for replacement rules and [diagnostics](STORY-DIAGNOSTICS.md) for the owner report. Recovery distinguishes an unreadable object from schema and evidence failures. The tracker accepts a whole object or a fenced JSON object. It cannot salvage a nested object from a truncated envelope. Format retries retain ordinary capacity. The existing single expanded attempt uses the configured override and only follows an eligible cutoff. Cancellation or uncertain delivery stops automatic retries.

The candidate row encoder, alternate lookup query, linked history and refill comparisons live under packages/intelligence/test. No live route enables these experiments. No model, pricing, reasoning, context window or output default changed.
