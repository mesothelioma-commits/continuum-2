// Planning (helpers, not a module; P09.2, docs/CHARACTER-AUTONOMY.md): what someone could do about a goal in a stretch of time,
// when they are taken, when they are free, and where people's goals get in each other's way. Pure questions about the
// story through the modules' selectors; the goal module acts on the answers. `options` follows Continuum Next 0.99.160
// (src/state/goals.js planOptions) exactly; `could` is what the engine decides by, and asks more: things to
// fetch, what someone must know, closures, their usual hours, sleep, and money as it stood at that moment, so that one long
// move of the clock decides the same as many short ones. Someone's own calendar is all they plan by: they do not
// know another person's, which is why they ask.
import type { Reader } from '@cn2/core';
import { addMinutes, diffMinutes, fromMs, toMs } from './when.ts';

export type Needs = { cents?: number; minutes?: number; place?: string; items?: string[]; with?: string[]; buys?: string[]; visible?: string[]; private?: true; takes?: string[]; knows?: string[] };
export type PlanGoal = {
    id: string; who: string; title: string; kind: string; priority: number; status: string; at: string | null; needs?: Needs; alternatives?: Array<{ title: string; needs: Needs }>;
    auto?: boolean; deadline?: string | null; agreed?: string[]; since?: string; doing?: string; lastWhy?: string;
};
export type Away = { id: string; who: string; from: string; to: string; what: string; with: string[] };
export type Ask = { id: string; goal: string; who: string; to: string; kind: 'join' | 'move'; at: string; minutes: number; asked: string; status: 'open' | 'yes' | 'no' | 'lapsed' | 'dropped'; alt?: number };
export type PlanState = { goals: Record<string, PlanGoal>; away: Away[]; asks?: Record<string, Ask> };
export type Span = { from: string; to: string; why: string };

const after = (a: string, b: string) => toMs(b) > toMs(a);
export const overlap = (a0: string, a1: string, b0: string, b1: string) => after(b0, a1) && after(a0, b1);
export const clockText = (t: string) => { const h = +t.slice(11, 13), m = t.slice(14, 16); return `${h % 12 || 12}:${m} ${h < 12 ? 'AM' : 'PM'}`; };
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
export const dayText = (t: string) => `${DAYS[new Date(toMs(t)).getUTCDay()]} ${clockText(t)}`;
const state = (r: Reader) => r.select<PlanState>('goal', 'state');
const player = (r: Reader) => r.select<string | null>('scene', 'player');
const nameOf = (r: Reader, id: string) => r.select<{ name: string } | null>('actor', 'get', id)?.name ?? id;
export const firstName = (r: Reader, id: string) => nameOf(r, id).split(' ')[0]!;
export const minutesOf = (g: { needs?: { minutes?: number | undefined } | undefined }) => g.needs?.minutes ?? 60;
/** Everyone an appointment holds: whose it is, and who agreed to come. */
export const parties = (g: PlanGoal) => [g.who, ...(g.agreed ?? [])];
const appointment = (g: PlanGoal) => g.status === 'open' && g.kind === 'appointment' && !!g.at;

/** What someone has promised or done between two times: appointments (their own, and those they agreed to) and time away. */
export function commitments(r: Reader, who: string, from: string, to: string, except: string | null = null): Span[] {
    const s = state(r), out: Span[] = [];
    for (const e of s.away) if ((e.who === who || (s.asks && e.with.includes(who))) && e.id !== except && overlap(e.from, e.to, from, to)) out.push({ from: e.from, to: e.to, why: `already ${e.what} (${clockText(e.from)}-${clockText(e.to)})` });
    for (const g of Object.values(s.goals)) {
        if (!appointment(g) || g.id === except || !parties(g).includes(who)) continue;
        const end = addMinutes(g.at!, minutesOf(g));
        if (overlap(g.at!, end, from, to)) out.push({ from: g.at!, to: end, why: `has ${g.title} at ${clockText(g.at!)}` });
    }
    return out;
}
/** Their usual week and sleep between two times: a habit with days and hours, a resident's routine away from home, and the night. */
function usual(r: Reader, who: string, from: string, to: string): Span[] {
    const out: Span[] = [], habits = r.has('habit') ? r.select<Array<{ who: string; what: string; days?: number[]; hours?: { from: number; to: number } }>>('habit', 'all').filter(h => h.who === who && h.days?.length && h.hours) : [];
    const kept = r.has('tier') && r.has('resident') ? r.select<string>('tier', 'subject', who) : null;
    const res = kept ? r.select<{ home: string | null; routine: Array<{ days: number[]; from: string; to: string; place: string | null; doing: string }> } | null>('resident', 'get', kept) : null;
    const put = (a: number, b: number, why: string) => { const x = fromMs(a), y = fromMs(b); if (overlap(x, y, from, to)) out.push({ from: x, to: y, why }); };
    const HOUR = 3_600_000, hm = (t: string) => (+t.slice(0, 2) + +t.slice(3) / 60) * HOUR;
    for (let day = toMs(`${from.slice(0, 10)}T00:00:00`) - 24 * HOUR; day < toMs(to); day += 24 * HOUR) {
        const w = new Date(day).getUTCDay();
        put(day + 23 * HOUR, day + 31 * HOUR, 'asleep then');
        for (const h of habits) if (h.days!.includes(w || 7)) put(day + h.hours!.from * HOUR, day + (h.hours!.to > h.hours!.from ? h.hours!.to : h.hours!.to + 24) * HOUR, `usually ${h.what} then`);
        for (const x of res?.routine ?? []) if (x.place && x.place !== res!.home && x.days.includes(w)) put(day + hm(x.from), day + hm(x.to) + (x.to > x.from ? 0 : 24 * HOUR), `usually ${x.doing || 'out'} then`);
    }
    return out;
}
/** Minutes to get from one place to another: same building 0, same city 30, else 120 (no map needed). */
export function travelMinutes(r: Reader, a: string | null, b: string | null | undefined): number {
    if (!a || !b || a === b) return 0;
    const ca = r.select<string[]>('place', 'up', a), cb = r.select<string[]>('place', 'up', b), shared = ca.find(x => cb.includes(x));
    if (!shared) return 120;
    return ['apartment', 'house', 'home', 'building', 'room', 'floor'].includes(r.select<{ sort?: string } | null>('place', 'get', shared)?.sort ?? '') ? 0 : 30;
}

type Account = { id: string; owner: string | null; cents: number };
/** The accounts someone owns, with what was in them at `at` (now, if not given): what came in or went out later is taken back out. */
function accounts(r: Reader, who: string, at?: string): Account[] {
    if (!r.has('money')) return [];
    const own = r.select<Account[]>('money', 'accounts').filter(a => a.owner === who);
    if (!at || !own.length) return own;
    const later = r.select<Array<{ at: string; account: string; cents: number }>>('money', 'ledger').filter(e => e.at > at);
    return own.map(a => ({ ...a, cents: a.cents - later.filter(e => e.account === a.id).reduce((n, e) => n + e.cents, 0) }));
}
export const fundsOf = (r: Reader, who: string, at?: string) => accounts(r, who, at).reduce((n, a) => n + Math.max(0, a.cents), 0);
/** The one account that can pay it all after what was `spent` since, the fullest first, then the one opened first. */
export const payFrom = (r: Reader, who: string, cents: number, at?: string, spent: Readonly<Record<string, number>> = {}) => accounts(r, who, at).map(a => ({ ...a, cents: a.cents - (spent[a.id] ?? 0) })).filter(a => a.cents >= cents).sort((a, b) => b.cents - a.cents)[0] ?? null;

type Thing = { id: string; name: string; owner: string | null; holder: { kind: string; id: string } | null };
const things = (r: Reader, ref: string) => (r.has('item') ? r.select<Thing[]>('item', 'all').filter(i => i.id === ref || i.name.toLowerCase() === ref.trim().toLowerCase()) : []);
const outer = (r: Reader, id: string) => r.select<{ outer: { kind: string; id: string } | null }>('item', 'chain', id).outer;
/** The thing someone means to fetch, if they can get at it there: lying in that place (or in something there), and theirs, nobody's, or of someone who is coming. */
function fetchable(r: Reader, who: string, ref: string, place: string | undefined, coming: readonly string[]): string | null {
    for (const i of things(r, ref)) {
        const h = outer(r, i.id);
        if (h?.kind === 'place' && (!place || r.select<boolean>('place', 'within', h.id, place)) && (!i.owner || i.owner === who || coming.includes(i.owner))) return i.id;
    }
    return null;
}
const has = (r: Reader, who: string, ref: string) => things(r, ref).some(i => i.holder?.id === who || i.owner === who);
const openThen = (r: Reader, place: string, t: string) => !r.has('hours') || r.select<{ open: boolean | null } | null>('hours', 'status', place, t)?.open !== false;

export type Option = { title: string; feasible: boolean; reasons: string[]; ask: string[]; from: string; to: string; cents: number; place: string | null; buys: string[]; visible: string[]; private: boolean };
const waysOf = (g: PlanGoal) => [{ title: g.title, needs: g.needs ?? {} }, ...(g.alternatives ?? [])];

/** The options for a goal in a window, the goal itself and then each alternative: why not, and whose yes it takes (as the legacy planner). */
export function options(r: Reader, goalId: string, from: string, to: string): Option[] {
    const g = state(r).goals[goalId]!, who = g.who, me = player(r);
    return waysOf(g).map(({ title, needs: n }) => {
        const reasons: string[] = [], ask: string[] = [], fixed = g.kind === 'appointment' && g.at;
        let start = fixed || addMinutes(from, travelMinutes(r, r.select('place', 'placeOf', who), n.place)), end = addMinutes(start, n.minutes ?? 60);
        for (let k = 0; k < 12 && !fixed; k++) {
            const last = commitments(r, who, start, end, g.id).map(x => x.to).sort().at(-1);
            if (!last) break;
            start = last; end = addMinutes(start, n.minutes ?? 60);
        }
        if (after(to, end)) reasons.push('not enough time in this window');
        if (who === me) reasons.push('the player\'s character decides for themselves');
        reasons.push(...commitments(r, who, start, end, g.id).map(x => x.why));
        const funds = n.cents ? fundsOf(r, who) : 0;
        if (n.cents && funds < n.cents) reasons.push(`not enough money (${(n.cents / 100).toFixed(2)} needed, ${(funds / 100).toFixed(2)} in their accounts)`);
        for (const it of n.items ?? []) if (!has(r, who, it)) reasons.push(`does not have ${it}`);
        if (n.place && !openThen(r, n.place, start)) reasons.push(`${r.select<{ name: string }>('place', 'get', n.place).name} is closed then`);
        for (const p of n.with ?? []) if (p === me) reasons.push('needs the player\'s character, who decides for themselves'); else ask.push(p);
        return { title, feasible: !reasons.length, reasons, ask, from: start, to: end, cents: n.cents ?? 0, place: n.place ?? null, buys: n.buys ?? [], visible: n.visible ?? [], private: !!n.private };
    });
}

/** Why someone cannot do this whatever the hour, as things stood at `at`: money, things, what they know. */
export function lacks(r: Reader, who: string, n: Needs, at: string, coming: readonly string[] = [], spent: Readonly<Record<string, number>> = {}, gone: ReadonlySet<string> = new Set()): string | null {
    if (n.place && !r.select<boolean>('place', 'exists', n.place)) return 'the place is no longer there';
    if (n.cents) { const a = accounts(r, who, at).filter(x => x.cents - (spent[x.id] ?? 0) >= n.cents!); if (!a.length) return `not enough money (${(n.cents / 100).toFixed(2)} needed)`; }
    for (const it of n.items ?? []) if (!has(r, who, it)) return `does not have ${it}`;
    for (const it of n.takes ?? []) { const id = fetchable(r, who, it, n.place, coming); if (!id || gone.has(id)) return `cannot get at ${it}`; }
    // Said without saying what: the reason is kept where a hand can read it.
    for (const f of n.knows ?? []) if (!r.has('knowledge') || !r.select<boolean>('knowledge', 'knows', who, f)) return 'does not know what it takes';
    return null;
}
export const toFetch = (r: Reader, who: string, n: Needs, coming: readonly string[] = []) => (n.takes ?? []).map(it => fetchable(r, who, it, n.place, coming)).filter(x => x !== null);

/** The first time between two in which someone is free for `minutes` (and the place is open), or why there is none. */
export function freeTime(r: Reader, who: string, lo: string, hi: string, minutes: number, place: string | null | undefined, except: string | null, also: readonly Span[] = []): { at: string } | { why: string } {
    const s = state(r), asked = Object.values(s.asks ?? {}).filter(a => a.status === 'open' && a.who === who && a.goal !== except).map(a => ({ from: a.at, to: addMinutes(a.at, a.minutes), why: 'is waiting for an answer about that time' }));
    const taken = [...commitments(r, who, lo, hi, except), ...usual(r, who, lo, hi), ...asked, ...also];
    let at = lo, why = 'not enough time';
    for (let n = 0; n < 500; n++) {
        const end = addMinutes(at, minutes);
        if (after(hi, end)) return { why };
        const x = taken.find(t => overlap(t.from, t.to, at, end));
        if (x) { if (!x.why.startsWith('asleep')) why = x.why; at = x.to; continue; }
        if (place && !openThen(r, place, at)) { why = `${r.select<{ name: string }>('place', 'get', place).name} is closed then`; at = fromMs((Math.floor(toMs(at) / 1_800_000) + 1) * 1_800_000); continue; }
        return { at };
    }
    return { why };
}
/** What stops someone at one set time, or null. */
export function takenAt(r: Reader, who: string, at: string, minutes: number, except: string | null, week = true): Span | null {
    const end = addMinutes(at, minutes);
    return commitments(r, who, at, end, except)[0] ?? (week ? usual(r, who, at, end)[0] ?? null : null);
}

/** Where open goals of different people get in each other's way: a thing both need, a person asked for who is busy then, a person two want at once. */
export function conflicts(r: Reader, ids: readonly string[] | null = null): Array<{ a: string; b: string; why: string }> {
    const me = player(r), keep = ids ? new Set(ids) : null, goals = Object.values(state(r).goals);
    // By whose they are and what they are called, not by id: the same story says it the same way.
    const key = (g: PlanGoal) => `${firstName(r, g.who)} ${g.title} ${g.id}`.toLowerCase();
    const open = goals.filter(g => g.status === 'open' && g.who !== me && (!keep || keep.has(g.who))).sort((a, b) => (key(a) < key(b) ? -1 : 1));
    const span = (g: PlanGoal): [string, string] | null => (g.kind === 'appointment' && g.at ? [g.at, addMinutes(g.at, minutesOf(g))] : null);
    const wants = (g: PlanGoal) => [...(g.needs?.items ?? []), ...(g.needs?.takes ?? [])].flatMap(x => things(r, x).slice(0, 1));
    const out: Array<{ a: string; b: string; why: string }> = [], seen = new Set<string>(), first = (id: string) => firstName(r, id);
    const push = (a: PlanGoal, b: PlanGoal, why: string) => { const k = `${a.id}|${b.id}|${why}`; if (!seen.has(k)) { seen.add(k); out.push({ a: a.id, b: b.id, why }); } };
    for (const a of open) {
        const sa = span(a);
        if (sa) for (const p of a.needs?.with ?? []) {
            if (p === me || p === a.who) continue;
            const clash = commitments(r, p, sa[0], sa[1], a.id);
            if (!clash.length) continue;
            const other = goals.find(g => g.who === p && g.status === 'open' && span(g) && overlap(...span(g)!, ...sa));
            push(a, other ?? a, `${first(a.who)} wants ${first(p)} for ${a.title} at ${clockText(a.at!)}, but ${first(p)} ${clash[0]!.why}`);
        }
        for (const b of open) {
            if (b.who === a.who || key(a) >= key(b)) continue;
            const theirs = new Set(wants(b).map(x => x.id));
            for (const x of wants(a)) if (theirs.has(x.id)) push(a, b, `${first(a.who)} (${a.title}) and ${first(b.who)} (${b.title}) both need the ${x.name}`);
            const sb = span(b);
            if (sa && sb && overlap(...sa, ...sb)) for (const p of (a.needs?.with ?? []).filter(x => b.needs?.with?.includes(x) && x !== a.who && x !== b.who)) push(a, b, `${first(a.who)} (${a.title}) and ${first(b.who)} (${b.title}) both want ${first(p)} at the same time`);
        }
    }
    return out;
}
/** Does someone not want to deal with this person at all? Their feelings, one way, as the relation module keeps them. */
export function coldTowards(r: Reader, who: string, to: string): boolean {
    const v = r.has('relation') ? r.select<{ values: Record<string, number> } | null>('relation', 'tie', who, to)?.values ?? {} : {};
    return Object.entries(v).some(([k, n]) => /trust|affection|respect|friend|love/i.test(k) && n <= -20);
}
export const minutesBetween = diffMinutes;
