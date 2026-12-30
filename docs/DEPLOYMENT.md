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

Serve the production build at the root of the configured HTTPS origin. Keep the manifest, icons and service worker accessible before sign-in. Forward /manifest.webmanifest, /continuum-192.png, /continuum-512.png, /continuum-maskable.png and /sw.js to the application without rewriting them to the sign-in page. Allow same-origin manifests and workers if the proxy adds a content security policy. Avoid pinning the worker or HTML in a proxy cache.

The worker requests pages from the network and only supplies a static reconnect page on network failure. API and health traffic bypass it. It writes nothing to Cache Storage. Normal server responses, session checks and existing device-local draft storage remain in effect.
