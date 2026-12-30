import { Install } from './shell/Install.tsx';
import { Campaigns } from './Campaigns.tsx';
// Home (P10.2-5): going on where one left off, the account's stories, a new one, one brought back from a file, what is put
// away or in the trash, and, for an administrator, backups of the whole installation. Opening a story writes nothing.
import { Fragment, useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import type { LibraryItem, Backup, ChangeStory, CreateStory, FileCheck, Resume, StoryList, StorySummary, TrashedStory } from '@cn2/contracts';
import { savePreferences, ApiError, changeStory, checkStoryFile, createStory, deleteStory, exportPath, importStory, listBackups, listStories, listWorlds, makeBackup, readLibrary } from './protocol/api.ts';
import { draftStore } from './protocol/drafts.ts';
import { whenOf } from './present/Source.tsx';
import { HOME_STD, usePrefs, type HomePart, type HomePrefs } from './shell/prefs.ts';
import { SAFE } from './shell/safe.ts';

const when = (iso: string) => new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
const size = (n: number) => (n < 1024 * 1024 ? `${Math.max(1, Math.round(n / 1024))} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`);
const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
const branchOf = (s: StorySummary) => (s.branch || s.branches > 1 ? `Branch: ${s.branch ?? 'main'}${s.branches > 1 ? ` (${s.branches} in all)` : ''}` : null);
const words = (e: unknown, other: string) => (e instanceof ApiError && e.body ? e.body.message : other);
const SILENT = 'The server did not answer. Try again: it is not done twice.';

/** The app was just opened here, not come back to: only then may the last story open by itself. */
let opened = !SAFE && location.pathname === '/' && (performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined)?.type === 'navigate';
export function stayOnHome() { opened = false; }
const PARTS: Record<HomePart, string> = { resume: 'Where you left off', stories: 'All stories', new: 'New story', restore: 'Restore a story', trash: 'Trash', backups: 'Backup of everything' };
type Doing = (id: string, x: ChangeStory, said: string) => Promise<boolean>;
export function Home({ account, admin, name, onOpen, onEnded }: { admin: boolean; account: string; name: string; onOpen: (id: string) => void; onEnded: () => void }) {
    const [prefs, choose] = usePrefs(account), home = prefs.home, straight = useRef(home.last); straight.current = home.last;
    const [list, setList] = useState<StoryList | null>(null), [error, setError] = useState<string | null>(null), [said, setSaid] = useState(''), [q, setQ] = useState('');
    const failed = useCallback((e: unknown, other: string) => (e instanceof ApiError && e.status === 401 ? onEnded() : setError(words(e, other))), [onEnded]);
    const load = useCallback(() => listStories().then(l => { const go = opened && straight.current ? l.resume?.story : null; opened = false; if (go) return onOpen(go); setList(l); setError(null); }, e => failed(e, 'Could not load your stories.')), [failed, onOpen]);
    useEffect(() => { void load(); }, [load]);
    const change: Doing = async (id, x, done) => {
        setSaid('');
        try { await changeStory(id, x); await load(); setSaid(done); return true; } catch (e) { failed(e, SILENT); return false; }
    };
    const fits = (s: StorySummary) => s.title.toLowerCase().includes(q.trim().toLowerCase()), all = list?.stories ?? [], here = all.filter(s => !s.archived), away = all.filter(s => s.archived && fits(s));
    const shown = here.filter(fits), pinned = shown.filter(s => s.pinned), rest = shown.filter(s => !s.pinned), row = (s: StorySummary) => <Row key={s.id} s={s} open={onOpen} change={change} />;
    const first = list?.resume, of = first && all.find(s => s.id === first.story);
    const parts: Record<HomePart, ReactNode> = {
        resume: first && of && <GoOn r={first} s={of} account={account} open={onOpen} />,
        stories: list && (all.length === 0 ? <p>No stories yet. A practice story below shows you around, without any AI.</p> : <section aria-labelledby="all">
                <h2 id="all">All stories</h2>
                {all.length > 3 && <input type="search" aria-label="Find a story" placeholder="Find a story" value={q} onChange={e => setQ(e.target.value)} />}
                {pinned.length > 0 && <><h3 id="pinned">Pinned</h3><ul className="stories" aria-labelledby="pinned">{pinned.map(row)}</ul></>}
                {rest.length > 0 && <>{pinned.length > 0 && <h3 id="recent">Recent</h3>}<ul className="stories" aria-label={pinned.length ? 'Recent' : 'Your stories'}>{rest.map(row)}</ul></>}
                {q.trim() && !shown.length && !away.length && <p className="muted">No story has that in its title.</p>}
                {away.length > 0 && <details open={!!q.trim() || undefined}><summary>Archived ({away.length})</summary><ul className="stories" aria-label="Archived">{away.map(row)}</ul></details>}
            </section>),
        new: list && <NewStory name={name} onOpen={onOpen} onEnded={onEnded} />,
        restore: <BringBack onDone={load} onOpen={onOpen} onEnded={onEnded} />,
        trash: list && list.trash.length > 0 && <details className="trash"><summary>Trash ({list.trash.length})</summary>
                <p className="muted small">{list.trashDays ? `What has been here for ${list.trashDays} days is deleted.` : 'Nothing here is deleted until you delete it.'}</p>
                <ul className="stories" aria-label="Trash">{list.trash.map(t => <Trashed key={t.id} t={t} change={change} gone={() => { void load().then(() => setSaid(`${t.title} was deleted for good.`)); }} />)}</ul></details>,
        backups: admin && <Backups />,
    };
    return (
        <main className="page home">
            <h1>Your stories</h1>
            {error && <p className="alert" role="alert">{error} <button type="button" onClick={() => void load()}>Load again</button></p>}
            <p role="status" className={said ? '' : 'sr-only'}>{list === null && !error ? 'Loading…' : said}</p>
            {home.order.filter(k => !home.hidden.includes(k)).map(k => <Fragment key={k}>{parts[k]}</Fragment>)}
            <Install />
            <Arrange admin={admin} home={home} choose={x => choose({ home: x })} days={list?.trashDays ?? null} keep={async d => { await savePreferences({ trashDays: d }); await load(); }} failed={failed} />
        </main>
    );
}

/** The order of this page's parts, which of them there are, what opening the app does, and how long the trash keeps things. */
function Arrange({ admin, home, choose, days, keep, failed }: { admin: boolean; home: HomePrefs; choose: (x: HomePrefs) => void; days: number | null; keep: (d: number | null) => Promise<void>; failed: (e: unknown, other: string) => void }) {
    const [sure, setSure] = useState<number | null>(null), [busy, setBusy] = useState(false), put = async (d: number | null) => { setBusy(true); try { await keep(d); setSure(null); } catch (e) { failed(e, SILENT); } finally { setBusy(false); } };
    const visible = home.order.filter(k => admin || k !== 'backups');
    const up = (i: number) => {
        const order = [...home.order], a = order.indexOf(visible[i - 1]!), b = order.indexOf(visible[i]!);
        [order[a], order[b]] = [order[b]!, order[a]!];
        choose({ ...home, order });
    };
    return (
        <details className="arrange"><summary>Arrange this page</summary>
            <div className="stack">
                <fieldset><legend>Parts, in this order</legend>
                    {visible.map((k, i) => <div key={k} className="row"><label className="check"><input type="checkbox" checked={!home.hidden.includes(k)} onChange={e => choose({ ...home, hidden: e.target.checked ? home.hidden.filter(x => x !== k) : [...home.hidden, k] })} /><span>{PARTS[k]}</span></label>{i > 0 && <button type="button" className="quiet" onClick={() => up(i)}>Move up<span className="sr-only"> {PARTS[k]}</span></button>}</div>)}
                </fieldset>
                <label className="check"><input type="checkbox" checked={home.last} onChange={e => choose({ ...home, last: e.target.checked })} /><span>Open the story I played last when I open the app<span className="muted small under">Only when already signed in. Home stays one step away in the story.</span></span></label>
                <label htmlFor="trash-days">The trash deletes a story</label>
                <select id="trash-days" value={sure ?? days ?? 0} disabled={busy} onChange={e => { const d = Number(e.target.value); if (d) setSure(d === days ? null : d); else void put(null); }}>{[...new Set([0, 7, 30, 90, 365, ...(days ? [days] : [])])].map(d => <option key={d} value={d}>{d ? `after ${d} days` : 'never by itself'}</option>)}</select>
                {sure !== null && <div className="notice stack"><p>Stories in your trash are then deleted for good after {sure} days, without asking again. What is in it now has {sure} days from today.</p><div className="row"><button type="button" className="danger" disabled={busy} onClick={() => void put(sure)}>Delete after {sure} days</button><button type="button" onClick={() => setSure(null)}>Leave it</button></div></div>}
                <button type="button" className="quiet" onClick={() => choose(HOME_STD)}>Back to the standard page</button>
            </div></details>
    );
}

/** Where the last one was left. Nothing is written and no time passes by going on. */
function GoOn({ r, s, account, open }: { r: Resume; s: StorySummary; account: string; open: (id: string) => void }) {
    const [draft] = useState(() => { const d = draftStore({ account, story: r.story, branch: r.branch, surface: 'story' }); return !!d.read('draft')?.text.trim(); });
    return (
        <section className="go-on" aria-labelledby="go-on">
            <h2 id="go-on">{s.title}</h2>
            <p>{[r.you && `You are ${r.you}`, r.place, r.at && whenOf(r.at)].filter(Boolean).join(' · ') || 'Not begun yet'}</p>
            <p className="muted small">{[branchOf(s), r.savedAt && `Saved ${when(r.savedAt)}`].filter(Boolean).join(' · ')}</p>
            {draft && <p className="small" data-testid="kept-draft">You have a turn you did not send. It is kept on this device.</p>}
            {r.writing && <p className="small">A reply is being written.</p>}
            {r.reviews > 0 && <p className="small">{count(r.reviews, 'change waits', 'changes wait')} for your review.</p>}
            <button type="button" className="primary" onClick={() => open(r.story)}>{r.begun ? 'Resume' : 'Begin'}<span className="sr-only"> {s.title}</span></button>
        </section>
    );
}

function Row({ s, open, change }: { s: StorySummary; open: (id: string) => void; change: Doing }) {
    const [title, setTitle] = useState(s.title), own = s.role === 'owner';
    return (
        <li data-testid="story">
            <div className="story-line"><a href={`/stories/${s.id}`} onClick={e => { if (e.metaKey || e.ctrlKey || e.shiftKey) return; e.preventDefault(); open(s.id); }}>{s.title}</a>{s.campaign?.test && <span>Playtest</span>}
                <span className="muted small under">{[`Played ${when(s.playedAt)}`, branchOf(s), !own && (s.role === 'viewer' ? 'You may read it' : 'You play in it')].filter(Boolean).join(' · ')}</span></div>
            <details><summary aria-label={`More for ${s.title}`}>More</summary>
                <div className="row">
                    <button type="button" aria-pressed={s.pinned} onClick={() => void change(s.id, { pinned: !s.pinned }, s.pinned ? `${s.title} is no longer pinned.` : `${s.title} is pinned.`)}>Pin</button>
                    <button type="button" onClick={() => void change(s.id, { archived: !s.archived }, s.archived ? `${s.title} is back in the list.` : `${s.title} is under Archived.`)}>{s.archived ? 'Take out of the archive' : 'Archive'}</button>
                    {s.campaign && <a className="copy" href={'/library?again='+s.campaign.id+'-'+s.campaign.version+'-'+String(s.campaign.legacy)}>Start Again</a>}
                    {own && !s.campaign && <a className="copy" href={exportPath(s.id)} download aria-label={`Save a copy of ${s.title}`}>Save a copy</a>}
                    {own && <button type="button" onClick={() => void change(s.id, { trashed: true }, `${s.title} is in the trash. It can be put back from there.`)}>Move to trash</button>}
                </div>
                {own && <form className="row" onSubmit={e => { e.preventDefault(); if (title.trim() !== s.title) void change(s.id, { title }, `Renamed to ${title.trim()}.`); }}>
                    <label htmlFor={`title-${s.id}`}>Title</label><input id={`title-${s.id}`} value={title} maxLength={120} required onChange={e => setTitle(e.target.value)} /><button type="submit" disabled={!title.trim() || title.trim() === s.title}>Rename</button></form>}
            </details>
        </li>
    );
}

function Trashed({ t, change, gone }: { t: TrashedStory; change: Doing; gone: () => void }) {
    const [sure, setSure] = useState(false), [title, setTitle] = useState(''), [error, setError] = useState<string | null>(null);
    const del = async (e: FormEvent) => { e.preventDefault(); setError(null); try { await deleteStory(t.id, title); gone(); } catch (x) { if (x instanceof ApiError && x.status === 404) gone(); else setError(words(x, SILENT)); } };
    return (
        <li data-testid="trashed">
            <div className="story-line"><strong>{t.title}</strong><span className="muted small under">In the trash since {when(t.trashedAt)}{t.goes && `. Deleted on ${when(t.goes)}`}</span></div>
            <div className="row"><button type="button" onClick={() => void change(t.id, { trashed: false }, `${t.title} is back.`)}>Put back</button><button type="button" aria-expanded={sure} onClick={() => setSure(!sure)}>Delete for good</button></div>
            {sure && <form className="stack notice" onSubmit={e => void del(e)}>
                <p>This deletes {t.title}: {[count(t.turns, 'turn', 'turns'), count(t.branches, 'branch', 'branches'), t.notes > 0 && count(t.notes, 'private note', 'private notes')].filter(Boolean).join(', ')}. It cannot be undone here.</p>
                <p className="muted small">{t.world ? `What it told the world ${t.world} stays there. ` : ''}Backups made earlier still hold it.</p>
                {!t.campaign && <a className="copy" href={exportPath(t.id)} download>Save a copy first</a>}
                <label htmlFor={`sure-${t.id}`}>To delete it, write its title: {t.title}</label>
                <input id={`sure-${t.id}`} value={title} autoComplete="off" onChange={e => setTitle(e.target.value)} />
                {error && <p className="alert" role="alert">{error}</p>}
                <div className="row"><button type="submit" className="danger" disabled={title.trim() !== t.title.trim()}>Delete for good</button><button type="button" onClick={() => { setSure(false); setTitle(''); }}>Keep it</button></div>
            </form>}
        </li>
    );
}

type Kind = Exclude<CreateStory['template'], 'bare' | 'practice'>;
const KINDS: Record<Kind, string> = { full: 'Everything (recommended)', blank: 'Only the basics, nothing set', mug: 'The test world: Robin, Sam and a mug' };
function NewStory({ name, onOpen, onEnded }: { name: string; onOpen: (id: string) => void; onEnded: () => void }) {
    const [selecting,campaigns]=useState(false);
    const day = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    const [title, setTitle] = useState(''), [kind, setKind] = useState<Kind>('full'), [you, setYou] = useState(name), [place, setPlace] = useState('Home'), [at, setAt] = useState(() => `${day()}T09:00`);
    const [world, setWorld] = useState<'own' | 'new' | 'join' | 'hear'>('own'), [which, setWhich] = useState(''), [called, setCalled] = useState(''), [worlds, setWorlds] = useState<Array<{ id: string; name: string }>>([]);
    const [busy, setBusy] = useState(false), [error, setError] = useState<string | null>(null), [personas, setPersonas] = useState<LibraryItem[]>([]), [as, setAs] = useState(''), last = useRef<{ body: string; key: string } | null>(null);
    useEffect(() => { listWorlds().then(r => { setWorlds(r.worlds); setWhich(w => w || (r.worlds[0]?.id ?? '')); }, () => undefined); readLibrary().then(l => setPersonas(l.items.filter(x => x.kind === 'persona' && !x.archived)), () => undefined); }, []);
    const persona = personas.find(x => x.id === as), nameIn = (x: LibraryItem | undefined) => (x && 'name' in x.body ? x.body.name : null);
    const make = async (x: Partial<CreateStory> & { title: string }) => {
        const body = JSON.stringify(x); if (last.current?.body !== body) last.current = { body, key: crypto.randomUUID() };
        setBusy(true); setError(null);
        try { onOpen((await createStory(x, last.current.key)).id); } catch (e) { if (e instanceof ApiError && e.status === 401) return onEnded(); setError(words(e, SILENT)); } finally { setBusy(false); }
    };
    const start = { ...(persona ? { persona: { id: persona.id, version: persona.version } } : {}), ...(you.trim() ? { you: you.trim() } : {}), ...((you.trim() || persona) && place.trim() ? { place: place.trim() } : {}), ...(at ? { at } : {}) }, full = kind === 'full';
    const submit = (e: FormEvent) => { e.preventDefault(); void make({ title, template: kind, ...(full ? { start, ...(world === 'own' ? {} : { world: world === 'new' ? { name: called, mode: 'shared' as const } : { id: which, mode: world === 'join' ? 'shared' as const : 'readonly' as const } }) } : {}) }); };
    const quick = () => void make({ title: `Quick Play, ${new Date().toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}`, template: 'full', start: { you: name, place: 'Home', at: `${day()}T09:00` } });
    const pick = (v: typeof world, label: string, more: string) => <label className="check"><input type="radio" name="world" checked={world === v} onChange={() => setWorld(v)} /><span>{label}<span className="muted small under">{more}</span></span></label>;
    return (
        <section aria-labelledby="new">
            <h2 id="new">New story</h2>
            <div className="row"><button type="button" onClick={()=>{setKind('blank');campaigns(false);document.getElementById('title')?.focus();}}>Blank Story</button>
                <button type="button" onClick={()=>campaigns(!selecting)}>{selecting?'Close campaigns':'Start Campaign'}</button></div>
            {selecting && <Campaigns/>}
            <div className="row"><button type="button" disabled={busy} onClick={quick}>Quick Play</button><span className="muted small">You as {name}, at home, this morning. Everything can be changed later.</span></div>
            <div className="row"><button type="button" disabled={busy} onClick={() => void make({ title: 'Practice story', template: 'practice' })}>Try a practice story</button><span className="muted small">Seven short steps through what the app does. It needs no AI and asks none.</span></div>
            <form onSubmit={submit} className="stack">
                <label htmlFor="title">New story title</label>
                <input id="title" value={title} onChange={e => setTitle(e.target.value)} required maxLength={120} />
                <details><summary>Who, where, when and which world</summary>
                    <div className="stack">
                        {full && <>
                            {personas.length > 0 && <><label htmlFor="persona">Persona from your library</label><select id="persona" value={as} onChange={e => { const x = personas.find(p => p.id === e.target.value); setAs(e.target.value); setYou(nameIn(x) ?? name); }}><option value="">None, only a name</option>{personas.map(x => <option key={x.id} value={x.id}>{x.body.title}</option>)}</select></>}
                            <label htmlFor="you">You play</label><input id="you" value={you} maxLength={80} onChange={e => setYou(e.target.value)} />
                            <label htmlFor="place">Where it begins</label><input id="place" value={place} maxLength={80} disabled={!you.trim() && !persona} onChange={e => setPlace(e.target.value)} />
                            <label htmlFor="begins">Story date and time</label><input id="begins" type="datetime-local" value={at} onChange={e => setAt(e.target.value)} />
                            <fieldset><legend>World</legend>
                                {pick('own', 'A world of its own', 'Nothing here is heard in another story, and nothing comes in.')}
                                {pick('new', 'A new shared world', 'Stories you start in it later hear its public news, and this one theirs.')}
                                {world === 'new' && <><label htmlFor="called">Name of the world</label><input id="called" value={called} required maxLength={120} onChange={e => setCalled(e.target.value)} /></>}
                                {worlds.length > 0 && pick('join', 'A world you have', 'What happens in public is shared both ways.')}
                                {worlds.length > 0 && pick('hear', 'Only hear of a world you have', 'Its news comes in; nothing of this story goes out.')}
                                {(world === 'join' || world === 'hear') && <><label htmlFor="which">World</label><select id="which" value={which} onChange={e => setWhich(e.target.value)}>{worlds.map(w => <option key={w.id} value={w.id}>{w.name}</option>)}</select></>}
                            </fieldset></>}
                        <label htmlFor="kind">What it starts with</label>
                        <select id="kind" value={kind} onChange={e => setKind(e.target.value as Kind)}>{Object.entries(KINDS).map(([k, w]) => <option key={k} value={k}>{w}</option>)}</select>
                    </div></details>
                {error && <p className="alert" role="alert">{error}</p>}
                <button type="submit" className="primary" disabled={busy || !title.trim() || (full && world === 'new' && !called.trim())}>Start story</button>
            </form>
        </section>
    );
}

function BringBack({ onDone, onOpen, onEnded }: { onDone: () => void; onOpen: (id: string) => void; onEnded: () => void }) {
    const [state, setState] = useState<{ busy?: 'look' | 'add'; error?: string; look?: FileCheck; done?: Awaited<ReturnType<typeof importStory>> }>({});
    // One key for one chosen file, so that trying again after a lost answer does not make a second copy.
    const file = useRef<{ file: File; key: string } | null>(null), input = useRef<HTMLInputElement>(null);
    const failed = (err: unknown, other: string, look?: FileCheck) => { if (err instanceof ApiError && err.status === 401) return onEnded(); setState({ error: words(err, other), ...(look ? { look } : {}) }); };
    async function choose(f: File | undefined) {
        const now = file.current = f ? { file: f, key: crypto.randomUUID() } : null;
        if (!now) return setState({});
        setState({ busy: 'look' });
        try { const look = await checkStoryFile(now.file); if (file.current === now) setState({ look }); } catch (e) { if (file.current === now) failed(e, 'No answer from the server. Choose the file again.'); }
    }
    async function submit(e: FormEvent) {
        e.preventDefault();
        if (!file.current) return;
        const { look } = state; setState({ busy: 'add', ...(look ? { look } : {}) });
        try { setState({ done: await importStory(file.current.file, file.current.key) }); onDone(); } catch (err) { failed(err, 'No answer from the server. Try again: it will not be added twice.', look); }
    }
    const { look } = state, same = look?.same ?? [], cancel = () => { file.current = null; if (input.current) { input.current.value = ''; input.current.focus(); } setState({}); };
    return (
        <section className="stack" aria-labelledby="bring-back">
            <h2 id="bring-back">Restore a story</h2>
            <p className="muted">Private copies include picture data by default. From a file made with “Save a copy”. It is added as a new story; nothing you have is changed.</p>
            <form className="stack" onSubmit={submit}>
                <label htmlFor="story-file">Story file</label>
                <input ref={input} id="story-file" type="file" accept=".json,application/json" onChange={e => void choose(e.target.files?.[0])} />
                {state.busy === 'look' && <p role="status">Looking at the file…</p>}
                {look && !state.done && <div className="notice stack" data-testid="file-check">
                    <p><strong>{look.title}</strong>, saved {when(look.savedAt)}: {[count(look.turns, 'turn', 'turns'), count(look.branches, 'branch', 'branches'), look.notes > 0 && count(look.notes, 'private note', 'private notes')].filter(Boolean).join(', ')}{look.lastTurn && `, last played ${when(look.lastTurn)}`}.</p>
                    {same.map(x => <p key={x.id}>{x.how === 'original' ? 'It was saved from a story you still have' : 'This file was restored before'}: {x.title}{x.trashed && ' (in the trash)'}. {x.how === 'original' ? 'That one stays as it is.' : 'You would have it twice.'}</p>)}
                    {look.unknown.length > 0 && <p>Parts of it are not known here and would be left out: {look.unknown.join(', ')}.</p>}
                    <p>{look.pictures ?? 0} pictures. {look.packages ?? 0} module versions.</p>
                    {!!look.missing?.length && <p>Pictures to relink: {look.missing.join(', ')}.</p>}
                    {!!look.worlds?.length && <p>Separate paused worlds: {look.worlds.join(', ')}. No original world is joined.</p>}
                    {look.campaign && <p>New campaign package: {look.campaign}.</p>}
                </div>}
                <div className="row"><button type="submit" disabled={!look || !!state.busy || !!state.done}>{state.busy === 'add' ? 'Restoring…' : 'Restore as a new story'}</button>{look && !state.busy && <button type="button" onClick={cancel}>Cancel</button>}</div>
            </form>
            {state.error && <p className="alert" role="alert">{state.error}</p>}
            <div role="status">{state.done && <p>Restored: {count(state.done.turns, 'turn', 'turns')}, {count(state.done.branches, 'branch', 'branches')}. <button type="button" onClick={() => onOpen(state.done!.story.id)}>Open {state.done.story.title}</button></p>}</div>
        </section>
    );
}

/** Only an administrator is shown this; anyone else is told no by the server and sees nothing. */
export function Backups() {
    const [list, setList] = useState<Backup[] | null>(null);
    const [key, nextKey] = useState(() => crypto.randomUUID());
    const [busy, setBusy] = useState(false), [error, setError] = useState<string | null>(null);
    useEffect(() => { listBackups().then(r => setList(r.backups), () => {}); }, []);
    if (!list) return null;
    const make = async () => {
        setBusy(true); setError(null);
        try { const b = await makeBackup(key); nextKey(crypto.randomUUID()); setList(l => [b, ...(l ?? []).filter(x => x.name !== b.name)]); }
        catch (e) { setError(e instanceof ApiError && e.body ? e.body.message : 'No answer from the server. Reload to see whether the backup was made.'); }
        finally { setBusy(false); }
    };
    return (
        <section className="stack" aria-labelledby="backups">
            <h2 id="backups">Backup of everything</h2>
            <p className="muted">Every account and story on this server, in one checked file kept on the server. AI keys are not in it. Daily copies last 14 days and monthly copies six months. Manual copies stay until removed by an operator.</p>
            <p data-testid="last-backup">{list[0] ? `Last backup: ${when(list[0].at)}, ${size(list[0].bytes)}` : 'No backup has been made yet.'}</p>
            {error && <p className="alert" role="alert">{error}</p>}
            <button type="button" disabled={busy} onClick={() => void make()}>{busy ? 'Backing up…' : 'Back up now'}</button>
        </section>
    );
}
