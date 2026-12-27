// P05.4 contract tests generated from the module definitions. The operations reference and the golden fixtures are
// rendered again and compared with the committed files, so a changed schema, permission, event or reducer fails
// here until someone regenerates on purpose (node tools/gen-modules.ts --write) and the diff is reviewed. Every
// operation is also probed with an unknown field, an explicit null, a wrong schema version and an extra top-level
// field, all of which must be refused.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { changeBundle, plan, reduceEvent, runtime, type Operation } from '@cn2/core';
import { CATALOG, FixtureFile, exampleBundle, renderFixtures, renderOperationsDoc, runExample } from '@cn2/modules';

const ROOT = join(import.meta.dirname, '..', '..', '..');
const DOC = join(ROOT, 'docs', 'modules', 'OPERATIONS.md');
const DIR = join(ROOT, 'fixtures', 'modules');
const REGEN = 'regenerate with node tools/gen-modules.ts --write and review the diff';

test('P05.4 the committed operations reference is exactly what the definitions generate', () => {
    assert.ok(existsSync(DOC), `missing ${DOC}`);
    assert.equal(readFileSync(DOC, 'utf8'), renderOperationsDoc(CATALOG), `docs/modules/OPERATIONS.md has drifted from the definitions: ${REGEN}`);
});

test('P05.4 the committed fixtures are exactly what the definitions generate, one file per module version, none extra', () => {
    const generated = renderFixtures(CATALOG);
    assert.deepEqual(readdirSync(DIR).sort(), generated.map(f => f.file).sort(), `fixture files do not match the catalog: ${REGEN}`);
    for (const f of generated) {
        const committed = JSON.parse(readFileSync(join(DIR, f.file), 'utf8')) as unknown;
        const parsed = FixtureFile.safeParse(committed);
        assert.ok(parsed.success, `${f.file} has unknown or missing fields: ${parsed.success ? '' : parsed.error.issues.map(i => `${i.path.join('.')} ${i.message}`).join('; ')}`);
        assert.deepEqual(committed, JSON.parse(JSON.stringify(f.content)), `${f.file} has drifted from the definitions: ${REGEN}`);
    }
});

test('P05.4 every example ends as it says, and recorded events replay into the recorded world', () => {
    for (const def of CATALOG.modules) {
        const fixture = FixtureFile.parse(JSON.parse(readFileSync(join(DIR, `${def.id}@${def.version}.json`), 'utf8')));
        for (const [i, ex] of def.examples.entries()) {
            const got = fixture.examples[i]!.result;
            assert.equal(got.ok ? 'ok' : got.errors[0]!.code, ex.expect, `${def.id}@${def.version}: ${ex.name}`);
            if (!got.ok) continue;
            // Replay only the recorded events on the setup world: the reducers alone must give the recorded world.
            const bundle = exampleBundle(CATALOG, def);
            let n = 0;
            const empty = changeBundle(CATALOG, {}, {}, [], bundle).world;
            const setup = ex.setup?.length ? plan(CATALOG, bundle, empty, { ops: ex.setup, role: 'owner', actorId: null, newId: () => `${def.id}-${++n}` }) : null;
            const w: Record<string, unknown> = { ...(setup?.ok ? setup.world : empty) };
            for (const e of got.events) reduceEvent(runtime(CATALOG, bundle), w, e);
            assert.deepEqual(JSON.parse(JSON.stringify(w)), got.world, `${def.id}@${def.version}: ${ex.name}: reducers drifted`);
        }
    }
});

test('P05.4 every operation refuses unknown fields, explicit nulls, a wrong schema version and extra top-level fields', () => {
    let probed = 0;
    for (const def of CATALOG.modules) {
        for (const [kind, cmd] of Object.entries(def.commands)) {
            const ex = def.examples.find(e => e.ops.some(o => o.kind === kind));
            assert.ok(ex, `${def.id}@${def.version}: ${kind} has no example, so no test route`);
            const at = ex.ops.findIndex(o => o.kind === kind);
            const variant = (f: (o: Operation) => unknown) => ex.ops.map((o, i) => i === at ? f(o) : o) as Operation[];
            const probes: Array<[string, unknown[]]> = [
                ['unknown_field', variant(o => ({ ...o, payload: { ...(o.payload as object), zzUnknown: 1 } }))],
                ['null', variant(o => ({ ...o, payload: { ...(o.payload as object), [Object.keys(o.payload as object)[0] ?? 'x']: null } }))],
                ['schema_version', variant(o => ({ ...o, schema: cmd.schema + 1 }))],
                ['unknown_field', variant(o => ({ ...o, extra: true }))],
            ];
            for (const [code, ops] of probes) {
                const r = runExample(CATALOG, def, ex, ops as Operation[]);
                assert.ok(!r.ok && r.errors.some(e => e.code === code && e.index === at), `${def.id}@${def.version} ${kind}: expected ${code} at ${at}, got ${JSON.stringify(r)}`);
                probed++;
            }
        }
    }
    assert.ok(probed >= 4 * 11, `probed ${probed}`);
});
