// The people the character knows and what they have with them (P10.2-3, UX09.04): in words, never as a score. An answer
// given here is the character's own and counts at once; nobody else can be answered for.
import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import type { DealKnown, MeetingKnown, Source, TieKnown, TiesView } from '@cn2/contracts';
import type { StoryClient, StoryState } from '../protocol/story.ts';
import { readTies } from '../protocol/api.ts';
import { Icon } from '../shell/icons.tsx';
import { useLoaded } from './loaded.ts';
import { From, Trail, whenOf } from './Source.tsx';

const FILTERS = ['present', 'recent', 'pinned', 'all'] as const;
type Filter = (typeof FILTERS)[number];
const NAME: Record<Filter, string> = { present: 'Here', recent: 'Recent', pinned: 'Pinned', all: 'All' };
const EMPTY: Record<Filter, string> = { present: 'Nobody you know is here.', recent: 'You have seen or spoken to nobody in the last week.', pinned: 'Nobody is pinned. You can pin someone on their page.', all: 'You have not met anyone yet.' };
export const DEAL: Record<DealKnown['status'], string> = { pending: 'Proposed', revised: 'New terms, not agreed yet', agreed: 'Agreed', recheck: 'A yes has to be asked again', declined: 'Declined', withdrawn: 'Withdrawn', done: 'Carried out', cancelled: 'Called off' };
export const MEETING: Record<MeetingKnown['status'], string> = { proposed: 'Proposed', agreed: 'Agreed', waiting: 'Not settled yet', declined: 'Declined', unanswered: 'Never answered', off: 'Called off' };
const SAID = { pending: 'has not answered', yes: 'yes', no: 'no', maybe: 'maybe', withdrawn: 'stepped out' } as const;
const LAST = { together: 'Last together', text: 'Last wrote', call: 'Last on the phone' } as const;
/** In the last seven days of the story. */
export const recent = (last: TieKnown['last'], now: string | null) => !!last && (!now || Date.parse(`${now}Z`) - Date.parse(`${last.at}Z`) <= 7 * 86_400_000);
const lastly = (t: TieKnown) => (t.here ? 'Here with you' : t.last ? `${LAST[t.last.how]} ${whenOf(t.last.at)}` : '');

function usePins(account: string, story: string) {
    const key = `cn2.10:pinned:${JSON.stringify([account, story])}`;
    const [pins, set] = useState<readonly string[]>(() => { try { const v: unknown = JSON.parse(localStorage.getItem(key) ?? '[]'); return Array.isArray(v) ? v.filter(x => typeof x === 'string') : []; } catch { return []; } });
    return [pins, (id: string) => { const next = pins.includes(id) ? pins.filter(x => x !== id) : [...pins, id]; set(next); try { localStorage.setItem(key, JSON.stringify(next)); } catch { /* it still applies until the page is closed */ } }] as const;
}

export function Relations({ s, client, account, to, notice, open, back, character, phone, item, source, ask }: {
    s: StoryState; client: StoryClient; account: string; /** Whose page is open. */ to: string | null; notice: boolean; open: (key: string) => void; back: () => void;
    character: (id: string) => void; phone: (key: string) => void; item: (id: string) => void; source: (line: string) => void; ask: (words: string) => void;
}) {
    const kept = `cn2.10:relations:${JSON.stringify([account, s.story!.id])}`;
    const [filter, setFilter] = useState<Filter>(() => { try { const v = localStorage.getItem(kept) as Filter; return FILTERS.includes(v) ? v : 'all'; } catch { return 'all'; } }), [q, setQ] = useState(''), [pins, pin] = usePins(account, s.story!.id);
    const got = useLoaded<TiesView>(s, client, 'ties', () => readTies(s.story!.id));
    if (got === 'failed' || got === 'gone') return <p>Your relationships could not be loaded. <button type="button" onClick={client.reload}>Try again</button></p>;
    if (!got) return <p className="muted">One moment</p>;
    if (!got.you) return <p className="muted">The story has not said who you play.</p>;
    const said = notice && s.notice && <p role="status" className="warn">{s.notice}</p>;
    if (to !== null) {
        const t = got.people.find(x => x.key === to) ?? null;
        return <Tie key={to} t={t} s={s} client={client} pinned={pins.includes(to)} pin={() => pin(to)} said={said} back={back} character={character} phone={phone} item={item} source={source} ask={ask} />;
    }
    const now = s.scene?.at ?? null, find = q.trim().toLowerCase(), fits = (t: TieKnown) => (!find || t.name.toLowerCase().includes(find)) && (filter === 'all' || (filter === 'present' ? t.here : filter === 'pinned' ? pins.includes(t.key) : t.here || recent(t.last, now)));
    const list = got.people.filter(fits), choose = (f: Filter) => { setFilter(f); try { localStorage.setItem(kept, f); } catch { /* it still applies until the page is closed */ } };
    return (
        <div className="here things relations">
            {said}
            {got.people.length > 5 && <label className="field find">Find<input type="search" value={q} onChange={e => setQ(e.target.value)} placeholder="A name" /></label>}
            <div className="row" role="group" aria-label="Which people">{FILTERS.map(f => <button key={f} type="button" aria-pressed={filter === f} onClick={() => choose(f)}>{NAME[f]}</button>)}</div>
            <p className="sr-only" role="status">{`${list.length} ${list.length === 1 ? 'person' : 'people'}`}</p>
            {!list.length && <p className="muted">{find ? `Nobody you know is called “${q.trim()}”.` : EMPTY[filter]}</p>}
            <ul aria-label="People you know">{list.map(t => (
                <li key={t.key}><button type="button" className="thing" data-thing={t.key} onClick={() => open(t.key)}>
                    <strong>{t.name}</strong>{t.waiting > 0 && <span className="news">{t.waiting}<span className="sr-only"> waiting for your answer</span></span>}
                    <span className="small under">{t.status.join(', ')}</span>
                    <span className="muted small under">{[lastly(t), t.due && `${t.due.title}, ${whenOf(t.due.at)}`].filter(Boolean).join(' · ')}</span>
                </button></li>))}</ul>
            <section aria-labelledby="limits"><h3 id="limits">Your limits</h3>
                {got.limits.length ? <ul>{got.limits.map(l => <Fact key={l.id} text={l.text} more={l.firm ? 'firm' : 'soft'} source={l.source} show={source} />)}</ul> : <p className="muted">The story has not named any.</p>}
                <p className="muted small">Someone else’s limits are not here. What you were told of them is on their Character page.</p>
            </section>
            {got.likes.length > 0 && <details className="private"><summary>What you like and do not like ({got.likes.length})</summary><p className="muted small">Yours to know. None of it is a yes to anything.</p><ul>{got.likes.map(l => <li key={l.id}><span>{l.what}: {l.stance}</span></li>)}</ul></details>}
        </div>
    );
}

function Fact({ text, more, source, show }: { text: ReactNode; more?: string; source: Source | null; show: (line: string) => void }) {
    return <li data-testid="fact"><details><summary>{text}{more && <span className="muted small"> {more}</span>}</summary><From source={source} show={show} /></details></li>;
}

function Tie({ t, s, client, pinned, pin, said, back, character, phone, item, source, ask }: {
    t: TieKnown | null; s: StoryState; client: StoryClient; pinned: boolean; pin: () => void; said: ReactNode; back: () => void;
    character: (id: string) => void; phone: (key: string) => void; item: (id: string) => void; source: (line: string) => void; ask: (words: string) => void;
}) {
    const head = useRef<HTMLHeadingElement>(null);
    useLayoutEffect(() => { head.current?.focus({ preventScroll: true }); }, []);
    const may = s.story!.role !== 'viewer', blocked = !may || s.status !== 'live' || !!s.pending || !!s.sent, top = <button type="button" className="icon" aria-label="Back" onClick={back}><Icon name="before" /></button>;
    if (!t) return <div className="here thread"><div className="thread-head">{top}<h3 id="tie" ref={head} tabIndex={-1}>Nobody you know</h3></div></div>;
    const do_ = (op: Parameters<StoryClient['world']>[0]) => void client.world(op);
    // With a phone in the story they can be reached there; why not right now is said on that page.
    const reach = !!s.scene?.phone;
    return (
        <div className="here thread relations">
            <div className="thread-head">{top}<h3 id="tie" ref={head} tabIndex={-1}>{t.name}</h3><button type="button" aria-pressed={pinned} aria-label={`Pin ${t.name}`} onClick={pin}>Pin</button></div>
            {said}
            <div>
                {t.status.length > 0 && <p data-testid="tie-status"><strong>{t.status.join(', ')}</strong>{t.since && <span className="muted"> since {whenOf(t.since)}</span>}</p>}
                {t.summary && <p className="prose">{t.summary.text}</p>}
                <p className="muted small" data-testid="tie-last">{lastly(t) || 'The story has not said when you last met.'}</p>
                {!t.status.length && !t.summary && <p className="muted">The story has not said what you are to each other.</p>}
                {(t.from || t.summary?.source) && <details><summary>Where this comes from</summary><From source={t.from ?? t.summary!.source} show={source} /></details>}
            </div>
            <div className="row">
                {t.here && may && <button type="button" onClick={() => ask(`I say to ${t.name}: `)}>Talk</button>}
                {reach && <button type="button" data-thing={t.key} data-region="phone" onClick={() => phone(t.key)}>{t.here ? 'Message' : 'Message or call'}</button>}
                {t.id && <button type="button" data-thing={t.id} data-region="character" onClick={() => character(t.id!)}>Character</button>}
            </div>
            {!t.here && !reach && <p className="muted small">{t.name} is not here, and there is no phone in this story.</p>}
            {t.meetings.length > 0 && <section aria-labelledby="meetings"><h4 id="meetings">Meeting</h4><ul>{t.meetings.map(m => <Meeting key={m.id} m={m} blocked={blocked} may={may} act={do_} show={source} />)}</ul></section>}
            {t.deals.length > 0 && <section aria-labelledby="deals"><h4 id="deals">Agreements</h4><ul>{t.deals.map(d => <Deal key={d.id} d={d} blocked={blocked} may={may} act={do_} show={source} />)}</ul></section>}
            {t.goAheads.length > 0 && <section aria-labelledby="ahead"><h4 id="ahead">Without asking each time</h4><ul>{t.goAheads.map(g => (
                <li key={g.id} data-testid="go-ahead"><span>{g.mine ? `${t.name} may: ` : 'You may: '}{g.what}</span><span className="muted small">{[`since ${whenOf(g.at)}`, g.used ? `last ${whenOf(g.used)}` : 'not used yet'].join(' · ')}</span>
                    {g.mine && may && <button type="button" disabled={blocked} aria-label={`Take it back: ${g.what}`} onClick={() => do_({ op: 'revoke', goAhead: g.id })}>Take it back</button>}</li>))}</ul></section>}
            {t.lent.length > 0 && <section aria-labelledby="lent"><h4 id="lent">Lent</h4><ul>{t.lent.map(l => <li key={l.id}><button type="button" className="thing" data-thing={l.id} onClick={() => item(l.id)}><strong>{l.name}</strong><span className="muted small under">{[l.mine ? `you lent it to ${t.name}` : `${t.name} lent it to you`, l.until && `until ${whenOf(l.until)}`].filter(Boolean).join(' · ')}</span></button></li>)}</ul></section>}
            {t.firsts.length > 0 && <section aria-labelledby="firsts"><h4 id="firsts">Firsts</h4><ul>{t.firsts.map(f => <Fact key={f.what} text={f.what} more={f.when || (f.at ? whenOf(f.at) : f.before ? 'before the story' : '')} source={f.source} show={source} />)}</ul></section>}
        </div>
    );
}

type Act = (op: Parameters<StoryClient['world']>[0]) => void;
function Meeting({ m, blocked, may, act, show }: { m: MeetingKnown; blocked: boolean; may: boolean; act: Act; show: (line: string) => void }) {
    const [other, setOther] = useState<string | null>(null), names = m.with.map(w => w.name).join(', ');
    return (
        <li data-testid="meeting">
            <strong>{m.title}</strong>
            <span><span className={`state ${m.status}`}>{MEETING[m.status]}</span>{': '}{whenOf(m.at)}{m.place && `, ${m.place}`}</span>
            <span className="muted small">{m.status === 'agreed' ? `With ${names}` : `${m.mine ? `You asked ${names}` : `${m.by.name} asked you`}${m.asked ? ` ${whenOf(m.asked)}` : ''}${m.mine && m.why ? `: ${m.why}` : ''}`}</span>
            {m.can && may && <div className="row" role="group" aria-label={`Your answer: ${m.title}`}>
                <button type="button" className="primary" disabled={blocked} onClick={() => act({ op: 'reply', ask: m.id, say: 'yes', at: null })}>Yes</button>
                <button type="button" disabled={blocked} onClick={() => act({ op: 'reply', ask: m.id, say: 'no', at: null })}>No</button>
                <button type="button" aria-expanded={other !== null} onClick={() => setOther(other === null ? m.at.slice(0, 16) : null)}>Another time</button></div>}
            {m.can && may && other !== null && <form className="row" onSubmit={e => { e.preventDefault(); if (other && !blocked) act({ op: 'reply', ask: m.id, say: 'later', at: other }); }}>
                <label className="field">When<input type="datetime-local" required value={other} onChange={e => setOther(e.target.value)} /></label><button type="submit" disabled={blocked || !other}>Suggest it</button></form>}
            {(m.source || m.answered) && <details><summary>Where this comes from</summary>{m.source && <><p className="muted small">The question:</p><From source={m.source} show={show} /></>}{m.answered && <><p className="muted small">The answer:</p><From source={m.answered} show={show} /></>}</details>}
        </li>
    );
}
function Deal({ d, blocked, may, act, show }: { d: DealKnown; blocked: boolean; may: boolean; act: Act; show: (line: string) => void }) {
    const says = d.can.answer && (d.mine !== 'yes' || d.status === 'recheck') ? (['yes', 'no', 'maybe'] as const).filter(x => x !== d.mine || d.status === 'recheck') : [];
    return (
        <li data-testid="deal">
            <strong>{d.name}</strong><span className={`state ${d.status}`}>{DEAL[d.status]}</span>
            {d.terms.length > 0 && <ul className="terms" aria-label="Terms">{d.terms.map(x => <li key={x}>{x}</li>)}</ul>}
            <span className="muted small">{d.answers.map(a => `${a.who.name}: ${SAID[a.answer]}`).join(' · ')}</span>
            {may && (says.length > 0 || d.can.withdraw) && <div className="row" role="group" aria-label={`Your answer: ${d.name}`}>
                {says.map(x => <button key={x} type="button" className={x === 'yes' ? 'primary' : ''} disabled={blocked} onClick={() => act({ op: 'respond', deal: d.id, say: x })}>{{ yes: 'Yes', no: 'No', maybe: 'Maybe' }[x]}</button>)}
                {d.can.withdraw && <button type="button" disabled={blocked} onClick={() => act({ op: 'withdraw', deal: d.id })}>Step out of it</button>}</div>}
            {d.history.length > 0 && <details><summary>What happened ({d.history.length})</summary><Trail changes={d.history} show={show} /></details>}
        </li>
    );
}
