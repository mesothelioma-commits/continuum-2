// Boundary checks that dependency-cruiser cannot express (part of npm run lint:imports):
//  1. packages/core is pure: no ambient clock, randomness, environment, timers, network or global state. Time and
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
for (const f of files(join(ROOT, 'packages/core/src'))) {
    readFileSync(f, 'utf8').split('\n').forEach((line, i) => {
        const code = line.replace(/\/\/.*$/, '');
        for (const [re, what] of BANNED) if (re.test(code)) problems.push(`impure: ${rel(f)}:${i + 1} ${what}`);
    });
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
