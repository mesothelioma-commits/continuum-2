import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

test('P15.4 missing, duplicated, changed or unverified evidence blocks release', () => {
    const r = spawnSync(process.platform === 'win32' ? 'python' : 'python3',
        ['-I',fileURLToPath(new URL('../p15/test_report.py',import.meta.url))],{ encoding:'utf8' });
    assert.equal(r.status,0,r.stderr || String(r.error));
});
