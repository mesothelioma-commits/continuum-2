// Regression tests for the independent audit of ce9ebc9 (evidence/audit-ce9ebc9), A15 and A16: the repair policy's
// diffs reverse exactly, whatever their order, length or alphabet, and an edit needs evidence that resolves to a
// visible fact at the beat's time. Made-up text.
import test from 'node:test';
import assert from 'node:assert/strict';
import { applyVerdicts, undoDiffs, type Citation, type Fact, type Verdict } from '../src/checker.ts';

const AT = '2026-10-05T10:00';
const cite = (fact: string, value: string, audience = 'player', revision = 'r1'): Citation => ({ fact, value, at: AT, audience, revision });
/** A fact source that knows exactly these facts at AT, each visible to its audience. */
const source = (facts: Record<string, Fact>) => ({ reader: 'player', facts: (c: Citation) => (c.at === AT ? facts[c.fact] ?? null : null) });
const sign: Fact = { value: 'C', revision: 'r1', audience: ['player'] };
const delAt = (start: number, text: string): Verdict => ({ claimId: `d${start}`, verdict: 'contradicted', citation: cite('sign', 'C'), span: { start, end: start + 1, text: text[start]! }, replacement: '' });

test('A15 two adjacent deletions undo to the original text', () => {
    const r = applyVerdicts('ABC', [delAt(0, 'ABC'), delAt(1, 'ABC')], source({ sign }));
    assert.equal(r.text, 'C');
    assert.equal(undoDiffs(r.text, r.applied), 'ABC');
});

test('A15 any set of non-overlapping edits round-trips: adjacent, empty, longer, shorter, and outside the basic plane', () => {
    const alphabet = ['a', 'b', 'é', 'ß', '中', '😀', ' ', '\n'];
    let seed = 7;
    const rand = (n: number) => { seed = (seed * 1103515245 + 12345) % 2 ** 31; return seed % n; };
    for (let round = 0; round < 300; round++) {
        const text = Array.from({ length: 1 + rand(20) }, () => alphabet[rand(alphabet.length)]!).join('');
        const verdicts: Verdict[] = [];
        let at = 0;
        while (at < text.length) {
            const len = 1 + rand(3);
            const end = Math.min(text.length, at + len);
            if (rand(2)) verdicts.push({ claimId: `c${at}`, verdict: 'contradicted', citation: cite('sign', 'C'), span: { start: at, end, text: text.slice(at, end) }, replacement: Array.from({ length: rand(4) }, () => alphabet[rand(alphabet.length)]!).join('') });
            at = end + (rand(3) === 0 ? 1 : 0);
        }
        const r = applyVerdicts(text, verdicts.sort(() => rand(3) - 1), source({ sign }));
        assert.equal(r.applied.length, verdicts.length, `round ${round}: every edit applied`);
        assert.equal(undoDiffs(r.text, r.applied), text, `round ${round}: ${JSON.stringify(text)}`);
    }
});

test('A16 an edit needs a visible audience and evidence that resolves at the beat\'s time', () => {
    const v = (citation: Citation): Verdict => ({ claimId: 'x', verdict: 'contradicted', citation, span: { start: 0, end: 1, text: 'A' }, replacement: '' });
    const facts = source({ sign, secret: { value: 'C', revision: 'r1', audience: ['someone else'] } });
    const cases: Array<[string, Citation, RegExp]> = [
        ['an empty audience', cite('sign', 'C', ''), /audience/],
        ['a fact nobody recorded', cite('weather', 'C'), /no such fact/],
        ['a value the fact does not have', cite('sign', 'D'), /value/],
        ['an older revision of the fact', cite('sign', 'C', 'player', 'r0'), /revision|stale/],
        ['a fact the reader may not see', cite('secret', 'C'), /visible|audience/],
        ['another time', { ...cite('sign', 'C'), at: '2026-10-05T09:00' }, /no such fact/],
    ];
    for (const [what, citation, reason] of cases) {
        const r = applyVerdicts('ABC', [v(citation)], facts);
        assert.equal(r.text, 'ABC', `${what}: no edit`);
        assert.match(r.vetoed[0]?.reason ?? '', reason, what);
    }
    const ok = applyVerdicts('ABC', [v(cite('sign', 'C'))], facts);
    assert.equal(ok.text, 'BC', 'control: evidence that resolves edits');
    assert.equal(applyVerdicts('ABC', [v(cite('sign', 'C'))], { reader: 'player', facts: () => null }).text, 'ABC', 'without a fact source nothing is evidence');
});
