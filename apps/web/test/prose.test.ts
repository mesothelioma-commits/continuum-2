// The transcript's voices: what is coloured, and that the reader always gets exactly the text that was saved.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { prose, textOf, type Piece } from '../src/story/prose.ts';

const shape = (ps: readonly Piece[]): string => ps.map(p => ('parts' in p ? `<${p.kind[0]}:${shape(p.parts)}>` : p.kind === 'code' ? `<c:${p.text}>` : p.kind === 'mark' ? '' : p.text)).join('');
const cases: Array<[string, string]> = [
    ['She nods. "Five minutes." *She leaves.*', 'She nods. <q:"Five minutes."> <a:She leaves.>'],
    ['“Stay,” Robin says.', '<q:“Stay,”> Robin says.'],
    ['"I said *now*," she says.', '<q:"I said <a:now>,"> she says.'],
    ['*He mouths "run" at her.*', '<a:He mouths <q:"run"> at her.>'],
    ['A **very** old *mug*.', 'A <s:very> old <a:mug>.'],
    ['*all of **it** at once*', '<a:all of <s:it> at once>'],
    // Marks without a partner, and marks that are not marks.
    ['"An open quote', '"An open quote'], ['*an open action', '*an open action'], ['2 * 3 * 4', '2 * 3 * 4'], ['a 5" pipe and a 6" pipe', 'a 5" pipe and a 6" pipe'],
    ['"One paragraph\n\nand another"', '"One paragraph\n\nand another"'],
    ['\\*not an action\\*', '\\*not an action\\*'],
    ['Type `*this*` or "that"', 'Type <c:`*this*`> or <q:"that">'],
    ['https://example.test/a*b*c "yes"', 'https://example.test/a*b*c <q:"yes">'],
    ['<b onclick="x()">hi</b> &amp;', '<b onclick="x()">hi</b> &amp;'],
    ['', ''], ['***', '***'], ['""', '""'],
];
for (const [text, want] of cases) test(`prose: ${JSON.stringify(text)}`, () => { assert.equal(shape(prose(text)), want); assert.equal(textOf(prose(text)), text); });

test('whatever is written comes back character for character, and quickly', () => {
    const bits = ['*', '**', '"', '“', '”', '`', '```', '\\', '\n', '\n\n', ' ', 'word', 'é', '👩‍🚀', 'https://a.test/x', '<i>', '('];
    let seed = 7; const next = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
    for (let i = 0; i < 3000; i++) { const t = Array.from({ length: next(24) }, () => bits[next(bits.length)]).join(''); assert.equal(textOf(prose(t)), t, JSON.stringify(t)); }
    for (const t of ['*a '.repeat(4000), '"a '.repeat(4000), '**a "b '.repeat(2000), '`'.repeat(8000)]) { const at = performance.now(); assert.equal(textOf(prose(t)), t); assert.ok(performance.now() - at < 2000, `${t.slice(0, 6)} took ${Math.round(performance.now() - at)} ms`); }
});
