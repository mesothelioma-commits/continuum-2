// Aggregate-only 2.0 diagnostic for tools/real_copy_run.sh --v2.
import { DatabaseSync } from 'node:sqlite';
const db = new DatabaseSync('/r/work/continuum.sqlite', { readOnly: true });
try {
    const result = db.prepare(`SELECT (SELECT count(*) FROM stories) stories,
        (SELECT count(*) FROM branches) branches,
        (SELECT count(*) FROM events WHERE type='turn.committed') committedTurns,
        (SELECT count(*) FROM occurrences) occurrences, (SELECT count(*) FROM revisions) revisions`).get();
    console.log(JSON.stringify(result));
} finally {
    db.close();
}
