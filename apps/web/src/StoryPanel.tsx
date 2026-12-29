// The first shell (P03–P09), kept while the new one is built: `?shell=classic` opens it. Same client, same drafts.
import { useSyncExternalStore, type FormEvent, type KeyboardEvent } from 'react';
import type { StoryClient } from './protocol/story.ts';
import { CompareDrafts, DraftWarning } from './story/Composer.tsx';
import { ModulesPanel, WorldPanel } from './story/tools.tsx';

export function StoryPanel({ client, onBack }: { client: StoryClient; onBack: () => void }) {
    const s = useSyncExternalStore(client.subscribe, client.get);
    const viewer = s.story?.role === 'viewer';
    const blocked = viewer || s.status !== 'live' || !!s.pending || !!s.sent;
    const submit = (e: FormEvent) => { e.preventDefault(); void client.send(); };
    const keys = (e: KeyboardEvent<HTMLTextAreaElement>) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing && e.keyCode !== 229) { e.preventDefault(); if (!e.repeat) void client.send(); } };

    if (s.status === 'missing') return <main><h1>Story not found</h1><p>It does not exist, or it is not shared with you.</p><button type="button" onClick={onBack}>Back to your stories</button></main>;
    return (
        <main>
            <h1>{s.story?.title ?? 'Story'}</h1>
            <WorldPanel world={s.world} scene={s.scene} client={client} disabled={blocked} />
            <ModulesPanel modules={s.modules} client={client} disabled={blocked} />
            <p className="status" role="status" aria-label="Story connection">{s.status === 'offline' ? (s.kept ? 'Offline. Your draft is kept on this device; sending is paused.' : 'Offline. Sending is paused. Copy your text before leaving.') : s.status === 'loading' ? 'Loading the story…' : ''}</p>
            <section className="log" role="log" aria-label="Story" aria-live="polite">
                {s.earlier > 0 && <button type="button" onClick={() => void client.page('before')}>Show earlier lines ({s.earlier})</button>}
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
                {s.sent && !s.pending && <p className="msg player provisional" data-testid="sent"><span className="who">You</span>{s.sent.text}</p>}
            </section>
            {!s.kept && <DraftWarning s={s} />}
            {s.notice && <p className="alert" role="alert">{s.notice}</p>}
            <CompareDrafts s={s} client={client} />
            {s.spare && <p className="note">{s.spare.text} <button type="button" className="quiet" disabled={viewer} onClick={client.takeSpare}>Put it in the box</button></p>}
            <form onSubmit={submit} className="stack">
                <label htmlFor="turn">Your turn</label>
                <textarea dir="auto" id="turn" value={s.draft} disabled={!s.branch} readOnly={viewer} onChange={e => client.setDraft(e.target.value)} onKeyDown={keys} aria-describedby="turn-help" />
                <span id="turn-help" className={viewer ? 'muted' : 'sr-only'}>{viewer ? 'Read only. You can copy your draft, but cannot send a turn.' : 'Enter sends. Shift and Enter starts a new line.'}</span>
                <button type="submit" disabled={blocked || s.competing !== null || !s.draft.trim()}>Send</button>
            </form>
        </main>
    );
}
