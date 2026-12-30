// The module system (P05, docs/ENGINE-CONTRACTS.md, docs/MODULE-DEVELOPMENT-GUIDE.md). A module owns one slice of
// the world: its state schema, the commands that plan changes to it, the events that change it and the pure
// reducers that apply them, selectors others may read, hooks that react to events, permissions and a model-visible
// view. A bundle is the set of module versions a branch runs; it is resolved as a whole (dependencies, versions,
// conflicts, cycles) before it is used, and it changes only through a history event.
//
// Every write path goes through plan(): normalize the batch, check permissions, plan each operation on a candidate
// copy of the world, run hooks and proposals in dependency order, then check every module's invariants. Nothing
// here touches storage, the clock or randomness: new ids come in through the caller's newId.
import { z } from 'zod';
import { compareVersions, parseVersion, satisfies, validRange } from './semver.ts';

/** The module API this engine offers. A module names the range it works with. */
export const ENGINE_VERSION = '1.0.0';
/** Hooks and proposals may chain this deep before the batch is refused as a cycle. */
export const MAX_DEPTH = 8;
export const MAX_OPS = 50;

export type Role = 'owner' | 'player' | 'viewer' | 'system' | 'model';
export const ROLES: readonly Role[] = ['owner', 'player', 'viewer', 'system', 'model'];

export type Operation = Readonly<{ kind: string; schema: number; payload: unknown }>;
export type ModuleEvent = Readonly<{ type: string; data: unknown }>;
export type Candidate = Readonly<{ id: string; name: string }>;
export type ProblemCode =
    | 'malformed' | 'empty' | 'too_many' | 'null' | 'unknown_field' | 'unknown_operation' | 'not_installed' | 'schema_version'
    | 'invalid' | 'forbidden' | 'not_found' | 'ambiguous' | 'refused' | 'undeclared_write' | 'undeclared_read' | 'cycle' | 'invariant';
/** One reason a batch was refused. `index` is the input operation (-1: the batch as a whole). */
export type Problem = Readonly<{ code: ProblemCode; index: number; field?: string; message: string; candidates?: readonly Candidate[] }>;

export class InvalidEvent extends Error {}
/** A module broke its own contract (wrote or read outside what it declared). Refuses the batch; never a crash. */
export class ModuleFault extends Error {
    code: 'undeclared_write' | 'undeclared_read';
    constructor(code: ModuleFault['code'], message: string) { super(message); this.code = code; }
}

/** Read access to other modules' state, limited to the reader's declared dependencies. */
export type Reader = Readonly<{ has: (module: string) => boolean; select: <T = unknown>(module: string, selector: string, ...args: unknown[]) => T }>;

export type Refusal = Readonly<{ code: 'not_found' | 'ambiguous' | 'refused' | 'invalid'; message: string; field?: string; candidates?: readonly Candidate[] }>;
export type PlanOutcome = Readonly<{ events?: readonly ModuleEvent[]; proposals?: readonly Operation[] }> | Readonly<{ refuse: Refusal }>;
export type PlanCtx<S, P = unknown> = Readonly<{ state: Readonly<S>; read: Reader; settings: P; role: Role; actorId: string | null; newId: () => string }>;

export type CommandDef<S> = Readonly<{
    summary: string;
    /** The payload's schema version. An operation names it; another number is refused. */
    schema: number;
    payload: z.ZodType;
    permissions: readonly Role[];
    plan: (c: PlanCtx<S, any>, payload: any) => PlanOutcome;
}>;
export type EventDef<S> = Readonly<{ summary: string; data: z.ZodType; reduce: (s: S, data: any) => S; affected?: (data: any) => readonly string[] }>;
/** React to an event (the module's own, or a declared dependency's) by proposing operations, which run through the same pipeline. */
export type HookDef = Readonly<{ on: string; summary: string; react: (c: Readonly<{ read: Reader; settings: any }>, data: any) => readonly Operation[] }>;
/** A worked example: the source of generated fixtures and contract tests (P05.4). */
export type Example = Readonly<{ name: string; setup?: readonly Operation[]; ops: readonly Operation[]; role?: Role; expect: 'ok' | ProblemCode }>;
/** How a version's state relates to the previous version's in the catalog. */
export type Migration = Readonly<{ summary: string; up: (previous: unknown) => unknown; down: (current: unknown) => unknown }>;

export type ModuleDef<S = any> = Readonly<{
    id: string;
    version: string;
    /** The ENGINE_VERSION range this module works with. */
    engine: string;
    summary: string;
    requires?: Readonly<Record<string, string>>;
    optional?: Readonly<Record<string, string>>;
    conflicts?: Readonly<Record<string, string>>;
    state: z.ZodType<S>;
    initial: S;
    settings?: Readonly<{ schema: z.ZodType; defaults: unknown }>;
    commands: Readonly<Record<string, CommandDef<S>>>;
    events: Readonly<Record<string, EventDef<S>>>;
    selectors: Readonly<Record<string, (s: S, ...args: any[]) => unknown>>;
    hooks?: readonly HookDef[];
    /** Problems with the slice, read together with dependencies. Run after every batch and every bundle change. */
    invariants?: (s: S, read: Reader) => readonly string[];
    /** The part of the slice a model may see (P08), and the field names it keeps, for the generated reference. */
    modelView: (s: S) => unknown;
    modelFields: readonly string[];
    migration?: Migration;
    examples: readonly Example[];
}>;

export type BundleEntry = Readonly<{ id: string; version: string; settings?: unknown }>;
export type Bundle = readonly BundleEntry[];

/** World operations stored by schema-4 histories, before modules existed. Read through the catalog's legacy adapter. */
export type LegacyWorldOp =
    | { op: 'entity.create'; id: string; kind: 'actor' | 'item'; name: string; holder?: string | null }
    | { op: 'item.transfer'; item: string; to: string | null }
    | { op: 'clock.advance'; minutes: number };

export type Catalog = Readonly<{
    modules: readonly ModuleDef[];
    /** The bundle a history runs before its first bundle change: every history recorded before modules existed. */
    base: Bundle;
    configure?: (cat: Catalog, from: Bundle, to: Bundle, world: Record<string, unknown>) => Record<string, unknown>;
    legacy: (ops: readonly LegacyWorldOp[]) => ModuleEvent[];
    get: (id: string, version: string) => ModuleDef | undefined;
    /** Versions of a module, oldest first. */
    versions: (id: string) => string[];
}>;

export class CatalogError extends Error {
    problems: string[];
    constructor(problems: string[]) { super(`invalid module catalog:\n${problems.join('\n')}`); this.problems = problems; }
}

const ID = /^[a-z][a-z0-9-]*$/;
export const moduleOf = (kind: string) => kind.split('.', 1)[0]!;
const keysOf = (r: Readonly<Record<string, string>> | undefined) => Object.keys(r ?? {});

/** Static checks on the definitions themselves; resolve() checks a particular bundle. */
export function checkCatalog(modules: readonly ModuleDef[], base: Bundle): string[] {
    const out: string[] = [];
    const seen = new Set<string>();
    for (const m of modules) {
        const at = `${m.id}@${m.version}`;
        if (!ID.test(m.id)) out.push(`${at}: module id must be lowercase letters, digits and dashes`);
        if (!parseVersion(m.version)) out.push(`${at}: version must be x.y.z`);
        if (seen.has(at)) out.push(`${at}: defined twice`);
        seen.add(at);
        if (!validRange(m.engine) || !satisfies(ENGINE_VERSION, m.engine)) out.push(`${at}: engine range ${m.engine} does not include ${ENGINE_VERSION}`);
        for (const [kind, deps] of [['requires', m.requires], ['optional', m.optional], ['conflicts', m.conflicts]] as const) {
            for (const [dep, range] of Object.entries(deps ?? {})) {
                if (dep === m.id) out.push(`${at}: ${kind} itself`);
                if (!validRange(range)) out.push(`${at}: ${kind} ${dep} has a bad range ${range}`);
            }
        }
        const readable = new Set([m.id, ...keysOf(m.requires), ...keysOf(m.optional)]);
        for (const [kind, c] of Object.entries(m.commands)) {
            if (moduleOf(kind) !== m.id) out.push(`${at}: command ${kind} is outside its namespace`);
            if (!Number.isInteger(c.schema) || c.schema < 1) out.push(`${at}: command ${kind} needs a schema version`);
            if (!c.permissions.length || c.permissions.some(r => !ROLES.includes(r))) out.push(`${at}: command ${kind} has bad permissions`);
            if (c.permissions.includes('viewer')) out.push(`${at}: command ${kind} lets viewers write`);
            if (!m.examples.some(e => e.ops.some(o => o.kind === kind))) out.push(`${at}: command ${kind} has no example`);
        }
        for (const kind of Object.keys(m.events)) if (moduleOf(kind) !== m.id) out.push(`${at}: event ${kind} is outside its namespace`);
        for (const h of m.hooks ?? []) if (!readable.has(moduleOf(h.on))) out.push(`${at}: hook on ${h.on} reads a module it does not declare`);
        if (!m.state.safeParse(m.initial).success) out.push(`${at}: initial state does not match its schema`);
        if (m.settings && !m.settings.schema.safeParse(m.settings.defaults).success) out.push(`${at}: default settings do not match their schema`);
    }
    const ids = new Set(modules.map(m => m.id));
    for (const id of ids) {
        const vs = modules.filter(m => m.id === id && parseVersion(m.version)).map(m => m.version).sort(compareVersions);
        for (const v of vs.slice(1)) if (!modules.find(m => m.id === id && m.version === v)!.migration) out.push(`${id}@${v}: needs a migration from ${vs[vs.indexOf(v) - 1]}`);
    }
    return out;
}

export function defineCatalog(c: { modules: readonly ModuleDef[]; base: Bundle; configure?: NonNullable<Catalog['configure']>; legacy: Catalog['legacy'] }): Catalog {
    const byKey = new Map(c.modules.map(m => [`${m.id}@${m.version}`, m]));
    const cat: Catalog = Object.freeze({
        modules: c.modules, base: c.base, legacy: c.legacy, ...(c.configure ? { configure:c.configure } : {}),
        get: (id: string, version: string) => byKey.get(`${id}@${version}`),
        versions: (id: string) => c.modules.filter(m => m.id === id).map(m => m.version).sort(compareVersions),
    });
    const problems = checkCatalog(c.modules, c.base);
    const r = resolve(cat, c.base);
    if (!r.ok) problems.push(...r.problems.map(p => `base bundle: ${p.message}`));
    if (problems.length) throw new CatalogError(problems);
    return cat;
}

// ---- bundles: resolution ---------------------------------------------------------------------------------------

export type ResolveCode = 'unknown_module' | 'duplicate' | 'engine' | 'missing_dependency' | 'version_mismatch' | 'conflict' | 'cycle' | 'invalid_settings';
export type ResolveProblem = Readonly<{ code: ResolveCode; module: string; message: string }>;
export type Resolution = { ok: true; order: string[] } | { ok: false; problems: ResolveProblem[] };

/** Resolve a whole bundle: every module known, dependencies present at compatible versions, no conflicts, no cycles. */
export function resolve(cat: Catalog, bundle: Bundle): Resolution {
    const problems: ResolveProblem[] = [];
    const defs = new Map<string, ModuleDef>();
    for (const e of bundle) {
        if (defs.has(e.id)) { problems.push({ code: 'duplicate', module: e.id, message: `${e.id} is listed twice` }); continue; }
        const d = cat.get(e.id, e.version);
        if (!d) { problems.push({ code: 'unknown_module', module: e.id, message: `no module ${e.id}@${e.version}` }); continue; }
        if (!satisfies(ENGINE_VERSION, d.engine)) problems.push({ code: 'engine', module: e.id, message: `${e.id}@${e.version} needs engine ${d.engine}` });
        if (d.settings) { if (!d.settings.schema.safeParse(e.settings ?? d.settings.defaults).success) problems.push({ code: 'invalid_settings', module: e.id, message: `${e.id} settings are invalid` }); }
        else if (e.settings !== undefined) problems.push({ code: 'invalid_settings', module: e.id, message: `${e.id} takes no settings` });
        defs.set(e.id, d);
    }
    for (const [id, d] of defs) {
        for (const [dep, range] of Object.entries(d.requires ?? {})) {
            const t = defs.get(dep);
            if (!t) problems.push({ code: 'missing_dependency', module: id, message: `${id} requires ${dep} ${range}` });
            else if (!satisfies(t.version, range)) problems.push({ code: 'version_mismatch', module: id, message: `${id} requires ${dep} ${range}, not ${t.version}` });
        }
        for (const [dep, range] of Object.entries(d.optional ?? {})) {
            const t = defs.get(dep);
            if (t && !satisfies(t.version, range)) problems.push({ code: 'version_mismatch', module: id, message: `${id} works with ${dep} ${range}, not ${t.version}` });
        }
        for (const [other, range] of Object.entries(d.conflicts ?? {})) {
            const t = defs.get(other);
            if (t && satisfies(t.version, range)) problems.push({ code: 'conflict', module: id, message: `${id} conflicts with ${other}@${t.version}` });
        }
    }
    // Dependency order (Kahn, ties by id so the order is stable). Whatever is left over sits on a cycle.
    const deps = new Map([...defs].map(([id, d]) => [id, [...keysOf(d.requires), ...keysOf(d.optional)].filter(x => defs.has(x))]));
    const order: string[] = [];
    const left = new Set(defs.keys());
    for (;;) {
        const ready = [...left].filter(id => deps.get(id)!.every(x => !left.has(x))).sort();
        if (!ready.length) break;
        for (const id of ready) { order.push(id); left.delete(id); }
    }
    if (left.size) problems.push({ code: 'cycle', module: [...left].sort()[0]!, message: `dependency cycle among ${[...left].sort().join(', ')}` });
    return problems.length ? { ok: false, problems } : { ok: true, order };
}

// ---- runtime: one resolved bundle ------------------------------------------------------------------------------

type Active = Readonly<{ def: ModuleDef; settings: unknown }>;
export type Runtime = Readonly<{ order: readonly string[]; active: ReadonlyMap<string, Active>; bundle: Bundle }>;
const runtimes = new WeakMap<Bundle, Runtime>();

/** The runtime for a bundle that resolves; throws InvalidEvent otherwise. */
export function runtime(cat: Catalog, bundle: Bundle): Runtime {
    const known = runtimes.get(bundle);
    if (known) return known;
    const r = resolve(cat, bundle);
    if (!r.ok) throw new InvalidEvent(r.problems.map(p => p.message).join('; '));
    const active = new Map(bundle.map(e => {
        const def = cat.get(e.id, e.version)!;
        return [e.id, { def, settings: def.settings ? def.settings.schema.parse(e.settings ?? def.settings.defaults) : undefined }] as const;
    }));
    const rt = Object.freeze({ order: r.order, active, bundle });
    runtimes.set(bundle, rt);
    return rt;
}

export type World = Readonly<Record<string, unknown>>;

export function reader(rt: Runtime, world: World, from: string): Reader {
    const me = rt.active.get(from)?.def;
    const allowed = new Set([from, ...keysOf(me?.requires), ...keysOf(me?.optional)]);
    return Object.freeze({
        has: (m: string) => allowed.has(m) && rt.active.has(m),
        select: <T>(m: string, selector: string, ...args: unknown[]): T => {
            if (!allowed.has(m)) throw new ModuleFault('undeclared_read', `${from} read ${m} without declaring it`);
            const a = rt.active.get(m);
            if (!a) throw new ModuleFault('undeclared_read', `${from} read ${m}, which is not installed`);
            const f = a.def.selectors[selector];
            if (!f) throw new ModuleFault('undeclared_read', `${m} has no selector ${selector}`);
            return f(world[m], ...args) as T;
        },
    });
}

/** Apply one module event to a world (mutable copy). Throws InvalidEvent when it cannot apply. */
export function reduceEvent(rt: Runtime, world: Record<string, unknown>, ev: ModuleEvent): void {
    const id = moduleOf(ev.type);
    const a = rt.active.get(id);
    if (!a) throw new InvalidEvent(`module ${id} is not installed`);
    const def = a.def.events[ev.type];
    if (!def) throw new InvalidEvent(`${id}@${a.def.version} has no event ${ev.type}`);
    const parsed = def.data.safeParse(ev.data);
    if (!parsed.success) throw new InvalidEvent(`${ev.type}: ${parsed.error.issues[0]?.message ?? 'invalid'}`);
    world[id] = def.reduce(world[id], parsed.data);
}

/** Every installed module's invariant problems, in dependency order. */
export function invariants(rt: Runtime, world: World): string[] {
    const out: string[] = [];
    for (const id of rt.order) {
        const d = rt.active.get(id)!.def;
        try { for (const p of d.invariants?.(world[id], reader(rt, world, id)) ?? []) out.push(`${id}: ${p}`); }
        catch (e) { if (e instanceof ModuleFault) out.push(`${id}: ${e.message}`); else throw e; }
    }
    return out;
}

/** The model-visible part of each installed module's slice (P08 builds prompts from this, never from raw state). */
export function modelView(rt: Runtime, world: World): Record<string, unknown> {
    return Object.fromEntries(rt.order.map(id => [id, rt.active.get(id)!.def.modelView(world[id])]));
}

// ---- bundle changes --------------------------------------------------------------------------------------------

export type Dormant = Readonly<Record<string, Readonly<{ version: string; slice: unknown }>>>;

/**
 * A slice carried from one version of a module to another through each version's migration, then checked. A
 * migration may refuse a slice it cannot carry (a rule the other version does not allow) by throwing: the change is
 * then refused like any other invalid event, with that reason.
 */
export function migrate(cat: Catalog, id: string, slice: unknown, from: string, to: string): unknown {
    const versions = cat.versions(id);
    let s = slice;
    const step = (v: string, way: 'up' | 'down') => {
        try { s = cat.get(id, v)!.migration![way](s); }
        catch (e) { throw e instanceof InvalidEvent ? e : new InvalidEvent(`${id} ${from} to ${to}: ${(e as Error).message}`); }
    };
    if (compareVersions(from, to) < 0) {
        for (const v of versions.filter(v => compareVersions(v, from) > 0 && compareVersions(v, to) <= 0)) step(v, 'up');
    } else {
        for (const v of versions.filter(v => compareVersions(v, to) > 0 && compareVersions(v, from) <= 0).reverse()) step(v, 'down');
    }
    const parsed = cat.get(id, to)!.state.safeParse(s);
    if (!parsed.success) throw new InvalidEvent(`${id} ${from} to ${to}: migrated state does not match`);
    return parsed.data;
}

/**
 * Move a world from one bundle to another. Added modules start from their initial state, or from the slice they
 * had when they were disabled (migrated to the new version); changed versions migrate; removed modules keep their
 * slice as dormant, so disabling never deletes records.
 */
export function changeBundle(cat: Catalog, world: World, dormant: Dormant, from: Bundle, to: Bundle): { world: Record<string, unknown>; dormant: Record<string, { version: string; slice: unknown }> } {
    runtime(cat, to); // must resolve
    const w: Record<string, unknown> = {};
    const d: Record<string, { version: string; slice: unknown }> = { ...dormant };
    const before = new Map(from.map(e => [e.id, e.version]));
    for (const e of to) {
        const was = before.get(e.id);
        if (was !== undefined) w[e.id] = was === e.version ? world[e.id] : migrate(cat, e.id, world[e.id], was, e.version);
        else if (d[e.id]) { w[e.id] = migrate(cat, e.id, d[e.id]!.slice, d[e.id]!.version, e.version); delete d[e.id]; }
        else w[e.id] = structuredClone(cat.get(e.id, e.version)!.initial);
    }
    const next = new Set(to.map(e => e.id));
    // Give a configuration change a chance to withdraw its contributions
    // before removed slices go dormant, including on an atomic rollback.
    const removed = from.filter(e => !next.has(e.id));
    for (const e of removed) w[e.id] = world[e.id];
    const configured = cat.configure?.(cat, from, to, w) ?? w;
    for (const e of removed) {
        d[e.id] = { version: e.version, slice: configured[e.id] };
        delete configured[e.id];
    }
    return { world: configured, dormant: d };
}

// ---- planning: the one pipeline for preview and commit ---------------------------------------------------------

const OpShape = z.strictObject({ kind: z.string().min(1).max(80), schema: z.number().int().min(1), payload: z.unknown() });

function nullsIn(v: unknown, path: string): string[] {
    if (v === null) return [path];
    if (Array.isArray(v)) return v.flatMap((x, i) => nullsIn(x, `${path}[${i}]`));
    if (v && typeof v === 'object') return Object.entries(v).flatMap(([k, x]) => nullsIn(x, path ? `${path}.${k}` : k));
    return [];
}
/** Keys present in the input that the schema did not keep: unknown fields, refused however the schema was written. */
function extraKeys(input: unknown, output: unknown, path: string): string[] {
    if (Array.isArray(input) && Array.isArray(output)) return input.flatMap((x, i) => extraKeys(x, output[i], `${path}[${i}]`));
    if (input && typeof input === 'object' && output && typeof output === 'object' && !Array.isArray(input)) {
        return Object.entries(input).flatMap(([k, x]) => k in output ? extraKeys(x, (output as Record<string, unknown>)[k], path ? `${path}.${k}` : k) : x === undefined ? [] : [path ? `${path}.${k}` : k]);
    }
    return [];
}
const fieldOf = (p: readonly PropertyKey[]) => p.map(String).join('.');

/** Shape checks for one operation against the installed bundle. Returns the parsed operation or its problems. */
export function normalizeOne(rt: Runtime, raw: unknown, index: number): { op: Operation } | { problems: Problem[] } {
    const nulls = nullsIn(raw, '');
    if (nulls.length) return { problems: nulls.map(f => ({ code: 'null' as const, index, ...(f ? { field: f } : {}), message: 'explicit null is not accepted' })) };
    const shape = OpShape.safeParse(raw);
    if (!shape.success) {
        return { problems: shape.error.issues.map(i => i.code === 'unrecognized_keys'
            ? { code: 'unknown_field' as const, index, field: i.keys.join(','), message: `unknown field ${i.keys.join(', ')}` }
            : { code: 'malformed' as const, index, ...(fieldOf(i.path) ? { field: fieldOf(i.path) } : {}), message: i.message }) };
    }
    const { kind, schema, payload } = shape.data;
    const id = moduleOf(kind);
    const a = rt.active.get(id);
    if (!a) return { problems: [{ code: 'not_installed', index, field: 'kind', message: `module ${id} is not installed` }] };
    const cmd = a.def.commands[kind];
    if (!cmd) return { problems: [{ code: 'unknown_operation', index, field: 'kind', message: `${id}@${a.def.version} has no operation ${kind}` }] };
    if (schema !== cmd.schema) return { problems: [{ code: 'schema_version', index, field: 'schema', message: `${kind} takes schema ${cmd.schema}, not ${schema}` }] };
    const parsed = cmd.payload.safeParse(payload);
    if (!parsed.success) {
        return { problems: parsed.error.issues.map(i => i.code === 'unrecognized_keys'
            ? { code: 'unknown_field' as const, index, field: ['payload', ...i.path.map(String), i.keys.join(',')].join('.'), message: `unknown field ${i.keys.join(', ')}` }
            : { code: 'invalid' as const, index, field: ['payload', ...i.path.map(String)].join('.'), message: i.message }) };
    }
    const extra = extraKeys(payload, parsed.data, 'payload');
    if (extra.length) return { problems: extra.map(f => ({ code: 'unknown_field' as const, index, field: f, message: `unknown field ${f}` })) };
    return { op: { kind, schema, payload: parsed.data } };
}

/** Batch shape: an array of 1 to MAX_OPS operations. Every failing index is reported. */
export function normalize(rt: Runtime, raw: unknown): { ops: Operation[] } | { problems: Problem[] } {
    if (!Array.isArray(raw)) return { problems: [{ code: raw === null ? 'null' : 'malformed', index: -1, message: 'operations must be a list' }] };
    if (!raw.length) return { problems: [{ code: 'empty', index: -1, message: 'no operations' }] };
    if (raw.length > MAX_OPS) return { problems: [{ code: 'too_many', index: -1, message: `at most ${MAX_OPS} operations` }] };
    const ops: Operation[] = [], problems: Problem[] = [];
    raw.forEach((r, i) => { const n = normalizeOne(rt, r, i); if ('op' in n) ops.push(n.op); else problems.push(...n.problems); });
    return problems.length ? { problems } : { ops };
}

export type PlanInput = Readonly<{ ops: unknown; role: Role; actorId: string | null; newId: () => string }>;
export type PlanResult =
    | Readonly<{ ok: true; ops: readonly Operation[]; events: readonly ModuleEvent[]; affected: readonly string[]; world: World }>
    | Readonly<{ ok: false; errors: readonly Problem[] }>;

/**
 * Plan a batch on a disposable copy of `world`: the same function serves preview and commit, so both refuse the
 * same things. Nothing outside the returned value changes.
 */
export function plan(cat: Catalog, bundle: Bundle, world: World, input: PlanInput): PlanResult {
    const rt = runtime(cat, bundle);
    const n = normalize(rt, input.ops);
    if ('problems' in n) return { ok: false, errors: n.problems };
    const w: Record<string, unknown> = { ...world };
    const events: ModuleEvent[] = [];
    const affected = new Set<string>();

    const propose = (from: string, raw: Operation, index: number, depth: number, chain: readonly string[]): Problem | null => {
        const target = moduleOf(String((raw as { kind?: unknown }).kind ?? ''));
        const d = rt.active.get(from)!.def;
        if (target !== from && !(target in (d.requires ?? {})) && !(target in (d.optional ?? {}))) return { code: 'undeclared_write', index, message: `${from} proposed ${raw.kind} to a module it does not declare` };
        const one = normalizeOne(rt, raw, index);
        if ('problems' in one) return { ...one.problems[0]!, message: `${from} proposed ${raw.kind}: ${one.problems[0]!.message}` };
        return run(one.op, index, 'system', depth + 1, chain);
    };

    const run = (op: Operation, index: number, role: Role, depth: number, chain: readonly string[]): Problem | null => {
        const id = moduleOf(op.kind);
        const a = rt.active.get(id)!;
        const cmd = a.def.commands[op.kind]!;
        if (!cmd.permissions.includes(role)) return { code: 'forbidden', index, message: `${role} may not ${op.kind}` };
        const key = `${op.kind}${canonicalJson(op.payload)}`;
        if (depth > MAX_DEPTH || chain.includes(key)) return { code: 'cycle', index, message: `${op.kind} would repeat itself` };
        const next = [...chain, key];
        let out: PlanOutcome;
        try { out = cmd.plan({ state: w[id] as never, read: reader(rt, w, id), settings: a.settings, role, actorId: input.actorId, newId: input.newId }, op.payload); }
        catch (e) { if (e instanceof ModuleFault) return { code: e.code, index, message: e.message }; throw e; }
        if ('refuse' in out) return { ...out.refuse, index };
        for (const ev of out.events ?? []) {
            if (moduleOf(ev.type) !== id || !a.def.events[ev.type]) return { code: 'undeclared_write', index, message: `${id} emitted ${ev.type}, which it does not own` };
            try { reduceEvent(rt, w, ev); } catch (e) { if (e instanceof InvalidEvent) return { code: 'invalid', index, message: e.message }; throw e; }
            events.push(ev);
            for (const x of a.def.events[ev.type]!.affected?.(ev.data) ?? []) affected.add(x);
            for (const hid of rt.order) {
                const h = rt.active.get(hid)!;
                for (const hook of h.def.hooks ?? []) {
                    if (hook.on !== ev.type) continue;
                    let props: readonly Operation[];
                    try { props = hook.react({ read: reader(rt, w, hid), settings: h.settings }, ev.data); }
                    catch (e) { if (e instanceof ModuleFault) return { code: e.code, index, message: e.message }; throw e; }
                    for (const p of props) { const bad = propose(hid, p, index, depth, next); if (bad) return bad; }
                }
            }
        }
        for (const p of out.proposals ?? []) { const bad = propose(id, p, index, depth, next); if (bad) return bad; }
        return null;
    };

    for (const [i, op] of n.ops.entries()) {
        const bad = run(op, i, input.role, 0, []);
        if (bad) return { ok: false, errors: [bad] };
    }
    const broken = invariants(rt, w);
    if (broken.length) return { ok: false, errors: broken.map(m => ({ code: 'invariant' as const, index: -1, message: m })) };
    return { ok: true, ops: n.ops, events, affected: [...affected].sort(), world: w };
}

function canonicalJson(value: unknown): string {
    if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
    if (value && typeof value === 'object') return `{${Object.keys(value).sort().map(k => `${JSON.stringify(k)}:${canonicalJson((value as Record<string, unknown>)[k])}`).join(',')}}`;
    return JSON.stringify(value);
}
