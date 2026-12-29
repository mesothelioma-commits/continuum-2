// The story as it reads: one column, the newest passage just above the composer while the reader is there. Someone
// reading further up is never moved: not by new words, a panel, a fold or another text size.
import { memo, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { Message } from '@cn2/contracts';
import type { StoryClient, StoryState } from '../protocol/story.ts';
import { prose, type Piece } from './prose.ts';
import { Icon } from '../shell/icons.tsx';

const Pieces = ({ parts }: { parts: readonly Piece[] }) => parts.map((p, i) => ('parts' in p ? <span key={i} className={p.kind}><Pieces parts={p.parts} /></span> : p.kind === 'plain' ? p.text : <span key={i} className={p.kind}>{p.text}</span>));
const Passage = memo(({ text }: { text: string }) => <span className="prose"><Pieces parts={prose(text)} /></span>);
const Line = memo(({ m }: { m: Message }) => <div className={`line ${m.role}`} data-line={m.id} tabIndex={-1} data-testid="message"><span className="who">{m.role === 'player' ? 'You' : 'Narrator'}</span><Passage text={m.text} /></div>);

/** This close to the end counts as being there; this close to the edge of what is loaded, more is fetched. */
const NEAR = 48, AHEAD = 900;
export function Transcript({ s, client }: { s: StoryState; client: StoryClient }) {
    const box = useRef<HTMLDivElement>(null), inner = useRef<HTMLDivElement>(null);
    const following = useRef(true), place = useRef<{ id: string; part: number } | null>(null);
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
            if (r.bottom > top) { place.current = { id: el.dataset['line']!, part: (top - r.top) / Math.max(1, r.height) }; return; }
        }
        place.current = null;
    };
    const restore = useCallback(() => {
        const b = box.current, p = place.current;
        if (!b) return;
        laid.current = sizeOf(b);
        if (following.current) return toEnd();
        const el = p && b.querySelector<HTMLElement>(`[data-line="${CSS.escape(p.id)}"]`);
        if (el) b.scrollTop += el.getBoundingClientRect().top + p.part * el.getBoundingClientRect().height - b.getBoundingClientRect().top;
        own.current = b.scrollTop;
    }, [toEnd]);
    const scrolled = () => {
        const b = box.current!;
        if (jumping.current) return;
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
    if (now !== drawn.current && drawn.current && box.current && !following.current && sizeOf(box.current) === laid.current) remember();
    useLayoutEffect(() => { drawn.current = now; if (!following.current) restore(); }, [now, restore]);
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
                <div className="measure" ref={inner}>
                    <h1>{s.story?.title ?? 'Story'}</h1>
                    {s.status === 'live' && !s.messages.length && !s.pending && !s.sent && <p className="muted">Nothing has happened yet. Write the first turn below.</p>}
                    {s.earlier > 0 && <p><button type="button" className="quiet" onClick={() => void client.page('before')}>Show earlier lines ({s.earlier.toLocaleString('en-US')} more)</button></p>}
                    {s.messages.map(m => <Line key={m.id} m={m} />)}
                    {s.later > 0 && <p><button type="button" className="quiet" onClick={() => void client.page('after')}>Show later lines ({s.later.toLocaleString('en-US')} more)</button></p>}
                    {s.pending && !s.later && (
                        <div aria-busy="true" data-testid="pending">
                            <div className="line player"><span className="who">You</span><Passage text={s.pending.playerText} /></div>
                            <div className="line reply"><span className="who">Narrator</span><Passage text={s.pending.text} /></div>
                            <p className="muted small">Writing… not saved yet</p>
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
