// Generated reference (P05.4): the operations document and the golden fixtures are rendered from the module
// definitions, never written by hand. tools/gen-modules.ts writes them; packages/modules/test/contract.test.ts
// renders them again and fails on any difference, so a definition cannot drift from its documentation or its
// recorded behaviour without someone regenerating both on purpose.
import { z } from 'zod';
import { changeBundle, plan, satisfies, type Catalog, type Example, type ModuleDef, type Operation, type Problem } from '@cn2/core';

export const FixtureResult = z.discriminatedUnion('ok', [
    z.strictObject({ ok: z.literal(true), events: z.array(z.strictObject({ type: z.string(), data: z.unknown() })), affected: z.array(z.string()), world: z.record(z.string(), z.unknown()) }),
    z.strictObject({ ok: z.literal(false), errors: z.array(z.strictObject({ code: z.string(), index: z.number().int(), field: z.string().optional(), candidates: z.array(z.strictObject({ id: z.string(), name: z.string() })).optional() })) }),
]);
export const FixtureExample = z.strictObject({
    name: z.string(), role: z.string(), setup: z.array(z.unknown()), ops: z.array(z.unknown()), expect: z.string(), result: FixtureResult,
});
export const FixtureFile = z.strictObject({ module: z.string(), version: z.string(), bundle: z.array(z.strictObject({ id: z.string(), version: z.string() })), examples: z.array(FixtureExample) });
export type FixtureFile = z.infer<typeof FixtureFile>;

/**
 * The bundle an example runs in: the base bundle with this module's version swapped in, and each module it requires
 * (or names as optional and the base has) at the oldest catalog version its range allows: the version it was written
 * against, so the examples of a module that needs newer neighbours still run, and releasing a newer neighbour later
 * (place 1.3.0, for one) never moves another module's recorded fixtures. Modules in the bundle never change version
 * otherwise.
 */
export function exampleBundle(cat: Catalog, def: ModuleDef) {
    const out = new Map(cat.base.filter(e => e.id !== def.id).map(e => [e.id, e.version]));
    out.set(def.id, def.version);
    for (let changed = true, n = 0; changed && n < 20; n++) {
        changed = false;
        for (const [id, version] of [...out]) {
            const d = cat.get(id, version)!;
            for (const [dep, range] of [...Object.entries(d.requires ?? {}), ...Object.entries(d.optional ?? {}).filter(([k]) => out.has(k))]) {
                if (out.has(dep) && satisfies(out.get(dep)!, range)) continue;
                const best = cat.versions(dep).find(v => satisfies(v, range));
                if (best && best !== out.get(dep)) { out.set(dep, best); changed = true; }
            }
        }
    }
    return [...out].map(([id, version]) => ({ id, version })).sort((a, b) => a.id.localeCompare(b.id));
}

/** Run one example from an empty world with deterministic ids. Setup must succeed; the operations' result is recorded. */
export function runExample(cat: Catalog, def: ModuleDef, ex: Example, extraOps?: readonly Operation[]): z.infer<typeof FixtureResult> {
    const bundle = exampleBundle(cat, def);
    let n = 0;
    const newId = () => `${def.id}-${++n}`;
    let world = changeBundle(cat, {}, {}, [], bundle).world as Record<string, unknown>;
    if (ex.setup?.length) {
        const s = plan(cat, bundle, world, { ops: ex.setup, role: 'owner', actorId: null, newId });
        if (!s.ok) throw new Error(`${def.id}@${def.version} example "${ex.name}": setup failed: ${s.errors.map(e => e.message).join('; ')}`);
        world = { ...s.world };
    }
    const r = plan(cat, bundle, world, { ops: extraOps ?? ex.ops, role: ex.role ?? 'owner', actorId: null, newId });
    if (!r.ok) return { ok: false, errors: r.errors.map((e: Problem) => ({ code: e.code, index: e.index, ...(e.field ? { field: e.field } : {}), ...(e.candidates ? { candidates: e.candidates.map(c => ({ id: c.id, name: c.name })) } : {}) })) };
    return { ok: true, events: r.events.map(e => ({ type: e.type, data: e.data })), affected: [...r.affected], world: JSON.parse(JSON.stringify(r.world)) as Record<string, unknown> };
}

export function renderFixtures(cat: Catalog): Array<{ file: string; content: FixtureFile }> {
    return [...cat.modules].sort(byIdVersion).map(def => ({
        file: `${def.id}@${def.version}.json`,
        content: {
            module: def.id, version: def.version, bundle: exampleBundle(cat, def),
            examples: def.examples.map(ex => ({ name: ex.name, role: ex.role ?? 'owner', setup: [...(ex.setup ?? [])], ops: [...ex.ops], expect: ex.expect, result: runExample(cat, def, ex) })),
        },
    }));
}

const byIdVersion = (a: ModuleDef, b: ModuleDef) => a.id.localeCompare(b.id) || a.version.localeCompare(b.version, undefined, { numeric: true });
const json = (s: z.ZodType) => { const { $schema: _, ...rest } = z.toJSONSchema(s, { io: 'input', unrepresentable: 'any' }) as Record<string, unknown>; return JSON.stringify(rest); };
const deps = (r: Readonly<Record<string, string>> | undefined) => Object.entries(r ?? {}).map(([k, v]) => `${k} ${v}`).join(', ') || 'none';

/** The operations reference, one section per module version. */
export function renderOperationsDoc(cat: Catalog): string {
    const out: string[] = [
        '# Module operations (generated)',
        '',
        '<!-- Generated by tools/gen-modules.ts from packages/modules. Do not edit: change the definitions and regenerate. -->',
        '',
        `Base bundle (what every history starts with): ${cat.base.map(e => `${e.id} ${e.version}`).join(', ')}.`,
        '',
        'An operation is `{ "kind", "schema", "payload" }`. Unknown fields and explicit nulls are refused anywhere in it; every failing index is reported. Roles: owner, player, viewer (never writes), system (hooks and proposals), model (later phases).',
        '',
    ];
    for (const def of [...cat.modules].sort(byIdVersion)) {
        out.push(`## ${def.id} ${def.version}`, '', def.summary, '');
        out.push(`- Engine: ${def.engine}`, `- Requires: ${deps(def.requires)}`, `- Works with: ${deps(def.optional)}`, `- Conflicts with: ${deps(def.conflicts)}`);
        out.push(`- Settings: ${def.settings ? `\`${json(def.settings.schema)}\`, default \`${JSON.stringify(def.settings.defaults)}\`` : 'none'}`);
        out.push(`- Model sees: ${def.modelFields.join(', ') || 'none'}`, `- Selectors: ${Object.keys(def.selectors).join(', ') || 'none'}`);
        if (def.migration) out.push(`- Migration from the previous version: ${def.migration.summary}`);
        out.push('', '| Operation | Schema | Who | What |', '| --- | --- | --- | --- |');
        for (const [kind, c] of Object.entries(def.commands)) out.push(`| \`${kind}\` | ${c.schema} | ${c.permissions.join(', ')} | ${c.summary} |`);
        out.push('');
        for (const [kind, c] of Object.entries(def.commands)) out.push(`- \`${kind}\` payload: \`${json(c.payload)}\``);
        out.push('', '| Event | What |', '| --- | --- |');
        for (const [type, e] of Object.entries(def.events)) out.push(`| \`${type}\` | ${e.summary} |`);
        out.push('');
        for (const [type, e] of Object.entries(def.events)) out.push(`- \`${type}\` data: \`${json(e.data)}\``);
        if (def.hooks?.length) { out.push(''); for (const h of def.hooks) out.push(`- Hook on \`${h.on}\`: ${h.summary}`); }
        out.push('', 'Examples (each is a golden fixture in `fixtures/modules`):', '');
        for (const ex of def.examples) out.push(`- ${ex.name} → ${ex.expect}`);
        out.push('');
    }
    return out.join('\n');
}
