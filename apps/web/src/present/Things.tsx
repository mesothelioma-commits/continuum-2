// The things here (P10.1-5): a list, a picture when the story has one, and one thing's own page. All three open the same
// record from the server, and what can be done with it is decided there and shown here once.
import { useEffect, useMemo, useRef, useState } from 'react';
import type { ThingView } from '@cn2/contracts';
import type { StoryClient, StoryState } from '../protocol/story.ts';
import { ApiError, readThing } from '../protocol/api.ts';
import { Guard, Picture } from './Picture.tsx';
import { packStore, shotFor } from './packs.ts';

const HOW = { carried: 'held by', worn: 'worn by', in: 'in', on: 'on', place: 'in' } as const;
const isSafe = () => new URLSearchParams(location.search).has('safe');

export function Things({ s, client, account, inspect }: { s: StoryState; client: StoryClient; account: string; inspect: (id: string) => void }) {
    const story = s.story!.id, store = useMemo(() => packStore(account, story), [account, story]);
    const [look, setLook] = useState(() => store.read(isSafe())), again = () => setLook(store.read(isSafe()));
    const items = s.world.entities.filter(e => e.kind === 'item'), you = s.scene!.you;
    const names = new Map(items.map(i => [i.id, i.name])), every = new Map([...s.world.entities, ...s.world.places].map(e => [e.id, e.name]));
    const has = (i: typeof items[number]) => (i.holder === you.id ? 'with you' : i.holder && every.has(i.holder) ? `${names.has(i.holder) || s.world.places.some(p => p.id === i.holder) ? 'in' : 'with'} ${every.get(i.holder)}` : '');
    const picture = look.bundle && look.shown;
    // Marked while it is being drawn, each time, so that a page that goes down with it starts without it.
    if (picture) store.drawing(true);
    useEffect(() => { if (picture) store.drawing(false); });
    return (
        <section aria-labelledby="things" className="things">
            <h3 id="things">Things here</h3>
            {look.off && <div className="spare" role="status"><p>The picture view is off. {look.off} The story and your draft are not affected.</p>
                <button type="button" onClick={() => { store.again(); again(); }}>Try it again</button>
                {look.before && <button type="button" onClick={() => { store.back(); again(); }}>Use the version before</button>}
                <button type="button" onClick={() => { store.remove(); again(); }}>Remove it</button>
            </div>}
            {look.bundle && <div className="row" role="group" aria-label="How to show them">{([['List', false], ['Picture', true]] as const).map(([n, on]) => <button key={n} type="button" aria-pressed={look.shown === on} onClick={() => { store.show(on); again(); }}>{n}</button>)}</div>}
            {picture && <Guard key={look.bundle!.pack.version} failed={() => { store.stop('It stopped working.'); again(); }}><Picture shot={shotFor(look.bundle!, new Set(names.keys()))} names={names} choose={inspect} /></Guard>}
            {items.length ? <ul>{items.map(i => <li key={i.id}><button type="button" className="thing" data-thing={i.id} onClick={() => inspect(i.id)}><strong>{i.name}</strong><span className="muted"> {has(i)}</span></button></li>)}</ul>
                : <p className="muted">{s.scene!.light === 'dark' ? 'It is too dark to see.' : 'Nothing that the story has mentioned.'}</p>}
        </section>
    );
}

const DO = { take: 'Take it', drop: 'Put it down here', give: 'Give it' } as const;
export function Thing({ s, client, id, blocked, back, source, notice }: { s: StoryState; client: StoryClient; id: string; blocked: boolean; back: () => void; source: (line: string) => void; notice: boolean }) {
    const [got, set] = useState<ThingView | 'gone' | 'failed' | null>(null), head = useRef<HTMLHeadingElement>(null);
    const story = s.story!.id, there = s.world.entities.some(e => e.id === id && e.kind === 'item');
    useEffect(() => { head.current?.focus(); }, [id]);
    useEffect(() => {
        let on = true;
        if (there) readThing(story, id).then(x => { if (on) set(x); }, (e: unknown) => { if (on) set(e instanceof ApiError && e.status === 404 ? 'gone' : 'failed'); });
        return () => { on = false; };
    }, [story, id, there, s.head, s.world]);
    // The page's own view says first when a thing can no longer be seen; nothing of it stays while the server is asked.
    const t = there && got !== null && typeof got === 'object' && got.id === id ? got : null;
    return (
        <div className="here">
            <button type="button" className="quiet" onClick={back}>Back to the scene</button>
            <section aria-labelledby="thing">
                <h3 id="thing" ref={head} tabIndex={-1}>{t ? t.name : !there || got === 'gone' ? 'Not here any more' : 'One moment'}</h3>
                {(!there || got === 'gone') && <p>It cannot be seen from here now.</p>}
                {there && got === 'failed' && <p>It could not be loaded. <button type="button" onClick={client.reload}>Try again</button></p>}
                {t && <>
                    {[t.detail, t.condition].filter(Boolean).map((x, i) => <p key={i}>{x}</p>)}
                    <dl>
                        {t.where.length > 0 && <><dt>Where</dt><dd data-testid="thing-where">{t.where.map((w, i) => `${i ? ', ' : ''}${HOW[w.how]} ${w.name}`).join('')}</dd></>}
                        <dt>Belongs to</dt><dd data-testid="thing-owner">{t.owner?.name ?? 'Nobody you can tell'}</dd>
                        {(t.count !== 1 || t.unit) && <><dt>How many</dt><dd>{[t.count, t.unit].filter(Boolean).join(' ')}</dd></>}
                    </dl>
                    <div className="row">
                        {t.actions.filter(a => a.ok).map(a => <button key={a.act + (a.to?.id ?? '')} type="button" disabled={blocked} onClick={() => void client.world({ op: 'act', thing: id, act: a.act, to: a.to?.id ?? null })}>{DO[a.act]}{a.to && ` to ${a.to.name}`}</button>)}
                        {t.source?.line && <button type="button" className="quiet" onClick={() => source(t.source!.line!)}>Show it in the story</button>}
                    </div>
                    {[...new Set(t.actions.filter(a => !a.ok).map(a => a.why))].map(why => <p key={why} className="muted" data-testid="why-not">{why}</p>)}
                    {t.source && !t.source.line && <p className="muted small">{t.source.story ? 'The line that said where it is has been taken out.' : 'Where it is was set by hand, not by a line of the story.'}</p>}
                </>}
                {notice && s.notice && <p role="status" className="warn">{s.notice}</p>}
            </section>
        </div>
    );
}
