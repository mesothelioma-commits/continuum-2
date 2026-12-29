// P11.1. The party page never loads the GM's transcript for a seat.
import { useEffect, useRef, useState } from 'react';
import { PartyList, PartyReceipt, PartyView, StoryView, type PartyControl, type StoryList } from '@cn2/contracts';
import { ApiError, call, listStories } from './protocol/api.ts';

type Props = { onEnded: () => void; go: (path: string) => void; id: string | null };
type WithoutMeta<T> = T extends PartyControl ? Omit<T, 'commandId' | 'revision'> : never;
type Draft = { seat: string; epoch: number; revision: number; publicText: string; gmNote: string; pass: boolean };

export function Parties({ id, go, onEnded }: Props) {
    const [room, setRoom] = useState<PartyView | null>(null);
    const [index, setIndex] = useState<{ parties: PartyList['parties']; stories: StoryList['stories'] } | null>(null);
    const [error, setError] = useState(''), [busy, setBusy] = useState(false);
    const [draft, setDraft] = useState<Draft | null>(null);
    const [account, setAccount] = useState(''), [label, setLabel] = useState('');
    const [story, setStory] = useState(''), [name, setName] = useState('');
    const serial = useRef(0), writing = useRef(false);
    async function refresh() {
        if (writing.current) return;
        const n = ++serial.current;
        try {
            if (id) {
                const next = await call('GET', '/parties/' + id, PartyView);
                if (n !== serial.current) return;
                setRoom(next);
                setDraft(was => was && next.seats.some(s => s.mine && s.id === was.seat) ? was : null);
            } else {
                const [{ parties }, { stories }] = await Promise.all([call('GET', '/parties', PartyList), listStories()]);
                if (n !== serial.current) return;
                setIndex({ parties, stories: stories.filter(s => s.role === 'owner' && !parties.some(p => p.id === s.id)) });
            }
        } catch (e) {
            if (n !== serial.current) return;
            setRoom(null); setIndex(null);
            if (e instanceof ApiError && e.status === 401) return onEnded();
            if (e instanceof ApiError && [403, 404].includes(e.status)) {
                setDraft(null); setError('This party is unavailable.');
            } else setError('Unable to check the party. Check again before continuing.');
        }
    }
    useEffect(() => {
        void refresh();
        const check = () => { if (!document.hidden) void refresh(); };
        const timer = id ? setInterval(check, 5000) : undefined;
        document.addEventListener('visibilitychange', check);
        return () => { serial.current++; clearInterval(timer); document.removeEventListener('visibilitychange', check); };
    }, [id]);
    async function save(task: () => Promise<unknown>, done: () => void) {
        if (writing.current) return;
        const n = ++serial.current;
        writing.current = true; setBusy(true); setError('');
        try {
            await task();
            if (serial.current === n) done();
        } catch (e) {
            if (serial.current !== n) return;
            if (e instanceof ApiError && e.status === 401) return onEnded();
            setError(e instanceof ApiError && e.body ? e.body.message : 'The result is uncertain. Check the round before trying again.');
        } finally {
            writing.current = false;
            if (serial.current === n) { await refresh(); setBusy(false); }
        }
    }
    const check = <button type="button" disabled={busy} onClick={() => { setError(''); void refresh(); }}>Check again</button>;
    const result = <>{error && <p role="alert">{error}</p>}<p role="status">{busy ? 'Saving?' : !error && !index && !room ? 'Checking?' : ''}</p></>;
    if (!id) return <main className="page">
        <h1>Parties</h1>
        <p>Collect actions from up to five players. Locking holds the choices for review. It does not write a reply or change your story.</p>
        {result}{check}
        {index && <>
            {!index.parties.length && <p>No parties yet.</p>}
            {index.parties.map(p => <button key={p.id} onClick={() => go('/parties/' + p.id)}>{p.name} ? {p.gm ? 'GM' : 'Player'}</button>)}
            {!!index.stories.length && <section><h2>Start a party</h2>
                <form className="stack" onSubmit={e => { e.preventDefault(); void save(async () => {
                    const { head } = await call('GET', '/stories/' + story + '/view?lines=1', StoryView);
                    return call('PUT', '/stories/' + story + '/party', PartyReceipt, { commandId: crypto.randomUUID(), name, expectedHead: head });
                }, () => go('/parties/' + story)); }}>
                    <label htmlFor="party-story">Story</label><select id="party-story" required value={story} onChange={e => setStory(e.target.value)}><option value="">Choose a story</option>
                        {index.stories.map(s => <option key={s.id} value={s.id}>{s.title}</option>)}</select>
                    <label>Party name<input required maxLength={60} value={name} onChange={e => setName(e.target.value)} /></label>
                    <p>Players see this name and seat labels. Your story stays private. Every player must act or pass.</p>
                    <button className="primary" disabled={busy || !story || !name.trim()}>Start party</button>
                </form>
            </section>}
        </>}
    </main>;
    const back = <button onClick={() => go('/parties')}>All parties</button>;
    if (!room) return <main className="page"><h1>Party</h1>{back}{result}{check}</main>;
    const control = (x: WithoutMeta<PartyControl>) => save(() => call('POST', '/rounds/' + room.roundId + '/actions', PartyReceipt,
        { ...x, revision: room.revision, commandId: crypto.randomUUID() }), () => {
        if (x.action === 'seat') { setAccount(''); setLabel(''); }
    });
    const mine = room.seats.find(s => s.mine), locked = room.state === 'locked';
    const canEdit = !busy && !room.paused && !locked && !room.stale;
    const input = mine && (draft ?? { seat: mine.id, epoch: mine.epoch, revision: mine.revision, ...(mine.words ?? { publicText: '', gmNote: '', pass: false }) });
    const changed = mine && draft && (mine.revision !== draft.revision || mine.epoch !== draft.epoch);
    return <main className="page party">
        <div className="row">{back}{check}</div>
        <h1>{room.name}</h1>
        <p role="status">{room.paused && 'Paused. '}{locked ? 'Round locked' : 'Collecting actions'} ? {room.seats.filter(s => s.status === 'ready').length} ready</p>
        {room.stale && <p role="alert">The story or access changed. The GM must check the seats and story before play continues.</p>}
        {result}
        {room.gm && <section><h2>GM controls</h2>
            <div className="row">
                <button disabled={busy} onClick={() => void control({ action: 'pause', paused: !room.paused })}>{room.paused ? 'Resume round' : 'Pause round'}</button>
                {locked || room.stale ? <button disabled={busy || room.paused} onClick={() => void control({ action: 'reopen', expectedHead: room.currentHead! })}>Reopen round</button> :
                    <button className="primary" disabled={!canEdit || !room.seats.length || room.seats.some(s => s.status !== 'ready')} onClick={() => void control({ action: 'lock', expectedHead: room.currentHead! })}>Lock round</button>}
            </div>
            <p>Wait for everyone to act or pass. New seats after lock wait until reopening. Reopening on a changed story clears previous submissions.</p>
            {room.seats.length < 5 && <form className="stack" onSubmit={e => { e.preventDefault(); void control({ action: 'seat', account, label }); }}>
                <label>Account name<input required maxLength={40} value={account} onChange={e => setAccount(e.target.value)} /></label>
                <label>Seat label<input required maxLength={60} value={label} onChange={e => setLabel(e.target.value)} /></label>
                <button disabled={busy || room.paused || !account.trim() || !label.trim()}>Add seat</button>
            </form>}
        </section>}
        {mine && input && mine.status !== 'next' && <section><h2>Your action</h2>
            {changed && <p role="alert">Your submission changed. Copy your draft before loading the latest words. <button onClick={() => setDraft(null)}>Load latest</button></p>}
            <form className="stack" onSubmit={e => { e.preventDefault(); if (changed || !canEdit) return;
                void save(() => call('POST', '/parties/' + id + '/submissions', PartyReceipt, {
                    roundId: room.roundId, seatId: mine.id, epoch: input.epoch, revision: input.revision, commandId: crypto.randomUUID(),
                    words: { publicText: input.pass ? '' : input.publicText, gmNote: input.gmNote, pass: input.pass },
                }), () => setDraft(null));
            }}>
                <label>Action for the group<textarea rows={3} maxLength={4000} disabled={!canEdit || input.pass} value={input.publicText} onChange={e => setDraft({ ...input, publicText: e.target.value })} /></label>
                <label>Note for the GM only<textarea rows={3} maxLength={4000} disabled={!canEdit} value={input.gmNote} onChange={e => setDraft({ ...input, gmNote: e.target.value })} /></label>
                <label><input type="checkbox" checked={input.pass} disabled={!canEdit} onChange={e => setDraft({ ...input, pass: e.target.checked })} /> Pass instead of sending a group action</label>
                <button className="primary" disabled={!canEdit || !!changed || !(input.pass || input.publicText.trim() || input.gmNote.trim())}>{mine.words ? 'Revise action' : 'Submit action'}</button>
            </form>
        </section>}
        <section><h2>Seats</h2>
            {!room.seats.length && <p>No seats filled.</p>}
            {room.seats.map(s => <div key={s.id}>
                <h3>{s.label}{s.mine && ' (you)'}</h3>
                <p>{({ ready: 'Ready', next: 'Waiting for the next collection', inactive: 'Access changed. Remove this seat.', waiting: 'Waiting for an action' })[s.status]}</p>
                {room.gm && s.words && <><p>{s.words.pass ? 'Pass' : s.words.publicText}</p>{s.words.gmNote && <p>GM only ? {s.words.gmNote}</p>}</>}
                {room.gm && <details><summary>Remove seat</summary><p>This ends access and removes the action. Removing a locked player reopens collection.</p>
                    <button disabled={busy} onClick={() => void control({ action: 'revoke', seatId: s.id })}>Remove {s.label}</button></details>}
            </div>)}
        </section>
    </main>;
}
