// The story workspace (UX03, UX09.10): rail, status, story and composer, and one panel for everything else. Beside the
// story when there is room, over it when there is not. The story and the box are the same elements at every size.
import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import type { StoryClient, StoryState } from '../protocol/story.ts';
import { readAround } from '../protocol/api.ts';
import { Composer } from '../story/Composer.tsx';
import { Transcript } from '../story/Transcript.tsx';
import { Here } from '../story/Here.tsx';
import { Thing, Things } from '../present/Things.tsx';
import { Character, isPart, type Part } from '../present/Character.tsx';
import { Inventory } from '../present/Inventory.tsx';
import { Relations } from '../present/Relations.tsx';
import { Journal } from '../present/Journal.tsx';
import { MapPage } from '../present/Map.tsx';
import { WorldPage } from '../present/World.tsx';
import { Phone } from '../present/Phone.tsx';
import { ModulesPanel, StoryTime, WorldPanel } from '../story/tools.tsx';
import { Branches } from '../story/Branches.tsx';
import { LineOptions } from '../story/LineOptions.tsx';
import { Waiting } from '../story/Waiting.tsx';
import { Icon } from './icons.tsx';
import { PLACES, TO_COME, isPanel, nameOf, type PanelId } from './places.ts';
import { DEFAULTS, SIZES, THEMES, THEME_NAMES, usePrefs, type Prefs, type StripPart } from './prefs.ts';
import { Strip } from './Strip.tsx';

/** At this width and above a panel sits beside the story (app.css uses the same). */
const WIDE = '(min-width: 1000px)';
const useMedia = (q: string) => useSyncExternalStore(f => { const m = matchMedia(q); m.addEventListener('change', f); return () => m.removeEventListener('change', f); }, () => matchMedia(q).matches);
type Open = { panel: PanelId; /** A thing, a line or a person. */ thing: string | null; /** The part of a person's page. */ part: Part; /** How many steps back lead to the story. */ depth: number; /** The panel Back leads to; null: this one, or the story. */ before: PanelId | null };
const openNow = (): Open | null => { const h = history.state as { [K in keyof Open]?: unknown } | null; return h && isPanel(h.panel) ? { panel: h.panel, thing: typeof h.thing === 'string' ? h.thing : null, part: isPart(h.part) ? h.part : 'overview', depth: typeof h.depth === 'number' && h.depth >= 1 ? h.depth : 1, before: isPanel(h.before) ? h.before : null } : null; };

/** The open panel lives in the browser's history, so Back closes it first and a reload brings it back. */
function usePanel() {
    const [now, setNow] = useState(openNow), panel = now?.panel ?? null;
    /** Done once the panel is closed, instead of going back to what opened it. */
    const after = useRef<(() => void) | null>(null);
    const from = useRef<HTMLElement | null>(null);
    useEffect(() => { const f = () => setNow(openNow()); addEventListener('popstate', f); return () => removeEventListener('popstate', f); }, []);
    const open = useCallback((id: PanelId, thing: string | null = null) => {
        const was = openNow();
        if (!was || id === 'line') from.current = document.activeElement as HTMLElement | null;
        history[was ? 'replaceState' : 'pushState']({ panel: id, thing, depth: was?.depth ?? 1, before: null }, '');
        setNow(openNow());
    }, []);
    /** One thing's or person's page, a step further in: Back leads to where it was opened, as it was. */
    const step = useCallback((panel: PanelId, thing: string | null) => { const was = openNow(); if (!was) return; history.pushState({ panel, thing, depth: was.depth + 1, before: was.panel }, ''); setNow(openNow()); }, []);
    /** Another person, or another part of their page, in place of this one. */
    const turn = useCallback((thing: string | null, part: Part) => { const was = openNow(); if (!was) return; history.replaceState({ ...was, thing, part }, ''); setNow(openNow()); }, []);
    const close = useCallback((then?: () => void) => { const was = openNow(); after.current = then ?? null; if (was) history.go(-was.depth); else setNow(null); }, []);
    const was = useRef(panel);
    useEffect(() => {
        if (was.current && !panel) { const then = after.current; after.current = null; if (then) then(); else if (from.current?.isConnected && from.current.offsetParent) from.current.focus(); else document.getElementById('turn')?.focus({ preventScroll: true }); }
        was.current = panel;
    }, [panel]);
    return { panel, thing: now?.thing ?? null, part: now?.part ?? 'overview', depth: now?.depth ?? 0, before: now?.before ?? null, open, step, turn, close };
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
            {[0, 1].map(i => <label key={i} className="field">{i ? 'Third' : 'Second'} button at the bottom<select value={prefs.pins[i]} onChange={e => { const id = e.target.value as PanelId, was = prefs.pins; change({ pins: id === was[1 - i] ? [was[1]!, was[0]!] : i ? [was[0]!, id] : [id, was[1]!] }); }}>{PLACES.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>)}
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

/** How many matters touch the character's plans and have not been looked at: each once, however often it is said. Asked only while it may be marked. */
function useAlerts(s: StoryState, on: boolean, again: number): number {
    const [n, set] = useState(0), story = s.story?.id, quiet = s.status !== 'live';
    useEffect(() => { if (!on || !story) { set(0); return; } if (quiet) return; let here = true; readAround(story).then(v => { if (here) set(v.alerts.length); }, () => undefined); return () => { here = false; }; }, [on, story, quiet, s.head, again]);
    return n;
}

export function Workspace({ client, account, name, onHome, onSignOut }: { client: StoryClient; account: string; name: string; onHome: () => void; onSignOut: () => void }) {
    const s = useSyncExternalStore(client.subscribe, client.get);
    const [prefs, change] = usePrefs(account);
    const { panel, thing, part, depth, before, open, step, turn, close } = usePanel();
    const options = useCallback((id: string) => open('line', id), [open]);
    const wide = useMedia(WIDE), [typing, setTyping] = useState(false), [returning, setReturning] = useState<{ note: string | null } | null>(null);
    const [looks, setLooks] = useState(0), alerts = useAlerts(s, prefs.news.all && prefs.news.world, looks), looked = useCallback(() => setLooks(n => n + 1), []);
    const over = !!panel && !wide, aside = useRef<HTMLDivElement>(null);
    const blocked = s.status !== 'live' || !!s.pending || !!s.sent;

    useEffect(() => { if (panel) ((thing && panel !== 'line' ? aside.current?.querySelector<HTMLElement>('#thing, #person, #thread, #tie, #note, #place, #matter') : null) ?? aside.current?.querySelector<HTMLElement>('h2'))?.focus(); }, [panel, panel === 'line' && thing]);
    // Back from a thing or a person: to the button they were opened from, or the top when it is gone.
    const last = useRef<Array<{ id: string; region: string | null; depth: number }>>([]);
    const into = (to: PanelId, id: string | null) => { last.current = [...last.current.filter(l => l.depth < depth), { id: id ?? '', region: (document.activeElement as HTMLElement | null)?.dataset['region'] ?? null, depth }]; step(to, id); };
    const choose = (id: string) => into(panel === 'character' ? 'inventory' : panel!, id);
    useEffect(() => {
        const l = last.current.find(x => x.depth === depth);
        if (!l || !panel) return;
        last.current = last.current.filter(x => x.depth < depth);
        // A picture's marks are there once it has been measured, a list once it has been read. That can take a while on a
        // slow line: the heading has the focus meanwhile. (Pages take it for their heading before they are painted, so never after this.)
        const top = () => aside.current?.querySelector<HTMLElement>('h2'), since = performance.now(); let waited = false, f = requestAnimationFrame(function look() {
            // They have put it somewhere themselves by now: it stays there. (A heading is where a page puts it when it opens.)
            const now = document.activeElement; if (now && aside.current?.contains(now) && !/^H\d$/.test(now.tagName)) return;
            const all = [...aside.current?.querySelectorAll<HTMLElement>(`[data-thing="${CSS.escape(l.id)}"]`) ?? []];
            const ms = performance.now() - since; if (!all.length && !waited && ms > 1000) { waited = true; if (!now || now === document.body) top()?.focus(); }
            if (!all.length && ms < 15_000) { f = requestAnimationFrame(look); return; }
            (all.find(e => (e.dataset['region'] ?? null) === l.region) ?? all.at(-1) ?? (waited ? null : top()))?.focus();
        });
        return () => cancelAnimationFrame(f);
    }, [thing, panel, depth]);
    useEffect(() => {
        const f = (e: globalThis.KeyboardEvent) => { if (e.key === 'Escape' && !e.isComposing && !e.defaultPrevented && panel) { if (before) history.back(); else close(); } };
        addEventListener('keydown', f);
        return () => removeEventListener('keydown', f);
    }, [panel, before, close]);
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
    const showLine = (line: string) => { if (over) close(() => void client.goTo(line)); else void client.goTo(line); };
    /** From the journal the way back stands over the story, for the panel had to go. */
    const showEntry = (line: string) => { if (over) setReturning({ note: thing }); showLine(line); };
    const goBack = () => { const r = returning; setReturning(null); open('journal'); if (r?.note) step('journal', r.note); };
    /** Words for the box, after what is there already. */
    const ask = (words: string) => { const text = s.draft.trim() ? `${s.draft.trimEnd()}\n\n${words}` : words; client.setDraft(text, text.length, text.length); if (over) close(box); else box(); };
    const page = (to: string) => <Thing key={thing} s={s} client={client} id={thing!} blocked={blocked} back={() => history.back()} to={to} notice={over} source={showLine} inspect={choose} ask={ask} />;
    const go = (id: PanelId) => (panel === id ? close() : open(id));
    // The character's phone marks the app only as far as the player lets it; what is on the phone is there either way.
    const phone = s.scene?.phone, ringing = prefs.news.all && prefs.news.calls ? phone?.ringing ?? null : null, unread = prefs.news.all && prefs.news.messages ? phone?.unread ?? 0 : 0, waiting = prefs.news.all && prefs.news.pages ? s.scene?.waiting ?? 0 : 0;
    const news = (id: PanelId) => (id === 'world' || (id === 'more' && !(unread + waiting > 0 || ringing) && !prefs.pins.includes('world'))) && alerts > 0 ? <span className="news">{alerts}<span className="sr-only"> {alerts === 1 ? 'piece of news touches your plans' : 'pieces of news touch your plans'}</span></span> : (id === 'phone' || (id === 'more' && !prefs.pins.includes('phone'))) && (unread + waiting > 0 || ringing) && <span className="news">{unread + waiting || '!'}<span className="sr-only">{[unread > 0 && `${unread} unread`, waiting > 0 && `${waiting} waiting on your pages`, ringing && `${ringing} is calling`].filter(Boolean).join(', ')}</span></span>;
    const link = (id: PanelId, icon: ReactNode) => <button key={id} type="button" className="go" aria-pressed={panel === id} onClick={() => go(id)}>{icon}<span>{nameOf(id)}</span>{news(id)}</button>;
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
                <Strip s={s} names={wide ? 3 : 1} order={prefs.strip} ringing={ringing} open={id => (panel === id ? close() : open(id))} inert={over} />
                <div className="split">
                    <main className="story" inert={over}>
                        {returning && !panel && <div className="back-bar"><button type="button" onClick={goBack}><Icon name="before" />Back to Journal</button><button type="button" className="icon" aria-label="Stay in the story" onClick={() => { setReturning(null); box(); }}><Icon name="close" /></button></div>}
                        <Transcript s={s} client={client} options={options} />
                        <p className="status" role="status">{status}</p>
                        <Composer s={s} client={client} onFocus={setTyping} />
                    </main>
                    {panel && (
                        <div className="panel" ref={aside} role={over ? 'dialog' : 'complementary'} aria-labelledby="panel-name">
                            <div className="panel-head"><h2 id="panel-name" tabIndex={-1}>{nameOf(panel)}</h2><button type="button" className="icon" aria-label={`Close ${nameOf(panel)}`} onClick={() => close()}><Icon name="close" /></button></div>
                            <div className="panel-body">
                                {panel === 'scene' && s.scene && thing && page('the scene')}
                                {panel === 'inventory' && s.scene && thing && page(before === 'character' ? 'Character' : before === 'relations' ? 'Relationships' : 'your things')}
                                {panel === 'inventory' && s.scene && !thing && <Inventory key={s.branch} s={s} client={client} account={account} inspect={choose} />}
                                {panel === 'character' && s.scene && <Character s={s} client={client} id={thing ?? s.scene.you.id} part={part} turn={(id, x) => turn(id === s.scene!.you.id ? null : id, x)} item={choose} all={() => into('inventory', null)} tie={id => into('relations', id)} source={showLine} />}
                                {(panel === 'inventory' || panel === 'character') && !s.scene && <p className="muted">{s.status === 'loading' ? 'One moment' : 'The story has not said who you play.'}</p>}
                                {panel === 'phone' && s.story && <Phone key={s.branch} s={s} client={client} account={account} to={thing} fromPhone={before !== 'relations'} notice={over} news={prefs.news} quiet={n => change({ news: n })} open={key => into('phone', key)} back={() => history.back()} source={showLine} ask={ask} modules={() => open('modules')} />}
                                {panel === 'relations' && s.story && <Relations key={s.branch} s={s} client={client} account={account} to={thing} notice={over} open={key => into('relations', key)} back={() => history.back()} character={id => into('character', id)} phone={key => into('phone', key)} item={id => into('inventory', id)} source={showLine} ask={ask} />}
                                {panel === 'journal' && s.story && <Journal key={s.branch} s={s} client={client} account={account} to={thing} notice={over} open={id => into('journal', id)} turn={id => turn(id, 'overview')} back={() => history.back()} go={into} reviews={() => open('reviews')} source={showEntry} />}
                                {panel === 'scene' && s.scene && !thing && <><Here scene={s.scene} person={id => into('character', id)} /><StoryTime world={s.world} scene={s.scene} client={client} disabled={blocked} /><Things s={s} client={client} account={account} inspect={choose} /></>}
                                {panel === 'scene' && !s.scene && <>{s.world.entities.length || s.world.minute !== null ? <WorldPanel world={s.world} client={client} disabled={blocked} /> : <p className="muted">Nothing is known here yet.</p>}</>}
                                {panel === 'map' && s.story && <MapPage key={s.branch} s={s} client={client} account={account} wide={wide} to={thing} notice={over} open={id => into('map', id)} turn={id => turn(id, 'overview')} back={() => history.back()} person={id => into('character', id)} ask={ask} />}
                                {panel === 'world' && s.story && <WorldPage key={s.branch} s={s} client={client} account={account} to={thing} notice={over} open={id => into('world', id)} back={() => history.back()} go={into} ask={ask} source={showLine} looked={looked} news={prefs.news} quiet={n => change({ news: n })} />}
                                {panel === 'line' && thing && <LineOptions s={s} client={client} id={thing} blocked={blocked} notice={over} close={() => close()} note={id => step('journal', `new:${id}`)} write={() => close(box)} />}
                                {panel === 'branches' && s.story && <Branches s={s} client={client} blocked={blocked} notice={over} />}
                                {panel === 'reviews' && s.story && <Waiting story={s.story.id} count={s.reviews} head={s.head} />}
                                {panel === 'link' && <Connection s={s} client={client} />}
                                {panel === 'modules' && <ModulesPanel modules={s.modules} client={client} disabled={blocked} open />}
                                {panel === 'reading' && <Reading prefs={prefs} change={change} />}
                                {panel === 'more' && <>
                                    {PLACES.map(p => <button key={p.id} type="button" className="go" onClick={() => open(p.id)}><Icon name={p.icon} /><span>{p.name}</span>{(p.id === 'phone' || p.id === 'world') && news(p.id)}</button>)}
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
                    {prefs.pins.map(id => link(id, <Icon name={PLACES.find(p => p.id === id)!.icon} />))}
                    {link('more', <Icon name="more" />)}
                </nav>
            </div>
            <p className="sr-only" aria-live="polite" data-testid="announce">{s.stopped ? 'The reply was stopped. What was written can be kept.' : s.saved ? 'The reply is finished and saved.' : ringing ? `${ringing} is calling.` : ''}</p>
        </div>
    );
}
