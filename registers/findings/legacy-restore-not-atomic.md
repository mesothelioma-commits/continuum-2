# Legacy finding · restore is not atomic

Found 27 December 2026 in the P00.4 rehearsal on a copy of the real database ([evidence](../../evidence/P00/P00.4.md)).

`applyPendingRestore` (continuum-next app/backup.mjs, 0.99.160) deletes the database's -wal and -shm files, then copies the backup over the database in place. When the copy fails part-way (seen: EPERM, the file owned by another user; possible: a full disk), the database is left empty or partial and the server starts on it. The copy saved before the restore is whole, so it can be recovered by hand.

v2 obligation: restore into a new file beside the database, check it (integrity, counts), then rename over the old one; on any failure the old database stays as it was. Test: fail the copy part-way and assert the original opens unchanged. Owner: P01.3 (historical failures to test obligations), P04 (state and recovery).
