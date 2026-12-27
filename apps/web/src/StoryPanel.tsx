// The story panel (the P02.2 prototype on the real API). Streamed text is marked as not saved until it commits.
import { useEffect, useMemo, useState, useSyncExternalStore, type FormEvent, type KeyboardEvent } from 'react';
import type { ModuleCatalog } from '@cn2/contracts';
import { createStoryClient, type Modules, type StoryClient, type World } from './protocol/story.ts';
import { moduleCatalog } from './protocol/api.ts';

const clock = (minute: number) => `Day ${Math.floor(minute / 1440) + 1}, ${String(Math.floor(minute / 60) % 24).padStart(2, '0')}:${String(minute % 60).padStart(2, '0')}`;

/** Who holds what, and the time (P04's mug test). Only shown when the story has a world. */
function WorldPanel({ world, client, disabled }: { world: World; client: StoryClient; disabled: boolean }) {
    const actors = world.entities.filter(e => e.kind === 'actor');
    const items = world.entities.filter(e => e.kind === 'item');
    if (!world.entities.length) return null;
    const holders = [...actors, ...world.places, ...items];
    const name = (id: string | null) => holders.find(a => a.id === id)?.name ?? 'nobody';
    const place = (id: string | null) => world.places.find(p => p.id === id)?.name;
    return (
        <section className="world" aria-label="World">
            {world.minute !== null && <>
                <p data-testid="clock">{clock(world.minute)}</p>
                <button type="button" disabled={disabled} onClick={() => void client.world({ op: 'advance', minutes: 10 })}>Advance 10 minutes</button>
            </>}
            {actors.some(a => a.place) && <p data-testid="places">{actors.map(a => `${a.name}: ${place(a.place) ?? 'nowhere'}`).join(' · ')}</p>}
            {items.map(i => (
                <div key={i.id} className="item">
                    <p data-testid={`holder-${i.name}`}>{i.name}: held by {name(i.holder)}</p>
                    {actors.filter(a => a.id !== i.holder).map(a => (
                        <button key={a.id} type="button" disabled={disabled} onClick={() => void client.world({ op: 'transfer', item: i.id, to: a.id })}>Give the {i.name} to {a.name}</button>
                    ))}
                </div>
            ))}
        </section>
    );
}

const byVersion = (a: string, b: string) => a.localeCompare(b, undefined, { numeric: true });
/** Versions of a module in the catalog newer than `than`, oldest first. */
const newer = (cat: ModuleCatalog | null, id: string, than: string) => (cat?.modules.filter(m => m.id === id).map(m => m.version) ?? []).filter(v => byVersion(v, than) > 0).sort(byVersion);

/** The story's modules (P05): what is installed, what can be updated, enabled again or rolled back. Owners only; the server checks the whole set. */
function ModulesPanel({ modules, client, disabled }: { modules: Modules; client: StoryClient; disabled: boolean }) {
    const [cat, setCat] = useState<ModuleCatalog | null>(null);
    useEffect(() => { moduleCatalog().then(setCat, () => setCat(null)); }, []);
    const installed = new Set(modules.installed.map(m => m.id));
    const available = [...new Set(cat?.modules.map(m => m.id) ?? [])].filter(id => !installed.has(id)).sort();
    return (
        <details className="modules">
            <summary>Modules</summary>
            <ul aria-label="Installed modules">
                {modules.installed.map(m => {
                    return (
                        <li key={m.id} data-testid={`module-${m.id}`}>
                            {m.id} {m.version}{' '}
                            {newer(cat, m.id, m.version).map(v => <span key={v}><button type="button" disabled={disabled} onClick={() => void client.modules('update', [{ id: m.id, version: v }])}>Update {m.id} to {v}</button>{' '}</span>)}
                            <button type="button" disabled={disabled} onClick={() => void client.modules('disable', [{ id: m.id }])}>Disable {m.id}</button>
                        </li>
                    );
                })}
            </ul>
            {available.length > 0 && <p>{available.map(id => <button key={id} type="button" disabled={disabled} onClick={() => void client.modules('install', [{ id }])}>Install {id}{modules.dormant.some(d => d.id === id) ? ' (restores its records)' : ''}</button>)}</p>}
            {modules.canRollBack && <button type="button" disabled={disabled} onClick={() => void client.modules('rollback')}>Roll back the last module change</button>}
        </details>
    );
}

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
            <WorldPanel world={s.world} client={client} disabled={blocked} />
            <ModulesPanel modules={s.modules} client={client} disabled={blocked} />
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
