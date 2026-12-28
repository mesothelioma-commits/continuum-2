// The repair policy of the staged turn (docs/TURN-CONTRACT.md, step 4; CLAUDE.md invariant 6). A checker, model or
// rule, returns verdicts; this decides which may change the reply. Only a contradicted verdict with a citation and an
// exact span edits, and only when the citation resolves: the cited fact exists at the beat's time, has the cited value
// and revision, and the reader may see it. A verdict's note is never read. Every edit is a diff that reverses.

export type Citation = { fact: string; value: string; at: string; audience: string; revision: string };
export type Span = { start: number; end: number; text: string };
export type Verdict = {
    claimId: string;
    verdict: 'consistent' | 'unknown' | 'contradicted';
    citation?: Citation;
    span?: Span;
    replacement?: string;
    note?: string;
};
export type Diff = { claimId: string; start: number; end: number; before: string; after: string; citation: Citation };
export type Veto = { claimId: string; reason: string };
/** A fact as the story holds it at a time: its value, the revision that set it, and who may see it ('all' for everyone). */
export type Fact = { value: string; revision: string; audience: readonly string[] };
/** Where citations are checked: the facts at a citation's time, and who will read the reply. */
export type Evidence = { reader: string; facts: (c: Citation) => Fact | null };

/** Why a citation cannot justify an edit, or null when it can. */
function unsupported(c: Citation, ev: Evidence): string | null {
    if (!c.audience.trim()) return 'the citation names no audience';
    const f = ev.facts(c);
    if (!f) return `no such fact: ${c.fact} at ${c.at}`;
    if (f.revision !== c.revision) return `stale evidence: ${c.fact} is at revision ${f.revision}, not ${c.revision}`;
    if (f.value !== c.value) return `the cited value is not the fact's value at ${c.at}`;
    const visible = (who: string) => f.audience.includes('all') || f.audience.includes(who);
    if (!visible(c.audience) || !visible(ev.reader)) return `the fact is not visible to ${visible(c.audience) ? ev.reader : c.audience}`;
    return null;
}

export function applyVerdicts(text: string, verdicts: Verdict[], evidence: Evidence): { text: string; applied: Diff[]; vetoed: Veto[] } {
    const vetoed: Veto[] = [];
    const edits: Diff[] = [];
    for (const v of verdicts) {
        if (v.replacement === undefined) continue; // a verdict that proposes no edit
        if (v.verdict !== 'contradicted') { vetoed.push({ claimId: v.claimId, reason: `a ${v.verdict} verdict may not edit` }); continue; }
        if (!v.citation || !v.citation.fact || !v.citation.at || !v.citation.revision) { vetoed.push({ claimId: v.claimId, reason: 'no citation of the fact, its time and revision' }); continue; }
        const weak = unsupported(v.citation, evidence);
        if (weak) { vetoed.push({ claimId: v.claimId, reason: weak }); continue; }
        const s = v.span;
        if (!s || s.start < 0 || s.end > text.length || s.start >= s.end || text.slice(s.start, s.end) !== s.text) {
            vetoed.push({ claimId: v.claimId, reason: 'the span does not match the text' });
            continue;
        }
        if (edits.some(d => s.start < d.end && d.start < s.end)) { vetoed.push({ claimId: v.claimId, reason: 'overlaps another edit' }); continue; }
        edits.push({ claimId: v.claimId, start: s.start, end: s.end, before: s.text, after: v.replacement, citation: v.citation });
    }
    // Applied from the end so earlier offsets stay valid; each diff records its place in the edited text.
    let out = text;
    const applied: Diff[] = [];
    let shift = 0;
    for (const d of [...edits].sort((a, b) => a.start - b.start)) {
        const start = d.start + shift;
        out = out.slice(0, start) + d.after + out.slice(start + d.before.length);
        applied.push({ ...d, start, end: start + d.after.length });
        shift += d.after.length - d.before.length;
    }
    return { text: out, applied, vetoed };
}

/**
 * The text before the diffs: each diff's start and end are its place in the edited text, and they are undone in the
 * reverse of the order they were applied. Sorting by position instead would swap two edits that end up at the same
 * place (two adjacent deletions both sit at one offset).
 */
export function undoDiffs(text: string, applied: Diff[]): string {
    let out = text;
    for (const d of [...applied].reverse()) {
        if (out.slice(d.start, d.end) !== d.after) throw new Error(`diff ${d.claimId} no longer matches the text`);
        out = out.slice(0, d.start) + d.before + out.slice(d.end);
    }
    return out;
}
