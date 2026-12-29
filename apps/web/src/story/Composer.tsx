// Where the player writes. There is one text box for the life of the page: growing, going full height, folding and
// opening a panel never replace it, so the caret, the selection and a half-composed word survive.
import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';
import type { StoryClient, StoryState } from '../protocol/story.ts';
import { Icon } from '../shell/icons.tsx';

/** Enter sends where there is a keyboard and a pointer; on a touch screen it starts a new line, and Send sends. */
export const touch = () => matchMedia('(pointer: coarse)').matches;

export function Composer({ s, client, onFocus }: { s: StoryState; client: StoryClient; onFocus: (on: boolean) => void }) {
    const box = useRef<HTMLTextAreaElement>(null);
    const [big, setBig] = useState(false);
    const blocked = s.status !== 'live' || !!s.pending || !!s.sent;
    const send = () => { if (!blocked && s.draft.trim()) { setBig(false); void client.send(); } };
    const keys = (e: KeyboardEvent<HTMLTextAreaElement>) => {
        if (e.nativeEvent.isComposing || e.keyCode === 229) return; // choosing a word is not sending
        if (e.key === 'Escape' && big) { e.preventDefault(); setBig(false); return; }
        if (e.key !== 'Enter' || e.shiftKey || e.altKey) return;
        const asked = e.ctrlKey || e.metaKey;
        if (!asked && (big || touch())) return;
        e.preventDefault();
        if (!e.repeat) send();
    };
    // Grow with the text up to the height the style sheet allows.
    useLayoutEffect(() => { const t = box.current!; t.style.height = ''; if (!big) t.style.height = `${t.scrollHeight + 2}px`; }, [s.draft, big, s.branch]);
    // A draft kept on this device comes back with its caret, unless the player is already there.
    useEffect(() => { const c = client.caret(), t = box.current; if (c && t && document.activeElement !== t) t.setSelectionRange(c.start, c.end); }, [client, s.branch]);

    const where = !s.kept ? null : s.pending ? 'Writing' : s.sent ? 'Sent' : s.draft ? 'Draft, kept on this device' : s.saved ? 'Saved' : '';
    return (
        <form className={big ? 'composer big' : 'composer'} onSubmit={e => { e.preventDefault(); send(); }}>
            {s.notice && <p className="alert" role="alert">{s.notice}</p>}
            {!s.kept && <p className="alert" role="alert">This device has no room to keep your text. It is safe only while this page is open. <button type="button" className="quiet" onClick={() => void navigator.clipboard.writeText(s.draft || s.sent?.text || s.spare?.text || '')}>Copy it</button></p>}
            {s.spare && (
                <div className="spare" role="group" aria-label="Text kept for you">
                    <p className="muted small">{s.spare.why === 'branch' ? 'You were writing this when the story moved to another branch. It is still kept there.' : s.spare.why === 'tab' ? 'Another tab has this text for the same story.' : 'This was not sent into the story:'}</p>
                    <p className="spare-text">{s.spare.text}</p>
                    <button type="button" className="quiet" onClick={() => { client.takeSpare(); box.current?.focus(); }}>Put it in the box</button>
                    <button type="button" className="quiet" onClick={client.dropSpare}>{s.spare.why === 'sent' ? 'Throw it away' : 'Leave it there'}</button>
                </div>
            )}
            <div className="write">
                <label htmlFor="turn" className="sr-only">Your turn</label>
                <textarea id="turn" ref={box} rows={1} value={s.draft} disabled={!s.branch} placeholder="What do you do?" aria-describedby="turn-help"
                    onChange={e => client.setDraft(e.target.value, e.target.selectionStart, e.target.selectionEnd)}
                    onSelect={e => client.setCaret(e.currentTarget.selectionStart, e.currentTarget.selectionEnd)}
                    onKeyDown={keys} onFocus={() => onFocus(true)} onBlur={() => onFocus(false)} />
                <span id="turn-help" className="sr-only">Enter sends; on a touch screen or in the full page it starts a new line. Shift and Enter always starts a new line, Control or Command and Enter always sends.</span>
                <div className="write-tools">
                    <span className="muted small" data-testid="turn-state">{where}</span>
                    {s.pending && s.story?.role !== 'viewer' && <button type="button" onClick={() => void client.stop()}><Icon name="stop" /><span>Stop</span></button>}
                    <button type="button" className="icon" aria-pressed={big} aria-label="Write on the full page" onClick={() => { setBig(!big); box.current?.focus(); }}><Icon name={big ? 'close' : 'expand'} /></button>
                    <button type="submit" className="primary" disabled={blocked || !s.draft.trim()}><Icon name="send" /><span>Send</span></button>
                </div>
            </div>
        </form>
    );
}
