// The world (P10.2-4, UX09.07): what is said in public and how sure it is, what is shut, public dates beside the
// character's own, and what this account follows; and skipping ahead. Reading takes no time in the story. Everything here
// is what the character can know: what is private is not in the answer of the server at all.
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import type { AroundView, ComingUp, DateKnown, LineKnown, MatterKnown, SkipState, VersionKnown } from '@cn2/contracts';
import type { StoryClient, StoryState } from '../protocol/story.ts';
import { ApiError, readAround, readSkip, saveNote, setAround, startSkip, stopSkip } from '../protocol/api.ts';
import { Icon } from '../shell/icons.tsx';
import type { PanelId } from '../shell/places.ts';
import type { Prefs } from '../shell/prefs.ts';
import { dateLong, timeOf } from '../story/when.ts';
import { useLoaded } from './loaded.ts';
import { From, whenOf } from './Source.tsx';

const PARTS = ['near', 'following', 'calendar', 'news'] as const;
type Part = (typeof PARTS)[number];
const NAME: Record<Part, string> = { near: 'Nearby', following: 'Following', calendar: 'Calendar', news: 'News' };
const AS: Record<VersionKnown['as'], string> = { announced: 'Announced', reported: 'Reported', rumour: 'Rumour, unconfirmed', seen: 'You saw it', talk: 'Said in town' };
const CHANGE: Record<NonNullable<VersionKnown['change']>, string> = { update: 'Updated', correction: 'Corrected', dispute: 'Disputed', retraction: 'Taken back' };
const OWN: Record<ComingUp['kind'], string> = { plan: 'Your plan', meeting: 'Your meeting', goal: 'Your goal', request: 'Request', sponsor: 'Sponsor', post: 'Post', bill: 'Bill', debt: 'Debt', loan: 'On loan', note: 'Your note' };
const isBlocked = (s: StoryState) => s.status !== 'live' || !!s.pending || !!s.sent;
const labels = (v: VersionKnown) => [v.change && CHANGE[v.change], AS[v.as]].filter(Boolean).join(' · ');
const plus = (at: string, minutes: number) => new Date(Date.parse(`${at}Z`) + minutes * 60_000).toISOString().slice(0, 19);
const span = (from: string | null, to: string | null) => (from && to ? `${whenOf(from)} to ${from.slice(0, 10) === to.slice(0, 10) ? timeOf(to) : whenOf(to)}` : from ? `from ${whenOf(from)}` : to ? `until ${whenOf(to)}` : '');
const hour = (hm: string) => timeOf(`2000-01-01T${hm}:00`);

type Ways = { go: (panel: PanelId, id: string) => void; ask: (words: string) => void; source: (line: string) => void; /** What this story shares with the owner's others; null for anyone else. */ shared: (() => void) | null };
export function WorldPage({ s, client, account, to, notice, open, back, looked, news, quiet, ...ways }: Ways & {
    s: StoryState; client: StoryClient; account: string; /** A matter's page, or `skip`. */ to: string | null; notice: boolean; open: (id: string) => void; back: () => void; /** What was new has been seen. */ looked: () => void;
    news: Prefs['news']; quiet: (n: Prefs['news']) => void;
}) {
    const key = `cn2.10:world:${JSON.stringify([account, s.story!.id, s.branch])}`, [part, setPart] = useState<Part>(() => { try { const p = sessionStorage.getItem(key); return PARTS.includes(p as Part) ? p as Part : 'near'; } catch { return 'near'; } });
    const [times, setTimes] = useState(0), got = useLoaded<AroundView>(s, client, 'around', () => readAround(s.story!.id), times);
    // What was read last stays on the page when it cannot be read again, with when that was.
    const last = useRef<{ v: AroundView; at: Date } | null>(null), fresh = useRef(new Set<string>()), told = useRef(new Set<string>());
    if (got && typeof got === 'object' && last.current?.v !== got) { last.current = { v: got, at: new Date() }; for (const id of got.fresh) fresh.current.add(id); }
    const v = last.current?.v, story = s.story!.id;
    useEffect(() => {
        const ids = v?.matters.flatMap(m => m.versions.map(x => x.id)).filter(id => !told.current.has(id)) ?? [];
        if (!v || (!ids.length && told.current.size)) return;
        // Not kept: then it is new again the next time, which loses nothing.
        setAround(story, { seen: ids }).then(() => { for (const id of ids) told.current.add(id); told.current.add(''); looked(); }, () => undefined);
    }, [v, story, looked]);
    const again = useCallback(() => setTimes(n => n + 1), []);
    if (!v) return got === 'failed' || got === 'gone' ? <p>What goes on in the world could not be loaded. <button type="button" onClick={() => { client.reload(); again(); }}>Try again</button></p> : <p className="muted">One moment</p>;
    const stale = (got === 'failed' || s.status === 'offline') && <p role="status" className="warn">This is as it was at {last.current!.at.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })} and may be out of date. <button type="button" onClick={() => { client.reload(); again(); }}>Try again</button></p>;
    const said = <>{notice && s.notice && <p role="status" className="warn">{s.notice}</p>}{stale}</>;
    const page: Page = { s, client, v, fresh: fresh.current, open, again, ...ways };
    if (to === 'skip') return <SkipPage {...page} said={said} back={back} />;
    if (to !== null) return <MatterPage key={to} {...page} id={to} said={said} back={back} />;
    if (!v.you || !v.at) return <p className="muted">{v.you ? 'The story has no date and time yet.' : 'The story has not said who you play.'}</p>;
    return (
        <div className="here things world">
            {said}
            <div className="row parts" role="group" aria-label="Part of the world">{PARTS.map(p => <button key={p} type="button" aria-pressed={part === p} onClick={() => { setPart(p); try { sessionStorage.setItem(key, p); } catch { /* it still applies until the page is closed */ } }}>{NAME[p]}</button>)}</div>
            {part === 'near' && <Near {...page} />}
            {part === 'following' && <Following {...page} />}
            {part === 'calendar' && <Calendar {...page} />}
            {part === 'news' && <News {...page} />}
            {part === 'near' && <details><summary>Marks for news</summary>
                <p className="muted small">Whatever is off here is off on your other devices too; the news stays on this page.</p>
                <label className="check"><input type="checkbox" checked={news.all && news.world} disabled={!news.all} onChange={e => quiet({ ...news, world: e.target.checked })} /> Mark news that touches your plans</label>
                {!news.all && <p className="muted small">All marks are off. They are turned on under Phone.</p>}
            </details>}
        </div>
    );
}
type Page = Ways & { s: StoryState; client: StoryClient; v: AroundView; fresh: ReadonlySet<string>; open: (id: string) => void; again: () => void };
const isNew = (m: MatterKnown, fresh: ReadonlySet<string>) => m.versions.some(x => fresh.has(x.id));

// ---------- the lists ----------
const Row = ({ m, p }: { m: MatterKnown; p: Page }) => {
    const n = m.versions[0]!;
    return (
        <li><button type="button" className="thing" data-thing={m.id} data-testid="matter" onClick={() => p.open(m.id)}>
            <strong>{n.headline}</strong>{isNew(m, p.fresh) && <span className="news">New</span>}
            <span className="under small muted">{labels(n)} · {whenOf(n.at)}{m.place && ` · ${m.place.name}`}{m.versions.length > 1 && ` · ${m.versions.length} reports`}</span>
            {m.affects.map(a => <span key={a.id} className="under small state late">{a.title}: {a.text}</span>)}
        </button></li>
    );
};
const Matters = ({ id, name, list, p }: { id: string; name: string; list: MatterKnown[]; p: Page }) => (list.length ? <section aria-labelledby={id}><h3 id={id}>{name}</h3><ul>{list.map(m => <Row key={m.id} m={m} p={p} />)}</ul></section> : null);
function useFollow(p: Page) {
    const [busy, setBusy] = useState(false);
    return { busy, on: (key: string) => p.v.follows.includes(key), set: async (key: string, on: boolean) => { setBusy(true); try { await setAround(p.s.story!.id, { follow: { key, on } }); p.again(); } catch { /* it is as it was: the button says so */ } finally { setBusy(false); } } };
}
function Follow({ p, k, what }: { p: Page; k: string; what: string }) {
    const f = useFollow(p), on = f.on(k);
    return <button type="button" aria-pressed={on} aria-label={`Follow ${what}`} disabled={f.busy} onClick={() => void f.set(k, !on)}>{on ? 'Following' : 'Follow'}</button>;
}
const shutWords = (x: { from: string; until: string | null; why: string }, now: string) => `${x.from > now ? `Closes ${whenOf(x.from)}` : 'Closed'}${x.until ? `, until ${whenOf(x.until)}` : x.from > now ? '' : ' until further notice'}${x.why ? `: ${x.why}` : ''}`;
const LineRow = ({ l, p }: { l: LineKnown; p: Page }) => (
    <li className="with" data-testid="line"><div className="thing plain"><strong>{l.name}</strong><span className="under small muted">{l.a.name} – {l.b.name}</span><span className={`under small${l.shut ? ' state late' : ' muted'}`}>{l.shut ? shutWords(l.shut, p.v.at!) : 'Running'}</span></div><Follow p={p} k={`line:${l.id}`} what={l.name} /></li>
);
function Near(p: Page) {
    const { v } = p, plans = v.matters.filter(m => m.affects.length), since = v.matters.filter(m => isNew(m, p.fresh) && !plans.includes(m)).slice(0, 10), near = v.matters.filter(m => m.near && !plans.includes(m) && !since.includes(m)).slice(0, 15);
    const today = v.dates.filter(d => d.day === v.at!.slice(0, 10) && (d.near || !d.place)), lines = v.lines.filter(l => l.near), shut = v.shut.filter(x => x.near), nothing = !plans.length && !since.length && !near.length && !today.length && !lines.length && !shut.length;
    return (
        <>
            {p.s.story!.role !== 'viewer' && <div className="row"><button type="button" data-thing="skip" onClick={() => p.open('skip')}>Skip ahead</button>{p.shared && <button type="button" className="quiet" data-thing="shared" onClick={p.shared}>Share this world</button>}</div>}
            <Matters id="plans" name="Touches your plans" list={plans} p={p} />
            <Matters id="since" name="Since you last looked" list={since} p={p} />
            {today.length > 0 && <section aria-labelledby="today"><h3 id="today">Today</h3><ul>{today.map(d => <PublicDate key={d.id} d={d} p={p} />)}</ul></section>}
            <Matters id="around" name="Around here" list={near} p={p} />
            {shut.length > 0 && <section aria-labelledby="shut"><h3 id="shut">Closed</h3><ul>{shut.map(x => <li key={x.place.id} className="with"><button type="button" className="thing" data-thing={x.place.id} onClick={() => p.go('map', x.place.id)}><strong>{x.place.name}</strong><span className="under small">{shutWords(x, v.at!)}</span></button><Follow p={p} k={`place:${x.place.id}`} what={x.place.name} /></li>)}</ul></section>}
            {lines.length > 0 && <section aria-labelledby="lines"><h3 id="lines">Lines from here</h3><ul>{lines.map(l => <LineRow key={l.id} l={l} p={p} />)}</ul></section>}
            {nothing && <p className="muted">Nothing you have heard of near here.</p>}
        </>
    );
}
function Following(p: Page) {
    const { v } = p, has = (k: string) => v.follows.includes(k), lines = v.lines.filter(l => has(`line:${l.id}`)), dates = v.dates.filter((d, i) => has(`event:${d.event}`) && v.dates.findIndex(x => x.event === d.event) === i);
    const matters = v.matters.filter(m => has(`matter:${m.id}`) || (m.line && has(`line:${m.line.id}`)) || (m.place && has(`place:${m.place.id}`))), names = new Map([...v.matters.flatMap(m => (m.place ? [m.place] : [])), ...v.shut.map(x => x.place), ...v.dates.flatMap(d => (d.place ? [d.place] : []))].map(x => [x.id, x]));
    const places = [...names.values()].filter(x => has(`place:${x.id}`));
    if (!lines.length && !dates.length && !matters.length && !places.length) return <p className="muted">You follow nothing yet. Follow a line, a place, a date or a piece of news to find it here.</p>;
    return (
        <>
            <Matters id="followed" name="News of it" list={matters} p={p} />
            {lines.length > 0 && <section aria-labelledby="f-lines"><h3 id="f-lines">Lines</h3><ul>{lines.map(l => <LineRow key={l.id} l={l} p={p} />)}</ul></section>}
            {places.length > 0 && <section aria-labelledby="f-places"><h3 id="f-places">Places</h3><ul>{places.map(x => { const c = v.shut.find(y => y.place.id === x.id); return <li key={x.id} className="with"><button type="button" className="thing" data-thing={x.id} onClick={() => p.go('map', x.id)}><strong>{x.name}</strong>{c && <span className="under small state late">{shutWords(c, v.at!)}</span>}</button><Follow p={p} k={`place:${x.id}`} what={x.name} /></li>; })}</ul></section>}
            {dates.length > 0 && <section aria-labelledby="f-dates"><h3 id="f-dates">Dates</h3><ul>{dates.map(d => <PublicDate key={d.id} d={d} p={p} day />)}</ul></section>}
        </>
    );
}
function News(p: Page) {
    const [find, setFind] = useState(''), [all, setAll] = useState(false), words = find.trim().toLowerCase(), hits = p.v.matters.filter(m => !words || m.versions.some(x => `${x.headline} ${x.text} ${x.by ?? ''} ${m.place?.name ?? ''}`.toLowerCase().includes(words)));
    return (
        <section aria-labelledby="all-news"><h3 id="all-news">What is being said</h3>
            <input type="search" className="narrow" aria-label="Find news" placeholder="Find news" value={find} onChange={e => setFind(e.target.value)} />
            <p className="muted small" role="status">{words ? `${hits.length} found` : ''}</p>
            {!hits.length && <p className="muted">{words ? 'Nothing you have heard says that.' : 'No news has reached you yet.'}</p>}
            <ul>{hits.slice(0, all ? undefined : 25).map(m => <Row key={m.id} m={m} p={p} />)}</ul>
            {!all && hits.length > 25 && <button type="button" onClick={() => setAll(true)}>Show all {hits.length}</button>}
        </section>
    );
}

// ---------- dates ----------
function PublicDate({ d, p, day }: { d: DateKnown; p: Page; day?: boolean }) {
    const at = `${d.day}T${d.from ?? '09:00'}:00`;
    return (
        <li data-testid="date"><details><summary><strong>{d.title}</strong>{d.off && <span className="state late"> Called off</span>}<span className="under small muted">{[day && dateLong(at), d.from ? `${hour(d.from)}${d.to ? ` to ${hour(d.to)}` : ''}` : 'All day', d.place?.name].filter(Boolean).join(' · ')}</span></summary>
            {(d.about || d.price) && <p>{[d.about, d.price && `Price: ${d.price}`].filter(Boolean).join(' ')}</p>}
            <div className="row"><Follow p={p} k={`event:${d.event}`} what={d.title} />{d.place && <button type="button" data-thing={d.place.id} onClick={() => p.go('map', d.place!.id)}>Show {d.place.name}</button>}<button type="button" onClick={() => p.ask(`I want to go to ${d.title}${d.place ? ` at ${d.place.name}` : ''}.`)}>Write about it</button></div>
            {!d.off && <Keep p={p} title={d.title} text={d.about} at={at} />}
        </details></li>
    );
}
function Calendar(p: Page) {
    const { v } = p, today = v.at!.slice(0, 10), end = plus(v.at!, 21 * 1440).slice(0, 10), days = new Map<string, { at: string; el: ReactNode }[]>(), late = v.coming.filter(c => c.at < v.at!), add = (day: string, at: string, el: ReactNode) => days.set(day, [...days.get(day) ?? [], { at, el }]);
    for (const d of v.dates) add(d.day, d.from ?? '', <PublicDate key={d.id} d={d} p={p} />);
    for (const c of v.coming) if (!late.includes(c) && c.at.slice(0, 10) <= end) add(c.at.slice(0, 10), c.at.slice(11, 16), <OwnDate key={`${c.kind} ${c.id}`} c={c} p={p} />);
    return (
        <>
            {late.length > 0 && <section aria-labelledby="late"><h3 id="late">Its time has passed</h3><ul>{late.map(c => <OwnDate key={`${c.kind} ${c.id}`} c={c} p={p} day />)}</ul></section>}
            {!days.size && <p className="muted">Nothing in the next three weeks that you know of.</p>}
            {[...days].sort(([a], [b]) => a.localeCompare(b)).map(([day, list]) => <section key={day} aria-labelledby={`d-${day}`}><h3 id={`d-${day}`}>{day === today ? 'Today, ' : ''}{dateLong(`${day}T00:00:00`)}</h3><ul>{[...list].sort((a, b) => a.at.localeCompare(b.at)).map(x => x.el)}</ul></section>)}
        </>
    );
}
function OwnDate({ c, p, day }: { c: ComingUp; p: Page; day?: boolean }) {
    const words = <><strong>{c.title}</strong><span className="under small muted">{[OWN[c.kind], day ? whenOf(c.at) : timeOf(c.at), c.place, c.who.length > 0 && `with ${c.who.map(w => w.name).join(', ')}`].filter(Boolean).join(' · ')}</span>{c.state === 'waiting' && <span className="under small state waiting">Waiting for your answer</span>}{c.notes.map(n => <span key={n} className="under small state late">{n}</span>)}</>;
    const to: [PanelId, string] | null = c.kind === 'note' ? ['journal', c.id] : c.open ? [c.open.panel, c.open.id] : null;
    return <li data-testid="own-date">{to ? <button type="button" className="thing" data-thing={to[1]} data-region={c.id} onClick={() => p.go(...to)}>{words}</button> : <div className="thing plain">{words}</div>}</li>;
}
/** Kept in the journal: to read again, or to be reminded of at a time in the story. */
function Keep({ p, title, text, at }: { p: Page; title: string; text: string; at: string }) {
    const [when, setWhen] = useState(at.slice(0, 16)), [state, setState] = useState<'' | 'busy' | 'kept' | 'set' | 'failed'>(''), id = useRef<Record<string, string>>({});
    const keep = async (remind: string | null) => {
        setState('busy');
        // One note for each of the two, however often the button is pressed.
        const n = id.current[remind ?? ''] ??= crypto.randomUUID();
        try { await saveNote(p.s.story!.id, n, { rev: 0, text: [title, text].filter(Boolean).join('\n'), tags: ['world'], who: [], line: null, remind, pinned: false, done: false }); setState(remind ? 'set' : 'kept'); p.again(); } catch { setState('failed'); }
    };
    return (
        <div className="note-form">
            <label className="field">Remind me<input type="datetime-local" value={when} onChange={e => { setWhen(e.target.value); setState(''); }} /></label>
            <div className="row"><button type="button" disabled={!when || state === 'busy' || state === 'set'} onClick={() => void keep(when)}>Set the reminder</button><button type="button" disabled={state === 'busy' || state === 'kept'} onClick={() => void keep(null)}>Save to your notes</button></div>
            <p role="status" className="small">{state === 'kept' ? 'Saved among your notes in the journal.' : state === 'set' ? 'It is in your journal and your calendar.' : state === 'failed' ? 'It could not be saved. Try again.' : ''}</p>
        </div>
    );
}

// ---------- one matter ----------
function Version({ x, p, first }: { x: VersionKnown; p: Page; first?: boolean }) {
    return (
        <>
            {!first && <strong>{x.headline}</strong>}
            {x.text && <p>{x.text}</p>}
            <dl className="facts small">
                <div><dt>How sure</dt><dd>{labels(x)}{x.by && `, by ${x.by}`}{x.from && ` (heard from ${x.from})`}</dd></div>
                {(x.starts || x.ends) && <div><dt>When it is</dt><dd>{span(x.starts, x.ends)}</dd></div>}
                <div><dt>Made public</dt><dd>{whenOf(x.at)}</dd></div>
                {x.learned && <div><dt>Reached you</dt><dd>{whenOf(x.learned)}</dd></div>}
            </dl>
            <From source={x.source} show={p.source} />
        </>
    );
}
function MatterPage({ id, said, back, ...p }: Page & { id: string; said: ReactNode; back: () => void }) {
    const m = p.v.matters.find(x => x.id === id), head = useRef<HTMLHeadingElement>(null);
    useLayoutEffect(() => { head.current?.focus({ preventScroll: true }); }, []);
    const top = <button type="button" className="quiet" onClick={back}><Icon name="before" />Back to the world</button>;
    if (!m) return <>{top}<h3 id="matter" ref={head} tabIndex={-1}>This is not in the news any more</h3></>;
    const [n, ...before] = m.versions as [VersionKnown, ...VersionKnown[]], line = m.line && p.v.lines.find(l => l.id === m.line!.id);
    return (
        <div className="here things world">
            {top}{said}
            <h3 id="matter" ref={head} tabIndex={-1}>{n.headline}</h3>
            <Version x={n} p={p} first />
            {m.affects.length > 0 && <section aria-labelledby="affects"><h4 id="affects">What it does to your plans</h4><ul>{m.affects.map(a => { const c = p.v.coming.find(x => x.id === a.id); return <li key={a.id}>{c?.open ? <button type="button" className="thing" data-thing={c.open.id} onClick={() => p.go(c.open!.panel, c.open!.id)}><strong>{a.title}</strong><span className="under small">{whenOf(a.at)}</span><span className="under small state late">{a.text}</span></button> : <div className="thing plain"><strong>{a.title}</strong><span className="under small">{whenOf(a.at)}</span><span className="under small state late">{a.text}</span></div>}</li>; })}</ul></section>}
            {line && <ul><LineRow l={line} p={p} /></ul>}
            <div className="row"><Follow p={p} k={`matter:${m.id}`} what="this news" />
                {[m.place, line?.a, line?.b].filter(x => !!x).map(x => <button key={x.id} type="button" data-thing={x.id} onClick={() => p.go('map', x.id)}>Show {x.name}</button>)}
                <button type="button" onClick={() => p.ask(`I bring up the news: ${n.headline}.`)}>Write about it</button></div>
            <Keep p={p} title={n.headline} text={n.text} at={n.starts && n.starts > p.v.at! ? n.starts : n.ends && n.ends > p.v.at! ? n.ends : plus(p.v.at!, 60)} />
            {before.length > 0 && <section aria-labelledby="before"><h4 id="before">What was said before</h4><ol className="versions" data-testid="versions">{before.map(x => <li key={x.id}><Version x={x} p={p} /></li>)}</ol></section>}
        </div>
    );
}

// ---------- skipping ahead ----------
function SkipPage({ said, back, ...p }: Page & { said: ReactNode; back: () => void }) {
    const { s, client, v } = p, story = s.story!.id, head = useRef<HTMLHeadingElement>(null), [got, setGot] = useState<SkipState['skip'] | 'failed' | undefined>(undefined), [times, setTimes] = useState(0);
    const [pick, setPick] = useState('morning'), [own, setOwn] = useState(''), [pages, setPages] = useState(false), [why, setWhy] = useState<string | null>(null), command = useRef<{ key: string; id: string } | null>(null);
    useLayoutEffect(() => { head.current?.focus({ preventScroll: true }); }, []);
    const running = !!got && got !== 'failed' && (got.state === 'waiting' || got.state === 'running');
    useEffect(() => {
        let on = true; const read = () => readSkip(story).then(x => { if (on) setGot(x.skip); }, () => { if (on) setGot(g => g ?? 'failed'); });
        void read(); const t = running ? setInterval(() => void read(), 1500) : 0;
        return () => { on = false; clearInterval(t); };
    }, [story, s.head, running, times]);
    const now = v.at, next = v.coming.find(c => now && c.at > now && c.at <= plus(now, 525_600));
    const choices: Array<[string, string, string]> = now ? [['morning', 'Until tomorrow morning', `${plus(now, 1440).slice(0, 10)}T08:00`], ...(next ? [['next', `Until “${next.title}”`, next.at.slice(0, 16)] as [string, string, string]] : []), ['three', 'Three days', plus(now, 3 * 1440).slice(0, 16)], ['week', 'A week', plus(now, 7 * 1440).slice(0, 16)]] : [];
    const until = pick === 'own' ? own : choices.find(c => c[0] === pick)?.[2] ?? '', ok = !!now && !!until && `${until}:00` > now, passed = ok ? v.coming.filter(c => c.at > now && c.at < `${until}:00`) : [];
    const go = async () => {
        // The same skip asked for again, after no answer, is the same skip.
        const key = JSON.stringify([s.head, until, pages]); if (command.current?.key !== key) command.current = { key, id: crypto.randomUUID() };
        try { setGot((await startSkip(story, { commandId: command.current.id, expectedHead: s.head, to: until, pages: pages && v.pages })).skip); setWhy(null); command.current = null; } catch (e) { setWhy(e instanceof ApiError ? e.message : 'The server did not answer. Try again: it is not done twice.'); }
    };
    const stop = async () => { try { setGot((await stopSkip(story)).skip); setWhy(null); } catch (e) { setWhy(e instanceof ApiError ? e.message : 'The server did not answer. Try again.'); setTimes(n => n + 1); } };
    const done = got && got !== 'failed' && !running ? got : null, did = done && [done.did.accepted && `${done.did.accepted} taken on`, done.did.sent && `${done.did.sent} sent`, done.did.paid && `${done.did.paid} ${done.did.paid === 1 ? 'payment' : 'payments'} made`].filter(Boolean).join(', ');
    return (
        <div className="here things world">
            <button type="button" className="quiet" onClick={back}><Icon name="before" />Back to the world</button>
            <h3 id="matter" ref={head} tabIndex={-1}>Skip ahead</h3>
            {said}{why && <p role="alert" className="warn">{why}</p>}
            {got === undefined && <p className="muted">One moment</p>}
            {got === 'failed' && <p>It could not be read whether time is being skipped. <button type="button" onClick={() => { setGot(undefined); setTimes(times + 1); }}>Try again</button></p>}
            {!now && <p className="muted">The story has no date and time yet.</p>}
            {running && got && <section className="trip" data-testid="skipping" aria-labelledby="skipping"><h3 id="skipping">Time is passing</h3>
                <progress aria-label="How far it is" max={Date.parse(got.to) - Date.parse(got.from)} value={Date.parse(got.now) - Date.parse(got.from)} />
                <p>It is {whenOf(got.now)}. It goes on to {whenOf(got.to)}.</p><p className="muted small">You can leave this page. Writing in the story ends it where it is.</p>
                <div className="row"><button type="button" onClick={() => void stop()}>Stop here</button></div></section>}
            {done && done.now > done.from && <section aria-labelledby="skipped" data-testid="skipped"><h4 id="skipped">The last skip</h4>
                <p role="status">{done.state === 'done' ? `From ${whenOf(done.from)} to ${whenOf(done.to)}.` : `It began at ${whenOf(done.from)} and stopped before ${whenOf(done.to)}${done.why === 'the story was changed meanwhile' ? ', because the story went on' : ''}.`}{did && ` On your pages: ${did}.`}</p>
                <div className="row"><button type="button" disabled={isBlocked(s)} onClick={() => void client.before(Number(/^s(\d+)/.exec(done.before)![1]))}>Go back to before it</button></div><p className="muted small">That starts a new branch there. This one stays under Branches.</p></section>}
            {!running && got !== undefined && got !== 'failed' && now && <form onSubmit={e => { e.preventDefault(); void go(); }}>
                <p className="muted small">Time passes day by day, as if you had played it: what is due happens, people live their lives, and news arrives. Nothing is written into the story for it.</p>
                <fieldset><legend>How far</legend>{choices.map(([k, name, at]) => <label key={k} className="check route"><input type="radio" name="far" checked={pick === k} onChange={() => setPick(k)} /><span><strong>{name}</strong><span className="under small muted">{whenOf(`${at}:00`)}</span></span></label>)}
                    <label className="check route"><input type="radio" name="far" checked={pick === 'own'} onChange={() => setPick('own')} /><span><strong>Another time</strong></span></label></fieldset>
                {pick === 'own' && <label className="field">Until<input type="datetime-local" min={now.slice(0, 16)} value={own} onChange={e => setOwn(e.target.value)} /></label>}
                {passed.length > 0 && <div className="trip" role="group" aria-label="Goes by without you"><strong>These go by without you</strong><ul>{passed.slice(0, 8).map(c => <li key={`${c.kind} ${c.id}`}>{c.title}, {whenOf(c.at)}</li>)}</ul>{passed.length > 8 && <p className="small">And {passed.length - 8} more.</p>}</div>}
                {v.pages && <><label className="check"><input type="checkbox" checked={pages} onChange={e => setPages(e.target.checked)} /> Keep my pages going</label><p className="muted small">Paid requests for something made are taken on and sent, and what you owe is paid. Calls, meetups, sponsors and filming are left for you.</p></>}
                <div className="row"><button type="submit" className="primary" disabled={!ok || isBlocked(s)}>{ok ? `Skip to ${whenOf(`${until}:00`)}` : 'Skip'}</button></div>
            </form>}
        </div>
    );
}
