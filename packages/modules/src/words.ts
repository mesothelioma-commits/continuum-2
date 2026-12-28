// Significant words of a text, for telling a restated fact from a new one. Not a module. Follows Continuum Next 0.99.160
// (src/state/words.js).
export const STOP = new Set('that this with from they them their there then than have been were what when where which while would could should about after again also before being both down each into just like more most much only other over same some such very will your yours mine ours here back said says says even still well want need know think looks look going really little right make made take took give gave come came feel felt down away onto upon'.split(' '));
export const stem = (w: string) => (w.length > 4 && w.endsWith('s') ? w.slice(0, -1) : w);

/** Significant words (lowercase, 4+ letters, no stopwords, light plural folding). */
export function sigWords(text: string): Set<string> {
    return new Set((text.toLowerCase().match(/[\p{L}\p{N}']+/gu) ?? []).map(w => w.replace(/'s$/, '')).filter(w => w.length >= 4 && !STOP.has(w)).map(stem));
}

/** Nearly the same words: the same detail restated (at least six significant words each, mostly shared). */
export function nearlySame(a: string, b: string): boolean {
    const x = sigWords(a), y = sigWords(b);
    if (x.size < 6 || y.size < 6) return false;
    let h = 0;
    for (const w of x) if (y.has(w)) h++;
    return h / (x.size + y.size - h) >= 0.5 && h / Math.min(x.size, y.size) >= 0.75;
}

/** A text's words as compared for "the same thing said again": lowercase letters and numbers, single spaces. */
export const plainWords = (text: string) => (text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []).join(' ');

/** A fingerprint (two 32-bit FNV-1a hashes, 16 hex digits): what is kept of words that were forgotten, instead of the words. */
export function fingerprint(text: string): string {
    let a = 0x811c9dc5, b = 0x01000193 ^ 0x5bd1e995;
    for (let i = 0; i < text.length; i++) {
        const c = text.charCodeAt(i);
        a = Math.imul(a ^ c, 0x01000193) >>> 0;
        b = Math.imul(b ^ c, 0x01000193) >>> 0;
        b = Math.imul(b ^ (b >>> 15), 0x2c1b3c6d) >>> 0;
    }
    return a.toString(16).padStart(8, '0') + b.toString(16).padStart(8, '0');
}

/**
 * What is kept of words taken out of the story: a fingerprint of their plain words, and one of their significant words
 * in order (when there are at least three), so the same sentence reordered or with plurals is still the same. Never the
 * words themselves.
 */
export function wordPrints(text: string): { w: string; s?: string } {
    const sig = [...sigWords(text)].sort();
    return { w: fingerprint(plainWords(text)), ...(sig.length >= 3 ? { s: fingerprint(sig.join(' ')) } : {}) };
}
