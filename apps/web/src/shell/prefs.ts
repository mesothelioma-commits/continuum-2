// How the app looks and behaves for one account. What is chosen follows the account (gap U13), except what depends on
// the screen or keyboard at hand, which stays on the device. A copy on the device is drawn at once and also serves
// without a connection; a choice the server has not heard of yet is kept beside it and sent again later.
import { useCallback, useEffect, useRef, useState } from 'react';
import type { PreferencesPatch } from '@cn2/contracts';
import { readPreferences, savePreferences } from '../protocol/api.ts';
import { KEYS_STD, readKeys, type Keys } from './keys.ts';
import { PLACES, type PanelId } from './places.ts';
import { SAFE } from './safe.ts';
import { VOICES_STD, readVoices, varsOf, type Voices } from './voices.ts';

export const THEMES = ['Graphite', 'AMOLED', 'Light', 'Contrast', 'WarmPaper', 'Monochrome'] as const;
export const THEME_NAMES: Record<Prefs['theme'], string> = { system: 'Follow the device', Graphite: 'Graphite', AMOLED: 'Black (AMOLED)', Light: 'Light', Contrast: 'High contrast', WarmPaper: 'Warm paper', Monochrome: 'Monochrome' };
/** The status strip's movable parts, in the player's order. */
export const STRIP = ['time', 'place', 'people'] as const;
export type StripPart = (typeof STRIP)[number];
/** What Home is made of, in the standard order. */
export const HOME = ['resume', 'stories', 'new', 'restore', 'trash', 'backups'] as const;
export type HomePart = (typeof HOME)[number];
export type HomePrefs = Readonly<{ order: readonly HomePart[]; hidden: readonly HomePart[]; /** Opening the app opens the story played last. */ last: boolean }>;
export const HOME_STD: HomePrefs = { order: HOME, hidden: [], last: false };
export type Prefs = Readonly<{ home: HomePrefs; /** What Enter does where one writes; `auto`: it sends, but not on a touch screen. */ enter: 'auto' | 'send' | 'line'; keys: Keys; voices: Voices; /** The asterisks round an action are shown. */ marks: boolean; theme: 'system' | (typeof THEMES)[number]; size: number; leading: number; playerAbove: number; playerBelow: number; hideNav: boolean; left: boolean; mini: boolean; strip: readonly StripPart[]; /** The two between Story and More at the bottom. */ pins: readonly PanelId[]; /** What may mark the app from the character's phone and world: `all` off quiets everything, whatever the others say. */ news: Readonly<{ all: boolean; messages: boolean; calls: boolean; pages: boolean; /** News that touches their plans. */ world: boolean }> }>;
export const DEFAULTS: Prefs = { home: HOME_STD, enter: 'auto', keys: KEYS_STD, voices: VOICES_STD, marks: false, theme: 'system', size: 0, leading: 1.55, playerAbove: 48, playerBelow: 48, hideNav: false, left: false, mini: false, strip: ['time', 'place', 'people'], pins: ['character', 'scene'], news: { all: true, messages: true, calls: true, pages: true, world: true } };
export const PLAYER_GAPS = [16, 24, 32, 40, 48, 56, 64, 72, 80, 88, 96];
export const SIZES = [0, 16, 18, 20, 22, 26, 32];
/** These follow the account; the rest (theme, text size, what Enter does, where Send is, the bars) is this device's. */
const FOLLOWS = ['leading', 'strip', 'pins', 'news', 'keys', 'voices', 'marks', 'home'] as const satisfies ReadonlyArray<keyof Prefs>;
type Follows = Partial<Pick<Prefs, (typeof FOLLOWS)[number]>>;
const keyOf = (account: string) => `cn2.10:prefs:${account}`, unsentOf = (account: string) => `cn2.10:prefs-unsent:${account}`;
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const part = (p: Partial<Prefs>): Follows => Object.fromEntries(FOLLOWS.filter(k => k in p).map(k => [k, p[k]]));
/** For the server: null where it is the standard again. */
export const patchOf = (x: Follows): PreferencesPatch => Object.fromEntries(Object.entries(x).map(([k, v]) => [k, same(v, DEFAULTS[k as keyof Prefs]) ? null : v])) as PreferencesPatch;

const kept = (key: string): Record<string, unknown> => { try { const x: unknown = JSON.parse(localStorage.getItem(key) ?? '{}'); return typeof x === 'object' && x && !Array.isArray(x) ? x as Record<string, unknown> : {}; } catch { return {}; } };
const keep = (key: string, x: object | null) => { try { if (x) localStorage.setItem(key, JSON.stringify(x)); else localStorage.removeItem(key); return true; } catch { return false; } };
export const readPrefs = (account: string): Prefs => (SAFE ? DEFAULTS : checked(kept(keyOf(account))));
/** Parts not known here are left out; those it does not name come last, as they would for an older choice. */
function readHome(raw: unknown): HomePrefs {
    const x = (typeof raw === 'object' && raw ? raw : {}) as Record<string, unknown>, those = (v: unknown) => (Array.isArray(v) ? [...new Set(v)].filter((k): k is HomePart => (HOME as readonly unknown[]).includes(k)) : []), order = those(x['order']);
    return { order: [...order, ...HOME.filter(k => !order.includes(k))], hidden: those(x['hidden']), last: x['last'] === true };
}
/** Every choice checked again when read: anything odd is the standard, and the rest stays. */
export function checked(raw: Partial<Record<keyof Prefs, unknown>>): Prefs {
    const news = (typeof raw.news === 'object' && raw.news ? raw.news : {}) as Record<string, unknown>;
    const flag = (k: 'hideNav' | 'left' | 'mini') => raw[k] === true;
    return {
        enter: raw.enter === 'send' || raw.enter === 'line' ? raw.enter : 'auto', keys: readKeys(raw.keys), voices: readVoices(raw.voices), marks: raw.marks === true, home: readHome(raw.home),
        theme: (THEMES as readonly unknown[]).includes(raw.theme) ? raw.theme as Prefs['theme'] : 'system',
        size: SIZES.includes(raw.size as number) ? raw.size as number : 0,
        leading: typeof raw.leading === 'number' && raw.leading >= 1.3 && raw.leading <= 2 ? raw.leading : DEFAULTS.leading,
        playerAbove: PLAYER_GAPS.includes(raw.playerAbove as number) ? raw.playerAbove as number : DEFAULTS.playerAbove,
        playerBelow: PLAYER_GAPS.includes(raw.playerBelow as number) ? raw.playerBelow as number : DEFAULTS.playerBelow,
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
    // Avoid invalidating styles across the story when a panel-only choice changes.
    if (root.dataset['enter'] !== p.enter) root.dataset['enter'] = p.enter;
    const theme = p.theme === 'system' ? undefined : p.theme;
    if (root.dataset['theme'] !== theme) {
        if (theme === undefined) delete root.dataset['theme']; else root.dataset['theme'] = theme;
    }
    const bar = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
    if (bar && bar.dataset['theme'] !== p.theme) {
        bar.content = getComputedStyle(root).getPropertyValue('--surface').trim();
        bar.dataset['theme'] = p.theme;
    }
    const property = (key: string, value: string | null) => {
        if (root.style.getPropertyValue(key) === (value ?? '')) return;
        if (value === null) root.style.removeProperty(key); else root.style.setProperty(key, value);
    };
    property('--prose-size', p.size ? `${p.size / 16}rem` : null);
    property('--prose-leading', String(p.leading));
    property('--player-above', p.playerAbove === DEFAULTS.playerAbove ? null : `${p.playerAbove}px`);
    property('--player-below', p.playerBelow === DEFAULTS.playerBelow ? null : `${p.playerBelow}px`);
    root.toggleAttribute('data-marks', p.marks);
    for (const [k, v] of varsOf(p.voices)) property(k, v);
}
/** The account's choices as the server has them, over this device's own; what it has not heard of yet comes last. */
export const joined = (here: Prefs, chosen: Record<string, unknown>, unsent: Record<string, unknown>): Prefs => checked({ ...here, ...Object.fromEntries(FOLLOWS.map(k => [k, DEFAULTS[k]])), ...part(chosen as Partial<Prefs>), ...part(unsent as Partial<Prefs>) });
export function usePrefs(account: string) {
    const [sync, status] = useState<'idle' | 'saving' | 'waiting' | 'saved'>('idle');
    const [temporary, warn] = useState(false);
    const [prefs, set] = useState(() => { const p = readPrefs(account); applyPrefs(p); return p; }), now = useRef(prefs), on = useRef(true), sending = useRef(false), moves = useRef(0);
    const put = useCallback((next: Prefs) => { const was = now.current; now.current = next; applyPrefs(next); set(next);
        // In a safe start only what is changed there is kept: the rest is as it was before it.
        const written = keep(keyOf(account), SAFE ? { ...kept(keyOf(account)), ...Object.fromEntries(Object.entries(next).filter(([k, v]) => !same(v, was[k as keyof Prefs]))) } : next); warn(!written); }, [account]);
    const send = useCallback(async () => {
        if (sending.current) return;
        if (!Object.keys(kept(unsentOf(account))).length) return;
        sending.current = true;
        status('saving');
        try {
            for (let x = kept(unsentOf(account)); Object.keys(x).length; x = kept(unsentOf(account))) {
                const right = checked(x), own = Object.fromEntries(FOLLOWS.filter(k => k in x).map(k => [k, right[k]]));
                // Older tabs may have queued a theme. Retire it locally without sending an empty patch.
                if (Object.keys(own).length) { await savePreferences(patchOf(own)); moves.current++; }
                // What was changed again meanwhile is still to be sent.
                const left = Object.fromEntries(Object.entries(kept(unsentOf(account))).filter(([k, v]) => !same(v, x[k])));
                if (!keep(unsentOf(account), Object.keys(left).length ? left : null)) {
                    if (on.current) { warn(true); status('waiting'); }
                    return;
                }
                if (!on.current) return;
            }
            if (on.current) status('saved');
        } catch { if (on.current) status('waiting'); } finally { sending.current = false; }
    }, [account]);
    const read = useCallback(async () => {
        if (SAFE) return;
        try {
            let got, at;
            // An answer from before a choice made meanwhile is out of date.
            do { at = moves.current; got = await readPreferences(); if (!on.current) return; } while (at !== moves.current);
            // The first time, what this device had already becomes the account's.
            if (got.rev === 0) { const own = Object.fromEntries(FOLLOWS.filter(k => !same(now.current[k], DEFAULTS[k])).map(k => [k, now.current[k]])); if (Object.keys(own).length) keep(unsentOf(account), { ...own, ...kept(unsentOf(account)) }); }
            put(joined(now.current, got.chosen, kept(unsentOf(account))));
            await send();
        } catch { /* as this device has them */ }
    }, [account, put, send]);
    useEffect(() => {
        on.current = true; void read();
        const seen = () => { if (document.visibilityState === 'visible') void read(); }, other = (e: StorageEvent) => { if (e.key === keyOf(account)) { const p = readPrefs(account); now.current = p; applyPrefs(p); set(p); } };
        document.addEventListener('visibilitychange', seen); addEventListener('storage', other); addEventListener('online', seen);
        return () => { on.current = false; document.removeEventListener('visibilitychange', seen); removeEventListener('storage', other); removeEventListener('online', seen); };
    }, [account, read]);
    const change = useCallback((patch: Partial<Prefs>) => {
        moves.current++;
        const mine = part(patch), next = { ...now.current, ...patch };
        const queued = !Object.keys(mine).length || keep(unsentOf(account), { ...kept(unsentOf(account)), ...mine });
        put(next);
        if (!queued) { warn(true); status('idle'); return; }
        if (Object.keys(mine).length) void send();
    }, [account, put, send]);
    return [prefs, change, { sync, temporary, retry: send }] as const;
}
