# Compose and 2.0 copy verification

Implementation `2bd75c127f77471bec26d118160d9df69de6e4a2` on 30 December 2026. This updates the container and copy workflow limitations in [offline qualification](qualification.md). The application, package sources, Dockerfile and development Compose file are unchanged from the qualified application.

## Executed

- With Docker Desktop 28.4.0 and Compose v2.39.2, ran `bash tools/p03/compose_check.sh 15280` with Node 24.24.0 on the host. [Recorded checks](docker-copy-checks.txt) include the local mock server, health, UI, non-root runtime, read-only root, streaming, checked copies, exit zero and persistence across restart.
- The synthetic database reached migration 23. The current 2.0 schema replaces the early messages table with branch history. The backup and copy checks use stories, branches, events, occurrences, revisions and the schema version. The test verified an isolated title change, rejection of a diagnostic exiting 42, and a successful [aggregate report](../../tools/copy-summary.mjs). Each backup reopened with the original title. Synthetic backups were then removed. A normal server run retains its backup.
- Confirmed the original playtest remained responsive on loopback 5280 with the same process ID before, during and after verification. The final project left no listener on 15280, project container, image, network or volume. The temporary preliminary image was removed. Docker Desktop was started for this work and left running.
- `npm run check` passed TypeScript, import boundaries, generated module checks and 753 Node tests with no skips. [Regression tests](../../tools/test/copy-v2.test.ts) cover port and storage rejection, read-only checks, copy isolation, mismatched snapshots and failed diagnostics. Both shell scripts passed syntax checks. The 2.0 wrapper refused an absent CN_HOST before connecting.

## Failure and limits

One shell run used host Node 22 while the Node suite was running. Docker sent SIGTERM and then SIGKILL 20 seconds later, producing exit 137. The test rejected the nonzero exit and removed the stack. The standalone Node 24 shell run passed without a forced stop. The cause of the timeout remains unconfirmed.

No production or playtest database was read, copied or changed. The Docker operations were exercised locally using synthetic storage. Transport through a real SSH alias, an actual installation's mount permissions and behavior under production activity remain unverified. See the [operator instructions](../../docs/RECOVERY.md) before an authorized server run.
