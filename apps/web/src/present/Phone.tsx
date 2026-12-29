// The character's phone (P10.2-3, UX09.03): messages and calls as they see them. What is written for one contact is
// that thread's own, apart from the story's draft. "No reception" is the story's; "Offline" is this device's.
import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import type { Contact, PhoneView } from '@cn2/contracts';
import type { StoryClient, StoryState } from '../protocol/story.ts';
import { readPhone } from '../protocol/api.ts';
import { Icon } from '../shell/icons.tsx';
import type { Prefs } from '../shell/prefs.ts';
import { enterSends } from '../shell/prefs.ts';
import { useLoaded } from './loaded.ts';
import { BANK, Pages, pageKey } from './Pages.tsx';
import { From, whenOf } from './Source.tsx';

type On = NonNullable<PhoneView['phone']>;
type Called = On['calls'][number];
const VIEWS = ['messages', 'calls'] as const;
type View = (typeof VIEWS)[number];
const NAME: Record<View, string> = { messages: 'Messages', calls: 'Calls' };
/** Texts drawn at first, and added at a time. */
const SOME = 40;

/** What the character can tell about a call. */
export function callWords(c: Pick<Called, 'mine' | 'status' | 'minutes' | 'dropped'>): string {
    const way = c.mine ? 'You called' : 'They called';
    if (c.status === 'ringing') return `${way}, ringing`;
    if (c.status === 'connected') return `${way}, on the phone now`;
    if (c.status === 'ended' && c.minutes !== null) return `${way}, ${c.minutes < 1 ? 'less than a minute' : `${c.minutes} min`}${c.dropped ? ', cut off' : ''}`;
    return `${way}, ${c.mine ? 'no answer' : c.status === 'declined' ? 'you declined' : 'missed'}`;
}
const lineOf = (f: On) => (!f.on ? 'Your phone is off.' : f.reception === false ? 'No reception here.' : '');

export function Phone({ s, client, account, to, fromPhone, notice, news, quiet, open, back, source, ask, modules }: {
    s: StoryState; client: StoryClient; account: string; /** Whose thread is open. */ to: string | null; /** Back leads to the phone, not to another page. */ fromPhone: boolean; notice: boolean;
    news: Prefs['news']; quiet: (n: Prefs['news']) => void; open: (key: string) => void; back: () => void; source: (line: string) => void; ask: (words: string) => void; modules: () => void;
}) {
    const key = `cn2.10:phone:${JSON.stringify([account, s.story!.id, s.branch])}`;
    const [view, setView] = useState<View>(() => { try { return localStorage.getItem(key) === 'calls' ? 'calls' : 'messages'; } catch { return 'messages'; } });
    const got = useLoaded<PhoneView>(s, client, 'phone', () => readPhone(s.story!.id));
    if (got === 'failed' || got === 'gone') return <p>The phone could not be loaded. <button type="button" onClick={client.reload}>Try again</button></p>;
    if (!got) return <p className="muted">One moment</p>;
    const f = got.phone;
    if (got.you && to !== null && (to === BANK || to.startsWith('@page:'))) return <Pages key={to} s={s} client={client} account={account} to={to} notice={notice} back={back} source={source} />;
    const apps = got.apps, rest = (apps.pages.length > 0 || apps.bank) && <div className="row" role="group" aria-label="Also on it">
        {apps.pages.map(p => <button key={p.id} type="button" data-thing={pageKey(p.id)} onClick={() => open(pageKey(p.id))}>{p.name}{p.waiting > 0 && <span className="news">{p.waiting}<span className="sr-only"> waiting for your answer</span></span>}</button>)}
        {apps.bank && <button type="button" data-thing={BANK} onClick={() => open(BANK)}>Bank</button>}</div>;
    if (!f || !got.you) return <div className="here">{got.you && rest}<p className="muted">{got.you ? 'There is no phone in this story. Messages come with the module “text”, calls with “phone”.' : 'The story has not said who you play.'}</p>{got.you && <button type="button" onClick={modules}>Modules</button>}</div>;

    const may = s.story!.role !== 'viewer', blocked = !may || s.status !== 'live' || !!s.pending || !!s.sent, live = f.calls.find(c => c.status === 'connected') ?? f.calls.find(c => c.status === 'ringing');
    const now = live && <Now c={live} blocked={blocked} may={may} client={client} ask={ask} />;
    const state = <>{lineOf(f) && <p className="warn" data-testid="phone-line">{lineOf(f)}</p>}{s.status === 'offline' && <p className="warn">This device is offline. What you write is kept here and not sent.</p>}{notice && s.notice && <p role="status" className="warn">{s.notice}</p>}</>;
    if (to !== null) {
        const who = f.people.find(p => p.key === to) ?? f.threads.find(t => t.who.key === to)?.who ?? null;
        return <Thread key={to} s={s} client={client} f={f} who={who} may={may} blocked={blocked} state={state} now={now} back={back} fromPhone={fromPhone} source={source} />;
    }
    const choose = (v: View) => { setView(v); try { localStorage.setItem(key, v); } catch { /* it still applies until the page is closed */ } };
    const others = f.people.filter(p => !f.threads.some(t => t.who.key === p.key));
    return (
        <div className="here things phone">
            {state}{now}{rest}
            <div className="row" role="group" aria-label="What to show">{VIEWS.map(v => <button key={v} type="button" aria-pressed={view === v} onClick={() => choose(v)}>{NAME[v]}</button>)}</div>
            {view === 'messages' && <>
                {!f.threads.length && <p className="muted">No messages yet.</p>}
                <ul aria-label="Messages">{f.threads.map(t => { const x = t.texts.at(-1)!; return (
                    <li key={t.who.key}><button type="button" className="thing" data-thing={t.who.key} onClick={() => open(t.who.key)}>
                        <strong>{t.who.name}</strong>{t.unread > 0 && <span className="news">{t.unread}<span className="sr-only"> unread</span></span>}
                        <span className="under last">{x.mine && <span className="muted">You: </span>}{x.text}</span>
                        <span className="muted small under">{[whenOf(x.at), t.waiting && 'no answer yet', s.texts[t.who.key]?.text && 'draft', s.texts[t.who.key]?.sent?.unsure && 'not known whether your last one was sent'].filter(Boolean).join(' · ')}</span>
                    </button></li>); })}</ul>
                {others.length > 0 && <section aria-labelledby="others"><h3 id="others">{f.threads.length ? 'Others you know' : 'People you know'}</h3><ul>{others.map(p => <li key={p.key}><button type="button" className="thing" data-thing={p.key} onClick={() => open(p.key)}><strong>{p.name}</strong>{p.here && <span className="muted small under">here with you</span>}</button></li>)}</ul></section>}
            </>}
            {view === 'calls' && (f.can.call ? <>
                {!f.calls.length && <p className="muted">No calls yet.</p>}
                <ul aria-label="Calls">{f.calls.map(c => <li key={c.id} data-testid="call"><button type="button" className="thing" data-thing={c.who.key} data-region={c.id} onClick={() => open(c.who.key)}><strong>{c.who.name}</strong><span className="under small">{callWords(c)}</span><span className="muted small under">{whenOf(c.at)}</span></button></li>)}</ul>
            </> : <p className="muted">Calls come with the module “phone”.</p>)}
            <details><summary>Marks for news</summary>
                <p className="muted small">Whatever is off here is off on your other devices too; messages and calls stay on this page, and warnings about your own text always show.</p>
                <label className="check"><input type="checkbox" checked={news.all} onChange={e => quiet({ ...news, all: e.target.checked })} /> Mark news from the phone</label>
                {([...(['messages', 'calls'] as const), ...(apps.pages.length ? ['pages' as const] : [])]).map(k => <label key={k} className="check"><input type="checkbox" disabled={!news.all} checked={news[k]} onChange={e => quiet({ ...news, [k]: e.target.checked })} /> {k === 'pages' ? 'Requests and sponsors on your pages' : NAME[k]}</label>)}
            </details>
        </div>
    );
}

/** The call that is on, or ringing. What is said on it is the story's. */
function Now({ c, blocked, may, client, ask }: { c: Called; blocked: boolean; may: boolean; client: StoryClient; ask: (words: string) => void }) {
    const act = (op: 'answer' | 'decline' | 'hangup') => <button key={op} type="button" className={op === 'answer' ? 'primary' : ''} disabled={blocked} onClick={() => void client.world({ op, to: c.who.key })}>{{ answer: 'Answer', decline: 'Decline', hangup: 'Hang up' }[op]}</button>;
    const on = c.status === 'connected', mine = c.mine && !on;
    return (
        <section className="on-line" aria-label="Call">
            <p role="status">{on ? `On the phone with ${c.who.name}` : c.mine ? `Calling ${c.who.name}` : `${c.who.name} is calling`}</p>
            {mine && <p className="muted small">Whether they answer is told in the story.</p>}
            {may && <div className="row">{on || c.mine ? act('hangup') : <>{act('answer')}{act('decline')}</>}{(on || c.mine) && <button type="button" onClick={() => ask(on ? `On the phone, I say to ${c.who.name}: ` : `I call ${c.who.name}.`)}>{on ? 'Speak in the story' : 'Go on in the story'}</button>}</div>}
        </section>
    );
}

function Thread({ s, client, f, who, may, blocked, state, now, back, fromPhone, source }: {
    s: StoryState; client: StoryClient; f: On; who: Contact | null; may: boolean; blocked: boolean; state: ReactNode; now: ReactNode; back: () => void; fromPhone: boolean; source: (line: string) => void;
}) {
    const to = who?.key ?? '', t = f.threads.find(x => x.who.key === to), all = t?.texts ?? [], out = s.texts[to], [n, more] = useState(SOME), box = useRef<HTMLTextAreaElement>(null), end = useRef<HTMLDivElement>(null), head = useRef<HTMLHeadingElement>(null);
    useLayoutEffect(() => { head.current?.focus({ preventScroll: true }); }, []);
    useEffect(() => { if (to) client.openThread(to); }, [client, to, s.branch]);
    // Opening it is reading it. Tried once for each state of the story, and not while a stopped reply can be kept: any change ends that.
    const tried = useRef('');
    useEffect(() => { if (t?.unread && !blocked && !s.stopped && tried.current !== s.head) { tried.current = s.head; void client.seen(to); } }, [t?.unread, blocked, s.stopped, s.head, client, to]);
    // The newest is in view when it is opened and when one is added.
    useLayoutEffect(() => { const b = end.current?.closest('.panel-body'); if (b) b.scrollTop = b.scrollHeight; }, [all.length, !!out?.sent, to]);
    useLayoutEffect(() => { const x = box.current; if (x) { x.style.height = ''; x.style.height = `${x.scrollHeight + 2}px`; } }, [out?.text]);
    const top = <button type="button" className="icon" aria-label={fromPhone ? 'Back to the phone' : 'Back'} onClick={back}><Icon name="before" /></button>;
    if (!who) return <div className="here">{top}<h3 id="thread" ref={head} tabIndex={-1}>Not on your phone</h3></div>;

    const why = lineOf(f), can = may && !why && !blocked, busy = f.calls.some(c => c.status === 'ringing' || c.status === 'connected'), ready = can && !!out?.text.trim() && !out.sent;
    const send = () => { if (ready) void client.sendText(to); };
    const keys = (e: KeyboardEvent<HTMLTextAreaElement>) => {
        if (e.nativeEvent.isComposing || e.keyCode === 229 || e.key !== 'Enter' || e.shiftKey || e.altKey || (!enterSends() && !e.ctrlKey && !e.metaKey)) return;
        e.preventDefault(); if (!e.repeat) send();
    };
    return (
        <div className="here phone thread">
            <div className="thread-head">{top}<h3 id="thread" ref={head} tabIndex={-1}>{who.name}</h3>
                {f.can.call && may && !busy && !who.here && <button type="button" disabled={!can} onClick={() => void client.world({ op: 'call', to })}>Call</button>}</div>
            {all.length > n && <button type="button" className="quiet" onClick={() => more(n + SOME)}>Show earlier messages</button>}
            {!all.length && !out?.sent && <p className="muted">No messages with {who.name} yet.</p>}
            <ol className="texts" aria-label={`Messages with ${who.name}`}>
                {all.slice(-n).map(x => <li key={x.id} className={x.mine ? 'mine' : ''} data-testid="text"><p><span className="sr-only">{x.mine ? 'You' : who.name}: </span>{x.text}</p>
                    <details><summary className="muted small">{whenOf(x.at)}{x.mine && ' · sent'}</summary><From source={x.source} show={source} /></details></li>)}
                {out?.sent && <li className="mine on-its-way" data-testid="on-its-way"><p><span className="sr-only">You: </span>{out.sent.text}</p>
                    {out.sent.unsure ? <><p className="warn small" role="status">It is not known whether it was sent.</p><button type="button" disabled={blocked} onClick={() => void client.askText(to)}>Try again</button><p className="muted small">Trying again never sends it twice.</p></> : <p className="muted small" role="status">Sending</p>}</li>}
            </ol>
            {state}{now}
            {may && f.can.text && (
                <form className="write-text" onSubmit={e => { e.preventDefault(); send(); }}>
                    {out?.said && <p className="alert" role="alert">{out.said}</p>}
                    {out && !out.kept && <p className="alert" role="alert">This device has no room to keep your text. It is safe only while this page is open.</p>}
                    <label htmlFor="text-to">Message to {who.name}</label>
                    <textarea id="text-to" ref={box} rows={1} maxLength={600} value={out?.text ?? ''} disabled={!out} onChange={e => client.writeText(to, e.target.value)} onKeyDown={keys} />
                    <div className="row"><span className="muted small fill">{s.pending ? 'A reply is being written. You can send after it.' : out?.text ? (out.kept ? 'Draft, kept on this device' : '') : ''}</span><button type="submit" className="primary" disabled={!ready}>Send message</button></div>
                </form>
            )}
            <div ref={end} />
        </div>
    );
}
