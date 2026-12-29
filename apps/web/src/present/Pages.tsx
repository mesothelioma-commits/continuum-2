// The pages the character runs and their bank, on their phone (P10.2-3, UX09.03 points 6 to 9). All of it is the
// story's: no real service is reached and no real money is meant, which the page says. Comments, private messages,
// paid requests and sponsors are apart; so is money that may come, that is held, that can be cashed out, and in the bank.
import { useLayoutEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import type { AskKnown, DraftKnown, FanLine, PageKnown, PagesView, SponsorKnown } from '@cn2/contracts';
import type { StoryClient, StoryState } from '../protocol/story.ts';
import { readPages } from '../protocol/api.ts';
import { Icon } from '../shell/icons.tsx';
import { useLoaded } from './loaded.ts';
import { From, whenOf } from './Source.tsx';

const TABS = ['summary', 'content', 'inbox', 'audience', 'earnings'] as const;
type Tab = (typeof TABS)[number];
const TAB: Record<Tab, string> = { summary: 'Summary', content: 'Content', inbox: 'Inbox', audience: 'Audience', earnings: 'Earnings' };
const ACCESS = { ppv: 'Paid', subscribers: 'For subscribers', free: 'Free' } as const;
const STATUS: Record<AskKnown['status'], string> = { new: 'Waiting for your answer', offered: 'You named a price; no answer yet', countered: 'You asked for more; no answer yet', accepted: 'Accepted, to be done', declined: 'You declined', refused: 'They said no', expired: 'Ran out unanswered', missed: 'The date has passed', cancelled: 'Called off', delivered: 'Done and paid' };
const OFFER: Record<SponsorKnown['status'], string> = { offered: 'Waiting for your answer', accepted: 'Agreed, to be posted', declined: 'You declined', expired: 'Ran out unanswered', lapsed: 'The date passed with nothing posted', done: 'Done' };
const AGREED: Record<string, string> = { agreed: 'agreed', pending: 'not everyone has answered', recheck: 'a yes has to be asked again', declined: 'someone said no', withdrawn: 'someone stepped out', done: 'carried out', cancelled: 'called off' };
export const usd = (cents: number) => `${cents < 0 ? '−' : ''}$${(Math.abs(cents) / 100).toLocaleString('en-US', { minimumFractionDigits: cents % 100 ? 2 : 0, maximumFractionDigits: 2 })}`;
const count = (n: number) => Math.round(n).toLocaleString('en-US'), many = (n: number, one: string, more = `${one}s`) => `${count(n)} ${n === 1 ? one : more}`;
/** Dollars as typed; null when it is not a price. */
const toCents = (t: string) => { const n = Number(t.replace(/[$,\s]/g, '')); return t.trim() && Number.isFinite(n) && n > 0 ? Math.round(n * 100) : null; };
export const pageKey = (id: string) => `@page:${id}`;
export const BANK = '@bank';

/** Words kept on this device until they are used. */
function useKept(key: string) {
    const [v, set] = useState(() => { try { return localStorage.getItem(key) ?? ''; } catch { return ''; } });
    return [v, (t: string) => { set(t); try { if (t) localStorage.setItem(key, t); else localStorage.removeItem(key); } catch { /* it still applies until the page is closed */ } }] as const;
}
type Shared = { s: StoryState; client: StoryClient; may: boolean; blocked: boolean; show: (line: string) => void; keep: string };

export function Pages({ s, client, account, to, notice, back, source }: { s: StoryState; client: StoryClient; account: string; /** pageKey(id) or BANK. */ to: string; notice: boolean; back: () => void; source: (line: string) => void }) {
    const got = useLoaded<PagesView>(s, client, 'pages', () => readPages(s.story!.id)), ready = !!got && got !== 'gone' && got !== 'failed';
    const may = s.story!.role !== 'viewer', x: Shared = { s, client, may, blocked: !may || s.status !== 'live' || !!s.pending || !!s.sent, show: source, keep: `cn2.10:pages:${JSON.stringify([account, s.story!.id, s.branch])}` };
    const page = ready ? got.pages.find(p => pageKey(p.id) === to) ?? null : null, name = to === BANK ? 'Bank' : page?.name ?? '';
    return (
        <div className="here thread pages">
            <Head name={name || (ready ? 'Not on your phone' : 'One moment')} back={back} />
            {notice && s.notice && <p role="status" className="warn">{s.notice}</p>}
            {s.status === 'offline' && <p className="warn">This device is offline. Nothing can be changed here until it is back.</p>}
            {(got === 'failed' || got === 'gone') && <p>This could not be loaded. <button type="button" onClick={client.reload}>Try again</button></p>}
            {ready && to === BANK && (got.bank ? <Bank bank={got.bank} show={source} /> : <p className="muted">There is no bank in this story.</p>)}
            {page && ready && <Page key={page.id} p={page} all={got} x={x} />}
        </div>
    );
}
function Head({ name, back }: { name: string; back: () => void }) {
    const head = useRef<HTMLHeadingElement>(null);
    useLayoutEffect(() => { head.current?.focus({ preventScroll: true }); }, []);
    return <div className="thread-head"><button type="button" className="icon" aria-label="Back to the phone" onClick={back}><Icon name="before" /></button><h3 id="thread" ref={head} tabIndex={-1}>{name}</h3></div>;
}
const Figure = ({ name, children, id }: { name: string; children: ReactNode; id?: string }) => <div><dt className="muted small">{name}</dt><dd data-testid={id}>{children}</dd></div>;

function Page({ p, all, x }: { p: PageKnown; all: PagesView; x: Shared }) {
    const [was, setTab] = useKept(`${x.keep}:tab:${p.id}`), tab: Tab = (TABS as readonly string[]).includes(was) ? was as Tab : 'summary';
    const news: Partial<Record<Tab, number>> = { inbox: p.waiting };
    return (
        <>
            <div className="row tabs" role="group" aria-label="What to show">{TABS.map(t => <button key={t} type="button" aria-pressed={tab === t} onClick={() => setTab(t)}>{TAB[t]}{!!news[t] && <span className="news">{news[t]}<span className="sr-only"> waiting for your answer</span></span>}</button>)}</div>
            {!p.open && <p className="muted">This page is not open yet. It opens with its first post.</p>}
            {tab === 'summary' && <Summary p={p} go={setTab} />}
            {tab === 'content' && <Content p={p} all={all} x={x} />}
            {tab === 'inbox' && <Inbox p={p} x={x} />}
            {tab === 'audience' && <Audience p={p} x={x} />}
            {tab === 'earnings' && <Earnings p={p} x={x} />}
            <p className="muted small">This page and its money are in the story. Nothing here reaches a real site or bank.</p>
        </>
    );
}

function Summary({ p, go }: { p: PageKnown; go: (t: Tab) => void }) {
    const next = p.dated.find(d => !d.failed), failed = p.dated.filter(d => d.failed), last = p.posts[0];
    return (
        <>
            {p.handle && <p className="muted">{p.handle}</p>}
            <dl className="figures">
                <Figure name="Followers" id="followers">{p.followers === null ? 'None yet' : count(p.followers)}</Figure>
                {p.subscribers !== null && <Figure name="Subscribers">{count(p.subscribers)}</Figure>}
                <Figure name="Ready to cash out">{usd(p.money.availableCents)}</Figure>
                <Figure name="Held for now">{usd(p.money.heldCents)}</Figure>
            </dl>
            <ul aria-label="What is going on">
                {p.waiting > 0 && <li><button type="button" className="thing" onClick={() => go('inbox')}><strong>{many(p.waiting, 'answer')} to give</strong><span className="muted small under">Requests and sponsors</span></button></li>}
                {p.unread.messages + p.unread.comments > 0 && <li><button type="button" className="thing" onClick={() => go(p.unread.messages ? 'inbox' : 'audience')}><strong>{[p.unread.messages && many(p.unread.messages, 'new message'), p.unread.comments && many(p.unread.comments, 'new comment')].filter(Boolean).join(', ')}</strong></button></li>}
                {failed.map(d => <li key={d.id}><button type="button" className="thing" onClick={() => go('content')}><strong>{d.title} did not go up</strong><span className="muted small under">{whenOf(d.at)}</span></button></li>)}
                {next && <li><button type="button" className="thing" onClick={() => go('content')}><strong>{next.title}</strong><span className="muted small under">goes up {whenOf(next.at)}</span></button></li>}
                {last && <li><button type="button" className="thing" onClick={() => go('content')}><strong>{last.title}</strong><span className="muted small under">{[`up since ${whenOf(last.at)}`, many(last.views, 'view'), last.sold > 0 && `${count(last.sold)} sold`].filter(Boolean).join(' · ')}</span></button></li>}
            </ul>
            {!last && !next && !failed.length && <p className="muted">Nothing is posted, and nothing is waiting to go up.</p>}
        </>
    );
}

function Content({ p, all, x }: { p: PageKnown; all: PagesView; x: Shared }) {
    const waits = new Map(p.dated.map(d => [d.id, d])), drafts = all.drafts.filter(d => !waits.has(d.id) && !all.pages.some(o => o.id !== p.id && o.dated.some(y => y.id === d.id)));
    return (
        <>
            {p.dated.length > 0 && <section aria-labelledby="dated"><h4 id="dated">Waiting to go up</h4><ul>{p.dated.map(d => { const made = all.drafts.find(y => y.id === d.id); return (
                <li key={d.id} data-testid="dated"><strong>{d.title}</strong>
                    <span>{d.failed ? <><span className="state failed">Did not go up</span>: {whenOf(d.at)}</> : <><span className="state scheduled">Scheduled</span>: {whenOf(d.at)}</>}</span>
                    <span className="muted small">{sold(d.access, d.priceCents)}</span>{d.failed && <p className="warn">{d.failed}</p>}
                    {x.may && <div className="row">{made && <Post p={p} d={made} canSet={all.canSet} x={x} label={d.failed ? 'Set it again' : 'Change it'} was={d} />}<button type="button" disabled={x.blocked} aria-label={`Do not post it: ${d.title}`} onClick={() => void x.client.world({ op: 'unpost', project: d.id })}>Do not post it</button></div>}
                    <details><summary>Where this comes from</summary><From source={d.source} show={x.show} /></details></li>); })}</ul></section>}
            {p.banked.length > 0 && <section aria-labelledby="banked"><h4 id="banked">Kept for the weekly schedule</h4><ul>{p.banked.map(b => <li key={b.id}>{b.name}</li>)}</ul></section>}
            {p.plan && <p className="muted small">Weekly schedule: {many(p.plan.perWeek, 'post')} a week, {p.plan.days.join(', ')} at {p.plan.time}.</p>}
            <section aria-labelledby="drafts"><h4 id="drafts">Not posted</h4>
                {!drafts.length && <p className="muted">Nothing made is waiting. What you film or photograph in the story shows up here.</p>}
                <ul>{drafts.map(d => (
                    <li key={d.id} data-testid="draft"><strong>{d.title}</strong><span className="muted small">{[d.kind, d.stage, d.with.length && `with ${d.with.map(w => w.name).join(', ')}`].filter(Boolean).join(' · ')}</span>
                        {d.can ? x.may && <Post p={p} d={d} canSet={all.canSet} x={x} label="Post it" was={null} /> : <span className="muted small">{d.why}</span>}</li>))}</ul></section>
            <section aria-labelledby="posts"><h4 id="posts">Posted</h4>
                {!p.posts.length && <p className="muted">Nothing yet.</p>}
                <ul>{p.posts.map(d => (
                    <li key={d.id} data-testid="post"><strong>{d.title}</strong><span><span className="state done">Posted</span>: {whenOf(d.at)}</span>
                        <span className="muted small">{[sold(d.access, d.priceCents), many(d.views, 'view'), `${count(d.sold)} sold`, d.grossCents > 0 && `${usd(d.grossCents)} before fees`, d.comments > 0 && many(d.comments, 'comment')].filter(Boolean).join(' · ')}</span>
                        <details><summary>Where this comes from</summary><From source={d.source} show={x.show} /></details></li>))}</ul></section>
        </>
    );
}
const sold = (access: keyof typeof ACCESS, cents: number) => (access === 'ppv' ? `${ACCESS.ppv}, ${usd(cents)}` : ACCESS[access]);

const inDollars = (cents: number) => (!cents ? '' : (cents / 100).toFixed(cents % 100 ? 2 : 0));

/** What goes up, for whom, for how much and when, said in full before it is done. */
function Post({ p, d, canSet, x, label, was }: { p: PageKnown; d: DraftKnown; canSet: boolean; x: Shared; label: string; was: PageKnown['dated'][number] | null }) {
    const [open, setOpen] = useState(false), [access, setAccess] = useState<keyof typeof ACCESS>(was?.access ?? (p.kind === 'tube' ? 'free' : 'ppv')), [price, setPrice] = useState(inDollars(was?.priceCents || p.priceCents)), [title, setTitle] = useState(was?.title ?? d.title);
    const [later, setLater] = useState(!!was), [at, setAt] = useState((was?.at ?? x.s.scene?.at ?? '').slice(0, 16));
    const ways = (Object.keys(ACCESS) as Array<keyof typeof ACCESS>).filter(a => (p.kind === 'tube' ? a === 'free' : a !== 'free' && !(p.kind === 'clips' && a === 'subscribers'))), cents = access === 'ppv' ? toCents(price) : 0, no = /said no/.test(d.why);
    const ready = !x.blocked && cents !== null && !!title.trim() && (!later || !!at) && !no, id = `post-${d.id}`;
    const send = async (e: FormEvent) => { e.preventDefault(); if (ready && await x.client.world({ op: 'post', project: d.id, page: p.id, access, priceCents: cents || null, title: title.trim() === d.title ? null : title.trim(), at: later ? at : null }) !== null) setOpen(false); };
    if (!open) return <button type="button" aria-expanded={false} aria-label={`${label}: ${d.title}`} onClick={() => setOpen(true)}>{label}</button>;
    return (
        <form className="post-form" aria-label={`${label}: ${d.title}`} onSubmit={e => void send(e)}>
            <label className="field">Caption<input value={title} maxLength={120} onChange={e => setTitle(e.target.value)} /></label>
            {ways.length > 1 && <label className="field">For<select value={access} onChange={e => setAccess(e.target.value as keyof typeof ACCESS)}>{ways.map(a => <option key={a} value={a}>{ACCESS[a]}</option>)}</select></label>}
            {access === 'ppv' && <label className="field">Price in $<input inputMode="decimal" value={price} onChange={e => setPrice(e.target.value)} /></label>}
            {canSet && <label className="check"><input type="checkbox" checked={later} onChange={e => setLater(e.target.checked)} /> At a set time of the story</label>}
            {later && <label className="field">When<input type="datetime-local" required value={at} onChange={e => setAt(e.target.value)} /></label>}
            <div className="preview" id={id} data-testid="preview">
                <p>“{title.trim() || d.title}” goes up on {p.name} {later ? (at ? whenOf(`${at}:00`) : 'at a time you still have to choose') : 'now'}, {access === 'ppv' ? (cents ? `for ${usd(cents)}` : 'once you name a price') : ACCESS[access].toLowerCase()}.</p>
                <p className="muted small">{[d.file ? `What goes up: ${d.file}` : 'The story has no file of it', d.with.length > 0 && `In it: ${d.with.map(w => w.name).join(', ')}`, d.agreement ? `Agreement “${d.agreement.name}”: ${AGREED[d.agreement.status] ?? d.agreement.status}` : d.with.length > 0 && 'No agreement about posting it is recorded'].filter(Boolean).join('. ')}.</p>
                {access === 'ppv' && !!cents && p.feePct > 0 && <p className="muted small">{p.name} keeps {usd(cents - Math.round(cents * (100 - p.feePct) / 100))} of each sale.</p>}
            </div>
            <div className="row"><button type="submit" className="primary" disabled={!ready} aria-describedby={id}>{later ? 'Set it' : 'Post it now'}</button><button type="button" onClick={() => setOpen(false)}>Not now</button></div>
        </form>
    );
}

function Inbox({ p, x }: { p: PageKnown; x: Shared }) {
    const open = p.asks.filter(a => ['new', 'offered', 'countered', 'accepted'].includes(a.status)), over = p.asks.filter(a => !open.includes(a)), deals = p.sponsors.filter(d => d.can || d.status === 'accepted'), past = p.sponsors.filter(d => !deals.includes(d));
    return (
        <>
            <section aria-labelledby="asks"><h4 id="asks">Paid requests</h4>
                {!open.length && <p className="muted">None are open.</p>}
                <ul>{open.map(a => <Ask key={a.id} a={a} p={p} x={x} />)}</ul>
                {over.length > 0 && <details><summary>Earlier ({over.length})</summary><ul>{over.map(a => <Ask key={a.id} a={a} p={p} x={x} />)}</ul></details>}</section>
            <section aria-labelledby="sponsors"><h4 id="sponsors">Sponsors</h4>
                {!deals.length && <p className="muted">No offers are open.</p>}
                <ul>{deals.map(d => <Sponsor key={d.id} d={d} p={p} x={x} />)}</ul>
                {past.length > 0 && <details><summary>Earlier ({past.length})</summary><ul>{past.map(d => <Sponsor key={d.id} d={d} p={p} x={x} />)}</ul></details>}</section>
            <section aria-labelledby="private"><h4 id="private">Private messages</h4><Lines of={p.messages} what="inbox" unread={p.unread.messages + p.asks.filter(a => a.unread).length} empty="No messages." p={p} x={x} /></section>
        </>
    );
}
/** Yes, no, or another price: for the character only. */
function Say({ name, what, blocked, more, send }: { name: string; what: string; blocked: boolean; more: boolean; send: (say: 'accept' | 'decline' | 'counter', cents: number | null) => Promise<unknown> }) {
    const [ask, setAsk] = useState<string | null>(null), cents = toCents(ask ?? '');
    return (
        <>
            <div className="row" role="group" aria-label={`Your answer: ${name}`}>
                <button type="button" className="primary" disabled={blocked} onClick={() => void send('accept', null)}>Accept</button><button type="button" disabled={blocked} onClick={() => void send('decline', null)}>Decline</button>
                {more && <button type="button" aria-expanded={ask !== null} onClick={() => setAsk(ask === null ? '' : null)}>Ask for more</button>}</div>
            {more && ask !== null && <form className="row" onSubmit={e => { e.preventDefault(); if (cents && !blocked) void send('counter', cents).then(r => { if (r !== null) setAsk(null); }); }}><label className="field">{what}<input inputMode="decimal" required value={ask} onChange={e => setAsk(e.target.value)} /></label><button type="submit" disabled={blocked || !cents}>Ask</button></form>}
        </>
    );
}
function Ask({ a, p, x }: { a: AskKnown; p: PageKnown; x: Shared }) {
    return (
        <li data-testid="ask"><strong>{a.kind} for {a.user}</strong><span className={`state ${a.status}`}>{STATUS[a.status]}</span>
            <p>{a.text}</p>
            <span className="muted small">{[a.paidCents !== null ? `${usd(a.paidCents)} paid` : usd(a.cents), a.minutes && `${count(a.minutes)} min`, a.counterCents !== null && `you asked for ${usd(a.counterCents)}`, a.due && `${a.booked ? 'on' : 'by'} ${whenOf(a.due)}`, `came ${whenOf(a.at)}`].filter(Boolean).join(' · ')}</span>
            {a.can && x.may && <Say name={`${a.kind} for ${a.user}`} what="Your price in $, all of it" blocked={x.blocked} more send={(say, cents) => x.client.world({ op: 'request', page: p.id, request: a.id, say, cents })} />}</li>
    );
}
function Sponsor({ d, p, x }: { d: SponsorKnown; p: PageKnown; x: Shared }) {
    return (
        <li data-testid="sponsor"><strong>{d.name}</strong><span className={`state ${d.status}`}>{OFFER[d.status]}</span>
            <dl className="terms"><Figure name="They want">{d.deliver}</Figure><Figure name="They give">{d.pay === 'credit' ? `${usd(d.cents)} to spend${d.place ? ` at ${d.place}` : ' with them'}` : `${usd(d.cents)}, paid when it is posted`}</Figure>
                {d.who && <Figure name="Who is in it">{d.who}</Figure>}<Figure name={d.due ? 'Posted by' : 'Time to post it'}>{d.due ? whenOf(d.due) : `${many(d.days, 'day')} from your yes`}</Figure>
                {d.can && <Figure name="Answer by">{whenOf(d.respondBy)}</Figure>}{d.leftCents !== null && <Figure name="Credit left">{usd(d.leftCents)}</Figure>}{d.post && <Figure name="Posted as">{d.post}</Figure>}</dl>
            {d.can && x.may && <Say name={d.name} what="Your price in $" blocked={x.blocked} more={!d.countered} send={(say, cents) => x.client.world({ op: 'sponsor', page: p.id, deal: d.id, say, cents })} />}</li>
    );
}

function Audience({ p, x }: { p: PageKnown; x: Shared }) {
    return (
        <>
            <dl className="figures"><Figure name="Followers">{p.followers === null ? 'None yet' : count(p.followers)}</Figure>{p.subscribers !== null && <Figure name="Subscribers">{count(p.subscribers)}{p.subPriceCents ? `, ${usd(p.subPriceCents)} a month` : ''}</Figure>}{p.views !== null && <Figure name="Views">{count(p.views)}</Figure>}</dl>
            <section aria-labelledby="comments"><h4 id="comments">Comments</h4><p className="muted small">Everyone on the page can read these.</p><Lines of={p.comments} what="comments" unread={p.unread.comments} empty="No comments." p={p} x={x} /></section>
        </>
    );
}
/** Drawn at first, and added at a time. */
const SOME = 20;
function Lines({ of, what, unread, empty, p, x }: { of: readonly FanLine[]; what: 'comments' | 'inbox'; unread: number; empty: string; p: PageKnown; x: Shared }) {
    const [n, more] = useState(SOME);
    return (
        <>
            {unread > 0 && x.may && <button type="button" disabled={x.blocked} onClick={() => void x.client.world({ op: 'pageSeen', page: p.id, what })}>Mark all as read</button>}
            {!of.length && <p className="muted">{empty}</p>}
            <ul>{of.slice(0, n).map(l => <Line key={l.id} l={l} p={p} x={x} />)}</ul>
            {of.length > n && <button type="button" className="quiet" onClick={() => more(n + SOME)}>Show more</button>}
        </>
    );
}
function Line({ l, p, x }: { l: FanLine; p: PageKnown; x: Shared }) {
    const [text, setText] = useKept(`${x.keep}:to:${l.id}`), [open, setOpen] = useState(!!text), send = async (e: FormEvent) => { e.preventDefault(); if (text.trim() && !x.blocked && await x.client.world({ op: 'answerFan', page: p.id, item: l.id, text: text.trim() }) !== null) { setText(''); setOpen(false); } };
    return (
        <li data-testid="fan-line"><span><strong>{l.mine ? `You to ${l.user}` : l.user}</strong>{l.unread && !l.mine && <span className="news">New</span>}</span><p>{l.text}</p>
            <span className="muted small">{[whenOf(l.at), l.badge, l.tipCents !== null && `${usd(l.tipCents)} tip`, l.post && `on ${l.post}`, l.pinned && 'pinned'].filter(Boolean).join(' · ')}</span>
            {l.reply && <p className="answered"><span className="muted small">{l.reply.by ?? p.name} answered: </span>{l.reply.text}</p>}
            {!l.reply && !l.mine && x.may && (open ? <form className="post-form" onSubmit={e => void send(e)}><label className="field">Answer to {l.user}<textarea rows={2} maxLength={300} value={text} onChange={e => setText(e.target.value)} /></label>
                <div className="row"><button type="submit" className="primary" disabled={x.blocked || !text.trim()}>{p.comments.some(c => c.id === l.id) ? 'Answer in public' : 'Send answer'}</button><button type="button" onClick={() => setOpen(false)}>Not now</button></div></form>
                : <button type="button" aria-label={`Answer ${l.user}`} onClick={() => setOpen(true)}>Answer</button>)}</li>
    );
}

function Earnings({ p, x }: { p: PageKnown; x: Shared }) {
    const m = p.money, why = m.why === 'less' ? `${p.name} pays out from ${usd(m.minPayoutCents)}.` : m.availableCents ? m.why : '', next = m.held[0];
    return (
        <>
            <dl className="figures">
                <Figure name="Expected, not earned yet" id="expected">{usd(m.expectedCents)}</Figure><Figure name="Held for now" id="held">{usd(m.heldCents)}</Figure>
                <Figure name="Ready to cash out" id="ready">{usd(m.availableCents)}</Figure><Figure name="Paid out so far" id="paid">{usd(m.paidCents)}</Figure></dl>
            <p className="muted small">Expected is what accepted requests and sponsors pay once they are done. It is not in any other number.</p>
            {m.availableCents > 0 && x.may && <div className="row"><button type="button" className="primary" disabled={x.blocked || !m.can} onClick={() => void x.client.world({ op: 'cashOut', page: p.id })}>Cash out {usd(m.availableCents)}{m.account ? ` to ${m.account}` : ''}</button></div>}
            {why && <p className="muted">{why}</p>}
            <p className="muted small">{[`${p.name} keeps ${Number(p.feePct.toFixed(1))}% of each sale`, m.holdHours > 0 && `holds it for ${m.holdHours < 1 ? `${Math.round(m.holdHours * 60)} minutes` : many(m.holdHours, 'hour')}`, m.account ? `${m.settleHour === null ? 'then pays it by itself' : `then pays it by itself at ${m.settleHour % 12 || 12} ${m.settleHour < 12 ? 'AM' : 'PM'}`} to ${m.account}` : 'and has no account to pay it to'].filter(Boolean).join(', ')}.</p>
            {next && <section aria-labelledby="held"><h4 id="held">Held</h4><ul>{m.held.map(h => <li key={h.id} data-testid="held-sale"><strong>{h.what}</strong><span>{usd(h.grossCents)} less {usd(h.feeCents)} in fees: {usd(h.netCents)}</span><span className="muted small">{[h.count > 1 && `${count(h.count)} sales`, `sold ${whenOf(h.at)}`, `clears ${whenOf(h.clears)}`].filter(Boolean).join(' · ')}</span></li>)}</ul></section>}
            {m.payouts.length > 0 && <section aria-labelledby="paid-out"><h4 id="paid-out">Paid out</h4><ul>{m.payouts.map(o => <li key={o.at} data-testid="payout"><strong>{usd(o.cents)}</strong><span className="muted small">{whenOf(o.at)} · {many(o.sales, 'sale')}</span></li>)}</ul></section>}
        </>
    );
}

function Bank({ bank, show }: { bank: NonNullable<PagesView['bank']>; show: (line: string) => void }) {
    const [n, more] = useState(SOME);
    return (
        <>
            {bank.accounts.map(a => (
                <section key={a.id} aria-labelledby={`a-${a.id}`} data-testid="account"><h4 id={`a-${a.id}`}>{a.name}</h4><p className="balance" data-testid="balance">{usd(a.cents)}</p>
                    {!a.lines.length && <p className="muted">Nothing has come in or gone out yet.</p>}
                    <ul>{a.lines.slice(0, n).map((l, i) => <li key={i} data-testid="ledger"><details><summary><span className="fill">{l.memo || (l.cents < 0 ? 'Paid' : 'Received')}</span> <span>{l.cents > 0 ? '+' : ''}{usd(l.cents)}</span> <span className="muted small">{whenOf(l.at)}</span></summary><From source={l.source} show={show} /></details></li>)}</ul>
                    {a.lines.length > n && <button type="button" className="quiet" onClick={() => more(n + SOME)}>Show earlier</button>}</section>))}
            {bank.owed.length > 0 && <section aria-labelledby="owed"><h4 id="owed">Owed</h4><ul>{bank.owed.map(d => <li key={d.id}><strong>{d.name}</strong><span>{usd(d.cents)}{d.due && <span className="muted small"> due {whenOf(d.due)}</span>}</span></li>)}</ul></section>}
            {bank.bills.length > 0 && <section aria-labelledby="bills"><h4 id="bills">Bills</h4><ul>{bank.bills.map(b => <li key={b.id}><strong>{b.name}</strong><span>{usd(b.cents)}{b.next && <span className="muted small"> {b.auto ? 'paid by itself' : 'due'} {whenOf(b.next)}</span>}</span></li>)}</ul></section>}
            <p className="muted small">This is the story’s money, not yours. Nothing here reaches a real bank.</p>
        </>
    );
}
