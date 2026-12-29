// The journal of the player's character (P10.2-4, UX09.05): what they lived through, what they know, what is coming, and
// their goals. Not a module: reads the state and what known.ts, ties.ts and pages.ts gathered, decides nothing.
//
// The story's own memories, its summaries and what the campaign set in motion are the narrator's and are not here. A
// thread or a plan is here only when a reply said it in so many words; other people's goals never are.
import { bodyOwner, zoneOf } from './sight.ts';
import { LEARNED, since, type Hand, type HeldThing, type Moment, type Source } from './known.ts';
import { ON_THE_WAY } from './travel.ts';
import { troubles } from './world.ts';
import type { Named } from './pov.ts';
import type { TiesKnown } from './ties.ts';
import type { BankKnown, PagesKnown } from './pages.ts';

export type Lived = Omit<Moment, 'who' | 'thing' | 'place' | 'kind'> & { kind: Moment['kind'] | 'know' | 'think' | 'remember'; who: Named[]; thing: Named | null; place: Named | null; how: string | null; private: boolean };
export type GoalKnown = { id: string; title: string; motive: string; status: 'open' | 'paused' | 'done' | 'dropped'; deadline: string | null; place: string | null; with: Named[]; history: Array<{ at: string; text: string }>; source: Source | null };
export type ThreadKnown = { id: string; title: string; detail: string; status: 'open' | 'done' | 'dropped'; at: string; source: Source | null };
/** `open`: where it can be dealt with. `state`: `waiting` for the character's answer, `late` when its time has passed. */
export type Coming = { id: string; kind: 'plan' | 'meeting' | 'goal' | 'request' | 'sponsor' | 'post' | 'bill' | 'debt' | 'loan'; title: string; at: string; state: 'set' | 'waiting' | 'late'; who: Named[]; place: string | null; open: { panel: 'relations' | 'phone' | 'inventory'; id: string } | null; source: Source | null; /** What stands in the way of it, as far as they know. */ notes: string[] };
export type JournalKnown = { coming: Coming[]; goals: GoalKnown[]; threads: ThreadKnown[]; canPause: boolean; canSet: boolean };

type Goal = { id: string; who: string; title: string; motive?: string; status: 'open' | 'done' | 'abandoned'; kind: string; at: string | null; agreed?: string[]; deadline?: string | null; needs?: { place?: string; with?: string[] }; history: Array<{ at: string; from: string; to: string; why: string }> };
type Thread = { id: string; title: string; detail: string; status: 'open' | 'done' | 'dropped'; at: string };
type Plan = { id: string; name: string; at: string; status: string };
type Seen = { id: string; text: string; how: string | null; from: string | null; at: string };
const SAID: Readonly<Record<string, string>> = { postponed: 'Put off', done: 'Done', abandoned: 'Let go' };

export function journalOf(h: Hand, x: { ties: TiesKnown; pages: PagesKnown | null; bank: BankKnown | null; things: readonly HeldThing[] }): JournalKnown {
    const { e, trail } = h, { r, you } = e, now = e.now ?? '', who = (id: string): Named => ({ id, name: e.actors.find(a => a.id === id)?.name ?? 'Someone who is gone' });
    const spot = (id: string | undefined) => (id && e.found(id) ? e.get(id)?.name ?? null : null);
    const mine = r.has('goal') ? r.select<Goal[]>('goal', 'goals').filter(g => g.who === you) : [], meet = new Set(x.ties.people.flatMap(p => p.meetings.map(m => m.id)));
    const goals = mine.filter(g => !meet.has(g.id)).map((g): GoalKnown => ({
        id: g.id, title: g.title, motive: g.motive ?? '', status: g.status === 'done' ? 'done' : g.status === 'abandoned' ? 'dropped' : g.history.at(-1)?.to === 'postponed' ? 'paused' : 'open', deadline: g.deadline ?? null,
        place: spot(g.needs?.place), with: (g.needs?.with ?? []).map(who), history: g.history.map(s => ({ at: s.at, text: `${SAID[s.to] ?? 'Taken up again'}${s.why ? `: ${s.why}` : ''}` })), source: trail.source(`goal:${g.id}`),
    })).reverse();
    const threads = (r.has('story') ? r.select<Thread[]>('story', 'threads') : []).filter(t => trail.told.has(t.id)).map((t): ThreadKnown => ({ id: t.id, title: t.title, detail: t.detail, status: t.status, at: t.at, source: trail.source(`thread:${t.id}`) })).reverse();
    const coming: Coming[] = [], add = (c: Omit<Coming, 'state' | 'who' | 'place' | 'open' | 'source' | 'notes'> & Partial<Coming>) => coming.push({ state: now && c.at < now ? 'late' : 'set', who: [], place: null, open: null, source: null, notes: [], ...c });
    if (r.has('schedule')) for (const p of r.select<Plan[]>('schedule', 'all')) if (trail.told.has(p.id) && (p.status === 'pending' || p.status === 'due')) add({ id: p.id, kind: 'plan', title: p.name, at: p.at, source: trail.source(`plan:${p.id}`) });
    const once = new Set<string>();
    for (const p of x.ties.people) for (const m of p.meetings) {
        if (once.has(m.id) || !['agreed', 'proposed', 'waiting'].includes(m.status)) continue;
        once.add(m.id); add({ id: m.id, kind: 'meeting', title: m.title, at: m.at, who: m.with, place: m.place, open: { panel: 'relations', id: p.key }, source: m.source, ...(m.can ? { state: 'waiting' as const } : {}) });
    }
    for (const g of goals) if (g.status === 'open' && g.deadline) add({ id: g.id, kind: 'goal', title: g.title, at: g.deadline, who: g.with, place: g.place, source: g.source });
    for (const p of x.pages?.pages ?? []) {
        const open = { panel: 'phone' as const, id: `@page:${p.id}` };
        for (const a of p.asks) if (a.status === 'accepted' && a.due) add({ id: a.id, kind: 'request', title: `${a.kind} for ${a.user}`, at: a.due, open });
        for (const d of p.sponsors) if (d.status === 'accepted' && d.due) add({ id: d.id, kind: 'sponsor', title: `${d.name}: ${d.deliver}`, at: d.due, open });
        for (const d of p.dated) add({ id: d.id, kind: 'post', title: `“${d.title}” goes up on ${p.name}`, at: d.at, open, source: d.source });
    }
    for (const b of x.bank?.bills ?? []) if (b.next) add({ id: b.id, kind: 'bill', title: b.name, at: b.next, open: { panel: 'phone', id: '@bank' } });
    for (const b of x.bank?.owed ?? []) if (b.due) add({ id: b.id, kind: 'debt', title: `Owed: ${b.name}`, at: b.due, open: { panel: 'phone', id: '@bank' } });
    for (const t of x.things) if (t.lent?.until) add({ id: t.id, kind: 'loan', title: t.lent.by.id === you ? `${t.name}, back from ${t.lent.to.name}` : `${t.name}, back to ${t.lent.by.name}`, at: t.lent.until, who: [t.lent.by.id === you ? t.lent.to : t.lent.by], open: { panel: 'inventory', id: t.id } });
    for (const c of coming) c.notes = troubles(h, c).map(t => t.text);
    return { coming: coming.sort((a, b) => a.at.localeCompare(b.at) || a.title.localeCompare(b.title)), goals, threads, canPause: since(e.bundle, 'goal', 1, 2), canSet: r.has('goal') };
}

/** What they lived through and what they have in mind now, oldest first. What they learned of a body is `private`. */
export function livedOf(h: Hand): Lived[] {
    const { e, trail } = h, { r, you } = e, name = (m: 'actor' | 'item' | 'place', id: string | null): Named | null => { const x = id && r.has(m) ? r.select<(Named & { sort?: string }) | null>(m, 'get', id) : null, n = m === 'place' && x?.sort === ON_THE_WAY ? null : x?.name; return n ? { id: id!, name: n } : null; };
    const fact = (id: string) => (r.has('knowledge') ? r.select<{ name: string; about?: string; tags: string[]; zone?: 'chest' } | null>('knowledge', 'fact', id) : null);
    // Such a detail holds only for a while: an entry that came and went would say how someone's body is right now.
    const passing = (id: string) => { const f = fact(id), owner = f && bodyOwner(r, f); return !!owner && owner !== you && /\b(erect|flaccid)/i.test(f.name); };
    const out: Lived[] = [];
    for (const m of trail.moments) {
        const of = m.id.split(':fact:')[1];
        // A text on its way has not come yet.
        if ((of && (!fact(of) || passing(of))) || (e.now && m.at && m.at > e.now)) continue;
        out.push({ ...m, who: m.who.flatMap(id => name('actor', id) ?? []), thing: name('item', m.thing), place: name('place', m.place), how: null, private: !!of && !!zoneOf(fact(of)!) });
    }
    if (since(e.bundle, 'knowledge', 1, 1) && e.now) {
        const mind = r.select<{ knows: Seen[]; believes: Seen[]; remembers: Seen[] }>('knowledge', 'viewOf', you, r.has('scene') ? r.select<string | null>('scene', 'place') : null, e.now);
        for (const [kind, all] of [['know', mind.knows], ['think', mind.believes], ['remember', mind.remembers]] as const) for (const s of all) {
            const f = kind === 'know' ? fact(s.id) : null;
            if (f && passing(s.id)) continue;
            const from = s.from ? name('actor', s.from) : null, about = f?.about ? name('actor', f.about) : null, words = ` ${s.text.toLowerCase()} `;
            const who = [about, from, ...e.actors.filter(a => a.id !== you && words.includes(a.name.toLowerCase()))].filter((a): a is Named => !!a && a.id !== you);
            out.push({ id: `${kind}:${s.id}`, at: s.at, kind, text: s.text, how: `${LEARNED[s.how ?? ''] ?? (kind === 'know' ? 'You know it' : '')}${from ? `${s.how === 'told' || !s.how ? ' by' : ', from'} ${from.name}` : ''}`.trim() || null, who: [...new Map(who.map(a => [a.id, { id: a.id, name: a.name }])).values()], thing: null, place: null, private: !!f && !!zoneOf(f), source: trail.source(`${kind === 'know' ? 'fact' : 'belief'}:${s.id}`) ?? { line: null, story: false, time: false, at: s.at } });
        }
    }
    return out;
}
