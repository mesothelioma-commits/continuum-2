import { useSyncExternalStore, type FormEvent, type KeyboardEvent } from 'react';
import { who, type Story } from '../shared/story-client.ts';

export function App({ story }: { story: Story }) {
    const s = useSyncExternalStore(story.subscribe, story.get);
    const blocked = s.status !== 'live' || !!s.pending || s.sending;
    const submit = (e: FormEvent) => { e.preventDefault(); story.send(); };
    const keys = (e: KeyboardEvent<HTMLTextAreaElement>) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); story.send(); } };
    return (
        <main>
            <h1>Harbor Cafe</h1>
            <p className="status" role="status">{s.status === 'offline' ? 'Offline. Your draft is kept on this device; sending is paused.' : s.status === 'loading' ? 'Loading the story…' : ''}</p>
            <section className="log" role="log" aria-label="Story" aria-live="polite">
                {s.messages.map(m => (
                    <p key={m.id} className={`msg ${m.role}`} data-testid="message"><span className="who">{who(m)}</span>{m.text}</p>
                ))}
                {s.pending && (
                    <div className="msg reply" aria-busy="true" data-testid="pending">
                        <p className="provisional"><span className="who">Robin</span>{s.pending.text}</p>
                        <p className="note">Writing… not saved yet</p>
                    </div>
                )}
            </section>
            {s.error && <p className="alert" role="alert">{s.error}</p>}
            <form onSubmit={submit}>
                <label htmlFor="turn">Your turn</label>
                <textarea id="turn" value={s.draft} onChange={e => story.setDraft(e.target.value)} onKeyDown={keys} aria-describedby="turn-help" />
                <span id="turn-help" className="sr-only">Enter sends. Shift and Enter starts a new line.</span>
                <button type="submit" disabled={blocked || !s.draft.trim()}>Send</button>
            </form>
        </main>
    );
}
