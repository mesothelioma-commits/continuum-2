// One's own account (P10.4-1): its password and its other sessions. Nothing typed here is kept on the device.
import { useLayoutEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { ApiError, changePassword, endOthers } from './protocol/api.ts';

/** An act that says how it went, once at a time. A session that ended is told to the page above. */
export function useAct(onEnded: () => void) {
    const [busy, setBusy] = useState(false), [said, setSaid] = useState<{ ok: boolean; text: string } | null>(null);
    const act = async (what: () => Promise<unknown>, done: string): Promise<boolean> => {
        setBusy(true); setSaid(null);
        try { await what(); setSaid({ ok: true, text: done }); return true; }
        catch (e) { if (e instanceof ApiError && e.status === 401) onEnded(); else setSaid({ ok: false, text: e instanceof ApiError && e.body ? e.body.message : 'The server did not answer. Load the page again to see whether it was done.' }); return false; }
        finally { setBusy(false); }
    };
    return { busy, said, act, say: <>{said && !said.ok && <p className="alert" role="alert">{said.text}</p>}<p role="status" className={said?.ok ? 'good' : 'sr-only'}>{said?.ok ? said.text : ''}</p></> };
}
export const Part = ({ id, label, help, children }: { id: string; label: string; help?: string; children: ReactNode }) => <div className="part"><label htmlFor={id}>{label}</label>{children}{help && <p id={`${id}-h`} className="muted small">{help}</p>}</div>;

export function Account({ name, onEnded }: { name: string; onEnded: () => void }) {
    const { busy, act, say } = useAct(onEnded), top = useRef<HTMLHeadingElement>(null), [wrong, setWrong] = useState<string | null>(null);
    useLayoutEffect(() => top.current?.focus(), []);
    const save = async (e: FormEvent<HTMLFormElement>) => {
        e.preventDefault(); const form = e.currentTarget, f = new FormData(form), password = String(f.get('new'));
        if (password.length < 10) return setWrong('The new password needs at least 10 characters.');
        if (password !== String(f.get('again'))) return setWrong('The two new passwords are not the same.');
        setWrong(null); if (await act(() => changePassword(String(f.get('current')), password), 'Your password is changed. Other devices have to sign in again.')) form.reset();
    };
    return (
        <main className="page home library">
            <h1 ref={top} tabIndex={-1}>Your account</h1><p className="muted">Signed in as {name}. How the app looks is set in a story, under Reading.</p>{say}
            <section aria-labelledby="password"><h2 id="password">Change your password</h2>
                <form className="stack" onSubmit={e => void save(e)}><input type="text" name="username" autoComplete="username" value={name} readOnly hidden />
                    <Part id="p-now" label="Your password now"><input id="p-now" name="current" type="password" autoComplete="current-password" required /></Part>
                    <Part id="p-new" label="New password" help="At least 10 characters."><input id="p-new" name="new" type="password" autoComplete="new-password" aria-describedby="p-new-h" required /></Part>
                    <Part id="p-again" label="New password again"><input id="p-again" name="again" type="password" autoComplete="new-password" required /></Part>
                    {wrong && <p className="alert" role="alert">{wrong}</p>}<button type="submit" className="primary" disabled={busy}>Change it</button></form></section>
            <section aria-labelledby="others" className="stack"><h2 id="others">Other devices</h2><p className="muted small">Signs you out everywhere but here. What was being written there is kept there.</p><button type="button" disabled={busy} onClick={() => void act(endOthers, 'You are signed in here only.')}>Sign out everywhere else</button></section>
        </main>
    );
}
