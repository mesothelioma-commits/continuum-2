// Where people in the story were written from (P10.2-6, UX02-15). Taking a card or persona is one change to this branch:
// each part is shown against what the story has, and what the story made of someone itself is left alone unless it is
// ticked. What the story has about someone else is not shown here: it may be more than the player's character knows.
import { useEffect, useRef, useState } from 'react';
import type { CardPreview, CastView, LibraryItem, PersonaBody } from '@cn2/contracts';
import type { StoryClient, StoryState } from '../protocol/story.ts';
import { ApiError, previewCard, readCast, readLibrary, saveItem } from '../protocol/api.ts';
import { FIELDS } from '../Library.tsx';
import { useLoaded } from '../present/loaded.ts';
import { whenOf } from '../present/Source.tsx';

const LABEL = Object.fromEntries(FIELDS.card.map(f => [f.key, f.label])), nameOf = (part: string) => LABEL[part] ?? part;
const words = (e: unknown) => (e instanceof ApiError && e.body ? e.body.message : 'The server did not answer. Try again.');
type Pick = { card: string; version: number; who: string | null };

export function Cards({ s, client, blocked, notice, library, modules }: { s: StoryState; client: StoryClient; blocked: boolean; notice: boolean; library: (id: string | null) => void; modules: () => void }) {
    const got = useLoaded<CastView>(s, client, 'cast', () => readCast(s.story!.id)), [mine, setMine] = useState<LibraryItem[] | 'failed' | null>(null), [pick, setPick] = useState<Pick | null>(null), [made, setMade] = useState('');
    const load = () => readLibrary().then(l => setMine(l.items), () => setMine('failed'));
    useEffect(() => { void load(); }, []);
    if (got === null || mine === null) return <p className="muted">Loading…</p>;
    if (got === 'gone') return <p className="muted">Only the story’s owner can see this.</p>;
    if (got === 'failed' || mine === 'failed') return <p className="muted">This could not be loaded. <button type="button" onClick={() => { client.reload(); void load(); }}>Try again</button></p>;
    const some = mine.filter(x => x.kind !== 'preset' && !x.archived), on = !got.missing.includes('cast');
    const choose = (id: string) => { const x = some.find(y => y.id === id); setMade(''); setPick(x ? { card: x.id, version: x.version, who: x.kind === 'persona' ? got.you?.id ?? null : null } : null); };
    const of = pick && some.find(x => x.id === pick.card);
    return (
        <div className="here cards">
            <p className="muted small">What is taken from a card is the story’s own from then on. A later version of it changes nothing until you take it here.</p>
            {made && <p role="status" className="good">{made}</p>}
            {!on && <p>This story does not keep where someone came from. <button type="button" onClick={modules}>Add “cast” under Modules</button></p>}
            {got.used.length > 0 && <section aria-labelledby="used"><h3 id="used">Written from your library</h3>
                <ul>{got.used.map(u => <li key={u.who.id} data-testid="used"><strong>{u.who.name}</strong><span className="muted small">{u.kind === 'card' ? 'Card' : 'Persona'}: {u.title}, version {u.version}{u.at && `, on ${whenOf(u.at)}`}</span>
                    {u.since.length > 0 && <span className="small">The story has changed: {u.since.map(nameOf).join(', ')}</span>}
                    {u.newest === null ? <span className="muted small">It is not in your library any more.</span> : u.newest > u.version && <div className="row"><span className="small">There is a version {u.newest}.</span><button type="button" disabled={!on} aria-label={`Look at version ${u.newest} for ${u.who.name}`} onClick={() => { setMade(''); setPick({ card: u.card, version: u.newest!, who: u.who.id }); }}>Look at it</button></div>}</li>)}</ul></section>}
            {on && <section aria-labelledby="take" className="stack"><h3 id="take">Take from your library</h3>
                {some.length ? <label className="field">Card or persona<select value={pick?.card ?? ''} onChange={e => choose(e.target.value)}><option value="">Choose one</option>{(['card', 'persona'] as const).map(k => { const all = some.filter(x => x.kind === k); return all.length > 0 && <optgroup key={k} label={k === 'card' ? 'Cards' : 'Personas'}>{all.map(x => <option key={x.id} value={x.id}>{x.body.title}</option>)}</optgroup>; })}</select></label> : <p className="muted">There is no card or persona in it yet.</p>}
                {pick && of?.kind === 'card' && <label className="field">For<select value={pick.who ?? ''} onChange={e => setPick({ ...pick, who: e.target.value || null })}><option value="">Someone new in the story</option>{got.people.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}{pick.who && !got.people.some(p => p.id === pick.who) && <option value={pick.who}>{got.used.find(u => u.who.id === pick.who)?.who.name}</option>}</select></label>}
                {pick && of?.kind === 'persona' && <p className="small">{got.you ? `For ${got.you.name}, whom you play.` : 'The story has not said who you play.'}</p>}
                {pick && <Take key={`${JSON.stringify(pick)} ${got.head}`} s={s} client={client} pick={pick} place={got.place} blocked={blocked} done={n => { setPick(null); setMade(n); }} />}
                <button type="button" onClick={() => library(null)}>Open your library</button></section>}
            {got.own && <Own own={got.own} open={library} />}
            {notice && s.notice && <p role="status" className="warn">{s.notice}</p>}
        </div>
    );
}

const HOW = { new: 'The story says nothing of it yet', card: 'Still as the card wrote it', story: 'The story has its own by now. Ticked, it is replaced.', same: 'Already so' } as const;
function Take({ s, client, pick, place, blocked, done }: { s: StoryState; client: StoryClient; pick: Pick; place: string | null; blocked: boolean; done: (said: string) => void }) {
    const [look, set] = useState<CardPreview | { failed: string } | null>(null), [on, setOn] = useState<ReadonlySet<string>>(new Set()), [here, setHere] = useState(true), story = s.story!.id;
    useEffect(() => { let is = true; previewCard(story, { ...pick, expectedHead: s.head }).then(p => { if (is) { set(p); setOn(new Set(p.parts.filter(x => x.can && x.how !== 'story').map(x => x.part))); } }, e => { if (is) set({ failed: words(e) }); }); return () => { is = false; }; }, []);
    if (!look) return <p className="muted">Loading…</p>;
    if ('failed' in look) return <p className="alert" role="alert">{look.failed}</p>;
    const turn = (part: string) => setOn(x => { const n = new Set(x); if (!n.delete(part)) n.add(part); return n; }), fresh = pick.who === null;
    const parts = look.parts.filter(x => x.how !== 'same' && !(fresh && x.part === 'name')), same = look.parts.filter(x => x.how === 'same');
    const take = async () => { if (await client.cast({ ...pick, parts: [...on], here: fresh && here && !!place }) !== null) done(fresh ? `${look.name} is in the story.` : `Taken for ${look.name}.`); };
    return (
        <div className="stack" data-testid="take">
            {fresh && <p><strong>{look.name}</strong> becomes someone in this story.</p>}
            {parts.map(x => <div key={x.part} className="taking"><label className="check"><input type="checkbox" checked={on.has(x.part)} disabled={!x.can} onChange={() => turn(x.part)} /><span><strong>{nameOf(x.part)}</strong><span className="muted small under">{x.can ? HOW[x.how] : 'This story has no place for it. Add the module for it first.'}</span></span></label>
                {x.now && <p className="small"><span className="muted">Now: </span>{x.now}</p>}<p className="small words">{x.now && <span className="muted">Then: </span>}{x.to}</p></div>)}
            {same.length > 0 && !fresh && <p className="muted small">Already so in the story: {same.map(x => nameOf(x.part)).join(', ')}.</p>}
            {fresh && place && <label className="check"><input type="checkbox" checked={here} onChange={e => setHere(e.target.checked)} /> They are here now, in {place}</label>}
            <button type="button" className="primary" disabled={blocked || !on.size} onClick={() => void take()}>{fresh ? `Take ${look.name} into the story` : 'Take what is ticked'}</button>
            <p className="muted small">It can be undone until something else happens.</p>
        </div>
    );
}

/** The player's own character, kept for other stories. */
function Own({ own, open }: { own: PersonaBody; open: (id: string) => void }) {
    const id = useRef(crypto.randomUUID()), [is, set] = useState<'' | 'saved' | { failed: string }>('');
    const save = () => void saveItem(id.current, { kind: 'persona', base: 0, body: own }).then(() => set('saved'), e => set({ failed: words(e) }));
    return (
        <section aria-labelledby="own" className="stack"><h3 id="own">{own.name}, whom you play</h3>
            <p className="muted small">Kept as a persona, as the story has them now, they can start other stories. This one stays as it is.</p>
            <div className="row"><button type="button" disabled={is === 'saved'} onClick={save}>Keep {own.name} as a persona</button>{is === 'saved' && <button type="button" onClick={() => open(id.current)}>Open it</button>}</div>
            <p role="status" className={typeof is === 'object' ? 'warn' : 'muted small'}>{is === 'saved' ? 'It is in your library.' : typeof is === 'object' ? is.failed : ''}</p>
        </section>
    );
}
