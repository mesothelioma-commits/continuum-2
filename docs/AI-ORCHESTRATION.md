# Quality-first AI orchestration

[Kit index](../README.md) · [Execution order](DEVELOPMENT-ROADMAP.md)

## Dispatch policy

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

**As built (P08.2)** — `packages/intelligence/src/roles/`. A role is a prompt, the shape of its answer, what of an answer may be used, and what stands when there is none (`run.ts`). The newest message is read by rules first (`intent.ts`): what it does, says, asks, plans, remembers, imagines, refuses or only tries. A model is asked only when several acts stand in one message or a word fits two things; its reading is used only where it quotes the message and names what exists, and it can never raise a plan or a memory to a deed. An act that cannot be undone, on a word that fits two things, stops the turn with a question and nothing is written.

The prompt (`context.ts`) is built from the state's own lines (`packages/modules/src/prompt.ts`) and from memory. Each line says who may know it. What everyone here knows stands under its subject; what only some know stands under their names, with the instruction that nobody else acts on it; what nobody here knows is not in the prompt, and the account of the prompt names it only by id. First come the lines that never give way: the writing rules, the time, place and people, limits, agreements, core facts, pinned memories, and the newest message, which always goes out whole, last and as the player's own. The last four lines of talk come next, then the rest by worth, then older talk. If what must be there does not fit the model, nothing is sent and the player is told how much room is missing. Every line given, left out or kept back is recorded with its reason. A role that thinks as one person is given that person's view and nothing else.

**Example** — A simple greeting may need narrative, extraction and quality review. A disputed vehicle handoff with hidden witnesses may require separate actor reasoning, knowledge checks, adjudication, perspective-specific narration and an additional continuity pass. Never combine prompts if that exposes private facts.
