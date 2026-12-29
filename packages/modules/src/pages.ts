// The pages the player's character runs and their money, as their phone shows them (P10.2-3, UX09.03 points 6 to 9).
// Not a module: reads the state and what known.ts gathered, decides nothing.
//
// A page is theirs unless its payouts go to someone else's account; the engine records no other owner. What the engine
// works with and nobody is told stays out: how good a video is, how a post spreads, which follower is rich, who in the
// story a follower really is, and when a follower's answer will come. Money is told apart the whole way: what may still
// come (nothing is earned yet), what is held, what can be cashed out, and what is in the bank.
import type { Media, Outlet, Project, State } from './media/state.ts';
import type { Dated } from './media/v110.ts';
import type { Named } from './pov.ts';
import type { Hand, Source } from './known.ts';
import { diffMinutes } from './when.ts';

export type FanLine = { id: string; user: string; text: string; at: string; unread: boolean; mine: boolean; badge: string | null; tipCents: number | null; post: string | null; reply: { text: string; by: string | null; at: string | null } | null; pinned: boolean };
export type AskStatus = 'new' | 'offered' | 'countered' | 'accepted' | 'declined' | 'refused' | 'expired' | 'missed' | 'cancelled' | 'delivered';
/** A paid request. `cents` is all of it; a call or a meetup is priced by the minute. `offered`: the page named the price first. */
export type AskKnown = { id: string; user: string; kind: string; text: string; at: string; status: AskStatus; offered: boolean; booked: boolean; cents: number; perMinuteCents: number | null; minutes: number | null; counterCents: number | null; due: string | null; paidCents: number | null; unread: boolean; can: boolean };
export type SponsorKnown = {
    id: string; name: string; person: string | null; about: string; pay: 'cash' | 'credit'; cents: number; place: string | null; leftCents: number | null; deliver: string; who: string; at: string;
    status: 'offered' | 'accepted' | 'declined' | 'expired' | 'lapsed' | 'done'; respondBy: string; due: string | null; days: number; countered: boolean; post: string | null; can: boolean;
};
export type PostKnown = { id: string; title: string; kind: string; access: 'ppv' | 'subscribers' | 'free'; priceCents: number; at: string; views: number; sold: number; grossCents: number; comments: number; source: Source | null };
export type DatedKnown = { id: string; title: string; at: string; access: 'ppv' | 'subscribers' | 'free'; priceCents: number; failed: string | null; source: Source | null };
export type HeldSale = { id: string; what: string; count: number; at: string; grossCents: number; feeCents: number; netCents: number; /** When it can be cashed out. */ clears: string };
export type PageKnown = {
    id: string; name: string; handle: string; kind: string | null; open: boolean; followers: number | null; subscribers: number | null; views: number | null;
    priceCents: number; subPriceCents: number | null; feePct: number; posts: PostKnown[]; dated: DatedKnown[]; banked: Named[]; plan: { perWeek: number; days: string[]; time: string } | null;
    comments: FanLine[]; messages: FanLine[]; asks: AskKnown[]; sponsors: SponsorKnown[]; unread: { comments: number; messages: number }; waiting: number;
    money: {
        account: string | null; minPayoutCents: number; settleHour: number | null; holdHours: number; /** If everything promised is carried out. */ expectedCents: number;
        held: HeldSale[]; heldCents: number; availableCents: number; can: boolean; why: string; payouts: Array<{ at: string; cents: number; sales: number }>; grossCents: number; paidCents: number;
    };
};
/** Something made and not up yet. `agreement`: that of the people in it. */
export type DraftKnown = { id: string; title: string; kind: string; stage: string; with: Named[]; agreement: { name: string; status: string } | null; file: string | null; can: boolean; why: string };
export type PagesKnown = { pages: PageKnown[]; drafts: DraftKnown[]; canSet: boolean };
export type BankKnown = {
    accounts: Array<{ id: string; name: string; cents: number; lines: Array<{ at: string; cents: number; memo: string; source: Source | null }> }>;
    owed: Array<{ id: string; name: string; cents: number; due: string | null }>; bills: Array<{ id: string; name: string; cents: number; next: string | null; auto: boolean }>;
};

/** How many of each are shown, newest first; what waits for an answer is always among them. */
const SOME = 100, OVER = 20;
const ASKED: Record<string, string> = { video: 'Personal video', photos: 'Photo set', audio: 'Audio clip', message: 'Personal message', videoCall: 'Video call', audioCall: 'Audio call', meet: 'Meetup' };
const BOOKED = ['videoCall', 'audioCall', 'meet'];
type Account = { id: string; name: string; owner: string | null; cents: number };
type Money = { accounts: Account[]; debts: Array<{ id: string; name: string; owner: string | null; cents: number; due: string | null }>; bills: Array<{ id: string; name: string; owner?: string | null; cents: number; next: string | null; autopay?: boolean }>; ledger: Array<{ at: string; account: string; cents: number; memo: string }> };
type Req = { kind: string; status: AskStatus; priceCents: number; perMinCents?: number; minutes?: number; counterCents?: number; due?: string; callAt?: string; paidCents?: number; offered?: boolean };
type Item = { id: string; user: string; text: string; at: string; read?: boolean; kind?: string; badge?: string | null; blocked?: boolean; removed?: boolean; outbound?: boolean; by?: string; tipCents?: number; project?: string; reply?: string; replyBy?: string | null; replyAt?: string; pinned?: boolean; req?: Req };

export const ledgerKey = (l: { at: string; account: string; cents: number; memo: string }) => `money:${l.account}:${l.at}:${l.cents}:${l.memo}`;
const media = (h: Pick<Hand, 'e'>) => (h.e.r.has('media') ? h.e.r.select<State & { dated?: Record<string, Dated> }>('media', 'state') : null);
const mineOf = (h: Pick<Hand, 'e'>, s: State): Outlet[] => {
    const owner = new Map(h.e.r.has('money') ? h.e.r.select<Account[]>('money', 'accounts').map(a => [a.id, a.owner]) : []);
    return Object.values(s.outlets).filter(o => { const who = o.payoutAccount ? owner.get(o.payoutAccount) ?? null : null; return !who || who === h.e.you; });
};
const shown = (o: Outlet, k: 'comments' | 'inbox') => ((o[k] ?? []) as unknown as Item[]).filter(x => !x.blocked && !x.removed);
const openAsks = (o: Outlet) => shown(o, 'inbox').filter(x => x.req?.status === 'new');
const offers = (h: Pick<Hand, 'e'>, s: State, o: Outlet) => Object.values(s.sponsorDeals).filter(d => d.outlet === o.id && d.to === h.e.you && d.status !== 'scheduled');

/** What waits for their answer on their pages: paid requests and sponsors. Comments and messages are not counted in. */
export function pagesNews(e: Hand['e']): number {
    const s = media({ e });
    return s ? mineOf({ e }, s).reduce((n, o) => n + openAsks(o).length + offers({ e }, s, o).filter(d => d.status === 'offered').length, 0) : 0;
}
/** Which of these their phone has. */
export function appsOf(h: Hand): { pages: Array<Named & { waiting: number }>; bank: boolean } {
    const s = media(h);
    return { pages: s ? mineOf(h, s).map(o => ({ id: o.id, name: o.name, waiting: openAsks(o).length + offers(h, s, o).filter(d => d.status === 'offered').length })) : [], bank: !!bankOf(h)?.accounts.length };
}

export function pagesOf(h: Hand): PagesKnown | null {
    const { e, trail } = h, { r, you } = e, now = e.now, s = media(h);
    if (!s || !now) return null;
    const outlets = mineOf(h, s), yours = new Set(outlets.map(o => o.id)), projects = Object.values(s.projects), dated = s.dated ?? {};
    const accounts = new Map(r.has('money') ? r.select<Account[]>('money', 'accounts').map(a => [a.id, a.name]) : []);
    const who = (id: string): Named => ({ id, name: e.actors.find(a => a.id === id)?.name ?? 'Someone who is gone' }), title = (id: string | null | undefined) => (id ? s.projects[id]?.title ?? null : null);
    const pages = outlets.map((o): PageKnown => {
        const all = [...shown(o, 'comments'), ...shown(o, 'inbox')], line = (x: Item): FanLine => ({
            id: x.id, user: x.user, text: x.text, at: x.at, unread: !x.read, mine: !!x.outbound, badge: x.badge ?? null, tipCents: x.tipCents ?? null, post: title(x.project), pinned: !!x.pinned,
            reply: x.reply ? { text: x.reply, by: x.replyBy ?? null, at: x.replyAt ?? null } : null,
        });
        const newest = <T extends { at: string }>(xs: T[]) => xs.map((x, i) => ({ x, i })).sort((a, b) => b.x.at.localeCompare(a.x.at) || b.i - a.i).map(a => a.x);
        const inbox = shown(o, 'inbox'), comments = newest(shown(o, 'comments')), messages = newest(inbox.filter(x => !x.req));
        const asks = newest(inbox.filter(x => x.req)).map((x): AskKnown => {
            const q = x.req!, booked = BOOKED.includes(q.kind);
            return {
                id: x.id, user: x.user, kind: ASKED[q.kind] ?? q.kind, text: x.text, at: x.at, status: q.status, offered: !!q.offered, booked, cents: q.priceCents, perMinuteCents: booked ? Math.round(q.perMinCents ?? 0) : null, minutes: q.minutes ?? null,
                counterCents: q.status === 'countered' && q.counterCents !== undefined ? Math.round(booked ? q.counterCents * (q.minutes ?? 1) : q.counterCents) : null, due: q.callAt ?? q.due ?? null, paidCents: q.paidCents ?? null, unread: !x.read, can: q.status === 'new',
            };
        });
        const live = asks.filter(a => ['new', 'offered', 'countered', 'accepted'].includes(a.status));
        const sponsors = offers(h, s, o).map((d): SponsorKnown => {
            const sp = s.sponsors[d.sponsor];
            return {
                id: d.id, name: sp?.name ?? 'A sponsor', person: sp?.person ?? null, about: sp?.about ?? '', pay: d.pay.kind, cents: d.pay.cents, place: d.pay.kind === 'credit' && sp?.place ? e.get(sp.place)?.name ?? null : null, leftCents: d.credit?.left ?? null,
                deliver: d.deliver.text, who: d.who, at: d.at, status: d.status as SponsorKnown['status'], respondBy: d.respondBy, due: d.due ?? null, days: d.days, countered: d.countered, post: title(d.project), can: d.status === 'offered',
            };
        }).sort((a, b) => b.at.localeCompare(a.at));
        const held: HeldSale[] = [], ready = o.receipts.filter(x => !x.paid && diffMinutes(x.maturesAt, now) >= 0), availableCents = ready.reduce((a, x) => a + x.net, 0), account = o.payoutAccount ? accounts.get(o.payoutAccount) ?? null : null;
        o.receipts.forEach((x, i) => { if (!x.paid && !ready.includes(x)) held.push({ id: `${i}`, what: [title(x.project), x.memo].filter(Boolean).join(', ') || 'Sales', count: x.count, at: x.at, grossCents: x.gross, feeCents: x.gross - x.net, netCents: x.net, clears: x.maturesAt }); });
        const payouts = new Map<string, { at: string; cents: number; sales: number }>();
        for (const x of o.receipts) if (x.paid) { const p = payouts.get(x.paid) ?? { at: x.paid, cents: 0, sales: 0 }; p.cents += x.net; p.sales += x.count; payouts.set(x.paid, p); }
        const why = !availableCents ? 'Nothing has cleared yet.' : !account ? 'No account is set for the payouts.' : availableCents < o.minPayoutCents ? 'less' : '';
        const after = (cents: number) => Math.round(cents * (100 - o.feePct) / 100), plan = s.postPlans[o.id];
        return {
            id: o.id, name: o.name, handle: o.handle, kind: o.kind ?? null, open: o.registered, followers: o.metrics['followers'] ?? null, subscribers: o.metrics['subscribers'] ?? null, views: o.metrics['views'] ?? null,
            priceCents: o.priceCents, subPriceCents: o.audience?.['subPriceCents'] || null, feePct: o.feePct,
            posts: newest(projects.filter(p => p.release?.outlet === o.id).map((p): PostKnown => ({ id: p.id, title: p.release!.title, kind: p.kind, access: p.release!.access, priceCents: p.release!.priceCents, at: p.release!.at, views: p.views ?? 0, sold: p.sales, grossCents: p.grossCents, comments: all.filter(x => x.project === p.id).length, source: trail.source(`post:${p.id}`) }))).slice(0, SOME),
            dated: Object.entries(dated).filter(([, d]) => d.outlet === o.id).map(([id, d]): DatedKnown => ({ id, title: d.title, at: d.at, access: d.access, priceCents: d.priceCents, failed: d.failed?.why ?? null, source: trail.source(`dated:${id}`) })).sort((a, b) => a.at.localeCompare(b.at)),
            banked: (s.postBanks[o.id] ?? []).filter(id => s.projects[id] && !s.projects[id].release).map(id => ({ id, name: s.projects[id]!.title })), plan: plan ? { perWeek: plan.perWeek, days: [...plan.days], time: plan.time } : null,
            comments: comments.slice(0, SOME).map(line), messages: messages.slice(0, SOME).map(line), asks: [...live, ...asks.filter(a => !live.includes(a)).slice(0, OVER)], sponsors,
            unread: { comments: comments.filter(x => !x.read).length, messages: messages.filter(x => !x.read && !x.outbound).length }, waiting: asks.filter(a => a.can).length + sponsors.filter(d => d.can).length,
            money: {
                account, minPayoutCents: o.minPayoutCents, settleHour: o.settleHour, holdHours: o.holdHours, held: held.sort((a, b) => a.clears.localeCompare(b.clears)), heldCents: held.reduce((a, x) => a + x.netCents, 0), availableCents, can: !why, why,
                expectedCents: asks.filter(a => a.status === 'accepted').reduce((a, x) => a + (x.kind === ASKED['meet'] ? x.cents : after(x.cents)), 0) + sponsors.filter(d => d.status === 'accepted' && d.pay === 'cash').reduce((a, d) => a + d.cents, 0),
                payouts: newest([...payouts.values()]).slice(0, SOME), grossCents: o.grossCents, paidCents: o.paidCents,
            },
        };
    });
    const files = (p: Project): Media | undefined => Object.values(s.media).filter(m => m.project === p.id && m.copies.length).at(-1);
    const deals = r.has('consent') ? r.select<Array<{ id: string; name: string }>>('consent', 'deals') : [], waits = new Set([...Object.keys(dated), ...Object.values(s.postBanks).flat()]);
    // Theirs: they are in it, they filmed it, nobody is named, or it waits to go up on a page of theirs.
    const own = (p: Project) => !p.participants.length || p.participants.includes(you) || Object.values(s.media).some(m => m.project === p.id && m.by.includes(you)) || (dated[p.id] && yours.has(dated[p.id]!.outlet));
    return {
        pages, canSet: s.dated !== undefined,
        drafts: projects.filter(p => !p.release && !p.custom && p.stage !== 'archived' && own(p)).map((p): DraftKnown => {
            const deal = deals.find(d => d.id === p.deal), status = deal ? r.select<string>('consent', 'status', deal.id) : null, take = files(p);
            const no = status === 'declined' || status === 'withdrawn' ? 'Someone in it said no to posting it.' : p.recording ? 'It is being recorded.' : waits.has(p.id) ? 'It is waiting to go up already.' : p.stage === 'idea' || p.stage === 'planned' ? 'Nothing has been made yet.' : '';
            return { id: p.id, title: p.title, kind: p.kind, stage: p.stage, with: p.participants.filter(x => x !== you).map(who), agreement: deal ? { name: deal.name, status: status! } : null, file: take ? `${take.title}${take.minutes ? `, ${take.minutes} min` : ''}` : null, can: !no, why: no };
        }).reverse(),
    };
}

/** Accounts, what is owed and bills that are theirs, or that the story gives to nobody (then they are the household's, as the campaign wrote them). */
export function bankOf({ e, trail }: Hand): BankKnown | null {
    if (!e.r.has('money')) return null;
    const s = e.r.select<{ [K in keyof Money]: K extends 'ledger' ? Money[K] : Record<string, Money[K][number]> }>('money', 'state'), theirs = (x: { owner?: string | null }) => !x.owner || x.owner === e.you;
    return {
        accounts: Object.values(s.accounts).filter(theirs).map(a => ({
            id: a.id, name: a.name, cents: a.cents,
            lines: s.ledger.map((l, i) => ({ l, i })).filter(x => x.l.account === a.id).sort((x, y) => y.l.at.localeCompare(x.l.at) || y.i - x.i).slice(0, SOME).map(({ l }) => ({ at: l.at, cents: l.cents, memo: l.memo, source: trail.source(ledgerKey(l)) })),
        })),
        owed: Object.values(s.debts).filter(d => theirs(d) && d.cents !== 0).map(d => ({ id: d.id, name: d.name, cents: d.cents, due: d.due })),
        bills: Object.values(s.bills).filter(theirs).map(b => ({ id: b.id, name: b.name, cents: b.cents, next: b.next, auto: !!b.autopay })),
    };
}
