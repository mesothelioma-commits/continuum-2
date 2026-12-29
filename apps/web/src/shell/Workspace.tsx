// The story workspace (UX03, UX09.10): rail, status, story and composer, and one panel for everything else. Beside the
// story when there is room, over it when there is not. The story and the box are the same elements at every size.
import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import type { StoryClient, StoryState } from '../protocol/story.ts';
import { Composer } from '../story/Composer.tsx';
import { Transcript } from '../story/Transcript.tsx';
import { Here } from '../story/Here.tsx';
import { Thing, Things } from '../present/Things.tsx';
import { ModulesPanel, StoryTime, WorldPanel } from '../story/tools.tsx';
import { Branches } from '../story/Branches.tsx';
import { LineOptions } from '../story/LineOptions.tsx';
import { Waiting } from '../story/Waiting.tsx';
import { Icon } from './icons.tsx';
import { PINS, PLACES, TO_COME, isPanel, nameOf, type PanelId } from './places.ts';
import { DEFAULTS, SIZES, THEMES, THEME_NAMES, usePrefs, type Prefs, type StripPart } from './prefs.ts';
import { Strip } from './Strip.tsx';

/** At this width and above a panel sits beside the story (app.css uses the same). */
const WIDE = '(min-width: 1000px)';
const useMedia = (q: string) => useSyncExternalStore(f => { const m = matchMedia(q); m.addEventListener('change', f); return () => m.removeEventListener('change', f); }, () => matchMedia(q).matches);
type Open = { panel: PanelId; thing: string | null; /** How many steps back lead to the story. */ depth: number };
const openNow = (): Open | null => { const h = history.state as { panel?: unknown; thing?: unknown; depth?: unknown } | null; return h && isPanel(h.panel) ? { panel: h.panel, thing: typeof h.thing === 'string' ? h.thing : null, depth: h.depth === 2 ? 2 : 1 } : null; };

/** The open panel lives in the browser's history, so Back closes it first and a reload brings it back. */
function usePanel() {
    const [now, setNow] = useState(openNow), panel = now?.panel ?? null, thing = now?.thing ?? null;
    /** Done once the panel is closed, instead of going back to what opened it. */
    const after = useRef<(() => void) | null>(null);
    const from = useRef<HTMLElement | null>(null);
    useEffect(() => { const f = () => setNow(openNow()); addEventListener('popstate', f); return () => removeEventListener('popstate', f); }, []);
    const open = useCallback((id: PanelId, thing: string | null = null) => {
        const was = openNow();
        if (!was || id === 'line') from.current = document.activeElement as HTMLElement | null;
        history[was ? 'replaceState' : 'pushState']({ panel: id, thing, depth: was?.depth ?? 1 }, '');
        setNow(openNow());
    }, []);
    /** One thing's page, a step further in: Back leads to where it was opened. */
    const inspect = useCallback((id: string) => { const was = openNow(); if (!was) return; history[was.depth === 2 ? 'replaceState' : 'pushState']({ panel: was.panel, thing: id, depth: 2 }, ''); setNow(openNow()); }, []);
    const close = useCallback((then?: () => void) => { const was = openNow(); after.current = then ?? null; if (was) history.go(-was.depth); else setNow(null); }, []);
    const was = useRef(panel);
    useEffect(() => {
        if (was.current && !panel) { const then = after.current; after.current = null; if (then) then(); else if (from.current?.isConnected && from.current.offsetParent) from.current.focus(); else document.getElementById('turn')?.focus({ preventScroll: true }); }
        was.current = panel;
    }, [panel]);
    return { panel, thing, open, inspect, close };
}

const PART: Record<StripPart, string> = { time: 'Time', place: 'Place', people: 'People' };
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
            <fieldset className="order"><legend>Order at the top of the story</legend>
                {prefs.strip.map((k, i) => <div key={k}><span>{PART[k]}</span>{i > 0 && <button type="button" className="quiet" onClick={() => { const next = [...prefs.strip]; next.splice(i, 1); next.splice(i - 1, 0, k); change({ strip: next }); }}>Move {PART[k]} forward</button>}</div>)}
            </fieldset>
            <button type="button" className="quiet" onClick={() => change({ ...DEFAULTS, mini: prefs.mini })}>Back to the standard look</button>
        </div>
    );
}

/** What the connection chip stands for. Providers and background work join it with the owner's screens (P10.4). */
function Connection({ s, client }: { s: StoryState; client: StoryClient }) {
    return (
        <div className="here">
            <ul>
                <li><strong>Server</strong><span>{s.status === 'live' ? 'Connected' : s.status === 'loading' ? 'Connecting' : 'No answer. It is tried again by itself.'}</span></li>
                <li><strong>Story</strong><span>{s.pending ? 'A reply is being written. It is saved when it is finished.' : s.sent ? 'Your turn is on its way.' : s.status === 'live' ? 'Everything on the page is saved.' : 'What is on the page is saved. There may be more.'}</span></li>
                <li><strong>Your draft</strong><span>{s.kept ? 'Kept on this device.' : 'Not kept: this device is full. Reloading would lose it.'}</span></li>
            </ul>
            <button type="button" onClick={client.reload}>Check again</button>
        </div>
    );
}

export function Workspace({ client, account, name, onHome, onSignOut }: { client: StoryClient; account: string; name: string; onHome: () => void; onSignOut: () => void }) {
    const s = useSyncExternalStore(client.subscribe, client.get);
    const [prefs, change] = usePrefs(account);
    const { panel, thing, open, inspect, close } = usePanel();
    const options = useCallback((id: string) => open('line', id), [open]);
    const wide = useMedia(WIDE), [typing, setTyping] = useState(false);
    const over = !!panel && !wide, aside = useRef<HTMLDivElement>(null);
    const blocked = s.status !== 'live' || !!s.pending || !!s.sent;

    useEffect(() => { if (panel) aside.current?.querySelector<HTMLElement>('h2')?.focus(); }, [panel, panel === 'line' && thing]);
    // Back from a thing: to the thing in the list or picture it was opened from, or the top when it is gone.
    const last = useRef<{ id: string; region: string | null } | null>(null);
    const choose = (id: string) => { last.current = { id, region: (document.activeElement as HTMLElement | null)?.dataset['region'] ?? null }; inspect(id); };
    useEffect(() => {
        const l = last.current;
        if (!l || thing || !panel) return;
        last.current = null;
        // A picture's marks are there once it has been measured.
        const f = requestAnimationFrame(() => {
            const all = [...aside.current?.querySelectorAll<HTMLElement>(`[data-thing="${CSS.escape(l.id)}"]`) ?? []];
            (all.find(e => (e.dataset['region'] ?? null) === l.region) ?? all.at(-1) ?? aside.current?.querySelector<HTMLElement>('h2'))?.focus();
        });
        return () => cancelAnimationFrame(f);
    }, [thing, panel]);
    useEffect(() => {
        const f = (e: globalThis.KeyboardEvent) => { if (e.key === 'Escape' && !e.isComposing && !e.defaultPrevented && panel) { if (thing && panel === 'scene') history.back(); else close(); } };
        addEventListener('keydown', f);
        return () => removeEventListener('keydown', f);
    }, [panel, thing, close]);
    // The room there is, with the on-screen keyboard and the browser's bars taken off once.
    useEffect(() => {
        const v = window.visualViewport;
        if (!v) return;
        const f = () => { if (v.scale === 1) document.documentElement.style.setProperty('--app-h', `${v.height}px`); };
        f(); v.addEventListener('resize', f);
        return () => { v.removeEventListener('resize', f); document.documentElement.style.removeProperty('--app-h'); };
    }, []);

    if (s.status === 'missing') return <main className="page"><h1>Story not found</h1><p>It does not exist, or it is not shared with you.</p><button type="button" className="primary" onClick={onHome}>Back to your stories</button></main>;
    const box = () => document.getElementById('turn')?.focus({ preventScroll: true });
    const go = (id: PanelId) => (panel === id ? close() : open(id));
    const link = (id: PanelId, icon: ReactNode) => <button key={id} type="button" className="go" aria-pressed={panel === id} onClick={() => go(id)}>{icon}<span>{nameOf(id)}</span></button>;
    const status = s.status === 'offline' ? 'Offline. Your draft is kept on this device; sending is paused.' : s.status === 'loading' ? 'Loading the story…' : '';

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
                <Strip s={s} names={wide ? 3 : 1} order={prefs.strip} open={id => (panel === id ? close() : open(id))} inert={over} />
                <div className="split">
                    <main className="story" inert={over}>
                        <Transcript s={s} client={client} options={options} />
                        <p className="status" role="status">{status}</p>
                        <Composer s={s} client={client} onFocus={setTyping} />
                    </main>
                    {panel && (
                        <div className="panel" ref={aside} role={over ? 'dialog' : 'complementary'} aria-labelledby="panel-name">
                            <div className="panel-head"><h2 id="panel-name" tabIndex={-1}>{nameOf(panel)}</h2><button type="button" className="icon" aria-label={`Close ${nameOf(panel)}`} onClick={() => close()}><Icon name="close" /></button></div>
                            <div className="panel-body">
                                {panel === 'scene' && s.scene && thing && <Thing key={thing} s={s} client={client} id={thing} blocked={blocked} back={() => history.back()} notice={over} source={line => { if (over) close(() => void client.goTo(line)); else void client.goTo(line); }} />}
                                {panel === 'scene' && s.scene && !thing && <><Here scene={s.scene} /><StoryTime world={s.world} scene={s.scene} client={client} disabled={blocked} /><Things s={s} client={client} account={account} inspect={choose} /></>}
                                {panel === 'scene' && !s.scene && <>{s.world.entities.length || s.world.minute !== null ? <WorldPanel world={s.world} client={client} disabled={blocked} /> : <p className="muted">Nothing is known here yet.</p>}</>}
                                {panel === 'line' && thing && <LineOptions s={s} client={client} id={thing} blocked={blocked} notice={over} close={() => close()} write={() => close(box)} />}
                                {panel === 'branches' && s.story && <Branches s={s} client={client} blocked={blocked} notice={over} />}
                                {panel === 'reviews' && s.story && <Waiting story={s.story.id} count={s.reviews} head={s.head} />}
                                {panel === 'link' && <Connection s={s} client={client} />}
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
            <p className="sr-only" aria-live="polite" data-testid="announce">{s.stopped ? 'The reply was stopped. What was written can be kept.' : s.saved ? 'The reply is finished and saved.' : ''}</p>
        </div>
    );
}
