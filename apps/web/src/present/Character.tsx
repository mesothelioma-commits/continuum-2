// Character (P10.2-2, UX09.01): the player's own first, then whoever is here, as the character knows them. The server
// decides what that is; private things stay folded until asked for.
import { useLayoutEffect, useRef, type ReactNode } from 'react';
import type { PersonFact, PersonView } from '@cn2/contracts';
import type { StoryClient, StoryState } from '../protocol/story.ts';
import { readPerson } from '../protocol/api.ts';
import { useLoaded } from './loaded.ts';
import { FactFix, Undo } from './Correct.tsx';
import { From, Trail, whenOf } from './Source.tsx';

export const PARTS = ['overview', 'body', 'abilities', 'history'] as const;
export type Part = (typeof PARTS)[number];
export const isPart = (x: unknown): x is Part => PARTS.includes(x as Part);
const NAME: Record<Part, string> = { overview: 'Overview', body: 'Body', abilities: 'Abilities', history: 'History' };

type Fix = (f: PersonFact) => ReactNode;
function Fact({ f, show, fix }: { f: PersonFact; show: (line: string) => void; fix: Fix }) {
    return (
        <li data-testid="fact"><details>
            <summary>{f.name && <strong>{f.name}: </strong>}<span>{f.text}</span></summary>
            {(f.how || f.since || f.used) && <p className="muted small">{[f.how, f.since && `since ${whenOf(f.since)}`, f.used && `last used ${whenOf(f.used)}`].filter(Boolean).join(', ')}.</p>}
            <From source={f.source} show={show} />
            {f.fix && fix(f)}
        </details></li>
    );
}
function Groups({ facts, show, fix }: { facts: PersonFact[]; show: (line: string) => void; fix: Fix }) {
    const open = facts.filter(f => !f.private), folded = facts.filter(f => f.private), of = (fs: PersonFact[]) => [...new Set(fs.map(f => f.group))].map(g => <div key={g}><h4>{g}</h4><ul>{fs.map((f, i) => f.group === g && <Fact key={`${f.id} ${i}`} f={f} show={show} fix={fix} />)}</ul></div>);
    return <>{of(open)}{folded.length > 0 && <details className="private"><summary>Private ({folded.length})</summary>{of(folded)}</details>}</>;
}

export function Character({ s, client, blocked, id, part, turn, item, source, all, tie }: {
    s: StoryState; client: StoryClient; blocked: boolean; id: string; part: Part;
    /** Another person or another part of the page, in place of this one. */
    turn: (id: string, part: Part) => void; item: (id: string) => void; source: (line: string) => void; all: () => void; /** What the character has with someone. */ tie: (id: string) => void;
}) {
    const scene = s.scene!, people = [{ id: scene.you.id, name: scene.you.name }, ...scene.people], here = people.some(p => p.id === id), head = useRef<HTMLHeadingElement>(null);
    const offline = s.status !== 'live', reader = s.story?.role !== 'owner';
    const got = useLoaded<PersonView & { checked: string }>(s, client, `person ${id}`, async () => {
        const person = await readPerson(s.story!.id, id);
        return { ...person, checked: new Date().toLocaleTimeString() };
    }, 0, { pause: offline, current: true });
    useLayoutEffect(() => { if (id !== scene.you.id) head.current?.focus(); }, [id, scene.you.id]);
    // A detail from a different visit cannot establish current presence.
    const record = got && typeof got === 'object' ? got : null, self = id === scene.you.id;
    const stale = record && (record.head !== s.head || record.id !== id || (!self && record.here !== here));
    const p = stale ? null : record, of = (x: Part) => p?.facts.filter(f => f.part === x) ?? [];
    const parts: readonly Part[] = self ? PARTS : PARTS.filter(x => x === 'overview' || x === 'body'), now = parts.includes(part) ? part : 'overview', first = p?.changes[0];
    const fix: Fix = f => reader ? null : <FactFix {...{ s, client, blocked, f }} who={id} />;
    return (
        <div className="here person">
            {people.length === 1 && self && <p className="muted small">{scene.light === 'dark' ? 'Too dark to see who else is here.' : 'No one else is in sight.'}</p>}
            {people.length > 1 && <div className="row" role="group" aria-label="Whose page">{people.filter(x => x.id !== id || got !== 'gone').map(x => <button key={x.id} type="button" aria-pressed={x.id === id} onClick={() => turn(x.id, 'overview')}>{x.name}{x.id === scene.you.id && <span className="muted"> (you)</span>}</button>)}</div>}
            <h3 id="person" ref={head} tabIndex={-1}>{p?.name ?? (got === 'gone' ? 'Not here any more' : stale ? 'Check who is here' : offline ? 'Offline' : 'One moment')}</h3>
            {got === 'gone' && <p>They cannot be seen from here now.</p>}
            {stale && <p role="alert">The story and this page no longer agree. <button type="button" disabled={offline} onClick={client.reload}>Check who is here</button></p>}
            {offline && <p role="status">{p ? `Offline. Last checked at ${p.checked}. Presence may have changed.` : 'Reconnect to check this person.'}</p>}
            {got === 'failed' && !offline && <p>It could not be loaded. <button type="button" onClick={client.reload}>Try again</button></p>}
            {p && <>
                {reader && <p className="muted small">Read only. You can inspect what is known.</p>}
                {!self && <p className="muted small">{offline ? 'Last known details.' : p.here ? `As far as ${scene.you.name} can tell.` : `Not in sight now${p.met ? `; together last ${whenOf(p.met)}` : ''}. This is what ${scene.you.name} has in mind.`}</p>}
                {!self && <button type="button" disabled={offline} data-thing={id} data-region="tie" onClick={() => tie(id)}>Relationship</button>}
                <div className="row parts" role="group" aria-label="Part of the page">{parts.map(x => <button key={x} type="button" aria-pressed={now === x} onClick={() => turn(id, x)}>{NAME[x]}</button>)}</div>
                {now === 'overview' && <>
                    {first && <p className="small" data-testid="latest"><span className="muted">Latest: </span>{first.text}{first.at && <span className="muted"> ({whenOf(first.at)})</span>}</p>}
                    <Groups facts={of('overview')} show={source} fix={fix} />
                    {!of('overview').length && <p className="muted">{self ? 'The story has not said how you are.' : 'Nothing you have noticed or been told.'}</p>}
                    {p.here && !offline && <section aria-labelledby="wearing"><h4 id="wearing">Wearing</h4>
                        {p.wearing.length ? <ul>{p.wearing.map(w => <li key={w.id}><button type="button" className="thing" data-thing={w.id} onClick={() => item(w.id)}><strong>{w.name}</strong>{w.covered && <span className="muted"> covered</span>}</button></li>)}</ul> : <p className="muted">The story has not said.</p>}
                        {self && <button type="button" onClick={all}>All your things</button>}
                    </section>}
                </>}
                {now === 'body' && (of('body').length ? <Groups facts={of('body')} show={source} fix={fix} /> : <p className="muted">{self ? 'The story has not said.' : 'Nothing you can see.'}</p>)}
                {now === 'abilities' && (of('abilities').length ? <Groups facts={of('abilities')} show={source} fix={fix} /> : <p className="muted">No skills yet. They grow with practice in the story.</p>)}
                {now === 'history' && (p.changes.length ? <Trail changes={p.changes} show={source} /> : <p className="muted">Nothing has changed yet.</p>)}
            </>}
            <Undo {...{ s, client, blocked }} />
        </div>
    );
}
