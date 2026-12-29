// The keys one can choose on this device (UX01-35, Early-T34). Each starts one thing that also has a button. A single key
// works only while nothing is being written; what the browser keeps for itself, or needs, cannot be taken from it.
export const KEYS = [
    { id: 'find', name: 'Find or do', std: 'Mod+K' },
    { id: 'write', name: 'Go to the text box', std: null },
    { id: 'newest', name: 'Go to the newest line', std: null },
    { id: 'stop', name: 'Stop the reply', std: null },
] as const;
export type KeyId = (typeof KEYS)[number]['id'];
export type Keys = Readonly<Record<KeyId, string | null>>;
export const KEYS_STD = Object.fromEntries(KEYS.map(k => [k.id, k.std])) as Keys;

type Pressed = Pick<KeyboardEvent, 'key' | 'code' | 'ctrlKey' | 'metaKey' | 'altKey' | 'shiftKey'>;
/** `Mod` is Control, or Command on a Mac. Null while only Shift, Control and the like are held. */
export function comboOf(e: Pressed): string | null {
    if (['Control', 'Shift', 'Alt', 'Meta', 'AltGraph', 'Dead', 'Unidentified', 'Process', 'CapsLock', 'NumLock', 'ScrollLock', 'OS'].includes(e.key)) return null;
    const mod = e.ctrlKey || e.metaKey, letter = /^Key([A-Z])$/.exec(e.code)?.[1], one = [...e.key].length === 1;
    // With Control or Alt held another alphabet's letter, or a Mac's special character, stands for the key it is on.
    const key = e.key === ' ' ? 'Space' : one ? (letter && (mod || e.altKey) && !/^[a-z]$/i.test(e.key) ? letter : e.key.toUpperCase()) : e.key;
    const shift = e.shiftKey && (!one || key.toLowerCase() !== key.toUpperCase()); // ? is ?, however it is typed
    return [mod && 'Mod', e.altKey && 'Alt', shift && 'Shift', key].filter(Boolean).join('+');
}
export const isSingle = (combo: string) => !/^(Mod|Alt)\+/.test(combo);

const BROWSER = new Set([
    ...['A', 'C', 'D', 'E', 'F', 'G', 'H', 'J', 'L', 'M', 'N', 'O', 'P', 'Q', 'R', 'S', 'T', 'U', 'V', 'W', 'X', 'Y', 'Z', ...'0123456789', '+', '-', '=', '_', 'Tab', 'Enter', 'Backspace', 'Delete', 'Home', 'End', 'PageUp', 'PageDown', 'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Space', 'Insert', 'F4', 'F5'].map(k => `Mod+${k}`),
    ...['A', 'B', 'C', 'D', 'G', 'I', 'J', 'K', 'M', 'N', 'O', 'P', 'Q', 'R', 'S', 'T', 'V', 'W', 'Y', 'Z', 'Tab', 'Enter', 'Delete', 'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End'].map(k => `Mod+Shift+${k}`),
    ...['D', 'E', 'F', 'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'Enter', 'Tab', 'Space', 'F4', 'Backspace', 'Escape'].map(k => `Alt+${k}`),
]);
const ALONE = /^(Shift\+)?(Tab|Enter|Escape|Space|Backspace|Delete|Insert|Home|End|PageUp|PageDown|Arrow\w+|F\d+|ContextMenu)$/;
/** Why it cannot be used, in words; null when it can. */
export function refused(combo: string, id: KeyId, keys: Keys): string | null {
    if (/^Mod\+Alt\+/.test(combo)) return 'On many keyboards those keys type a character.';
    if (BROWSER.has(combo) || ALONE.test(combo)) return 'The browser, or writing, needs those keys.';
    const other = KEYS.find(k => k.id !== id && keys[k.id] === combo);
    return other ? `Those are the keys for “${other.name}”.` : null;
}
export function readKeys(raw: unknown): Keys {
    const from = (typeof raw === 'object' && raw ? raw : {}) as Record<string, unknown>, out = { ...KEYS_STD } as Record<KeyId, string | null>;
    for (const k of KEYS) { const v = from[k.id]; if (v === null) out[k.id] = null; }
    for (const k of KEYS) { const v = from[k.id]; if (typeof v === 'string' && v.length < 40 && !refused(v, k.id, out)) out[k.id] = v; }
    return out;
}
const mac = () => /Mac|iP(hone|ad|od)/.test(globalThis.navigator?.platform ?? '');
export const labelOf = (combo: string) => combo.replace('Mod', mac() ? 'Cmd' : 'Ctrl').replace('Arrow', '');

const editing = (t: EventTarget | null) => t instanceof HTMLElement && (t.isContentEditable || !!t.closest('input, textarea, select, [role=textbox], [role=combobox]'));
/** What a key press asks for, if anything. Everything else is left to the browser and to whatever has the focus. */
export function askedBy(e: KeyboardEvent, keys: Keys): KeyId | null {
    if (e.isComposing || e.keyCode === 229 || e.defaultPrevented) return null;
    const combo = comboOf(e);
    if (!combo || (isSingle(combo) && (editing(e.target) || document.querySelector('dialog[open]')))) return null;
    return KEYS.find(k => keys[k.id] === combo)?.id ?? null;
}
