// Generate the module reference from the definitions (P05.4): docs/modules/OPERATIONS.md and one golden fixture
// file per module version in fixtures/modules. Default: check only, exit 1 and list every file that differs or
// should not be there. With --write: rewrite them (review the diff before committing; never to make a test pass).
// Run: node tools/gen-modules.ts [--write]
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { CATALOG, renderFixtures, renderOperationsDoc } from '@cn2/modules';

const ROOT = join(import.meta.dirname, '..');
export const DOC = join(ROOT, 'docs', 'modules', 'OPERATIONS.md');
export const FIXTURES = join(ROOT, 'fixtures', 'modules');

const wanted = new Map<string, string>([[DOC, renderOperationsDoc(CATALOG)]]);
for (const f of renderFixtures(CATALOG)) wanted.set(join(FIXTURES, f.file), `${JSON.stringify(f.content, null, 2)}\n`);
const stray = existsSync(FIXTURES) ? readdirSync(FIXTURES).map(n => join(FIXTURES, n)).filter(p => !wanted.has(p)) : [];

const rel = (p: string) => p.slice(ROOT.length + 1).replaceAll('\\', '/');
if (process.argv.includes('--write')) {
    mkdirSync(FIXTURES, { recursive: true });
    mkdirSync(join(ROOT, 'docs', 'modules'), { recursive: true });
    for (const [p, text] of wanted) writeFileSync(p, text);
    for (const p of stray) rmSync(p);
    console.log(`gen-modules: wrote ${wanted.size} files${stray.length ? `, removed ${stray.map(rel).join(', ')}` : ''}`);
} else {
    const drift = [...wanted].filter(([p, text]) => !existsSync(p) || readFileSync(p, 'utf8') !== text).map(([p]) => `differs: ${rel(p)}`);
    for (const p of stray) drift.push(`not generated: ${rel(p)}`);
    for (const d of drift) console.log(d);
    console.log(`gen-modules: ${drift.length} problems`);
    process.exit(drift.length ? 1 : 0);
}
