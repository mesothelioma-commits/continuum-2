# Native backup and recovery

[Documentation](README.md) · [Play](PLAY.md) · [Local setup](LOCAL-SETUP.md)

## Keeping copies

An administrator can use **Back up now** on Home. The server checks at startup and every 15 minutes for the first copy of each UTC day and month. Missed periods stay empty. After required copies succeed it expires automatic daily snapshots at day 14 and monthly snapshots after six calendar months, using the last day if needed. Manual and pre-upgrade copies stay until an operator removes them. Monitor free space and the last good backup. The server needs a private backups directory with hard link support on the data volume.

Snapshots contain private accounts, password hashes and story data. Keep the matching executable, module bundle and protected configuration separately. Database copies exclude model-keys.json. Protect a second copy on separate storage within the approved environment. Check its digest independently. A digest alone cannot authenticate a file.

## Isolated 2.0 diagnostics

For synthetic verification, run `bash tools/p03/compose_check.sh 15280` from the repository with Node 24, Docker and Compose v2. The checker uses a new project, image, loopback port, network, synthetic account and data volume. It refuses port 5280. It exercises a mock turn, copies the new database, changes a title in the copy and checks the original after restarting its own server. It removes its test resources, including synthetic backups.

For an authorized server diagnostic, identify the SSH alias and the running **2.0** container first. The Docker CLI must be able to use Docker over SSH on that server. Use a fresh label and a reviewed script that outputs only approved aggregates. Example with placeholders from the repository root

    CN_HOST=server-alias bash tools/real_copy_run.sh --v2 container-name audit-001 tools/copy-summary.mjs

The legacy invocation without a mode still targets the original installation. Never use it for 2.0. The 2.0 mode expects the official image layout with /app, CN2_DATA_DIR=/data and a mounted /data directory. It uses the running image ID. A helper opens the mounted source read-only, takes an online SQLite backup and checks integrity, foreign keys, migration version and row counts for stories, branches, events, occurrences and revisions. The current schema has no messages table. If counts diverge, investigate concurrent activity and repeat with a fresh label.

The checked backup remains in the named server volume printed by the runner. Protect that volume as private data. A separate work volume gets a byte-checked copy. The diagnostic runs without networking or source mounts, with the copy at `/r/work/continuum.sqlite`, the app path at `process.argv[2]` and additional arguments starting at index 3. The runner rechecks the original container and counts after the test and removes the work volume even on diagnostic failure. Only diagnostic output is saved locally in the ignored `scratch/real-copy-LABEL.out`. Both stdout and stderr are captured. Review scripts for sensitive output before use. A forced interruption can leave volumes behind. Inspect exact names and ownership before any cleanup.

## Restoring into a separate directory

Use Node 24 and trusted standalone snapshots. Work only on authorized copies. For production, require a fresh checked server-side backup, stop writes and keep all original files together on that server. Never transport real data to a workstation. Leave existing installations intact. The commands below use example paths.

```sh
node tools/p14/recover.ts inspect snapshots/current.sqlite
node tools/p14/recover.ts restore snapshots/current.sqlite recovery/trial
node tools/p14/recover.ts rollback snapshots/before.sqlite recovery/earlier snapshots/current.sqlite 20
```

Check the schema, hash, accounts and story counts against the source record. Restore checks SQLite integrity and references, stages a database with a recovery report and publishes the directory after verification. The parent must be private. Never open a staging directory. After interruption, retry with the same inputs. An unchanged published result is recognized. Use another unused destination if the result has changed.

For rollback, use a verified pre-upgrade snapshot and a distinct checked snapshot of the latest play. Supply the earlier executable's maximum schema (20 in this example). Only the earlier snapshot becomes continuum.sqlite. Newer play stays in preserved.sqlite and the original installation. The earlier build cannot see subsequent play. No automatic merge exists. Keep both timelines and obtain owner approval before choosing which one to serve.

Before resuming, check an isolated instance with outbound work disabled, compare transcripts, cold replay and counts and confirm access controls and credentials. An older snapshot may undo account revocations. Reconcile them before enabling access. No command here starts or switches a service.

## One story

**Campaign runs require an installation backup.** [Start Campaign](START-CAMPAIGN.md) blocks raw story export because the file would contain private simulation data.

For eligible stories, choose **Home → More → Save a copy**. To import the file, choose **Restore a story**, review the preview and choose **Restore as a new story**. The original remains in place.

The owner can pin one campaign edition through Assets. A file contains the edition's public content, the owner's picture records and available bytes by default. Relink missing images with matching PNGs. Imported branches with world links start in separate paused worlds. The original world and other players remain untouched. Keep private files protected. Use a full database snapshot when restoring an installation.

## Upgrade checks

The [campaign launch update](../handoffs/2026-12-29-start-campaign.md) requires migration 23. Check the target build’s schema before restoring.

Schema 22 includes context manifest runs in the traces table. Back up the entire database and retain the pre-upgrade snapshot. On isolated restore verify old and new trace reads before accepting writes. A schema 21 binary must refuse a 22 database.
