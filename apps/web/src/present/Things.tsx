// The things here (P10.1-5): a list, a picture when the story has one, and one thing's own page. All three open the same
// record from the server, and what can be done with it is decided there and shown here once.
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { ThingView } from '@cn2/contracts';
import type { StoryClient, StoryState } from '../protocol/story.ts';
import { readThing } from '../protocol/api.ts';
import { useLoaded } from './loaded.ts';
import { ThingFix, Undo } from './Correct.tsx';
import { Trail, whenOf } from './Source.tsx';
import { Guard, Picture } from './Picture.tsx';
import { packStore, shotFor } from './packs.ts';
import { SAFE } from '../shell/safe.ts';

const HOW = { carried: 'held by', worn: 'worn by', in: 'in', on: 'on', place: 'in' } as const;

export function Things({ s, client, account, inspect }: { s: StoryState; client: StoryClient; account: string; inspect: (id: string) => void }) {
    const story = s.story!.id, store = useMemo(() => packStore(account, story), [account, story]);
    const [look, setLook] = useState(() => store.read(SAFE)), again = () => setLook(store.read(SAFE));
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
            {SAFE && look.left && <div className="spare" role="status"><p>This story has a picture view. A safe start leaves it out.</p>
                {look.before && <button type="button" onClick={() => { store.back(); again(); }}>Use the version before</button>}
                <button type="button" onClick={() => { store.remove(); again(); }}>Remove it</button></div>}
            {look.bundle && <div className="row" role="group" aria-label="How to show them">{([['List', false], ['Picture', true]] as const).map(([n, on]) => <button key={n} type="button" aria-pressed={look.shown === on} onClick={() => { store.show(on); again(); }}>{n}</button>)}</div>}
            {picture && <Guard key={look.bundle!.pack.version} failed={() => { store.stop('It stopped working.'); again(); }}><Picture shot={shotFor(look.bundle!, new Set(names.keys()))} names={names} choose={inspect} /></Guard>}
            {items.length ? <ul>{items.map(i => <li key={i.id}><button type="button" className="thing" data-thing={i.id} onClick={() => inspect(i.id)}><strong>{i.name}</strong><span className="muted"> {has(i)}</span></button></li>)}</ul>
                : <p className="muted">{s.scene!.light === 'dark' ? 'It is too dark to see.' : 'Nothing that the story has mentioned.'}</p>}
        </section>
    );
}

/** "in the bag, in the locker, in Kitchen"; what the character has on them says so. */
export const pathOf = (where: ThingView['where'], you?: string) => where.map(w => (w.id === you ? (w.how === 'worn' ? 'worn by you' : 'on you') : w.how === 'in' || w.how === 'on' ? `${w.how} the ${w.name}` : `${HOW[w.how]} ${w.name}`)).join(', ');
const DO = { take: 'Take it', drop: 'Put it down here', give: 'Hand it', wear: 'Put it on', remove: 'Take it off', stow: 'Put it in', lend: 'Lend it', return: 'Give it back' } as const;
const word = (a: ThingView['actions'][number]) => `${DO[a.act]}${a.to ? ` ${a.act === 'stow' ? 'the' : 'to'} ${a.to.name}` : ''}`;
export function Thing({ s, client, id, blocked, back, to, source, inspect, ask, notice }: {
    s: StoryState; client: StoryClient; id: string; blocked: boolean; back: () => void; /** Where Back leads, in words. */ to: string; source: (line: string) => void; inspect: (id: string) => void;
    /** Puts words in the player's box. */
    ask: (words: string) => void; notice: boolean;
}) {
    const head = useRef<HTMLHeadingElement>(null), there = s.world.entities.some(e => e.id === id && e.kind === 'item');
    const got = useLoaded<ThingView>(s, client, `thing ${id}`, () => readThing(s.story!.id, id));
    useLayoutEffect(() => { head.current?.focus(); }, [id]);
    // The page's own view says first when a thing can no longer be seen; what was seen of it does not stay while the server is asked.
    const t = got !== null && typeof got === 'object' && got.away !== there ? got : null, gone = got === 'gone';
    const holder = t && !t.away && t.where[0]?.how === 'carried' ? s.scene?.people.find(p => p.id === t.where[0]!.id) : undefined, mine = !!t?.owner && t.owner.id === s.scene?.you.id;
    return (
        <div className="here">
            <button type="button" className="quiet" onClick={back}>Back{to && ` to ${to}`}</button>
            <section aria-labelledby="thing">
                <h3 id="thing" ref={head} tabIndex={-1}>{t ? t.name : gone ? 'Not here any more' : 'One moment'}</h3>
                {gone && <p>It cannot be seen from here now.</p>}
                {got === 'failed' && <p>It could not be loaded. <button type="button" onClick={client.reload}>Try again</button></p>}
                {t && <>
                    {[t.detail, t.condition].filter(Boolean).map((x, i) => <p key={i}>{x}</p>)}
                    <dl>
                        {(t.where.length > 0 || t.away) && <><dt>{t.away ? 'Last known' : 'Where'}</dt><dd data-testid="thing-where">{pathOf(t.where) || 'You do not know'}</dd></>}
                        {!(t.away && !t.owner) && <><dt>Belongs to</dt><dd data-testid="thing-owner">{t.owner?.name ?? 'Nobody you can tell'}</dd></>}
                        {t.lent && <><dt>Lent</dt><dd data-testid="thing-lent">to {t.lent.to.name} by {t.lent.by.name}{t.lent.until && `, until ${whenOf(t.lent.until)}`}</dd></>}
                        {(t.count !== 1 || t.unit) && <><dt>How many</dt><dd>{[t.count, t.unit].filter(Boolean).join(' ')}</dd></>}
                        {t.under.length > 0 && <><dt>Under</dt><dd>{t.under.map(x => x.name).join(', ')}</dd></>}
                    </dl>
                    {t.holds.length > 0 && <section aria-labelledby="holds"><h4 id="holds">In it or on it</h4><ul>{t.holds.map(x => <li key={x.id}><button type="button" className="thing" data-thing={x.id} onClick={() => inspect(x.id)}><strong>{x.name}</strong></button></li>)}</ul></section>}
                    <div className="row">
                        {t.actions.filter(a => a.ok).map(a => <button key={a.act + (a.to?.id ?? '')} type="button" disabled={blocked} onClick={() => void client.world({ op: 'act', thing: id, act: a.act, to: a.to?.id ?? null })}>{word(a)}</button>)}
                        {holder && <button type="button" onClick={() => ask(`I ask ${holder.name} for ${mine ? 'my' : 'the'} ${t.name}${mine ? ' back' : ''}.`)}>Ask {holder.name} for it</button>}
                        {t.source?.line && <button type="button" className="quiet" onClick={() => source(t.source!.line!)}>Show it in the story</button>}
                    </div>
                    {[...new Set(t.actions.filter(a => !a.ok).map(a => a.why))].map(why => <p key={why} className="muted" data-testid="why-not">{why}</p>)}
                    {holder && <p className="muted small">Asking writes it in your box. Nothing changes hands until the story says so.</p>}
                    {!t.source && <p className="muted small">No source recorded for where it is.</p>}
                    {t.source && !t.source.line && <p className="muted small">{t.source.time ? 'It moved with the passing of time.' : t.source.story ? 'The line that said where it is has been taken out.' : 'Where it is was set by hand, not by a line of the story.'}</p>}
                    {t.history.length > 0 && <details><summary>Where it has been</summary><Trail changes={t.history} show={source} /></details>}
                    {s.story?.role === 'owner' && <ThingFix {...{ s, client, blocked, t }} />}
                </>}
                <Undo {...{ s, client, blocked }} />
                {notice && s.notice && <p role="status" className="warn">{s.notice}</p>}
            </section>
        </div>
    );
}
