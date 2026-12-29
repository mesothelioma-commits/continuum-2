// The character's journal (P10.2-4, UX09.05): what is coming, what they lived through, what they know, and the player's own
// notes. The notes are nobody else's; the narrator learns of one only when told. The part, what it is narrowed to, the entry
// that is open and the place on the page are kept for this visit, so looking something up in the story loses nothing.
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import type { ComingUp, GoalKnown, JournalView, Lived, LivedPage, LivedQuery, Note, ThreadKnown } from '@cn2/contracts';
import type { StoryClient, StoryState } from '../protocol/story.ts';
import { ApiError, deleteNote, readJournal, readLived, saveNote } from '../protocol/api.ts';
import { Icon } from '../shell/icons.tsx';
import type { PanelId } from '../shell/places.ts';
import { dateLong } from '../story/when.ts';
import { useLoaded } from './loaded.ts';
import { From, whenOf } from './Source.tsx';

const PARTS = ['ahead', 'lived', 'known', 'notes'] as const;
type Part = (typeof PARTS)[number];
const NAME: Record<Part, string> = { ahead: 'Ahead', lived: 'Timeline', known: 'Known', notes: 'Notes' };
const COMING: Record<ComingUp['kind'], string> = { plan: 'Plan', meeting: 'Meeting', goal: 'Your goal', request: 'Request', sponsor: 'Sponsor', post: 'Post', bill: 'Bill', debt: 'Debt', loan: 'On loan', note: 'Your note' };
const STATE = { set: '', waiting: 'Waiting for your answer', late: 'Its time has passed' } as const;
export const KIND: Record<Lived['kind'], string> = { place: 'Where you were', self: 'You', thing: 'Things', learned: 'Learned', agreed: 'Agreed', contact: 'Texts and calls', thread: 'Open questions', know: 'You know', think: 'You believe', remember: 'You remember' };
const MIND: ReadonlyArray<Lived['kind']> = ['know', 'think', 'remember'];
const GOAL = { open: 'Open', paused: 'Put off', done: 'Done', dropped: 'Let go' } as const;
const BY = { story: 'A reply', hand: 'Set by hand', time: 'Time passing' } as const;
type Narrow = Partial<Pick<LivedQuery, 'q' | 'who' | 'place' | 'kind' | 'by' | 'from' | 'to'>>;
/** One part as it was left: what it is narrowed to, the entry that is open, and the entry at the top with how far down the page it begins. */
type Kept = { part: Part; lived: Narrow; known: Narrow; open: string | null; top: { id: string; y: number } | null };
const FRESH: Kept = { part: 'ahead', lived: {}, known: {}, open: null, top: null };
/** Entries asked for at a time, and kept on the page at most. */
const SOME = 40, MOST = 160;

function useKept(key: string) {
    const now = useRef<Kept | null>(null);
    if (!now.current) { try { const v = JSON.parse(sessionStorage.getItem(key) ?? 'null') as Partial<Kept> | null; now.current = v && PARTS.includes(v.part as Part) ? { ...FRESH, ...v } : FRESH; } catch { now.current = FRESH; } }
    const [, draw] = useState(0);
    return [now.current, useCallback((p: Partial<Kept>, quiet = false) => { now.current = { ...now.current!, ...p }; try { sessionStorage.setItem(key, JSON.stringify(now.current)); } catch { /* it still applies until the page is closed */ } if (!quiet) draw(n => n + 1); }, [key])] as const;
}

export function Journal({ s, client, account, to, notice, open, turn, back, go, reviews, source }: {
    s: StoryState; client: StoryClient; account: string; /** The note that is open; `new`, or `new:<line>`, for one not saved yet. */ to: string | null; notice: boolean; open: (id: string) => void;
    /** Another note's page in place of this one. */ turn: (id: string) => void; back: () => void; go: (panel: PanelId, id: string) => void; reviews: () => void; source: (line: string) => void;
}) {
    const [kept, keep] = useKept(`cn2.10:journal:${JSON.stringify([account, s.story!.id, s.branch])}`), [times, setTimes] = useState(0);
    const got = useLoaded<JournalView>(s, client, 'journal', () => readJournal(s.story!.id), times);
    if (got === 'failed' || got === 'gone') return <p>Your journal could not be loaded. <button type="button" onClick={() => { client.reload(); setTimes(times + 1); }}>Try again</button></p>;
    if (!got) return <p className="muted">One moment</p>;
    const said = notice && s.notice && <p role="status" className="warn">{s.notice}</p>, again = () => setTimes(n => n + 1);
    if (to !== null) return <NotePage key={to.startsWith('new') ? 'new' : to} id={to} j={got} s={s} client={client} account={account} said={said} back={back} saved={(id, fresh) => { again(); if (fresh) turn(id); }} gone={() => { again(); back(); }} source={source} />;
    const page = { s, client, j: got, open, go, source }, narrow = (p: 'lived' | 'known', n: Narrow) => keep({ part: p, [p]: n, open: null, top: null });
    return (
        <div className="here things journal">
            {said}
            <div className="row parts" role="group" aria-label="Part of the journal">{PARTS.map(p => <button key={p} type="button" aria-pressed={kept.part === p} onClick={() => keep({ part: p, open: null, top: null })}>{NAME[p]}</button>)}</div>
            {kept.part === 'ahead' && <Ahead {...page} reviews={reviews} />}
            {(kept.part === 'lived' || kept.part === 'known') && <Entries key={`${kept.part} ${JSON.stringify(kept[kept.part])}`} {...page} part={kept.part} kept={kept} keep={keep} narrow={n => narrow(kept.part as 'lived' | 'known', n)} />}
            {kept.part === 'notes' && <Notes {...page} />}
        </div>
    );
}
type Page = { s: StoryState; client: StoryClient; j: JournalView; open: (id: string) => void; go: (panel: PanelId, id: string) => void; source: (line: string) => void };
const mayChange = (s: StoryState) => s.story!.role !== 'viewer';
const isBlocked = (s: StoryState) => s.status !== 'live' || !!s.pending || !!s.sent;

function Ahead({ s, client, j, open, go, source, reviews }: Page & { reviews: () => void }) {
    const pinned = j.notes.filter(n => n.pinned && !n.done), may = mayChange(s), blocked = isBlocked(s);
    const [adding, setAdding] = useState(false), live = j.goals.filter(g => g.status === 'open' || g.status === 'paused'), past = j.goals.filter(g => !live.includes(g)), asked = j.threads.filter(t => t.status === 'open'), settled = j.threads.filter(t => t.status !== 'open');
    return (
        <>
            {!!s.reviews && s.story!.role === 'owner' && <p className="note-line">{s.reviews === 1 ? 'One change waits' : `${s.reviews} changes wait`} for you to look at. <button type="button" onClick={reviews}>To review</button></p>}
            <section aria-labelledby="coming"><h3 id="coming">Coming up</h3>
                {!j.coming.length && <p className="muted">Nothing the story has set a time for.</p>}
                <ul>{j.coming.map(c => (
                    <li key={`${c.kind} ${c.id}`} data-testid="coming">
                        {c.kind === 'note' || c.open
                            ? <button type="button" className="thing" data-thing={c.kind === 'note' ? c.id : c.open!.id} data-region={c.kind} onClick={() => (c.kind === 'note' ? open(c.id) : go(c.open!.panel, c.open!.id))}><What c={c} /></button>
                            : <div className="thing plain"><What c={c} /></div>}
                        {c.source?.line && !c.open && <button type="button" className="quiet" aria-label={`Show it in the story: ${c.title}`} onClick={() => source(c.source!.line!)}>Show it in the story</button>}
                    </li>))}</ul>
            </section>
            {pinned.length > 0 && <section aria-labelledby="kept-notes"><h3 id="kept-notes">Pinned notes</h3><ul>{pinned.map(n => <NoteRow key={n.id} n={n} open={open} />)}</ul></section>}
            <section aria-labelledby="goals"><h3 id="goals">Your goals</h3>
                {!j.goals.length && <p className="muted">{j.canSet ? 'None yet.' : 'This story keeps no goals.'}</p>}
                <ul>{live.map(g => <Goal key={g.id} g={g} {...{ j, client, may, blocked, source }} />)}</ul>
                {past.length > 0 && <details><summary>Done or let go ({past.length})</summary><ul>{past.map(g => <Goal key={g.id} g={g} {...{ j, client, may, blocked, source }} />)}</ul></details>}
                {j.canSet && may && (adding ? <NewGoal client={client} blocked={blocked} close={() => setAdding(false)} /> : <button type="button" onClick={() => setAdding(true)}>Set a goal</button>)}
            </section>
            {j.threads.length > 0 && <section aria-labelledby="threads"><h3 id="threads">Open questions</h3>
                {!asked.length && <p className="muted">None right now.</p>}
                <ul>{asked.map(t => <Thread key={t.id} t={t} {...{ client, may, blocked, source }} />)}</ul>
                {settled.length > 0 && <details><summary>Settled ({settled.length})</summary><ul>{settled.map(t => <Thread key={t.id} t={t} {...{ client, may, blocked, source }} />)}</ul></details>}
            </section>}
        </>
    );
}
const What = ({ c }: { c: ComingUp }) => <><strong>{c.title}</strong><span className="under small"><span className="muted">{COMING[c.kind]} · </span>{whenOf(c.at)}{c.place && `, ${c.place}`}{c.who.length > 0 && <span className="muted"> · with {c.who.map(w => w.name).join(', ')}</span>}</span>{c.notes.map(n => <span key={n} className="under small state late">{n}</span>)}{STATE[c.state] && <span className={`under small state ${c.state}`}>{STATE[c.state]}</span>}</>;

type Changes = { client: StoryClient; may: boolean; blocked: boolean; source: (line: string) => void };
function Goal({ g, j, client, may, blocked, source }: Changes & { g: GoalKnown; j: JournalView }) {
    const [motive, setMotive] = useState(g.motive), [by, setBy] = useState(g.deadline?.slice(0, 16) ?? ''), same = motive.trim() === g.motive && by === (g.deadline?.slice(0, 16) ?? '');
    const act = (x: { state?: 'open' | 'paused' | 'done' | 'dropped'; motive?: string; deadline?: string }) => void client.world({ op: 'goal', goal: g.id, title: null, motive: x.motive ?? null, deadline: x.deadline ?? null, state: x.state ?? null, why: '' });
    const ways = ([['open', 'Take it up again', g.status !== 'open'], ['done', 'Done', g.status === 'open'], ['paused', 'Put it off', g.status === 'open' && j.canPause], ['dropped', 'Let it go', g.status === 'open' || g.status === 'paused']] as const).filter(w => w[2]);
    return (
        <li data-testid="goal"><details><summary><strong>{g.title}</strong>{g.status !== 'open' && <span className="muted"> {GOAL[g.status]}</span>}<span className="muted small under">{[g.motive, g.deadline && `by ${whenOf(g.deadline)}`, g.place, g.with.length > 0 && `with ${g.with.map(w => w.name).join(', ')}`].filter(Boolean).join(' · ')}</span></summary>
            {may && <div className="row" role="group" aria-label={`Your goal: ${g.title}`}>{ways.map(([state, name]) => <button key={state} type="button" disabled={blocked} onClick={() => act({ state })}>{name}</button>)}</div>}
            {may && g.status === 'open' && <form className="note-form" onSubmit={e => { e.preventDefault(); act({ motive: motive.trim(), deadline: by }); }}>
                <label className="field">Why<input value={motive} maxLength={200} onChange={e => setMotive(e.target.value)} /></label><label className="field">By<input type="datetime-local" value={by} onChange={e => setBy(e.target.value)} /></label>
                {!same && <button type="submit" disabled={blocked}>Save</button>}</form>}
            {g.history.length > 0 && <ol className="trail" aria-label="What happened to it">{g.history.map((h, i) => <li key={i}><span>{h.text}</span> <span className="muted small">{whenOf(h.at)}</span></li>)}</ol>}
            <From source={g.source} show={source} />
        </details></li>
    );
}
function NewGoal({ client, blocked, close }: { client: StoryClient; blocked: boolean; close: () => void }) {
    const [title, setTitle] = useState(''), [motive, setMotive] = useState(''), [by, setBy] = useState('');
    return (
        <form className="note-form" aria-label="A new goal" onSubmit={e => { e.preventDefault(); if (title.trim() && !blocked) void client.world({ op: 'goal', goal: null, title: title.trim(), motive: motive.trim() || null, deadline: by || null, state: null, why: '' }).then(ok => { if (ok) close(); }); }}>
            <label className="field">What you want<input autoFocus required maxLength={160} value={title} onChange={e => setTitle(e.target.value)} /></label>
            <label className="field">Why<input maxLength={200} value={motive} onChange={e => setMotive(e.target.value)} /></label>
            <label className="field">By<input type="datetime-local" value={by} onChange={e => setBy(e.target.value)} /></label>
            <p className="muted small">The narrator knows your character’s goals. Something only you should know belongs under Notes.</p>
            <div className="row"><button type="submit" className="primary" disabled={blocked || !title.trim()}>Set it</button><button type="button" className="quiet" onClick={close}>Leave it</button></div>
        </form>
    );
}
function Thread({ t, client, may, blocked, source }: Changes & { t: ThreadKnown }) {
    const act = (state: 'open' | 'done' | 'dropped') => void client.world({ op: 'thread', thread: t.id, state });
    return (
        <li data-testid="thread"><details><summary>{t.title}{t.status === 'dropped' && <span className="muted"> Let go</span>}</summary>
            {t.detail && <p>{t.detail}</p>}
            {may && <div className="row" role="group" aria-label={t.title}>{t.status === 'open' ? <><button type="button" disabled={blocked} onClick={() => act('done')}>Settled</button><button type="button" disabled={blocked} onClick={() => act('dropped')}>Let it go</button></> : <button type="button" disabled={blocked} onClick={() => act('open')}>Open it again</button>}</div>}
            <From source={t.source} show={source} />
        </details></li>
    );
}

// ---------- the timeline and what they know ----------
/** Grouped as it is read, newest first: by day, then by the place they were in. */
export function grouped(entries: readonly Lived[]): Array<{ day: string; places: Array<{ key: string; name: string; entries: Lived[] }> }> {
    const out: Array<{ day: string; places: Array<{ key: string; name: string; entries: Lived[] }> }> = [];
    for (const x of [...entries].reverse()) {
        const day = x.at?.slice(0, 10) ?? '', name = x.place?.name ?? '';
        if (out.at(-1)?.day !== day) out.push({ day, places: [] });
        const d = out.at(-1)!;
        if (!d.places.length || d.places.at(-1)!.name !== name) d.places.push({ key: x.id, name, entries: [] });
        d.places.at(-1)!.entries.push(x);
    }
    return out;
}
const count = (n: number) => `${n.toLocaleString('en-US')} ${n === 1 ? 'entry' : 'entries'}`;

function Entries({ s, j, open, source, part, kept, keep, narrow }: Page & { part: 'lived' | 'known'; kept: Kept; keep: (p: Partial<Kept>, quiet?: boolean) => void; narrow: (n: Narrow) => void }) {
    const by = kept[part], set = Object.values(by).some(Boolean), story = s.story!.id, [win, setWin] = useState<LivedPage | 'failed' | null>(null), [q, setQ] = useState(by.q ?? ''), [times, setTimes] = useState(0);
    const box = useRef<HTMLDivElement>(null), busy = useRef(false), hold = useRef(kept.top), scroller = () => box.current?.closest<HTMLElement>('.panel-body') ?? null;
    const topNow = useCallback(() => {
        const b = scroller(), top = b?.getBoundingClientRect().top ?? 0;
        for (const el of b?.querySelectorAll<HTMLElement>('[data-entry]') ?? []) { const r = el.getBoundingClientRect(); if (r.bottom > top) return { id: el.dataset['entry']!, y: r.top - top }; }
        return null;
    }, []);
    // Read again when the story moves, around the entry that is at the top of the page.
    useEffect(() => {
        let on = true;
        const at = hold.current ?? ((scroller()?.scrollTop ?? 0) > 0 ? topNow() : null), ask = { part, lines: SOME, ...by }, latest = () => readLived(story, ask);
        (at ? readLived(story, { ...ask, lines: SOME * 2, around: at.id }).then(r => (r.gone ? latest() : r)) : latest()).then(r => { if (on) { hold.current = at; setWin(r); } }, () => { if (on) setWin(w => (w && w !== 'failed' ? w : 'failed')); });
        return () => { on = false; };
    }, [story, part, s.head, times]);
    useLayoutEffect(() => {
        const b = scroller(), at = hold.current, el = at && b?.querySelector<HTMLElement>(`[data-entry="${CSS.escape(at.id)}"]`);
        if (win === null) return;
        hold.current = null;
        if (b && el) b.scrollTop += el.getBoundingClientRect().top - b.getBoundingClientRect().top - at.y;
    }, [win]);
    useEffect(() => {
        const b = scroller();
        if (!b) return;
        let t: ReturnType<typeof setTimeout> | undefined;
        const now = () => { clearTimeout(t); t = undefined; if (!hold.current) keep({ top: b.scrollTop > 0 ? topNow() : null }, true); }, f = () => { t ??= setTimeout(now, 150); };
        b.addEventListener('scroll', f);
        return () => { b.removeEventListener('scroll', f); clearTimeout(t); };
    }, [keep, topNow]);
    const more = (way: 'before' | 'after') => {
        if (busy.current || !win || win === 'failed' || !win.entries.length) return;
        busy.current = true;
        const edge = way === 'before' ? win.entries[0]! : win.entries.at(-1)!;
        readLived(story, { part, lines: SOME, ...by, [way]: edge.id }).then(r => {
            if (r.gone || r.head !== win.head) { setTimes(n => n + 1); return; }
            const all = way === 'before' ? [...r.entries, ...win.entries] : [...win.entries, ...r.entries], over = Math.max(0, all.length - MOST);
            // The far end goes: a long story never fills the page.
            hold.current = topNow();
            setWin(way === 'before' ? { ...r, entries: all.slice(0, all.length - over), later: win.later + over } : { ...r, entries: all.slice(over), earlier: win.earlier + over });
        }, () => setTimes(n => n + 1)).finally(() => { busy.current = false; });
    };
    const kinds = (Object.keys(KIND) as Array<Lived['kind']>).filter(k => MIND.includes(k) === (part === 'known')), shows = { ...by }, put = (n: Narrow) => { const next = { ...shows, q: q.trim(), ...n }; narrow(Object.fromEntries(Object.entries(next).filter(([, v]) => v)) as Narrow); };
    const list = win && win !== 'failed' ? win.entries : [], total = win && win !== 'failed' ? win.earlier + list.length + win.later : 0;
    const person = j.people.find(p => p.id === by.who)?.name, spot = j.places.find(p => p.id === by.place)?.name, only = [by.q && `“${by.q}”`, person, spot, by.kind && KIND[by.kind], by.by && BY[by.by], by.from && `from ${by.from}`, by.to && `to ${by.to}`].filter(Boolean).join(', ');
    const draw = (x: Lived) => <Entry key={x.id} x={x} part={part} open={kept.open === x.id} set={o => { if (o) keep({ open: x.id }); else if (kept.open === x.id) keep({ open: null }); }} only={w => narrow({ who: w })} who={by.who ?? null} source={source} note={open} />;
    return (
        <div ref={box}>
            <form className="row" role="search" onSubmit={e => { e.preventDefault(); put({}); }}><input type="search" aria-label="Find in the journal" placeholder="Words to find" value={q} onChange={e => { setQ(e.target.value); if (!e.target.value && by.q) put({ q: '' }); }} /><button type="submit">Find</button></form>
            <details className="narrow"><summary>Narrow it down</summary><div className="note-form">
                <label className="field">Person<select value={by.who ?? ''} onChange={e => put({ who: e.target.value })}><option value="">Anyone</option>{j.people.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
                {part === 'lived' && <label className="field">Place<select value={by.place ?? ''} onChange={e => put({ place: e.target.value })}><option value="">Anywhere</option>{j.places.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>}
                <label className="field">Kind<select value={by.kind ?? ''} onChange={e => put({ kind: (e.target.value || undefined) as Narrow['kind'] })}><option value="">Everything</option>{kinds.map(k => <option key={k} value={k}>{KIND[k]}</option>)}</select></label>
                <label className="field">Came with<select value={by.by ?? ''} onChange={e => put({ by: (e.target.value || undefined) as Narrow['by'] })}><option value="">Anything</option>{(Object.keys(BY) as Array<keyof typeof BY>).map(k => <option key={k} value={k}>{BY[k]}</option>)}</select></label>
                {j.days && <><label className="field">From<input type="date" min={j.days.first} max={j.days.last} value={by.from ?? ''} onChange={e => put({ from: e.target.value })} /></label><label className="field">To<input type="date" min={j.days.first} max={j.days.last} value={by.to ?? ''} onChange={e => put({ to: e.target.value })} /></label></>}
            </div></details>
            {set && <p className="row"><span data-testid="narrowed">Only {only}</span><button type="button" className="quiet" onClick={() => { setQ(''); narrow({}); }}>Show everything</button></p>}
            <p className="muted small" role="status" data-testid="found">{win === null ? 'One moment' : win === 'failed' ? '' : count(total)}</p>
            {win === 'failed' && <p>This could not be loaded. <button type="button" onClick={() => setTimes(times + 1)}>Try again</button></p>}
            {win !== null && win !== 'failed' && !total && <p className="muted">{set ? 'Nothing fits.' : part === 'lived' ? 'Nothing yet. What happens to your character is written down here.' : 'Nothing yet.'}</p>}
            {win && win !== 'failed' && win.later > 0 && <button type="button" onClick={() => more('after')}>Show newer ({win.later.toLocaleString('en-US')} more)</button>}
            {part === 'known' ? list.length > 0 && <ul>{[...list].reverse().map(draw)}</ul>
                : grouped(list).map(d => <section key={`${d.day} ${d.places[0]!.key}`} aria-label={d.day ? dateLong(`${d.day}T12:00:00`) : 'No date'}><h3>{d.day ? dateLong(`${d.day}T12:00:00`) : 'Before the story had a date'}</h3>
                    {d.places.map(p => <div key={p.key}>{p.name && <h4>{p.name}</h4>}<ul>{p.entries.map(draw)}</ul></div>)}</section>)}
            {win && win !== 'failed' && win.earlier > 0 && <button type="button" onClick={() => more('before')}>Show older ({win.earlier.toLocaleString('en-US')} more)</button>}
        </div>
    );
}
function Entry({ x, part, open, set, only, who, source, note }: { x: Lived; part: 'lived' | 'known'; open: boolean; set: (open: boolean) => void; only: (who: string) => void; who: string | null; source: (line: string) => void; note: (id: string) => void }) {
    const time = x.at && whenOf(x.at), folded = x.private && !open;
    return (
        <li data-testid="entry" data-entry={x.id}><details open={open} onToggle={e => set(e.currentTarget.open)}><summary>{folded ? <span className="muted">Something private</span> : x.text}<span className="muted small under">{[part === 'known' ? KIND[x.kind] : null, part === 'known' ? x.how : null, part === 'known' ? time : time?.split(', ').at(-1)].filter(Boolean).join(' · ')}</span></summary>
            {open && <>
                {x.who.filter(w => w.id !== who).length > 0 && <div className="row">{x.who.filter(w => w.id !== who).map(w => <button key={w.id} type="button" className="quiet" onClick={() => only(w.id)}>Only with {w.name}</button>)}</div>}
                <From source={x.source} show={source} />
                {x.source.line && <button type="button" className="quiet" data-thing={`new:${x.source.line}`} onClick={() => note(`new:${x.source.line}`)}>Write a note about it</button>}
            </>}
        </details></li>
    );
}

// ---------- private notes ----------
const firstWords = (n: Pick<Note, 'text' | 'quote'>) => n.text.split('\n')[0] || (n.quote ? `“${n.quote}”` : 'A line on another branch');
function NoteRow({ n, open }: { n: Note; open: (id: string) => void }) {
    return (
        <li data-testid="note"><button type="button" className="thing" data-thing={n.id} onClick={() => open(n.id)}><strong className="cut">{firstWords(n)}</strong>
            <span className="muted small under">{[n.pinned && 'Pinned', n.line && (n.text ? 'About a line' : 'Marked line'), n.remind && !n.done && `Reminder ${whenOf(n.remind)}`, n.told && (n.told.text === n.text ? 'The narrator knows' : 'The narrator knows the old words'), n.who.map(w => w.name).join(', '), n.tags.map(t => `#${t}`).join(' ')].filter(Boolean).join(' · ')}</span></button></li>
    );
}
function Notes({ j, open }: Page) {
    const [q, setQ] = useState(''), [tag, setTag] = useState(''), tags = [...new Set(j.notes.flatMap(n => n.tags))].sort((a, b) => a.localeCompare(b)), find = q.trim().toLowerCase();
    const fits = j.notes.filter(n => (!tag || n.tags.includes(tag)) && (!find || `${n.text} ${n.quote ?? ''} ${n.tags.join(' ')} ${n.who.map(w => w.name).join(' ')}`.toLowerCase().includes(find))), live = fits.filter(n => !n.done), done = fits.filter(n => n.done);
    return (
        <>
            <p className="muted small">Yours alone. The story, the narrator and anyone else in this story never see them. The narrator learns of one only when you tell it.</p>
            <button type="button" className="primary" data-thing="new" onClick={() => open('new')}>New note</button>
            {j.notes.length > 5 && <label className="field find">Find<input type="search" value={q} onChange={e => setQ(e.target.value)} placeholder="Words, a tag, a name" /></label>}
            {tags.length > 0 && <div className="row" role="group" aria-label="Which tag">{['', ...tags].map(t => <button key={t} type="button" aria-pressed={tag === t} onClick={() => setTag(t)}>{t || 'All'}</button>)}</div>}
            {!fits.length && <p className="muted">{j.notes.length ? 'Nothing fits.' : 'No notes yet. You can also mark a line of the story from its options.'}</p>}
            <ul aria-label="Your notes">{[...live.filter(n => n.pinned), ...live.filter(n => !n.pinned)].map(n => <NoteRow key={n.id} n={n} open={open} />)}</ul>
            {done.length > 0 && <details><summary>Done ({done.length})</summary><ul>{done.map(n => <NoteRow key={n.id} n={n} open={open} />)}</ul></details>}
        </>
    );
}

type Draft = { id: string; rev: number; text: string; tags: string; who: string[]; line: string | null; remind: string; pinned: boolean; done: boolean };
const draftOf = (n: Note): Draft => ({ id: n.id, rev: n.rev, text: n.text, tags: n.tags.join(', '), who: n.who.map(w => w.id), line: n.line, remind: n.remind?.slice(0, 16) ?? '', pinned: n.pinned, done: n.done });
const tagsOf = (x: string) => [...new Set(x.split(',').map(t => t.trim().replace(/^#/, '')).filter(Boolean))];

function NotePage({ id, j, s, client, account, said, back, saved, gone, source }: { id: string; j: JournalView; s: StoryState; client: StoryClient; account: string; said: ReactNode; back: () => void; saved: (id: string, fresh: boolean) => void; gone: () => void; source: (line: string) => void }) {
    const fresh = id === 'new' || id.startsWith('new:'), line = id.startsWith('new:') ? id.slice(4) : null, story = s.story!.id, key = `cn2.10:note:${JSON.stringify([account, story, id])}`, head = useRef<HTMLHeadingElement>(null);
    const now = j.notes.find(n => n.id === id) ?? null, base = now ? draftOf(now) : null;
    const [d, setD] = useState<Draft | null>(() => { try { const v = JSON.parse(localStorage.getItem(key) ?? 'null') as Draft | null; if (v && typeof v.text === 'string' && typeof v.id === 'string') return v; } catch { /* there is none */ } return fresh ? { id: crypto.randomUUID(), rev: 0, text: '', tags: '', who: [], line, remind: '', pinned: false, done: false } : null; });
    const [sure, setSure] = useState(false), [busy, setBusy] = useState(false), [word, setWord] = useState<{ text: string; bad: boolean } | null>(null), [theirs, setTheirs] = useState<Note | null>(null);
    useLayoutEffect(() => { head.current?.focus({ preventScroll: true }); }, []);
    const x = d ?? base, top = <button type="button" className="icon" aria-label="Back" onClick={back}><Icon name="before" /></button>;
    // Saved here, and read again since: from now on it is what the server has.
    const settled = !fresh && !!d && !!base && JSON.stringify(d) === JSON.stringify(base);
    useEffect(() => { if (settled) setD(null); }, [settled]);
    if (!x) return <div className="here thread"><div className="thread-head">{top}<h3 id="note" ref={head} tabIndex={-1}>This note is not here any more</h3></div></div>;
    const write = (v: string | null) => { try { if (v === null) localStorage.removeItem(key); else localStorage.setItem(key, v); } catch { /* it is still on the page */ } };
    const drop = () => { write(null); setD(null); setTheirs(null); };
    const put = (p: Partial<Draft>) => { const next = { ...x, ...p }; setD(next); setWord(null); write(JSON.stringify(next)); };
    const changed = fresh ? !!(x.text.trim() || x.line) : !!base && JSON.stringify({ ...x, rev: 0 }) !== JSON.stringify({ ...base, rev: 0 }), quote = now?.quote ?? s.messages.find(m => m.id === x.line)?.text ?? null;
    const save = async (rev = x.rev) => {
        setBusy(true); setWord(null);
        try {
            const n = await saveNote(story, x.id, { rev, text: x.text.trim(), tags: tagsOf(x.tags), who: x.who, line: x.line, remind: x.remind || null, pinned: x.pinned, done: x.done });
            write(null); setTheirs(null); setWord({ text: 'Saved.', bad: false });
            if (fresh) saved(n.id, true); else { setD(draftOf(n)); saved(n.id, false); }
        } catch (e) {
            const other = e instanceof ApiError && e.status === 409 ? e.body?.['note'] as Note | undefined : undefined;
            if (other) setTheirs(other); else setWord({ text: e instanceof ApiError && e.body ? e.body.message : 'It could not be saved. What you wrote is kept on this device.', bad: true });
        } finally { setBusy(false); }
    };
    const may = mayChange(s), blocked = isBlocked(s), tell = (how: 'when' | 'always' | null) => void client.world({ op: 'tell', note: x.id, how }), people = [...j.people, ...(now?.who ?? []).filter(w => !j.people.some(p => p.id === w.id))];
    return (
        <div className="here thread note-page">
            <div className="thread-head">{top}<h3 id="note" ref={head} tabIndex={-1}>{fresh ? 'New note' : 'Note'}</h3></div>
            {said}
            {x.line && <blockquote className="prose sample">{quote ? <span>{quote.length > 160 ? `${quote.slice(0, 159)}…` : quote}</span> : <span className="muted">The line it marks is not on this branch.</span>}{quote && <button type="button" className="quiet" onClick={() => source(x.line!)}>Show it in the story</button>}</blockquote>}
            <form className="note-form" onSubmit={e => { e.preventDefault(); void save(); }}>
                <label>Your words<textarea className="edit" rows={6} maxLength={8000} value={x.text} onChange={e => put({ text: e.target.value })} /></label>
                <label className="field">Tags<input value={x.tags} placeholder="plan, clue" onChange={e => put({ tags: e.target.value })} /></label>
                <label className="field">Remind me<input type="datetime-local" value={x.remind} onChange={e => put({ remind: e.target.value })} /></label>
                <p className="muted small">In story time. It is listed under Ahead.</p>
                {people.length > 0 && <details><summary>About {x.who.length ? people.filter(p => x.who.includes(p.id)).map(p => p.name).join(', ') : 'nobody in particular'}</summary>{people.map(p => <label key={p.id} className="check"><input type="checkbox" checked={x.who.includes(p.id)} onChange={e => put({ who: e.target.checked ? [...x.who, p.id] : x.who.filter(w => w !== p.id) })} /> {p.name}</label>)}</details>}
                <label className="check"><input type="checkbox" checked={x.pinned} onChange={e => put({ pinned: e.target.checked })} /> Pinned</label>
                <label className="check"><input type="checkbox" checked={x.done} onChange={e => put({ done: e.target.checked })} /> Done</label>
                <div className="row"><button type="submit" className="primary" disabled={busy || !changed || (!x.text.trim() && !x.line)}>Save</button>{!fresh && changed && <button type="button" className="quiet" onClick={() => { drop(); setWord(null); }}>Leave it as it was</button>}</div>
                <p role="status" className={word?.bad ? 'warn' : 'muted small'}>{word?.text ?? (changed && d ? 'Not saved yet. Kept on this device.' : '')}</p>
            </form>
            {theirs && <div role="alert" className="warn stack"><p>This note was changed somewhere else since. It now says:</p><p className="prose">{theirs.text || 'No words'}</p><div className="row"><button type="button" onClick={() => void save(theirs.rev)}>Save mine over it</button><button type="button" onClick={() => { drop(); saved(theirs.id, false); }}>Take that one</button></div></div>}
            {!fresh && now && <section aria-labelledby="telling" className="stack"><h4 id="telling">The narrator</h4>
                {!now.told && <p className="muted small">The narrator does not know this note. Told, its words become something the story remembers, on this branch, and anyone in the story could come to speak of it.</p>}
                {now.told && <p className="muted small">{now.told.text === now.text ? (now.told.always ? 'The narrator always has this in mind.' : 'The narrator recalls this when it matters.') : <>The narrator still knows the old words: “{now.told.text}”</>}</p>}
                {!j.canTell && !now.told && <p className="muted small">This story has no memory to tell it to. The owner can add “memory” under Modules.</p>}
                {may && changed && <p className="muted small">Save it first.</p>}
                {may && (j.canTell || now.told) && <div className="row">
                    {now.text && now.told && now.told.text !== now.text && <button type="button" disabled={blocked || changed} onClick={() => tell(now.told!.always ? 'always' : 'when')}>Tell the new words</button>}
                    {now.text && (!now.told || now.told.always) && <button type="button" disabled={blocked || changed} onClick={() => tell('when')}>{now.told ? 'Only when it matters' : 'Tell it, for when it matters'}</button>}
                    {now.text && !now.told?.always && <button type="button" disabled={blocked || changed} onClick={() => tell('always')}>{now.told ? 'Always in mind' : 'Tell it, always in mind'}</button>}
                    {now.told && <button type="button" disabled={blocked} onClick={() => tell(null)}>Let the narrator forget it</button>}</div>}
            </section>}
            {!fresh && now && <section aria-labelledby="note-end" className="stack"><h4 id="note-end">Delete</h4>
                {now.told && <p className="muted small">The narrator would still know it. Let it forget first if it should not.</p>}
                {sure ? <div className="row"><button type="button" disabled={busy} onClick={() => { setBusy(true); deleteNote(story, x.id).then(() => { drop(); gone(); }, () => { setBusy(false); setWord({ text: 'It could not be deleted. Try again.', bad: true }); }); }}>Yes, delete it for good</button><button type="button" className="quiet" onClick={() => setSure(false)}>Keep it</button></div>
                    : <button type="button" onClick={() => setSure(true)}>Delete this note</button>}</section>}
        </div>
    );
}
