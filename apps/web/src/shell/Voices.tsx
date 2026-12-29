// The look of narration, speech and actions, each for itself, and what is hard to read about it (UX04-19, UX04-24).
import type { VoiceStyle } from '@cn2/contracts';
import type { Prefs } from './prefs.ts';
import { FONTS, VOICES, VOICES_STD, VOICE_SIZES, contrast, type Voice } from './voices.ts';

const NAME: Record<Voice, string> = { narration: 'Narration', speech: '“Speech”', action: '*Actions*' }, TOKEN: Record<Voice, string> = { narration: '--narration', speech: '--dialogue', action: '--action' };
const colour = (name: string) => { const v = getComputedStyle(document.documentElement).getPropertyValue(name).trim(); return /^#[0-9a-f]{6}$/i.test(v) ? v : null; };

export function Voices({ prefs, change }: { prefs: Prefs; change: (p: Partial<Prefs>) => void }) {
    const back = colour('--surface');
    return (
        <section aria-labelledby="voices" className="voices stack">
            <h3 id="voices">How the story’s voices look</h3>
            {VOICES.map(k => {
                const v = prefs.voices[k], own = Object.keys(v).length > 0, put = (x: { [K in keyof VoiceStyle]?: VoiceStyle[K] | undefined }) => change({ voices: { ...prefs.voices, [k]: Object.fromEntries(Object.entries({ ...v, ...x }).filter(([, y]) => y !== undefined)) } });
                const seen = v.color ?? colour(TOKEN[k]), hard = v.color && back ? contrast(v.color, back) : null, flag = (name: 'italic' | 'bold', word: string) => (
                    <label className="field">{word}<select value={v[name] === undefined ? '' : String(v[name])} onChange={e => put({ [name]: e.target.value === '' ? undefined : e.target.value === 'true' })}><option value="">Standard</option><option value="true">Yes</option><option value="false">No</option></select></label>);
                return (
                    <details key={k} data-testid={`voice-${k}`}><summary>{NAME[k]}{own && <span className="muted small"> your own</span>}</summary>
                        <div className="stack">
                            <label className="field">Letters<select value={v.font ?? ''} onChange={e => put({ font: (e.target.value || undefined) as VoiceStyle['font'] })}><option value="">Standard</option>{Object.entries(FONTS).map(([id, f]) => <option key={id} value={id}>{f.name}</option>)}</select></label>
                            <label className="field">Size<select value={v.size ?? ''} onChange={e => put({ size: e.target.value ? Number(e.target.value) : undefined })}><option value="">Standard</option>{VOICE_SIZES.map(z => <option key={z} value={z}>{z}%</option>)}</select></label>
                            <label className="field">Colour<input type="color" value={(seen ?? '#808080').toLowerCase()} onChange={e => put({ color: e.target.value })} /></label>
                            {v.color && <button type="button" className="quiet" onClick={() => put({ color: undefined })}>Colour of the theme</button>}
                            {hard !== null && hard < 4.5 && <p role="status" className="warn small">Hard to read on this background: {hard.toFixed(1)} to 1, where 4.5 is wanted.</p>}
                            {flag('italic', 'Slanted')}{flag('bold', 'Bold')}
                            {own && <button type="button" className="quiet" onClick={() => change({ voices: { ...prefs.voices, [k]: VOICES_STD[k] } })}>{NAME[k]} as standard</button>}
                        </div>
                    </details>
                );
            })}
            <label className="check"><input type="checkbox" checked={prefs.marks} onChange={e => change({ marks: e.target.checked })} /> Show the asterisks round actions</label>
            <p className="muted small">Only how it looks here. The words of the story stay as they were written.</p>
        </section>
    );
}
