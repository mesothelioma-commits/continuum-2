import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

test('P16.5 reject partial play, privacy leaks, duplicated testers and incomplete recovery', () => {
    const r = spawnSync(process.platform === 'win32' ? 'python' : 'python3',
        ['-I',fileURLToPath(new URL('../p16/test_qualification.py',import.meta.url))],{ encoding:'utf8' });
    assert.equal(r.status,0,r.stderr || String(r.error));
});
