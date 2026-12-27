// Dependency boundaries from docs/ARCHITECTURE.md ("Proposed workspace"). Each rule names the table row it enforces.
// Run: npm run lint:imports
const pkg = name => `^packages/${name}/`;
const src = name => `^packages/${name}/src/`; // layer rules bind production code; tests may also use testkit and node:test
const internal = '^(packages|apps)/';
const only = (from, allowed, why) => ({
    name: `${from.replace(/^\^/, '').replace(/\/src\/$/, '').replace(/\W+/g, '-')}-allowed`, // e.g. packages-core-allowed
    severity: 'error',
    comment: why,
    from: { path: from },
    to: { path: internal, pathNot: [from, ...allowed] },
});

module.exports = {
    forbidden: [
        { name: 'no-circular', severity: 'error', from: {}, to: { circular: true } },
        { name: 'not-to-unresolvable', severity: 'error', from: {}, to: { couldNotResolve: true } },
        { name: 'no-undeclared-dependency', severity: 'error', comment: 'Every import of a package must be declared in the importing package.json.', from: {}, to: { dependencyTypes: ['npm-no-pkg', 'npm-unknown'] } },
        { name: 'no-relative-import-across-packages', severity: 'error', comment: 'Import another package by its name, never by a relative path.', from: { path: '^(packages|apps)/([^/]+)/' }, to: { dependencyTypes: ['local'], dependencyTypesNot: ['aliased-workspace'], pathNot: '^$1/$2/' } },
        { name: 'packages-never-import-apps', severity: 'error', from: { path: '^packages/' }, to: { path: '^apps/' } },
        { name: 'no-spikes-or-tools', severity: 'error', comment: 'Spikes are throwaway and tools are offline scripts.', from: { path: internal }, to: { path: '^(spikes|tools)/' } },
        { name: 'testkit-only-in-tests', severity: 'error', comment: 'testkit: never with production credentials, never in production code.', from: { path: internal, pathNot: ['/test/', pkg('testkit')] }, to: { path: pkg('testkit') } },

        only(src('contracts'), [], 'contracts: wire and state schemas only; no runtime host imports.'),
        { name: 'contracts-no-builtins', severity: 'error', from: { path: src('contracts') }, to: { dependencyTypes: ['core'] } },
        only(src('core'), [pkg('contracts')], 'core: immutable context, command planning, pure reduction.'),
        { name: 'core-no-builtins', severity: 'error', comment: 'core: no network, storage or ambient clock (see also tools/check-boundaries.mjs).', from: { path: src('core') }, to: { dependencyTypes: ['core', 'npm'], pathNot: 'node_modules/zod/' } },
        only(src('modules'), [pkg('core')], 'modules: domain contracts and event handlers; no direct cross-domain writes (they go through the engine).'),
        { name: 'modules-no-builtins', severity: 'error', comment: 'modules: pure, like core.', from: { path: src('modules') }, to: { dependencyTypes: ['core', 'npm'], pathNot: 'node_modules/zod/' } },
        only(src('application'), [pkg('contracts'), pkg('core'), pkg('modules')], 'application: use cases and ports.'),
        { name: 'application-no-builtins', severity: 'error', comment: 'application: ports only; I/O lives behind them.', from: { path: src('application') }, to: { dependencyTypes: ['core'] } },
        only(src('persistence'), [pkg('contracts'), pkg('application'), pkg('core')], 'persistence: repository, transactions, migrations, leases; no narrative prompts.'),
        only(src('intelligence'), [pkg('contracts'), pkg('application'), pkg('core')], 'intelligence: context and provider orchestration; no unvalidated commit access (persistence).'),
        only('^apps/web/src/', [pkg('contracts')], 'web: accessible browser UI; no authoritative state writes.'),
        { name: 'web-no-builtins', severity: 'error', from: { path: '^apps/web/src/' }, to: { dependencyTypes: ['core'] } },
        { name: 'apps-independent', severity: 'error', from: { path: '^apps/([^/]+)/' }, to: { path: '^apps/', pathNot: '^apps/$1/' } },
    ],
    options: {
        doNotFollow: { path: 'node_modules' },
        exclude: { path: '(^|/)(node_modules|dist|test-results)/' },
        tsPreCompilationDeps: true,
        combinedDependencies: true,
        tsConfig: { fileName: 'tsconfig.json' },
        enhancedResolveOptions: { exportsFields: ['exports'], conditionNames: ['import', 'require', 'node', 'default', 'types'], extensions: ['.ts', '.tsx', '.js'] },
    },
};
