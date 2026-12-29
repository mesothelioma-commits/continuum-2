// The world a story shares with the owner's other stories (P09.3's rules, UX09.07.9): joining, hearing only, going one's own
// way, coming back with everything in conflict settled first, pausing and leaving. For the owner alone, and out of the way
// of play: it is opened from World. Nothing is done before it is said what goes out and what comes in.
import { useEffect, useLayoutEffect, useRef, useState, type FormEvent } from 'react';
import type { MergeView, StoryWorldView } from '@cn2/contracts';
import type { StoryState } from '../protocol/story.ts';
import { ApiError, joinWorld, leaveWorld, listWorlds, makeWorld, mergeWorld, pauseWorld, previewMerge, storyWorld } from '../protocol/api.ts';
import { useAct } from '../Account.tsx';
import { whenOf } from '../present/Source.tsx';

type At = NonNullable<StoryWorldView['world']>;
type Lines = ReadonlyArray<{ at: string; text: string; from: string | null; why?: string }>;
const MODE: Record<At['mode'], string> = {
    shared: 'What happens in public here is heard in the other stories, and theirs here.', readonly: 'It hears of the others. Nothing of this story goes out.',
    alternate: 'It goes its own way: nothing goes out, and nothing new comes in.',
};
const List = ({ title, lines, none, from }: { title: string; lines: Lines; none?: string; /** Say which story. */ from?: boolean }) => (!lines.length && !none ? null : <section><h4>{title}</h4>
    {lines.length ? <ul className="plain">{lines.map((l, i) => <li key={i}>{l.text}<span className="muted small under">{[l.at && whenOf(l.at), from && `from ${l.from ?? 'another story'}`, l.why].filter(Boolean).join(' · ')}</span></li>)}</ul> : <p className="muted small">{none}</p>}</section>);

export function Shared({ s, back, onEnded }: { s: StoryState; back: (() => void) | null; onEnded: () => void }) {
    const story = s.story!.id, [got, set] = useState<StoryWorldView | 'failed' | null>(null), [again, setAgain] = useState(0), head = useRef<HTMLHeadingElement>(null);
    const [leaving, setLeaving] = useState(false), [take, setTake] = useState(false), [merge, setMerge] = useState<MergeView | null>(null), [settle, setSettle] = useState<Record<string, 'mine' | 'theirs'>>({}), [apart, setApart] = useState(false);
    const { busy, said, act, say } = useAct(onEnded);
    useEffect(() => { let on = true; storyWorld(story).then(x => { if (on) set(x); }, e => { if (!on) return; if (e instanceof ApiError && e.status === 401) onEnded(); else set(x => (x && x !== 'failed' ? x : 'failed')); }); return () => { on = false; }; }, [story, s.head, again]);
    // News goes in and out in the background, which does not move this story: look again now and then.
    useEffect(() => { const t = setInterval(() => { if (document.visibilityState === 'visible') setAgain(n => n + 1); }, 4000); return () => clearInterval(t); }, []);
    // What was asked or shown before it was done goes away with it, and the focus with that: to the top of the page.
    const go = async (what: () => Promise<unknown>, done: string) => { const ok = await act(what, done); setAgain(n => n + 1); if (ok) { setLeaving(false); setTake(false); setMerge(null); setSettle({}); setApart(false); head.current?.focus(); } return ok; };
    const look = () => act(async () => { const m = await previewMerge(story); setSettle({}); setMerge(m); }, 'This is what coming back would do. Nothing has been done yet.');
    const w = got && got !== 'failed' ? got.world : null, set1 = (mode: At['mode'], done: string) => void go(() => joinWorld(story, { worldId: w!.world.id, mode, writer: w!.writer }), done);
    return (
        <div className="here shared">
            {back && <button type="button" className="quiet" onClick={back}>Back to World</button>}
            <h3 ref={head} tabIndex={-1} id="shared">{w ? w.world.name : got === null ? 'One moment' : 'A world of its own'}</h3>
            {say}
            {got === 'failed' && <p>It could not be loaded. <button type="button" onClick={() => setAgain(n => n + 1)}>Try again</button></p>}
            {s.practice ? <p>A practice story shares nothing with your other stories.</p> : got && got !== 'failed' && !w && <Join story={story} go={go} busy={busy} />}
            {w && <>
                <p data-testid="mode">{MODE[w.mode]}{w.world.paused && ' The world is paused: nothing moves in or out for any story in it.'}</p>
                <p className="muted small">{w.writer ? `Other stories hear of this one as ${w.writer}.` : 'Other stories are told only that it was another story.'} This is so for the branch you are on.</p>
                {w.own && <>
                    <List title="Gone out from here" lines={w.own.published} {...(w.mode === 'shared' ? { none: 'Nothing yet.' } : {})} />
                    <List title="Come in" lines={w.own.taken} from {...(w.mode === 'alternate' ? {} : { none: 'Nothing yet.' })} />
                    <List title="Waiting to come in" lines={w.own.waiting} from />
                    <List title="Not taken by the world, for another story was first" lines={w.own.conflicts} from />
                    {w.own.ahead.length > 0 && <details><summary>Still to come in this story ({w.own.ahead.length})</summary><p className="muted small">Other stories are further on. This gives away what is to come.</p><List title="Ahead" lines={w.own.ahead} from /></details>}
                </>}
                {merge ? <section className="notice stack" aria-labelledby="merge" data-testid="merge"><h4 id="merge">Coming back would</h4>
                    <List title="Send out" lines={merge.publishes} none="Nothing." /><List title="Bring in" lines={merge.arrives} from none="Nothing." /><List title="Take back what your other branch sent out" lines={merge.withdraws} />
                    {merge.conflicts.map(c => <fieldset key={c.about}><legend>These do not go together: {c.about}</legend>
                        {(['mine', 'theirs'] as const).map(k => <label key={k} className="check"><input type="radio" name={`settle ${c.about}`} disabled={!c.ways.includes(k)} checked={settle[c.about] === k} onChange={() => setSettle({ ...settle, [c.about]: k })} /><span>{k === 'mine' ? 'Keep this story’s' : 'Take the world’s'}<span className="muted small under">{c[k].join('; ')}{!c.ways.includes(k) && ' (not possible: only one can hold it)'}</span></span></label>)}</fieldset>)}
                    <div className="row"><button type="button" className="primary" disabled={busy || merge.conflicts.some(c => !settle[c.about])} onClick={() => void go(() => mergeWorld(story, { expectedHead: merge.head, revision: merge.revision, settle }), 'It shares the world again.')}>Come back like this</button><button type="button" disabled={busy} onClick={() => setMerge(null)}>Not now</button></div>
                    {said && !said.ok && <button type="button" disabled={busy} onClick={() => void look()}>Look again</button>}</section>
                    : leaving ? <section className="notice stack" aria-label="Leave this world"><p>What came in stays part of this story.</p>
                        {w.own && w.own.published.length > 0 && <label className="check"><input type="checkbox" checked={take} onChange={e => setTake(e.target.checked)} /><span>Take back what went out<span className="muted small under">Otherwise it stays in the world for the other stories.</span></span></label>}
                        <div className="row"><button type="button" className="danger" disabled={busy} onClick={() => void go(() => leaveWorld(story, take), 'It has a world of its own again.')}>Leave this world</button><button type="button" disabled={busy} onClick={() => setLeaving(false)}>Stay</button></div></section>
                    : apart ? <section className="notice stack" aria-label="Go its own way"><p>This branch stops sharing and hears nothing new. It can come back later: you are then shown what goes out, what comes in and what does not go together.</p>
                        <div className="row"><button type="button" disabled={busy} onClick={() => set1('alternate', 'It goes its own way now.')}>Go its own way</button><button type="button" disabled={busy} onClick={() => setApart(false)}>Not now</button></div></section>
                    : <div className="row">
                        {w.mode === 'shared' && <button type="button" disabled={busy} onClick={() => set1('readonly', 'It only hears of the world now.')}>Only hear of it</button>}
                        {w.mode === 'readonly' && <button type="button" disabled={busy} onClick={() => set1('shared', 'It shares from now on. What happened meanwhile stays here.')}>Share both ways</button>}
                        {w.mode === 'alternate' ? <button type="button" disabled={busy} onClick={() => void look()}>See what coming back would do</button> : <button type="button" disabled={busy} onClick={() => setApart(true)}>Go its own way</button>}
                        <button type="button" disabled={busy} onClick={() => void go(() => pauseWorld(w.world.id, !w.world.paused), w.world.paused ? 'The world goes on.' : 'The world is paused for every story in it.')}>{w.world.paused ? 'Let the world go on' : 'Pause the world'}</button>
                        <button type="button" disabled={busy} onClick={() => setLeaving(true)}>Leave</button></div>}
            </>}
        </div>
    );
}

function Join({ story, go, busy }: { story: string; go: (what: () => Promise<unknown>, done: string) => Promise<boolean>; busy: boolean }) {
    const [worlds, setWorlds] = useState<Array<{ id: string; name: string }> | null>(null), [which, setWhich] = useState(''), [name, setName] = useState(''), [mode, setMode] = useState<'shared' | 'readonly'>('shared'), [writer, setWriter] = useState(''), [from, setFrom] = useState<'now' | 'start'>('now');
    // Made once: a try that failed after it goes on with the same world.
    const made = useRef<{ name: string; id: string } | null>(null);
    useLayoutEffect(() => { listWorlds().then(r => { setWorlds(r.worlds); setWhich(r.worlds[0]?.id ?? 'new'); }, () => { setWorlds([]); setWhich('new'); }); }, []);
    const submit = (e: FormEvent) => { e.preventDefault(); void go(async () => {
        if (which === 'new' && made.current?.name !== name.trim()) made.current = { name: name.trim(), id: (await makeWorld(name.trim())).id };
        await joinWorld(story, { worldId: which === 'new' ? made.current!.id : which, mode, writer: writer.trim() || null, from });
    }, mode === 'shared' ? 'It shares that world now.' : 'It hears of that world now.'); };
    const pick = <T extends string>(now: T, v: T, put: (v: T) => void, group: string, label: string, more: string) => <label className="check"><input type="radio" name={group} checked={now === v} onChange={() => put(v)} /><span>{label}<span className="muted small under">{more}</span></span></label>;
    return worlds === null ? null : (
        <form className="stack" onSubmit={submit}>
            <p>Nothing here is heard in your other stories, and nothing of theirs here. Stories in one world hear each other’s public news; what is private never leaves a story.</p>
            <div className="part"><label htmlFor="sw">World</label><select id="sw" value={which} onChange={e => setWhich(e.target.value)}>{worlds.map(w => <option key={w.id} value={w.id}>{w.name}</option>)}<option value="new">A new one</option></select></div>
            {which === 'new' && <div className="part"><label htmlFor="sn">Its name</label><input id="sn" value={name} maxLength={120} required onChange={e => setName(e.target.value)} /></div>}
            <fieldset><legend>How</legend>{pick(mode, 'shared', setMode, 'mode', 'Share both ways', 'Public events go out, and theirs come in.')}{pick(mode, 'readonly', setMode, 'mode', 'Only hear of it', 'Their news comes in; nothing of this story goes out.')}</fieldset>
            {mode === 'shared' && <><fieldset><legend>What goes out</legend>{pick(from, 'now', setFrom, 'from', 'From now on', 'What has happened so far stays here.')}{pick(from, 'start', setFrom, 'from', 'All public events since the story began', 'They can be taken back when you leave.')}</fieldset>
                <div className="part"><label htmlFor="sr">What other stories call this one (optional)</label><input id="sr" value={writer} maxLength={120} onChange={e => setWriter(e.target.value)} /></div></>}
            <button type="submit" className="primary" disabled={busy || (which === 'new' && !name.trim())}>Join this world</button>
        </form>
    );
}
