// The story panel (the P02.2 prototype on the real API). Streamed text is marked as not saved until it commits.
import { useEffect, useMemo, useSyncExternalStore, type FormEvent, type KeyboardEvent } from 'react';
import { createStoryClient } from './protocol/story.ts';

export function StoryPanel({ storyId, onBack }: { storyId: string; onBack: () => void }) {
    const client = useMemo(() => createStoryClient(storyId), [storyId]);
    useEffect(() => { client.start(); return () => client.close(); }, [client]);
    const s = useSyncExternalStore(client.subscribe, client.get);
    const blocked = s.status !== 'live' || !!s.pending || s.sending;
    const submit = (e: FormEvent) => { e.preventDefault(); void client.send(); };
    const keys = (e: KeyboardEvent<HTMLTextAreaElement>) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); void client.send(); } };

    if (s.status === 'missing') return <main><h1>Story not found</h1><p>It does not exist, or it is not shared with you.</p><button type="button" onClick={onBack}>Back to your stories</button></main>;
    return (
        <main>
            <h1>{s.story?.title ?? 'Story'}</h1>
            <p className="status" role="status">{s.status === 'offline' ? 'Offline. Your draft is kept on this device; sending is paused.' : s.status === 'loading' ? 'Loading the story…' : ''}</p>
            <section className="log" role="log" aria-label="Story" aria-live="polite">
                {s.messages.map(m => (
                    <p key={m.id} className={`msg ${m.role}`} data-testid="message"><span className="who">{m.role === 'player' ? 'You' : 'Narrator'}</span>{m.text}</p>
                ))}
                {s.pending && (
                    <div className="msg reply" aria-busy="true" data-testid="pending">
                        <p className="msg player provisional"><span className="who">You</span>{s.pending.playerText}</p>
                        <p className="provisional"><span className="who">Narrator</span>{s.pending.text}</p>
                        <p className="note">Writing… not saved yet</p>
                    </div>
                )}
            </section>
            {s.notice && <p className="alert" role="alert">{s.notice}</p>}
            <form onSubmit={submit} className="stack">
                <label htmlFor="turn">Your turn</label>
                <textarea id="turn" value={s.draft} onChange={e => client.setDraft(e.target.value)} onKeyDown={keys} aria-describedby="turn-help" />
                <span id="turn-help" className="sr-only">Enter sends. Shift and Enter starts a new line.</span>
                <button type="submit" disabled={blocked || !s.draft.trim()}>Send</button>
            </form>
        </main>
    );
}
