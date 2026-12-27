// P03.1: the import lint accepts the workspace as it is and refuses each forbidden dependency in
// docs/ARCHITECTURE.md. Each case plants one file, runs the lint, expects it to fail naming the rule, and removes it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

const ROOT = join(import.meta.dirname, '..', '..');
const DEPCRUISE = join(ROOT, 'node_modules', 'dependency-cruiser', 'bin', 'dependency-cruiser.mjs');

function lint(): { ok: boolean; out: string } {
    const a = spawnSync(process.execPath, [DEPCRUISE, '--config', '.dependency-cruiser.cjs', 'apps', 'packages'], { cwd: ROOT, encoding: 'utf8' });
    const b = spawnSync(process.execPath, ['tools/check-boundaries.mjs'], { cwd: ROOT, encoding: 'utf8' });
    return { ok: a.status === 0 && b.status === 0, out: a.stdout + a.stderr + b.stdout + b.stderr };
}
function planted(files: Record<string, string>, expect: RegExp) {
    const paths = Object.keys(files).map(p => join(ROOT, p));
    try {
        for (const [p, body] of Object.entries(files)) { mkdirSync(dirname(join(ROOT, p)), { recursive: true }); writeFileSync(join(ROOT, p), body); }
        const r = lint();
        assert.equal(r.ok, false, 'the lint should refuse this');
        assert.match(r.out, expect);
    } finally {
        for (const p of paths) rmSync(p, { force: true });
    }
}

test('the workspace as it is passes', () => { const r = lint(); assert.ok(r.ok, r.out); });
test('core cannot import persistence', () => planted({ 'packages/core/src/zz-bad.ts': "import '@cn2/persistence';\n" }, /packages-core-allowed/));
test('core cannot use node built-ins', () => planted({ 'packages/core/src/zz-bad.ts': "import 'node:fs';\n" }, /core-no-builtins/));
test('core cannot read the clock', () => planted({ 'packages/core/src/zz-bad.ts': 'export const t = Date.now();\n' }, /impure: packages\/core\/src\/zz-bad\.ts:1 Date\.now/));
test('intelligence cannot import persistence', () => planted({ 'packages/intelligence/src/zz-bad.ts': "import '@cn2/persistence';\n" }, /packages-intelligence-allowed/));
test('persistence cannot import intelligence', () => planted({ 'packages/persistence/src/zz-bad.ts': "import '@cn2/intelligence';\n" }, /packages-persistence-allowed/));
test('web cannot import application', () => planted({ 'apps/web/src/zz-bad.ts': "import '@cn2/application';\n" }, /apps-web-allowed/));
test('production code cannot import testkit', () => planted({ 'apps/server/src/zz-bad.ts': "import '@cn2/testkit';\n" }, /testkit-only-in-tests/));
test('no relative imports across packages', () => planted({ 'packages/application/src/zz-bad.ts': "import '../../core/src/index.ts';\n" }, /no-relative-import-across-packages/));
test('packages cannot import apps', () => planted({ 'packages/application/src/zz-bad.ts': "import '../../../apps/server/src/index.ts';\n" }, /packages-never-import-apps/));
test('workspace imports must be declared', () => planted({ 'apps/server/src/zz-bad.ts': "import '@cn2/core';\n" }, /undeclared: apps\/server\/src\/zz-bad\.ts imports @cn2\/core/));
test('a dev dependency is for tests only', () => planted({ 'packages/persistence/src/zz-bad.ts': "import '@cn2/testkit';\n" }, /undeclared: packages\/persistence\/src\/zz-bad\.ts imports @cn2\/testkit/));
test('no import cycles', () => planted({ 'packages/contracts/src/zz-a.ts': "import './zz-b.ts';\nexport const a = 1;\n", 'packages/contracts/src/zz-b.ts': "import './zz-a.ts';\nexport const b = 2;\n" }, /no-circular/));
