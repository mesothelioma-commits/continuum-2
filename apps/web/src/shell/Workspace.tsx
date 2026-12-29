// The story workspace (UX03, UX09.10): rail, status, story and composer, and one panel for everything else. Beside the
// story when there is room, over it when there is not. The story and the box are the same elements at every size.
import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import type { StoryClient } from '../protocol/story.ts';
import { Composer } from '../story/Composer.tsx';
import { Transcript } from '../story/Transcript.tsx';
import { ModulesPanel, WorldPanel, clock } from '../story/tools.tsx';
import { Icon } from './icons.tsx';
import { PINS, PLACES, TO_COME, isPanel, nameOf, type PanelId } from './places.ts';
import { DEFAULTS, SIZES, THEMES, THEME_NAMES, usePrefs, type Prefs } from './prefs.ts';

/** At this width and above a panel sits beside the story (app.css uses the same). */
const WIDE = '(min-width: 1000px)';
const useMedia = (q: string) => useSyncExternalStore(f => { const m = matchMedia(q); m.addEventListener('change', f); return () => m.removeEventListener('change', f); }, () => matchMedia(q).matches);
const panelNow = () => { const p = (history.state as { panel?: unknown } | null)?.panel; return isPanel(p) ? p : null; };

/** The open panel lives in the browser's history, so Back closes it first and a reload brings it back. */
function usePanel() {
    const [panel, setPanel] = useState<PanelId | null>(panelNow);
    const from = useRef<HTMLElement | null>(null);
    useEffect(() => { const f = () => setPanel(panelNow()); addEventListener('popstate', f); return () => removeEventListener('popstate', f); }, []);
    const open = useCallback((id: PanelId) => {
        if (!panelNow()) from.current = document.activeElement as HTMLElement | null;
        history[panelNow() ? 'replaceState' : 'pushState']({ panel: id }, '');
        setPanel(id);
    }, []);
    const close = useCallback(() => { if (panelNow()) history.back(); else setPanel(null); }, []);
    const was = useRef(panel);
    useEffect(() => {
        if (was.current && !panel) { if (from.current?.isConnected && from.current.offsetParent) from.current.focus(); else document.getElementById('turn')?.focus({ preventScroll: true }); }
        was.current = panel;
    }, [panel]);
    return { panel, open, close };
}

function Reading({ prefs, change }: { prefs: Prefs; change: (p: Partial<Prefs>) => void }) {
    return (
        <div className="stack">
            <p className="muted small">For this device.</p>
            <label className="field">Colours<select value={prefs.theme} onChange={e => change({ theme: e.target.value as Prefs['theme'] })}>{(['system', ...THEMES] as const).map(t => <option key={t} value={t}>{THEME_NAMES[t]}</option>)}</select></label>
            <label className="field">Text size<select value={prefs.size} onChange={e => change({ size: Number(e.target.value) })}>{SIZES.map(z => <option key={z} value={z}>{z ? `${z} px` : 'Fits the screen'}</option>)}</select></label>
            <label className="field">Line spacing<select value={prefs.leading} onChange={e => change({ leading: Number(e.target.value) })}>{[1.35, 1.55, 1.75, 2].map((z, i) => <option key={z} value={z}>{['Tight', 'Standard', 'Open', 'Wide'][i]}</option>)}</select></label>
            <p className="sample prose">The lamp hums. <span className="quote">“Stay a while,”</span> says Robin. <span className="action">Robin moves the chair closer.</span></p>
            <label className="check"><input type="checkbox" checked={prefs.hideNav} onChange={e => change({ hideNav: e.target.checked })} /> Hide the bottom bar while writing</label>
            <label className="check"><input type="checkbox" checked={prefs.left} onChange={e => change({ left: e.target.checked })} /> Send button on the left</label>
            <button type="button" className="quiet" onClick={() => change({ ...DEFAULTS, mini: prefs.mini })}>Back to the standard look</button>
        </div>
    );
}

export function Workspace({ client, account, name, onHome, onSignOut }: { client: StoryClient; account: string; name: string; onHome: () => void; onSignOut: () => void }) {
    const s = useSyncExternalStore(client.subscribe, client.get);
    const [prefs, change] = usePrefs(account);
    const { panel, open, close } = usePanel();
    const wide = useMedia(WIDE), [typing, setTyping] = useState(false);
    const over = !!panel && !wide, aside = useRef<HTMLDivElement>(null);
    const blocked = s.status !== 'live' || !!s.pending || !!s.sent;

    useEffect(() => { if (panel) aside.current?.querySelector<HTMLElement>('h2')?.focus(); }, [panel]);
    useEffect(() => {
        const f = (e: globalThis.KeyboardEvent) => { if (e.key === 'Escape' && !e.isComposing && !e.defaultPrevented && panel) close(); };
        addEventListener('keydown', f);
        return () => removeEventListener('keydown', f);
    }, [panel, close]);
    // The room there is, with the on-screen keyboard and the browser's bars taken off once.
    useEffect(() => {
        const v = window.visualViewport;
        if (!v) return;
        const f = () => { if (v.scale === 1) document.documentElement.style.setProperty('--app-h', `${v.height}px`); };
        f(); v.addEventListener('resize', f);
        return () => { v.removeEventListener('resize', f); document.documentElement.style.removeProperty('--app-h'); };
    }, []);

    if (s.status === 'missing') return <main className="page"><h1>Story not found</h1><p>It does not exist, or it is not shared with you.</p><button type="button" className="primary" onClick={onHome}>Back to your stories</button></main>;
    const go = (id: PanelId) => (panel === id ? close() : open(id));
    const link = (id: PanelId, icon: ReactNode) => <button key={id} type="button" className="go" aria-pressed={panel === id} onClick={() => go(id)}>{icon}<span>{nameOf(id)}</span></button>;
    const status = s.status === 'offline' ? 'Offline. Your draft is kept on this device; sending is paused.' : s.status === 'loading' ? 'Loading the story…' : '';
    const linkWord = s.status === 'live' ? 'Connected' : s.status === 'loading' ? 'Connecting' : 'Offline';

    return (
        <div className={['app', prefs.mini && 'mini', prefs.left && 'left', typing && 'typing', prefs.hideNav && 'hide-nav'].filter(Boolean).join(' ')}>
            <nav className="rail" aria-label="Story and tools" inert={over}>
                <button type="button" className="go logo" onClick={onHome}><Icon name="logo" /><span>Continuum</span></button>
                <button type="button" className="go" onClick={onHome}><Icon name="home" /><span>Home</span></button>
                <button type="button" className="go" aria-current="page" onClick={() => { if (panel) close(); }}><Icon name="story" /><span>Story</span></button>
                {PLACES.map(p => link(p.id, <Icon name={p.icon} />))}
                <span className="fill" />
                <button type="button" className="go" onClick={onSignOut}><Icon name="lock" /><span>Sign out {name}</span></button>
                <button type="button" className="go" aria-pressed={prefs.mini} onClick={() => change({ mini: !prefs.mini })}><Icon name="rail" /><span>Narrow menu</span></button>
            </nav>
            <div className="work">
                <header className="strip" inert={over}>
                    {s.world.minute !== null && <span className="chip"><Icon name="clock" /><span className="sr-only">Story time: </span><span data-testid="strip-clock">{clock(s.world.minute)}</span></span>}
                    <span className="fill" />
                    <span className={`chip ${s.status === 'live' ? 'good' : 'warn'}`} data-testid="strip-link"><Icon name="link" />{linkWord}</span>
                </header>
                <div className="split">
                    <main className="story" inert={over}>
                        <Transcript s={s} />
                        <p className="status" role="status">{status}</p>
                        <Composer s={s} client={client} onFocus={setTyping} />
                    </main>
                    {panel && (
                        <div className="panel" ref={aside} role={over ? 'dialog' : 'complementary'} aria-labelledby="panel-name">
                            <div className="panel-head"><h2 id="panel-name" tabIndex={-1}>{nameOf(panel)}</h2><button type="button" className="icon" aria-label={`Close ${nameOf(panel)}`} onClick={close}><Icon name="close" /></button></div>
                            <div className="panel-body">
                                {panel === 'scene' && (s.world.entities.length || s.world.minute !== null ? <WorldPanel world={s.world} client={client} disabled={blocked} /> : <p className="muted">Nothing is known here yet.</p>)}
                                {panel === 'modules' && <ModulesPanel modules={s.modules} client={client} disabled={blocked} open />}
                                {panel === 'reading' && <Reading prefs={prefs} change={change} />}
                                {panel === 'more' && <>
                                    {PLACES.map(p => <button key={p.id} type="button" className="go" onClick={() => open(p.id)}><Icon name={p.icon} /><span>{p.name}</span></button>)}
                                    <button type="button" className="go" onClick={onHome}><Icon name="home" /><span>Home</span></button>
                                    <button type="button" className="go" onClick={onSignOut}><Icon name="lock" /><span>Sign out {name}</span></button>
                                    <p className="muted small">Still being built: {TO_COME.join(', ')}.</p>
                                </>}
                            </div>
                        </div>
                    )}
                </div>
                <nav className="bottom" aria-label="Story">
                    <button type="button" className="go" aria-current={panel ? undefined : 'page'} onClick={() => { if (panel) close(); }}><Icon name="story" /><span>Story</span></button>
                    {PINS.map(id => link(id, <Icon name={PLACES.find(p => p.id === id)!.icon} />))}
                    {link('more', <Icon name="more" />)}
                </nav>
            </div>
            <p className="sr-only" aria-live="polite" data-testid="announce">{s.saved ? 'The reply is finished and saved.' : ''}</p>
        </div>
    );
}
