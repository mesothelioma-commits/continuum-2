# Owner review levels

The queue is a read-only projection over existing review records and effective story history. No migration, bulk dismissal or historical actions. Routine entries cannot be replayed from the panel. Check the flag against Home and expand quiet groups in Review log. Historical diagnostics intentionally count raw statuses.

Focused verification uses apps/server/test/review-levels.test.ts, director.test.ts and the workspace corrections.spec.ts with synthetic stories. No live provider, physical device or full regression run. Roll back server and web together if needed.
