// Where the player writes. There is one text box for the life of the page: growing, going full height, folding and
// opening a panel never replace it, so the caret, the selection and a half-composed word survive.
import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';
import type { StoryClient, StoryState } from '../protocol/story.ts';
import { Icon } from '../shell/icons.tsx';
import { enterSends } from '../shell/prefs.ts';

export function DraftWarning({ s }: { s: StoryState }) {
    const [failed, setFailed] = useState(false);
    const copy = async () => {
        try {
            await navigator.clipboard.writeText([s.spare?.text, s.sent?.text, s.competing, s.draft].filter(Boolean).join('\n\n'));
            setFailed(false);
        } catch { setFailed(true); }
    };
    return <p className="alert" role="alert">This device could not save all your text. Copy it before leaving this page. <button type="button" className="quiet" onClick={() => void copy()}>Copy it</button>{failed && ' Copy failed. Select the text and copy it before leaving.'}</p>;
}

export function CompareDrafts({ s, client }: { s: StoryState; client: StoryClient }) {
    if (s.competing === null || s.story?.role === 'viewer') return null;
    return (
        <section className="spare" aria-label="Compare drafts">
            <p role="status">Another tab changed the draft. Your words are in the box. Choose what to keep before sending.</p>
            <p className="spare-text" dir="auto">{s.competing || 'The other tab cleared the box or sent its turn.'}</p>
            <button type="button" onClick={() => client.resolveDraft('mine')}>Keep this box</button>
            {s.competing && <button type="button" onClick={() => client.resolveDraft('both')}>Combine both</button>}
            <button type="button" onClick={() => client.resolveDraft('shared')}>{s.competing ? 'Use other draft' : 'Clear this box'}</button>
        </section>
    );
}

export function Composer({ s, client, onFocus }: { s: StoryState; client: StoryClient; onFocus: (on: boolean) => void }) {
    const box = useRef<HTMLTextAreaElement>(null);
    const [big, setBig] = useState(false);
    const viewer = s.story?.role === 'viewer';
    const blocked = viewer || s.competing !== null || s.recovery?.status === 'keeping' || s.status !== 'live' || !!s.pending || !!s.sent;
    const send = () => { if (!blocked && s.draft.trim()) { setBig(false); void client.send(); } };
    const keys = (e: KeyboardEvent<HTMLTextAreaElement>) => {
        if (e.nativeEvent.isComposing || e.keyCode === 229) return; // choosing a word is not sending
        if (e.key === 'Escape' && big) { e.preventDefault(); setBig(false); return; }
        if (e.key !== 'Enter' || e.shiftKey || e.altKey) return;
        const asked = e.ctrlKey || e.metaKey;
        if (!asked && (big || !enterSends())) return;
        e.preventDefault();
        if (!e.repeat) send();
    };
    // Grow with the text up to the height the style sheet allows.
    useLayoutEffect(() => { const t = box.current!; t.style.height = ''; if (!big) t.style.height = `${t.scrollHeight + 2}px`; }, [s.draft, big, s.branch]);
    // A draft kept on this device comes back with its caret, unless the player is already there.
    useEffect(() => { const c = client.caret(), t = box.current; if (c && t && document.activeElement !== t) t.setSelectionRange(c.start, c.end); }, [client, s.branch]);

    const where = !s.kept ? null : s.pending ? 'Writing' : s.sent?.unsure ? 'Checking delivery' : s.sent ? 'Sent' :
        s.competing !== null ? 'Compare drafts' : s.draft ? 'Draft, kept on this device' : s.saved ? 'Saved' : '';
    const returned = s.receipt?.outcome === 'failed' || s.receipt?.outcome === 'missing';
    return (
        <form className={big ? 'composer big' : 'composer'} onSubmit={e => { e.preventDefault(); send(); }}>
            {s.notice && <p className="alert" role="alert">{s.notice}</p>}
            {returned && !viewer && !s.spare && s.draft && <div className="row">
                <span className="muted small">Review your words before sending again.</span>
                <button type="button" className="quiet" onClick={() => box.current?.focus()}>Review draft</button>
            </div>}
            {!s.kept && <DraftWarning s={s} />}
            <CompareDrafts s={s} client={client} />
            {s.spare && (
                <div className="spare" role="group" aria-label="Text kept for you">
                    <p className="muted small">{s.spare.why === 'branch' ? 'You were writing this when the story moved to another branch. It is still kept there.' : 'This was not sent into the story:'}</p>
                    <p className="spare-text" dir="auto">{s.spare.text}</p>
                    <button type="button" disabled={viewer || s.competing !== null} className="quiet" onClick={() => { client.takeSpare(); box.current?.focus(); }}>Put it in the box</button>
                    <button type="button" className="quiet" onClick={client.dropSpare}>{s.spare.why === 'sent' ? 'Throw it away' : 'Leave it there'}</button>
                </div>
            )}
            <div className="write">
                <label htmlFor="turn" className="sr-only">Your turn</label>
                <textarea dir="auto" id="turn" ref={box} rows={1} value={s.draft} disabled={!s.branch} readOnly={viewer} placeholder={viewer ? undefined : "What do you do?"} aria-describedby="turn-help" enterKeyHint={big || !enterSends() ? 'enter' : 'send'}
                    onChange={e => client.setDraft(e.target.value, e.target.selectionStart, e.target.selectionEnd)}
                    onSelect={e => client.setCaret(e.currentTarget.selectionStart, e.currentTarget.selectionEnd)}
                    onKeyDown={keys} onFocus={() => onFocus(true)} onBlur={() => onFocus(false)} />
                {viewer ? <span id="turn-help" className="muted small">Read only. You can copy your draft, but cannot send a turn.</span> : <span id="turn-help" className="sr-only">{big || !enterSends() ? 'Enter starts a new line.' : 'Enter sends.'} Shift and Enter always starts a new line, Control or Command and Enter always sends.</span>}
                <div className="write-tools">
                    <span className="muted small" role="status" aria-label="Turn status" data-testid="turn-state">{where}</span>
                    {s.pending && s.story?.role !== 'viewer' && <button type="button" onClick={() => void client.stop()}><Icon name="stop" /><span>Stop</span></button>}
                    <button type="button" className="icon" aria-pressed={big} aria-label="Write on the full page" onClick={() => { setBig(!big); box.current?.focus(); }}><Icon name={big ? 'close' : 'expand'} /></button>
                    <button type="submit" className="primary" disabled={blocked || !s.draft.trim()}><Icon name="send" /><span>Send</span></button>
                </div>
            </div>
        </form>
    );
}
