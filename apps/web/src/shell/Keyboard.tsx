// What Enter does here, and the keys chosen for this device (UX01-35). Every one of them also has a button in the app.
import { useState, type KeyboardEvent } from 'react';
import { KEYS, KEYS_STD, comboOf, labelOf, refused, type KeyId } from './keys.ts';
import type { Prefs } from './prefs.ts';

export function Keyboard({ prefs, change }: { prefs: Prefs; change: (p: Partial<Prefs>) => void }) {
    const [on, setOn] = useState<KeyId | null>(null), [said, setSaid] = useState<{ id: KeyId; ok: boolean; text: string } | null>(null);
    const set = (id: KeyId, v: string | null, text: string) => { change({ keys: { ...prefs.keys, [id]: v } }); setOn(null); setSaid({ id, ok: true, text }); };
    const press = (id: KeyId) => (e: KeyboardEvent) => {
        if (on !== id || e.nativeEvent.isComposing) return;
        if (e.key === 'Tab') { setOn(null); return; } // never a trap
        e.preventDefault(); e.stopPropagation();
        if (e.key === 'Escape') { setOn(null); return; }
        const combo = e.repeat ? null : comboOf(e.nativeEvent), why = combo && refused(combo, id, prefs.keys);
        if (combo) { if (why) setSaid({ id, ok: false, text: `${labelOf(combo)}: ${why}` }); else set(id, combo, `Now ${labelOf(combo)}.`); }
    };
    return (
        <section className="stack keyboard" aria-labelledby="keyboard">
            <h3 id="keyboard">Keyboard</h3>
            <label className="field">Enter<select value={prefs.enter} onChange={e => change({ enter: e.target.value as Prefs['enter'] })}><option value="auto">Sends, but not on a touch screen</option><option value="send">Sends</option><option value="line">Starts a new line</option></select></label>
            <p className="muted small">Shift and Enter always starts a new line, Control or Command and Enter always sends. On the full page Enter starts a new line.</p>
            {KEYS.map(k => {
                const now = prefs.keys[k.id], other = said?.id === k.id ? said : null;
                return (
                    <div key={k.id} role="group" aria-label={k.name} className="key"><span>{k.name}</span>
                        <button type="button" aria-label={on === k.id ? `Press the keys for ${k.name}` : `Keys for ${k.name}: ${now ? labelOf(now) : 'none'}. Change`} aria-pressed={on === k.id} onClick={() => { setSaid(null); setOn(on === k.id ? null : k.id); }} onKeyDown={press(k.id)} onBlur={() => { if (on === k.id) setOn(null); }}>{on === k.id ? 'Press the keys' : now ? labelOf(now) : 'None'}</button>
                        {now && <button type="button" className="quiet" aria-label={`No keys for ${k.name}`} onClick={() => set(k.id, null, 'No keys.')}>Clear</button>}
                        {!now && KEYS_STD[k.id] && !refused(KEYS_STD[k.id]!, k.id, prefs.keys) && <button type="button" className="quiet" onClick={() => set(k.id, KEYS_STD[k.id], `Now ${labelOf(KEYS_STD[k.id]!)}.`)}>Use {labelOf(KEYS_STD[k.id]!)}</button>}
                        <p role="status" className={other?.ok === false ? 'warn small' : 'muted small'}>{on === k.id && !other ? 'Escape leaves it as it was.' : other?.text ?? ''}</p></div>
                );
            })}
            <p className="muted small">A single key works only while you are not writing. The browser’s own keys, such as its Find, stay the browser’s.</p>
        </section>
    );
}
