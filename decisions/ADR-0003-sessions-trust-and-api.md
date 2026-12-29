# ADR-0003 Session ownership, trust boundaries, offline behavior, reconnect and API versioning

27 December 2026 · Owner decision · Accepted 27 December 2026 · for P02.3 · Builds on [ADR-0002](ADR-0002-standalone-app.md) and [TURN-CONTRACT](../docs/TURN-CONTRACT.md)

## Problem and constraints

With the native app as the only client, v2 must say who owns a turn while several tabs or devices watch one story, what the browser is trusted with, what happens without a connection, how a tab catches up, and how the server and an older open tab agree on a protocol. The current app writes a reply in the server process but lets a page act on what it last drew; the gameplay review found stale work and lost text where those meet.

## Decision

1. **The server owns every story.** Replies, checks, commits and background work run on the server (worker). The browser never generates, never holds a model key and never holds authoritative state: it shows projections and sends commands.
2. **One writer per branch at a time.** A branch has at most one active attempt. A send while a reply is being written is refused with the running attempt (409), and every tab can watch it or, if allowed, cancel it. Commands carry an id and the head they expect; a retry returns the same receipt; a stale head is refused with the current one (412), never merged.
3. **Many viewers.** Any number of tabs and devices of authorized accounts follow a story through one ordered event stream (server-sent events with Last-Event-ID). Each event carries the head it produced. A tab that misses events past the retained window reloads a snapshot.
4. **Trust boundaries.** Untrusted: the browser, player text, model output, imported files and packs. Model output only proposes; the engine validates. Workers get one scoped purpose, revision and expiry. The operator (the owner) has infrastructure access to the database and backups, and that is stated, not hidden. Outbound AI goes only to the connections the operator configured (ADR-0001). The deployment keeps today's exposure: the same reverse proxy, no new public routes without approval.
5. **Offline.** Playing needs the server; there is no offline play. Without a connection the app says so, keeps the draft on the device per story (since P10: per account, story and branch, [ADR-0006](ADR-0006-interface-design.md)), and disables sending. On reconnect it fetches the head first. If the story moved, the draft is kept and the player chooses to send it against the new head; nothing is sent automatically.
6. **Interrupted streaming.** A reply keeps being written on the server when a tab disconnects. On reconnect the tab resumes the stream from its last event, or shows the committed revision if the attempt finished. Streamed text is provisional until commit and is labeled so.
7. **API versioning.** Routes live under /api/v2. Changes inside v2 are additive. GET /capabilities returns the supported protocol range and the app build. The web app is served by the same server, so a page from an older build that falls outside the range is told to reload (426) instead of sending commands the server would misread. A breaking change gets /api/v3 with an overlap period.
8. **No SillyTavern at runtime.** Configuration validation requires no SillyTavern path, cookie, endpoint, SDK or plugin; the importer reads SillyTavern files only when the owner runs it (ADR-0002). P03.2 checks a fresh boot and readiness without AI secrets or SillyTavern; G10 checks a full session on two devices with nothing legacy present.

## Alternatives

- Generation in the browser (as SillyTavern does): rejected; keys would reach the browser and two tabs could generate at once.
- Last write wins between tabs: rejected; it is how stale edits overwrote newer work in the legacy audits.
- WebSockets for everything: rejected for now; server-sent events cover one-way streams and reconnect with fewer moving parts. WebSockets stay available for presence or party features if justified.
- Offline play with later sync: rejected; it needs merging of story history, the thing the contract forbids.

## Verification and rollback

P03.3 (two accounts cannot read each other's stories), Audit ce9ebc9 (27 December 2026, [record](../evidence/audit-ce9ebc9/README.md)) found that a head naming only a sequence let a change made on a parent land in a child forked at the same sequence. Point 2's head is therefore a version, `s<seq>@<branch>`, frozen when a command is made; it widens the v2 protocol additively (2.1), and a 2.0 page is told to reload under point 7. Forks are commands with receipts like any other change. P03.4 (a reconnecting browser shows the same response once), P13.1 and P13.2 (tabs and devices agree), G06 and G10. Until code exists this record is a design decision; reverting it reopens P02.3.
