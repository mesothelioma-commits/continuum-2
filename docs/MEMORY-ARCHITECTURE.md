# Memory, knowledge and retrieval

[Kit index](../README.md) · [Execution order](DEVELOPMENT-ROADMAP.md)

## Storage layers

| Layer | Example | Update rule |
| --- | --- | --- |
| Immediate | An unfinished sentence or current action | Rebuild from authorized recent messages |
| Working | Borrowed keys due back today | Keep until resolved, withdrawn or superseded |
| Episodic | A breakdown witnessed last winter | Link event, date, participants and place |
| Semantic | A vehicle belongs to Sam | Version changes with supporting evidence |
| Emotional | A remembered disappointment | Track appraisal separately by actor |
| Relationship | A promise and response | Track parties, exact scope and later outcome |
| Procedural | Ability to repair a part | Require experience or an authored source |
| Environmental | A familiar garage entrance | Maintain last observed state and freshness |
| Private | A confidential meeting | Enforce audience across all derivatives |
| Historical | A city-wide closure | Use published revision and effective time |
**Record shape** — Permanent ID, subject, knower, predicate, typed value or claim reference, source event and revision, acquisition channel, observed time, validity interval, recorded sequence, branch, audience, reliability, salience, last corroboration, supersedes link, related entities and retention policy. Classify as canonical, believed, inferred, disputed or outdated. A false belief may remain a valid memory.

**Write** — Extract evidence from accepted events. Determine who was present, could perceive it and was told later. Create separate knowledge receipts. Consolidation produces a derivative with source links and the intersection of permitted audiences. Correction or revocation invalidates summaries, retrieval caches and embeddings before the next read. Preserve authorized history without presenting obsolete claims as current.

**Retrieve** — Filter by account, branch, effective revision, actor and audience before ranking or sending content to a provider. Combine exact identity, lexical matches, semantic similarity, recency, importance, open promises and scene relevance. Deduplicate without merging people with similar names. Mandatory facts bypass rank thresholds. Include a no-match outcome. Never infer intentional forgetting from a context omission.

**As built (P07)** — `packages/intelligence/src/memory/`. Records (records.ts) are a projection of a branch's history as it stands: facts (one record each, with a receipt per knower saying how and from whom they learned it), beliefs (the believer's; a false one stays theirs, marked disputed), the story's own memories (shown to no character), and the old version of a fact that changed in the story (outdated, with its end time). Every record carries its scope, the event that last set it, its first event, a revision count, its validity in story time, reliability, salience, whether it must always be given, and a fingerprint of its meaning. Taken out or corrected by hand: the knowledge and memory modules (1.1.0) keep fingerprints of the words, never the words, and refuse them from the story model or the engine. Perception (the senses module): who saw, overheard, felt or was absent. A viewer's records (view.ts) are chosen first; retrieval (retrieve.ts) then weighs words by their rarity among those records only, tolerates misspellings and irregular verbs, finds people by identity (a full name picks one person; a shared first name picks both, kept apart), may add similarity of meaning through an Embedder (the local trigram one, or a provider's, which is only given the viewer's records), and adds recency, importance, the scene and promises; core facts and pinned memories bypass the threshold; every hit says why; "no-match" is an answer. Summaries (consolidate.ts) are written by a model from one viewer's records; every sentence must cite records it was given and say no more than they do, or the summary is refused; a summary is shown only to those who may see all it cites and is revoked, with what rests on it, when any citation stops holding in the reader's branch. The memory block a prompt is given (context.ts) is built from these only. Measured on a made-up six-month story (`packages/intelligence/test/corpus.ts`, `evaluate.ts`): see evidence/P07.

**As built (P10.2-4)** — A player's private notes are not memory: nothing that recalls, summarizes or writes reads them. When the player tells the narrator one, its words become a memory of the module `memory` on that branch, recalled when it matters or pinned (always given), and can be changed or taken back from the note. The journal shows none of the story's own memories or summaries: they are written for the narrator and may hold what the character does not know.

**Acceptance corpus** — Six-month callback, misspelling, nickname collision, later correction, concealed witness, private letter, contradictory rumor, revoked access, branch fork, irrelevant query and new-chat handoff. Score recall, precision, latency and privacy separately. The initial 40-passage v1 evaluation is only a comparison seed. Expand it with independent labels. Zero unauthorized recall is required.
