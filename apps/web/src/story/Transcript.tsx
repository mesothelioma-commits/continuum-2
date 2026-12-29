// The story as it reads: one column, the newest passage just above the composer while the reader is there. Someone
// reading further up is never moved: not by new words, a panel, a fold or another text size.
import { memo, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { Message } from '@cn2/contracts';
import type { StoryState } from '../protocol/story.ts';
import { prose, type Piece } from './prose.ts';
import { Icon } from '../shell/icons.tsx';

const Pieces = ({ parts }: { parts: readonly Piece[] }) => parts.map((p, i) => ('parts' in p ? <span key={i} className={p.kind}><Pieces parts={p.parts} /></span> : p.kind === 'plain' ? p.text : <span key={i} className={p.kind}>{p.text}</span>));
const Passage = memo(({ text }: { text: string }) => <span className="prose"><Pieces parts={prose(text)} /></span>);
const Line = memo(({ m }: { m: Message }) => <div className={`line ${m.role}`} data-line={m.id} data-testid="message"><span className="who">{m.role === 'player' ? 'You' : 'Narrator'}</span><Passage text={m.text} /></div>);

const NEAR = 48;
export function Transcript({ s }: { s: StoryState }) {
    const box = useRef<HTMLDivElement>(null), inner = useRef<HTMLDivElement>(null);
    const following = useRef(true), place = useRef<{ id: string; part: number } | null>(null);
    /** The size the place was last put right for, and where that left the scroll: neither is the reader moving. */
    const laid = useRef(''), own = useRef(-1);
    const sizeOf = (b: HTMLElement) => `${b.clientWidth}x${b.clientHeight}`;
    const [away, setAway] = useState(false), [fresh, setFresh] = useState(false);

    const toEnd = useCallback(() => { const b = box.current; if (b) b.scrollTop = b.scrollHeight; }, []);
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
        if (sizeOf(b) !== laid.current || (!following.current && b.scrollTop === own.current)) return;
        const atEnd = b.scrollHeight - b.scrollTop - b.clientHeight < NEAR;
        following.current = atEnd;
        setAway(!atEnd);
        if (atEnd) setFresh(false);
        remember();
    };

    const last = s.messages.at(-1)?.id, words = s.pending?.text.length ?? 0, waiting = !!s.sent;
    useLayoutEffect(() => { if (following.current) toEnd(); else setFresh(true); }, [last, words, waiting, toEnd]);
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
                    {s.messages.map(m => <Line key={m.id} m={m} />)}
                    {s.pending && (
                        <div aria-busy="true" data-testid="pending">
                            <div className="line player"><span className="who">You</span><Passage text={s.pending.playerText} /></div>
                            <div className="line reply"><span className="who">Narrator</span><Passage text={s.pending.text} /></div>
                            <p className="muted small">Writing… not saved yet</p>
                        </div>
                    )}
                    {s.sent && !s.pending && (
                        <div data-testid="sent">
                            <div className="line player"><span className="who">You</span><Passage text={s.sent.text} /></div>
                            <p className="muted small">{s.sent.unsure ? 'Sent, but no answer yet. Finding out whether it arrived…' : 'Sent. Waiting for the story…'}</p>
                        </div>
                    )}
                </div>
            </div>
            {away && <button type="button" className="jump" onClick={() => { following.current = true; toEnd(); setFresh(false); setAway(false); }}><Icon name="down" />{fresh ? 'New below. Jump to latest' : 'Jump to latest'}</button>}
        </div>
    );
}
