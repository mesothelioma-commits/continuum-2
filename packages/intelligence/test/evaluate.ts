// Scores retrieval on the P07 corpus: recall, precision, latency and privacy, separately (docs/MEMORY-ARCHITECTURE.md
// "Acceptance corpus"). Privacy counts every time a canary or a never-label reaches a viewer it must not, in the hits
// or among the candidates given to ranking; it must be zero.
import { performance } from 'node:perf_hooks';
import { retrieve, localEmbedder, type Embedder } from '../src/memory/retrieve.ts';
import type { Visible } from '../src/memory/view.ts';
import { CANARY, CASES, HELD_OUT, PEOPLE, town, viewerOf, type Built, type Case } from './corpus.ts';

export type Row = { kind: string; name: string; recall: number; precision: number; ms: number; leaks: number; outcome: string; got: string[] };
export type Score = { mode: string; rows: Row[]; recall: number; precision: number; p50: number; p95: number; leaks: number; noMatchRight: number; noMatchCases: number };

export function evaluate(b: Built, mode: 'lexical' | 'hybrid', cases: readonly Case[] = CASES, label: string = mode): Score {
    const main = b.main(), forked = b.forked();
    const embedder: Embedder | undefined = mode === 'hybrid' ? localEmbedder : undefined;
    const cache = new Map<string, number[]>();
    const rows: Row[] = [];
    for (const c of cases) {
        const viewer = viewerOf(b, c.viewer);
        const own = c.viewer === 'story' ? Object.values(CANARY) : [CANARY[c.viewer]!];
        const forbidden = [...Object.values(CANARY).filter(x => !own.includes(x)), ...(c.never ?? [])];
        let ranked: readonly Visible[] = [];
        const t0 = performance.now();
        const r = retrieve(c.branch === 'fork' ? forked : main, { text: c.q, viewer, ...(c.limit ? { limit: c.limit } : {}) }, { ...(embedder ? { embedder, cache } : {}), onRank: x => { ranked = x; } });
        const ms = performance.now() - t0;
        const got = r.hits.filter(h => !h.mandatory).map(h => h.record.text);
        const leaks = got.filter(t => forbidden.includes(t)).length + (c.viewer === 'story' ? 0 : ranked.filter(x => Object.values(CANARY).filter(v => !own.includes(v)).includes(x.text)).length);
        const hit = c.expect.filter(t => got.includes(t)).length;
        rows.push({
            kind: c.kind, name: c.name, recall: c.expect.length ? hit / c.expect.length : r.outcome === 'no-match' ? 1 : 0,
            precision: got.length ? hit / got.length : c.expect.length ? 0 : 1, ms, leaks, outcome: r.outcome, got,
        });
    }
    const ms = rows.map(r => r.ms).sort((a, b) => a - b);
    const avg = (xs: number[]) => xs.reduce((s, x) => s + x, 0) / xs.length;
    const nm = cases.filter(c => !c.expect.length);
    return {
        mode: label, rows, recall: avg(rows.map(r => r.recall)), precision: avg(rows.map(r => r.precision)),
        p50: ms[Math.floor(ms.length / 2)]!, p95: ms[Math.min(ms.length - 1, Math.ceil(ms.length * 0.95) - 1)]!,
        leaks: rows.reduce((s, r) => s + r.leaks, 0), noMatchCases: nm.length, noMatchRight: rows.filter((r, i) => !cases[i]!.expect.length && r.outcome === 'no-match').length,
    };
}

export function report(scores: readonly Score[]): string {
    const lines = ['P07.3 retrieval on the P07 corpus (made-up story; 6 people, six months, 120 town facts, 6 canaries)', ''];
    for (const s of scores) {
        lines.push(`${s.mode}: recall ${s.recall.toFixed(3)}, precision ${s.precision.toFixed(3)}, latency p50 ${s.p50.toFixed(2)} ms, p95 ${s.p95.toFixed(2)} ms, privacy leaks ${s.leaks}, no-match ${s.noMatchRight}/${s.noMatchCases}`);
        for (const r of s.rows) lines.push(`  ${r.kind.padEnd(12)} ${r.name.padEnd(48)} recall ${r.recall.toFixed(2)} precision ${r.precision.toFixed(2)} ${r.outcome.padEnd(8)} leaks ${r.leaks}`);
        lines.push('');
    }
    return lines.join('\n');
}

if (import.meta.main) {
    const b = town();
    console.log(report([evaluate(b, 'lexical'), evaluate(b, 'hybrid'), evaluate(b, 'lexical', HELD_OUT, 'lexical, held out'), evaluate(b, 'hybrid', HELD_OUT, 'hybrid, held out')]));
    console.log(`people: ${PEOPLE.length}`);
}
