// A viewer's memory for one question (P07.5): what retrieval finds, then the summaries that still hold and that the
// viewer may be shown, each line with its citations and why it was chosen. This is what a prompt is given (P08.2); it
// is built only from the viewer's records, so it cannot carry what another person alone knows.
import type { SummaryCache } from './consolidate.ts';
import type { Citation, RecordStore } from './records.ts';
import { cite } from './records.ts';
import { retrieve, type Options, type Query } from './retrieve.ts';

export type Line = Readonly<{ kind: 'record' | 'summary'; text: string; cites: readonly Citation[]; why: readonly string[] }>;
export type MemoryContext = Readonly<{ outcome: 'found' | 'no-match'; lines: readonly Line[]; text: string }>;

export function memoryContext(store: RecordStore, q: Query, opts: Options & { summaries?: SummaryCache } = {}): MemoryContext {
    const r = retrieve(store, q, opts);
    const lines: Line[] = r.hits.map(h => ({ kind: 'record', text: h.record.text, cites: [cite(h.record)], why: h.why }));
    const have = new Set(lines.flatMap(l => l.cites.map(c => c.id)));
    for (const s of opts.summaries?.read(store, q.viewer) ?? []) {
        // A summary is given when it rests on something retrieval found for this question.
        if (s.cites.some(c => have.has(c.id))) lines.push({ kind: 'summary', text: s.text, cites: s.cites, why: [`summary ${s.id}`] });
    }
    return { outcome: r.outcome, lines, text: lines.map(l => `- ${l.text} [${l.cites.map(c => c.id).join(', ')}]`).join('\n') };
}
