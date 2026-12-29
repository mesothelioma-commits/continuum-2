// The map (P10.2-4, UX09.06): the places the character has found, as a list that is always there and a drawing beside it
// where there is something to draw, and going to one of them. The list says all the drawing does. What a trip means is
// said before leaving, in the server's words for the story as it stands; a trip under way can be left and gone on with.
import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import type { MapView, PlaceKnown, RouteKnown, RoutesView, TripKnown } from '@cn2/contracts';
import type { StoryClient, StoryState } from '../protocol/story.ts';
import { readMap, readRoutes } from '../protocol/api.ts';
import { Icon } from '../shell/icons.tsx';
import { timeOf } from '../story/when.ts';
import { useLoaded } from './loaded.ts';
import { usd } from './Pages.tsx';

type Prefer = 'fast' | 'cheap' | RouteKnown['kind'];
const PREFER: Record<Prefer, string> = { fast: 'The fastest', cheap: 'The cheapest', walk: 'On foot', bike: 'Bike', bus: 'Bus', rideshare: 'A ride', ferry: 'Ferry', vehicle: 'Your own vehicle' };
type Kept = { drawing: boolean | null; prefer: Prefer };
/** How this account likes its maps, on this device. */
function useLiking(account: string) {
    const key = `cn2.10:map:${account}`;
    const [now, set] = useState<Kept>(() => { try { const v = JSON.parse(localStorage.getItem(key) ?? 'null') as Partial<Kept> | null; return { drawing: typeof v?.drawing === 'boolean' ? v.drawing : null, prefer: v?.prefer && Object.hasOwn(PREFER, v.prefer) ? v.prefer : 'fast' }; } catch { return { drawing: null, prefer: 'fast' }; } });
    return [now, (p: Partial<Kept>) => { const next = { ...now, ...p }; set(next); try { localStorage.setItem(key, JSON.stringify(next)); } catch { /* it still applies until the page is closed */ } }] as const;
}
const minutes = (n: number) => (n < 60 ? `${n} minute${n === 1 ? '' : 's'}` : `${Math.floor(n / 60)} h${n % 60 ? ` ${n % 60} min` : ''}`);
const inside = (p: PlaceKnown) => p.path.map(x => x.name).join(', ');
const isBlocked = (s: StoryState) => s.status !== 'live' || !!s.pending || !!s.sent;

type Props = {
    s: StoryState; client: StoryClient; account: string; wide: boolean; /** The place whose page is open. */ to: string | null; notice: boolean; open: (id: string) => void; /** Another place's page in place of this one. */ turn: (id: string) => void; back: () => void;
    person: (id: string) => void; ask: (words: string) => void;
};
export function MapPage({ s, client, account, wide, to, notice, open, turn, back, person, ask }: Props) {
    const [liking, like] = useLiking(account), [times, setTimes] = useState(0), [find, setFind] = useState(''), [lit, setLit] = useState<string | null>(null);
    const got = useLoaded<MapView>(s, client, 'map', () => readMap(s.story!.id), times);
    if (got === 'failed' || got === 'gone') return <p>The map could not be loaded. <button type="button" onClick={() => { client.reload(); setTimes(times + 1); }}>Try again</button></p>;
    if (!got) return <p className="muted">One moment</p>;
    const said = notice && s.notice && <p role="status" className="warn">{s.notice}</p>, may = s.story!.role !== 'viewer', blocked = isBlocked(s);
    if (to !== null) return <PlacePage key={to} {...{ s, client, m: got, id: to, said, may, blocked, turn, back, person, ask, prefer: liking.prefer }} setPrefer={p => like({ prefer: p })} />;
    if (!got.places.length) return <p className="muted">{got.you ? 'You know of no places yet.' : 'The story has not said who you play.'}</p>;
    const here = got.places.find(p => p.here === 'at'), next = got.places.filter(p => p.move), words = find.trim().toLowerCase();
    const hits = got.places.filter(p => p !== here && (words ? `${p.name} ${inside(p)} ${p.sort}`.toLowerCase().includes(words) : !p.move)), drawn = drawings(got), show = drawn.length > 0 && (liking.drawing ?? wide);
    const row = (p: PlaceKnown) => <PlaceRow key={p.id} p={p} open={open} light={setLit} />;
    return (
        <div className="here things map">
            {said}
            {got.trip && <Trip t={got.trip} at={got.at} {...{ client, may, blocked }} />}
            {here && <section aria-labelledby="you-are"><h3 id="you-are">You are here</h3><ul><li>{row(here)}</li></ul></section>}
            {drawn.length > 0 && <div className="row"><button type="button" aria-pressed={show} onClick={() => like({ drawing: !show })}>Show the drawing</button></div>}
            {show && <Drawing key={s.head} all={drawn} m={got} lit={lit} open={open} />}
            {next.length > 0 && !words && <section aria-labelledby="next-to"><h3 id="next-to">Right next to you</h3><ul>{next.map(p => <li key={p.id} className="next">{row(p)}{may && <Move p={p} {...{ client, blocked }} />}</li>)}</ul></section>}
            <section aria-labelledby="known-places"><h3 id="known-places">{words ? 'Found' : 'Places you know'}</h3>
                <input type="search" className="narrow" aria-label="Find a place" placeholder="Find a place" value={find} onChange={e => setFind(e.target.value)} />
                <p className="muted small" role="status">{words ? `${hits.length} ${hits.length === 1 ? 'place' : 'places'}` : ''}</p>
                {!hits.length && <p className="muted">{words ? 'You know of no such place.' : 'Nowhere else yet.'}</p>}
                <ul>{hits.map(p => <li key={p.id}>{row(p)}</li>)}</ul>
            </section>
        </div>
    );
}
const PlaceRow = ({ p, open, light }: { p: PlaceKnown; open: (id: string) => void; light?: (id: string | null) => void }) => (
    <button type="button" className="thing" data-thing={p.id} data-testid="place" onClick={() => open(p.id)} onMouseEnter={() => light?.(p.id)} onMouseLeave={() => light?.(null)} onFocus={() => light?.(p.id)} onBlur={() => light?.(null)}>
        <strong>{p.name}</strong>{p.hours && <span className="muted small">{p.hours.open ? 'Open' : 'Closed'}</span>}<span className="under small muted">{[inside(p), p.people.length > 0 && `${p.people.map(x => x.name).join(', ')} ${p.people.length > 1 ? 'are' : 'is'} there`].filter(Boolean).join(' · ')}</span>
    </button>
);
/** Into a place next to where they are: no time, no cost, so nothing is asked. */
function Move({ p, client, blocked }: { p: PlaceKnown; client: StoryClient; blocked: boolean }) {
    if (!p.move) return null;
    return p.move.ok ? <button type="button" disabled={blocked} aria-label={`Move to ${p.name}`} onClick={() => void client.world({ op: 'move', to: p.id })}>Move</button> : <span className="muted small">{p.move.why}</span>;
}

// ---------- the drawing ----------
type XY = readonly [number, number];
type Shape = { id: string; name: string; outline: readonly XY[] | null; at: XY };
type Sheet = { key: string; name: string; shapes: Shape[]; streets: Array<readonly XY[]> };
const middle = (o: readonly XY[]): XY => [o.reduce((n, q) => n + q[0], 0) / o.length, o.reduce((n, q) => n + q[1], 0) / o.length];
/** The world with its outlines, or where it has none its points; then each floor of each plan. The first is where they are. */
function drawings(m: MapView): Sheet[] {
    const outlined = m.places.filter(p => p.outline), points = m.places.filter(p => p.at);
    const area = outlined.length ? outlined.map((p): Shape => ({ id: p.id, name: p.name, outline: p.outline, at: middle(p.outline!) })) : points.map((p): Shape => ({ id: p.id, name: p.name, outline: null, at: p.at! }));
    const floors = m.plans.flatMap(p => p.levels.map((l): Sheet & { here: boolean } => { const rooms = p.rooms.filter(r => r.level === l.id); return { key: `${p.of.id} ${l.id}`, name: p.levels.length > 1 ? `${p.of.name}, ${l.name}` : p.of.name, shapes: rooms.map(r => ({ id: r.id, name: r.name, outline: r.outline, at: middle(r.outline) })), streets: [], here: rooms.some(r => m.places.find(x => x.id === r.id)?.here) }; }));
    return [...floors.filter(f => f.here), ...(area.length > 1 || outlined.length ? [{ key: 'area', name: 'The area', shapes: area, streets: outlined.length ? m.streets.map(x => x.path) : [] }] : []), ...floors.filter(f => !f.here)];
}
function Drawing({ all, m, lit, open }: { all: Sheet[]; m: MapView; lit: string | null; open: (id: string) => void }) {
    const [key, setKey] = useState(all[0]!.key), sheet = all.find(x => x.key === key) ?? all[0]!;
    const pts = [...sheet.shapes.flatMap(x => x.outline ?? [x.at]), ...sheet.streets.flat()], xs = pts.map(q => q[0]), ys = pts.map(q => q[1]), x0 = Math.min(...xs), y0 = Math.min(...ys), w = Math.max(...xs) - x0, h = Math.max(...ys) - y0;
    // Everything is drawn 100 wide or high, so that names and dots are one size whatever the units.
    const k = 100 / (Math.max(w, h) || 1), at = (q: XY): XY => [(q[0] - x0) * k, (q[1] - y0) * k], list = (o: readonly XY[]) => o.map(q => at(q).join(',')).join(' ');
    return (
        <div>
            {all.length > 1 && <label className="field">Drawing of<select value={sheet.key} onChange={e => setKey(e.target.value)}>{all.map(x => <option key={x.key} value={x.key}>{x.name}</option>)}</select></label>}
            {/* The list beside it holds the same places, with their names, for the keyboard and a screen reader. */}
            <svg className="drawing" data-testid="drawing" aria-hidden="true" viewBox={`-14 -10 ${w * k + 28} ${h * k + 20}`}>
                {sheet.streets.map((p, i) => <polyline key={i} points={list(p)} />)}
                {sheet.shapes.map(x => { const [cx, cy] = at(x.at), here = m.places.find(p => p.id === x.id)?.here; return (
                    <g key={x.id} data-place={x.id} className={[here && 'on', lit === x.id && 'lit'].filter(Boolean).join(' ')} onClick={() => open(x.id)}>
                        {x.outline ? <polygon points={list(x.outline)} /> : <circle cx={cx} cy={cy} r="3" />}<text x={cx} y={x.outline ? cy + 1.5 : cy - 5} fontSize="4.5">{x.name}</text>
                    </g>); })}
            </svg>
        </div>
    );
}

// ---------- on the way ----------
function Trip({ t, at, client, may, blocked }: { t: TripKnown; at: string | null; client: StoryClient; may: boolean; blocked: boolean }) {
    const [stop, setStop] = useState(''), n = Number(stop), some = stop !== '' && Number.isInteger(n) && n >= 1 && n < t.left;
    return (
        <section className="trip" aria-labelledby="trip" data-testid="trip">
            <h3 id="trip">{t.back ? 'On the way back to' : 'On the way to'} {t.to.name}</h3>
            {t.because && <p role="status">{t.because}</p>}
            <progress max={t.minutes} value={t.gone} aria-label="How far you are" />
            <p>{minutes(t.gone)} gone, {minutes(t.left)} to go. {t.held ? 'You are standing still.' : t.arrives && `There at ${timeOf(t.arrives)}.`}</p>
            <p className="muted small">{[t.by, at && `it is ${timeOf(at)}`, t.cents > 0 && `${usd(t.cents)} paid`, t.with.length > 0 && `with ${t.with.map(x => x.name).join(', ')}`].filter(Boolean).join(' · ')}</p>
            {may && <>
                <label className="field">Stop after (minutes)<input type="number" inputMode="numeric" min={1} max={t.left - 1} value={stop} placeholder="No stop" onChange={e => setStop(e.target.value)} /></label>
                <div className="row">
                    <button type="button" className="primary" disabled={blocked} onClick={() => void client.world({ op: 'travelOn', for: some ? n : null })}>{some ? `Go on for ${minutes(n)}` : 'Go on'}</button>
                    {!t.held && <button type="button" disabled={blocked} onClick={() => void client.world({ op: 'standStill' })}>Stand still</button>}
                    {t.canTurn && <button type="button" disabled={blocked} onClick={() => void client.world({ op: 'turnBack' })}>Turn back</button>}
                </div>
                <p className="muted small">You stop by yourself when something needs you. You can also write on from here: the story knows you are on the way.</p>
            </>}
        </section>
    );
}

// ---------- one place ----------
type PageProps = { s: StoryState; client: StoryClient; m: MapView; id: string; said: ReactNode; may: boolean; blocked: boolean; turn: (id: string) => void; back: () => void; person: (id: string) => void; ask: (words: string) => void; prefer: Prefer; setPrefer: (p: Prefer) => void };
function PlacePage({ s, client, m, id, said, may, blocked, turn, back, person, ask, prefer, setPrefer }: PageProps) {
    const p = m.places.find(x => x.id === id), within = m.places.filter(x => x.path.at(-1)?.id === id), head = useRef<HTMLHeadingElement>(null);
    useLayoutEffect(() => { head.current?.focus({ preventScroll: true }); }, []);
    if (!p) return <><button type="button" className="quiet" onClick={back}>Back to the map</button><h3 id="place" ref={head} tabIndex={-1}>You do not know of this place</h3></>;
    return (
        <div className="here things map">
            <button type="button" className="quiet" onClick={back}><Icon name="before" />Back to the map</button>
            {p.path.length > 0 && <nav aria-label="What it is in" className="row small">{p.path.map(x => <button key={x.id} type="button" className="quiet" onClick={() => turn(x.id)}>{x.name}</button>)}</nav>}
            <h3 id="place" ref={head} tabIndex={-1}>{p.name}</h3>
            {said}
            {p.detail && <p>{p.detail}</p>}
            {p.hours && <p>{p.hours.text.charAt(0).toUpperCase() + p.hours.text.slice(1)}.</p>}
            {p.people.length > 0 && <p className="row">Here: {p.people.map(x => <button key={x.id} type="button" className="quiet" data-thing={x.id} onClick={() => person(x.id)}>{x.name}</button>)}</p>}
            {m.trip ? <Trip t={m.trip} at={m.at} {...{ client, may, blocked }} />
                : p.here ? <p className="good">{p.here === 'at' ? 'You are here.' : 'You are in it.'}</p>
                    : p.move ? may && <div className="row"><Move p={p} {...{ client, blocked }} /></div>
                        : <Ways {...{ s, client, m, p, may, blocked, ask, prefer, setPrefer }} />}
            {within.length > 0 && <section aria-labelledby="within"><h3 id="within">In it</h3><ul>{within.map(x => <li key={x.id}><PlaceRow p={x} open={turn} /></li>)}</ul></section>}
        </div>
    );
}
/** The way they prefer, where there is one that can be taken; else the fastest. */
function firstOf(r: RoutesView, prefer: Prefer): RouteKnown | undefined {
    const can = r.routes.filter(o => o.ok);
    return (prefer === 'cheap' ? [...can].sort((a, b) => a.cents - b.cents || a.minutes - b.minutes)[0] : can.find(o => o.kind === prefer)) ?? can[0];
}
function Ways({ s, client, m, p, may, blocked, ask, prefer, setPrefer }: Pick<PageProps, 's' | 'client' | 'm' | 'may' | 'blocked' | 'ask' | 'prefer' | 'setPrefer'> & { p: PlaceKnown }) {
    const [others, setOthers] = useState<string[]>([]), [times, setTimes] = useState(0), [chosen, choose] = useState<string | null>(null), [stop, setStop] = useState(''), [asking, setAsking] = useState(false);
    const along = others.filter(x => m.company.some(c => c.id === x)), r = useLoaded<RoutesView>(s, client, `ways ${p.id} ${along.join()}`, () => readRoutes(s.story!.id, p.id, along), times);
    if (!m.canGo) return <p className="muted">Trips cannot be made from the map in this story. Add or update “travel” under Modules, or write that you go.</p>;
    if (r === 'failed' || r === 'gone') return <p>The ways there could not be loaded. <button type="button" onClick={() => { client.reload(); setTimes(times + 1); }}>Try again</button></p>;
    const o = r && (r.routes.find(x => x.by === chosen && x.ok) ?? firstOf(r, prefer)), n = Number(stop), some = !!o && stop !== '' && Number.isInteger(n) && n >= 1 && n < o.minutes;
    const leave = async () => { setAsking(false); if (await client.world({ op: 'setOut', to: p.id, by: o!.by, with: along, minutes: o!.minutes, cents: o!.cents, for: some ? n : null }) === null) setTimes(x => x + 1); };
    return (
        <section aria-labelledby="ways"><h3 id="ways">Ways there</h3>
            {may && m.company.length > 0 && <fieldset><legend className="small">Who comes along</legend>
                <p className="muted small">Nobody comes unless they agreed to in the story. Tick who did.</p>
                {m.company.map(c => <label key={c.id} className="check"><input type="checkbox" checked={along.includes(c.id)} onChange={e => { setAsking(false); setOthers(e.target.checked ? [...along, c.id] : along.filter(x => x !== c.id)); }} /> {c.name}</label>)}
                <button type="button" className="quiet" onClick={() => ask(`“Do you want to come along to ${p.name}?”`)}>Ask in the story</button>
            </fieldset>}
            {!r && <p className="muted">One moment</p>}
            {r && !r.routes.length && <p className="muted">{r.unmapped ? 'The map does not say how far it is. Write in the story that you go there.' : 'There is no way there from here.'}</p>}
            {r && r.routes.length > 0 && <>
                {r.routes.length > 1 && <label className="field">Prefer<select value={prefer} onChange={e => { setPrefer(e.target.value as Prefer); choose(null); setAsking(false); }}>{(Object.keys(PREFER) as Prefer[]).filter(k => k === 'fast' || k === 'cheap' || k === prefer || r.routes.some(x => x.kind === k)).map(k => <option key={k} value={k}>{PREFER[k]}</option>)}</select></label>}
                <fieldset><legend className="sr-only">Ways to {p.name}</legend>{r.routes.map(x => (
                    <label key={x.by} className="check route" data-testid="route"><input type="radio" name="way" checked={o?.by === x.by} disabled={!x.ok || !may} onChange={() => { choose(x.by); setAsking(false); }} />
                        <span><strong>{x.name}</strong> <span>{minutes(x.minutes)}, {x.cents ? usd(x.cents) : 'free'}</span><span className="under small muted">{x.ok ? `There at ${timeOf(x.arrives)} · ${x.miles} mi` : x.why}</span></span></label>))}</fieldset>
                {may && o && <>
                    <label className="field">Stop after (minutes)<input type="number" inputMode="numeric" min={1} max={o.minutes - 1} value={stop} placeholder="No stop" onChange={e => setStop(e.target.value)} /></label>
                    {!asking && <button type="button" className="primary" disabled={blocked} onClick={() => { if (o.notes.length) setAsking(true); else void leave(); }}>Go: {o.name}, there at {timeOf(o.arrives)}</button>}
                    {asking && <div className="trip" role="group" aria-label="Before you go"><strong>Before you go</strong><ul>{o.notes.map(x => <li key={x}>{x}</li>)}</ul><div className="row"><button type="button" className="primary" autoFocus disabled={blocked} onClick={() => void leave()}>Leave now</button><button type="button" onClick={() => setAsking(false)}>Not yet</button></div></div>}
                </>}
            </>}
        </section>
    );
}
