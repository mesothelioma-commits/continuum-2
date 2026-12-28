// P05.1 and P05.2 on synthetic modules: the catalog and bundle resolver refuse cycles, conflicts, missing or
// mismatched dependencies and badly declared modules; the planning pipeline refuses undeclared writes and reads,
// runaway hooks, malformed batches (reporting every failing index) and broken invariants, and never touches the
// world it was given.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { z } from 'zod';
import {
    changeBundle, checkCatalog, defineCatalog, plan, resolve, satisfies, CatalogError, MAX_DEPTH,
    type Bundle, type ModuleDef, type Operation,
} from '@cn2/core';

type N = { n: number };
const op = (kind: string, payload: unknown, schema = 1): Operation => ({ kind, schema, payload });
function mod(id: string, version = '1.0.0', over: Partial<ModuleDef<N>> = {}): ModuleDef<N> {
    return {
        id, version, engine: '^1.0.0', summary: id,
        state: z.strictObject({ n: z.number().int() }), initial: { n: 0 },
        commands: {
            [`${id}.bump`]: {
                summary: 'add', schema: 1, payload: z.strictObject({ by: z.number().int().min(1) }), permissions: ['owner', 'system'],
                plan: (_c, p: { by: number }) => ({ events: [{ type: `${id}.bumped`, data: { by: p.by } }] }),
            },
        },
        events: { [`${id}.bumped`]: { summary: 'added', data: z.strictObject({ by: z.number().int() }), reduce: (s, d: { by: number }) => ({ n: s.n + d.by }) } },
        selectors: { n: s => s.n },
        modelView: s => s, modelFields: ['n'],
        examples: [{ name: 'bump', ops: [op(`${id}.bump`, { by: 1 })], expect: 'ok' }],
        ...over,
    };
}
const catalog = (modules: ModuleDef[], base: Bundle) => defineCatalog({ modules, base, legacy: () => [] });
const b = (...xs: string[]): Bundle => xs.map(x => { const [id, version] = x.split('@'); return { id: id!, version: version ?? '1.0.0' }; });
const run = (cat: ReturnType<typeof catalog>, bundle: Bundle, ops: unknown, world?: Record<string, unknown>) => {
    let i = 0;
    const w = world ?? changeBundle(cat, {}, {}, [], bundle).world;
    return plan(cat, bundle, Object.freeze(w), { ops, role: 'owner', actorId: null, newId: () => `id-${++i}` });
};
const errorsOf = (r: ReturnType<typeof run>) => r.ok ? [] : r.errors.map(e => `${e.index}:${e.code}`);

test('semver ranges: caret, tilde, comparators and wildcards', () => {
    assert.ok(satisfies('1.4.2', '^1.0.0') && !satisfies('2.0.0', '^1.0.0') && !satisfies('0.9.9', '^1.0.0'));
    assert.ok(satisfies('0.2.5', '^0.2.0') && !satisfies('0.3.0', '^0.2.0'));
    assert.ok(satisfies('1.2.9', '~1.2.0') && !satisfies('1.3.0', '~1.2.0'));
    assert.ok(satisfies('1.5.0', '>=1.0.0 <2.0.0') && !satisfies('2.0.0', '>=1.0.0 <2.0.0'));
    assert.ok(satisfies('9.9.9', '*') && !satisfies('1.0.0', 'banana') && !satisfies('x', '*'));
});

test('P06.4 semver alternatives: any one may hold, and every one must be well formed', () => {
    const r = '~1.2.1 || ^1.3.1';
    assert.ok(satisfies('1.2.1', r) && satisfies('1.2.7', r) && satisfies('1.3.1', r) && satisfies('1.9.0', r));
    assert.ok(!satisfies('1.2.0', r) && !satisfies('1.3.0', r) && !satisfies('2.0.0', r));
    assert.ok(!satisfies('1.2.1', '~1.2.1 ||') && !satisfies('1.2.1', '|| ^1.0.0') && !satisfies('1.2.1', '~1.2.1 || banana'));
});

test('P05.1 a bundle is refused whole: missing, mismatched, conflicting, cyclic, unknown or duplicated modules', () => {
    const a = mod('a'), a2 = mod('a', '2.0.0', { migration: { summary: 'same', up: x => x, down: x => x } });
    const needsA1 = mod('needs', '1.0.0', { requires: { a: '^1.0.0' } });
    const hatesA = mod('hates', '1.0.0', { conflicts: { a: '*' } });
    const x = mod('x', '1.0.0', { requires: { y: '^1.0.0' } }), y = mod('y', '1.0.0', { requires: { x: '^1.0.0' } });
    const cat = catalog([a, a2, needsA1, hatesA, x, y], b('a'));
    const codes = (bundle: Bundle) => { const r = resolve(cat, bundle); return r.ok ? [] : r.problems.map(p => p.code); };
    assert.deepEqual(codes(b('needs')), ['missing_dependency']);
    assert.deepEqual(codes(b('a@2.0.0', 'needs')), ['version_mismatch']);
    assert.deepEqual(codes(b('a', 'hates')), ['conflict']);
    assert.deepEqual(codes(b('x', 'y')), ['cycle']);
    assert.deepEqual(codes(b('nope')), ['unknown_module']);
    assert.deepEqual(codes(b('a', 'a@2.0.0')), ['duplicate']);
    const ok = resolve(cat, b('needs', 'a'));
    assert.ok(ok.ok && ok.order.join() === 'a,needs', 'dependencies come first');
});

test('P05.1 the catalog refuses badly declared modules: writes outside the namespace, undeclared hooks, no migration, viewer writes, no example, wrong engine', () => {
    const outside = mod('o', '1.0.0', { events: { 'other.thing': { summary: '', data: z.object({}), reduce: s => s } } });
    const hook = mod('h', '1.0.0', { hooks: [{ on: 'a.bumped', summary: 'listens to a without declaring it', react: () => [] }] });
    const v2 = mod('m', '2.0.0');
    const viewer = mod('v', '1.0.0');
    const viewerDef = { ...viewer, commands: { 'v.bump': { ...viewer.commands['v.bump']!, permissions: ['viewer' as const] } } };
    const noExample = mod('e', '1.0.0', { examples: [] });
    const future = mod('f', '1.0.0', { engine: '^2.0.0' });
    const problems = checkCatalog([mod('a'), outside, hook, mod('m'), v2, viewerDef, noExample, future], []);
    for (const want of ['event other.thing is outside its namespace', 'hook on a.bumped reads a module it does not declare', 'm@2.0.0: needs a migration from 1.0.0', 'lets viewers write', 'has no example', 'engine range ^2.0.0']) {
        assert.ok(problems.some(p => p.includes(want)), `expected a problem: ${want}\n${problems.join('\n')}`);
    }
    assert.throws(() => catalog([mod('a')], b('missing')), CatalogError, 'the base bundle must resolve');
});

test('P05.1 a module that writes another module\'s state is refused, and the world is untouched', () => {
    const thief = mod('thief', '1.0.0', {
        requires: { a: '^1.0.0' },
        commands: { 'thief.steal': { summary: '', schema: 1, payload: z.strictObject({}), permissions: ['owner'], plan: () => ({ events: [{ type: 'a.bumped', data: { by: 99 } }] }) } },
        examples: [{ name: 'steal', ops: [op('thief.steal', {})], expect: 'undeclared_write' }],
    });
    const cat = catalog([mod('a'), thief], b('a', 'thief'));
    const world = changeBundle(cat, {}, {}, [], cat.base).world;
    const before = JSON.stringify(world);
    assert.deepEqual(errorsOf(run(cat, cat.base, [op('a.bump', { by: 1 }), op('thief.steal', {})], world)), ['1:undeclared_write']);
    assert.equal(JSON.stringify(world), before);
});

test('P05.1 reads and proposals are limited to declared dependencies', () => {
    const peek = mod('peek', '1.0.0', {
        commands: { 'peek.look': { summary: '', schema: 1, payload: z.strictObject({}), permissions: ['owner'], plan: c => ({ events: [{ type: 'peek.bumped', data: { by: c.read.select<number>('a', 'n') + 1 } }] }) } },
        examples: [{ name: 'look', ops: [op('peek.look', {})], expect: 'undeclared_read' }],
    });
    const pusher = mod('pusher', '1.0.0', {
        commands: { 'pusher.push': { summary: '', schema: 1, payload: z.strictObject({}), permissions: ['owner'], plan: () => ({ proposals: [op('a.bump', { by: 1 })] }) } },
        examples: [{ name: 'push', ops: [op('pusher.push', {})], expect: 'undeclared_write' }],
    });
    const cat = catalog([mod('a'), peek, pusher], b('a', 'peek', 'pusher'));
    assert.deepEqual(errorsOf(run(cat, cat.base, [op('peek.look', {})])), ['0:undeclared_read']);
    assert.deepEqual(errorsOf(run(cat, cat.base, [op('pusher.push', {})])), ['0:undeclared_write']);
});

test('P05.1 hooks run in dependency order and their proposals go through the same checks; runaway chains are refused as cycles', () => {
    const echo = mod('echo', '1.0.0', {
        requires: { a: '^1.0.0' },
        hooks: [{ on: 'a.bumped', summary: 'echo every bump', react: (_c, d: { by: number }) => [op('echo.bump', { by: d.by * 10 })] }],
    });
    const cat = catalog([mod('a'), echo], b('a', 'echo'));
    const r = run(cat, cat.base, [op('a.bump', { by: 2 })]);
    assert.ok(r.ok);
    assert.deepEqual(r.events.map(e => `${e.type}:${(e.data as { by: number }).by}`), ['a.bumped:2', 'echo.bumped:20']);
    assert.deepEqual([(r.world['a'] as N).n, (r.world['echo'] as N).n], [2, 20]);

    const again = mod('loop', '1.0.0', {
        commands: { 'loop.go': { summary: '', schema: 1, payload: z.strictObject({ n: z.number().int() }), permissions: ['owner', 'system'], plan: (_c, p: { n: number }) => ({ proposals: [op('loop.go', { n: p.n })] }) } },
        examples: [{ name: 'go', ops: [op('loop.go', { n: 1 })], expect: 'cycle' }],
    });
    const deeper = mod('deep', '1.0.0', {
        commands: { 'deep.go': { summary: '', schema: 1, payload: z.strictObject({ n: z.number().int() }), permissions: ['owner', 'system'], plan: (_c, p: { n: number }) => ({ events: [{ type: 'deep.bumped', data: { by: 1 } }], proposals: [op('deep.go', { n: p.n + 1 })] }) } },
        examples: [{ name: 'go', ops: [op('deep.go', { n: 1 })], expect: 'cycle' }],
    });
    const cat2 = catalog([again, deeper], b('loop', 'deep'));
    assert.deepEqual(errorsOf(run(cat2, cat2.base, [op('loop.go', { n: 1 })])), ['0:cycle'], 'the same proposal twice in one chain');
    assert.deepEqual(errorsOf(run(cat2, cat2.base, [op('deep.go', { n: 1 })])), ['0:cycle'], `deeper than ${MAX_DEPTH}`);
});

test('P05.2 a malformed batch is refused with every failing index, before anything is planned', () => {
    const cat = catalog([mod('a')], b('a'));
    const r = run(cat, cat.base, [
        op('a.bump', { by: 1 }),
        null,
        { kind: 'a.bump', schema: 1, payload: { by: 1 }, extra: true },
        op('a.bump', { by: 1, colour: 'red' }),
        op('a.nothing', {}),
        op('zzz.bump', { by: 1 }),
        op('a.bump', { by: 1 }, 2),
        op('a.bump', { by: null }),
        op('a.bump', { by: 0 }),
    ]);
    assert.deepEqual(errorsOf(r), ['1:null', '2:unknown_field', '3:unknown_field', '4:unknown_operation', '5:not_installed', '6:schema_version', '7:null', '8:invalid']);
    assert.deepEqual(errorsOf(run(cat, cat.base, [])), ['-1:empty']);
    assert.deepEqual(errorsOf(run(cat, cat.base, { kind: 'a.bump' })), ['-1:malformed']);
    assert.deepEqual(errorsOf(run(cat, cat.base, Array(51).fill(op('a.bump', { by: 1 })))), ['-1:too_many']);
});

test('P05.2 permissions and invariants refuse the whole batch; a later failure undoes nothing because nothing was written', () => {
    const capped = mod('cap', '1.0.0', { invariants: s => s.n > 5 ? ['n above 5'] : [] });
    const cat = catalog([capped], b('cap'));
    const world = changeBundle(cat, {}, {}, [], cat.base).world;
    assert.deepEqual(errorsOf(run(cat, cat.base, [op('cap.bump', { by: 3 }), op('cap.bump', { by: 3 })], world)), ['-1:invariant']);
    assert.equal((world['cap'] as N).n, 0);
    const asPlayer = plan(cat, cat.base, world, { ops: [op('cap.bump', { by: 1 })], role: 'player', actorId: null, newId: () => 'x' });
    assert.deepEqual(asPlayer.ok ? [] : asPlayer.errors.map(e => e.code), ['forbidden']);
});

test('P05.1 bundle changes: disabling keeps records, enabling restores them, versions migrate up and down', () => {
    const v1 = mod('m', '1.0.0');
    const v2: ModuleDef = {
        ...mod('m', '2.0.0'), state: z.strictObject({ n: z.number().int(), label: z.string() }), initial: { n: 0, label: '' },
        migration: { summary: 'label added', up: s => ({ ...(s as N), label: 'old' }), down: s => ({ n: (s as N).n }) },
    };
    const cat = catalog([v1, v2, mod('other')], b('m', 'other'));
    let s = changeBundle(cat, {}, {}, [], cat.base);
    s.world['m'] = { n: 7 };
    s = changeBundle(cat, s.world, s.dormant, cat.base, b('other'));
    assert.deepEqual([s.world['m'], s.dormant['m']], [undefined, { version: '1.0.0', slice: { n: 7 } }]);
    s = changeBundle(cat, s.world, s.dormant, b('other'), b('m@2.0.0', 'other'));
    assert.deepEqual([s.world['m'], s.dormant['m']], [{ n: 7, label: 'old' }, undefined], 're-enabled at a newer version: restored and migrated up');
    s = changeBundle(cat, s.world, s.dormant, b('m@2.0.0', 'other'), b('m', 'other'));
    assert.deepEqual(s.world['m'], { n: 7 }, 'and back down');
    assert.throws(() => changeBundle(cat, s.world, s.dormant, b('m'), b('m', 'nope')));
});

test('P05.1 legacy pack controls (PACK-104, 202, 301, 302, 304): order never decides, nested gaps and one-sided conflicts are refused, inputs stay untouched', () => {
    const leaf = mod('leaf'), mid = mod('mid', '1.0.0', { requires: { leaf: '^1.0.0' } }), root = mod('root', '1.0.0', { requires: { mid: '^1.0.0' } });
    const shy = mod('shy', '1.0.0', { conflicts: { leaf: '^1.0.0' } });
    const cat = catalog([leaf, mid, root, shy], b('leaf'));
    const permutations = <T>(xs: T[]): T[][] => xs.length <= 1 ? [xs] : xs.flatMap((x, i) => permutations([...xs.slice(0, i), ...xs.slice(i + 1)]).map(p => [x, ...p]));
    const outcome = (bundle: Bundle) => { const r = resolve(cat, bundle); return r.ok ? `ok:${r.order.join(',')}` : r.problems.map(p => `${p.code}:${p.module}`).sort().join(' '); };
    // PACK-104, PACK-202: every order of the same request gives the same answer.
    for (const set of [b('leaf', 'mid', 'root'), b('mid', 'root'), b('leaf', 'shy', 'mid')]) {
        assert.equal(new Set(permutations([...set]).map(outcome)).size, 1, `order changed the outcome for ${set.map(e => e.id).join(', ')}`);
    }
    // PACK-301: a nested gap (root needs mid needs leaf; leaf absent) is refused, not left enabled.
    assert.equal(outcome(b('root', 'mid')), 'missing_dependency:mid');
    assert.equal(outcome(b('root')), 'missing_dependency:root');
    // PACK-302: a conflict declared on one side only is found whichever is listed first.
    assert.equal(outcome(b('shy', 'leaf')), 'conflict:shy');
    assert.equal(outcome(b('leaf', 'shy')), 'conflict:shy');
    // PACK-304: resolving and changing bundles never mutates the caller's entries.
    const frozen = Object.freeze(b('leaf', 'mid', 'root').map(e => Object.freeze(e)));
    assert.doesNotThrow(() => { resolve(cat, frozen); changeBundle(cat, {}, {}, [], frozen); });
});
