// What the player's character knows of things and people beyond the glance the scene gives (P10.2-2, UX-INTEGRATION.md
// U01, U04, U06). Not a module: reads the state and the history, decides nothing. As in pov.ts, what a rule cannot tell
// is left out, and nothing here says that something changed where the character could not see it:
//
//   things   what is on them or in sight, as it is; and what is theirs, lent or borrowed but out of sight, only as they
//            last knew it. That is worked out from what they did or saw themselves, never by comparing it with the truth
//   people   themself in full; someone in sight as they look, and what the character knows, thinks or remembers about
//            them. Never another's mood, states or skills
//   sources  the change that made something so, and the line of the story that change came with
import type { Bundle, ModuleEvent, Operation, Reader } from '@cn2/core';
import { ON_THE_WAY } from './travel.ts';
import { factZone } from './anatomy.ts';
import { layerOf } from './clothing.ts';
import { STORY_START } from './clock200.ts';
import { STAYS_ON, nameOf, sameParty, type Party } from './shared.ts';
import { bodyOwner, seesZone, showsNow, zoneOf } from './sight.ts';
import { skillBand } from './skill.ts';
import { currentPosture } from './person.ts';
import type { Ask } from './space.ts';
import { addMinutes } from './when.ts';
import { depth, type Details, type Eyes, type Holder, type Item, type Named, type SceneView, type WorldView } from './pov.ts';

type R = Ask & Reader;
type How = 'carried' | 'worn' | 'in' | 'on' | 'place';
export type Step = Named & { how: How };
/** What made something so: `line` is the reply it came with (null: set by hand, or the line is gone), `time` that it came with the passing of time. */
export type Source = { line: string | null; story: boolean; time: boolean; at: string | null };
export type Change = { at: string | null; text: string; source: Source };
/** What a happening or a piece of news is known by: they have no ids of their own. A report goes by its id. */
export const heardKey = (at: string, words: string) => `${at} ${words}`;
/** One step of a branch's history: what it changed, and the line it came with. */
export type Entry = { events: readonly ModuleEvent[]; line: string | null; story: boolean; /** Its place in the history. */ seq?: number; /** What was read from the reply itself, without what the rules made of it. */ ops?: readonly Operation[] };
export const MOMENTS = ['place', 'self', 'thing', 'learned', 'agreed', 'contact', 'thread'] as const;
/** Something the character lived through or came to know, for the journal (journal.ts). `who`: whom it is about or who was with them; `place`: where they were. */
export type Moment = { id: string; at: string | null; kind: (typeof MOMENTS)[number]; text: string; who: string[]; thing: string | null; place: string | null; source: Source };

/** Things in the first version of their module are held by an "actor" or an "item". */
const howOf = (kind: string): How => (kind === 'actor' ? 'carried' : kind === 'item' ? 'in' : kind as How);
const onPerson = (h: Holder) => !!h && (howOf(h.kind) === 'carried' || howOf(h.kind) === 'worn');
const inThing = (h: Holder) => !!h && (howOf(h.kind) === 'in' || howOf(h.kind) === 'on');
type Lent = { to: string; by: string; until?: number };

// ---------- the history, read once ----------
type Last = { to: Holder; lent: Lent | null };
export type Trail = {
    source: (key: string) => Source | null;
    /** Where the character last knew a thing to be. */
    last: ReadonlyMap<string, Last>;
    /** Where a thing went, as far as they know, newest first. */
    moves: (item: string) => Array<{ to: Holder; source: Source }>;
    /** Who has been where they were, in the light, and when that was last so (null: the story does not say when it began). */
    met: ReadonlyMap<string, string | null>;
    /** What became of an agreement they are part of, oldest first. */
    deals: (id: string) => readonly Change[];
    /** What changed about the character, newest first. */
    changes: Change[];
    /** What they lived through, in the order it came. */
    moments: Moment[];
    /** What was said in public, as it reached them: the change it came with, and where they were then. */
    heard: ReadonlyMap<string, { source: Source; here: string | null }>;
    /** Threads and plans of the story that a reply said in so many words. What the campaign set is not among them. */
    told: ReadonlySet<string>;
};
type Deal = { id: string; parties: string[]; closed: string | null; terms: string[]; history: Array<{ at: string; who: string | null; what: string }> };
type Meter = { id: string; name: string; min: number; max: number; hidden: boolean; private: boolean; scope: string; unit: string; bands: Array<{ atLeast: number; text: string }> };
const FIELD = { mood: 'Mood', posture: 'Posture', activity: 'Doing', appearance: 'Looks' } as const;
const PERSON_FIELDS = [...Object.keys(FIELD), 'description'] as Array<keyof Details>;
const capital = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);
const bandText = (d: Meter, v: number) => [...d.bands].reverse().find(b => v >= b.atLeast)?.text ?? null;

/** `you` is null when nobody is played: then only what made things so is read. */
export function readTrail(r: R, bundle: Bundle, you: string | null, entries: Iterable<Entry>): Trail {
    const heard = new Map<string, { source: Source; here: string | null }>();
    const sources = new Map<string, Source>(), last = new Map<string, Last>(), moves = new Map<string, Array<{ to: Holder; source: Source }>>(), changes: Change[] = [], told = new Set<string>(), threads = new Map<string, string>();
    let moments: Moment[] = [];
    const truth = new Map<string, Last & { away: boolean }>(), where = new Map<string, string | null>(), light = new Map<string, { own?: string; now?: string }>();
    const people = new Map<string, Details>(), met = new Map<string, string | null>(), rooms = new Map<string, boolean>(), deals = new Map<string, { was: Deal; steps: Change[] }>(), pairs = new Map<string, { status: string; firsts: string[] }>(), dates = new Map<string, string>(), ties = new Map<string, string>(), meters = new Map<string, number>(), facts = new Map<string, string>();
    const name = (m: 'actor' | 'item' | 'place', id: string) => r.has(m) ? r.select<Named | null>(m, 'get', id)?.name ?? null : null;
    const defs = new Map(r.has('meter') ? r.select<Meter[]>('meter', 'defs').map(d => [d.id, d]) : []);
    const start = startOf(r, bundle), titles = new Map(r.has('goal') ? r.select<Array<{ id: string; title: string }>>('goal', 'goals').map(g => [g.id, g.title]) : []);
    /** The place people are in on the way, and where they were last headed. */
    let road: string | null = null, toward: string | null = null;
    let minute = 0, near: string[] = [];
    const said = (to: Holder, from: Holder, item: string): string | null => {
        const it = name('item', item); if (!it || !to) return null;
        const how = howOf(to.kind), into = name(how === 'place' ? 'place' : how === 'in' || how === 'on' ? 'item' : 'actor', to.id);
        if (onPerson(to) && to.id === you) return how === 'worn' ? `Put on the ${it}` : from?.id === you && howOf(from.kind) === 'worn' ? `Took off the ${it}` : from && onPerson(from) && from.id !== you ? `Got the ${it} from ${name('actor', from.id) ?? 'someone'}` : `Took the ${it}`;
        if (!into) return null;
        return onPerson(to) ? `Passed the ${it} to ${into}` : how === 'place' ? `Left the ${it} in ${into}` : `Put the ${it} ${how} the ${into}`;
    };
    /** One place to talk in (a seat and its room), asked once of each pair. */
    const together = (a: string, b: string | null) => { if (a === b || !b) return a === b; const k = `${a} ${b}`; let is = rooms.get(k); if (is === undefined) rooms.set(k, is = name('place', a) !== null && name('place', b) !== null && r.select<string>('place', 'relation', a, b) === 'same'); return is; };
    let step = 0;
    for (const e of entries) {
        let looked = false; const first = moments.length; step = e.seq ?? step + 1;
        // Who was with them, for what has happened since they came to where they are: one change can hold several days.
        let settled = first;
        const settle = () => {
            const here = you && where.get(you);
            if (looked) near = here && ![...light.values()].some(l => (l.now ?? l.own) === 'dark') ? [...where].flatMap(([who, at]) => (who !== you && together(here, at) ? [who] : [])) : [];
            for (const who of near) met.set(who, start && addMinutes(start, minute));
            for (let i = Math.min(settled, moments.length); i < moments.length; i++) if (moments[i]!.kind !== 'contact') moments[i] = { ...moments[i]!, who: [...new Set([...moments[i]!.who, ...near])] };
            settled = moments.length;
        };
        const src = (time = false): Source => ({ line: time ? null : e.line, story: e.story, time, at: start && addMinutes(start, minute) });
        const moment = (kind: Moment['kind'], text: string, more: { who?: Array<string | null | undefined>; thing?: string; source?: Source; about?: string } = {}) => { if (you) { const source = more.source ?? src(); moments.push({ id: `${step}.${moments.length - first}${more.about ? `:${more.about}` : ''}`, at: source.at, kind, text, who: [...new Set((more.who ?? []).filter((x): x is string => !!x && x !== you))], thing: more.thing ?? null, place: where.get(you) ?? null, source }); } };
        const mine = (text: string | null, source: Source, thing?: string, who: Array<string | undefined> = []) => { if (text) { changes.push({ at: source.at, text, source }); moment(thing ? 'thing' : 'self', text, { source, who, ...(thing ? { thing } : {}) }); } };
        /** Was this said in the reply itself? */
        const said_ = (kind: string, words: string) => e.story && !!e.ops?.some(o => o.kind === kind && Object.values(o.payload as object).some(v => typeof v === 'string' && v.trim().toLowerCase() === words.trim().toLowerCase()));
        const other = (id: string) => name('actor', id) ?? 'someone who is gone';
        const learn = (item: string, source: Source) => {
            const now = truth.get(item)!, was = last.get(item);
            last.set(item, { to: now.to, lent: now.lent });
            if (was && was.to?.id === now.to?.id && was.to?.kind === now.to?.kind) return;
            moves.set(item, [...moves.get(item) ?? [], { to: now.to, source }]);
        };
        const reading = (who: string, id: string, v: number, time: boolean) => {
            const key = `meter:${who}:${id}`, was = meters.get(key), d = defs.get(id);
            if (was === v) return;
            meters.set(key, v);
            const words = d && bandText(d, v);
            // What someone's state is called is what changes for them; the source is what last changed the words, or the number where there are none.
            if (was === undefined || !d || !d.bands.length || bandText(d, was) !== words) {
                sources.set(key, src(time));
                if (who === you && d && !d.hidden && words && was !== undefined) mine(`${d.name}: ${words}`, src(time));
            }
        };
        for (const ev of e.events) {
            const d = ev.data as Record<string, any>;
            // A payment, and a post going up or being set to. What time brings (a bill, a post at its time, a payout nobody asked for, which the platform's memo calls so) came with time.
            const timed = e.events.some(x => x.type === 'clock.advanced' || x.type === 'clock.set');
            if (ev.type.startsWith('money.') && Array.isArray(d['ledger'])) for (const l of d['ledger'] as Array<{ at: string; account: string; cents: number; memo: string }>) sources.set(`money:${l.account}:${l.at}:${l.cents}:${l.memo}`, { ...src(), at: l.at, ...(ev.type === 'money.passed' || (timed && / payout$/.test(l.memo)) ? { line: null, time: true } : {}) });
            if (ev.type === 'media.changed') {
                for (const [id, p] of Object.entries((d['projects'] ?? {}) as Record<string, { release: { at: string } | null } | null>)) if (p?.release && !sources.has(`post:${id}`)) { const due = timed && !!dates.get(`dated:${id}`); sources.set(`post:${id}`, { ...src(due), at: p.release.at }); }
                if (d['dated']) for (const [id, x] of Object.entries(d['dated'] as Record<string, { set: string }>)) if (dates.get(`dated:${id}`) !== x.set) { dates.set(`dated:${id}`, x.set); sources.set(`dated:${id}`, src()); }
            }
            switch (ev.type) {
                case 'clock.advanced': minute += d['minutes']; break;
                case 'clock.set': minute = d['minute']; break;
                case 'environment.lit': light.set(d['place'], { ...light.get(d['place']), [d['own'] ? 'own' : 'now']: d['light'] }); looked = true; break;
                case 'environment.visited': for (const p of d['reset'] as string[]) { const own = light.get(p)?.own; light.set(p, own ? { own } : {}); } looked = true; break;
                case 'environment.forgot': light.delete(d['place']); break;
                case 'place.entered': { const was = where.get(d['actor']); if (d['actor'] === you && was !== d['place']) settle(); where.set(d['actor'], d['place']); looked = true; if (d['actor'] === you && was !== d['place']) { const n = name('place', d['place']); if (d['place'] === road) moment('place', `Set out for ${toward ?? 'somewhere'}`); else if (n) moment('place', was === undefined ? `At ${n}` : `Came to ${n}`); } break; }
                case 'place.created': if (d['sort'] === ON_THE_WAY) road = d['id']; break;
                case 'travel.under_way': toward = name('place', d['to']); break;
                case 'place.left': if (d['actor'] === you) settle(); where.set(d['actor'], null); looked = true; break;
                case 'item.created': case 'item.moved': {
                    const made = ev.type === 'item.created', id: string = made ? d['id'] : d['item'], was = truth.get(id), to: Holder = made ? d['holder'] ?? null : d['to'], from: Holder = made ? null : was?.to ?? d['from'] ?? null;
                    const lent: Lent | null = made ? null : d['lent'] === false ? null : d['lent'] ?? (was?.lent && !(onPerson(to) && to!.id === was.lent.by) ? was.lent : null);
                    truth.set(id, { to, lent, away: made ? false : d['hands'] === 0 }); looked = true;
                    sources.set(`thing:${id}`, src());
                    // Theirs to know: what goes from their hands or into them. An outfit pick is not known until the story shows it.
                    if (you && !(made ? d['tentative'] : d['tentative'] && typeof d['tentative'] === 'object') && ((onPerson(from) && from!.id === you) || (onPerson(to) && to!.id === you))) { learn(id, src()); if (!made) mine(said(to, from, id), src(), id, [onPerson(to) ? to!.id : undefined, onPerson(from) ? from!.id : undefined]); }
                    break;
                }
                case 'item.removed': truth.delete(d['id']); for (const c of d['contents'] as string[]) { const t = truth.get(c); if (t) truth.set(c, { ...t, to: d['to'] }); } looked = true; break;
                case 'person.changed': {
                    const was = people.get(d['who']), now = d['details'] as Details;
                    people.set(d['who'], now);
                    for (const k of PERSON_FIELDS) if ((was?.[k] ?? '') !== (now[k] ?? '')) { sources.set(`person:${d['who']}:${k}`, src()); if (d['who'] === you && now[k] && k in FIELD) mine(`${FIELD[k as keyof typeof FIELD]}: ${now[k]}`, src()); }
                    break;
                }
                case 'meter.changed': reading(d['owner'], d['meter'], d['value'], false); break;
                case 'meter.passed': for (const [who, vals] of Object.entries(d['values'] as Record<string, Record<string, number>>)) for (const [id, v] of Object.entries(vals)) reading(who, id, v, true); break;
                case 'mark.set': if (!sources.has(`mark:${d['id']}`) && d['on'].kind === 'actor' && d['on'].id === you) mine(capital([d['what'], d['where']].filter(Boolean).join(', ')), src()); sources.set(`mark:${d['id']}`, src()); break;
                case 'trait.set': sources.set(`trait:${d['who']}:${d['group']}:${d['name']}`, src()); if (d['who'] === you && d['trait']) mine(`${capital(d['name'])}: ${d['trait'].value}`, src()); break;
                case 'trait.developed': sources.set(`core:${d['who']}`, src()); break;
                case 'physique.set': sources.set(`body:${d['who']}`, src()); break;
                case 'profile.personSet': sources.set(`about:${d['who']}`, src()); break;
                case 'cycle.set': sources.set(`cycle:${d['id']}`, src()); break;
                case 'knowledge.fact_set': {
                    // Learning it, or its words changing, is where it came from; bookkeeping on it is not.
                    const now = JSON.stringify([d['name'], d['knownBy'] === 'all' || (d['knownBy'] as string[]).includes(you ?? '')]);
                    if (facts.get(d['id']) === now) break;
                    const knew = facts.has(d['id']) && (JSON.parse(facts.get(d['id'])!) as [string, boolean])[1], knows = (JSON.parse(now) as [string, boolean])[1], how = you ? (d['learned'] as Record<string, { from?: string }> | undefined)?.[you] : undefined;
                    facts.set(d['id'], now); sources.set(`fact:${d['id']}`, src());
                    // Words put right by hand were never otherwise; what everyone knows is news only when the story says it.
                    if (knows && e.events.some(x => x.type === 'knowledge.gone')) moments = moments.map(m => (m.id.endsWith(`:fact:${d['id']}`) ? { ...m, text: d['name'] } : m));
                    else if (knows && (d['knownBy'] !== 'all' || e.story) && (!knew || e.story)) moment('learned', d['name'], { who: [d['about'], how?.from], about: `fact:${d['id']}` });
                    break;
                }
                case 'knowledge.fact_removed': moments = moments.filter(m => !m.id.endsWith(`:fact:${d['id']}`)); break;
                case 'story.threadSet': {
                    const was = threads.get(d['id']); threads.set(d['id'], `${d['status']} ${d['title']}`);
                    if (was === undefined && said_('story.thread', d['title'])) { told.add(d['id']); sources.set(`thread:${d['id']}`, src()); moment('thread', d['title']); }
                    else if (told.has(d['id']) && was !== undefined && !was.startsWith(`${d['status']} `) && !d['droppedBy']) moment('thread', `${d['title']}: ${d['status'] === 'done' ? 'settled' : d['status'] === 'dropped' ? 'let go' : 'open again'}`);
                    break;
                }
                case 'schedule.added': if (said_('schedule.add', d['name'])) { told.add(d['id']); sources.set(`plan:${d['id']}`, src()); moment('agreed', `Planned: ${d['name']}`); } break;
                case 'text.sent': {
                    sources.set(`text:${d['id']}`, src());
                    const from = d['from'] as Party, to = d['to'] as Party, sent = sameParty(r, from, { actor: you ?? '' });
                    if (you && (sent || sameParty(r, to, { actor: you }))) moment('contact', `${sent ? `You wrote to ${nameOf(r, to)}` : `${nameOf(r, from)} wrote`}: ${d['text']}`, { source: { ...src(), at: d['at'] }, who: ['actor' in from ? from.actor : null, 'actor' in to ? to.actor : null] });
                    break;
                }
                case 'phone.call_set': {
                    const new_ = !sources.has(`call:${d['id']}`), from = d['from'] as Party, to = d['to'] as Party, out = sameParty(r, from, { actor: you ?? '' });
                    if (new_ || d['status'] === 'connected') sources.set(`call:${d['id']}`, src());
                    if (you && new_ && (out || (d['reached'] && sameParty(r, to, { actor: you })))) moment('contact', out ? `You called ${nameOf(r, to)}` : `${nameOf(r, from)} called`, { who: ['actor' in from ? from.actor : null, 'actor' in to ? to.actor : null] });
                    break;
                }
                case 'consent.deal_set': {
                    if (!you || !(d['parties'] as string[]).includes(you)) break;
                    const now = d as Deal, had = deals.get(now.id), steps = had?.steps ?? [], s = src(), nameOf = (id: string) => (id === you ? 'You' : name('actor', id) ?? 'Someone who is gone');
                    const add = (text: string) => { steps.push({ at: now.history.at(-1)?.at ?? s.at, text, source: s }); moment('agreed', `${d['name']}: ${text}`, { who: d['parties'] }); };
                    const last = now.history.at(-1), new_ = JSON.stringify(last) !== JSON.stringify(had?.was.history.at(-1)) || now.history.length !== had?.was.history.length;
                    const more = now.terms.filter(t => !had?.was.terms.includes(t)), less = (had?.was.terms ?? []).filter(t => !now.terms.includes(t));
                    if (had?.was.closed && !now.closed) add('It was opened again');
                    else if (new_ && last) {
                        const w = last.who ? nameOf(last.who) : '';
                        add(/^proposed/.test(last.what) ? `${w} proposed it${more.length ? `: ${more.join('; ')}` : ''}` : /terms/.test(last.what) ? `${w ? `${w} changed the terms` : 'The terms changed'}${more.length ? `. New: ${more.join('; ')}` : ''}${less.length ? `. Taken out: ${less.join('; ')}` : ''}`
                            : /impaired/.test(last.what) ? `${w === 'You' ? 'Your' : `${w}'s`} yes has to be asked again` : last.what === 'withdrew' ? `${w} withdrew` : last.what === 'done' ? 'It was carried out' : last.what === 'cancelled' ? 'It was called off' : `${w} said ${last.what.replace('answered ', '')}`);
                    }
                    deals.set(now.id, { was: now, steps });
                    break;
                }
                case 'consent.permit_set': if (!sources.has(`permit:${d['id']}`)) sources.set(`permit:${d['id']}`, src()); break;
                case 'consent.limit_set': sources.set(`limit:${d['id']}`, src()); break;
                case 'relation.pair_set': {
                    const was = pairs.get(d['key']), firsts = (d['firsts'] as Array<{ what: string }>).map(f => f.what);
                    const with_ = you && (d['a'] === you || d['b'] === you) ? (d['a'] === you ? d['b'] : d['a']) as string : null;
                    if (was?.status !== d['status']) { sources.set(`pair:${d['key']}`, src()); if (with_ && d['status']) moment('agreed', `You and ${other(with_)}: ${d['status']}`, { who: [with_] }); }
                    for (const f of d['firsts'] as Array<{ what: string; before: boolean }>) if (!was?.firsts.includes(f.what)) { sources.set(`first:${d['key']}:${f.what}`, src()); if (with_ && !f.before) moment('agreed', `${f.what}, with ${other(with_)}`, { who: [with_] }); }
                    pairs.set(d['key'], { status: d['status'], firsts }); break;
                }
                case 'relation.tie_set': if (d['from'] === you && ties.get(d['to']) !== d['summary']) { ties.set(d['to'], d['summary']); sources.set(`tie:${d['to']}`, src()); } break;
                case 'goal.asked': {
                    sources.set(`${d['status'] === 'open' ? 'ask' : 'answer'}:${d['id']}`, src());
                    if (!you || (d['who'] !== you && d['to'] !== you)) break;
                    const what = titles.get(d['goal']) ?? 'something that is over', mine_ = d['who'] === you, him = other(mine_ ? d['to'] : d['who']);
                    const words: Record<string, string> = { open: mine_ ? `You asked ${him}: ${what}` : `${him} asked you: ${what}`, yes: `${mine_ ? him : 'You'} said yes: ${what}`, no: `${mine_ ? him : 'You'} said no: ${what}` };
                    if (words[d['status']]) moment('agreed', words[d['status']]!, { who: [d['who'], d['to']] });
                    break;
                }
                case 'city.happened': case 'city.newsAdded': case 'city.reported': heard.set(ev.type === 'city.reported' ? d['id'] : heardKey(d['at'], d['headline'] ?? d['text']), { source: src(timed), here: (you && where.get(you)) || null }); break;
                case 'city.weeksLived': for (const l of d['lived'] as Array<{ at: string; text: string }>) heard.set(heardKey(l.at, l.text), { source: { ...src(true), at: l.at }, here: null }); break;
                case 'goal.set': { const now = JSON.stringify([d['at'], d['agreed']]); if (dates.get(d['id']) !== now) { dates.set(d['id'], now); sources.set(`goal:${d['id']}`, src()); } break; }
                case 'knowledge.believed': if (!sources.has(`belief:${d['id']}`) && d['who'] === you && !d['outdated']) moment('learned', `You ${d['certainty'] === 'suspects' ? 'suspect' : d['certainty'] === 'sure' ? 'are sure' : 'think'}: ${d['name']}`, { who: [d['from']] }); sources.set(`belief:${d['id']}`, src()); break;
            }
        }
        // What lies where they are, or is openly held there, they see. While any place is dark that is not relied on.
        const here = you && where.get(you);
        settle();
        if (!looked || !here || [...light.values()].some(l => (l.now ?? l.own) === 'dark')) continue;
        for (const [id, t] of truth) if (t.to && !t.away && (howOf(t.to.kind) === 'place' ? t.to.id === here : howOf(t.to.kind) === 'carried' && t.to.id !== you && where.get(t.to.id) === here)) {
            const was = last.get(id);
            if (!was || was.to?.id !== t.to.id || was.to.kind !== t.to.kind || was.lent !== t.lent) learn(id, src());
        }
    }
    return { source: k => sources.get(k) ?? null, last, met, moves: id => [...moves.get(id) ?? []].reverse(), deals: id => deals.get(id)?.steps ?? [], changes: changes.reverse(), moments, heard, told };
}
export const since = (bundle: Bundle, m: string, major: number, minor = 0) => { const v = bundle.find(x => x.id === m)?.version.split('.').map(Number); return !!v && (v[0]! > major || (v[0] === major && v[1]! >= minor)); };
/** When the story began; null when it never said, or its clock only counts minutes. */
function startOf(r: R, bundle: Bundle): string | null {
    const at = since(bundle, 'clock', 2) ? r.select<string>('clock', 'start') : null;
    return at === STORY_START ? null : at;
}

// ---------- things ----------
/** Something the player's character might do with a thing: whether they can, and if not why, in words they may read. */
export type ThingAct = { act: 'give' | 'take' | 'drop' | 'wear' | 'remove' | 'stow' | 'lend' | 'return'; to: Named | null; ok: boolean; why: string | null };
export type Loan = { to: Named; by: Named; until: string | null };
export type ThingKnown = {
    id: string; name: string; sort: string; detail: string; condition: string; count: number; unit: string;
    /** Null when it is nobody's, and when it belongs to someone they cannot see: nothing tells the two apart. */
    owner: Named | null;
    /** Where it is, nearest first: in the box, on the shelf, in the lounge. Out of sight: where they last knew it to be. */
    where: Step[];
    /** Out of sight: only its name, and where they last knew it to be. */
    away: boolean;
    lent: Loan | null;
    /** What they know to be in or on it. */
    holds: Named[];
    /** Worn by them, and under these, the outermost first. */
    under: Named[];
    actions: ThingAct[];
};
export type HeldThing = Pick<ThingKnown, 'id' | 'name' | 'sort' | 'condition' | 'count' | 'unit' | 'owner' | 'where' | 'lent'> & {
    group: 'worn' | 'carried' | 'near' | 'away';
    /** Worn by them: the part of the body, and whether something else lies over it. */
    area: string | null; covered: boolean;
};
const AREA: Readonly<Record<string, string>> = { head: 'Head', chest: 'Upper body', waist: 'Upper body', back: 'Upper body', arms: 'Upper body', hands: 'Hands', hips: 'Lower body', legs: 'Lower body', feet: 'Feet' };
const AREAS = ['Head', 'Upper body', 'Lower body', 'Hands', 'Feet', 'Other'];
const BOX = /\b(bags?|backpack|purse|wallet|box|crate|basket|case|suitcase|chest|locker|drawer|cupboard|cabinet|wardrobe|safe|trunk|bin|jar|pouch|satchel|tin|envelope)\b/i;
type View = { world: WorldView; scene: SceneView | null };
export type Hand = { e: Eyes; trail: Trail };

const zonesOf = (r: R, i: Item) => (r.has('clothing') ? r.select<string[]>('clothing', 'zonesOf', i) : []);
const wornBy = (e: Eyes, who: string) => e.all.filter(i => i.holder?.kind === 'worn' && i.holder.id === who && !i.tentative);
/** What they wear over this, the outermost first. */
function over(e: Eyes, i: Item): Item[] {
    const zones = zonesOf(e.r, i);
    return wornBy(e, e.you).filter(o => o.id !== i.id && depth(o) > depth(i) && zonesOf(e.r, o).some(z => zones.includes(z))).sort((a, b) => depth(b) - depth(a));
}
/** Theirs, lent by them or borrowed by them. */
const concerns = (i: Item, you: string) => i.owner === you || i.lent?.by === you || i.lent?.to === you;
const isAway = (e: Eyes, i: Item) => concerns(i, e.you) && !e.knows(i);

/** Where they last knew it to be, link by link; empty when they never knew. */
function lastPath({ e, trail }: Hand, id: string): Step[] {
    const out: Step[] = [], seen = new Set([id]);
    for (let at = trail.last.get(id)?.to ?? null; at && out.length < 20;) {
        const how = howOf(at.kind);
        const n = how === 'place' ? (e.found(at.id) ? e.get(at.id) : null) : inThing(at) ? e.byId.get(at.id) : e.actors.find(a => a.id === at!.id);
        if (!n || seen.has(n.id)) break;
        out.push({ id: n.id, name: n.name, how }); seen.add(n.id);
        if (!inThing(at)) break;
        const box = e.byId.get(at.id)!;
        at = e.knows(box) ? box.holder : trail.last.get(at.id)?.to ?? null;
    }
    return out;
}
function truePath(v: View, i: Item, byId: ReadonlyMap<string, Item>): Step[] {
    const known = new Map([...v.world.entities, ...v.world.places].map(x => [x.id, x.name])), out: Step[] = [];
    for (let h = i.holder; h && known.has(h.id) && out.length < 20; h = byId.get(h.id)?.holder ?? null) out.push({ id: h.id, name: known.get(h.id)!, how: howOf(h.kind) });
    return out;
}
function loan(e: Eyes | null, l: Lent | null | undefined): Loan | null {
    if (!e || !l || (l.to !== e.you && l.by !== e.you)) return null;
    const who = (id: string) => ({ id, name: e.actors.find(a => a.id === id)?.name ?? 'someone' }), start = startOf(e.r, e.bundle);
    return { to: who(l.to), by: who(l.by), until: l.until !== undefined && start ? addMinutes(start, l.until) : null };
}

/** One thing out of a view (characterView's, or the owner's of a story without a character). `h` is null in the second. */
export function knownThing(r: R, v: View, h: Hand | null, id: string): ThingKnown | null {
    const all = h?.e.all ?? (r.has('item') ? r.select<Item[]>('item', 'all') : []), byId = h?.e.byId ?? new Map(all.map(i => [i.id, i])), i = byId.get(id);
    if (!i) return null;
    if (!v.world.entities.some(x => x.id === id && x.kind === 'item')) {
        if (!h || !isAway(h.e, i)) return null;
        const where = lastPath(h, id);
        return { id, name: i.name, sort: i.sort ?? '', detail: '', condition: '', count: 1, unit: '', owner: i.owner === h.e.you ? h.e.self : null, where, away: true, lent: loan(h.e, h.trail.last.get(id)?.lent), holds: [], under: [], actions: actsAway(h.e, where) };
    }
    const names = new Map(v.world.entities.map(x => [x.id, x.name])), where = truePath(v, i, byId);
    return {
        id, name: i.name, sort: i.sort ?? '', detail: i.detail ?? '', condition: i.condition ?? '', count: i.qty ?? 1, unit: i.unit ?? '',
        owner: i.owner && names.has(i.owner) ? { id: i.owner, name: names.get(i.owner)! } : null, where, away: false, lent: loan(h?.e ?? null, i.lent),
        holds: v.world.entities.filter(x => x.kind === 'item' && x.holder === id).map(x => ({ id: x.id, name: x.name })),
        under: h && where[0]?.how === 'worn' && where[0].id === h.e.you ? over(h.e, i).map(o => ({ id: o.id, name: o.name })) : [],
        actions: actsOn(h?.e ?? null, v, i, where),
    };
}

const not = (act: ThingAct['act'], why: string): ThingAct[] => [{ act, to: null, ok: false, why }];
const can = (act: ThingAct['act'], to: Named | null = null): ThingAct => ({ act, to: to && { id: to.id, name: to.name }, ok: true, why: null });
const within = (e: Eyes, end: Step | undefined) => !!end && (end.how === 'place' ? end.id === e.at : end.id === e.you);
/** Something put away where they are can be looked for. Whether it is still there is found out by looking, not here. */
function actsAway(e: Eyes, where: Step[]): ThingAct[] {
    if (!where.length) return not('take', 'You do not know where it is.');
    if (!within(e, where.at(-1)) || !inThing({ kind: where[0]!.how, id: '' })) return not('take', 'It is not here.');
    const shut = where.find(s => s.how === 'in' && e.byId.get(s.id)?.open === false);
    return shut ? not('take', `The ${shut.name} is shut. Open it in the story.`) : [can('take')];
}
function actsOn(e: Eyes | null, { scene, world }: View, i: Item, where: Step[]): ThingAct[] {
    const at = where[0];
    if (!e || !scene) return not('take', 'The story has not said who you play.');
    if (!at) return not('take', 'It is not known where it is.');
    const { people } = scene, v2 = e.v2('item'), end = where.at(-1)!;
    if (at.how === 'in' || at.how === 'on') {
        if (onPerson({ kind: end.how, id: end.id }) && end.id !== e.you) return not('take', `${end.name} has it. Ask for it in the story.`);
        if (!v2) return not('take', `It is ${at.how} the ${at.name}. Take it in the story.`);
        if (!within(e, end)) return not('take', 'It is out of reach.');
        return actsAway(e, where);
    }
    if (at.how === 'place') return at.id === e.at ? [can('take')] : not('take', 'It is out of reach.');
    if (at.id !== e.you) return not('take', `${at.name} has it. Ask for it in the story.`);
    const list = (xs: Item[]) => xs.map(x => `the ${x.name}`).join(', then ');
    if (at.how === 'worn' && v2) { const o = over(e, i); return o.length ? not('remove', `Take off ${list(o)} first.`) : [can('remove')]; }
    const out = people.length ? people.map(p => can('give', p)) : not('give', 'Nobody is here to give it to.');
    if (v2) {
        if (i.lent?.to === e.you) { const by = people.find(p => p.id === i.lent!.by); out.unshift(...by ? [can('return', by)] : not('return', 'Whoever lent it to you is not here.')); }
        else if (i.owner === e.you) out.push(...people.map(p => can('lend', p)));
        const layer = layerOf(i), zones = zonesOf(e.r, i);
        if (layer || zones.length || STAYS_ON.test(`${i.name} ${i.sort}`)) {
            const same = wornBy(e, e.you).filter(o => layer && layerOf(o) === layer), first = [...over(e, i), ...same];
            out.push(...first.length ? not('wear', `To put it on, take off ${list(first)} first.`) : [can('wear')]);
        }
        const inside = (box: Item) => e.chain(box).some(x => x.id === i.id);
        for (const x of world.entities) {
            const box = x.kind === 'item' ? e.byId.get(x.id)! : null;
            if (!box || box.open === false || inside(box) || !(box.open !== undefined || box.capacity !== undefined || BOX.test(`${box.name} ${box.sort}`) || e.all.some(o => o.holder?.kind === 'in' && o.holder.id === box.id && e.knows(o)))) continue;
            const outer = e.chain(box).at(-1)!.holder;
            if (outer && (howOf(outer.kind) === 'place' ? outer.id === e.at : outer.id === e.you)) out.push(can('stow', box));
        }
    }
    out.push(can('drop'));
    return out;
}

export type Spot = Step;
/** Where a thing can be said to be by hand (P10.3-1). Only what they know of; whether it fits there is the engine's to say. */
export function spotsFor(r: R, v: View, h: Hand | null, id: string, known: ReadonlyArray<{ id: string | null; name: string }>, places: readonly Named[]): Spot[] {
    const all = h?.e.all ?? (r.has('item') ? r.select<Item[]>('item', 'all') : []), byId = new Map(all.map(i => [i.id, i])), out = new Map<string, Spot>(), you = h?.e.self ?? null;
    const put = (how: How, n: Named) => { const k = `${how} ${n.id}`; if (!out.has(k)) out.set(k, { id: n.id, name: n.name, how }); };
    const inside = (x: Item) => { const seen = new Set<string>(); for (let i: Item | undefined = x; i && !seen.has(i.id); i = i.holder && inThing(i.holder) ? byId.get(i.holder.id) : undefined) { if (i.id === id) return true; seen.add(i.id); } return false; };
    if (you) { put('carried', you); put('worn', you); }
    for (const p of [...v.scene?.people ?? [], ...v.world.entities.filter(e => e.kind === 'actor'), ...known.filter((k): k is Named => k.id !== null)]) put('carried', p);
    if (v.scene?.place) put('place', v.scene.place);
    for (const p of [...v.world.places, ...places]) put('place', p);
    for (const x of v.world.entities) {
        const box = x.kind === 'item' ? byId.get(x.id) : undefined; if (!box || inside(box)) continue;
        const holds = (how: How) => v.world.entities.some(o => o.kind === 'item' && o.holder === box.id && howOf(byId.get(o.id)?.holder?.kind ?? '') === how);
        if (box.open !== undefined || box.capacity !== undefined || BOX.test(`${box.name} ${box.sort}`) || holds('in')) put('in', x);
        if (holds('on') || /\b(table|desk|counter|shelf|shelves|bench|chair|sofa|couch|bed|tray|rack)\b/i.test(`${box.name} ${box.sort}`)) put('on', x);
    }
    return [...out.values()];
}

/** Everything they can tell about: on them, in sight, and theirs elsewhere. Worn things from the skin out. */
export function inventory(v: View, h: Hand): HeldThing[] {
    const { e } = h, out: Array<HeldThing & { d: number }> = [];
    for (const i of e.all) {
        const t = v.world.entities.some(x => x.id === i.id) || isAway(e, i) ? knownThing(e.r, v, h, i.id) : null;
        if (!t) continue;
        const end = t.where.at(-1), worn = t.where[0]?.how === 'worn' && t.where[0].id === e.you, zones = worn ? zonesOf(e.r, i) : [];
        const group = t.away ? 'away' : worn ? 'worn' : end && end.how !== 'place' && end.id === e.you ? 'carried' : 'near';
        out.push({ id: t.id, name: t.name, sort: t.sort, condition: t.condition, count: t.count, unit: t.unit, owner: t.owner, where: t.where, lent: t.lent, group, area: worn ? AREA[zones[0] ?? ''] ?? 'Other' : null, covered: worn && !e.shows(i, e.you), d: depth(i) });
    }
    const area = (t: HeldThing) => AREAS.indexOf(t.area ?? 'Other');
    return out.sort((a, b) => (a.group === 'worn' && b.group === 'worn' ? area(a) - area(b) || a.d - b.d : 0) || a.name.localeCompare(b.name)).map(({ d: _d, ...t }) => t);
}
/** Where a thing went, as far as they know, in words. */
export function thingHistory({ e, trail }: Hand, id: string): Change[] {
    return trail.moves(id).slice(0, 20).flatMap(m => {
        if (!m.to) return [];
        const how = howOf(m.to.kind), n = how === 'place' ? (e.found(m.to.id) ? e.get(m.to.id) : null) : inThing(m.to) ? e.byId.get(m.to.id) : e.actors.find(a => a.id === m.to!.id);
        if (!n) return [];
        return [{ at: m.source.at, source: m.source, text: how === 'worn' ? `Worn by ${n.name}` : how === 'carried' ? `With ${n.name}` : how === 'on' ? `On the ${n.name}` : `In ${how === 'in' ? 'the ' : ''}${n.name}` }];
    });
}

// ---------- people ----------
/** One thing known about someone, in words. `private`: kept folded until asked for. `how`: how the character knows it (null: about themself). */
export type PersonFact = { id: string; part: 'overview' | 'body' | 'abilities'; group: string; name: string; text: string; how: string | null; since: string | null; used: string | null; private: boolean; source: Source | null };
export type PersonKnown = Named & { self: boolean; /** In sight now; if not, when they were last together. */ here: boolean; met: string | null; facts: PersonFact[]; wearing: Array<Named & { covered: boolean }>; changes: Change[] };
type Mark = { id: string; what: string; where: string; at: string; fluid?: unknown };
type Trait = { value: string; zone?: string };
type Seen = { id: string; text: string; how: string | null; from: string | null; at: string };
const SECRET = new Set(['hips', 'chest']);
const BODY: Readonly<Record<string, string>> = {
    height: 'Height', weight: 'Weight', chest: 'Chest', bust: 'Bust', underbust: 'Under bust', waist: 'Waist', hips: 'Hips', thigh: 'Thigh', arm: 'Arm', inseam: 'Inseam', handLength: 'Hand length', palmWidth: 'Palm width',
    fingerLoop: 'Finger loop', thighWidth: 'Thigh width', thighDepth: 'Thigh depth', flaccidLength: 'Length, soft', flaccidCirc: 'Girth, soft', erectLength: 'Length, erect', erectCirc: 'Girth, erect',
};
export const LEARNED: Readonly<Record<string, string>> = { saw: 'You saw it', overheard: 'You overheard it', heard: 'You heard it', read: 'You read it', guessed: 'You guessed it', guess: 'You guess so', assumes: 'You assume so', remembers: 'You remember it', felt: 'You felt it', told: 'You were told' };
const size = (field: string, v: number) => {
    if (field === 'weight') return `${Math.round(v)} kg (${Math.round(v / 0.45359237)} lb)`;
    const inches = v / 25.4;
    if (field === 'height') { const i = Math.round(inches); return `${Math.round(v / 10)} cm (${Math.floor(i / 12)} ft ${i % 12} in)`; }
    return `${Math.round(v) / 10} cm (${Math.round(inches * 2) / 2} in)`;
};
const words = (t: string) => new RegExp(`(^|[^\\p{L}\\p{N}])${t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}($|[^\\p{L}\\p{N}])`, 'iu');

/** Someone's page: the character's own in full; someone here with them as they look, and what the character has in mind about them; someone they know who is not here, only the last. Null for anyone else. */
export function knownPerson({ e, trail }: Hand, v: View, id: string, /** Their name, when the character knows them (contacts.ts). */ known: string | null = null): PersonKnown | null {
    const { r, you } = e, self = id === you, seen = v.scene?.people.find(p => p.id === id), apart = !self && !seen && known !== null, who = self ? e.self : seen ?? (apart ? { id, name: known } : null);
    if (!who) return null;
    const has = (m: string) => r.has(m), facts: PersonFact[] = [], dark = v.scene?.light === 'dark';
    const add = (key: string, part: PersonFact['part'], group: string, name: string, text: string | null | undefined, more: Partial<PersonFact> = {}) => { if (text) facts.push({ id: key, part, group, name, text, how: self ? null : 'You see it', since: null, used: null, private: false, source: trail.source(key), ...more }); };
    const d = has('person') ? r.select<Details | null>('person', 'get', id) : null;
    if (self) {
        const field = (k: keyof typeof FIELD) => add(`person:${id}:${k}`, 'overview', 'Now', FIELD[k], d?.[k], { since: d?.[`${k}At`] ?? null });
        field('mood');
        if (has('meter')) {
            const vals = r.select<Record<string, number>>('meter', 'of', id);
            for (const m of r.select<Meter[]>('meter', 'defs')) {
                const n = vals[m.id], key = `meter:${id}:${m.id}`;
                if (n === undefined || m.scope === 'world') continue;
                const log = m.id.startsWith('skill-') && has('skill') ? r.select<{ last?: string } | null>('skill', 'log', id, m.id) : null;
                if (m.id.startsWith('skill-')) add(key, 'abilities', 'Skills', capital(m.name.replace(/^skill: */i, '')), capital(skillBand(n)), { used: log?.last ?? null });
                // A number only where the campaign gave it a meaning: words first, then its unit, then its own range.
                else if (!m.hidden) add(key, 'overview', 'Now', m.name, bandText(m, n) ?? (m.unit ? `${Math.round(n * 10) / 10} ${m.unit}` : `${Math.round(n)} of ${m.max}`), { private: m.private, since: trail.source(key)?.at ?? null });
            }
        }
        field('activity');
        const pose = has('posture') ? r.select<{pose?:string} | null>('posture', 'get', id)?.pose : undefined;
        const posture = currentPosture(d, pose);
        add(`person:${id}:posture`, 'overview', 'Now', FIELD.posture, posture.text, { since: posture.since ?? null });
        field('appearance');
        const about = has('profile') ? r.select<{ age?: number; gender?: string; pronouns?: string; looks?: string } | null>('profile', 'person', id) : null, key = `about:${id}`;
        add(key, 'overview', 'About', 'Age', about?.age ? String(about.age) : null); add(key, 'overview', 'About', 'Gender', about?.gender); add(key, 'overview', 'About', 'Pronouns', about?.pronouns);
        add(`person:${id}:description`, 'body', 'Looks', 'Description', d?.description); add(key, 'body', 'Looks', 'Lasting looks', about?.looks);
        const traits = has('trait') ? r.select<Record<string, Record<string, Trait>>>('trait', 'traitsOf', id) : {};
        for (const [g, all] of Object.entries(traits)) for (const [n, t] of Object.entries(all)) { const body = !!t.zone || /^body$/i.test(g); add(`trait:${id}:${g}:${n}`, body ? 'body' : 'overview', g, capital(n), t.value, { private: body && SECRET.has(t.zone ?? factZone(`${n} ${t.value}`) ?? '') }); }
        if (has('trait')) for (const [n, t] of Object.entries(r.select<{ dev: Record<string, { core: Record<string, string> }> }>('trait', 'state').dev[id]?.core ?? {})) add(`core:${id}`, 'overview', 'Character', capital(n), t || capital(n));
        const body = has('physique') ? r.select<{ values: Record<string, number> } | null>('physique', 'of', id)?.values ?? {} : {};
        for (const [f, label] of Object.entries(BODY)) if (body[f]) add(`body:${id}`, 'body', 'Measurements', label, size(f, body[f]), { private: f !== 'height' && f !== 'weight' });
        if (has('cycle') && e.now) for (const c of r.select<Array<{ id: string; owner: string; name: string }>>('cycle', 'all')) if (c.owner === id) { const p = r.select<{ day: number; phase: { name?: string; text?: string } | null } | null>('cycle', 'phase', c.id, e.now); if (p) add(`cycle:${c.id}`, 'body', 'Now', c.name, [`Day ${p.day}`, p.phase?.name ?? p.phase?.text].filter(Boolean).join(', '), { private: true }); }
    } else if (seen) {
        add(`person:${id}:posture`, 'overview', 'Now', FIELD.posture, seen.posture); add(`person:${id}:activity`, 'overview', 'Now', FIELD.activity, seen.activity); add(`person:${id}:appearance`, 'overview', 'Now', FIELD.appearance, seen.looks);
        if (!dark && has('profile')) add(`about:${id}`, 'overview', 'Looks', 'Lasting looks', r.select<{ looks?: string } | null>('profile', 'person', id)?.looks);
    }
    // How someone out of sight looks now is not known, so nothing of it is said.
    if (has('mark') && !apart) for (const m of r.select<Mark[]>('mark', 'on', 'actor', id)) {
        const zone = factZone(`${m.where} ${m.what}`);
        // Where it is on another must be a part that is known to show; words the rules cannot place are left out.
        if (!self && (!zone || !seesZone(r, you, id, zone))) continue;
        add(`mark:${m.id}`, 'body', 'Now', capital(m.what), m.where ? capital(m.where) : 'On them', { since: m.at, private: self && (!!m.fluid || SECRET.has(zone ?? '')) });
    }
    // What the character has in mind about them. It is all theirs to read, whatever is true.
    if (since(e.bundle, 'knowledge', 1, 1) && e.now) {
        const mind = r.select<{ knows: Seen[]; believes: Seen[]; remembers: Seen[] }>('knowledge', 'viewOf', you, has('scene') ? r.select<string | null>('scene', 'place') : null, e.now);
        const first = who.name.split(' ')[0]!, named = words(first), alone = e.actors.filter(a => a.name.split(' ')[0] === first).length === 1, full = words(who.name);
        for (const [group, all] of [['What you know', mind.knows], ['What you think', mind.believes], ['What you remember', mind.remembers]] as const) for (const s of all) {
            const f = group === 'What you know' ? r.select<{ name: string; about?: string; tags: string[]; zone?: 'chest' } | null>('knowledge', 'fact', s.id) : null, owner = f && bodyOwner(r, f);
            if (owner ? owner !== id : self || !(full.test(s.text) || (alone && named.test(s.text)))) continue;
            const zone = f ? zoneOf(f) : null;
            if (f && owner && (apart ? zone : !showsNow(r, f))) continue;
            const from = s.from && e.actors.find(a => a.id === s.from)?.name;
            add(`${f ? 'fact' : 'belief'}:${s.id}`, f?.zone ? 'body' : 'overview', group, '', s.text, { how: `${LEARNED[s.how ?? ''] ?? 'You know it'}${from ? `${s.how === 'told' || !s.how ? ' by' : ', from'} ${from}` : ''}`, since: s.at, private: SECRET.has(zone ?? '') });
        }
    }
    const wearing = (self ? wornBy(e, id) : dark || apart ? [] : wornBy(e, id).filter(e.knows)).sort((a, b) => depth(b) - depth(a)).map(i => ({ id: i.id, name: i.name, covered: self && !e.shows(i, id) }));
    return { id, name: who.name, self, here: !apart, met: self || seen ? null : trail.met.get(id) ?? null, facts, wearing, changes: self ? trail.changes.slice(0, 30) : [] };
}
