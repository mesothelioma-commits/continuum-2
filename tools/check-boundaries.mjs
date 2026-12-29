// Boundary checks that dependency-cruiser cannot express (part of npm run lint:imports):
//  1. packages/core and packages/modules are pure: no ambient clock, randomness, environment, timers, network or global state. Time and
//     ids come in through the Context.
//  2. Every workspace package imported (@cn2/...) is declared in the importing package's package.json.
// Run: node tools/check-boundaries.mjs
import { readdirSync, readFileSync, statSync, existsSync } from 'node:fs';
import { join, relative } from 'node:path';

const ROOT = join(import.meta.dirname, '..');
const rel = f => relative(ROOT, f).replaceAll('\\', '/');
const SKIP = new Set(['node_modules', 'dist', 'test-results']);
const files = d => readdirSync(d).flatMap(n => {
    if (SKIP.has(n)) return [];
    const p = join(d, n);
    return statSync(p).isDirectory() ? files(p) : /\.(ts|tsx|mts)$/.test(n) ? [p] : [];
});
const problems = [];

const BANNED = [
    [/\bDate\.now\s*\(/, 'Date.now()'], [/\bnew\s+Date\s*\(\s*\)/, 'new Date()'], [/\bMath\.random\s*\(/, 'Math.random()'],
    [/\bperformance\.now\s*\(/, 'performance.now()'], [/\brandomUUID\b/, 'randomUUID'], [/\bprocess\./, 'process'],
    [/\bglobalThis\b/, 'globalThis'], [/\bsetTimeout\b|\bsetInterval\b/, 'timers'], [/\bfetch\s*\(/, 'fetch()'],
];
for (const f of ['packages/core/src', 'packages/modules/src'].flatMap(d => files(join(ROOT, d)))) {
    readFileSync(f, 'utf8').split('\n').forEach((line, i) => {
        const code = line.replace(/\/\/.*$/, '');
        for (const [re, what] of BANNED) if (re.test(code)) problems.push(`impure: ${rel(f)}:${i + 1} ${what}`);
    });
}

// 3. A module never imports another module's file: it reads other modules only through the engine (Reader), and only
//    those it declares. shared.ts, space.ts and the catalog files (index.ts, reference.ts) are not modules. A module may
//    also be a folder (packages/modules/src/media/): its files import each other, and from the folder above only the
//    shared helpers. prompt.ts, pov.ts, known.ts, contacts.ts, ties.ts, pages.ts, journal.ts, map.ts and world.ts read the whole catalog, as index.ts does: they may import modules, and no module may
//    import them.
const NOT_MODULES = new Set(['shared.ts', 'space.ts', 'when.ts', 'words.ts', 'forgotten.ts', 'sight.ts', 'willing.ts', 'planning.ts', 'public.ts', 'anatomy.ts', 'index.ts', 'reference.ts']);
const SRC = join(ROOT, 'packages/modules/src');
for (const f of files(SRC)) {
    const name = f.split(/[\\/]/).pop();
    const inFolder = rel(f).split('/').length > 4;
    if ((NOT_MODULES.has(name) || name === 'prompt.ts' || name === 'pov.ts' || name === 'known.ts' || name === 'contacts.ts' || name === 'ties.ts' || name === 'pages.ts' || name === 'journal.ts' || name === 'map.ts' || name === 'world.ts') && !inFolder) continue;
    for (const m of readFileSync(f, 'utf8').matchAll(/from\s+['"](\.\.?)\/([\w-]+(?:\/[\w-]+)*)\.ts['"]/g)) {
        const [, up, path] = m;
        const ok = inFolder ? (up === '.' && !path.includes('/')) || (up === '..' && NOT_MODULES.has(`${path}.ts`) && path !== 'index' && path !== 'reference')
            : up === '.' && (NOT_MODULES.has(`${path}.ts`) || (name === 'index.ts' && /^[\w-]+\/index$/.test(path)));
        if (!ok) problems.push(`cross-module import: ${rel(f)} imports ${up}/${path}.ts`);
    }
}

const workspaces = ['packages', 'apps'].flatMap(top => readdirSync(join(ROOT, top)).map(n => join(ROOT, top, n))).filter(d => existsSync(join(d, 'package.json')));
for (const dir of workspaces) {
    const pkg = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'));
    // Production code may use only `dependencies`; tests may also use `devDependencies`.
    const prod = new Set(Object.keys(pkg.dependencies ?? {}));
    const dev = new Set([...prod, ...Object.keys(pkg.devDependencies ?? {})]);
    for (const f of files(dir)) {
        const declared = /[\\/]test[\\/]/.test(rel(f)) ? dev : prod;
        for (const m of readFileSync(f, 'utf8').matchAll(/(?:from|import)\s*\(?\s*['"](@cn2\/[\w-]+)/g)) {
            if (m[1] !== pkg.name && !declared.has(m[1])) problems.push(`undeclared: ${rel(f)} imports ${m[1]}, not in ${rel(join(dir, 'package.json'))}`);
        }
    }
}

for (const p of problems) console.log(p);
console.log(`boundaries: ${problems.length} problems`);
process.exit(problems.length ? 1 : 0);
