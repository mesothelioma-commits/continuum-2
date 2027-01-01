# Self-hosting, release and recovery

[Documentation](README.md) · [Roadmap](DEVELOPMENT-ROADMAP.md)

## Local development

Follow [local setup](LOCAL-SETUP.md) for the working Node and Compose paths. The [Compose file](../compose.yaml) publishes only on localhost. The [image](../Dockerfile) runs as a non-root user with data under `/data`. The server runs its own background worker. SQLite stores the installation in `continuum.sqlite`.

Before upgrading an existing installation, make and verify a [separate backup](RECOVERY.md). On startup the server makes a checked pre-upgrade copy under `backups/` before migrating an existing database. Keep the matching build and configuration.

## Proposed deployment

Target a small self-hosted Docker Compose installation on the owner's Matrix server. Stage on a separate project, storage root, database, host route and network. Keep the web and server builds together and follow the [SQLite decision](../decisions/ADR-0004-database.md). Keep optional model, voice and media services independent. No mandatory cloud infrastructure beyond approved model connections. Preserve existing proxy and private access arrangements until a reviewed change is necessary.

Use pinned build artifacts and migration versions, non-root processes, scoped data mounts and external secret injection. Expose the web entry through the existing TLS proxy. Keep database and worker administration internal. Configure trusted forwarded headers, streamed-response handling, idle timeouts and connection health. Test mobile reconnect through the actual proxy.

**Startup** — Verify configuration and storage, run the reviewed migration once under a deployment lock, validate schema, start the service, start worker leases, then enable routing. Liveness tests process health. Readiness checks schema compatibility, storage and required local services. Provider outage degrades model capability visibly without making existing stories unreadable.

**Shutdown** — Stop new writes, drain leases within a deadline, persist interrupted outcomes, flush outbox, stop worker then service. Restart must not replay unknown billable work automatically. Track queue lag, errors, memory, saturation, available storage, last verified backup, state version and model latency without logging story content. As built (P08): the server's worker runs two lines, one for reading replies and notes and one for background work, so a reply is never read behind the world's own business. A job that was calling a model when the server stopped is left as unknown when its lease ends: it is not run again, and a reply it was reading goes to Review.

**Backups (P14)** Follow the [recovery guide](RECOVERY.md) for automatic retention, administrator copies, protected off-volume storage and rollback into a separate directory. Budget for daily, monthly and permanent snapshots plus staging space. Test hard links and restore before relying on the destination volume.

### Rollout checklist

- [ ] Freeze candidate SHA, image digests, module lock, schema, migration journal and release notes. Verify prior restore, private checks and independent review.
- [ ] Take a database-consistent backup with matching assets, configuration references and module bundles. Store a protected copy outside the primary failure domain. Record proposed initial recovery objectives with the owner before launch.
- [ ] Restore on an isolated volume with all outbound work disabled. Verify integrity, identity maps, a representative story and a synthetic continuation. Measure actual recovery time and recovery point.
- [ ] Obtain explicit authorization for production cutover. Deploy a disposable canary, then an approved personal campaign, trusted party and wider release in distinct rings. Review after 24 hours and seven days.
- [ ] Halt expansion on data mismatch, hidden disclosure, runaway processing, duplicate committed action or unverified backup. Follow [native recovery](RECOVERY.md) for rollback. Never run an older executable against an incompatible newer schema.
- [ ] Maintain user-facing known issues, service runbook, reporting contact, media storage forecast, retention decisions and rollback ownership. Public or paid distribution requires a separate decision on rights, privacy, support and operational capacity.

Production validation belongs to [P18](DEVELOPMENT-ROADMAP.md) and remains open.

## Optional services

A normal install needs no media or transport service. [Optional integration settings](OPTIONAL-INTEGRATIONS.md) are server-local. Omit CN2_INTEGRATIONS_FILE to disable all three. Retain the data directory. An interrupted submission remains available for reconciliation. Do not retry a paid request to find out whether it succeeded.

## Candidate control

[Local acceptance](../evidence/P17/P17.5.md) covers the directly executed source and built web files. The freeze excludes deployment images. Require target image digests, backups, private checks, independent signatures and explicit owner authorization separately.

## Android web app

Serve the production build at the root of the configured HTTPS origin. Keep `/manifest.webmanifest`, `/sw.js` and the artwork accessible before sign-in. Allow same-origin manifests and workers if the proxy adds a content security policy. Let the browser revalidate HTML, the manifest, the worker and unversioned artwork.

Deploy the entire web `dist` directory together. The production build adds the first 12 hex digits of each PNG's SHA-256 to the install icon filename in the output manifest. Changing the artwork gives Android a fresh URL while the manifest path, app ID and launch URL stay fixed. Forward all `/continuum-*.png` paths, including the original names for older manifests. Also forward `/favicon.ico`, `/favicon.svg`, `/favicon-32.png`, `/apple-touch-icon.png` and all `/continuum*.svg` variants. The build generates Brotli and gzip variants next to the SVGs.

After publishing, fetch the public manifest and check that each listed icon returns a PNG and matches the corresponding source image. [Chrome's manifest update process](https://web.dev/articles/manifest-updates) can delay an installed app's launcher refresh.

The worker requests pages from the network and only supplies a static reconnect page on network failure. API and health traffic bypass it. It writes nothing to Cache Storage. Normal server responses, session checks and existing device-local draft storage remain in effect.

## Local story maintenance (opt-in, Linux only)

Set CN2_LOCAL_OWNER to the account name of an active administrator who owns the target story. Restart to enable or remove the setting and restart to disable. Only enable in a private service container with a private writable temporary filesystem. Access to the service UID or root grants access to this tool without an app password. It listens on a Unix socket in a private directory, never on TCP. Do not share the temporary directory, expose the socket or grant untrusted users container access.

Run `node apps/server/src/owner-cli.ts` as the service user in the container with one JSON object on stdin. Audit with `{"action":"audit","story":"<story UUID>"}`. Output includes the current branch, head, story time, player location, visible people and up to twelve effective clock events. Keep this private. The tool does not return story messages, provider settings or hidden state.

Preview with `{"action":"preview","story":"<story UUID>","branch":"<branch UUID>","head":"<current head>","at":"YYYY-MM-DDTHH:mm","change":{"advance":5}}`. Review the event types and requested change. With the owner's authorization repeat with action `apply`. The server rechecks the same branch, head and time and plans again before committing through the normal preview service. Audit afterward. On interruption or stale state audit again before considering any new request.

One change per request. Advance accepts 1 to 60 minutes. Use `{"playerPlace":"Gallery"}` to relocate the player alone, `{"place":"Gallery"}` to change scene location without carrying people, or `{"summary":"The doors open."}` to correct the scene summary. Normal module validation applies. A clock advance can bring scheduled work due. No direct file edits or arbitrary operations are available.

### Initial tracker limits from the local tool

An enabled administrator owner can initialize the active tracker connection once with `{"action":"tracker-limits","story":"<owned story UUID>","expectedOutput":8000,"normal":6000,"retry":10000}` on the private command described above. This setting affects every story using that connection for extraction. It requires the expected usual output limit and both tracker overrides to be unset. It changes no story, key, provider address or assignment. Subsequent edits use the administrator model connection form. A higher retry maximum can increase token charges.

### Installing a subsequent campaign version locally

The opt-in owner socket accepts a single compact JSON line up to 2 Mi characters. For campaign-update send action, story (owned story UUID) and file (the complete campaign file object). Only the configured administrator who owns a normal full campaign instance can install the same campaign ID at its pinned version plus one. The base edition must be in the account library. Preview returns the version and an approval digest. Resubmit the identical request with approve set to that digest after checking the preview. The application performs normal checksum, content and initialization validation and refuses replacement of an existing version. The command never launches, upgrades or edits a story. Use the authenticated Library for larger files. Keep private packages and command input outside the repository and logs.

## Optional party hooks

Forward the two [signed party POST endpoints](OPTIONAL-INTEGRATIONS.md#discord-and-slack-parties) unchanged over HTTPS. Maintain clock synchronization. No incoming message subscription or additional port is needed. Keep a single server writer for party-channels.json in the data directory. Restrict backups and rotate credentials after exposure. Before restoring older data stop the service and set aside the channel file to prevent publishing to stale links. Reconnect explicitly after checking membership.

## Owner continuity maintenance

The local owner socket accepts a bounded change.ops array through preview and apply. It allows selected scene, clock, wardrobe, memory, private media, definition and story operations. Use the exact branch, head and current minute. A running turn or stale head blocks the change. Preview first and compare resulting events on a checked copy. The owner command applies the validated batch through normal history. It cannot edit transcript lines. A separate dismiss-reviewed request takes explicit review IDs for the current story and revision, excluding untracked work. Check the count returned. This step closes reviewed proposals without applying them. Never automatically accept old time or physical proposals.

## Targeted corrections on a checked copy

The private owner tool accepts a nonempty person.profile replacement of up to 4,000 characters for an exact actor ID. A batch can also contain one optional change.purchase alongside change.ops. Supply account (the player character's in-story account ID), expectedCents (its current balance), cents (a positive cost up to 10,000) and memo. Confirm estimates with the owner and mark them in the memo. The tool rejects other owners, credits, stale balances and overdrafts. It submits the debit with the rest of the validated command batch. It has no external payment capability.

For an additive campaign-update, retainReferences set to true copies the previous edition's account-selected narration references on first installation. Installation and preference copy share a transaction. Replaying the installation leaves existing preferences alone. The active story keeps its original pin.
