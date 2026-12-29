// Inventory (P10.2-2, UX09.02): what the character has on them, what is near, and what is theirs elsewhere, found by name
// or by what it is in. Which view was open is kept for each branch on this device.
import { useState } from 'react';
import type { HeldThing, ThingList } from '@cn2/contracts';
import type { StoryClient, StoryState } from '../protocol/story.ts';
import { readThings } from '../protocol/api.ts';
import { useLoaded } from './loaded.ts';
import { pathOf } from './Things.tsx';

const GROUPS = [['worn', 'Worn'], ['carried', 'Carried'], ['near', 'Nearby'], ['away', 'Stored']] as const;
export const VIEWS = ['all', ...GROUPS.map(g => g[0]), 'lent'] as const;
export type InventoryView = (typeof VIEWS)[number];
const NAME: Record<InventoryView, string> = { all: 'All', worn: 'Worn', carried: 'Carried', near: 'Nearby', away: 'Stored', lent: 'Lent' };
const EMPTY: Record<InventoryView, string> = {
    all: 'The story has not mentioned anything yet.', worn: 'The story has not said what you wear.', carried: 'You carry nothing that the story has mentioned.', near: 'Nothing here that the story has mentioned.',
    away: 'Nothing of yours is put away or elsewhere.', lent: 'You have lent nothing and borrowed nothing.',
};
/** Fits a search when every word is in its name, or in the name of what it is in. */
export const matches = (t: Pick<HeldThing, 'name' | 'sort' | 'where'>, q: string) => { const hay = [t.name, t.sort, ...t.where.map(w => w.name)].join(' ').toLowerCase(); return q.toLowerCase().split(/\s+/).every(w => hay.includes(w)); };
export const shown = (all: readonly HeldThing[], view: InventoryView, q: string) => all.filter(t => (view === 'all' || (view === 'lent' ? !!t.lent : t.group === view)) && matches(t, q));

export function Inventory({ s, client, account, inspect }: { s: StoryState; client: StoryClient; account: string; inspect: (id: string) => void }) {
    const key = `cn2.10:things:${JSON.stringify([account, s.story!.id, s.branch])}`, you = s.scene!.you;
    const [view, setView] = useState<InventoryView>(() => { try { const v = localStorage.getItem(key) as InventoryView; return VIEWS.includes(v) ? v : 'all'; } catch { return 'all'; } }), [q, setQ] = useState('');
    const got = useLoaded<ThingList>(s, client, 'things', () => readThings(s.story!.id));
    if (got === 'failed' || got === 'gone') return <p>Your things could not be loaded. <button type="button" onClick={client.reload}>Try again</button></p>;
    const all = got?.things ?? [], list = shown(all, view, q);
    const choose = (v: InventoryView) => { setView(v); try { localStorage.setItem(key, v); } catch { /* it still applies until the page is closed */ } };
    const row = (t: HeldThing) => {
        const path = pathOf(t.group === 'worn' || (t.group === 'carried' && t.where.length === 1) ? [] : t.where, you.id);
        return (
            <li key={t.id}><button type="button" className="thing" data-thing={t.id} onClick={() => inspect(t.id)}>
                <strong>{t.name}</strong>{(t.count !== 1 || t.unit) && <span> {[t.count, t.unit].filter(Boolean).join(' ')}</span>}
                <span className="muted small under">{[t.condition, t.covered && 'covered', path || (t.group === 'away' && 'you do not know where'), t.owner && t.owner.id !== you.id && `belongs to ${t.owner.name}`, t.owner?.id === you.id && t.group === 'near' && 'yours', t.lent && (t.lent.to.id === you.id ? `lent by ${t.lent.by.name}` : `lent to ${t.lent.to.name}`)].filter(Boolean).join(' · ')}</span>
            </button></li>
        );
    };
    const areas = (ts: HeldThing[]) => [...new Set(ts.map(t => t.area))].map(a => <div key={a}><h4>{a}</h4><ul>{ts.filter(t => t.area === a).map(row)}</ul></div>);
    return (
        <div className="here things">
            <label className="field find">Find<input type="search" value={q} onChange={e => setQ(e.target.value)} placeholder="A thing, or what it is in" /></label>
            <div className="row" role="group" aria-label="Which things">{VIEWS.map(v => <button key={v} type="button" aria-pressed={view === v} onClick={() => choose(v)}>{NAME[v]}</button>)}</div>
            <p className="sr-only" role="status">{got ? `${list.length} ${list.length === 1 ? 'thing' : 'things'}` : 'One moment'}</p>
            {!got && <p className="muted">One moment</p>}
            {got && !list.length && <p className="muted">{q.trim() ? `Nothing you know of fits “${q.trim()}”.` : EMPTY[view]}</p>}
            {GROUPS.map(([g, name]) => { const ts = list.filter(t => t.group === g); return ts.length > 0 && <section key={g} aria-labelledby={`g-${g}`}><h3 id={`g-${g}`}>{name}</h3>{g === 'worn' ? areas(ts) : <ul>{ts.map(row)}</ul>}</section>; })}
        </div>
    );
}
