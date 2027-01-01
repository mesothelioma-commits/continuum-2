// The story as it reads: one column, the newest passage just above the composer while the reader is there. Someone
// reading further up is never moved: not by new words, a panel, a fold or another text size.
import { Fragment, memo, useCallback, useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';
import type { Message } from '@cn2/contracts';
import type { Place } from '../protocol/drafts.ts';
import type { StoryClient, StoryState } from '../protocol/story.ts';
import { prose, type Piece } from './prose.ts';
import { Icon } from '../shell/icons.tsx';

const Pieces = ({ parts }: { parts: readonly Piece[] }) => parts.map((p, i) => ('parts' in p ? <span key={i} className={p.kind}><Pieces parts={p.parts} /></span> : p.kind === 'plain' ? p.text : <span key={i} className={p.kind}>{p.text}</span>));
const Passage = memo(({ text }: { text: string }) => <span className="prose"><Pieces parts={prose(text)} /></span>);
/** `stop`: the one options button Tab comes to; the arrow keys go to the others. */
const Line = memo(({ m, stop, options, source }: { m: Message; source: boolean; stop: boolean; options: (id: string) => void }) => <div className={`line ${m.role}`} data-line={m.id} aria-current={source ? 'location' : undefined} tabIndex={-1} data-testid="message"><button type="button" className="icon options" tabIndex={stop ? 0 : -1} aria-label={m.role === 'player' ? 'Options for your words' : 'Options for the reply'} onClick={() => options(m.id)}><Icon name="options" /></button><span className="who">{m.role === 'player' ? 'You' : 'Narrator'}</span><Passage text={m.text} /></div>);

const UNDO = { change: ['Undo the last change', 'Do that change again'], edit: ['Undo the edit', 'Edit it again'], delete: ['Put the line back', 'Take the line out again'] } as const;
/** Which of its turn's replies this is, and the ways to the ones beside it. */
const Replies = ({ m, blocked, go }: { m: Message; blocked: boolean; go: (seq: number, way: 'before' | 'after', branch: string) => void }) => m.alternates && (
    <div className="replies" role="group" aria-label={`Reply ${m.alternates.n} of ${m.alternates.of}`} data-turn={m.seq}>
        {(['before', 'after'] as const).map(way => { const to = m.alternates![way]; return <button key={way} type="button" className="icon" data-way={way} aria-label={way === 'before' ? 'The reply before' : 'The reply after'} disabled={blocked || !to} onClick={() => go(m.seq, way, to!)}><Icon name={way} /></button>; })}
        <span className="muted small" aria-hidden="true">{m.alternates.n} of {m.alternates.of}</span>
    </div>
);

/** This close to the end counts as being there; this close to the edge of what is loaded, more is fetched. */
const NEAR = 48, AHEAD = 900;
export function Transcript({ s, client, options, covered }: { covered: boolean; s: StoryState; client: StoryClient; options: (id: string) => void }) {
    const blocked = s.status !== 'live' || !!s.pending || !!s.sent, mayWrite = !!s.story && s.story.role !== 'viewer', newest = s.later ? undefined : s.messages.at(-1);
    const [at, setAt] = useState<string | null>(null), stop = s.messages.some(m => m.id === at) ? at : s.messages.at(-1)?.id;
    /** Up and down between the lines' options; Home and End to the first and last on the page. */
    const rove = (e: KeyboardEvent<HTMLElement>) => {
        const b = (e.target as HTMLElement).closest<HTMLElement>('.options');
        if (!b || !['ArrowUp', 'ArrowDown', 'Home', 'End'].includes(e.key)) return;
        e.preventDefault();
        const all = [...inner.current!.querySelectorAll<HTMLElement>('.options')], i = all.indexOf(b), to = all[e.key === 'Home' ? 0 : e.key === 'End' ? all.length - 1 : i + (e.key === 'ArrowUp' ? -1 : 1)];
        if (to) { setAt(to.parentElement!.dataset['line']!); to.focus(); }
    };
    /** Going between replies draws a new row: whoever pressed an arrow stays on the arrows. */
    const hop = useRef<{ seq: number; way: string } | null>(null);
    const go = useCallback((seq: number, way: 'before' | 'after', branch: string) => { hop.current = { seq, way }; void client.goToBranch(branch).then(ok => { if (!ok) hop.current = null; }); }, [client]);
    useLayoutEffect(() => {
        const h = hop.current, row = h && inner.current?.querySelector(`[data-turn="${h.seq}"]`);
        if (!h || !row || blocked) return;
        hop.current = null;
        (row.querySelector<HTMLElement>(`[data-way=${h.way}]:enabled`) ?? row.querySelector<HTMLElement>(':enabled'))?.focus();
    }, [s.branch, blocked]);
    const box = useRef<HTMLDivElement>(null), inner = useRef<HTMLDivElement>(null);
    const following = useRef(true), place = useRef<Place | null>(null);
    /** The size the place was last put right for, and where that left the scroll: neither is the reader moving. */
    const laid = useRef(''), own = useRef(-1);
    const sizeOf = (b: HTMLElement) => `${b.clientWidth}x${b.clientHeight}`;
    const [away, setAway] = useState(false), [fresh, setFresh] = useState(false);

    const toEnd = useCallback(() => { const b = box.current; if (b) b.scrollTop = b.scrollHeight; }, []);
    /** The end may not be loaded: until it is, scrolling is the page's own. */
    const jumping = useRef(false);
    /** The first line in view, and how far into it the top edge is: what stays put when everything is laid out again. */
    const remember = () => {
        const b = box.current;
        if (!b) return;
        const top = b.getBoundingClientRect().top;
        for (const el of b.querySelectorAll<HTMLElement>('[data-line]')) {
            const r = el.getBoundingClientRect();
            if (r.bottom > top) { place.current = { id: el.dataset['line']!, part: Math.max(0, (top - r.top) / Math.max(1, r.height)), ...(r.top > top ? { gap: r.top - top } : {}) }; return; }
        }
        place.current = null;
    };
    const restore = useCallback(() => {
        const b = box.current, p = place.current;
        if (!b) return;
        laid.current = sizeOf(b);
        if (following.current) return toEnd();
        const el = p && b.querySelector<HTMLElement>(`[data-line="${CSS.escape(p.id)}"]`);
        if (el) b.scrollTop += el.getBoundingClientRect().top + (p.gap ? -p.gap : p.part * el.getBoundingClientRect().height) - b.getBoundingClientRect().top;
        own.current = b.scrollTop;
    }, [toEnd]);
    const scrolled = () => {
        const b = box.current!;
        // The reader cannot scroll under a modal. A fold can still clamp scrollTop there.
        if (covered || jumping.current) return;
        if (sizeOf(b) !== laid.current || (!following.current && b.scrollTop === own.current)) return;
        const below = b.scrollHeight - b.scrollTop - b.clientHeight, atEnd = below < NEAR && !s.later;
        const crossed = following.current !== atEnd;
        following.current = atEnd;
        setAway(!atEnd);
        if (atEnd) setFresh(false);
        remember();
        if (crossed) keepNow(); else keep();
        if (s.earlier && b.scrollTop < AHEAD) void client.page('before');
        else if (s.later && below < AHEAD) void client.page('after');
    };

    /** The reading place is written down when the reader comes to rest, and when the page goes away. */
    const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
    const keepNow = useCallback(() => { clearTimeout(timer.current); timer.current = undefined; client.keepPlace(following.current ? null : place.current); }, [client]);
    const keep = () => { clearTimeout(timer.current); timer.current = setTimeout(keepNow, 250); };
    useEffect(() => {
        const f = () => { if (timer.current) keepNow(); };
        addEventListener('pagehide', f); document.addEventListener('visibilitychange', f);
        return () => { f(); removeEventListener('pagehide', f); document.removeEventListener('visibilitychange', f); };
    }, [keepNow]);

    const jump = async () => {
        clearTimeout(timer.current); timer.current = undefined;
        following.current = jumping.current = true; setFresh(false); setAway(false);
        await client.latest();
        requestAnimationFrame(() => { toEnd(); jumping.current = false; });
    };

    // Back where they were on their last visit.
    useLayoutEffect(() => { if (s.at) { following.current = false; place.current = s.at; setAway(true); restore(); if (s.at.find) { box.current?.querySelector<HTMLElement>(`[data-line="${CSS.escape(s.at.id)}"]`)?.focus({ preventScroll: true }); keepNow(); } } }, [s.at, restore, keepNow]);
    // Lines came or went at the edges: what is in front of the reader stays where it is.
    const edge = s.messages[0]?.id, all = s.earlier + s.messages.length + s.later;
    // The last scroll may not have been reported yet: look once more while the old lines are still there.
    const drawn = useRef(''), now = `${edge}|${s.later}`;
    if (!covered && now !== drawn.current && drawn.current && box.current && !following.current && sizeOf(box.current) === laid.current) remember();
    useLayoutEffect(() => { drawn.current = now; if (!following.current || !covered) restore(); }, [now, covered, restore]);
    const last = s.later ? '' : s.messages.at(-1)?.id, words = s.pending?.text.length ?? 0, waiting = !!s.sent;
    const known = useRef(0);
    useLayoutEffect(() => {
        if (following.current) toEnd(); else if (known.current && (all > known.current || words || waiting)) setFresh(true);
        known.current = all;
    }, [last, all, words, waiting, toEnd]);
    useEffect(() => {
        const seen = new ResizeObserver(restore);
        seen.observe(box.current!); seen.observe(inner.current!);
        return () => seen.disconnect();
    }, [restore]);

    return (
        <div className="read-area">
            <div className="read" ref={box} onScroll={scrolled} tabIndex={0} role="region" aria-label="Story">
                <div className="measure" ref={inner} onKeyDown={rove}>
                    <h1 dir="auto">{s.story?.title ?? 'Story'}</h1>
                    {s.status === 'live' && !s.messages.length && !s.pending && !s.sent && !s.stopped && <p className="muted" dir="auto">Nothing has happened yet.{mayWrite && ' Write the first turn below.'}</p>}
                    {s.earlier > 0 && <p><button type="button" className="quiet" onClick={() => void client.page('before')}>Show earlier lines ({s.earlier.toLocaleString('en-US')} more)</button></p>}
                    {s.messages.map(m => <Fragment key={m.id}><Line m={m} source={s.source?.id === m.id && (s.source.status === 'found' || s.source.status === 'cached')} stop={m.id === stop} options={options} />{m !== newest && <Replies m={m} blocked={blocked || !mayWrite} go={go} />}</Fragment>)}
                    {!s.messages.length && s.undo && mayWrite && !s.pending && !s.sent && <div className="row end"><button type="button" className="quiet" disabled={blocked} onClick={() => void client.undo()}>{UNDO[s.undo.what][s.undo.redo ? 1 : 0]}</button></div>}
                    {newest && !s.pending && !s.sent && mayWrite && (
                        <div className="row end">
                            <Replies m={newest} blocked={blocked} go={go} />
                            {newest.role === 'reply' && !newest.campaignLine && !s.practice &&
                                <button type="button" className="quiet" disabled={blocked} title="Change wording and keep the current world" onClick={() => void client.rewrite(newest.id)}>Rewrite reply</button>}
                            {newest.role === 'reply' && !newest.campaignLine && <button type="button" className="quiet" disabled={blocked} onClick={() => void client.again(newest.id)}>Alternate timeline</button>}
                            {s.undo && <button type="button" className="quiet" disabled={blocked} onClick={() => void client.undo()}>{UNDO[s.undo.what][s.undo.redo ? 1 : 0]}</button>}
                        </div>
                    )}
                    {s.later > 0 && <p><button type="button" className="quiet" onClick={() => void client.page('after')}>Show later lines ({s.later.toLocaleString('en-US')} more)</button></p>}
                    {s.recovery && s.recovery.status !== 'keeping' && !s.pending && !s.sent && !s.later && (
                        <div className="stopped">
                            <p role="status">{s.recovery.status === 'checking' ? 'Checking for an unfinished reply…' : s.recovery.status === 'failed' ? 'The unfinished reply could not be checked. Checking again will not send a turn.' : 'The unfinished reply is unavailable.'}</p>
                            <div className="row">
                                {s.recovery.status === 'failed' && <button type="button" disabled={blocked} onClick={() => void client.retryRecovery()}>Check unfinished reply</button>}
                                <button type="button" onClick={client.dropStopped}>Dismiss</button>
                            </div>
                        </div>
                    )}
                    {s.stopped && !s.pending && !s.sent && !s.later && (
                        <div className="stopped" role="group" aria-label="A stopped reply" data-testid="stopped">
                            <p className="muted small">Stopped. This much was written; it is not in the story.</p>
                            <div className="line reply"><Passage text={s.stopped.text} /></div>
                            <div className="row"><button type="button" disabled={blocked || !!s.recovery || !mayWrite} onClick={() => void client.keep()}>Keep it as the reply</button><button type="button" className="quiet" disabled={!!s.recovery} onClick={client.dropStopped}>Leave it out</button></div>
                        </div>
                    )}
                    {s.pending && !s.later && (
                        <div aria-busy="true" data-testid="pending">
                            {s.pending.playerText && <div className="line player"><span className="who">You</span><Passage text={s.pending.playerText} /></div>}
                            <div className="line reply"><span className="who">Narrator</span><Passage text={s.pending.text} /></div>
                            <p className="muted small">{s.pending.playerText ? 'Writing… not saved yet' : 'Rewriting… your current reply stays until the new version is saved.'}</p>
                        </div>
                    )}
                    {s.sent && !s.pending && !s.later && (
                        <div data-testid="sent">
                            <div className="line player"><span className="who">You</span><Passage text={s.sent.text} /></div>
                            <p className="muted small">{s.sent.unsure ? 'Sent, but no answer yet. Finding out whether it arrived…' : 'Sent. Waiting for the story…'}</p>
                        </div>
                    )}
                </div>
            </div>
            {away && <button type="button" className="jump" onClick={() => void jump()}><Icon name="down" />{fresh ? 'New below. Jump to latest' : 'Jump to latest'}</button>}
        </div>
    );
}
