// Putting something right (P10.3-1, UX02-49): choose what is so, see in words what that changes, then approve it. The
// approval is for what was shown: once the story has moved on, or it took too long, the same proposal is shown again as
// it would be now and has to be approved again. What was typed stays until it is done or cancelled.
import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import type { ChangeRow, ChangeWords, Correction, CorrectionChoices, PersonFact, ThingView } from '@cn2/contracts';
import type { StoryClient, StoryState } from '../protocol/story.ts';
import { ApiError, previewCorrection, readChoices } from '../protocol/api.ts';
import { useLoaded } from './loaded.ts';
import { whenOf } from './Source.tsx';

const say = (r: ChangeRow, x: string) => (r.time ? whenOf(x) : x);
export function Words({ words, you }: { words: ChangeWords; you: string | null }) {
    return (
        <>
            {words.rows.length > 0 && <ul className="changes">{words.rows.map((r, i) => <li key={i} data-testid="change">
                <strong>{[r.name, r.what].filter(Boolean).join(': ') || 'Something new'}</strong>
                {r.was !== null && r.then !== null ? <><span><span className="muted">Now: </span>{say(r, r.was)}</span><span><span className="muted">Then: </span>{say(r, r.then)}</span></>
                    : r.then !== null ? <span><span className="muted">New: </span>{say(r, r.then)}</span> : <span><span className="muted">Goes: </span>{say(r, r.was!) || 'it is taken out'}</span>}
            </li>)}</ul>}
            {words.more && <p className="muted small" data-testid="more">{words.rows.length ? 'It also changes' : 'It changes'} something {you ?? 'the character you play'} could not tell. What it is stays unsaid here.</p>}
            {!words.rows.length && !words.more && <p className="muted small">It makes no difference that could be told.</p>}
        </>
    );
}

export type Shown = { head: string; words: ChangeWords; token?: string; expiresAt?: string };
export function Proposal({ s, client, blocked, look, make, label, top, cancel, done }: {
    s: StoryState; client: StoryClient; blocked: boolean; look: (head: string) => Promise<Shown>;
    make: (x: Shown) => ReturnType<StoryClient['approve']>; label: string; /** Straight under the panel's own heading. */ top?: boolean; cancel: () => void; done: () => void;
}) {
    const [got, set] = useState<Shown | { failed: string; denied?: boolean } | null>(null);
    const [missed, setMissed] = useState(''), [busy, setBusy] = useState(false);
    const head = useRef<HTMLHeadingElement>(null), request = useRef(0), id = useId();
    const offline = s.status !== 'live';
    const denied = () => {
        set({ failed: 'This change is no longer available to you. Close it to return.', denied: true });
        client.reload();
    };
    const ask = () => {
        const mine = ++request.current;
        set(null); setMissed(''); head.current?.focus();
        if (offline) return set({ failed: 'Reconnect to see the change.' });
        look(s.head).then(x => { if (mine === request.current) set(x); }, (e: unknown) => {
            if (mine !== request.current) return;
            if (e instanceof ApiError && [401, 403, 404].includes(e.status)) return denied();
            const old = e instanceof ApiError && e.status === 412;
            if (old) client.reload();
            set({ failed: old ? 'The story changed just now. Look again.' : e instanceof ApiError && e.body ? e.body.message : 'The server did not answer. Try again.' });
        });
    };
    // Approval is always explicit, including after the story moves or a preview expires.
    useEffect(() => { ask(); return () => { request.current++; }; }, []);
    const shown = got && 'words' in got ? got : null;
    const until = shown?.expiresAt ? Date.parse(shown.expiresAt) : Infinity;
    useEffect(() => {
        if (!Number.isFinite(until)) return;
        const timer = setTimeout(() => setMissed(m => m || 'This preview has expired.'), Math.max(0, until - Date.now()));
        return () => clearTimeout(timer);
    }, [until]);
    const old = !!shown && (!!missed || shown.head !== s.head);
    // A deliberately private effect is still a change. Only an entirely empty preview is a no-op.
    const empty = shown && !shown.words.rows.length && !shown.words.more;
    const removed = got && 'failed' in got && got.denied;
    const go = async () => {
        if (!shown || empty || busy || blocked || old) return;
        if (Date.now() >= until) return setMissed('This preview has expired.');
        const mine = request.current;
        setBusy(true);
        const result = await make(shown);
        if (result === 'saved') return done();
        if (mine !== request.current) return;
        setBusy(false);
        if (result === 'denied') return denied();
        if (result === 'unknown') {
            setMissed('The result is uncertain. Check the story before trying again.');
            client.reload();
        } else setMissed(result === 'stale' ? 'The story changed. Nothing was changed by this approval.' :
            result === 'busy' ? 'Wait for the current turn to finish.' : result.failed);
    };
    const H = top ? 'h3' : 'h4';
    return (
        <section aria-labelledby={id} className="stack proposal" data-testid="proposal">
            <H id={id} ref={head} tabIndex={-1}>What this changes</H>
            {!got && <p className="muted" role="status">Looking…</p>}
            {got && 'failed' in got && <p role="alert" className="warn">{got.failed}</p>}
            {shown && <Words words={shown.words} you={s.scene?.you.name ?? null} />}
            {old && !busy && <p role="alert" className="warn">{missed || 'The story has changed since this was shown.'} Look at it again before you decide.</p>}
            {blocked && !busy && shown && <p role="status">{offline ? 'Offline. You can review these words or cancel. Reconnect to approve.' : s.tools === 'stale' ? 'Refresh the story before approving.' : 'Wait for the current turn to finish before approving.'}</p>}
            {busy && <p role="status">Saving the change…</p>}
            <div className="row">
                {removed || (empty && !old) ? null : got && (old || 'failed' in got) ? <button type="button" className="primary" disabled={busy || offline} onClick={ask}>See what it changes now</button> : <button type="button" className="primary" disabled={blocked || busy || !shown} onClick={() => void go()}>{label}</button>}
                <button type="button" className="quiet" disabled={busy} onClick={cancel}>{empty ? 'Close' : 'Cancel'}</button>
            </div>
            {shown && !old && !empty && <p className="muted small">It can be undone until something else happens.</p>}
        </section>
    );
}
/** Takes back what was changed by hand while this page was open: on a phone the story's own button is behind it. */
export function Undo({ s, client, blocked }: ForFix) {
    const [first] = useState(s.head);
    if (s.head === first || s.undo?.what !== 'change' || s.story?.role === 'viewer') return null;
    return <p className="row"><span className="muted small">{s.undo.redo ? 'The last change was undone.' : 'The story has been changed.'}</span><button type="button" className="quiet" disabled={blocked} onClick={() => void client.undo()}>{s.undo.redo ? 'Do it again' : 'Undo it'}</button></p>;
}
const correct = (s: StoryState, of: Correction['of']) => (head: string) => previewCorrection(s.story!.id, { expectedHead: head, of });
type ForFix = { s: StoryState; client: StoryClient; blocked: boolean };

/** One fact on someone's page. */
export function FactFix({ s, client, blocked, who, f }: ForFix & { who: string; f: PersonFact }) {
    const [text, setText] = useState<string | null>(null), [ask, setAsk] = useState<string | null>(null), open = useRef<HTMLButtonElement>(null), box = useRef<HTMLTextAreaElement>(null), was = useRef(false), id = useId();
    useLayoutEffect(() => { if (text !== null) { if (ask === null) box.current?.focus(); } else if (was.current && ask === null) open.current?.focus(); was.current = text !== null || ask !== null; }, [text === null, ask]);
    const name = f.name ? `${f.name}: ${f.text}` : f.text;
    if (ask !== null) return <Proposal {...{ s, client, blocked }} look={correct(s, { kind: 'person', id: who, fact: f.id, name: f.name, text: ask })} make={x => client.approve(x.head, { token: x.token! })} label={ask ? 'Change it' : 'Take it out'} cancel={() => setAsk(null)} done={() => { if (!ask) was.current = false; setAsk(null); setText(null); if (!ask) document.getElementById('person')?.focus(); }} />;
    if (text === null) return <div className="row"><button type="button" className="quiet" ref={open} aria-label={`${f.fix === 'removal' ? 'Take it out' : 'Put it right'}: ${name}`} onClick={() => (f.fix === 'removal' ? setAsk('') : setText(f.text))}>{f.fix === 'removal' ? 'Take it out' : 'Put it right'}</button></div>;
    return (
        <div className="stack">
            <label htmlFor={id}>What is so</label><textarea id={id} ref={box} rows={2} maxLength={1500} value={text} onChange={e => setText(e.target.value)} />
            <p className="muted small">Set by hand from now on. The line it came with stays as it is.</p>
            <div className="row"><button type="button" className="primary" disabled={!text.trim() || text.trim() === f.text} onClick={() => setAsk(text.trim())}>See what it changes</button><button type="button" onClick={() => setAsk('')}>Take it out</button><button type="button" className="quiet" onClick={() => setText(null)}>Cancel</button></div>
        </div>
    );
}

const HOW = { carried: 'With', worn: 'Worn by', in: 'In the', on: 'On the', place: 'In' } as const;
type Set = Extract<Correction['of'], { kind: 'thing' }>['set'];
export function ThingFix({ s, client, blocked, t }: ForFix & { t: ThingView }) {
    const [open, setOpen] = useState(false), button = useRef<HTMLButtonElement>(null), was = useRef(false);
    useLayoutEffect(() => { if (!open && was.current) button.current?.focus(); was.current = open; }, [open]);
    return open ? <ThingForm {...{ s, client, blocked, t }} close={gone => { if (gone) was.current = false; setOpen(false); }} /> : <div className="row"><button type="button" className="quiet" ref={button} onClick={() => setOpen(true)}>Something here is not right</button></div>;
}
function ThingForm({ s, client, blocked, t, close }: ForFix & { t: ThingView; /** `gone`: the thing went with it, and this page's button too. */ close: (gone?: boolean) => void }) {
    const got = useLoaded<CorrectionChoices>(s, client, `choices ${t.id}`, () => readChoices(s.story!.id, t.id));
    // What is typed, against nothing: a field not touched follows the story.
    const [x, set] = useState<Partial<Record<'where' | 'owner' | 'name' | 'count' | 'condition' | 'detail', string>>>({}), [ask, setAsk] = useState<Set | null>(null), head = useRef<HTMLHeadingElement>(null), id = useId();
    useLayoutEffect(() => { if (!ask) head.current?.focus(); }, [ask]);
    if (ask) return <Proposal {...{ s, client, blocked }} look={correct(s, { kind: 'thing', id: t.id, set: ask })} make={y => client.approve(y.head, { token: y.token! })} label={ask.gone ? 'Take it out of the story' : 'Change it'} cancel={() => setAsk(null)} done={() => { close(ask.gone); if (ask.gone) document.getElementById('thing')?.focus(); }} />;
    const put = (k: keyof typeof x) => (e: { target: { value: string } }) => set(o => ({ ...o, [k]: e.target.value })), c = got !== null && typeof got === 'object' ? got : null;
    const count = x.count === undefined ? undefined : Number(x.count), bad = x.name?.trim() === '' ? 'It needs a name.' : count !== undefined && (x.count!.trim() === '' || !(count >= 0 && count <= 1_000_000)) ? 'How many is a number, from 0 up.' : null;
    const spot = c?.where.find(w => `${w.how} ${w.id}` === x.where), said: Set = {
        ...(spot ? { where: { how: spot.how, id: spot.id } } : {}), ...(x.owner !== undefined && x.owner !== (t.owner?.id ?? '') ? { owner: x.owner || null } : {}), ...(x.name !== undefined && x.name.trim() !== t.name ? { name: x.name.trim() } : {}),
        ...(count !== undefined && count !== t.count ? { count } : {}), ...(x.condition !== undefined && x.condition.trim() !== t.condition ? { condition: x.condition.trim() } : {}), ...(x.detail !== undefined && x.detail.trim() !== t.detail ? { detail: x.detail.trim() } : {}),
    };
    const owners = c ? [...(t.owner && !c.owners.some(o => o.id === t.owner!.id) ? [t.owner] : []), ...c.owners] : [];
    const missing = !!x.where && !spot || !!x.owner && !owners.some(o => o.id === x.owner);
    const reason = s.status !== 'live' ? 'Reconnect before checking this change.' :
        c?.head !== s.head || t.head !== s.head ? 'Checking the latest choices.' :
        missing ? 'A choice is no longer available. Choose again or cancel.' :
        bad || (!Object.keys(said).length ? 'Choose or edit something to see what changes.' : null);
    return (
        <section aria-labelledby={id} className="stack" data-testid="fix-thing">
            <h4 id={id} ref={head} tabIndex={-1}>What is so</h4>
            <p className="muted small">Set by hand from now on. The line it came with stays as it is.</p>
            {got === null && <p className="muted">Loading…</p>}
            {(got === 'failed' || got === 'gone') && <p>This could not be loaded. <button type="button" onClick={client.reload}>Try again</button></p>}
            {!c && <button type="button" onClick={() => close()}>Cancel</button>}
            {c && <>
                <label className="field">Where it is<select value={x.where ?? ''} onChange={put('where')}><option value="">As it is</option>{x.where && !spot && <option value={x.where} disabled>Unavailable</option>}{c.where.map(w => <option key={`${w.how} ${w.id}`} value={`${w.how} ${w.id}`}>{HOW[w.how]} {w.name}</option>)}</select></label>
                {c.can && <>
                    <label className="field">Belongs to<select value={x.owner ?? t.owner?.id ?? ''} onChange={put('owner')}><option value="">Nobody</option>{x.owner && !owners.some(o => o.id === x.owner) && <option value={x.owner} disabled>Unavailable</option>}{owners.map(o => <option key={o.id} value={o.id}>{o.name}</option>)}</select></label>
                    <label className="field">Name<input value={x.name ?? t.name} maxLength={120} onChange={put('name')} /></label>
                    {!t.away && <><label className="field">How many<input inputMode="decimal" value={x.count ?? String(t.count)} onChange={put('count')} /></label>
                        <label className="field">Condition<input value={x.condition ?? t.condition} maxLength={200} onChange={put('condition')} /></label>
                        <label className="field">Description<textarea rows={2} value={x.detail ?? t.detail} maxLength={2000} onChange={put('detail')} /></label></>}
                </>}
                {reason && <p role="status" className={missing || bad ? 'warn' : 'muted small'}>{reason}</p>}
                <div className="row"><button type="button" className="primary" disabled={!!reason} onClick={() => setAsk(said)}>See what it changes</button><button type="button" className="quiet" onClick={() => close()}>Cancel</button></div>
                {c.remove && <div className="row"><button type="button" disabled={s.status !== 'live' || c.head !== s.head || t.head !== s.head} onClick={() => setAsk({ gone: true })}>There is no such thing</button></div>}
            </>}
        </section>
    );
}
