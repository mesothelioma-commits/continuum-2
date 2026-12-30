# Self-hosting, release and recovery

[Kit index](../README.md) · [Execution order](DEVELOPMENT-ROADMAP.md)

## Proposed deployment

Target a small self-hosted Docker Compose installation on the owner's Matrix server. Stage on a separate project, storage root, database, host route and network. Use one versioned server and web distribution, one worker entry point and PostgreSQL unless P02 selects another validated database (ADR-0004 chose SQLite, which needs no database container). Keep optional model, voice and media services independent. No mandatory cloud infrastructure beyond approved model connections. Preserve existing proxy and private access arrangements until a reviewed change is necessary.

Use pinned build artifacts and migration versions, non-root processes, scoped data mounts and external secret injection. Expose the web entry through the existing TLS proxy. Keep database and worker administration internal. Configure trusted forwarded headers, streamed-response handling, idle timeouts and connection health. Test mobile reconnect through the actual proxy.

**Startup** — Verify configuration and storage, run the reviewed migration once under a deployment lock, validate schema, start the service, start worker leases, then enable routing. Liveness tests process health. Readiness checks schema compatibility, storage and required local services. Provider outage degrades model capability visibly without making existing stories unreadable.

**Shutdown** — Stop new writes, drain leases within a deadline, persist interrupted outcomes, flush outbox, stop worker then service. Restart must not replay unknown billable work automatically. Track queue lag, errors, memory, saturation, available storage, last verified backup, state version and model latency without logging story content. As built (P08): the server's worker runs two lines, one for reading replies and notes and one for background work, so a reply is never read behind the world's own business. A job that was calling a model when the server stopped is left as unknown when its lease ends: it is not run again, and a reply it was reading goes to Review.

**Backups (P10.4)** — An administrator makes a checked copy of the whole database from Home ("Back up now") or `POST /api/v2/admin/backups`: `<data>/backups/manual-<time>.sqlite`. It holds every account, password hash and story, but not `model-keys.json`. It is on the same disk: copy it elsewhere for safety. To go back to one: stop the server, move `continuum.sqlite`, `continuum.sqlite-wal` and `continuum.sqlite-shm` aside, put the copy in place as `continuum.sqlite`, start the server. Nothing makes or removes backups by the clock yet; the retention decision (daily for 14 days, monthly for 6 months) is P14.1. One story alone is kept and restored as a file, without stopping anything (docs/API-SPECIFICATION.md, "Story files").

### Rollout checklist

- [ ] Freeze candidate SHA, image digests, module lock, schema, migration journal and release notes. Verify prior restore, private checks and independent review.
- [ ] Take a database-consistent backup with matching assets, configuration references and module bundles. Store a protected copy outside the primary failure domain. Record proposed initial recovery objectives with the owner before launch.
- [ ] Restore on an isolated volume with all outbound work disabled. Verify integrity, identity maps, a representative story and a synthetic continuation. Measure actual recovery time and recovery point.
- [ ] Obtain explicit authorization for production cutover. Deploy a disposable canary, then an approved personal campaign, trusted party and wider release in distinct rings. Review after 24 hours and seven days.
- [ ] Halt expansion on data mismatch, hidden disclosure, runaway processing, duplicate committed action or unverified backup. Follow MIGRATION-STRATEGY.md for rollback. Never run an older executable against an incompatible newer schema.
- [ ] Maintain user-facing known issues, service runbook, reporting contact, media storage forecast, retention decisions and rollback ownership. Public or paid distribution requires a separate decision on rights, privacy, support and operational capacity.

Do not treat this design document as a deployable Compose file. P03 added the development image (Dockerfile: non-root, production dependencies only, data in /data, readiness health check) and compose.yaml (own project and volume, localhost only, read-only root filesystem, no capabilities). Production configuration is validated in P18. Since P04 the server saves a checked copy (for example before the P05 upgrade to schema version 5) of an existing database in `backups/` under the data directory before any schema upgrade (VACUUM INTO, then an integrity and version check); rolling back means stopping the server and restoring that copy. The background worker runs inside the server process and stops with it.

## Optional services

A normal install needs no media or transport service. [Optional integration settings](OPTIONAL-INTEGRATIONS.md) are server-local. Omit CN2_INTEGRATIONS_FILE to disable all three. Retain the data directory. An interrupted submission remains available for reconciliation. Do not retry a paid request to find out whether it succeeded.
