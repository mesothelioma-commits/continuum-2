// The web app: sign in, pick or start a story, play it. Pages are plain URLs (/, /parties, /parties/<id>, /library, /library/<id>, /account, /admin and /stories/<id>). Everything a person
// may see hangs under their account: another account, or none, and all of it is gone before anything else is drawn.
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type FormEvent, type ReactNode } from 'react';
import type { Me } from '@cn2/contracts';
import { ApiError, me, setCsrf, signIn, signOut } from './protocol/api.ts';
import { createStoryClient } from './protocol/story.ts';
import { Workspace } from './shell/Workspace.tsx';
import { Parties } from './Parties.tsx';
import { Home, stayOnHome } from './Home.tsx';
import { Assets } from './Assets.tsx';
import { CampaignStudio } from './CampaignStudio.tsx';
import { WorldStudio } from './WorldStudio.tsx';
import { Library } from './Library.tsx';
import { Account as AccountPage } from './Account.tsx';
import { Admin } from './Admin.tsx';
import { StoryPanel } from './StoryPanel.tsx';
import { Install } from './shell/Install.tsx';
import { SafeBar } from './shell/Fallback.tsx';
import { within } from './shell/safe.ts';
import { DEFAULTS, applyPrefs, readPrefs, usePrefs } from './shell/prefs.ts';

const ID = '([0-9a-f-]{36})', storyIn = (path: string) => new RegExp(`^/stories/${ID}$`).exec(path)?.[1] ?? null;
const inLibrary = (path: string) => /^\/library(\/|$)/.test(path);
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
    const [path, setPath] = useState(() => location.pathname), storyId = storyIn(path);
    const [why, setWhy] = useState<string | null>(null);
    const signedIn = typeof account === 'object' && account !== null;

    // The look is the account's: Home and Library have it too, and it goes when they do.
    const who = signedIn ? account.accountId : null;
    useLayoutEffect(() => { applyPrefs(who ? readPrefs(who) : DEFAULTS); }, [who]);

    // A delayed account read must never reopen a page or replace a newer session's CSRF token.
    const epoch = useRef(0), signedOut = useRef(false);
    const check = useCallback(async (first: boolean) => {
        if (signedOut.current) return;
        const mine = ++epoch.current;
        try {
            const m = await me();
            if (mine !== epoch.current) return;
            setCsrf(m.csrf);
            setAccount(was => (typeof was === 'object' && was?.accountId === m.accountId && was.name === m.name && was.admin === m.admin ? was : m));
        } catch (e) {
            if (mine !== epoch.current) return;
            if (e instanceof ApiError && e.status === 401) {
                if (!first) setWhy('Your session ended. Sign in to go on.');
                setCsrf(''); stayOnHome(); setAccount(null);
            }
            else setAccount(was => first || was === 'loading' ? 'unreachable' : was);
        }
    }, []);
    useEffect(() => {
        void check(true);
        const onPop = () => setPath(location.pathname);
        // The browser's session is shared by its tabs: this page must not go on as someone who left it.
        const again = () => { if (document.visibilityState === 'visible') void check(false); };
        const told = (e: MessageEvent) => {
            if (e.data !== 'in' && e.data !== 'out') return;
            epoch.current++;
            setCsrf('');
            signedOut.current = e.data === 'out';
            if (signedOut.current) {
                stayOnHome(); setWhy('Signed out in another tab.'); setAccount(null);
            } else {
                setWhy('Checking a new session from another tab…'); setAccount('loading'); void check(true);
            }
        };
        addEventListener('popstate', onPop); document.addEventListener('visibilitychange', again); tabs?.addEventListener('message', told);
        return () => { epoch.current++; removeEventListener('popstate', onPop); document.removeEventListener('visibilitychange', again); tabs?.removeEventListener('message', told); };
    }, [check]);
    useEffect(() => {
        if (account !== 'unreachable') return;
        const t = setInterval(() => void check(false), 2000);
        return () => clearInterval(t);
    }, [account, check]);

    const to = useCallback((url: string) => { history.pushState(null, '', within(url)); setPath(location.pathname); scrollTo(0, 0); }, []);
    const go = useCallback((id: string | null) => to(id ? `/stories/${id}` : '/'), [to]);
    const leave = useCallback(() => {
        signedOut.current = true; epoch.current++;
        setWhy(null); setAccount(null); go(null); // first off the page, then off the server
        signOut().then(() => { if (signedOut.current) tabs?.postMessage('out'); }, e => { if (!signedOut.current) return; if (e instanceof ApiError && e.status === 401) tabs?.postMessage('out'); else setWhy('The server did not answer, so this browser may still be signed in. Sign in and out again when it does.'); });
    }, [go]);
    const ended = useCallback(() => { epoch.current++; setCsrf(''); setWhy('Your session ended. Sign in to go on.'); setAccount(null); }, []);

    const denied = useCallback(() => { setAccount(a => (typeof a === 'object' && a ? { ...a, admin: false } : a)); }, []);

    if (account === 'loading') return <main className="page"><p role="status">{why ?? 'Loading…'}</p></main>;
    if (account === 'unreachable') return <main className="page"><p role="status">The server cannot be reached. Trying again…</p><button type="button" onClick={() => void check(true)}>Check session now</button></main>;
    if (!signedIn) return <SignIn why={why} onIn={m => { epoch.current++; signedOut.current = false; setCsrf(m.csrf); setWhy(null); setAccount(m); tabs?.postMessage('in'); }} />;
    if (storyId) return <Story key={`${account.accountId} ${storyId}`} account={account} storyId={storyId} onGo={to} onSignOut={leave} onEnded={ended} />;
    const page = (inside: ReactNode, look = true) => <>{look && <Look key={account.accountId} account={account.accountId} />}<Bar me={account} onGo={to} onSignOut={leave} /><SafeBar />{inside}</>;
    const party = new RegExp(`^/parties(?:/${ID})?$`).exec(path);
    if (party) return page(<Parties key={account.accountId + path} id={party[1] ?? null} go={to} onEnded={ended} />);
    if (path === '/library/assets') return page(<Assets key={account.accountId} account={account.accountId} onEnded={ended} />);
    if (path === '/library/campaigns') return page(<CampaignStudio key={account.accountId} account={account.accountId} onEnded={ended} />);
    if (path === '/library/worlds') return page(<WorldStudio key={account.accountId} account={account.accountId} onEnded={ended} />);
    if (inLibrary(path)) return page(<Library key={account.accountId} account={account.accountId} item={new RegExp(`^/library/${ID}$`).exec(path)?.[1] ?? null} go={to} onEnded={ended} />);
    if (path === '/account') return page(<AccountPage key={account.accountId} name={account.name} onEnded={ended} />);
    if (/^\/admin(\/|$)/.test(path)) return page(<Admin key={account.accountId} path={path} go={to} onEnded={ended} onDenied={denied} />);
    return page(<Home admin={account.admin} key={account.accountId} account={account.accountId} name={account.name} onOpen={go} onEnded={ended} />, false);
}

/** Asks for the account's look where no story does. */
function Look({ account }: { account: string }) { usePrefs(account); return null; }
const Bar = ({ me: { name, admin }, onGo, onSignOut }: { me: Me; onGo: (path: string) => void; onSignOut: () => void }) => (
    <header className="bar">
        <a className="home-link" href="/" onClick={e => { e.preventDefault(); onGo('/'); }}><span className="sr-only">Continuum</span></a>
        <a href="/parties" onClick={e => { e.preventDefault(); onGo('/parties'); }}>Parties</a>
        <a href="/library" onClick={e => { e.preventDefault(); onGo('/library'); }}>Library</a>
        {admin && <a href="/admin" onClick={e => { e.preventDefault(); onGo('/admin'); }}>Administration</a>}
        <a href="/account" aria-label={`${name}, your account`} onClick={e => { e.preventDefault(); onGo('/account'); }}>{name}</a>
        <button type="button" className="quiet" onClick={onSignOut}>Sign out</button>
    </header>
);

/** One visit to one story by one account: its client is made and closed with it. */
function Story({ account, storyId, onGo, onSignOut, onEnded }: { account: Me; storyId: string; onGo: (path: string) => void; onSignOut: () => void; onEnded: () => void }) {
    const client = useMemo(() => createStoryClient(storyId, account.accountId), [storyId, account.accountId]);
    useEffect(() => { client.start(!classic); return () => client.close(); }, [client]);
    const status = useSyncExternalStore(client.subscribe, () => client.get().status);
    useEffect(() => { if (status === 'signed-out') onEnded(); }, [status, onEnded]);
    return classic
        ? <><Bar me={account} onGo={onGo} onSignOut={onSignOut} /><StoryPanel client={client} onBack={() => onGo('/')} /></>
        : <Workspace client={client} account={account.accountId} name={account.name} onGo={onGo} onSignOut={onSignOut} />;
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
            <h1 className="welcome">Sign in<span className="sr-only"> to Continuum</span></h1>
            {why && <p>{why}</p>}
            <form onSubmit={submit} className="stack">
                <label htmlFor="name">Name</label>
                <input id="name" name="name" autoComplete="username" required />
                <label htmlFor="password">Password</label>
                <input id="password" name="password" type="password" autoComplete="current-password" required />
                {error && <p className="alert" role="alert">{error}</p>}
                <button type="submit" className="primary" disabled={busy}>Sign in</button>
            </form>
            <Install />
            <SafeBar />
        </main>
    );
}
