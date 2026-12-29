// Whom the player's character knows and what is on their phone (P10.2-3, UX-INTEGRATION.md U01, U07). Not a module:
// reads the state and what known.ts gathered from the history, decides nothing.
//
// They know whoever they have been in the same place with (in the light), whoever they wrote to or called or who wrote
// or called them, and whom the campaign gave them a tie to. The engine does not record whose name someone has learned,
// so all of these are named. The other side of the phone is told as they see it: a text they sent is sent, never "read",
// and a call that was turned down, or never rang, is one nobody answered (when it stopped ringing is not said: it would tell).
import type { Call } from './phone.ts';
import { sameParty, nameOf, type Party } from './shared.ts';
import { diffMinutes } from './when.ts';
import type { Eyes } from './pov.ts';
import type { Source, Trail } from './known.ts';

/** `key` names them in a request: an id, or `~name` for someone the story only names. */
export type Contact = { key: string; id: string | null; name: string; here: boolean };
export type Texted = { id: string; mine: boolean; text: string; at: string; unread: boolean; source: Source | null };
export type Called = { id: string; who: Contact; mine: boolean; at: string; status: Call['status']; answered: string | null; over: string | null; minutes: number | null; dropped: boolean; source: Source | null };
export type PhoneKnown = {
    /** null: the story does not say where phones work. */
    reception: boolean | null; on: boolean; can: { text: boolean; call: boolean };
    /** Newest first. `waiting`: the last word is theirs. */
    threads: Array<{ who: Contact; texts: Texted[]; unread: number; waiting: boolean }>; calls: Called[]; people: Contact[];
};
type Msg = { id: string; from: Party; to: Party; text: string; at: string; read: boolean };
type Hand = { e: Eyes; trail: Trail };
const partyKey = (p: Party) => ('actor' in p ? p.actor : `~${p.name.toLowerCase()}`);
export const partyRef = (key: string) => (key.startsWith('~') ? key.slice(1) : key);

/** Texts that have come to them by now, and those they sent. */
function textsOf(e: Eyes): Msg[] {
    return e.r.has('text') && e.now ? e.r.select<Msg[]>('text', 'all').filter(t => sameParty(e.r, t.from, { actor: e.you }) || (sameParty(e.r, t.to, { actor: e.you }) && diffMinutes(t.at, e.now!) >= 0)) : [];
}
/** Calls they made, and those that rang for them. */
function callsOf(e: Eyes): Call[] {
    return e.r.has('phone') ? e.r.select<Call[]>('phone', 'calls').filter(c => sameParty(e.r, c.from, { actor: e.you }) || (c.reached && sameParty(e.r, c.to, { actor: e.you }))) : [];
}
export function phoneNews(e: Eyes): { unread: number; ringing: string | null } | null {
    if (!e.r.has('text') && !e.r.has('phone')) return null;
    const ring = callsOf(e).find(c => c.status === 'ringing' && !sameParty(e.r, c.from, { actor: e.you }));
    return { unread: textsOf(e).filter(t => !t.read && !sameParty(e.r, t.from, { actor: e.you })).length, ringing: ring ? nameOf(e.r, ring.from) : null };
}

/** When they last wrote to each other or spoke by phone, by key. */
export function lastTalk({ e }: Hand): Map<string, { at: string; how: 'text' | 'call' }> {
    const out = new Map<string, { at: string; how: 'text' | 'call' }>(), me: Party = { actor: e.you };
    const add = (x: { from: Party; to: Party }, at: string, how: 'text' | 'call') => { const k = partyKey(sameParty(e.r, x.from, me) ? x.to : x.from), was = out.get(k); if (!was || at >= was.at) out.set(k, { at, how }); };
    for (const t of textsOf(e)) add(t, t.at, 'text');
    for (const c of callsOf(e)) if (c.answered) add(c, c.over ?? e.now ?? c.answered, 'call');
    return out;
}
/** Everyone they know, by key. */
export function acquaintances({ e, trail }: Hand): Map<string, Contact> {
    const { r, you } = e, out = new Map<string, Contact>(), here = new Set([...e.visible].filter(id => e.same(e.placeOf(id))));
    const add = (p: Party) => {
        if ('actor' in p ? p.actor === you || !e.actors.some(a => a.id === p.actor) : sameParty(r, p, { actor: you })) return;
        const key = partyKey(p); if (!out.has(key)) out.set(key, { key, id: 'actor' in p ? p.actor : null, name: nameOf(r, p), here: 'actor' in p && here.has(p.actor) });
    };
    for (const id of [...e.visible, ...trail.met.keys()]) add({ actor: id });
    for (const x of [...textsOf(e), ...callsOf(e)]) add(sameParty(r, x.from, { actor: you }) ? x.to : x.from);
    if (r.has('relation')) {
        for (const t of r.select<Array<{ from: string; to: string }>>('relation', 'ties')) if (t.from === you) add({ actor: t.to });
        for (const p of r.select<Array<{ a: string; b: string }>>('relation', 'pairs')) if (p.a === you || p.b === you) add({ actor: p.a === you ? p.b : p.a });
    }
    return out;
}

export function phoneOf(h: Hand): PhoneKnown | null {
    const { e, trail } = h, { r, you } = e, me: Party = { actor: you };
    if (!e.now || (!r.has('text') && !r.has('phone'))) return null;
    const all = acquaintances(h), who = (p: Party): Contact => all.get(partyKey(p)) ?? { key: partyKey(p), id: null, name: 'actor' in p && !e.actors.some(a => a.id === p.actor) ? 'Someone who is gone' : nameOf(r, p), here: false };
    const s = r.has('phone') ? r.select<{ dark: string[]; off: string[] }>('phone', 'state') : null, on = !s?.off.includes(you), reception = s ? !(e.at && e.up(e.at).some(x => s.dark.includes(x))) : null;
    const threads = new Map<string, { who: Contact; texts: Texted[] }>();
    for (const t of textsOf(e)) {
        const mine = sameParty(r, t.from, me), w = who(mine ? t.to : t.from), th = threads.get(w.key) ?? { who: w, texts: [] };
        th.texts.push({ id: t.id, mine, text: t.text, at: t.at, unread: !mine && !t.read, source: trail.source(`text:${t.id}`) }); threads.set(w.key, th);
    }
    const lists = [...threads.values()].map(t => { const texts = t.texts.map((x, i) => ({ x, i })).sort((a, b) => a.x.at.localeCompare(b.x.at) || a.i - b.i).map(a => a.x); return { who: t.who, texts, unread: texts.filter(x => x.unread).length, waiting: texts.at(-1)!.mine }; });
    return {
        reception, on, can: { text: r.has('text'), call: !!s },
        threads: lists.sort((a, b) => b.texts.at(-1)!.at.localeCompare(a.texts.at(-1)!.at)),
        calls: callsOf(e).map((c): Called => {
            const mine = sameParty(r, c.from, me);
            return { id: c.id, who: who(mine ? c.to : c.from), mine, at: c.at, status: mine && c.status === 'declined' ? 'missed' : c.status, answered: c.answered ?? null, over: mine && !c.answered ? null : c.over ?? null, minutes: c.answered && c.over ? diffMinutes(c.answered, c.over) : null, dropped: !!c.dropped, source: trail.source(`call:${c.id}`) };
        }).reverse(),
        people: [...all.values()].sort((a, b) => a.name.localeCompare(b.name)),
    };
}
