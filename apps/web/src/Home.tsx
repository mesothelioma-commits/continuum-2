// Home: the account's stories, a new one, a copy of one kept on this device or brought back from it, and, for an
// administrator, backups of the whole installation.
import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import type { Backup, StorySummary } from '@cn2/contracts';
import { ApiError, createStory, exportPath, importStory, listBackups, listStories, makeBackup } from './protocol/api.ts';

const when = (iso: string) => new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
const size = (n: number) => (n < 1024 * 1024 ? `${Math.max(1, Math.round(n / 1024))} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`);
const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

export function Home({ onOpen, onEnded }: { onOpen: (id: string) => void; onEnded: () => void }) {
    const [stories, setStories] = useState<StorySummary[] | null>(null);
    const [title, setTitle] = useState('');
    const [mug, setMug] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const failed = useCallback((e: unknown, other: string) => (e instanceof ApiError && e.status === 401 ? onEnded() : setError(e instanceof ApiError && e.body ? e.body.message : other)), [onEnded]);
    const load = useCallback(() => listStories().then(l => setStories(l.stories), e => failed(e, 'Could not load your stories.')), [failed]);
    useEffect(() => { void load(); }, [load]);
    async function create(e: FormEvent) {
        e.preventDefault();
        try { onOpen((await createStory(title, mug ? 'mug' : 'blank')).id); } catch (err) { failed(err, 'Could not reach the server.'); }
    }
    return (
        <main className="page">
            <h1>Your stories</h1>
            {error && <p className="alert" role="alert">{error}</p>}
            {stories === null ? <p role="status">Loading…</p> : stories.length === 0 ? <p>No stories yet.</p> : (
                <ul className="stories">
                    {stories.map(s => (
                        <li key={s.id}>
                            <a href={`/stories/${s.id}`} onClick={e => { e.preventDefault(); onOpen(s.id); }}>{s.title}</a>
                            {s.role === 'owner' && <a className="copy" href={exportPath(s.id)} download aria-label={`Save a copy of ${s.title}`}>Save a copy</a>}
                        </li>
                    ))}
                </ul>
            )}
            <form onSubmit={create} className="stack">
                <label htmlFor="title">New story title</label>
                <input id="title" value={title} onChange={e => setTitle(e.target.value)} required maxLength={120} />
                <label className="check"><input type="checkbox" checked={mug} onChange={e => setMug(e.target.checked)} /> Start with the test world (Robin, Sam and a mug)</label>
                <button type="submit" className="primary" disabled={!title.trim()}>Start story</button>
            </form>
            <BringBack onDone={load} onOpen={onOpen} onEnded={onEnded} />
            <Backups />
        </main>
    );
}

function BringBack({ onDone, onOpen, onEnded }: { onDone: () => void; onOpen: (id: string) => void; onEnded: () => void }) {
    const [state, setState] = useState<{ busy?: boolean; error?: string; done?: Awaited<ReturnType<typeof importStory>> }>({});
    // One key for one chosen file, so that trying again after a lost answer does not make a second copy.
    const file = useRef<{ file: File; key: string } | null>(null);
    const [chosen, setChosen] = useState(false);
    async function submit(e: FormEvent) {
        e.preventDefault();
        if (!file.current) return;
        setState({ busy: true });
        try { setState({ done: await importStory(file.current.file, file.current.key) }); onDone(); }
        catch (err) {
            if (err instanceof ApiError && err.status === 401) return onEnded();
            setState({ error: err instanceof ApiError && err.body ? err.body.message : 'No answer from the server. Try again: it will not be added twice.' });
        }
    }
    return (
        <section className="stack" aria-labelledby="bring-back">
            <h2 id="bring-back">Restore a story</h2>
            <p className="muted">From a file made with “Save a copy”. It is added as a new story; nothing you have is changed.</p>
            <form className="stack" onSubmit={submit}>
                <label htmlFor="story-file">Story file</label>
                <input id="story-file" type="file" accept=".json,application/json" onChange={e => { const f = e.target.files?.[0]; file.current = f ? { file: f, key: crypto.randomUUID() } : null; setChosen(!!f); setState({}); }} />
                <button type="submit" disabled={!chosen || state.busy || !!state.done}>{state.busy ? 'Restoring…' : 'Restore as a new story'}</button>
            </form>
            {state.error && <p className="alert" role="alert">{state.error}</p>}
            <div role="status">{state.done && <p>Restored: {count(state.done.turns, 'turn', 'turns')}, {count(state.done.branches, 'branch', 'branches')}. <button type="button" onClick={() => onOpen(state.done!.story.id)}>Open {state.done.story.title}</button></p>}</div>
        </section>
    );
}

/** Only an administrator is shown this; anyone else is told no by the server and sees nothing. */
function Backups() {
    const [list, setList] = useState<Backup[] | null>(null);
    const [busy, setBusy] = useState(false), [error, setError] = useState<string | null>(null);
    useEffect(() => { listBackups().then(r => setList(r.backups), () => {}); }, []);
    if (!list) return null;
    const make = async () => {
        setBusy(true); setError(null);
        try { const b = await makeBackup(); setList(l => [b, ...(l ?? [])]); }
        catch (e) { setError(e instanceof ApiError && e.body ? e.body.message : 'No answer from the server. Reload to see whether the backup was made.'); }
        finally { setBusy(false); }
    };
    return (
        <section className="stack" aria-labelledby="backups">
            <h2 id="backups">Backup of everything</h2>
            <p className="muted">Every account and story on this server, in one checked file kept on the server. AI keys are not in it.</p>
            <p data-testid="last-backup">{list[0] ? `Last backup: ${when(list[0].at)}, ${size(list[0].bytes)}` : 'No backup has been made yet.'}</p>
            {error && <p className="alert" role="alert">{error}</p>}
            <button type="button" disabled={busy} onClick={() => void make()}>{busy ? 'Backing up…' : 'Back up now'}</button>
        </section>
    );
}
