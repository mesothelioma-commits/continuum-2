import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

test('P17.5 artifact drift, missing controls, missing ownership and failed tails block acceptance', () => {
    const r = spawnSync(process.platform === 'win32' ? 'python' : 'python3',
        ['-I',fileURLToPath(new URL('../p17/test_accept.py',import.meta.url))],{ encoding:'utf8' });
    assert.equal(r.status,0,r.stderr || String(r.error));
});
