// How narration, "speech" and *actions* look, each for itself (UX04-13, UX04-19, Early-T19). Only the look: the words
// are the story's, and nothing here is in them or in what a model is sent. What is not chosen follows the theme.
import type { VoiceStyle } from '@cn2/contracts';

export const VOICES = ['narration', 'speech', 'action'] as const;
export type Voice = (typeof VOICES)[number];
export type Voices = Readonly<Record<Voice, VoiceStyle>>;
export const VOICES_STD: Voices = { narration: {}, speech: {}, action: {} };
export const FONTS: Readonly<Record<NonNullable<VoiceStyle['font']>, { name: string; css: string }>> = {
    book: { name: 'Book (serif)', css: "Charter, 'Bitstream Charter', 'Source Serif 4', Georgia, serif" }, plain: { name: 'Plain (Inter)', css: 'Inter, system-ui, sans-serif' },
    clear: { name: 'Clear letters', css: "'Atkinson Hyperlegible', Verdana, Tahoma, sans-serif" }, typed: { name: 'Typewriter', css: "ui-monospace, 'Cascadia Mono', Menlo, Consolas, monospace" }, device: { name: 'The device’s own', css: 'system-ui, sans-serif' },
};
const SIZES = [80, 90, 100, 110, 125, 150] as const;
export const VOICE_SIZES: readonly number[] = SIZES;

/** What was kept, checked again: anything odd is as if it had not been chosen. */
export function readVoices(raw: unknown): Voices {
    const from = (typeof raw === 'object' && raw ? raw : {}) as Record<string, unknown>;
    const one = (v: unknown): VoiceStyle => {
        const x = (typeof v === 'object' && v ? v : {}) as Record<string, unknown>;
        return {
            ...(typeof x['font'] === 'string' && Object.hasOwn(FONTS, x['font']) ? { font: x['font'] as NonNullable<VoiceStyle['font']> } : {}), ...(VOICE_SIZES.includes(x['size'] as number) ? { size: x['size'] as number } : {}),
            ...(typeof x['color'] === 'string' && /^#[0-9a-f]{6}$/i.test(x['color']) ? { color: x['color'] } : {}), ...(typeof x['italic'] === 'boolean' ? { italic: x['italic'] } : {}), ...(typeof x['bold'] === 'boolean' ? { bold: x['bold'] } : {}),
        };
    };
    return { narration: one(from['narration']), speech: one(from['speech']), action: one(from['action']) };
}
/** The page's own variables for them; null where nothing was chosen. */
export function varsOf(v: Voices): Array<[string, string | null]> {
    return VOICES.flatMap((k): Array<[string, string | null]> => {
        const x = v[k];
        return [[`--${k}-font`, x.font ? FONTS[x.font].css : null], [`--${k}-size`, x.size ? `calc(var(--size) * ${x.size / 100})` : null], [`--${k}-color`, x.color ?? null], [`--${k}-style`, x.italic === undefined ? null : x.italic ? 'italic' : 'normal'], [`--${k}-weight`, x.bold === undefined ? null : x.bold ? '700' : '400']];
    });
}
const light = (hex: string) => { const [r, g, b] = [1, 3, 5].map(i => { const c = parseInt(hex.slice(i, i + 2), 16) / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!; };
/** WCAG contrast of two #rrggbb colours; ordinary text needs 4.5. */
export const contrast = (a: string, b: string) => { const [x, y] = [light(a), light(b)].sort((p, q) => q - p); return (x! + 0.05) / (y! + 0.05); };
