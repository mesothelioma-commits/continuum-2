// Lossless runs for long context manifests. Preserve order, duplicate IDs and every reason.
import type { TraceRecord } from '@cn2/application';

type Trace = TraceRecord['trace'];
type Entry = NonNullable<Trace['manifest']>['entries'][number];
type Run = { section: string; status: Entry['status']; why: string; ids: string[]; tokens: number[] };

export function encodeTrace(trace: Trace) {
    const manifest = trace.manifest;
    if (!manifest || manifest.entries.length < 500) return { body: JSON.stringify(trace), runs: null };
    const runs: Run[] = [];
    let group: Run | undefined;
    for (const e of manifest.entries) {
        if (!group || group.section !== e.section || group.status !== e.status || group.why !== e.why) {
            group = { section: e.section, status: e.status, why: e.why, ids: [], tokens: [] };
            runs.push(group);
        }
        group.ids.push(e.id);
        group.tokens.push(e.tokens);
    }
    return { body: JSON.stringify({ ...trace, manifest: { ...manifest, entries: [] } }), runs: JSON.stringify(runs) };
}

export function decodeTrace(body: string, runs: unknown): Trace {
    const trace = JSON.parse(body) as Trace;
    if (runs == null) return trace;
    if (!trace.manifest || trace.manifest.entries.length) throw new Error('Invalid trace manifest');
    const entries: Entry[] = [];
    for (const { section, status, why, ids, tokens } of JSON.parse(String(runs)) as Run[]) {
        if (ids.length !== tokens.length) throw new Error('Incomplete trace run');
        for (const [i,id] of ids.entries()) entries.push({ id, section, tokens: tokens[i]!, status, why });
    }
    return { ...trace, manifest: { ...trace.manifest, entries } };
}
