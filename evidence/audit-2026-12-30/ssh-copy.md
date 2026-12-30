# Server-side copy verification, 30 December 2026

The remote workflow limitation in the [local Docker check](docker-copy.md) is resolved for the tested installation. The runner at implementation commit `2bd75c127f77471bec26d118160d9df69de6e4a2` was unchanged at `0acddd59d3bfe1da0171a07bc18985c197920960`. The server reported Continuum 2.0 build `9a0817d` on Docker 27.5.1 with a bind mount at /data. The server revision was unavailable in the local Git history, so source equivalence was not established.

The saved host key matched. The default account failed authentication. The owner-confirmed account succeeded. The [approved workflow](../../tools/real_copy_run.sh) ran in explicit 2.0 mode over Docker SSH with the [aggregate diagnostic](../../tools/copy-summary.mjs). Host and account details, the volume identifier and the output are excluded from this record.

|Check|Observed|
|---|---|
|Source and backup|Read-only source mount and SQLite handle. Online backup passed integrity, foreign-key, migration and count comparisons.|
|Isolation|Separate work volume, different file, matching digest. Diagnostic ran with networking disabled and no source or backup mount.|
|Output|The command exited zero. The ignored local report contained exactly five integer aggregates. No story text or database file was exported.|
|Afterward|Source counts matched. The original container remained healthy with the same start time and zero restarts. The checked backup volume remained and the work volume was absent. The local playtest retained its process ID and returned healthy.|
|Local checks|Four copy regression tests passed. Structural verification passed with 480 matching reference blobs.|

This verifies the copy process for that server and image. It does not assess gameplay quality, prove a restore, or verify delivery of local fixes to the server. No deployment, live database change, restart or live model call was requested by the workflow.
