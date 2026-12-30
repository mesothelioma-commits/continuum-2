# Docker and copy verification, 30 December 2026

The [verification record](../evidence/audit-2026-12-30/docker-copy.md) covers local commit 2bd75c1. The isolated Compose project passed on loopback 15280 with synthetic data. The existing playtest on 5280 remained available. No deployment, live backup or provider call took place.

Use the explicit 2.0 mode in [recovery instructions](../docs/RECOVERY.md). The old invocation still selects the legacy installation. No server target was selected. One concurrent run timed out during stop. The Node 24 standalone run passed with the original 20-second grace period.
