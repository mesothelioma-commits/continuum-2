// The web app: sign in, pick or start a story, play it. Pages are plain URLs (/ and /stories/<id>). Everything a person
// may see hangs under their account: another account, or none, and all of it is gone before anything else is drawn.
import { useCallback, useEffect, useMemo, useState, useSyncExternalStore, type FormEvent } from 'react';
import type { Me, StorySummary } from '@cn2/contracts';
import { ApiError, createStory, listStories, me, setCsrf, signIn, signOut } from './protocol/api.ts';
import { createStoryClient } from './protocol/story.ts';
import { Workspace } from './shell/Workspace.tsx';
import { StoryPanel } from './StoryPanel.tsx';

const storyFromPath = () => /^\/stories\/([0-9a-f-]{36})$/.exec(location.pathname)?.[1] ?? null;
/** ?shell=classic opens the first shell for this tab, ?shell=new goes back (ADR-0006 point 5). */
const classic = (() => {
    const asked = new URLSearchParams(location.search).get('shell');
    try { if (asked) sessionStorage.setItem('cn2.10:shell', asked); return (asked ?? sessionStorage.getItem('cn2.10:shell')) === 'classic'; } catch { return asked === 'classic'; }
})();
/** Tells this browser's other tabs that someone signed in or out. */
const tabs = 'BroadcastChannel' in globalThis ? new BroadcastChannel('cn2-account') : null;

type Account = Me | 'loading' | 'unreachable' | null;
export function App() {
    const [account, setAccount] = useState<Account>('loading');
    const [storyId, setStoryId] = useState(storyFromPath);
    const [why, setWhy] = useState<string | null>(null);
    const signedIn = typeof account === 'object' && account !== null;

    const check = useCallback(async (first: boolean) => {
        try {
            const m = await me();
            setCsrf(m.csrf);
            setAccount(was => (typeof was === 'object' && was?.accountId === m.accountId && was.name === m.name ? was : m));
        } catch (e) {
            if (e instanceof ApiError && e.status === 401) setAccount(null);
            else if (first) setAccount('unreachable');
        }
    }, []);
    useEffect(() => {
        void check(true);
        const onPop = () => setStoryId(storyFromPath());
        // The browser's session is shared by its tabs: this page must not go on as someone who left it.
        const again = () => { if (document.visibilityState === 'visible') void check(false); }, told = () => void check(false);
        addEventListener('popstate', onPop); document.addEventListener('visibilitychange', again); tabs?.addEventListener('message', told);
        return () => { removeEventListener('popstate', onPop); document.removeEventListener('visibilitychange', again); tabs?.removeEventListener('message', told); };
    }, [check]);
    useEffect(() => {
        if (account !== 'unreachable') return;
        const t = setInterval(() => void check(false), 2000);
        return () => clearInterval(t);
    }, [account, check]);

    const go = useCallback((id: string | null) => { history.pushState(null, '', id ? `/stories/${id}` : '/'); setStoryId(id); }, []);
    const leave = useCallback(() => {
        setWhy(null); setAccount(null); go(null); // first off the page, then off the server
        signOut().then(() => tabs?.postMessage('out'), e => { if (!(e instanceof ApiError && e.status === 401)) setWhy('The server did not answer, so this browser may still be signed in. Sign in and out again when it does.'); });
    }, [go]);
    const ended = useCallback(() => { setWhy('Your session ended. Sign in to go on: what you were writing is kept.'); setAccount(null); }, []);

    if (account === 'loading') return <main className="page"><p role="status">Loading…</p></main>;
    if (account === 'unreachable') return <main className="page"><p role="status">The server cannot be reached. Trying again…</p></main>;
    if (!signedIn) return <SignIn why={why} onIn={m => { setWhy(null); setAccount(m); tabs?.postMessage('in'); }} />;
    if (storyId) return <Story key={`${account.accountId} ${storyId}`} account={account} storyId={storyId} onHome={() => go(null)} onSignOut={leave} onEnded={ended} />;
    return <><Bar name={account.name} onHome={() => go(null)} onSignOut={leave} /><Stories key={account.accountId} onOpen={go} onEnded={ended} /></>;
}

const Bar = ({ name, onHome, onSignOut }: { name: string; onHome: () => void; onSignOut: () => void }) => (
    <header className="bar">
        <a href="/" onClick={e => { e.preventDefault(); onHome(); }}>Continuum</a>
        <span>{name}</span>
        <button type="button" className="quiet" onClick={onSignOut}>Sign out</button>
    </header>
);

/** One visit to one story by one account: its client is made and closed with it. */
function Story({ account, storyId, onHome, onSignOut, onEnded }: { account: Me; storyId: string; onHome: () => void; onSignOut: () => void; onEnded: () => void }) {
    const client = useMemo(() => createStoryClient(storyId, account.accountId), [storyId, account.accountId]);
    useEffect(() => { client.start(); return () => client.close(); }, [client]);
    const status = useSyncExternalStore(client.subscribe, () => client.get().status);
    useEffect(() => { if (status === 'signed-out') onEnded(); }, [status, onEnded]);
    return classic
        ? <><Bar name={account.name} onHome={onHome} onSignOut={onSignOut} /><StoryPanel client={client} onBack={onHome} /></>
        : <Workspace client={client} account={account.accountId} name={account.name} onHome={onHome} onSignOut={onSignOut} />;
}

function SignIn({ onIn, why }: { onIn: (m: Me) => void; why: string | null }) {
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
        <main className="page">
            <h1>Sign in to Continuum</h1>
            {why && <p>{why}</p>}
            <form onSubmit={submit} className="stack">
                <label htmlFor="name">Name</label>
                <input id="name" name="name" autoComplete="username" required />
                <label htmlFor="password">Password</label>
                <input id="password" name="password" type="password" autoComplete="current-password" required />
                {error && <p className="alert" role="alert">{error}</p>}
                <button type="submit" className="primary" disabled={busy}>Sign in</button>
            </form>
        </main>
    );
}

function Stories({ onOpen, onEnded }: { onOpen: (id: string) => void; onEnded: () => void }) {
    const [stories, setStories] = useState<StorySummary[] | null>(null);
    const [title, setTitle] = useState('');
    const [mug, setMug] = useState(false);
    const [error, setError] = useState<string | null>(null);
    useEffect(() => { listStories().then(l => setStories(l.stories), e => (e instanceof ApiError && e.status === 401 ? onEnded() : setError('Could not load your stories.'))); }, [onEnded]);
    async function create(e: FormEvent) {
        e.preventDefault();
        try { const s = await createStory(title, mug ? 'mug' : 'blank'); onOpen(s.id); }
        catch (err) { setError(err instanceof ApiError && err.body ? err.body.message : 'Could not reach the server.'); }
    }
    return (
        <main className="page">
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
                <button type="submit" className="primary" disabled={!title.trim()}>Start story</button>
            </form>
        </main>
    );
}
