// What waits for the owner (P08.3, P10.3-1, UX02-50). None of it has changed the story and none of it stops the player.
// Each says why it waits and the words it rests on; deciding shows first, in words, what it would change now.
import { StoryDiagnostics } from './Diagnostics.tsx';
import { useEffect, useRef, useState } from 'react';
import { CorrectionPreview, type ReviewItem } from '@cn2/contracts';
import type { StoryClient, StoryState } from '../protocol/story.ts';
import { call, ApiError, previewReview, readAgain, reviewsOf } from '../protocol/api.ts';
import { Proposal, Undo } from '../present/Correct.tsx';

const KIND: Record<ReviewItem['kind'], string> = { held: 'A change was held back', conflict: 'Something does not fit', untracked: 'A reply was not read for changes', suggestion: 'A suggestion' };

export function Reviews({ s, client, blocked, notice, line, source }: { s: StoryState; client: StoryClient; blocked: boolean; notice: boolean; /** The page of a line, to change its words. */ line: (id: string) => void; source: (line: string) => void }) {
    const [expanded,setExpanded] = useState({diagnostic:false,routine:false});
    const story = s.story!.id, [items, set] = useState<ReviewItem[] | 'failed' | null>(null), [said, setSaid] = useState(''), [again, setAgain] = useState(0), told = useRef<HTMLParagraphElement>(null);
    useEffect(() => { let on = true; reviewsOf(story).then(x => { if (on) set(x); }, () => { if (on) set('failed'); }); return () => { on = false; }; }, [story, s.reviews, s.head, again]);
    // What was decided on goes away, and the focus with it: it moves to the words that say so.
    const done = (words: string) => { setSaid(words); setAgain(n => n + 1); told.current?.focus(); };
    return (
        <div className="here">
            <p ref={told} tabIndex={-1} role="status" className={said ? 'good' : 'muted small'} data-testid="decided">{said || 'Only important decisions count on the flag. Diagnostics and routine entries can wait.'}</p>
            <StoryDiagnostics story={story} />
            <Repair {...{s,client,blocked,done}} />
            <Undo {...{ s, client, blocked }} />
            {blocked && <p className="muted small">{s.status !== 'live' ? 'Offline. Only already loaded changes can be reviewed.' : 'Wait for the current turn to finish before deciding.'}</p>}
            {items === null && <p className="muted">Loading…</p>}
            {items === 'failed' && <p className="muted">These could not be loaded. <button type="button" onClick={() => setAgain(n => n + 1)}>Try again</button></p>}
            {Array.isArray(items) && <>
                {!items.some(x => !x.level || x.level === 'important') && <p className="muted">{items.length ? 'Nothing waits for you. See the log below for background checks.' : 'Nothing waits for you.'}</p>}
                <ul>{items.filter(x => !x.level || x.level === 'important').map(x => <Item key={x.id} {...{ s, client, blocked, x, line, source, done }} />)}</ul>
                {(['diagnostic','routine'] as const).map(level => {
                    const rows = items.filter(x => x.level === level);
                    return rows.length > 0 && <details key={level} onToggle={e => {
                        const show = e.currentTarget.open;
                        setExpanded(old => ({...old,[level]:show}));
                    }}>
                        <summary>{level === 'diagnostic' ? 'Diagnostics' : 'Routine'} ({rows.length})</summary>
                        {expanded[level] && <ul>{rows.map(x => level === 'routine'
                            ? <li key={x.id}><strong>{x.reason}</strong><span>{x.why}</span>{x.quote && <q>{x.quote}</q>}
                                {x.line && <button type="button" onClick={() => source(x.line!)}>Show it in the story</button>}</li>
                            : <Item key={x.id} {...{ s, client, blocked, x, line, source, done }} />)}</ul>}
                    </details>;
                })}
            </>}
            {notice && s.notice && <p role="status" className="warn">{s.notice}</p>}
        </div>
    );
}


function Repair({s,client,blocked,done}:{s:StoryState;client:StoryClient;blocked:boolean;done:(message:string)=>void}) {
    const [raw,write] = useState(''), [preview,set] = useState<unknown[]|null>(null), [error,fail] = useState('');
    const check = () => {
        try {
            const ops: unknown = JSON.parse(raw);
            if (!Array.isArray(ops) || !ops.length || ops.length>20 || !ops.every(o=>o && typeof o.kind==='string' &&
                /^(?:person\.set|posture\.set|place\.move|item\.(?:move|create)|knowledge\.(?:add|update)|memory\.(?:add|update)|schedule\.update)$/.test(o.kind))) throw Error();
            fail(''); set(ops);
        } catch { fail('Enter a JSON list of 1 to 20 supported state changes.'); }
    };
    return <details>
        <summary>Correct several details</summary>
        <p className="small">Advanced owner tool for posture, location, belongings, facts, memories and appointments. Use only changes you understand. No story lines are edited.</p>
        <label>State changes (JSON)<textarea rows={5} maxLength={16000} value={raw} disabled={!!preview} onChange={e=>write(e.target.value)} /></label>
        {error && <p role="alert">{error}</p>}
        {preview ? <Proposal {...{s,client,blocked}} look={head=>call('POST','/stories/'+s.story!.id+'/commands/preview',CorrectionPreview,{expectedHead:head,ops:preview})}
            make={x=>client.approve(x.head,{token:x.token!})} label="Apply state corrections" cancel={()=>set(null)}
            done={()=>{set(null);write('');done('State corrected. Story words preserved.');}} />
            : <button type="button" disabled={blocked || !raw.trim()} onClick={check}>Preview state corrections</button>}
    </details>;
}

function Item({ s, client, blocked, x, line, source, done }: { s: StoryState; client: StoryClient; blocked: boolean; x: ReviewItem; line: (id: string) => void; source: (line: string) => void; done: (words: string) => void }) {
    const [open, setOpen] = useState(false), [failed, setFailed] = useState(''), look = useRef<HTMLButtonElement>(null), unread = x.kind === 'untracked', why = `why-${x.id}`;
    const [pending, setPending] = useState(false);
    const run = async (action: () => Promise<void>) => {
        if (blocked || pending) return;
        setPending(true); setFailed('');
        try { await action(); } finally { setPending(false); }
    };
    const saved=unread && x.line ? s.messages.find(m=>m.id===x.line && m.role==='reply') : undefined;
    const read = () => readAgain(s.story!.id, x.line!).then(() => done('It is being read again. What it changed will show by itself.'), (e: unknown) => setFailed(e instanceof ApiError && e.body ? e.body.message : 'The server did not answer. Try again.'));
    const dismiss = () => client.dismissReview(x.id, s.head).then(r => { if (r !== null) done(unread ? 'No further changes. Time already counted stays on the clock.' : 'Dismissed. The story stays as it is.'); else setFailed('Dismissal was not confirmed. Check the list before trying again.'); });
    return (
        <li data-testid="waiting" aria-current={open ? true : undefined}>
            <strong>{KIND[x.kind]}</strong>{x.reason && <span className="muted small">{x.reason}</span>}<span id={why}>{x.why}</span>{x.quote && <q className="muted">{x.quote}</q>}
            {saved && <details><summary>Saved reply</summary><p style={{whiteSpace:'pre-wrap',overflowWrap:'anywhere'}}>{saved.text}</p></details>}
            {unread && <span className="small muted">Another read checks the saved words for state changes. It may use the tracker again. It keeps the original prose.</span>}
            {x.kind === 'conflict' && !x.cites.length && <span className="muted small">No fact was named that shows this.</span>}
            {open ? <Proposal {...{ s, client, blocked }} look={head => previewReview(s.story!.id, x.id, head)} make={p => client.approve(p.head, { review: x.id })} label="Apply it" top cancel={() => { setOpen(false); queueMicrotask(() => look.current?.focus()); }} done={() => done('Applied. The story has it now.')} /> : <>
                <div className="row">
                    {x.ops.length > 0 && <button type="button" ref={look} disabled={pending || s.status !== 'live'} aria-describedby={why} onClick={() => setOpen(true)}>See what it would change</button>}
                    {unread && x.line && <button type="button" aria-describedby={why} disabled={blocked || pending} onClick={() => void run(read)}>Read it again</button>}
                    {!unread && !x.ops.length && x.line && <button type="button" aria-describedby={why} data-thing={x.line} onClick={() => line(x.line!)}>Change the reply’s words</button>}
                    <button type="button" aria-describedby={why} disabled={blocked || pending} onClick={() => void run(dismiss)}>{unread ? 'It changed nothing else' : 'Dismiss'}</button>
                    {x.line && <button type="button" className="quiet" aria-describedby={why} onClick={() => source(x.line!)}>Show it in the story</button>}
                </div>
                <p className="muted small">{unread ? 'If it did change something, read it again, or put that right on the page of the thing or person.' : 'Dismissed, it is gone from here and the story stays as it is.'}</p>
                {pending && <p role="status">Waiting for confirmation…</p>}
                {failed && <p role="alert" className="warn">{failed}</p>}
            </>}
        </li>
    );
}
