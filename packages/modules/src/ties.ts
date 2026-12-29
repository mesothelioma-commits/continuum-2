// What the player's character has with the people they know (P10.2-3, UX09.04): what they are to each other, what was
// agreed or asked between them, standing go-aheads, things lent, and their own limits. Not a module: reads the state and
// what known.ts gathered, decides nothing.
//
// Left out on purpose: how much anyone trusts or wants anyone (numbers in the engine are its own), how others feel, what
// the story model gave as a reason, the note someone gave with an answer, and other people's limits, which the
// character knows only if they were told (that is on the person's page, as something they know). An answer, a changed
// term or a go-ahead taken back between them and someone else counts as said to them.
import { acquaintances, lastTalk, type Contact } from './contacts.ts';
import type { Named } from './pov.ts';
import { since, type Change, type Hand, type HeldThing, type Source } from './known.ts';
import { addMinutes, diffMinutes } from './when.ts';

export type Answer = 'pending' | 'yes' | 'no' | 'maybe' | 'withdrawn';
/** `revised`: the terms changed and not everyone has answered since; `recheck`: a yes has to be asked again. */
export type DealStatus = 'pending' | 'revised' | 'agreed' | 'recheck' | 'declined' | 'withdrawn' | 'done' | 'cancelled';
export type DealKnown = { id: string; name: string; by: Named; at: string; status: DealStatus; terms: string[]; answers: Array<{ who: Named; answer: Answer; at: string | null }>; mine: Answer; can: { answer: boolean; withdraw: boolean }; history: Change[] };
/** Being asked to come, or to move something: open until answered. `at` is when it would be, or is. */
export type MeetingKnown = {
    id: string; title: string; by: Named; with: Named[]; place: string | null; at: string; minutes: number; asked: string | null; mine: boolean;
    status: 'proposed' | 'agreed' | 'waiting' | 'declined' | 'unanswered' | 'off'; suggest: string | null; why: string; can: boolean; source: Source | null; answered: Source | null;
};
/** `mine`: the character gave it, and can take it back. */
export type GoAheadKnown = { id: string; what: string; mine: boolean; at: string; used: string | null; uses: number; source: Source | null };
export type TieKnown = Contact & {
    status: string[]; since: string | null; from: Source | null;
    /** The last time they were together, wrote or spoke by phone. */
    last: { at: string; how: 'together' | 'text' | 'call' } | null;
    firsts: Array<{ what: string; at: string | null; when: string; before: boolean; source: Source | null }>;
    /** How the character stands towards them, in the story's words. */
    summary: { text: string; source: Source | null } | null;
    deals: DealKnown[]; meetings: MeetingKnown[]; goAheads: GoAheadKnown[]; lent: Array<Named & { mine: boolean; until: string | null }>;
    /** The next thing agreed with them, and how much waits for the character's answer. */
    due: { title: string; at: string } | null; waiting: number;
};
export type TiesKnown = { people: TieKnown[]; limits: Array<{ id: string; text: string; firm: boolean; source: Source | null }>; likes: Array<{ id: string; what: string; stance: string }> };

type Deal = { id: string; name: string; by: string; parties: string[]; at: string; closed: string | null; terms: string[]; responses: Record<string, { answer: Answer; at: string | null }>; history: Array<{ what: string }> };
type Ask = { id: string; goal: string; who: string; to: string; kind: 'join' | 'move'; at: string; minutes: number; asked: string; status: 'open' | 'yes' | 'no' | 'lapsed' | 'dropped'; alt?: number; why?: string; suggest?: string };
type Way = { title: string; needs?: { place?: string; minutes?: number } };
type Goal = Way & { id: string; who: string; status: string; kind: string; at: string | null; agreed?: string[]; doing?: string; alternatives?: Way[] };
type Permit = { id: string; who: string; from: string; name: string; at: string; lastUsed: string | null; uses: number };
type Pair = { key: string; a: string; b: string; since: string | null; firsts: Array<{ what: string; at: string | null; when: string; before: boolean }> };

/** Asks shown once they are over, for each person. */
const OLD = 5;

export function tiesOf(h: Hand, things: readonly HeldThing[], loans: (id: string) => { to: Named; by: Named; until: string | null } | null): TiesKnown {
    const { e, trail } = h, { r, you } = e, now = e.now, out: TieKnown[] = [];
    const who = (id: string): Named => ({ id, name: e.actors.find(a => a.id === id)?.name ?? 'Someone who is gone' });
    const all = <T>(m: string, s: string, ...a: unknown[]): T[] => (r.has(m) ? r.select<T[]>(m, s, ...a) : []);
    const deals = all<Deal>('consent', 'deals').filter(d => d.parties.includes(you)).map((d): DealKnown & { parties: string[] } => {
        const base = r.select<string>('consent', 'status', d.id) as DealStatus, mine = d.responses[you]!.answer, over = !!d.closed;
        return {
            id: d.id, name: d.name, by: who(d.by), at: d.at, terms: [...d.terms], parties: d.parties, mine,
            status: base === 'pending' && /terms/.test(d.history.at(-1)?.what ?? '') ? 'revised' : base,
            answers: d.parties.map(p => ({ who: who(p), answer: d.responses[p]!.answer, at: d.responses[p]!.at })),
            // Once someone has said no or stepped out it is proposed again in the story, not brought back from a page.
            can: { answer: !over && base !== 'declined' && base !== 'withdrawn', withdraw: !over && base !== 'withdrawn' && (mine === 'yes' || mine === 'maybe') },
            history: [...trail.deals(d.id)],
        };
    });
    // The first version of goals knows neither asking nor agreeing.
    const asking = since(e.bundle, 'goal', 1, 1), asks = asking ? all<Ask>('goal', 'asks') : [], goals = new Map(asking ? all<Goal>('goal', 'goals').map(g => [g.id, g]) : []);
    const spot = (w: Way | undefined) => { const p = w?.needs?.place; return p && e.found(p) ? e.get(p)?.name ?? null : null; };
    const meetings: MeetingKnown[] = [];
    for (const g of goals.values()) {
        const there = [g.who, ...g.agreed ?? []];
        if (g.status !== 'open' || g.kind !== 'appointment' || !g.at || !there.includes(you) || there.length < 2) continue;
        const said = asks.filter(a => a.goal === g.id && a.status === 'yes' && (a.who === you || a.to === you)).at(-1);
        meetings.push({ id: g.id, title: g.doing || g.title, by: who(g.who), with: there.filter(x => x !== you).map(who), place: spot(g), at: g.at, minutes: g.needs?.minutes ?? 60, asked: said?.asked ?? null, mine: g.who === you, status: 'agreed', suggest: null, why: '', can: false, source: said ? trail.source(`ask:${said.id}`) : trail.source(`goal:${g.id}`), answered: said ? trail.source(`answer:${said.id}`) : null });
    }
    const agreed = new Set(meetings.map(m => m.id));
    for (const a of asks) {
        if (a.who !== you && a.to !== you) continue;
        const g = goals.get(a.goal), way = !g ? undefined : a.alt ? g.alternatives?.[a.alt - 1] : g;
        // What came of a yes is the appointment above; while it stands, the question that led to it is part of it.
        if (a.status === 'yes' && agreed.has(a.goal) && g?.at === a.at) continue;
        const mine = a.who === you, other = who(mine ? a.to : a.who);
        meetings.push({ id: a.id, title: way?.title ?? 'Something that is over', by: who(a.who), with: [other], place: spot(way), at: a.at, minutes: a.minutes, asked: a.asked, mine, status: ({ open: 'proposed', yes: g?.status === 'open' && a.at > (now ?? '') ? 'waiting' : 'off', no: 'declined', lapsed: 'unanswered', dropped: 'off' } as const)[a.status], suggest: a.suggest ?? null, why: a.why ?? '', can: a.status === 'open' && !mine, source: trail.source(`ask:${a.id}`), answered: trail.source(`answer:${a.id}`) });
    }
    const permits = all<Permit>('consent', 'permits'), talk = lastTalk(h);
    for (const c of acquaintances(h).values()) {
        const id = c.id, pair = id && r.has('relation') ? r.select<Pair | null>('relation', 'pair', you, id) : null, sum = id && r.has('relation') ? r.select<{ summary: string } | null>('relation', 'tie', you, id)?.summary ?? '' : '';
        const theirs = meetings.filter(m => id && m.with.some(w => w.id === id)), open = theirs.filter(m => m.status === 'agreed' || m.status === 'proposed' || m.status === 'waiting').sort((a, b) => a.at.localeCompare(b.at)), over = theirs.filter(m => !open.includes(m)).sort((a, b) => b.at.localeCompare(a.at)).slice(0, OLD);
        const met = id ? trail.met.get(id) : undefined, said = talk.get(c.key), last = c.here && now ? { at: now, how: 'together' as const } : met && (!said || met >= said.at) ? { at: met, how: 'together' as const } : said ?? null;
        const mine = deals.filter(d => id && d.parties.includes(id)).map(({ parties: _p, ...d }) => d).reverse(), due = open.find(m => m.status === 'agreed' && now && diffMinutes(addMinutes(m.at, m.minutes), now) < 0);
        out.push({
            ...c, status: id && r.has('relation') ? [...r.select<string[]>('relation', 'statuses', you, id)] : [], since: pair?.since ?? null, from: pair ? trail.source(`pair:${pair.key}`) : null, last,
            firsts: (pair?.firsts ?? []).map(f => ({ what: f.what, at: f.at, when: f.when, before: f.before, source: trail.source(`first:${pair!.key}:${f.what}`) })),
            summary: sum ? { text: sum, source: trail.source(`tie:${id}`) } : null, deals: mine, meetings: [...open, ...over],
            goAheads: permits.filter(x => id && ((x.who === you && x.from === id) || (x.from === you && x.who === id))).map(x => ({ id: x.id, what: x.name, mine: x.from === you, at: x.at, used: x.lastUsed, uses: x.uses, source: trail.source(`permit:${x.id}`) })),
            lent: things.flatMap(t => { const l = loans(t.id); return l && id && (l.to.id === id || l.by.id === id) ? [{ id: t.id, name: t.name, mine: l.by.id === you, until: l.until }] : []; }),
            due: due ? { title: due.title, at: due.at } : null, waiting: open.filter(m => m.can).length + mine.filter(d => d.can.answer && d.mine === 'pending').length,
        });
    }
    return {
        people: out.sort((a, b) => (b.here ? 1 : 0) - (a.here ? 1 : 0) || (b.last?.at ?? '').localeCompare(a.last?.at ?? '') || a.name.localeCompare(b.name)),
        limits: all<{ id: string; who: string; name: string; firm: boolean }>('consent', 'limits').filter(l => l.who === you).map(l => ({ id: l.id, text: l.name, firm: l.firm, source: trail.source(`limit:${l.id}`) })),
        likes: all<{ id: string; what: string; stance: string }>('consent', 'stances', you).map(s => ({ id: s.id, what: s.what, stance: s.stance })),
    };
}
