/* eslint-disable @typescript-eslint/no-explicit-any -- v1's fan records, checked field by field as v1 checked them */
// Fans (Continuum Next 0.99.160 src/state/fans.js): comments on releases, an inbox of messages and tips, custom
// requests and paid calls and meetups. Everything is simulated from the platform's numbers and seeded by ids, so it
// replays exactly. The engine decides when something arrives and what kind it is; the words come from the campaign's
// phrase lists (or the defaults). The story records what the characters do about it: reading, replying, accepting,
// declining, counter-offering, delivering. Money goes through sale.record (fees, holds, payouts); a meetup is paid in
// person, straight into the payout account (money.credit, shared out by its income split as in v1). A delivered
// custom closes the story threads and schedule entries for doing it (story.update, schedule.update).
import type { Outlet, Project } from './state.ts';
import { type Work, fail, lookup } from './core.ts';
import { saleRecord } from './sales.ts';
import { addMinutes, diffMinutes, hash, toMs } from '../when.ts';

export const REQUEST_KINDS: Record<string, string> = { video: 'personal video', photos: 'photo set', audio: 'audio clip', message: 'personal message', videoCall: 'video call', audioCall: 'audio call', meet: 'paid meetup' };
export const CALL_KINDS = ['videoCall', 'audioCall'];
export const BOOKED_KINDS = [...CALL_KINDS, 'meet'];
export const COMMENT_KINDS = ['praise', 'request', 'question', 'critique', 'creepy'];
// Rates: comments per view; messages per subscriber / follower per day. See v1 fans.js for each knob.
export const FAN_DEFAULTS: Record<string, number> = {
    commentRate: 0.02, dmPerSubDay: 0.03, dmPerFollowerDay: 0.004,
    requestShare: 0.2, callShare: 0.06, tipShare: 0.2, tipMinCents: 300, tipMaxCents: 2500,
    answerHours: 72, replyBoost: 0.02, replyBoostMax: 0.2,
    replyChurnCut: 0.15, replyChurnFull: 10,
    shareChance: 0.2, shareMin: 40, shareMax: 160,
    loyalPick: 0.35, loyalBoost: 1.6,
    ignoreHours: 48, ignorePenalty: 0.01, ignoreMax: 0.1,
    priceGrowth: 1, richShare: 0, premium: 0, meets: 0, meetShare: 0.03,
    highlights: 0,
};
const knob = (f: any, k: string): number => f?.[k] ?? FAN_DEFAULTS[k];
export const MENU_DEFAULTS: Record<string, any> = {
    video: { min: 6000, max: 20000, days: [3, 5] },
    photos: { min: 2500, max: 6000, days: [1, 3] },
    audio: { min: 1500, max: 4000, days: [1, 3] },
    message: { min: 1000, max: 2500, days: [1, 2] },
    videoCall: { perMin: [400, 800], minutes: [10, 30] },
    audioCall: { perMin: [200, 400], minutes: [10, 30] },
    meet: { perHour: [18000, 42000], hours: [1, 3], optIn: true, minSubs: 10 },
};
export const PHRASE_DEFAULTS: Record<string, string[]> = {
    praise: ['This is the one. {name} is unreal 😍', 'The chemistry here is real, you can tell', 'Watched it twice already', 'Finally something that doesn\'t feel fake', '{name}\'s laugh at the end 😭', 'Instant follow', 'More like this please'],
    request: ['Do one in the shower next', 'Would love a longer version of this', 'Please do one with {name} in charge', 'Outdoor one when it gets warm?', 'More of {other} please, he\'s cute'],
    question: ['Are you two together for real?', 'How long have you been making these?', 'Is there a longer cut?', 'Do you do customs?', 'What camera is this?'],
    critique: ['Lighting could be better tbh', 'Too short for the price', 'Audio is a bit quiet', 'Hard to see in the middle part', 'Wish the camera was closer'],
    creepy: ['What city are you in? 👀', '{name} send me something private', 'I\'d pay a lot to meet you', 'Show more of your face next time'],
    message: ['Just wanted to say I love what you two do', 'Found you through a forum, so glad I did', 'Any plans for a new one this week?', 'You seem like genuinely nice people, keep going', 'Is {name} on any other sites?'],
    tip: ['A little something for "{title}" 💜', 'For coffee. Keep it up', 'Because you deserve it', 'Tip for the last one, worth every cent'],
    video: ['Could you make a video just for me? {name} saying my name, something slow and personal. I can pay {price}, no rush, {due} is fine.', 'Custom request: {name} and {other} together, about 10 minutes, made for me. Offering {price}. By {due}?'],
    photos: ['Would you do a private photo set of {name}? Nothing you\'re not comfortable with. {price}, by {due}.', 'Photo set request, 10–15 pics, your choice of outfit. {price}?'],
    audio: ['Could {name} record an audio clip for me? Just talking to me, five minutes. {price}.', 'Audio request: {name} whispering goodnight to me 🙈 {price} by {due}?'],
    personal: ['Could {name} record a short personal message for my birthday? {price}.', 'A short "hi" video from {name} with my name in it? {price}, by {due}.'],
    videoCall: ['Would you do a {minutes}-minute video call with {name}? I can pay {price} a minute.', 'Private video call? {minutes} minutes, {price}/min. Evenings work for me.'],
    audioCall: ['Could I call {name} for {minutes} minutes? Just to talk. {price} a minute.', 'Phone call request: {minutes} min at {price}/min, whenever suits you.'],
    meet: ['Would you two meet me in person? {hours} hours, {price} an hour. Discreet, respectful, completely on your terms.', 'Serious offer: {price} an hour to meet up, {hours} hours. Somewhere private, your rules, I\'ll follow them.', 'I\'d love to take you both out and see where the night goes. {price}/hour for {hours} hours?'],
    meetNight: ['I\'d like a whole night with you two. {total} for the night, somewhere nice, I\'ll handle the room.', 'Overnight, my place or a hotel of your choice. {total}. Discreet and no pressure, I mean that.'],
    accept: ['Deal 🙌 can\'t wait', 'Yes! That works for me', 'Perfect, thank you'],
    dmReply: ['Oh wow, you actually messaged me! Hi 😊', 'Hey! Didn\'t expect a DM, that\'s really sweet', 'Hi! Honestly just a big fan of what you two make', 'Thanks for reaching out 💜 hope the next one comes soon'],
    dmCreepy: ['Finally 😏 so what do I get for $50?', 'Where are you based? I\'m around Washington too', 'Send me something just for me. I\'ll make it worth it', 'Knew you\'d message. When can we meet?', 'Don\'t be shy. Show me what isn\'t in the videos'],
    loyal: ['Me again 🙈 still thinking about "{title}"', 'Hi {name}! Regular here, just saying hi 💜', 'Back again. Any chance of another one soon?', 'You two made my week again', 'Still can\'t believe you answered me last time. Keep going!'],
    answer: ['Oh you asked! Honestly just what I said, nothing fancy. A couple of minutes is plenty 💜', 'Ok so what I had in mind: you two being yourselves, short and sweet. Whatever you\'re comfortable with', 'Happy you asked 😊 nothing scripted, just a few minutes, your call on the rest'],
    offerYes: ['Yes!! {price} is totally fine, I\'m so excited 🙈', 'Deal. {price} works, take your time with it', 'Omg yes. {price}, done. Can\'t wait'],
    offerHaggle: ['That\'s a bit more than I can do… could you do {price}?', 'I really want this but I\'m at about {price}. Is that ok?', 'Would {price} work instead? I\'m not made of money 😅'],
    offerNo: ['Ah that\'s more than I can manage right now. Thank you for even considering it though 💜', 'Too steep for me sadly, no hard feelings', 'I can\'t swing that one, sorry. Still a fan!'],
    thanks: ['Omg you actually replied 😭 thank you!', '{name} replied to me?? Made my week', 'Thank you! Can\'t wait for the next one', 'Aw, you two are the best 💜', 'That\'s so kind, thank you', 'Didn\'t expect an answer, that\'s really sweet'],
    refuse: ['That\'s more than I can do, sorry', 'Too much for me, maybe another time', 'Ah, out of my budget. No worries'],
    names: ['night_owl', 'quietfan', 'jt_moon', 'blue_hour', 'samwise_k', 'lowkey_lurker', 'mika.r', 'driftwood', 'coffee_cat', 'northern_d', 'patient_one', 'rainy_sunday', 'kestrel22', 'linen.and.ink', 'slowburn', 'atlas_m', 'minty', 'harbor_light', 'second_shift', 'jules_x'],
};
const REQ_PHRASES: Record<string, string> = { video: 'video', photos: 'photos', audio: 'audio', message: 'personal', videoCall: 'videoCall', audioCall: 'audioCall' };

const rnd = (k: string) => parseInt(hash(String(k)), 36) / 2 ** 53;
const pick = <T>(arr: readonly T[], k: string) => arr[Math.floor(rnd(k) * arr.length) % arr.length]!;
const between = (lo: number, hi: number, k: string, step = 1) => Math.round((lo + (hi - lo) * rnd(k)) / step) * step;
export const usd = (c: number) => `$${(c / 100).toFixed(c % 100 ? 2 : 0)}`;
const oid = (o: Outlet) => o.seed ?? o.id;
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
function formatLong(t: string) {
    const d = new Date(toMs(t)), h = d.getUTCHours(), m = d.getUTCMinutes();
    return `${DAYS[d.getUTCDay()]}, ${MONTHS[d.getUTCMonth()]} ${d.getUTCDate()}, ${d.getUTCFullYear()}, ${h % 12 || 12}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
}

function phrases(f: any, kind: string): string[] {
    const list = f.phrases?.[kind];
    return Array.isArray(list) && list.length ? list : PHRASE_DEFAULTS[kind] ?? [];
}
/** First names of the people in a release: on camera, else its participants, else its agreement's parties. */
function people(w: Work, p: Project | undefined) {
    const deals = p?.deal && w.read.has('consent') ? w.read.select<Array<{ id: string; parties: string[] }>>('consent', 'deals') : [];
    for (const ids of [Object.keys(p?.captured ?? {}), p?.participants ?? [], deals.find(d => d.id === p?.deal)?.parties ?? []]) {
        const names = [...new Set(ids.filter(id => w.isChar(id)).map(id => w.name(id).split(' ')[0]!))];
        if (names.length) return names;
    }
    return [];
}
function phrase(f: any, kind: string, k: string, names: string[]) {
    const list = phrases(f, kind);
    const usable = names.length ? list : list.filter(t => !/\{(name|other)\}/.test(t));
    return fresh(f, usable.length ? usable : list, k);
}
/** With variety on, a canned line is not one of the last ones used; off, the plain seeded pick. */
function fresh(f: any, list: string[], k: string) {
    if (!f.variety || list.length < 2) return pick(list, k);
    const recent: string[] = (f.recentLines ??= []);
    const start = Math.floor(rnd(k) * list.length) % list.length;
    let t = list[start]!;
    for (let i = 0; i < list.length; i++) { const c = list[(start + i) % list.length]!; if (!recent.includes(c)) { t = c; break; } }
    recent.push(t);
    if (recent.length > 60) recent.shift();
    return t;
}
const nameBase = (n: unknown) => String(n ?? '').toLowerCase().replace(/[\d_.-]+$/, '');
const HANDLE_A = ['quiet', 'late', 'salt', 'paper', 'copper', 'north', 'slow', 'lucky', 'misty', 'amber', 'silver', 'hollow', 'cedar', 'satin', 'static', 'winter', 'golden', 'dusty', 'lazy', 'neon', 'tiny', 'odd', 'sleepy', 'stormy', 'wild', 'gentle', 'midnight', 'rusty', 'mossy', 'foggy',
    'velour', 'crimson', 'pale', 'bright', 'hazy', 'soft', 'brave', 'idle', 'sly', 'humble', 'cosmic', 'frosty', 'sunlit', 'shady', 'lunar', 'solar', 'mellow', 'restless', 'crooked', 'secret', 'fuzzy', 'clever', 'weary', 'sweet', 'bitter', 'early', 'distant', 'river', 'prairie', 'coastal'];
const HANDLE_B = ['fox', 'owl', 'moth', 'reader', 'heron', 'wren', 'lark', 'otter', 'echo', 'spark', 'comet', 'fern', 'rook', 'finch', 'badger', 'kettle', 'lantern', 'pilot', 'sparrow', 'thistle', 'radio', 'marble', 'tortoise', 'biscuit', 'pebble', 'ghost', 'plum', 'bramble', 'anchor', 'clover',
    'raven', 'willow', 'hare', 'beetle', 'teacup', 'violin', 'compass', 'meadow', 'canyon', 'glacier', 'quill', 'saddle', 'magpie', 'puffin', 'walrus', 'cricket', 'juniper', 'acorn', 'falcon', 'gecko', 'mango', 'pretzel', 'nomad', 'drifter', 'sailor', 'baker', 'poet', 'tinker', 'ranger', 'wanderer'];
const fill = (t: string, vars: Record<string, unknown>) => String(t).replace(/\{(\w+)\}/g, (m, k: string) => (vars[k] ?? m) as string);

/** A fan who is a person in the story and somewhere in it talks to them in the story, never through the simulation. */
function inStory(w: Work, f: any, user: string) {
    const id = f.people?.[String(user ?? '').toLowerCase()];
    return !!(id && w.isChar(id) && w.read.select<string | null>('place', 'placeOf', id));
}
/** A fan name: sometimes a regular who has written before. */
function fanName(w: Work, o: any, k: string) {
    const f = o.fans;
    const regulars: string[] = f.regulars ?? [];
    if (regulars.length && rnd(k + 'reg') < 0.3) {
        const u = pick(regulars, k + 'who');
        if (!inStory(w, f, u)) return u;
        const free = regulars.filter(r => !inStory(w, f, r));
        if (free.length) return pick(free, k + 'who2');
    }
    const names = phrases(f, 'names');
    let n: string | null = pick(names, k + 'n');
    if (f.variety) {
        const used = new Set([...(o.inbox ?? []), ...(o.comments ?? [])].map((x: any) => nameBase(x.user)).concat(regulars.map(nameBase), Object.keys(f.people ?? {}).map(nameBase)));
        const free = names.filter(x => !used.has(nameBase(x)));
        n = free.length ? pick(free, k + 'n') : null;
        const seen = [...(o.inbox ?? []), ...(o.comments ?? [])].slice(-80).map((x: any) => nameBase(x.user)).concat(regulars.slice(-40).map(nameBase));
        const words = new Set(seen.flatMap(u => u.split(/[_.-]+/)).filter(x => x.length > 2));
        const freeA = HANDLE_A.filter(x => !words.has(x)), freeB = HANDLE_B.filter(x => !words.has(x));
        const A = freeA.length ? freeA : HANDLE_A, B = freeB.length ? freeB : HANDLE_B;
        for (let i = 0; !n && i < 120; i++) {
            const a = pick(A, `${k}a${i}`), b = pick(B, `${k}b${i}`);
            const c = rnd(`${k}f${i}`) < 0.5 ? `${a}_${b}` : `${b}.${a}`;
            if (!used.has(nameBase(c))) n = c;
        }
        for (let i = 0; !n && i < 120; i++) { const c = `${pick(A, `${k}c${i}`)}_${pick(HANDLE_A, `${k}d${i}`)}_${pick(B, `${k}e${i}`)}`; if (!used.has(nameBase(c))) n = c; }
        n ??= `${pick(HANDLE_B, k + 'g')}${Math.floor(rnd(k + 'x') * 9e5 + 1e5)}x`;
    }
    if (rnd(k + 'num') < 0.5) n += String(Math.floor(rnd(k + 'd') * 90 + 10));
    regulars.push(n!);
    if (regulars.length > 40) regulars.shift();
    f.regulars = regulars;
    return n!;
}
const nextId = (w: Work, p: string) => `${p}${(w.s.fanSeq = (w.s.fanSeq ?? 0) + 1)}`;
const fanOutlets = (w: Work): any[] => Object.values(w.s.outlets).filter(o => o.fans);
/** Ids for items the story adds: never taken from the simulation's counter, so they shift nothing. */
function storyId(w: Work, p: string, seed: string) {
    const taken = new Set(fanOutlets(w).flatMap(o => [...(o.inbox ?? []), ...(o.comments ?? [])].map((x: any) => x.id)));
    let id = `${p}${hash(`${seed}|${w.now}`).slice(0, 5)}`, n = 2;
    while (taken.has(id)) id = `${id.slice(0, 6)}${n++}`;
    return id;
}

function repliesWithin(f: any, at: string, days: number) {
    const from = addMinutes(at, -days * 24 * 60);
    return (f.replies ?? []).filter((t: string) => diffMinutes(from, t) > 0 && diffMinutes(t, at) >= 0).length;
}
/** Engagement: replying to fans makes viewers a little more likely to follow and subscribe. */
export function engagement(_w: Work, o: Outlet, at: string) {
    const f: any = o.fans;
    if (!f) return 1;
    const boost = f.replyBoost ? Math.min(f.replyBoostMax ?? 0.2, f.replyBoost * repliesWithin(f, at, 7)) : 0;
    const cost = Math.min(knob(f, 'ignoreMax'), knob(f, 'ignorePenalty') * ignored(o, at).length);
    return Math.max(0.5, 1 + boost - cost);
}
/** Questions, requests and messages nobody answered, older than ignoreHours and under two weeks old. */
export function ignored(o: any, at: string) {
    const f = o.fans;
    const lo = knob(f, 'ignoreHours') * 60, hi = 14 * 24 * 60;
    const age = (x: any) => diffMinutes(x.at, at);
    const out: any[] = [];
    for (const c of o.comments ?? []) if (['question', 'request'].includes(c.kind) && !c.quiet && !c.reply && !c.removed && age(c) >= lo && age(c) < hi) out.push(c);
    for (const m of o.inbox ?? []) {
        if (m.quiet || m.reply || m.about || m.kind === 'tip' || age(m) < lo || age(m) >= hi) continue;
        if (!m.req || ['new', 'expired'].includes(m.req.status)) out.push(m);
    }
    return out;
}
/** Subscriber cancellations are multiplied by this (replies in the last 30 days keep people). */
export function retention(_w: Work, o: Outlet, at: string) {
    const f: any = o.fans;
    if (!f) return 1;
    const from = addMinutes(at, -30 * 24 * 60);
    const n = repliesWithin(f, at, 30) + (f.subReplies ?? []).filter((t: string) => diffMinutes(from, t) > 0 && diffMinutes(t, at) >= 0).length;
    return 1 - knob(f, 'replyChurnCut') * Math.min(1, n / knob(f, 'replyChurnFull'));
}

function waitingStandouts(o: any) {
    return [...(o.comments ?? []).filter((c: any) => !c.quiet && !c.reply && !c.removed && !c.blocked),
        ...(o.inbox ?? []).filter((m: any) => !m.quiet && !m.reply && !m.outbound && !m.blocked && !m.about && m.kind !== 'tip' && (!m.req || m.req.status === 'new'))].length;
}
/** Whether a new comment or message is a standout; if not, it arrives seen and quiet. */
function settleHighlight(o: any, x: any, { always = false, day = null as string | null } = {}) {
    const f = o.fans;
    const n = knob(f, 'highlights');
    if (!n || always || x.blocked) return;
    let standout: boolean;
    if (x.project) {
        const same = (o.comments ?? []).filter((c: any) => c !== x && c.project === x.project && !c.quiet);
        if (x.kind === 'question' || x.kind === 'request') standout = true;
        else if (x.kind === 'critique' || x.kind === 'creepy') standout = !same.some((c: any) => c.kind === x.kind);
        else standout = !same.some((c: any) => c.kind === 'praise' && String(c.at).slice(0, 10) === (day ?? String(x.at).slice(0, 10)));
    } else standout = true;
    if (standout && waitingStandouts(o) < n) return;
    x.quiet = true;
    x.read = true;
    f.quietNew = (f.quietNew ?? 0) + 1;
}

/** Views arrive on a release: some viewers comment (from the audience simulation). */
export function fanComments(w: Work, o: any, p: Project, wv: any, views: number, subShare: number, at: string) {
    const f = o.fans;
    if (!f?.commentRate || views <= 0) return;
    wv.cm = (wv.cm ?? 0) + views * f.commentRate;
    const due = Math.floor(wv.cm) - (wv.cmn ?? 0);
    wv.cmn = Math.floor(wv.cm);
    const q = p.quality ?? 5;
    const weights: Record<string, number> = { praise: 4 + q * 0.4, request: 1.5, question: 1.2, critique: Math.max(0.3, 2 - q * 0.15), creepy: 0.8 };
    const sum = Object.values(weights).reduce((a, b) => a + b, 0);
    const names = people(w, p);
    for (let i = 0; i < Math.min(due, 20); i++) {
        const id = nextId(w, 'c');
        const k = `${oid(o)}|${id}`;
        let r = rnd(k + 'k') * sum, kind = 'praise';
        for (const [kk, wgt] of Object.entries(weights)) { if ((r -= wgt) < 0) { kind = kk; break; } }
        const forSubs = p.release!.access === 'subscribers';
        const badge = rnd(k + 'b') < subShare ? 'subscriber' : (!forSubs && rnd(k + 'buy') < 0.25 ? 'buyer' : null);
        const name = names.length ? pick(names, k + 'p') : (o.handle ?? o.name);
        const other = names.find(x => x !== name) ?? name;
        const text = fill(phrase(f, kind, k + 't', names), { name, other, title: p.release!.title ?? p.title, handle: o.handle ?? o.name });
        const user = fanName(w, o, k);
        const hide = f.blocked?.[user] ? { blocked: true, read: true } : { read: false };
        const c = { id, at, project: p.id, user, kind, badge, text, ...hide };
        (o.comments ??= []).push(c);
        settleHighlight(o, c);
    }
    trimComments(o);
}
export const LIVE_COMMENTS = 300, ARCHIVED_COMMENTS = 3000;
function trimComments(o: any) {
    if (!(o.comments?.length > LIVE_COMMENTS)) return;
    const old = o.comments.splice(0, o.comments.length - LIVE_COMMENTS);
    const arc = (o.pastComments ??= []);
    for (const c of old) arc.push(Object.fromEntries(['id', 'at', 'project', 'user', 'kind', 'badge', 'text', 'reply', 'answer', 'by', 'pinned', 'blocked', 'removed', 'was'].filter(k => c[k] !== undefined && c[k] !== null).map(k => [k, c[k]])));
    if (arc.length > ARCHIVED_COMMENTS) arc.splice(0, arc.length - ARCHIVED_COMMENTS);
}
const newestRelease = (w: Work, o: any) => Object.values(w.s.projects).filter(p => p.release?.outlet === o.id).sort((a, b) => a.release!.at.localeCompare(b.release!.at)).at(-1);

function menuOf(f: any) {
    const menu: Record<string, any> = {};
    for (const [k, def] of Object.entries(MENU_DEFAULTS)) {
        const v = f.menu?.[k];
        if (v === false || v === null) continue;
        if (def.optIn && !v && !(k === 'meet' && knob(f, 'meets'))) continue;
        menu[k] = { ...def, ...(v && typeof v === 'object' ? v : {}) };
    }
    return menu;
}
const dueText = (at: string) => formatLong(at).replace(/, \d{4}/, '');
/** How much fans offer, as a multiplier: more subscribers, higher offers; high-end clientele pay more. */
export function priceLevel(o: any) {
    const f = o.fans ?? {};
    const subs = o.metrics?.subscribers ?? 0;
    const grow = subs < 100 ? 1 : subs < 1000 ? 1.75 : subs < 10000 ? 3.5 : 6;
    return (1 + (grow - 1) * Math.min(1, knob(f, 'priceGrowth'))) * (1 + 1.5 * Math.min(1, knob(f, 'premium')));
}

/** One new message: a note, a tip, or a request. */
function newMessage(w: Work, o: any, at: string) {
    const f = o.fans;
    const id = nextId(w, 'm');
    const k = `${oid(o)}|${id}`;
    const p = newestRelease(w, o);
    const names = people(w, p);
    const name = names.length ? pick(names, k + 'p') : (o.handle ?? o.name), other = names.find(x => x !== name) ?? name;
    const vars = { name, other, title: p ? (p.release!.title ?? p.title) : '', handle: o.handle ?? o.name };
    const loyal = Object.keys(f.loyal ?? {});
    let isLoyal = loyal.length > 0 && rnd(k + 'loyal') < knob(f, 'loyalPick');
    let user = isLoyal ? pick(loyal, k + 'lw') : fanName(w, o, k);
    if (isLoyal && inStory(w, f, user)) {
        const free = loyal.filter(u => !inStory(w, f, u));
        if (free.length) user = pick(free, k + 'lw2');
        else { isLoyal = false; user = fanName(w, o, k); }
    }
    const lb = isLoyal ? knob(f, 'loyalBoost') : 1;
    if (f.blocked?.[user]) {
        (o.inbox ??= []).push({ id, at, user, kind: 'message', text: '', read: true, blocked: true });
        trimInbox(o);
        return;
    }
    const fewer = 1 - 0.4 * Math.min(1, knob(f, 'premium'));
    const shares = { call: f.callShare * lb * fewer, req: f.requestShare * lb * fewer, tip: f.tipShare * lb };
    const menu = menuOf(f);
    const level = priceLevel(o);
    const rich = knob(f, 'richShare') > 0 && rnd(k + 'rich') < knob(f, 'richShare');
    const richX = rich ? 3 + 3 * rnd(k + 'richx') : 1;
    const meetOk = menu['meet'] && (o.metrics?.subscribers ?? 0) >= (menu['meet'].minSubs ?? 0);
    const calls = CALL_KINDS.filter(x => menu[x]);
    const works = Object.keys(menu).filter(x => !BOOKED_KINDS.includes(x));
    const r = rnd(k + 'k');
    const m: any = { id, at, user, kind: 'message', text: '', read: false, ...(isLoyal ? { regular: true } : {}) };
    if (meetOk && rnd(k + 'meet') < knob(f, 'meetShare') * lb * fewer) {
        const d = menu['meet'];
        const night = rich && rnd(k + 'night') < 0.25;
        const hours = night ? 12 : between(d.hours[0], d.hours[1], k + 'hrs');
        const hourly = between(d.perHour[0] * Math.sqrt(level) * richX * (night ? 0.5 : 1), d.perHour[1] * Math.sqrt(level) * richX * (night ? 0.5 : 1), k + 'ph', 3000);
        const date = addMinutes(at, (2 + Math.floor(rnd(k + 'mday') * 5)) * 1440).slice(0, 10);
        const meetAt = `${date}T${String(19 + Math.floor(rnd(k + 'mh') * 3)).padStart(2, '0')}:00:00`;
        m.kind = 'request';
        m.req = { kind: 'meet', minutes: hours * 60, perMinCents: hourly / 60, priceCents: hourly * hours, callAt: meetAt, status: 'new', ...(rich ? { rich: true } : {}), ...(night ? { overnight: true } : {}) };
        m.text = fill(phrase(f, night ? 'meetNight' : 'meet', k + 't', names), { ...vars, hours, price: usd(hourly), total: usd(hourly * hours) });
    } else if (r < shares.call && calls.length) {
        const kind = pick(calls, k + 'c'), d = menu[kind];
        const minutes = between(d.minutes[0], d.minutes[1], k + 'min', 5);
        const perMin = between(d.perMin[0] * Math.sqrt(level) * richX, d.perMin[1] * Math.sqrt(level) * richX, k + 'pm', 50);
        const date = addMinutes(at, (1 + Math.floor(rnd(k + 'day') * 3)) * 1440).slice(0, 10);
        const callAt = `${date}T${String(19 + Math.floor(rnd(k + 'h') * 4)).padStart(2, '0')}:00:00`;
        m.kind = 'request';
        m.req = { kind, minutes, perMinCents: perMin, priceCents: perMin * minutes, callAt, status: 'new', ...(rich ? { rich: true } : {}) };
        m.text = fill(phrase(f, REQ_PHRASES[kind]!, k + 't', names), { ...vars, minutes, price: usd(perMin) });
    } else if (r < shares.call + shares.req && works.length) {
        const wts: Record<string, number> = { video: 0.35, photos: 0.25, audio: 0.15, message: 0.25 };
        const avail = works.map(x => [x, wts[x] ?? 0.2] as const);
        let x = rnd(k + 'w') * avail.reduce((a, [, v]) => a + v, 0), kind = avail[0]![0];
        for (const [kk, v] of avail) { if ((x -= v) < 0) { kind = kk; break; } }
        const d = menu[kind];
        const price = between(d.min * level * richX, d.max * level * richX, k + 'pr', 500);
        const due = addMinutes(at, between(d.days[0], d.days[1], k + 'dd') * 1440);
        m.kind = 'request';
        m.req = { kind, priceCents: price, due, status: 'new', ...(rich ? { rich: true } : {}) };
        m.text = fill(phrase(f, REQ_PHRASES[kind]!, k + 't', names), { ...vars, price: usd(price), due: dueText(due) });
    } else if (r < shares.call + shares.req + shares.tip) {
        const tip = between(f.tipMinCents, f.tipMaxCents, k + 'tip', 100);
        m.kind = 'tip';
        m.tipCents = tip;
        m.text = fill(phrase(f, 'tip', k + 't', names), vars);
        saleRecord(w, { outlet: o.id, count: 1, priceCents: tip, memo: `tip from ${user}` }, true);
    } else m.text = fill(phrase(f, isLoyal ? 'loyal' : 'message', k + 't', names), vars);
    (o.inbox ??= []).push(m);
    settleHighlight(o, m, { always: m.kind === 'tip' || !!m.req });
    trimInbox(o);
}
function trimInbox(o: any) {
    if (o.inbox.length <= 150) return;
    const open = (x: any) => x.req && ['offered', 'new', 'countered', 'accepted'].includes(x.req.status);
    while (o.inbox.length > 150) {
        const i = o.inbox.findIndex((x: any) => !open(x) && x.read);
        o.inbox.splice(i >= 0 ? i : o.inbox.findIndex((x: any) => !open(x)), 1);
    }
}
/** A fan whose comment or message got a reply sometimes writes back, a while later. */
function followUps(_w: Work, o: any, to: string) {
    const f = o.fans;
    for (const x of [...(o.inbox ?? []), ...(o.comments ?? [])]) {
        if (!(x.reply || x.outbound) || !x.replyAt || x.followed) continue;
        const k = `${oid(o)}|${x.id}|thanks`;
        const at = addMinutes(x.replyAt, between(30, 360, k + 'w', 5));
        if (diffMinutes(at, to) < 0) continue;
        x.followed = true;
        if (!x.outbound && (o.inbox ?? []).some((y: any) => y.outbound && y.about === x.id && y.user === x.user)) continue;
        if ((o.inbox ?? []).some((y: any) => y.req?.offered && y.user === x.user && y.at >= x.replyAt)) continue;
        const asked = /\?/.test(String(x.outbound ? x.text : x.reply ?? ''));
        if (f.blocked?.[x.user] || rnd(k) >= (asked ? 1 : x.outbound ? 0.85 : 0.55)) continue;
        const name = String(x.replyBy ?? x.by ?? '').split(' ')[0] || (o.handle ?? o.name);
        const list = isCreep(o, x.user, x.replyAt) ? 'dmCreepy' : asked ? 'answer' : x.outbound ? 'dmReply' : 'thanks';
        o.inbox.push({ id: `${x.id}r`, at, user: x.user, kind: 'message', about: x.id, followUp: list, text: fill(fresh(f, phrases(f, list), k + 't'), { name, handle: o.handle ?? o.name }), read: false });
        trimInbox(o);
    }
}
const isCreep = (o: any, user: string, before: string | null = null) => (o.comments ?? []).some((c: any) => c.user === user && c.kind === 'creepy' && (!before || c.at <= before));
/** Fan answers to counter-offers and offers, expiry of unanswered requests, missed deadlines. */
function lifecycle(w: Work, o: any, to: string, from = to) {
    const f = o.fans;
    o.inbox ??= [];
    followUps(w, o, to);
    for (const m of o.inbox ?? []) {
        const r = m.req;
        if (!r) continue;
        if (r.status === 'new' && !r.openFrom && m.at > from) r.openFrom = to;
        if (r.status === 'offered' && diffMinutes(r.answerAt, to) >= 0) answerOffer(o, m);
        else if (r.status === 'new' && diffMinutes(r.haggledAt ?? r.openFrom ?? m.at, to) > f.answerHours * 60) r.status = 'expired';
        else if (r.status === 'countered' && diffMinutes(r.answerAt, to) >= 0) {
            const k = `${oid(o)}|${m.id}|counter`;
            const flex = 0.15 + rnd(k) * 0.6;
            const asked = BOOKED_KINDS.includes(r.kind) ? r.perMinCents : r.priceCents;
            const yes = r.counterCents <= asked * (1 + flex);
            if (yes) { if (BOOKED_KINDS.includes(r.kind)) { r.perMinCents = r.counterCents; r.priceCents = Math.round(r.counterCents * r.minutes); } else r.priceCents = r.counterCents; }
            r.status = yes ? 'accepted' : 'refused';
            o.inbox.push({ id: nextId(w, 'm'), at: r.answerAt, user: m.user, kind: 'message', about: m.id, text: fresh(f, phrases(f, yes ? 'accept' : 'refuse'), k + 't'), read: false });
            trimInbox(o);
        } else if (r.status === 'accepted') {
            if (BOOKED_KINDS.includes(r.kind) ? diffMinutes(addMinutes(r.callAt, 120), to) > 0 : diffMinutes(r.due, to) > 0) r.status = 'missed';
        }
    }
}
/** A fan answers the price the channel offered: yes, a haggle, or no. */
function answerOffer(o: any, m: any) {
    const f = o.fans, r = m.req, k = `${oid(o)}|${m.id}|offer`;
    const d = menuOf(f)[r.kind] ?? MENU_DEFAULTS[r.kind];
    const ratio = r.kind === 'meet' ? (r.perMinCents * 60) / (d.perHour[1] * Math.sqrt(priceLevel(o))) : d?.max ? r.priceCents / (d.max * priceLevel(o)) : 1;
    const [yes, haggle] = ratio <= 1 ? [0.75, 0.2] : ratio <= 2 ? [0.45, 0.4] : [0.2, 0.45];
    const roll = rnd(k);
    let list;
    if (roll < yes) { r.status = 'accepted'; list = 'offerYes'; }
    else if (roll < yes + haggle) {
        r.askedCents = r.priceCents;
        r.priceCents = Math.max(500, Math.round(r.priceCents * (0.7 + 0.2 * rnd(k + 'h')) / 500) * 500);
        if (r.minutes) r.perMinCents = r.priceCents / r.minutes;
        r.status = 'new'; r.haggledAt = r.answerAt; list = 'offerHaggle';
    } else { r.status = 'refused'; list = 'offerNo'; }
    m.read = false;
    o.inbox.push({ id: `${m.id}a`, at: r.answerAt, user: m.user, kind: 'message', about: m.id, followUp: list, text: fill(fresh(f, phrases(f, list), k + 't'), { price: usd(r.priceCents) }), read: false });
    trimInbox(o);
}
/** Story time passes: messages, tips and requests arrive in proportion to the audience. */
export function simulateFans(w: Work, o: any, from: string, to: string) {
    const f = o.fans;
    if (!f) return;
    const mins = diffMinutes(from, to);
    if (mins <= 0) return;
    const m = o.metrics ?? {};
    f.carry = (f.carry ?? 0) + mins / 1440 * ((m.subscribers ?? 0) * f.dmPerSubDay + (m.followers ?? 0) * f.dmPerFollowerDay);
    const n = Math.floor(f.carry);
    f.carry -= n;
    for (let i = 0; i < Math.min(n, 25); i++) newMessage(w, o, addMinutes(from, Math.round(mins * (i + 1) / (Math.min(n, 25) + 1))));
    lifecycle(w, o, to, from);
}

// ---------- operations ----------
function outletFor(w: Work, ref: unknown): any {
    if (ref) {
        const id = lookup(w.s.outlets, ref) ?? Object.values(w.s.outlets).find(o => o.seed === String(ref))?.id ?? fail(`Unknown outlet "${ref}"`, 'payload.outlet', 'not_found');
        if (!w.s.outlets[id]!.fans) fail(`${w.s.outlets[id]!.name} has no fan simulation`);
        return w.s.outlets[id];
    }
    const list = fanOutlets(w);
    if (!list.length) fail('No platform has a fan simulation');
    return list[0];
}
/** Find a message, comment or request by id, or by the fan's name (newest first). */
function find(w: Work, listName: 'inbox' | 'comments', ref: unknown, filter: (x: any) => boolean = () => true): { o: any; x: any } {
    const r = String(ref ?? '').trim();
    if (!r) fail('Say which one (id)');
    for (const o of fanOutlets(w)) { const hit = (o[listName] ?? []).find((x: any) => x.id === r && filter(x)); if (hit) return { o, x: hit }; }
    const low = r.toLowerCase().replace(/^@/, '');
    for (const o of fanOutlets(w)) { const hit = [...(o[listName] ?? [])].reverse().find((x: any) => x.user.toLowerCase() === low && filter(x)); if (hit) return { o, x: hit }; }
    return fail(`Nothing matching "${r}"`, 'payload', 'not_found');
}
const say = (v: unknown, name: string, max = 600) => { const t = String(v ?? '').trim(); if (!t) fail(`Missing ${name}`); return t.slice(0, max); };
const centsOf = (v: unknown, name: string) => { const n = Math.round(Number(v)); if (!Number.isFinite(n) || n <= 0 || n > 1e7) fail(`${name} must be a positive number of cents`); return n; };
/** A character's name for "by" (a name the story uses that is not a character is kept as given). */
function byName(w: Work, who: unknown) {
    if (!who) return null;
    let id: string | null = null;
    try { id = w.charOr(who); } catch { id = null; }
    return id ? w.name(id) : String(who).slice(0, 40);
}
function setReply(w: Work, o: any, x: any, text: string, by: unknown) {
    x.reply = text;
    x.replyAt = w.now;
    x.read = true;
    if (by) x.replyBy = byName(w, by);
    else if (x.draft?.by && x.draft.text === text) x.replyBy = x.draft.by;
    delete x.draft;
    (o.fans.replies ??= []).push(w.now);
    if (o.fans.replies.length > 100) o.fans.replies.shift();
    afterReply(w, o, x);
}
/** What a reply sets going: a regular, a subscriber kept, and sometimes word of mouth. */
function afterReply(w: Work, o: any, x: any) {
    const f = o.fans;
    if (x.user && x.user !== 'anonymous') {
        f.loyal ??= {};
        f.loyal[x.user] = (f.loyal[x.user] ?? 0) + 1;
        const names = Object.keys(f.loyal);
        if (names.length > 60) delete f.loyal[names[0]!];
    }
    if (x.badge === 'subscriber') { (f.subReplies ??= []).push(w.now); if (f.subReplies.length > 100) f.subReplies.shift(); }
    const k = `${oid(o)}|${x.id}|share`;
    const chance = knob(f, 'shareChance') * (x.pinned ? 2 : 1) + (String(x.reply ?? '').length >= 80 ? 0.1 : 0);
    if (rnd(k) >= chance) return;
    const p = x.project ? w.s.projects[x.project] : newestRelease(w, o);
    if (!p?.release || p.release.outlet !== o.id) return;
    const total = Math.round(between(knob(f, 'shareMin'), knob(f, 'shareMax'), k + 'v') * (0.5 + (p.quality ?? 5) / 10));
    (o.promos ??= []).push({ at: w.now, project: p.id, site: 'Word of mouth', by: 'share', text: `${x.user} shared your reply`, total, subTotal: 0,
        conv: { follow: 1.5, sub: 1.5, buy: 1.2 }, views: 0, followers: 0, subs: 0, buys: 0, grossCents: 0, done: false, promo: true, share: true });
    x.shared = total;
}
function findAny(w: Work, ref: unknown): { o: any; x: any; list: string } {
    const r = String(ref ?? '').trim();
    if (!r) fail('Say which one (id)');
    for (const list of ['inbox', 'comments'] as const) for (const o of fanOutlets(w)) { const hit = (o[list] ?? []).find((x: any) => x.id === r); if (hit) return { o, x: hit, list }; }
    for (const list of ['comments', 'inbox'] as const) { try { return { ...find(w, list, r), list }; } catch { /* try the other list */ } }
    return fail(`Nothing matching "${r}"`, 'payload', 'not_found');
}
const preview = (t: string) => (t.length > 70 ? t.slice(0, 67).trimEnd() + '…' : t);
export function fanThreadItems(o: any, user: string) {
    const u = String(user ?? '').toLowerCase();
    return [...(o.comments ?? []), ...(o.inbox ?? [])].filter((x: any) => x.user?.toLowerCase() === u && !x.removed).sort((a: any, b: any) => a.at.localeCompare(b.at));
}

const MADE_KINDS = ['video', 'photos', 'audio', 'message'];
/** A custom filmed as a project is that fan's, not the channel's (by the op's project, else the one unposted project
 *  whose title names the fan). */
function linkCustom(w: Work, o: any, x: any, ref: unknown) {
    let id = ref ? lookup(w.s.projects, ref) : null;
    if (ref && !id) fail(`No project "${ref}"`, 'payload.project', 'not_found');
    if (!id) {
        const base = nameBase(x.user);
        if (base.length < 3) return;
        const fan = new RegExp(`\\b${base.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`, 'i');
        const hits = Object.values(w.s.projects).filter(p => !p.release && !p.custom && fan.test(p.title.replace(/-/g, ' ')));
        if (hits.length !== 1) return;
        id = hits[0]!.id;
    }
    const p = w.s.projects[id!]!;
    if (p.release) return;
    p.custom = { outlet: o.id, request: x.id, user: x.user, at: w.now };
    for (const m of Object.values(w.s.media)) if (m.project === id && m.purpose === 'channel') m.purpose = 'other';
}
const WORK = {
    meet: /\b(?:meet(?:ing|up|-up)?|dinner|date)\b/i,
    call: /\bcalls?\b/i,
    make: /\b(?:film|record|shoot|make|send|deliver)\b[^]*\b(?:custom|video|clip|message|photos?|pics?|audio|intro|scene)\b/i,
};
/** A delivered request closes the to-dos and schedule entries for doing it (only those naming the fan and the work). */
function closeWorkFor(w: Work, user: string, kind: string) {
    const base = nameBase(user);
    if (base.length < 3) return;
    const fan = new RegExp(`\\b${base.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`, 'i');
    const work = kind === 'meet' ? WORK.meet : CALL_KINDS.includes(kind) ? WORK.call : WORK.make;
    const hit = (t: string) => fan.test(t) && work.test(t);
    if (w.read.has('story')) for (const t of w.read.select<Array<{ id: string; title: string; status: string }>>('story', 'threads')) if (t.status === 'open' && hit(t.title)) w.propose('story.update', { thread: t.id, status: 'done' });
    if (w.read.has('schedule')) for (const e of w.read.select<Array<{ id: string; name: string; status: string }>>('schedule', 'all')) if (['pending', 'due'].includes(e.status) && hit(e.name)) w.propose('schedule.update', { event: e.id, status: 'done' });
}

type In = any;
export const FAN_OPS = {
    'fans.config': (w: Work, op: In) => {
        if (w.model) fail('Fan settings are set by the campaign or by hand');
        const o: any = outletOfAny(w, op.outlet);
        if (op.off) { delete o.fans; return; }
        const f = (o.fans ??= { ...FAN_DEFAULTS });
        for (const k of Object.keys(FAN_DEFAULTS)) {
            if (op[k] === undefined || op[k] === null) continue;
            const v = Number(op[k]);
            if (!Number.isFinite(v) || v < 0) fail(`${k} must be a number ≥ 0`);
            f[k] = v;
        }
        if (op.variety !== undefined) f.variety = !!op.variety;
        if (op.menu !== undefined) {
            if (op.menu && typeof op.menu !== 'object') fail('menu must be an object');
            for (const k of Object.keys(op.menu ?? {})) if (!MENU_DEFAULTS[k]) fail(`Unknown request kind "${k}"`);
            if (op.menu) f.menu = structuredClone(op.menu); else delete f.menu;
        }
        if (op.phrases !== undefined) {
            if (op.phrases && typeof op.phrases !== 'object') fail('phrases must be an object of lists');
            for (const [k, v] of Object.entries(op.phrases ?? {})) if (!Array.isArray(v) || v.some(x => typeof x !== 'string')) fail(`phrases.${k} must be a list of text`);
            if (op.phrases) f.phrases = structuredClone(op.phrases); else delete f.phrases;
        }
    },
    'fans.read': (w: Work, op: In) => {
        const what = op.what ?? 'all';
        if (!['all', 'inbox', 'comments'].includes(what)) fail('what must be all, inbox or comments');
        const list = op.outlet ? [outletFor(w, op.outlet)] : fanOutlets(w);
        if (!list.length) fail('No platform has a fan simulation');
        for (const o of list) {
            if (what !== 'comments') for (const m of o.inbox ?? []) m.read = true;
            if (what !== 'inbox') for (const c of o.comments ?? []) c.read = true;
            if (o.fans.quietNew) o.fans.quietNew = 0;
        }
    },
    'comment.add': (w: Work, op: In) => {
        const o = outletFor(w, op.outlet);
        const pid = op.project ? lookup(w.s.projects, op.project) : null;
        const p = op.project ? (pid ? w.s.projects[pid] : undefined) : newestRelease(w, o);
        if (!p?.release || p.release.outlet !== o.id) fail(`Comments need a release on ${o.name}`);
        const fixed = !w.model && /^a\w{1,12}$/.test(op.id ?? '') && !(o.comments ?? []).some((c: any) => c.id === op.id);
        const id = fixed ? op.id : nextId(w, 'c');
        const x = { id, at: w.now, project: p!.id, user: say(op.user ?? 'anonymous', 'user', 40), kind: COMMENT_KINDS.includes(op.kind) ? op.kind : 'praise', badge: null, text: say(op.text, 'text', 300), read: true, added: true };
        (o.comments ??= []).push(x);
        trimComments(o);
        if (op.reply) setReply(w, o, x, say(op.reply, 'reply', 300), op.by);
        return id;
    },
    'fan.rename': (w: Work, op: In) => {
        if (w.model) fail('Fans are renamed or merged by hand');
        const from = String(op.user ?? '').trim().toLowerCase();
        const to = String(op.to ?? '').replace(/\s+/g, ' ').trim().slice(0, 40);
        if (!from) fail('user: the fan to rename');
        if (to.length < 2) fail('to: the new handle (at least 2 characters)');
        if (to.toLowerCase() === from) fail('That is already their handle');
        const list = op.outlet ? [outletFor(w, op.outlet)] : fanOutlets(w);
        const hits = list.filter(o => [...(o.inbox ?? []), ...(o.comments ?? [])].some((x: any) => String(x.user).toLowerCase() === from));
        if (!hits.length) fail(`No fan called "${op.user}"`, 'payload.user', 'not_found');
        for (const o of hits) { const p = o.fans.people ?? {}; if (p[from] && p[to.toLowerCase()] && p[from] !== p[to.toLowerCase()]) fail(`${op.user} and ${to} are two different people in the story`); }
        for (const o of hits) {
            const f = o.fans;
            const same = (u: unknown) => String(u ?? '').toLowerCase() === from;
            const into = [...(o.inbox ?? []), ...(o.comments ?? [])].find((x: any) => String(x.user).toLowerCase() === to.toLowerCase())?.user ?? to;
            for (const x of [...(o.inbox ?? []), ...(o.comments ?? []), ...(o.pastComments ?? [])]) if (same(x.user)) { x.was ??= x.user; x.user = into; }
            if (f.loyal) for (const k of Object.keys(f.loyal)) if (same(k)) { f.loyal[into] = (f.loyal[into] ?? 0) + f.loyal[k]; delete f.loyal[k]; }
            if (f.regulars) f.regulars = [...new Set(f.regulars.map((u: string) => (same(u) ? into : u)))];
            if (f.blocked) for (const k of Object.keys(f.blocked)) if (same(k)) { f.blocked[into] ??= f.blocked[k]; delete f.blocked[k]; }
            if (f.people?.[from]) { const id = f.people[from]; delete f.people[from]; f.people[into.toLowerCase()] = id; }
        }
    },
    'message.add': (w: Work, op: In) => {
        const o = outletFor(w, op.outlet);
        const id = storyId(w, 'n', `${op.user}|${op.text}`);
        const x = { id, at: w.now, user: say(op.user ?? 'anonymous', 'user', 40), kind: 'message', text: say(op.text, 'text', 600), read: true, added: true };
        (o.inbox ??= []).push(x);
        trimInbox(o);
        if (op.reply) setReply(w, o, x, say(op.reply, 'reply', 600), op.by);
        return id;
    },
    'fans.focus': (w: Work, op: In) => {
        const list = fanOutlets(w);
        if (op.clear) { for (const o of list) delete o.fans.focus; return; }
        const { o, x } = findAny(w, op.item);
        if (op.outlet && op.outlet !== o.id && op.outlet !== o.seed) fail(`That conversation is on ${o.name ?? o.id}, not ${op.outlet}`);
        x.read = true;
        if (op.solo) {
            for (const other of list) delete other.fans.focus;
            for (const y of fanThreadItems(o, x.user)) if (!y.outbound) y.read = true;
            o.fans.focus = [{ id: x.id, at: w.now, solo: true, user: x.user }];
            return x.id;
        }
        o.fans.focus = [{ id: x.id, at: w.now }, ...(o.fans.focus ?? []).filter((f: any) => f.id !== x.id && !f.solo)].slice(0, 3);
        return x.id;
    },
    'fan.dm': (w: Work, op: In) => {
        const ref = String(op.to ?? op.user ?? '').trim();
        if (!ref) fail('Say who to message (a comment id or the fan\'s name)');
        let src: { o: any; x: any } | null = null;
        try { src = findAny(w, ref); } catch { /* by name below */ }
        const user = src?.x.user;
        if (!user) fail(`No fan called "${ref}" has written`, 'payload.to', 'not_found');
        const o = src!.o;
        if (o.fans.blocked?.[user]) fail(`${user} is blocked`);
        let id = `${src!.x.id}d`, n = 2;
        while ((o.inbox ?? []).some((m: any) => m.id === id)) id = `${src!.x.id}d${n++}`;
        (o.inbox ??= []).push({ id, at: w.now, user, kind: 'dm', outbound: true, about: src!.x.id, text: say(op.text, 'text', 600), replyAt: w.now, read: true, ...(op.by ? { by: byName(w, op.by) } : {}) });
        trimInbox(o);
        return id;
    },
    'fan.block': (w: Work, op: In) => {
        const ref = String(op.user ?? op.item ?? '').trim();
        let user: string | null = null, o: any = null;
        try { const hit = findAny(w, ref); user = hit.x.user; o = hit.o; } catch { fail(`No fan matching "${ref}"`, 'payload.user', 'not_found'); }
        if (op.undo) { delete o.fans.blocked?.[user!]; return; }
        (o.fans.blocked ??= {})[user!] = w.now;
        for (const x of [...(o.inbox ?? []), ...(o.comments ?? [])]) if (x.user === user) { x.blocked = true; x.read = true; }
        for (const x of o.pastComments ?? []) if (x.user === user) x.blocked = true;
        if (o.fans.focus) o.fans.focus = o.fans.focus.filter((f: any) => [...o.inbox, ...o.comments].find((x: any) => x.id === f.id)?.user !== user);
        delete o.fans.loyal?.[user!];
    },
    'fan.person': (w: Work, op: In) => {
        if (w.model) fail('A fan becomes a person by hand ("Meet this fan")');
        const o = outletFor(w, op.outlet);
        const user = String(op.user ?? '').trim().replace(/^@/, '');
        if (!user) fail('user: the fan\'s handle');
        const id = w.charId(op.who, 'payload.who');
        if (id === w.player()) fail('The player is not a fan');
        (o.fans.people ??= {})[user.toLowerCase()] = id;
        return id;
    },
    'fans.draft': (w: Work, op: In) => {
        const { x } = findAny(w, op.item);
        if (x.reply && !x.req) fail('That one has already been answered');
        if (op.clear) { delete x.draft; return x.id; }
        x.draft = { text: say(op.text, 'text', 600), by: byName(w, op.by), at: w.now };
        return x.id;
    },
    'comment.set': (w: Work, op: In) => {
        const { o, x } = find(w, 'comments', op.comment);
        if (op.reply !== undefined && w.model && x.reply && x.reply !== op.reply && !op.replace) fail(`${x.id} (${x.user}: "${preview(x.text)}") was already answered: "${preview(x.reply)}". If the story answers a different comment, find its id; if it is not listed, use comment.add with its words and the reply`);
        if (op.reply !== undefined) setReply(w, o, x, say(op.reply, 'reply', 300), op.by);
        if (op.pinned !== undefined) x.pinned = !!op.pinned;
        if (op.removed !== undefined) x.removed = !!op.removed;
        if (op.read !== undefined) x.read = !!op.read;
        return x.id;
    },
    'message.reply': (w: Work, op: In) => {
        const { o, x } = find(w, 'inbox', op.message);
        if (w.model && x.reply && x.reply !== (op.text ?? op.reply) && !op.replace) fail(`${x.id} (${x.user}) was already answered: "${preview(x.reply)}". If the story answers a different message, find its id; if it is not listed, use message.add with its words and the reply`);
        setReply(w, o, x, say(op.text ?? op.reply, 'text'), op.by);
        return x.id;
    },
    'request.offer': (w: Work, op: In) => {
        const o = outletFor(w, op.outlet);
        const user = String(op.user ?? op.to ?? '').trim().replace(/^@/, '');
        if (!user) fail('Say which fan (user)');
        const known = [...(o.inbox ?? []), ...(o.comments ?? [])].find((x: any) => x.user.toLowerCase() === user.toLowerCase());
        if (!known) fail(`No fan "${user}" on ${o.name}`, 'payload.user', 'not_found');
        if (o.fans.blocked?.[known.user]) fail(`${known.user} is blocked`);
        const kind = op.kind ?? 'video';
        if (!REQUEST_KINDS[kind] || CALL_KINDS.includes(kind)) fail(`kind must be one of: ${Object.keys(REQUEST_KINDS).filter(k => !CALL_KINDS.includes(k)).join(', ')}`);
        if ((o.inbox ?? []).some((m: any) => m.user === known.user && m.req?.kind === kind && ['offered', 'new', 'countered', 'accepted'].includes(m.req.status))) fail(`${known.user} already has an open ${REQUEST_KINDS[kind]} request`);
        const price = centsOf(op.priceCents, 'priceCents');
        const days = Math.max(1, Math.min(30, Math.round(Number(op.days ?? 5)) || 5));
        const id = op.id && ![...(o.inbox ?? [])].some((m: any) => m.id === String(op.id)) ? String(op.id).slice(0, 40) : nextId(w, 'm');
        const hours = kind === 'meet' ? Math.max(0.5, Math.min(24, Number(op.hours ?? 3) || 3)) : null;
        const meetAt = kind === 'meet' ? (op.at ? String(op.at).slice(0, 19) : `${addMinutes(w.now, 3 * 1440).slice(0, 10)}T19:00:00`) : null;
        o.inbox.push({ id, at: w.now, user: known.user, kind: 'request', offered: true, read: true,
            text: op.text ? say(op.text, 'text') : `${REQUEST_KINDS[kind]} for ${usd(price)}`,
            ...(op.by ? { replyBy: byName(w, op.by) } : {}),
            req: { kind, priceCents: price, ...(hours ? { minutes: Math.round(hours * 60), perMinCents: price / Math.round(hours * 60), callAt: meetAt } : { due: addMinutes(w.now, days * 1440) }), status: 'offered', offered: true, answerAt: addMinutes(w.now, between(30, 360, `${id}|offer|w`, 5)) } });
        for (const x of [...(o.inbox ?? []), ...(o.comments ?? [])]) if (x.user === known.user && (x.reply || x.outbound)) x.followed = true;
        trimInbox(o);
        return id;
    },
    'request.answer': (w: Work, op: In) => {
        const { o, x } = find(w, 'inbox', op.request, m => m.req);
        const r = x.req;
        if (r.status !== 'new') fail(`That request is ${r.status}; only new requests can be answered`);
        x.read = true;
        if (op.text) { setReply(w, o, x, say(op.text, 'text'), op.by); x.followed = true; }
        if (op.answer === 'accept') {
            r.status = 'accepted';
            if (op.callAt && BOOKED_KINDS.includes(r.kind)) r.callAt = String(op.callAt).slice(0, 19);
        } else if (op.answer === 'decline') r.status = 'declined';
        else if (op.answer === 'counter') {
            r.counterCents = r.kind === 'meet' ? centsOf(op.priceCents, 'priceCents (per hour)') / 60 : centsOf(op.priceCents, CALL_KINDS.includes(r.kind) ? 'priceCents (per minute)' : 'priceCents');
            r.status = 'countered';
            r.answerAt = addMinutes(w.now, between(120, 480, `${x.id}|wait`, 10));
        } else fail('answer must be accept, decline or counter');
    },
    'request.move': (w: Work, op: In) => {
        if (w.model) fail('A booking is moved or cancelled from the phone');
        const { x } = find(w, 'inbox', op.request, m => m.req);
        const r = x.req;
        if (!BOOKED_KINDS.includes(r.kind) || r.status !== 'accepted') fail('Only an accepted call or meetup can be moved or cancelled');
        if (op.cancel) { r.status = 'cancelled'; return; }
        const at = String(op.callAt ?? '').slice(0, 19);
        if (!/^\d{4}-\d\d-\d\dT\d\d:\d\d/.test(at) || diffMinutes(w.now, at.length === 16 ? `${at}:00` : at) < 0) fail('callAt: a time from now on, like 2026-10-12T21:00');
        r.callAt = at.length === 16 ? `${at}:00` : at;
    },
    'request.deliver': (w: Work, op: In) => {
        const { o, x } = find(w, 'inbox', op.request, m => m.req);
        const r = x.req;
        if (r.status !== 'accepted') fail(`That request is ${r.status}; only accepted requests can be delivered`);
        let gross = r.priceCents;
        if (BOOKED_KINDS.includes(r.kind)) {
            const early = diffMinutes(w.now, r.callAt);
            if (w.model && early > 15) fail(`The ${r.kind === 'meet' ? 'meetup' : 'call'} is booked for ${formatLong(r.callAt)}. Advance the clock first, or move it with request.answer before accepting`);
            const minutes = op.minutes != null ? Math.round(Number(op.minutes)) : r.minutes;
            if (!Number.isFinite(minutes) || minutes <= 0 || minutes > r.minutes * 2) fail(`minutes must be 1–${r.minutes * 2}`);
            r.minutesDone = minutes;
            gross = Math.round(minutes * r.perMinCents);
        }
        // A meetup is paid in person, not through the platform: no platform fee or hold.
        if (r.kind === 'meet' && o.payoutAccount) w.credit(o.payoutAccount, gross, `meetup with ${x.user} (paid in person)`);
        else saleRecord(w, { outlet: o.id, count: 1, priceCents: gross, memo: `${REQUEST_KINDS[r.kind]} for ${x.user}` }, true);
        r.status = 'delivered';
        r.paidCents = gross;
        r.deliveredAt = w.now;
        closeWorkFor(w, x.user, r.kind);
        if (MADE_KINDS.includes(r.kind)) linkCustom(w, o, x, op.project);
    },
};
function outletOfAny(w: Work, ref: unknown) {
    const id = lookup(w.s.outlets, ref) ?? Object.values(w.s.outlets).find(o => o.seed === String(ref ?? ''))?.id ?? fail(`Unknown outlet "${ref}"`, 'payload.outlet', 'not_found');
    return w.s.outlets[id]!;
}

/** The oldest accepted custom of this kind a fan ordered and has not had yet (a photo, video or clip sent to them). */
export function fanOrder(w: Work, to: string, kind: string) {
    const want = ({ video: 'video', photo: 'photos', audio: 'audio' } as Record<string, string>)[kind];
    if (!want) return null;
    const who = String(to ?? '').toLowerCase();
    const hits: any[] = [];
    for (const o of fanOutlets(w)) for (const x of o.inbox ?? []) {
        if (x.req?.kind !== want || x.req.status !== 'accepted' || x.blocked) continue;
        const u = String(x.user).toLowerCase();
        if (u === who || o.fans.people?.[u] === to) hits.push(x);
    }
    return hits.sort((a, b) => String(a.at).localeCompare(String(b.at)))[0] ?? null;
}
/** Whom a fan's handle belongs to in the story (fan.person), if anyone. */
export const fanPeople = (s: Work['s']) => Object.values(s.outlets).flatMap(o => Object.entries(((o.fans as any)?.people ?? {}) as Record<string, string>).map(([user, who]) => ({ outlet: o.id, user, who })));
