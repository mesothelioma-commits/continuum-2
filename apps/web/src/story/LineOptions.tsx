// What can be done with one line (P10.2-1, UX02-51): new words, older ones, another reply, a branch from here, the turn
// taken back, the line taken out. Nothing here throws anything away: older words, other replies and the lines that
// followed them can all be found again, and each choice says what happens to the lines after it.
import { useEffect, useRef, useState } from 'react';
import type { LineRevision, Message } from '@cn2/contracts';
import { editBase, type StoryClient, type StoryState } from '../protocol/story.ts';
import { saveNote, versionsOf } from '../protocol/api.ts';

const SOURCE: Record<string, string> = { typed: 'As you wrote it', generated: 'As it was written', edited: 'Edited', restored: 'Brought back' };
const lines = (n: number) => (n === 1 ? '1 line' : `${n.toLocaleString('en-US')} lines`);

export function LineOptions({ s, client, id, blocked, notice, close, note, given, write }: { s: StoryState; client: StoryClient; id: string; blocked: boolean; notice: boolean; close: () => void; /** A private note about it. */ note: (id: string) => void; /** What this reply was given to write from; the owner only. */ given: ((id: string) => void) | null; write: () => void }) {
    const at = s.messages.findIndex(m => m.id === id), m = s.messages[at];
    if (!m) return <p className="muted">This line is not in the story here any more. It may be on another branch.</p>;
    const later = s.messages.length - 1 - at + s.later;
    return <Options key={`${s.branch} ${id}`} {...{ s, client, m, later, blocked, notice, close, note, given, write }} />;
}

function Options({ s, client, m, later, blocked, notice, close, note, given, write }: { s: StoryState; client: StoryClient; m: Message; later: number; blocked: boolean; notice: boolean; close: () => void; note: (id: string) => void; given: ((id: string) => void) | null; write: () => void }) {
    const storage = client.lineBox(m.id);
    const [draft, setDraft] = useState(() => storage.read('draft')), [saving, setSaving] = useState(false);
    const text = draft?.text ?? m.text, base = editBase(m);
    const stale = !!draft && text !== m.text && (!draft.revision || draft.revision !== base);
    const [sure, setSure] = useState(false);
    const mayWrite = s.story?.role !== 'viewer', changed = text.trim() !== '' && text !== m.text, stay = later ? `The ${lines(later)} after it ${later === 1 ? 'stays' : 'stay'} as ${later === 1 ? 'it is' : 'they are'} and may no longer fit.` : 'Nothing comes after it.';
    const put = (t: string, revision = stale ? draft?.revision : base) => {
        const next = t === m.text ? null : { text: t, ...(revision ? { revision } : {}) };
        setDraft(next); storage.write('draft', next);
    };
    const save = async (fresh = false) => {
        if (stale || saving || blocked || !changed) return;
        setSaving(true);
        try {
            if (!await client.edit(m, text, fresh)) return;
            const kept = storage.read('draft');
            if (kept?.text === text && kept.revision === draft?.revision) storage.write('draft', null);
            setDraft(null);
            if (fresh) close();
        } finally { setSaving(false); }
    };
    const own = s.messages.some(x => x.seq === m.seq && x.role === 'player');
    return (
        <div className="here">
            {!mayWrite && <p className="prose sample">{m.text}</p>}
            {mayWrite && <>
                <section aria-labelledby="edit-line" className="stack">
                    <h3 id="edit-line">{m.role === 'player' ? 'Your words' : 'The reply'}</h3>
                    {stale && <div role="alert" className="stack">
                        <strong>Compare your edit with the current words before saving.</strong>
                        <p className="prose">{m.text}</p>
                        <div className="row">
                            <button type="button" onClick={() => put(text, base)}>Keep my edit</button>
                            <button type="button" onClick={() => put(m.text)}>Use current words</button>
                        </div>
                    </div>}
                    <textarea readOnly={saving} className="edit" aria-labelledby="edit-line" aria-describedby="edit-after" rows={6} value={text} onChange={e => put(e.target.value)} />
                    <p id="edit-after" className="muted small">{stay} The old words can be brought back.</p>
                    <div className="row">
                        <button type="button" className="primary" disabled={blocked || saving || stale || !changed} onClick={() => void save()}>Save</button>
                        {later > 0 && <button type="button" disabled={blocked || saving || stale || !changed} onClick={() => void save(true)}>Save on a new branch</button>}
                        {!stale && !saving && text !== m.text && <button type="button" className="quiet" onClick={() => put(m.text)}>Leave it as it was</button>}
                    </div>
                </section>
                <section aria-labelledby="go-on" className="stack">
                    <h3 id="go-on">Go on differently</h3>
                    {m.role === 'reply' && !m.campaignLine && !later && !s.practice && <Choice name="Rewrite reply" blocked={blocked} what="Change the wording here. Keep the clock, world and corrections. The previous text stays in Versions." act={() => void client.rewrite(m.id).then(close)} />}
                    {m.role === 'reply' && !m.campaignLine && <Choice name="Alternate timeline" blocked={blocked} what={`Replay the turn on a new branch. Later corrections stay here. This one stays${later ? `, with the ${lines(later)} after it` : ''}.`} act={() => void client.again(m.id).then(close)} />}
                    {m.role === 'reply' && later > 0 && <Choice name="New branch from here" blocked={blocked} what={`The story goes on from this reply. The ${lines(later)} after it stay on this branch.`} act={() => void client.fork(m).then(ok => { if (ok) close(); })} />}
                    {own && <Choice name="Take this turn back" blocked={blocked} what="The story goes on from before this turn, on a new branch, with your words back in the box. This branch stays as it is." act={() => void client.takeBack(m).then(ok => { if (ok) write(); })} />}
                </section>
            </>}
            {s.story && <Mark key={m.id} story={s.story.id} line={m.id} note={() => note(m.id)} />}
            {given && m.role === 'reply' && <section aria-labelledby="was-given" className="stack"><h3 id="was-given">How it was written</h3><button type="button" data-thing={m.id} onClick={() => given(m.id)}>What it was given</button></section>}
            {(m.revisions ?? 1) > 1 && s.story && <Versions key={m.revision + String(mayWrite)} story={s.story.id} m={m} blocked={blocked || !mayWrite} use={r => void client.restore(m.id, r)} />}
            {mayWrite && <section aria-labelledby="take-out" className="stack">
                <h3 id="take-out">Take it out</h3>
                <p className="muted small">Only this line goes, with what it changed in the story. {stay} It can be undone until something else happens.</p>
                {sure
                    ? <div className="row"><button type="button" disabled={blocked} onClick={() => void client.takeOut(m.id).then(ok => { if (ok) close(); })}>Yes, take it out</button><button type="button" className="quiet" onClick={() => setSure(false)}>Keep it</button></div>
                    : <button type="button" disabled={blocked} onClick={() => setSure(true)}>Take this line out</button>}
            </section>}
            {notice && s.notice && <p role="status" className="warn">{s.notice}</p>}
        </div>
    );
}
/** A bookmark is a private note without words. Marked again on the same visit it stays one. */
function Mark({ story, line, note }: { story: string; line: string; note: () => void }) {
    const id = useRef(crypto.randomUUID()), [is, set] = useState<'' | 'marked' | 'failed'>('');
    const mark = () => void saveNote(story, id.current, { rev: 0, text: '', tags: [], who: [], line, remind: null, pinned: false, done: false }).then(() => set('marked'), () => set('failed'));
    return (
        <section aria-labelledby="mark-line" className="stack">
            <h3 id="mark-line">Notes and marks</h3>
            <p className="muted small">For you alone, in your Journal. Neither the story nor anyone else in it learns of it.</p>
            <div className="row"><button type="button" disabled={is === 'marked'} onClick={mark}>Mark this line</button><button type="button" data-thing={`new:${line}`} onClick={note}>Write a note about it</button></div>
            <p role="status" className={is === 'failed' ? 'warn' : 'muted small'}>{is === 'marked' ? 'Marked. It is in your Journal, under Notes.' : is === 'failed' ? 'It could not be marked. Try again.' : ''}</p>
        </section>
    );
}
const Choice = ({ name, what, blocked, act }: { name: string; what: string; blocked: boolean; act: () => void }) => <div><button type="button" disabled={blocked} onClick={act}>{name}</button><p className="muted small">{what}</p></div>;

function Versions({ story, m, blocked, use }: { story: string; m: Message; blocked: boolean; use: (revision: string) => void }) {
    const [all, set] = useState<LineRevision[] | 'failed' | null>(null);
    useEffect(() => { let on = true; versionsOf(story, m.id).then(x => { if (on) set(x); }, () => { if (on) set('failed'); }); return () => { on = false; }; }, [story, m.id, m.revision]);
    return (
        <section aria-labelledby="versions">
            <h3 id="versions">Earlier words</h3>
            {all === null ? <p className="muted">Loading…</p> : all === 'failed' ? <p className="muted">These could not be loaded.</p>
                : <ul>{[...all].reverse().map((r, i) => <li key={r.id} data-testid="version"><strong>{SOURCE[r.source] ?? 'Earlier'}{r.id === m.revision ? ', in the story now' : ''}</strong><span className="prose">{r.text}</span>{r.id !== m.revision && <button type="button" disabled={blocked} aria-label={`Bring back: version ${all.length - i}`} onClick={() => use(r.id)}>Bring back</button>}</li>)}</ul>}
        </section>
    );
}
