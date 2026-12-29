// What the fan page's autopilot would do now (Continuum Next 0.99.160 src/state/autopilot.js, autopilotwriter.js):
// pure, state in and operations out. The engine runs it after each turn (application stage.ts), so what it did is in
// the same commit as the turn and is undone with it. An Auto item waits its time on the "coming up" list, where a
// person can still take it over; an Ask item waits for a person; store credit and a call that is due are always asked.
// Answering fans in words is a model's work and is not here.
import type { Operation, World } from '@cn2/core';
import { AUTOPILOT_PARTS } from './autopilot.ts';
import { CALL_KINDS } from './fans.ts';
import { addMinutes, diffMinutes } from '../when.ts';

/* eslint-disable @typescript-eslint/no-explicit-any */
type Any = any;
type Tally = Record<string, number>;
export type Choice = Readonly<{ label: string; did: string; ops: Operation[]; tally?: Tally }>;
/** Something it could do: `text` for the list, `did` for the log. */
type Candidate = Readonly<{ key: string; part: string; text: string; did: string; ops: Operation[]; tally?: Tally; choices?: Choice[]; ask?: true }>;
export type QueueItem = Readonly<{ id: string; part: string; text: string; did?: string; ops: Operation[]; ask: boolean; at: string | null; tally?: Tally; choices?: Choice[] }>;
/** What the plan reads: the media state, the time, who the player is, everyone's names, and the money. */
export type AutopilotScene = Readonly<{ media: Any; now: string; player: string | null; names: Readonly<Record<string, string>>; money?: Any }>;
export const autopilotScene = (world: World, frame: { now: string; player: string | null; names: Readonly<Record<string, string>> }): AutopilotScene => ({ media: world['media'], now: frame.now, player: frame.player, names: frame.names, money: world['money'] });

const KIND: Record<string, string> = { video: 'personal video', photos: 'photo set', audio: 'audio clip', message: 'personal message', videoCall: 'video call', audioCall: 'audio call', meet: 'meetup' };
/** How long a made custom takes before it is sent, from when the request came in; and how long a request waits for its answer. */
const MAKE: Record<string, number> = { message: 180, audio: 360, photos: 720, video: 1440 };
const ANSWER_AFTER = 60, DEFAULT_MAX_CENTS = 50_000;
/** Money held or set aside for something else is never spent on a bill. */
const HELD = /\b(pending|reserve|reserved|escrow|held|holding|hold)\b/i;

const op = (kind: string, payload: Record<string, unknown>): Operation => ({ kind, schema: 1, payload });
const usd = (c: number) => `$${(c / 100).toLocaleString('en-US', { minimumFractionDigits: c % 100 ? 2 : 0, maximumFractionDigits: 2 })}`;
const clock = (t: string) => `${+t.slice(11, 13) % 12 || 12}:${t.slice(14, 16)} ${+t.slice(11, 13) < 12 ? 'AM' : 'PM'}`;
const when = (t: string) => `${new Date(`${t.slice(0, 10)}T12:00:00Z`).toLocaleDateString('en-US', { weekday: 'long', timeZone: 'UTC' })} ${clock(t)}`;
const priceOf = (r: Any): number => r.priceCents ?? Math.round((r.minutes ?? 0) * (r.perMinCents ?? 0));
const fanPages = (m: Any): Any[] => (Object.values(m?.outlets ?? {}) as Any[]).filter(o => o.fans);

/** A part's mode while the autopilot runs: auto, ask or off (off when it is off or paused). */
export function modeNow(media: Any, part: string): string {
    const a = media?.autopilot, d = AUTOPILOT_PARTS[part]!;
    return !a?.on || a.paused ? 'off' : d.modes.includes(a.parts?.[part]) ? a.parts[part] : d.def;
}
type Booking = { id: string; from: string; to: string };
/** Whether a time runs into a booking, with half an hour clear on each side of every one. */
const clash = (list: readonly Booking[], id: string, from: string, to: string) => list.some(x => x.id !== id && diffMinutes(addMinutes(x.to, 30), from) < 0 && diffMinutes(to, addMinutes(x.from, -30)) < 0);

function candidates(s: AutopilotScene): Candidate[] {
    const { media: m, now } = s, a = m.autopilot, out: Candidate[] = [], by = s.player ? { by: s.player } : {}, most = a.maxCents ?? DEFAULT_MAX_CENTS;
    const queued = new Set((a.queue ?? []).map((x: Any) => x.id)), booked: Booking[] = [];
    for (const o of fanPages(m)) for (const x of o.inbox ?? []) {
        const r = x.req;
        if (r?.callAt && (r.status === 'accepted' || (r.status === 'new' && queued.has(`book:${x.id}`)))) booked.push({ id: x.id, from: r.callAt, to: addMinutes(r.callAt, r.minutes ?? 60) });
    }
    for (const o of fanPages(m)) {
        const creepy = new Set((o.comments ?? []).filter((c: Any) => c.kind === 'creepy').map((c: Any) => c.user));
        for (const x of o.inbox ?? []) {
            const r = x.req;
            if (!r || x.blocked || creepy.has(x.user) || !x.at) continue;
            const age = diffMinutes(x.at, now), cents = priceOf(r), what = `${x.user}'s ${KIND[r.kind] ?? r.kind}`, accept = op('media.answer', { request: x.id, answer: 'accept', ...by });
            if (r.kind in MAKE) {
                if (r.status === 'new' && age >= ANSWER_AFTER) out.push({ key: `req:${x.id}`, part: cents <= most ? 'requests' : 'bigRequests', text: `Accept ${what} (${usd(cents)})`, did: `accepted ${what} (${usd(cents)})`, ops: [accept], tally: { accepted: 1 } });
                else if (r.status === 'accepted' && (age >= MAKE[r.kind]! || (r.due && diffMinutes(now, r.due) <= 360))) out.push({ key: `send:${x.id}`, part: 'requests', text: `Send ${what} (${usd(cents)})`, did: `sent ${what} (${usd(cents)})`, ops: [op('media.deliver', { request: x.id })], tally: { sent: 1, earned: cents } });
            } else if (r.callAt) {
                const part = CALL_KINDS.includes(r.kind) ? 'calls' : 'meetups', end = addMinutes(r.callAt, r.minutes ?? 60);
                if (r.status === 'new' && age >= ANSWER_AFTER && diffMinutes(now, r.callAt) > 60 && !clash(booked, x.id, r.callAt, end)) {
                    // Counted at once, so two new requests for the same evening are not both booked.
                    if (modeNow(m, part) !== 'off' && !booked.some(b => b.id === x.id)) booked.push({ id: x.id, from: r.callAt, to: end });
                    out.push({ key: `book:${x.id}`, part, text: `Book ${what} for ${when(r.callAt)} (${usd(cents)})`, did: `booked ${what} for ${when(r.callAt)} (${usd(cents)})`, ops: [accept], tally: { [part]: 1 } });
                } else if (part === 'calls' && r.status === 'accepted' && diffMinutes(r.callAt, now) >= 0) {
                    // The story is going on when a booked call comes due: it is never held out of sight.
                    const call = `${KIND[r.kind]} with ${x.user}`, later = addMinutes(r.callAt, 1440), choices: Choice[] = [
                        { label: 'Take the call now', did: `took the ${call} (${usd(cents)}), just now`, ops: [op('media.deliver', { request: x.id, ...(r.minutes ? { minutes: r.minutes } : {}) })], tally: { earned: cents } },
                        { label: 'Move it to tomorrow, same time', did: `moved the ${call} to ${when(later)}`, ops: [op('media.move', { request: x.id, callAt: later })] },
                        { label: 'Cancel it', did: `cancelled the ${call}`, ops: [op('media.move', { request: x.id, cancel: true })] },
                    ];
                    out.push({ key: `due:${x.id}:${r.callAt}`, part, // moved to tomorrow, it is asked again tomorrow
                        ask: true, text: `The ${r.minutes ?? 60}-minute ${call} (${usd(cents)}) is due now (booked for ${clock(r.callAt)})`, did: choices[0]!.did, ops: choices[0]!.ops, choices });
                }
            }
        }
    }
    if (a.since) {
        const sites = (Object.values(m.socials ?? {}) as Any[]).filter(x => !x.closed).map(x => x.site);
        for (const p of Object.values(m.projects ?? {}) as Any[]) {
            const o = p.release && m.outlets[p.release.outlet];
            if (!o?.registered || diffMinutes(a.since, p.release.at) < 0) continue;
            const waves = (o.promos ?? []).filter((w: Any) => w.project === p.id);
            if (sites.length && o.audience?.promoViews && !waves.some((w: Any) => !w.ad)) out.push({ key: `promo:${p.id}`, part: 'promos', text: `Post about "${p.title}" on ${sites.join(', ')}`, did: `posted about "${p.title}" on ${sites.join(', ')}`, ops: [op('media.promo', { outlet: o.id, project: p.id, sites, by: 'agent' })], tally: { promos: 1 } });
            const ads = (o.marketing?.ads ?? []).filter((x: Any) => !x.live), ad = ads.find((x: Any) => x.id === a.adId) ?? ads[0];
            if (ad && !waves.some((w: Any) => w.ad)) {
                const pays: Any = (Object.values(s.money?.accounts ?? {}) as Any[]).find(x => /business/i.test(x.name));
                out.push({ key: `ad:${p.id}`, part: 'ads', text: `Run the ${ad.name} ad on "${p.title}" (${usd(ad.costCents)}${pays ? ` from ${pays.name}` : ''})`, did: `ran the ${ad.name} ad on "${p.title}" (${usd(ad.costCents)})`,
                    ops: [...(o.ads?.on ? [] : [op('media.ads', { outlet: o.id, on: true, ...(pays ? { account: pays.id } : {}) })]), op('media.ad', { outlet: o.id, ad: ad.id, project: p.id })], tally: { ads: 1, adCents: ad.costCents } });
            }
        }
    }
    for (const d of Object.values(m.sponsorDeals ?? {}) as Any[]) {
        const from = m.sponsors?.[d.sponsor];
        if (d.status !== 'offered' || !from || from.burned) continue;
        const credit = d.pay?.kind === 'credit', pay = `${usd(d.pay?.cents ?? 0)}${credit ? ' store credit' : ''}`;
        out.push({ key: `deal:${d.id}`, part: 'deals', text: `Say yes to ${from.name}'s sponsorship (${pay}${d.deliver?.text ? `: ${d.deliver.text}` : ''})`, did: `said yes to ${from.name}'s sponsorship (${pay})`, ops: [op('media.sponsorAccept', { deal: d.id })], tally: { deals: 1 }, ...(credit ? { ask: true as const } : {}) });
    }
    return out;
}

/** What goes through now, what joins the list, and what is on it but no longer possible. */
export function autopilotPlan(s: AutopilotScene): { go: QueueItem[]; add: Array<Omit<QueueItem, 'id' | 'at'> & { key: string }>; drop: string[] } {
    const a = s.media?.autopilot, go: QueueItem[] = [], add: Array<Omit<QueueItem, 'id' | 'at'> & { key: string }> = [];
    if (!a?.on || a.paused) return { go, add, drop: [] };
    const all = candidates(s), keys = new Set(all.map(c => c.key)), done = new Set<string>(a.done ?? []), queue = new Map<string, QueueItem>((a.queue ?? []).map((x: QueueItem) => [x.id, x]));
    for (const { ask, ...c } of all) {
        if (done.has(c.key)) continue;
        const set = modeNow(s.media, c.part), mode = set === 'auto' && ask ? 'ask' : set, q = queue.get(c.key);
        // On the list already. It goes with today's price and words, not those of when it was listed.
        if (q) { if (!q.ask && mode === 'auto' && q.at && diffMinutes(q.at, s.now) >= 0) go.push({ ...q, ...c }); }
        else if (mode !== 'off') add.push({ ...c, ask: mode === 'ask' });
    }
    return { go, add, drop: [...queue.keys()].filter(id => !keys.has(id)) };
}

/**
 * The least a page needs while time is skipped and nobody runs it (P10.2-4): what fans asked to have made is accepted
 * and sent as the autopilot would, up to the same price, and what is owed is paid. A call or a meetup is a time with
 * someone, and a film takes the people in it: those are for the story. Nothing while the autopilot runs: it does more.
 */
export function leastPlan(s: AutopilotScene): Array<{ ops: Operation[]; did: string; tally: Tally }> {
    if (!s.media || running(s.media)) return [];
    const made = candidates({ ...s, media: { ...s.media, autopilot: {} } }).filter(c => c.part === 'requests').map(c => ({ ops: c.ops, did: c.did, tally: c.tally ?? {} }));
    return [...made, ...owed(s)];
}
export const running = (media: Any): boolean => !!media?.autopilot?.on && !media.autopilot.paused;

/** Bills due by now: what is owed now, from an account that has it (one that splits income first, then the richest). */
export function billsDue(s: AutopilotScene): Array<{ ops: Operation[]; did: string; tally: Tally }> {
    return modeNow(s.media, 'bills') === 'auto' ? owed(s) : [];
}
function owed(s: AutopilotScene): Array<{ ops: Operation[]; did: string; tally: Tally }> {
    if (!s.money) return [];
    const out: Array<{ ops: Operation[]; did: string; tally: Tally }> = [], { accounts, debts, splits } = s.money;
    // Savings and investments are never drawn on, nor money held for something else.
    const left = new Map<string, number>((Object.values(accounts) as Any[]).filter(a => !a.growth && (a.owner ? a.owner in s.names : !HELD.test(a.name))).map(a => [a.id, a.cents]));
    for (const d of Object.values(debts) as Any[]) {
        const owe = (d.min ?? 0) > 0 ? Math.min(d.min, d.cents) : d.cents;
        if (!(owe > 0) || !d.due || diffMinutes(s.now, d.due) > 0) continue;
        const from = [...left].sort(([x, a], [y, b]) => (splits[y] ? 1 : 0) - (splits[x] ? 1 : 0) || b - a).find(([, c]) => c >= owe)?.[0];
        if (!from) continue;
        left.set(from, left.get(from)! - owe);
        const name = String(d.name).toLowerCase();
        out.push({ ops: [op('money.pay', { account: from, cents: -owe, memo: `Paid ${name}` }), op('money.debt', { debt: d.id, cents: d.cents - owe })], did: `paid ${name} (${usd(owe)}) from ${accounts[from].name}`, tally: { bills: 1, billCents: owe } });
    }
    return out;
}

// ---- what the story is told ----
/** Calls and meetups booked to start within the hour, or due and not yet taken: whether one happens is the player's call. */
export function bookedSoon(media: Any, now: string): Array<{ id: string; text: string }> {
    return fanPages(media).flatMap(o => (o.inbox ?? []) as Any[]).flatMap(x => {
        const r = x.req, mins = r?.callAt && r.status === 'accepted' ? diffMinutes(now, r.callAt) : null;
        if (mins === null || mins > 60 || mins < -120) return [];
        const what = `${r.minutes ?? 60}-minute ${KIND[r.kind] ?? r.kind} with ${x.user}`;
        return [{ id: x.id as string, text: mins > 0 ? `In ${mins} minutes (${clock(r.callAt)}): the ${what} on the fan page is booked. Someone may notice the time; it happens only if the player takes it.`
            : `The ${what} was booked for ${clock(r.callAt)} and is waiting: it happens only if the player takes it; until then nobody is on it.` }];
    });
}
/** What it did in the last twelve hours, so nobody does it again. */
export const autopilotDid = (media: Any, now: string): Array<{ at: string; text: string }> =>
    media?.autopilot?.on ? (media.autopilot.log ?? []).filter((x: Any) => { const m = diffMinutes(x.at, now); return m >= 0 && m <= 720; }) : [];

/** One day's report in words, or '' when nothing was done. */
export function reportText(t: Tally = {}): string {
    const n = (k: string, one: string) => (t[k] ? `${t[k]} ${one}${t[k] === 1 ? '' : 's'}` : ''), say = (verb: string, ...parts: string[]) => { const p = parts.filter(Boolean); return p.length ? `${verb} ${p.join(' and ')}` : ''; };
    return [say('accepted', n('accepted', 'custom request')), say('sent', n('sent', 'custom')), t['earned'] ? `${usd(t['earned'])} earned from customs and calls` : '', say('answered', n('comments', 'comment'), n('messages', 'fan message')),
        say('booked', n('calls', 'call'), n('meetups', 'meetup')), say('promoted', n('promos', 'video')), t['ads'] ? `ran ${n('ads', 'paid ad')} (${usd(t['adCents'] ?? 0)})` : '', say('said yes to', n('deals', 'sponsorship')),
        t['bills'] ? `paid ${n('bills', 'bill')} (${usd(t['billCents'] ?? 0)})` : ''].filter(Boolean).join(', ');
}
/** Once a story day, from ten in the morning: the person the player picked, if here, may bring up what was done. Null when there is nothing to say. */
export function crewNote(media: Any, now: string, names: Readonly<Record<string, string>>, here: readonly string[]): { who: string; text: string } | null {
    const a = media?.autopilot, name = a?.voice ? names[a.voice] : undefined, day = now.slice(0, 10), hour = +now.slice(11, 13);
    if (!a?.on || !name || !here.includes(a.voice) || a.mentioned === day || hour < 10) return null;
    const today = reportText(a.days?.[day]), text = today || (hour < 13 ? reportText(a.days?.[addMinutes(`${day}T12:00:00`, -1440).slice(0, 10)]) : '');
    return text ? { who: a.voice, text: `${name} has been keeping up with the fan page in the background. If it fits this moment, ${name.split(' ')[0]} can mention it in a line or two (${today ? 'today' : 'yesterday'}: ${text}); not during sex, a serious talk or anything it would interrupt. Once only.` } : null;
}
