import { InstanceTools } from '../Campaigns.tsx';
// The story workspace (UX03, UX09.10): rail, status, story and composer, and one panel for everything else. Beside the
// story when there is room, over it when there is not. The story and the box are the same elements at every size.
import { DeviceLog, useDeviceLog } from './device-log.ts';
import { memo, useCallback, useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import type { StoryClient, StoryState } from '../protocol/story.ts';
import { capabilities, listStories, readAround, readMap, readThings, readTies } from '../protocol/api.ts';
import { Composer } from '../story/Composer.tsx';
import { SourceStatus } from '../present/Source.tsx';
import { Transcript as TranscriptView } from '../story/Transcript.tsx';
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
import { Reviews } from '../story/Reviews.tsx';
import { Icon } from './icons.tsx';
import { PLACES, TO_COME, isPanel, nameOf, type PanelId } from './places.ts';
import { Voices as VoicesView } from './Voices.tsx';
import { DEFAULTS, PLAYER_GAPS, SIZES, THEMES, THEME_NAMES, usePrefs, type Prefs, type StripPart } from './prefs.ts';
import { Strip } from './Strip.tsx';
import { Shared } from '../story/Shared.tsx';
import { SafeBar } from './Fallback.tsx';
import { SAFE, startSafe } from './safe.ts';
import { Guide, StepHere, usePractice } from '../story/Guide.tsx';
import { Cards } from '../story/Cards.tsx';
import { Given, Teller } from '../story/Teller.tsx';
import { Keyboard as KeyboardView } from './Keyboard.tsx';
import { Palette, type Entry } from './Palette.tsx';
import { KEYS, askedBy, labelOf, type KeyId } from './keys.ts';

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
// Opening a desktop tool or saving a preference leaves the story props unchanged.
// The composer also reads the active Enter preference from the document on render.
const Transcript = memo(TranscriptView);
const Keyboard = memo(KeyboardView, (a, b) => a.change === b.change && a.prefs.keys === b.prefs.keys && a.prefs.enter === b.prefs.enter);
const Voices = memo(VoicesView, (a, b) => a.change === b.change && a.prefs.voices === b.prefs.voices && a.prefs.theme === b.prefs.theme && a.prefs.marks === b.prefs.marks);

function Reading({ prefs, change, saving }: { saving: ReturnType<typeof usePrefs>[2]; prefs: Prefs; change: (p: Partial<Prefs>) => void }) {
    return (
        <div className="stack">
            {saving.temporary && <p role="alert">This device could not keep every choice. Some settings may be lost when you leave.</p>}
            <div className="row small" style={{ minHeight: '2lh' }}>
                <span role="status">{saving.sync === 'idle' ? '' : saving.sync === 'saving' ? 'Saving reading settings…' : saving.sync === 'saved' ? 'Reading settings saved to your account.' : 'Waiting to save reading settings to your account.'}</span>
                {saving.sync === 'waiting' && <button type="button" onClick={() => void saving.retry()}>Retry saving</button>}
            </div>
            <p className="muted small">These follow you to your other devices. What is marked “this device” stays here.</p>
            <label className="field">Colours, this device<select value={prefs.theme} onChange={e => change({ theme: e.target.value as Prefs['theme'] })}>{(['system', ...THEMES] as const).map(t => <option key={t} value={t}>{THEME_NAMES[t]}</option>)}</select></label>
            <label className="field">Text size, this device<select value={prefs.size} onChange={e => change({ size: Number(e.target.value) })}>{SIZES.map(z => <option key={z} value={z}>{z ? `${z} px` : 'Fits the screen'}</option>)}</select></label>
            <label className="field">Line spacing<select value={prefs.leading} onChange={e => change({ leading: Number(e.target.value) })}>{[1.35, 1.55, 1.75, 2].map((z, i) => <option key={z} value={z}>{['Tight', 'Standard', 'Open', 'Wide'][i]}</option>)}</select></label>
            <p className="sample prose">The lamp hums. <span className="quote">“Stay a while,”</span> says Robin. <span className="action"><span className="mark">*</span>Robin moves the chair closer.<span className="mark">*</span></span></p>
            <h3>Player message spacing, this device</h3>
            {(['playerAbove', 'playerBelow'] as const).map(key => (
                <label key={key} className="field">{key === 'playerAbove' ? 'Space above' : 'Space below'}
                    <select value={prefs[key]} onChange={e => change({ [key]: Number(e.target.value) })}>
                        {PLAYER_GAPS.map(px => <option key={px} value={px}>{px} px{px === DEFAULTS[key] ? ' (default)' : ''}</option>)}
                    </select>
                </label>
            ))}
            <Voices prefs={prefs} change={change} />
            <label className="check"><input type="checkbox" checked={prefs.hideNav} onChange={e => change({ hideNav: e.target.checked })} /> Hide the bottom bar while writing, this device</label>
            <label className="check"><input type="checkbox" checked={prefs.left} onChange={e => change({ left: e.target.checked })} /> Send button on the left, this device</label>
            {[0, 1].map(i => <label key={i} className="field">{i ? 'Third' : 'Second'} button at the bottom<select value={prefs.pins[i]} onChange={e => { const id = e.target.value as PanelId, was = prefs.pins; change({ pins: id === was[1 - i] ? [was[1]!, was[0]!] : i ? [was[0]!, id] : [id, was[1]!] }); }}>{PLACES.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>)}
            <fieldset className="order"><legend>Order at the top of the story</legend>
                {prefs.strip.map((k, i) => <div key={k}><span>{PART[k]}</span>{i > 0 && <button type="button" className="quiet" onClick={() => { const next = [...prefs.strip]; next.splice(i, 1); next.splice(i - 1, 0, k); change({ strip: next }); }}>Move {PART[k]} forward</button>}</div>)}
            </fieldset>
            <Keyboard prefs={prefs} change={change} />
            <button type="button" className="quiet" onClick={() => change({ ...DEFAULTS, mini: prefs.mini, enter: prefs.enter, keys: prefs.keys, news: prefs.news })}>Back to the standard look</button>
        </div>
    );
}

const WRITERS = { api: 'An AI service writes them.', local: 'An AI on your own machines writes them.', mock: 'They come from a script, set up for trying things out. No AI writes them.', none: 'Nobody writes them yet: no AI connection is set up. An administrator can add one under Administration.' };
/** What the connection chip stands for, and who writes the replies: a script is never taken for an AI, nor an AI for a script. */
const RESULTS = {
    saved: 'Your turn and the reply were saved.',
    kept: 'Your turn and the unfinished reply were saved as written.',
    partial: 'An unfinished reply was returned. It was not saved in the story.',
    missing: 'The server has no record of this turn. Review your words before sending again.',
    returned: 'The turn was not saved. Your words were returned.',
    withheld: 'The reply was withheld for privacy. No turn was saved.',
    failed: 'The reply failed. Review your words before sending again.',
};
function Receipt({ s }: { s: StoryState }) {
    const message = s.sent?.unsure ? 'Waiting for confirmation. Do not resend this turn.' :
        s.pending ? 'A reply is being written. Neither line is saved yet.' :
        s.sent ? 'Waiting for the server to confirm this turn.' :
        s.receipt ? RESULTS[s.receipt.outcome] : 'No turn receipt on this visit.';
    return <details className="receipt">
        <summary>Turn receipt</summary>
        <p role="status">{message}</p>
        {!s.pending && !s.sent && s.receipt && <p className="muted small">Last update {new Date(s.receipt.at).toLocaleString()}</p>}
        {s.status !== 'live' && <p className="muted small">Offline. The server may have newer information.</p>}
        <p className="muted small">Checking the connection refreshes the story without sending a turn.</p>
    </details>;
}

function Connection({ s, client }: { s: StoryState; client: StoryClient }) {
    const [by, setBy] = useState<keyof typeof WRITERS | null>(null), practice = !!s.practice;
    useEffect(() => {
        let current = true;
        if (!practice) capabilities().then(c => { if (current) setBy(c.providers.find(p => p.available)?.kind ?? 'none'); }, () => { if (current) setBy(null); });
        return () => { current = false; };
    }, [practice, s.status]);
    return (
        <div className="here">
            <ul>
                <li><strong>Server</strong><span>{s.status === 'live' ? 'Connected' : s.status === 'loading' ? 'Connecting' : 'No answer. It is tried again by itself.'}</span></li>
                <li><strong>Story</strong><span>{s.pending ? 'A reply is being written. It is saved when it is finished.' : s.sent ? 'Your turn is on its way.' : s.status === 'live' ? 'The story is saved.' : 'The last saved story may have newer lines.'}</span></li>
                {(practice || by) && <li><strong>Replies</strong><span data-testid="writer">{practice ? 'They come from a script. This is a practice story: no AI is asked for anything.' : WRITERS[by!]}</span></li>}
                <li><strong>Your draft</strong><span>{s.kept ? s.competing !== null ? 'Compare both drafts before closing this tab.' : 'Kept on this device.' : 'Not kept. Reloading may lose your text.'}</span></li>
            </ul>
            <Receipt s={s} />
            <button type="button" onClick={client.reload}>Check again</button>
            {!SAFE && <><p className="muted small">If the page looks or works wrong, start it with the standard look and no picture views. Nothing you chose is deleted.</p><button type="button" className="quiet" onClick={startSafe}>Safe start</button></>}
        </div>
    );
}

/** How many matters touch the character's plans and have not been looked at: each once, however often it is said. Asked only while it may be marked. */
function useAlerts(s: StoryState, on: boolean, again: number): number {
    const [n, set] = useState(0), story = s.story?.id, quiet = s.status !== 'live';
    useEffect(() => { if (!on || !story) { set(0); return; } if (quiet) return; let here = true; readAround(story).then(v => { if (here) set(v.alerts.length); }, () => undefined); return () => { here = false; }; }, [on, story, quiet, s.head, again]);
    return n;
}

export function Workspace({ client, account, name, onGo, onSignOut }: { client: StoryClient; account: string; name: string; onGo: (path: string) => void; onSignOut: () => void }) {
    const s = useSyncExternalStore(client.subscribe, client.get), onHome = () => onGo('/');
    const [prefs, change, saving] = usePrefs(account);
    const { panel, thing, part, depth, before, open, step, turn, close } = usePanel();
    const options = useCallback((id: string) => open('line', id), [open]);
    const wide = useMedia(WIDE), [typing, setTyping] = useState(false), [returning, setReturning] = useState<{ note: string | null } | null>(null);
    const [looks, setLooks] = useState(0), alerts = useAlerts(s, prefs.news.all && prefs.news.world, looks), looked = useCallback(() => setLooks(n => n + 1), []);
    const [jumps, setJumps] = useState(0), jump = (id: PanelId, to: string | null = null) => { open(id, to); setJumps(n => n + 1); };
    const [finding, setFinding] = useState(false), owner = s.story?.role === 'owner', places = PLACES.filter(p => !p.owner || owner);
    const log = useDeviceLog(owner ? s.story?.id : undefined, panel, s.status);
    const practice = usePractice(s, account, panel);
    const over = !!panel && !wide, aside = useRef<HTMLDivElement>(null);
    const blocked = s.status !== 'live' || s.tools === 'stale' || !!s.pending || !!s.sent;

    useEffect(() => { if (panel) ((thing && panel !== 'line' ? aside.current?.querySelector<HTMLElement>('#thing, #person, #thread, #tie, #note, #place, #matter') : null) ?? aside.current?.querySelector<HTMLElement>('h2'))?.focus(); }, [panel, panel === 'line' && thing, jumps]);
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
    const doing = useRef<(id: KeyId) => void>(() => undefined);
    useEffect(() => {
        const f = (e: globalThis.KeyboardEvent) => { const id = askedBy(e, prefs.keys); if (!id) return; e.preventDefault(); if (!e.repeat) doing.current(id); };
        addEventListener('keydown', f);
        return () => removeEventListener('keydown', f);
    }, [prefs.keys]);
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
    const story = () => { if (panel) close(); }, toBox = () => { if (over) close(box); else box(); }, newest = () => { if (over) close(() => void client.latest()); else void client.latest(); }, next = () => { if (panel === 'teller') { if (!thing) into('teller', 'next'); else turn('next', 'overview'); return; } open('teller'); step('teller', 'next'); };
    doing.current = id => { if (id === 'find') setFinding(x => !x); else if (!finding) ({ write: toBox, newest, stop: () => { if (s.pending && s.story?.role !== 'viewer') void client.stop(); } })[id](); };
    const press = (id: KeyId) => (prefs.keys[id] ? { hint: labelOf(prefs.keys[id]!) } : {}), named = (id: KeyId) => KEYS.find(k => k.id === id)!.name;
    const entries = (): Entry[] => [
        { id: 'go story', group: 'Go to', name: 'Story', run: story }, ...places.map((p): Entry => ({ id: `go ${p.id}`, group: 'Go to', name: p.name, run: () => { if (panel !== p.id || thing) jump(p.id); } })),
        { id: 'go home', group: 'Go to', name: 'Home', also: 'your stories', run: onHome }, { id: 'go library', group: 'Go to', name: 'Library', also: 'cards personas presets', run: () => onGo('/library') },
        ...(s.pending && s.story?.role !== 'viewer' ? [{ id: 'do stop', group: 'Do', name: named('stop'), ...press('stop'), run: () => void client.stop() }] : []),
        { id: 'do write', group: 'Do', name: named('write'), ...press('write'), run: toBox }, { id: 'do newest', group: 'Do', name: named('newest'), ...press('newest'), run: newest },
        ...(owner ? [{ id: 'do given', group: 'Do', name: 'See what the next reply is given', also: 'prompt', run: next }, { id: 'do shared', group: 'Do' as const, name: 'Share this story’s world', also: 'shared world join leave merge', quiet: true, run: () => jump('shared') }] : []),
        { id: 'do keys', group: 'Do', name: 'Choose keys and what Enter does', also: 'shortcuts keyboard', run: () => jump('reading') }, { id: 'do out', group: 'Do', name: `Sign out ${name}`, quiet: true, run: onSignOut },
        ...(['system', ...THEMES] as const).map((t): Entry => ({ id: `theme ${t}`, group: 'Do', name: `Colours: ${THEME_NAMES[t]}`, also: 'theme', quiet: true, run: () => change({ theme: t }) })),
    ];
    /** What the character knows of, from the same answers their own pages are drawn from. */
    const known = async (): Promise<Entry[]> => {
        const id = s.story!.id, [ties, things, map, list] = await Promise.allSettled([readTies(id), readThings(id), readMap(id), listStories()]);
        if ([ties, things, map].every(x => x.status === 'rejected')) throw new Error('unread');
        return [
            ...(ties.status === 'fulfilled' ? ties.value.people.map((p): Entry => ({ id: `who ${p.key}`, group: 'People', name: p.name, quiet: true, run: () => (p.id ? jump('character', p.id) : jump('relations', p.key)) })) : []),
            ...(things.status === 'fulfilled' ? things.value.things.map((t): Entry => ({ id: `thing ${t.id}`, group: 'Things', name: t.name, quiet: true, run: () => jump('inventory', t.id) })) : []),
            ...(map.status === 'fulfilled' ? map.value.places.map((p): Entry => ({ id: `place ${p.id}`, group: 'Places', name: p.name, quiet: true, ...(p.path.length ? { hint: `in ${p.path.at(-1)!.name}` } : {}), run: () => jump('map', p.id) })) : []),
            ...(list.status === 'fulfilled' ? list.value.stories.filter(x => x.id !== id).map((x): Entry => ({ id: `story ${x.id}`, group: 'Your stories', name: x.title, quiet: true, run: () => onGo(`/stories/${x.id}`) })) : []),
        ];
    };
    const find = <button type="button" className="go" aria-haspopup="dialog" onClick={() => setFinding(true)}><Icon name="find" /><span>Find or do</span></button>;
    // The character's phone marks the app only as far as the player lets it; what is on the phone is there either way.
    const phone = s.scene?.phone, ringing = prefs.news.all && prefs.news.calls ? phone?.ringing ?? null : null, unread = prefs.news.all && prefs.news.messages ? phone?.unread ?? 0 : 0, waiting = prefs.news.all && prefs.news.pages ? s.scene?.waiting ?? 0 : 0;
    const news = (id: PanelId) => (id === 'world' || (id === 'more' && !(unread + waiting > 0 || ringing) && !prefs.pins.includes('world'))) && alerts > 0 ? <span className="news">{alerts}<span className="sr-only"> {alerts === 1 ? 'piece of news touches your plans' : 'pieces of news touch your plans'}</span></span> : (id === 'phone' || (id === 'more' && !prefs.pins.includes('phone'))) && (unread + waiting > 0 || ringing) && <span className="news">{unread + waiting || '!'}<span className="sr-only">{[unread > 0 && `${unread} unread`, waiting > 0 && `${waiting} waiting on your pages`, ringing && `${ringing} is calling`].filter(Boolean).join(', ')}</span></span>;
    const restricted = panel && s.story && !owner && ['cards', 'teller', 'shared'].includes(panel);
    const needsStory = (id: PanelId) => !s.story && !['more', 'reading', 'link'].includes(id);
    const link = (id: PanelId, icon: ReactNode) => <button key={id} disabled={needsStory(id)} aria-describedby={needsStory(id) ? 'story-status' : undefined} type="button" className="go" aria-pressed={panel === id} onClick={() => go(id)}>{icon}<span>{nameOf(id)}</span>{news(id)}</button>;
    const status = s.status === 'offline' ? (s.kept ? 'Offline. Your draft is kept on this device; sending is paused.' : 'Offline. Sending is paused. Copy your text before leaving.') : s.status === 'loading' ? 'Loading the story…' : s.tools === 'refreshing' ? 'Updating story tools…' : s.tools === 'stale' ? 'Story tools may be out of date.' : '';

    return (
        <div className={['app', prefs.mini && 'mini', prefs.left && 'left', typing && 'typing', prefs.hideNav && 'hide-nav'].filter(Boolean).join(' ')}>
            <nav className="rail" aria-label="Story and tools" inert={over}>
                <button type="button" className="go logo" onClick={onHome}><Icon name="logo" /><span>Continuum</span></button>
                {find}
                <button type="button" className="go" onClick={onHome}><Icon name="home" /><span>Home</span></button>
                <button type="button" className="go" aria-current="page" onClick={story}><Icon name="story" /><span>Story</span></button>
                {places.map(p => link(p.id, <Icon name={p.icon} />))}
                <button type="button" className="go" onClick={() => onGo('/library')}><Icon name="library" /><span>Library</span></button>
                <span className="fill" />
                <button type="button" className="go" onClick={onSignOut}><Icon name="lock" /><span>Sign out {name}</span></button>
                <button type="button" className="go" aria-pressed={prefs.mini} onClick={() => change({ mini: !prefs.mini })}><Icon name="rail" /><span>Narrow menu</span></button>
            </nav>
            <div className="work">
                <Strip s={s} names={wide ? 3 : 1} order={prefs.strip} ringing={ringing} open={id => (panel === id ? close() : open(id))} inert={over} />
                <div className="split">
                    <main className="story" inert={over}>
                        <SafeBar />
                        {returning && !panel && <div className="back-bar"><button type="button" onClick={goBack}><Icon name="before" />Back to Journal</button><button type="button" className="icon" aria-label="Stay in the story" onClick={() => { setReturning(null); box(); }}><Icon name="close" /></button></div>}
                        {practice && <Guide p={practice} home={onHome} show={g => { const id = g.thing && s.world.entities.find(e => e.name === g.thing)?.id; if (id) jump('inventory', id); else jump(g.panel === 'inventory' ? 'scene' : g.panel); }} />}
                        <SourceStatus s={s} client={client} options={options} />
                        <Transcript covered={over} s={s} client={client} options={options} />
                        <p className="status" role="status" aria-label="Story connection"><span id="story-status">{status}</span>{s.tools === 'stale' && s.status === 'live' && <> <button type="button" onClick={client.reload}>Refresh story</button></>}</p>
                        <Composer s={s} client={client} onFocus={setTyping} />
                    </main>
                    {panel && (
                        <div className="panel" ref={aside} role={over ? 'dialog' : 'complementary'} aria-labelledby="panel-name">
                            <div className="panel-head"><h2 id="panel-name" tabIndex={-1}>{nameOf(panel)}</h2><button type="button" className="icon" aria-label={`Close ${nameOf(panel)}`} onClick={() => close()}><Icon name="close" /></button></div>
                            <DeviceLog.Provider value={log}><div className="panel-body">
                                {restricted && <p role="alert">Only the owner can open this tool. Close this panel to return to the story.</p>}
                                {practice && over && <StepHere p={practice} />}
                                {panel === 'scene' && s.scene && thing && page('the scene')}
                                {panel === 'inventory' && s.scene && thing && page(before === 'character' ? 'Character' : before === 'relations' ? 'Relationships' : 'your things')}
                                {panel === 'inventory' && s.scene && !thing && <Inventory key={s.branch} s={s} client={client} account={account} inspect={choose} />}
                                {panel === 'character' && s.scene && <Character s={s} client={client} blocked={blocked} id={thing ?? s.scene.you.id} part={part} turn={(id, x) => turn(id === s.scene!.you.id ? null : id, x)} item={choose} all={() => into('inventory', null)} tie={id => into('relations', id)} source={showLine} />}
                                {(panel === 'inventory' || panel === 'character') && !s.scene && <p className="muted">{s.status === 'loading' ? 'One moment' : 'The story has not said who you play.'}</p>}
                                {panel === 'phone' && s.story && <Phone key={s.branch} s={s} client={client} account={account} to={thing} fromPhone={before !== 'relations'} notice={over} news={prefs.news} quiet={n => change({ news: n })} open={key => into('phone', key)} back={() => history.back()} source={showLine} ask={ask} modules={() => open('modules')} />}
                                {panel === 'relations' && s.story && <Relations key={s.branch} s={s} client={client} account={account} to={thing} notice={over} open={key => into('relations', key)} back={() => history.back()} character={id => into('character', id)} phone={key => into('phone', key)} item={id => into('inventory', id)} source={showLine} ask={ask} />}
                                {panel === 'journal' && s.story && <Journal key={s.branch} s={s} client={client} account={account} to={thing} notice={over} open={id => into('journal', id)} turn={id => turn(id, 'overview')} back={() => history.back()} go={into} reviews={() => open('reviews')} source={showEntry} />}
                                {panel === 'scene' && s.scene && !thing && <><Here scene={s.scene} person={id => into('character', id)} /><StoryTime world={s.world} scene={s.scene} client={client} disabled={blocked} /><Things s={s} client={client} account={account} inspect={choose} /></>}
                                {panel === 'scene' && !s.scene && <>{s.world.entities.length || s.world.minute !== null ? <WorldPanel world={s.world} client={client} disabled={blocked} /> : <p className="muted">Nothing is known here yet.</p>}</>}
                                {panel === 'map' && s.story && <MapPage key={s.branch} s={s} client={client} account={account} wide={wide} to={thing} notice={over} open={id => into('map', id)} turn={id => turn(id, 'overview')} back={() => history.back()} person={id => into('character', id)} ask={ask} />}
                                {panel === 'world' && s.story && <WorldPage key={s.branch} s={s} client={client} account={account} to={thing} notice={over} open={id => into('world', id)} back={() => history.back()} go={into} ask={ask} source={showLine} looked={looked} news={prefs.news} quiet={n => change({ news: n })} shared={owner ? () => into('shared', null) : null} />}
                                {panel === 'shared' && s.story && owner && <Shared key={s.branch} s={s} back={before === 'world' ? () => history.back() : null} onEnded={client.reload} />}
                                {panel === 'line' && thing && <LineOptions s={s} client={client} id={thing} blocked={blocked} notice={over} close={() => close()} note={id => step('journal', `new:${id}`)} given={owner ? id => into('teller', id) : null} write={() => close(box)} />}
                                {panel === 'cards' && owner && s.story && <Cards key={s.branch} s={s} client={client} blocked={blocked} notice={over} library={id => onGo(id ? `/library/${id}` : '/library')} modules={() => open('modules')} />}
                                {panel === 'teller' && owner && s.story && !thing && <Teller s={s} client={client} account={account} given={() => into('teller', 'next')} library={() => onGo('/library')} />}
                                {panel === 'teller' && owner && s.story && thing && <Given key={thing} s={s} client={client} line={thing === 'next' ? null : thing} back={() => history.back()} />}
                                {panel === 'branches' && s.story && <Branches s={s} client={client} blocked={blocked} notice={over} />}
                                {panel === 'reviews' && !owner && <p role="alert">Only the owner can review changes.</p>}
                                {panel === 'reviews' && s.story && owner && <Reviews key={s.branch} s={s} client={client} blocked={blocked} notice={over} line={id => into('line', id)} source={showLine} />}
                                {panel === 'link' && <Connection s={s} client={client} />}
                                {panel === 'modules' && owner && s.story && <InstanceTools key={s.story.id} id={s.story.id} client={client} head={s.head}/>}
                                {panel === 'modules' && <ModulesPanel modules={s.modules} client={client} disabled={blocked} open />}
                                {panel === 'reading' && <Reading saving={saving} prefs={prefs} change={change} />}
                                {panel === 'more' && <>
                                    {find}
                                    {places.map(p => <button key={p.id} type="button" className="go" onClick={() => open(p.id)}><Icon name={p.icon} /><span>{p.name}</span>{(p.id === 'phone' || p.id === 'world') && news(p.id)}</button>)}
                                    <button type="button" className="go" onClick={onHome}><Icon name="home" /><span>Home</span></button>
                                    <button type="button" className="go" onClick={() => onGo('/library')}><Icon name="library" /><span>Library</span></button>
                                    <button type="button" className="go" onClick={onSignOut}><Icon name="lock" /><span>Sign out {name}</span></button>
                                    <p className="muted small">Still being built: {TO_COME.join(', ')}.</p>
                                </>}
                            </div></DeviceLog.Provider>
                        </div>
                    )}
                </div>
                <nav className="bottom" aria-label="Story">
                    <button type="button" className="go" aria-current={panel ? undefined : 'page'} onClick={() => { if (panel) close(); }}><Icon name="story" /><span>Story</span></button>
                    {prefs.pins.filter(id => places.some(p => p.id === id)).map(id => link(id, <Icon name={PLACES.find(p => p.id === id)!.icon} />))}
                    {link('more', <Icon name="more" />)}
                </nav>
            </div>
            {finding && <Palette entries={entries()} more={known} close={() => setFinding(false)} />}
            <p className="sr-only" aria-live="polite" data-testid="announce">{s.stopped ? 'The reply was stopped. What was written can be kept.' : s.saved ? 'The reply is finished and saved.' : ringing ? `${ringing} is calling.` : ''}</p>
        </div>
    );
}
