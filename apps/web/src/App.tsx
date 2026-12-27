// The web app shell: sign in, pick or start a story, play it. Pages are plain URLs (/ and /stories/<id>).
import { useEffect, useState, type FormEvent } from 'react';
import type { Me, StorySummary } from '@cn2/contracts';
import { ApiError, createStory, listStories, me, setCsrf, signIn, signOut } from './protocol/api.ts';
import { StoryPanel } from './StoryPanel.tsx';

const storyFromPath = () => /^\/stories\/([0-9a-f-]{36})$/.exec(location.pathname)?.[1] ?? null;

export function App() {
    const [account, setAccount] = useState<Me | null | 'loading'>('loading');
    const [storyId, setStoryId] = useState(storyFromPath);
    useEffect(() => {
        me().then(m => { setCsrf(m.csrf); setAccount(m); }, () => setAccount(null));
        const onPop = () => setStoryId(storyFromPath());
        addEventListener('popstate', onPop);
        return () => removeEventListener('popstate', onPop);
    }, []);
    const go = (id: string | null) => { history.pushState(null, '', id ? `/stories/${id}` : '/'); setStoryId(id); };

    if (account === 'loading') return <main><p role="status">Loading…</p></main>;
    if (!account) return <SignIn onIn={setAccount} />;
    return (
        <>
            <header className="bar">
                <a href="/" onClick={e => { e.preventDefault(); go(null); }}>Continuum</a>
                <span>{account.name}</span>
                <button type="button" className="quiet" onClick={() => { void signOut().finally(() => { setAccount(null); go(null); }); }}>Sign out</button>
            </header>
            {storyId ? <StoryPanel key={storyId} storyId={storyId} onBack={() => go(null)} /> : <Stories onOpen={go} />}
        </>
    );
}

function SignIn({ onIn }: { onIn: (m: Me) => void }) {
    const [error, setError] = useState<string | null>(null);
    const [busy, setBusy] = useState(false);
    async function submit(e: FormEvent<HTMLFormElement>) {
        e.preventDefault();
        const f = new FormData(e.currentTarget);
        setBusy(true); setError(null);
        try { onIn(await signIn({ name: String(f.get('name')), password: String(f.get('password')) })); }
        catch (err) { setError(err instanceof ApiError && err.body ? err.body.message : 'Could not reach the server.'); }
        finally { setBusy(false); }
    }
    return (
        <main>
            <h1>Sign in to Continuum</h1>
            <form onSubmit={submit} className="stack">
                <label htmlFor="name">Name</label>
                <input id="name" name="name" autoComplete="username" required />
                <label htmlFor="password">Password</label>
                <input id="password" name="password" type="password" autoComplete="current-password" required />
                {error && <p className="alert" role="alert">{error}</p>}
                <button type="submit" disabled={busy}>Sign in</button>
            </form>
        </main>
    );
}

function Stories({ onOpen }: { onOpen: (id: string) => void }) {
    const [stories, setStories] = useState<StorySummary[] | null>(null);
    const [title, setTitle] = useState('');
    const [mug, setMug] = useState(false);
    const [error, setError] = useState<string | null>(null);
    useEffect(() => { listStories().then(l => setStories(l.stories), () => setError('Could not load your stories.')); }, []);
    async function create(e: FormEvent) {
        e.preventDefault();
        try { const s = await createStory(title, mug ? 'mug' : 'blank'); onOpen(s.id); }
        catch (err) { setError(err instanceof ApiError && err.body ? err.body.message : 'Could not reach the server.'); }
    }
    return (
        <main>
            <h1>Your stories</h1>
            {stories === null ? <p role="status">Loading…</p> : stories.length === 0 ? <p>No stories yet.</p> : (
                <ul className="stories">
                    {stories.map(s => <li key={s.id}><a href={`/stories/${s.id}`} onClick={e => { e.preventDefault(); onOpen(s.id); }}>{s.title}</a></li>)}
                </ul>
            )}
            <form onSubmit={create} className="stack">
                <label htmlFor="title">New story title</label>
                <input id="title" value={title} onChange={e => setTitle(e.target.value)} required maxLength={120} />
                <label className="check"><input type="checkbox" checked={mug} onChange={e => setMug(e.target.checked)} /> Start with the test world (Robin, Sam and a mug)</label>
                {error && <p className="alert" role="alert">{error}</p>}
                <button type="submit" disabled={!title.trim()}>Start story</button>
            </form>
        </main>
    );
}
