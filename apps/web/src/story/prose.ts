// The three voices of a passage: narration, "quoted" speech and *actions* (docs/ux/reference/UX01-05/03-Design-System.md).
// Only how it looks: the pieces put back together are the text, character for character, and nothing in it is ever
// markup for the page. A mark without its partner is an ordinary character.
export type Piece = Readonly<{ kind: 'plain' | 'mark' | 'code'; text: string }> | Readonly<{ kind: 'quote' | 'action' | 'strong'; parts: readonly Piece[] }>;

const FIXED = /```[\s\S]*?```|`[^`\n]+`|https?:\/\/[^\s"”*]+/y;
const fixedAt = (s: string, i: number) => { FIXED.lastIndex = i; return s[i] === '`' || s[i] === 'h' ? FIXED.exec(s)?.[0] : undefined; };
const opens = (before: string, after: string) => (before === '' || /[\s([{—–\-“"'*]/.test(before)) && after !== '' && !/\s/.test(after);
/** Where the partner of the mark that ends at `from` is, or minus the place up to which there is none (the paragraph's end). */
function partner(s: string, from: number, mark: string): number {
    for (let i = from; i < s.length; i++) {
        if (s.startsWith('\n\n', i)) return -i;
        if (s[i] === '\\') { i++; continue; }
        const fixed = fixedAt(s, i);
        if (fixed) { i += fixed.length - 1; continue; }
        if (mark === '*' && s.startsWith('**', i)) { i++; continue; }
        if (s.startsWith(mark, i) && i > from && (mark === '”' || !/\s/.test(s[i - 1]!))) return i;
    }
    return -s.length;
}

export function prose(s: string): Piece[] {
    const out: Piece[] = [];
    const none: Record<string, number> = {}; // so that a page of lone marks is read once, not once for each
    let plain = '';
    const flush = () => { if (plain) out.push({ kind: 'plain', text: plain }); plain = ''; };
    for (let i = 0; i < s.length;) {
        const c = s[i]!;
        if (c === '\\' && i + 1 < s.length) { plain += s.slice(i, i + 2); i += 2; continue; }
        const fixed = fixedAt(s, i);
        if (fixed) { if (c === '`') { flush(); out.push({ kind: 'code', text: fixed }); } else plain += fixed; i += fixed.length; continue; }
        const mark = c === '“' ? '”' : c === '"' ? '"' : s.startsWith('**', i) ? '**' : c === '*' ? '*' : null;
        const open = mark && opens(s[i - 1] ?? '', s[i + (mark === '**' ? 2 : 1)] ?? '');
        const size = mark === '**' ? 2 : 1, end = open && !(i < (none[mark] ?? 0)) ? partner(s, i + size, mark) : 0;
        if (mark && end < 0) none[mark] = -end;
        if (mark && end > 0) {
            flush();
            const inner = prose(s.slice(i + size, end));
            // Quotation marks are part of the speech; asterisks only say how to show it.
            if (mark === '”' || mark === '"') out.push({ kind: 'quote', parts: [{ kind: 'plain', text: c }, ...inner, { kind: 'plain', text: mark }] });
            else out.push({ kind: mark === '*' ? 'action' : 'strong', parts: [{ kind: 'mark', text: mark }, ...inner, { kind: 'mark', text: mark }] });
            i = end + size;
        } else { plain += mark === '**' ? '**' : c; i += mark === '**' ? 2 : 1; }
    }
    flush();
    return out;
}
export const textOf = (ps: readonly Piece[]): string => ps.map(p => ('parts' in p ? textOf(p.parts) : p.text)).join('');
