// How this device shows the app, for one account (the account's own settings come with P10.4, gap U13).
import { useCallback, useState } from 'react';
import { KEYS_STD, readKeys, type Keys } from './keys.ts';
import { PLACES, type PanelId } from './places.ts';

export const THEMES = ['Graphite', 'AMOLED', 'Light', 'Contrast', 'WarmPaper', 'Monochrome'] as const;
export const THEME_NAMES: Record<Prefs['theme'], string> = { system: 'Follow the device', Graphite: 'Graphite', AMOLED: 'Black (AMOLED)', Light: 'Light', Contrast: 'High contrast', WarmPaper: 'Warm paper', Monochrome: 'Monochrome' };
/** The status strip's movable parts, in the player's order. */
export const STRIP = ['time', 'place', 'people'] as const;
export type StripPart = (typeof STRIP)[number];
export type Prefs = Readonly<{ /** What Enter does where one writes; `auto`: it sends, but not on a touch screen. */ enter: 'auto' | 'send' | 'line'; keys: Keys; theme: 'system' | (typeof THEMES)[number]; size: number; leading: number; hideNav: boolean; left: boolean; mini: boolean; strip: readonly StripPart[]; /** The two between Story and More at the bottom. */ pins: readonly PanelId[]; /** What may mark the app from the character's phone and world: `all` off quiets everything, whatever the others say. */ news: Readonly<{ all: boolean; messages: boolean; calls: boolean; pages: boolean; /** News that touches their plans. */ world: boolean }> }>;
export const DEFAULTS: Prefs = { enter: 'auto', keys: KEYS_STD, theme: 'system', size: 0, leading: 1.55, hideNav: false, left: false, mini: false, strip: ['time', 'place', 'people'], pins: ['character', 'scene'], news: { all: true, messages: true, calls: true, pages: true, world: true } };
export const SIZES = [0, 16, 18, 20, 22, 26, 32];
const keyOf = (account: string) => `cn2.10:prefs:${account}`;

export function readPrefs(account: string): Prefs {
    let raw: Partial<Record<keyof Prefs, unknown>> = {};
    try { raw = JSON.parse(localStorage.getItem(keyOf(account)) ?? '{}') ?? {}; } catch { /* the defaults */ }
    const news = (typeof raw.news === 'object' && raw.news ? raw.news : {}) as Record<string, unknown>;
    const flag = (k: 'hideNav' | 'left' | 'mini') => raw[k] === true;
    return {
        enter: raw.enter === 'send' || raw.enter === 'line' ? raw.enter : 'auto', keys: readKeys(raw.keys),
        theme: (THEMES as readonly unknown[]).includes(raw.theme) ? raw.theme as Prefs['theme'] : 'system',
        size: SIZES.includes(raw.size as number) ? raw.size as number : 0,
        leading: typeof raw.leading === 'number' && raw.leading >= 1.3 && raw.leading <= 2 ? raw.leading : DEFAULTS.leading,
        hideNav: flag('hideNav'), left: flag('left'), mini: flag('mini'),
        strip: Array.isArray(raw.strip) && raw.strip.length === STRIP.length && STRIP.every(x => (raw.strip as unknown[]).includes(x)) ? raw.strip as StripPart[] : DEFAULTS.strip,
        pins: Array.isArray(raw.pins) && raw.pins.length === 2 && raw.pins[0] !== raw.pins[1] && raw.pins.every(x => PLACES.some(p => p.id === x)) ? raw.pins as PanelId[] : DEFAULTS.pins,
        news: { all: news['all'] !== false, messages: news['messages'] !== false, calls: news['calls'] !== false, pages: news['pages'] !== false, world: news['world'] !== false },
    };
}
/** Enter sends where there is a keyboard and a pointer, unless this device was told otherwise; on a touch screen it starts a new line, and Send sends. */
export const enterSends = () => { const e = document.documentElement.dataset['enter']; return e === 'send' || (e !== 'line' && !matchMedia('(pointer: coarse)').matches); };
export function applyPrefs(p: Prefs): void {
    const root = document.documentElement;
    root.dataset['enter'] = p.enter;
    if (p.theme === 'system') delete root.dataset['theme']; else root.dataset['theme'] = p.theme;
    if (p.size) root.style.setProperty('--prose-size', `${p.size / 16}rem`); else root.style.removeProperty('--prose-size');
    root.style.setProperty('--prose-leading', String(p.leading));
}
export function usePrefs(account: string) {
    const [prefs, set] = useState(() => { const p = readPrefs(account); applyPrefs(p); return p; });
    const change = useCallback((patch: Partial<Prefs>) => set(old => {
        const next = { ...old, ...patch };
        applyPrefs(next);
        try { localStorage.setItem(keyOf(account), JSON.stringify(next)); } catch { /* it still applies until the page is closed */ }
        return next;
    }), [account]);
    return [prefs, change] as const;
}
