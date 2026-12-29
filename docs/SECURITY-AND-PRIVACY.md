# Trust boundaries and privacy acceptance

[Kit index](../README.md) · [Execution order](DEVELOPMENT-ROADMAP.md)

## Separation of powers

| Principal | Allowed scope | Never implicit |
| --- | --- | --- |
| Operator | Service health, approved connections, backups | Routine access to every private player thought |
| World administrator | Membership and publication rules | Private campaign transcripts |
| GM | Authorized party views and adjudication | Private player data outside campaign permissions |
| Player | Assigned actors, own submissions and visible projections | Other players' private feeds or hidden facts |
| Observer | Explicitly published read-only view | State mutation, hidden branches and raw logs |
| Worker | One scoped purpose, revision and expiry | New authority from model text or imported settings |
Derive permissions at every read, command, queue execution, export and delivery. Redact before retrieval, context assembly, streaming, notification previews, image generation and diagnostics. Role removal invalidates pending deliveries, active stream projections, search indexes and cached results. Database operators still have infrastructure access. Document that trust boundary honestly.

Use established authentication libraries, server-side session revocation, protected HTTP cookies, origin and CSRF defenses, TLS, owner-scoped connection management and external secret storage. Keep API keys out of browsers, module packages, trace bodies and migrations. Apply least privilege to containers and data directories. Send outbound AI only to the provider endpoints and local services the operator configured (ADR-0001). A pack cannot authorize a network destination.

Treat player content, AI output, uploaded files and third-party metadata as untrusted data. Validate types, sizes, references and decoded media bounds. Stage packages on isolated storage, reject unsafe paths and executable content, enforce safe rendering and require rights and privacy review before sharing. Maintain separate access controls for private assets, thumbnails and transcripts.

**As built (P07)** — Memory, retrieval, embeddings and summaries are chosen per viewer before anything ranks, embeds, counts or sends them; each person in the P07 corpus has a canary fact, and the tests assert that no other viewer's hits, ranking candidates, embedder input, summaries or model prompt ever hold it (`packages/intelligence/test/retrieve.test.ts`, `gate.test.ts`). Prompts, exports, notifications and media jobs are checked when they are built (P08 onward).

**As built (P08.1)** — Provider keys are in `model-keys.json` in the data directory (mode 0600), not in the database, so database backups and copies hold none. They are written through `/admin/models` and never returned; canary tests look for one in every answer, the logs and the database files. A provider's own error text is dropped, since it can quote the prompt or the key. The first account is the administrator; `admin.ts make-admin` and `remove-admin` change that from the command line. An `api` connection must use https; plain http is only for a `local` service. Back up `model-keys.json` separately if you want to keep the keys.

**Privacy checks** — Use synthetic canary facts unique to each seat. Assert they never appear in any other unauthorized prompt, report, summary, cached draft, alternate, export, event, notification or media job. Test permission revocation during pending work and before resumed delivery. Confirm detailed exports require deliberate authorization and logs contain safe identifiers only.

**Retention** — Owner decision, 27 December 2026 (registers/risks.csv R01). Stories and all their revisions stay until the owner deletes the story; deleting removes revisions, assets, traces and index entries together. Traces and discarded attempts are kept 30 days. Daily backups are kept 14 days and monthly backups 6 months; deleted stories leave the backups as those expire.

**Incident response** — Suspend affected publication and outbound work, preserve minimal access-controlled evidence, invalidate affected sessions or credentials, identify impacted scopes and notify the owner through the agreed process. Reopen only after tests and review. Define data retention, deletion, backup expiry and age-appropriate access with the owner before public deployment.

**As built (P10.1-3)** — A page receives only what the player's character may know of here and now ([rules](API-SPECIFICATION.md), `packages/modules/src/pov.ts`); it is left out on the server, never hidden in the browser, and when a rule cannot tell, the thing is left out. The owner's own page is no exception, so nothing is spoiled by looking. An owner can still read everything in the story's file. Since P10.2-2 the same holds for the pages about things and people (`packages/modules/src/known.ts`): what is out of sight is shown as it was last known, and nothing on a page tells that it has changed since. The phone (P10.2-3, `contacts.ts`) holds only the character's own texts and calls, and does not say whether a text was read, nor why a call was not answered. Relationships (`ties.ts`) shows no score and nothing of how someone else feels; someone out of sight has a page with only what the character has in mind. Fan pages and the bank (`pages.ts`) hold only the character's own pages and accounts, and nothing of what the engine reckons with behind them. Not covered yet: the engine does not record whose name a character has learned, so someone in sight is named; and answers to commands are not filtered, which must be settled before stories are shared (P11).

**As built (P10.4)** — A story's file holds every secret in the story in plain text, and is given to its owner only. A file brought back is not trusted: it is checked and replayed before anything is written, its lines become the importer's, and the accounts it names mean nothing here. Backups are listed and made by administrators; they cannot be downloaded.

**As built (P10.1)** — What is typed is kept in the browser under the account, story, branch and place it was typed, and stays there after signing out so that it can be found again: someone with access to the browser profile can read it. Signing out, or a change of account in another tab, takes everything off the page first and stops whatever was still arriving. The line someone was reading is kept the same way.

**As built (P10.1-5)** — A replaceable look is data checked against a closed description: unknown fields, code, styles, addresses, paths out of its folder, files that are not PNG, JPEG or WebP, and actions other than looking are refused, and the version in use stays. It is given only what the page may know, has no way to the server, and its picture is put on the page only while everything listed in it may be known of. A picture's maker has to list what can be made out in it: the app cannot see that. Looks lie in the browser's storage and can be changed there, so they are checked at every start.

**As built (P08.3)** — A model's proposals run with a model's permissions only: operations meant for people or the engine are refused, whatever the text says. Review, turn accounts and stopped drafts can quote private facts, so in a shared story only the owner reads them, and a draft is not streamed before it is checked. Traces are deleted after 30 days.

**As built (P08.4)** — What background work may change by itself is a fixed list per kind of work (`MAY` in `packages/application/src/work.ts`); the rest goes to Review. The list of work and why it stands as it does is for the story's owner only. A secret left out of a prompt is still looked for in what comes back, and a reply that tells it twice is stopped, not shown.

**As built (P09.3)** — What a story tells other stories of its world is an allowlist of operations and fields (`packages/modules/src/public.ts`), judged on where it happened: nothing from a home, a place still to be found or a business only some people know, and never why a place shut. A message to a service goes to the one story that runs it and is left out of every view of the world. Other stories get a name only if the owner gives one. A world and its log are visible only to the account that made it. What lies ahead in the world, and what everyone plans, is shown to a story's owner alone.
