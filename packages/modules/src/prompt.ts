// What a story's state says, in lines a prompt can use (P08.2). Every line carries who may know it: everyone in the
// scene ('all'), only the named people (a private goal, a private meter, an account), or 'narrator' (a rule of the
// story that no character knows as such). The context builder (packages/intelligence) places lines by that, so a line
// cannot reach a section it may not be in. Facts, beliefs and memories are not here: they come from memory (P07).
//
// Tiers say what gives way when space is short: 0 now and here, 1 the scene and what binds it, 2 life around it,
// 3 background, 4 far away. `keep` lines of a section never give way. Pure: reads the state, decides nothing, and
// says nothing the state does not. Follows Continuum Next 0.99.160 (src/render.js) in what it covers.
import { runtime, type Bundle, type Catalog, type Reader, type World } from '@cn2/core';
import { bodyOwner, exposureOf, seesZone } from './sight.ts';
import { ruleClosing, ruleNotes } from './rules.ts';
import { currentPosture } from './person.ts';
import { canHear, canSee, type Ask } from './space.ts';
import { dealStatus, recentPushes } from './willing.ts';
import { feltLevel } from './substance.ts';
import { bandOf } from './bed.ts';
import { skillBand } from './skill.ts';
import { addMinutes, diffMinutes, happensOn } from './when.ts';
import { DETAIL as TIER_DETAIL, type Tier } from './tier.ts';
import { ON_THE_WAY, wayText, type Line as TravelLine, type Way } from './travel.ts';
import { sigWords } from './words.ts';
import { autopilotDid, bookedSoon, crewNote } from './media/plan.ts';

// Topics are literal words or phrases, never patterns supplied by a card.
export function mentionsTopic(text: string, topic: string): boolean {
    const literal = topic.normalize().trim().replace(/[.*+?^{}$()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+');
    return !!literal && new RegExp('(?<![\\p{L}\\p{M}\\p{N}_])' + literal + '(?![\\p{L}\\p{M}\\p{N}_])', 'iu').test(text);
}

export type Audience = 'all' | 'narrator' | readonly string[];
export type PromptLine = Readonly<{ id: string; text: string; for: Audience }>;
export type PromptSection = Readonly<{ id: string; title: string; tier: 0 | 1 | 2 | 3 | 4; keep: number; lines: readonly PromptLine[] }>;
export type PromptOptions = Readonly<{
    /** The newest message and the talk before it: what is mentioned is given more room. */
    recent?: string;
    /** How far ahead plans are given, in hours. */
    horizonHours?: number;
}>;

/* eslint-disable @typescript-eslint/no-explicit-any */
type Any = any;
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
export function clockText(t: string): string {
    const h = +t.slice(11, 13);
    return `${h % 12 || 12}:${t.slice(14, 16)} ${h < 12 ? 'AM' : 'PM'}`;
}
export function dateText(t: string): string {
    const d = new Date(Date.UTC(+t.slice(0, 4), +t.slice(5, 7) - 1, +t.slice(8, 10)));
    return `${DAYS[d.getUTCDay()]}, ${MONTHS[d.getUTCMonth()]} ${d.getUTCDate()}, ${d.getUTCFullYear()}`;
}
const longText = (t: string) => `${dateText(t)}, ${clockText(t)}`;
export function spanText(minutes: number): string {
    const m = Math.round(Math.abs(minutes)), say = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`;
    return m < 60 ? say(m, 'minute') : m < 48 * 60 ? `${say(Math.floor(m / 60), 'hour')}${m % 60 ? ` ${m % 60} min` : ''}` : say(Math.round(m / 1440), 'day');
}
const usd = (c: number) => `${c < 0 ? '-' : ''}$${(Math.abs(c) / 100).toLocaleString('en-US', { minimumFractionDigits: Math.abs(c) % 100 ? 2 : 0, maximumFractionDigits: 2 })}`;
const part = (h: number) => (h < 5 ? 'night' : h < 12 ? 'morning' : h < 17 ? 'afternoon' : h < 21 ? 'evening' : 'night');

/** Reads any installed module's selectors (a prompt has no module of its own to be limited by). */
export function askOf(cat: Catalog, bundle: Bundle, world: World): Ask & Reader {
    const rt = runtime(cat, bundle);
    return {
        has: (m: string) => rt.active.has(m),
        select: <T = unknown>(m: string, selector: string, ...args: unknown[]): T => {
            const f = rt.active.get(m)?.def.selectors[selector];
            if (!f) throw new Error(`no ${m}.${selector}`);
            return f(world[m], ...args) as T;
        },
    } as Ask & Reader;
}

/** A known piercing is not necessarily in sight. Keep the original fact and
 * audience intact. A combined profile line needs all its sites in view. */
export function piercingSight(cat:Catalog,bundle:Bundle,world:World,viewer:string|null):ReadonlyMap<string,string|null> {
    const out=new Map<string,string|null>();
    const r=askOf(cat,bundle,world);
    if (!r.has('knowledge') || !r.has('actor')) return out;
    type Fact={id:string;name:string;tags:string[];about?:string;zone?:string;knownBy:'all'|string[]};
    const facts=(world['knowledge'] as {facts?:Record<string,Fact>}).facts;
    for (const f of Object.values(facts ?? {})) {
        if (!f.zone && !f.tags.includes('body')) continue;
        if (!/\b(?:piercings?|pierced|jewel(?:ry|lery)|barbells?|navel ring|belly ring)\b/i.test(f.name)) continue;
        const id='fact:'+f.id, owner=bodyOwner(r,f);
        const text=f.name.replace(/^.{1,60}?\s+\u2014\s/,'').replace(/\bnot (?:her |his |their |the )?navel\b/ig,'');
        const sites=new Set<string>();
        if (f.zone && f.zone!=='any') sites.add(f.zone);
        if (/\b(?:navel|belly[ -]?(?:button|ring))\b/i.test(text)) sites.add('waist');
        if (/\b(?:christina|intimate|genital|pubic|vch|hch)\b/i.test(text)) sites.add('hips');
        if (/\bnipples?\b/i.test(text)) sites.add('chest');
        if (!sites.size) continue;
        out.set(id,null);
        if (!viewer || !owner || (f.knownBy!=='all' && !f.knownBy.includes(viewer))) continue;
        const exposure=exposureOf(r,owner);
        if (!exposure || ![...sites].every(z=>exposure[z]==='bare' && (owner===viewer || seesZone(r,viewer,owner,z)))) continue;
        const labels=[...sites].map(z=>z==='hips' && /\bchristina\b/i.test(text) ? 'hips (Christina piercing at the pubic mound)' : z);
        out.set(id,labels.join(', '));
    }
    return out;
}

export type SceneFrame = Readonly<{ now: string; player: string | null; place: string | null; present: readonly string[]; names: Readonly<Record<string, string>> }>;
/** When, where, who is here and who the player is. */
export function sceneFrame(cat: Catalog, bundle: Bundle, world: World): SceneFrame {
    const r = askOf(cat, bundle, world);
    const actors = r.has('actor') ? r.select<Array<{ id: string; name: string }>>('actor', 'all') : [];
    const player = r.has('scene') ? r.select<string | null>('scene', 'player') : null;
    const placeOf = (id: string | null) => (id && r.has('place') ? r.select<string | null>('place', 'placeOf', id) : null);
    const place = placeOf(player) ?? (r.has('scene') ? r.select<string | null>('scene', 'place') : null);
    const clock: Any = r.has('clock') && 'start' in (world['clock'] as object) ? r.select<string>('clock', 'at') : null;
    return {
        now: clock ?? '2026-01-01T09:00:00', player, place,
        present: actors.filter(a => (place ? placeOf(a.id) === place : a.id === player)).map(a => a.id),
        names: Object.fromEntries(actors.map(a => [a.id, a.name])),
    };
}

export function promptSections(cat: Catalog, bundle: Bundle, world: World, opts: PromptOptions = {}): PromptSection[] {
    const r = askOf(cat, bundle, world), f = sceneFrame(cat, bundle, world);
    const { now, player, place, present } = f;
    const w = world as Record<string, Any>;
    const has = (m: string) => r.has(m) && w[m] !== undefined;
    /** The city has a life of its own (city 1.1.0). */
    const cityLives = has('city') && Array.isArray(w['city'].lived);
    const name = (id: string | null | undefined) => (id ? f.names[id] ?? id : 'someone');
    const first = (id: string) => name(id).split(' ')[0]!;
    const side = (p: Any) => (p?.actor ? name(p.actor) : p?.name ?? 'someone');
    const placeRec = (id: string | null | undefined): Any => (id && has('place') ? r.select('place', 'get', id) : null);
    const placeName = (id: string | null | undefined) => wayText(r, placeRec(id)) ?? placeRec(id)?.name ?? 'somewhere';
    const tripBy = (by: string) => ({ walk: 'on foot', bike: 'by bike', car: 'by car', bus: 'by bus', ferry: 'by ferry', rideshare: 'in a ride' } as Record<string, string>)[by] ?? `in the ${has('item') ? r.select<Any>('item', 'get', by)?.name ?? by : by}`;
    const ago = (t: string) => diffMinutes(t, now);
    const here = new Set(present);
    const talk = sigWords(opts.recent ?? '');
    const mentioned = (...texts: Array<string | null | undefined>) => texts.some(t => t && [...sigWords(t)].some(x => talk.has(x)));

    const out: PromptSection[] = [];
    let sink: PromptLine[] = [];
    const line = (id: string, text: string | false | null | undefined, who: Audience = 'all') => { if (text) sink.push({ id, text: text.replace(/(?<!\.)([.!?])\.(?=\s|$)/g, '$1').trim(), for: who }); };
    const section = (id: string, title: string, tier: PromptSection['tier'], fill: () => void, keep = 0) => {
        sink = [];
        fill();
        if (sink.length) out.push({ id, title, tier, keep: Math.min(keep, sink.length), lines: sink });
    };
    const ALL = 1e9;

    // ---- now and here ----
    section('now', 'Now', 0, () => {
        line('time', `It is ${longText(now)} (${part(+now.slice(11, 13))}). No other time is the time now; times in earlier messages are past.`);
        const p = placeRec(place);
        if (p) {
            line('place', `Place: ${r.select<string[]>('place', 'up', place).map(placeName).join(', ')}.${p.detail ? ` ${p.detail}` : ''}`);
            const way = has('travel') ? w['travel'].way as Way | null : null;
            if (way && p.sort === ON_THE_WAY) line('way', `They ${way.back ? `turned back at ${clockText(way.since)}` : `left ${placeName(way.from)} at ${clockText(way.since)}`}, ${tripBy(way.by)}. ${way.held ? `They have stopped, with ${Math.ceil(way.minutes - way.gone)} minutes still to go.` : `They arrive in ${Math.ceil(way.minutes - way.gone)} minutes, when the clock has moved that far, not sooner.`}`);
            const doors = r.select<Any[]>('place', 'doors').filter(d => d.a === place || d.b === place);
            line('doors', doors.length > 0 && `Ways out: ${doors.map(d => `${d.name || d.kind || 'door'} to ${placeName(d.a === place ? d.b : d.a)}${d.state ? ` (${d.state})` : ''}`).join('; ')}.`);
        }
        if (has('environment')) {
            const we = w['environment'].weather;
            line('weather', we.text && !(we.at && ago(we.at) > 240) && `Weather: ${we.text}.`);
            line('light', place && w['environment'].light[place] && `Light here: ${w['environment'].light[place].now ?? w['environment'].light[place].own}.`);
        }
        if (has('scene')) line('scene', w['scene'].summary && `Scene: ${w['scene'].summary}`);
        const off = has('meter') ? w['meter'].offscreen : null;
        line('skip', off && ago(off.at) <= 30 && `During the time that passed (${clockText(off.from)} to ${clockText(off.at)}): ${off.text}. It is done.`);
        const g = has('game') ? w['game'].hands.at(-1) : null;
        line('game', g && ago(g.at) <= 60 && `Last hand: ${g.summary}`);
    }, ALL);

    const goods = (id: string, kind: 'worn' | 'carried') => (has('item') ? r.select<Any[]>('item', kind === 'worn' ? 'wornBy' : 'carriedBy', id) : []);
    const thing = (i: Any): string => {
        const inside = Object.values(w['item'].items as Record<string, Any>).filter(x => x.holder?.id === i.id);
        // A loan is due at a minute of the story, not at a date.
        const due = i.lent?.until && has('clock') ? addMinutes(now, i.lent.until - r.select<number>('clock', 'now')) : null;
        const lent = i.lent ? `lent by ${first(i.lent.by)}${due ? (ago(due) > 0 ? `, overdue since ${longText(due)}` : `, due back ${longText(due)}`) : ''}` : '';
        const stash = has('substance') ? w['substance'].stashes[i.id] : null;
        const more = [i.condition, lent, stash && `${stash.left} left`, inside.length && `holds ${inside.slice(0, 6).map(x => x.name).join(', ')}`].filter(Boolean).join('; ');
        return `${i.name}${i.qty !== 1 ? ` (${i.qty}${i.unit ? ` ${i.unit}` : ''})` : ''}${more ? ` (${more})` : ''}`;
    };
    const exposureOf = (id: string): Record<string, string> | null => (has('clothing') && has('item') ? r.select('clothing', 'exposure', id, goods(id, 'worn'), has('clock') ? r.select<number>('clock', 'now') : null) : null);

    section('present', 'Who is here', 0, () => {
        for (const id of present) {
            const d: Any = has('person') ? r.select('person', 'get', id) : null;
            const pose: Any = has('posture') ? r.select('posture', 'get', id) : null;
            const ex = exposureOf(id), worn = goods(id, 'worn'), held = goods(id, 'carried');
            const bits: string[] = [];
            const who = has('profile') ? w['profile'].persons[id] ?? w['profile'].npcs[id] : null;
            if (who) bits.push([who.age && `${who.age}`, who.gender, who.pronouns, who.job].filter(Boolean).join(', '));
            if (d?.description) bits.push(d.description);
            const posture = currentPosture(d, pose?.pose);
            const moved = posture.since && ago(posture.since) >= 6 ? ` (as of ${clockText(posture.since)})` : '';
            const partner = pose?.to && present.includes(pose.to) ? first(pose.to) : null;
            const seat = pose?.seat && placeRec(pose.seat);
            const position = [posture.text && posture.text + moved,
                pose?.legs && 'legs ' + pose.legs,
                partner && pose.facing && 'facing ' + pose.facing + ' relative to ' + partner,
                partner && pose.distance && pose.distance + ' (' + partner + ')',
                seat && !seat.hidden && seat.parent === place && 'seat: ' + seat.name].filter(Boolean);
            if (position.length) bits.push(position.join(', '));
            if (d?.activity) bits.push(`doing: ${d.activity}${d.activityAt && d.postureAt && d.activityAt < d.postureAt ? ' (before moving; may be over)' : ''}`);
            const home = has('voice') ? w['voice'].voices[id]?.home : null;
            if (d?.mood) bits.push(`mood: ${d.mood}${home ? ` (usually ${home})` : ''}`); else if (home) bits.push(`mood: ${home}, as usual`);
            if (d?.appearance && !(d.appearanceAt && ago(d.appearanceAt) > 120)) bits.push(`looks: ${d.appearance}`);
            if (worn.length) bits.push(`wearing: ${worn.map(i => thing(i) + (i.open === true ? ' [open]' : i.open === false ? ' [closed]' : '')).join(', ')}`); else if (ex) bits.push('wearing nothing');
            if (ex && worn.length) bits.push(`coverage: waist ${ex['waist']}, hips ${ex['hips']}`);
            if (held.length) bits.push(`holding or carrying: ${held.map(i => `${thing(i)}${i.inHand===2 ? ' [both hands]' : i.inHand ? ' [in hand]' : i.pocketed ? ' [put away]' : ''}`).join(', ')}`);
            line(`present:${id}`, `${name(id)}${id === player ? ' (the player\'s character)' : ''}: ${bits.filter(Boolean).join('; ') || 'here'}.`);
        }
        const near = place && placeRec(place)?.parent;
        if (near && player) for (const id of Object.keys(f.names)) {
            const at = r.select<string | null>('place', 'placeOf', id);
            if (here.has(id) || !at || placeRec(at)?.parent !== near) continue;
            const see = canSee(r, player, id), hear = canHear(r, player, id);
            line(`near:${id}`, `${name(id)} is not in this room but in ${placeName(at)}: ${see.answer === 'yes' ? 'can be seen from here' : 'cannot be seen from here'}, ${hear.answer === 'yes' ? 'can be heard' : hear.answer === 'no' ? 'cannot be heard' : 'may be heard'}.`);
        }
    }, ALL);

    section('bodies', 'Bodies and contact', 1, () => {
        if (has('touch')) {
            for (const c of r.select<Any[]>('touch', 'contacts')) if (here.has(c.a) && here.has(c.b)) line(`contact:${c.a}:${c.b}:${c.kind}`, `${first(c.a)} and ${first(c.b)}: ${c.kind}.`);
            for (const a of r.select<Any[]>('touch', 'acts')) if (here.has(a.a) && here.has(a.b)) line(`act:${a.a}:${a.b}:${a.act}`, `${first(a.a)} and ${first(a.b)}: ${a.label}${a.position ? `, ${a.position.label}` : ''}${a.mods.length ? ` (${a.mods.map((m: Any) => m.label).join(', ')})` : ''}.`);
        }
        for (const id of present) {
            const ex = exposureOf(id);
            const bare = ex ? Object.entries(ex).filter(([z, v]) => v === 'bare' && ['chest', 'waist', 'hips', 'back', 'legs'].includes(z)).map(([z]) => z) : [];
            if (ex && bare.includes('hips')) line(`bare:${id}`, `${first(id)} is bare at: ${bare.join(', ')}.`);
            if (has('mark')) for (const m of r.select<Any[]>('mark', 'all').filter(x => x.on.id === id)) line(`mark:${m.id}`, `On ${first(id)}${m.where ? `, ${m.where}` : ''}: ${m.what}.`, ex && m.where && Object.entries(ex).some(([z, v]) => v !== 'bare' && new RegExp(z.replace(/s$/, ''), 'i').test(m.where)) ? [id] : 'all');
            if (has('meter')) for (const def of r.select<Any[]>('meter', 'defs')) {
                const v = r.select<number | null>('meter', 'value', id, def.id);
                if (v === null || def.hidden) continue;
                const band = r.select<string | null>('meter', 'band', def.id, v);
                line(`meter:${id}:${def.id}`, band ? `${first(id)}: ${band}.` : !def.bands.length && `${first(id)}'s ${def.name.toLowerCase()}: ${Math.round(v * 10) / 10}${def.unit ? ` ${def.unit}` : ''}.`, def.private ? [id] : 'all');
            }
            if (has('cycle')) for (const c of r.select<Any[]>('cycle', 'all').filter(x => x.owner === id)) line(`cycle:${c.id}`, r.select<Any>('cycle', 'phase', c.id, now)?.phase?.text, c.private ? [id] : 'all');
            if (has('substance')) for (const l of substances(id)) line(`substance:${id}:${l.id}`, `${first(id)}: ${l.text}`);
            if (has('bed') && w['bed'].config.on && has('touch') && r.select<Any[]>('touch', 'acts').some(a => a.a === id || a.b === id)) {
                const at = has('meter') ? r.select<number | null>('meter', 'value', id, w['physique']?.config?.erectMeter ?? 'arousal') : null;
                const b = at === null ? null : bandOf(at), pr = w['bed'].profiles[id], cur = w['bed'].current[id];
                if (id !== player) line(`bed:${id}`, `${first(id)} is ${b ? b.label : 'not worked up yet'}${cur ? `; wants: ${cur}` : ''}${pr?.talk ? `; talks: ${pr.talk}` : ''}${pr?.noes?.length ? `; never: ${pr.noes.join(', ')}` : ''}.`, [id]);
            }
        }
        if (has('mark') && place) for (const m of r.select<Any[]>('mark', 'all').filter(x => x.on.id === place || (x.on.kind === 'item' && has('item') && r.select<Any>('item', 'get', x.on.id)?.holder?.id === place))) line(`mark:${m.id}`, `On ${m.on.id === place ? 'the room' : r.select<Any>('item', 'get', m.on.id).name}: ${m.what}${m.where ? ` (${m.where})` : ''}.`);
    }, ALL);

    function substances(id: string): Array<{ id: string; text: string }> {
        const s = w['substance'], lines: Array<{ id: string; text: string }> = [];
        for (const d of Object.values(s.defs) as Any[]) {
            const felt = feltLevel(s, id, d.id), run = s.intake[id]?.[d.id];
            const band = [...d.bands].reverse().find((b: Any) => felt >= b.atLeast);
            if (band && felt > 0) lines.push({ id: d.id, text: `${band.text}${s.profiles[id]?.[d.id] ? ` (when so: ${s.profiles[id][d.id]})` : ''}.` });
            if (run?.pending.some((x: Any) => x.done < x.amount)) lines.push({ id: `${d.id}:on`, text: `the ${d.name.toLowerCase()} is still coming on.` });
            if (run?.after && diffMinutes(now, run.after.until) > 0) lines.push({ id: `${d.id}:after`, text: `${run.after.text}.` });
            if (felt > 0) for (const m of d.mixes) if (s.defs[m.with] && feltLevel(s, id, m.with) > 0) lines.push({ id: `${d.id}:${m.with}`, text: `${m.text}.` });
            if (s.config.cravings !== false && d.dependentAt !== undefined && (run?.tol ?? 0) >= d.dependentAt && run?.lastUse && felt <= 0) {
                const c = [...d.cravings].reverse().find((x: Any) => ago(run.lastUse) >= x.afterHours * 60);
                if (c) lines.push({ id: `${d.id}:craving`, text: `${c.text}.` });
            }
        }
        return lines;
    }

    // Explicit references only. The plan never supplies a phone transition,
    // and the phone never supplies consent. Render solely to the deal audience.
    const link=/^through-call:([a-zA-Z0-9_-]{1,128})$/;
    const session=/^call:([a-zA-Z0-9_-]{1,128})$/;
    const detail=(e:Any)=>session.test(e.detail)?'':e.detail;
    const reminder=(d:Any,plan:string)=>{
        const p=has('schedule')?w['schedule'].plans[plan]:undefined;
        if(!p || p.id!==plan)return 'Event link unresolved. Check the terms with the parties.';
        const when=longText(p.at);
        if(p.status==='missed'||p.status==='cancelled')return p.status+' at '+when+'. No fulfilled condition established. Check what follows.';
        const id=session.exec(p.detail)?.[1];
        const call=id&&has('phone')?w['phone'].calls.find((c:Any)=>c.id===id):undefined;
        if(!id){
            if(p.status==='done')return 'Plan marked done. No linked call ending established.';
            return (ago(p.at)<0?'pending at '+when+', in '+spanText(ago(p.at)):'due at '+when)+
                ', no linked call yet. Agreement still active until the matching call ends.';
        }
        const joined=call && [call.from.actor,call.to.actor].some(x=>x && d.parties.includes(x));
        if(!joined || call.at<d.at || !call.reached || call.dropped || ['missed','declined'].includes(call.status)){
            const outcome=!joined||call.at<d.at?'unconfirmed':call.dropped?'dropped':call.status==='declined'?'declined':'missed or unreachable';
            return 'Call '+outcome+'. No fulfilled condition established. Check what follows.';
        }
        if(call.status==='ended' && call.answered && call.over)return 'Matching call ended. End condition reached. No movement or further permission implied.';
        return 'Call '+call.status+'. Agreement still active until the matching call ends. No permission implied.';
    };
    // ---- what is agreed, refused and ruled ----
    if (has('consent')) {
        const c = w['consent'];
        section('limits', 'Limits and answers (nobody crosses one, whoever knows of it)', 1, () => {
            for (const l of Object.values(c.limits) as Any[]) line(`limit:${l.id}`, `${name(l.who)}: ${l.name}${l.firm ? ' (firm)' : ' (may change)'}.`, here.has(l.who) ? 'narrator' : [l.who]);
            for (const id of present) if (id !== player) for (const s of Object.values(c.stances[id] ?? {}) as Any[]) line(`stance:${id}:${s.id}`, `${first(id)}, ${s.what}: ${s.stance}${s.note ? ` (${s.note})` : ''}.`, [id]);
            for (const id of present) for (const x of recentPushes(c, id, null, now)) line(`push:${id}:${x.at}:${x.by}`, `${first(id)} said no and ${first(x.by)} pushed (${spanText(ago(x.at))} ago). ${first(id)} has not forgotten.`, [id, x.by]);
        }, ALL);
        const LABEL: Record<string, string> = { agreed: 'Agreed', pending: 'Proposed, not agreed', recheck: 'Agreed while impaired: does not count until asked again sober', declined: 'Declined', withdrawn: 'Withdrawn' };
        section('deals', 'Agreements', 1, () => {
            for (const d of Object.values(c.deals) as Any[]) {
                const st = dealStatus(d);
                if (!LABEL[st]) continue;
                const old = st === 'pending' && ago(d.at) > 1440 ? ` (asked ${dateText(d.at)}, never answered)` : ago(d.at) > 1440 ? ` (${dateText(d.at)})` : '';
                const links=(d.terms as string[]).filter(t=>link.test(t));
                const terms=(d.terms as string[]).filter(t=>!link.test(t));
                const condition=st==='agreed' && links.length===1 && terms.length
                    ? ' '+reminder(d,link.exec(links[0]!)![1]!) : '';
                line(`deal:${d.id}`, `${LABEL[st]}${old}: ${d.name}${terms.length ? `. Terms: ${terms.join('; ')}` : ''} [${d.parties.map((p: string) => `${first(p)}: ${d.responses[p]?.answer === 'pending' ? 'no answer yet' : d.responses[p]?.answer ?? 'no answer yet'}`).join(', ')}].${condition}`, d.parties);
            }
            for (const x of Object.values(c.permits) as Any[]) line(`permit:${x.id}`, `Standing: ${first(x.from)} lets ${first(x.who)} ${x.name} without asking${x.every ? `, about every ${x.every} days` : ''}.`, [x.who, x.from]);
        }, ALL);
    }
    section('rules', 'Rules of this story', 1, () => {
        ruleNotes(r).forEach((t, i) => line(`rule:${i}`, String(t), 'narrator'));
        if (has('notes')) line('notes', w['notes'].text, 'narrator');
    }, ALL);
    section('closing', 'Remember', 0, () => ruleClosing(r).forEach((t, i) => line(`closing:${i}`, String(t), 'narrator')), ALL);

    // ---- the clock's business ----
    const horizon = (opts.horizonHours ?? 72) * 60;
    section('due', 'Due now', 0, () => {
        if (has('schedule')) for (const e of Object.values(w['schedule'].plans) as Any[]) if (e.status === 'due' || (e.status === 'pending' && ago(e.at) >= 0)) line(`plan:${e.id}`, session.test(e.detail) ? `${e.name}: scheduled for ${longText(e.at)}. Check the call separately.` : `${e.name}${detail(e) ? ` (${detail(e)})` : ''}: was due ${ago(e.at) < 1440 ? clockText(e.at) : longText(e.at)}${ago(e.at) >= 1 ? `, ${spanText(ago(e.at))} ago` : ''}, and has not happened yet.`);
        if (has('await')) for (const x of r.select<Any[]>('await', 'open', now)) if (x.due) line(`wait:${x.id}`, `${side(x.from)} would have answered ${side(x.who)} about ${x.about} by now.`, x.who.actor ? [x.who.actor] : 'all');
        if (has('timer')) for (const t of r.select<Any[]>('timer', 'at', now)) line(`timer:${t.what}`, `${t.what}: started ${clockText(t.from)}, done ${diffMinutes(now, t.until) > 0 ? `in ${spanText(diffMinutes(now, t.until))}` : `${spanText(ago(t.until))} ago`}.`);
    }, ALL);
    section('schedule', 'Coming up', 2, () => {
        if (!has('schedule')) return;
        const plans = (Object.values(w['schedule'].plans) as Any[]).filter(e => e.status === 'pending' && ago(e.at) < 0 && -ago(e.at) <= horizon).sort((a, b) => a.at.localeCompare(b.at));
        for (const e of plans) line(`plan:${e.id}`, `${e.name}: ${longText(e.at)}, in ${spanText(ago(e.at))}${detail(e) ? `. ${detail(e)}` : ''}. It has not happened.`);
    }, 3);
    section('calendar', 'Today in town', 3, () => {
        if (!has('calendar')) return;
        for (const e of r.select<Any[]>('calendar', 'all')) {
            if (happensOn(e.when, now.slice(0, 10)) && !(e.cancelled ?? []).includes(now.slice(0, 10))) line(`event:${e.id}`, `${e.name}${e.from ? `, ${e.from}${e.to ? ` to ${e.to}` : ''}` : ''}${e.place ? ` at ${placeName(e.place)}` : ''}${e.about ? `: ${e.about}` : ''}.`);
        }
    });

    // ---- things, phones, places ----
    section('objects', 'Things here', 1, () => {
        if (!has('item') || !place) return;
        const inside = (at: string): boolean => at === place || (!!placeRec(at)?.parent && !['room', 'building', 'home'].includes(placeRec(at).kind) && inside(placeRec(at).parent));
        for (const i of Object.values(w['item'].items) as Any[]) if (i.holder?.kind === 'place' && inside(i.holder.id)) line(`item:${i.id}`, `${thing(i)}${i.holder.id !== place ? `, on ${placeName(i.holder.id)}` : ''}.`);
        if (sink.length > 30) sink = sink.filter(l => mentioned(l.text)).concat(sink.filter(l => !mentioned(l.text))).slice(0, 30);
    }, 8);
    section('phones', 'Phones', 2, () => {
        if (has('text')) for (const id of present) {
            const mine = r.select<Any[]>('text', 'arrived', now).filter(t => t.to.actor === id && ago(t.at) <= 2880), unread = mine.filter(t => !t.read);
            if (unread.length && id === player) line(`unread:${id}`, `${first(id)}'s phone has ${unread.length} unread (from ${[...new Set(unread.map(t => side(t.from)))].join(', ')}). Only ${first(id)} decides when to read.`, [id]);
            for (const t of (id === player ? mine.filter(x => x.read) : mine).slice(-4)) line(`text:${t.id}`, `Text from ${side(t.from)} to ${first(id)}, ${clockText(t.at)}${t.read ? '' : ' (unread)'}: "${t.text}"`, [id, ...(t.from.actor ? [t.from.actor] : [])]);
        }
        if (has('phone')) {
            const s = w['phone'], both = (x: Any) => [x.from, x.to].flatMap((p: Any) => (p.actor ? [p.actor] : []));
            for (const x of s.calls as Any[]) {
                const a = x.from.actor, b = x.to.actor;
                if (x.status === 'connected' && (here.has(a) || here.has(b))) line(`call:${x.id}`, `${side(x.from)} and ${side(x.to)} are on the phone, since ${clockText(x.answered)}. They hear each other; neither sees the other.`, both(x));
                if (x.status === 'ringing' && here.has(b) && x.reached) line(`call:${x.id}`, `${first(b)}'s phone is ringing: ${side(x.from)}. ${b === player ? `Only ${first(b)} decides whether to answer.` : 'Nobody has answered yet.'}`, [b]);
                if (x.status === 'ringing' && here.has(a)) line(`calling:${x.id}`, `${first(a)} is calling ${side(x.to)}: it rings, and nobody has answered yet.`, [a]);
                if ((x.status === 'missed' || x.status === 'declined') && ago(x.over) <= 1440) {
                    if (here.has(a)) line(`called:${x.id}`, `${first(a)} called ${side(x.to)} at ${clockText(x.at)}; nobody answered.`, [a]);
                    if (here.has(b) && x.reached) line(`missed:${x.id}`, `${first(b)} ${x.status === 'missed' ? 'missed' : 'turned down'} a call from ${side(x.from)} at ${clockText(x.at)}.`, [b]);
                }
            }
            for (const id of present) if (s.off.includes(id)) line(`off:${id}`, `${first(id)}'s phone is off.`, [id]);
            if (place && r.select<string[]>('place', 'up', place).some(x => s.dark.includes(x))) line('reception', 'Phones have no reception here.');
        }
        // What they wrote to someone who is not here, and has not answered (with the phone page a player texts without a line of the story).
        if (has('phone') && has('text')) for (const id of present) {
            const all = r.select<Any[]>('text', 'arrived', now), same = (p: Any, q: Any) => side(p).toLowerCase() === side(q).toLowerCase();
            for (const t of all.filter((x, i) => x.from.actor === id && !here.has(x.to.actor) && ago(x.at) <= 1440 && !all.slice(i + 1).some(y => y.to.actor === id && same(y.from, x.to))).slice(-4)) line(`sent:${t.id}`, `${first(id)} texted ${side(t.to)}, ${clockText(t.at)}: "${t.text}". No answer yet.`, [id]);
        }
        if (has('await')) for (const x of r.select<Any[]>('await', 'open', now)) if (!x.due) line(`wait:${x.id}`, `${side(x.who)} is waiting to hear from ${side(x.from)} about ${x.about}. No answer exists yet.`, x.who.actor ? [x.who.actor] : 'all');
        if (has('order')) for (const o of r.select<Any[]>('order', 'all')) if (['ordered', 'arrived'].includes(o.status)) line(`order:${o.id}`, `${o.items.join(', ')}${o.from ? ` from ${o.from}` : ''}: ${o.status === 'ordered' ? `arrives ${longText(o.arrives)}` : 'delivered, waiting'}.`);
    });
    section('places', 'Places', 3, () => {
        if (!has('place')) return;
        for (const p of r.select<Any[]>('place', 'all')) {
            if (p.hidden) continue;
            const st = has('hours') ? r.select<{ text: string } | null>('hours', 'status', p.id, now) : null;
            const offers = has('prices') ? Object.values(w['prices'].venues[p.id]?.offers ?? {}).slice(0, 6) as Any[] : [];
            const isHere = !!place && r.select<string[]>('place', 'up', place).includes(p.id);
            if ((st || offers.length) && (isHere || mentioned(p.name))) line(`venue:${p.id}`, `${p.name}${isHere ? ' (here)' : ''}: ${[st?.text, offers.length && `prices: ${offers.map(o => `${o.item} ${usd(o.cents)}`).join(', ')}`].filter(Boolean).join('; ')}.`);
        }
        if (has('prices')) for (const p of r.select<Any[]>('prices', 'all')) if (mentioned(p.item)) line(`price:${p.item}`, `${p.item}: about ${usd(p.cents)}${p.per ? ` ${p.per}` : ''}.`);
        if (has('travel') && place) for (const l of Object.values(w['travel'].lines ?? {}) as TravelLine[]) if (l.shut && (!l.shut.until || ago(l.shut.until) < 0) && (mentioned(l.name) || [l.a, l.b].some(x => r.select<string[]>('place', 'up', place).includes(x)))) line(`line:${l.id}`, `${l.name} is closed ${ago(l.shut.from) < 0 ? `from ${longText(l.shut.from)} ` : ''}${l.shut.until ? `until ${longText(l.shut.until)}` : 'until further notice'}${l.shut.why ? `: ${l.shut.why}` : ''}.`);
        if (has('travel') && place) for (const t of r.select<Any[]>('travel', 'trips').slice(-2)) if (ago(t.at) < 720) line(`trip:${t.at}`, `${t.who.map(first).join(', ')} came from ${placeName(t.from)} to ${placeName(t.to)} ${tripBy(t.by)}${t.miles ? `, ${t.miles} miles` : ''}.`);
    });

    // ---- who people are ----
    section('voices', 'How they talk and who they are (each their own person)', 1, () => {
        const recent = (opts.recent ?? '').normalize();
        const sheet = (id: string) => {
            const v = has('voice') ? w['voice'].voices[id] : null;
            if (!v) return;
            const bits = [v.dialect, v.manner, v.rhythm && `rhythm: ${v.rhythm}`, v.humor && `humor: ${v.humor}`, v.names && `calls people: ${v.names}`, v.upset && `upset: ${v.upset}`, v.argues && `argues: ${v.argues}`, v.affection && `affection: ${v.affection}`, v.notices && `notices first: ${v.notices}`, v.phrases?.length && `sounds like: ${v.phrases.join(' / ')}`, v.never?.length && `never says: ${v.never.join(' / ')}`, v.unlike && `unlike: ${v.unlike}`].filter(Boolean);
            line(`voice:${id}`, `${name(id)}: ${bits.join('; ')}.`);
            for (const h of v.habits ?? []) if (h.when.some((x: string) => mentionsTopic(recent, x))) line(`habit-of:${id}:${h.when[0]}`, `When ${h.when.join(' or ')} comes up, ${first(id)} ${h.does}.`);
        };
        // Who the player plays, for the narrator to answer to; how they talk and what they do is the player's.
        const own: Any = player && has('person') ? r.select('person', 'get', player) : null;
        line(`profile:${player}`, own?.profile && `${name(player)} (the player's; never written for them): ${own.profile.replace(/\s*\n+\s*/g, ' ')}`, 'narrator');
        for (const id of present) if (id !== player) {
            sheet(id);
            const d: Any = has('person') ? r.select('person', 'get', id) : null;
            line(`profile:${id}`, d?.profile && `${name(id)}: ${d.profile.replace(/\s*\n+\s*/g, ' ')}`);
            const n: Any = has('profile') ? w['profile'].npcs[id] : null, per: Any = has('profile') ? w['profile'].personas[id] : null;
            line(`npc:${id}`, n && `${name(id)}: ${[n.from && `from ${n.from}`, n.home && `lives ${n.home}`, n.ties, ...(n.conflicts ?? [])].filter(Boolean).join('; ')}.`);
            line(`persona:${id}`, per && `${name(id)} at heart: ${Object.values(per.core).join('; ')}${per.contradictions.length ? `. And yet: ${per.contradictions.join('; ')}` : ''}.`);
            if (per) for (const [k, t] of Object.entries(per.situations) as Array<[string, string]>) if (mentioned(k, t)) line(`persona:${id}:${k}`, `${first(id)}, ${k}: ${t}.`);
        }
        const n = has('voice') ? w['voice'].narration : null;
        line('narration', n && `The narration: ${[n.voice, n.rhythm && `rhythm: ${n.rhythm}`, n.description && `description: ${n.description}`, n.humor && `humor: ${n.humor}`, n.avoid?.length && `avoid: ${n.avoid.join(', ')}`].filter(Boolean).join('; ')}.`, 'narrator');
    }, ALL);
    section('traits', 'What they are like', 2, () => {
        const t = has('trait') ? w['trait'] : null;
        for (const id of present) {
            if (t) {
                for (const [g, vals] of Object.entries(t.traits[id] ?? {}) as Any[]) for (const [k, v] of Object.entries(vals) as Any[]) if ((id !== player || v.shared) && (!v.keys?.length || v.keys.some((x: string) => (opts.recent ?? '').toLowerCase().includes(x.toLowerCase())))) line(`trait:${id}:${g}:${k}`, `${first(id)}, ${g.toLowerCase()}, ${k}: ${v.value}.`, v.shared || id !== player ? 'all' : [id]);
                const dev = t.dev[id];
                if (dev && id !== player) line(`traits:${id}`, (Object.keys(dev.core).length > 0 || Object.keys(dev.learned).length > 0) && `${first(id)} is ${[...Object.entries(dev.core).map(([k, v]) => (v ? `${k} (${v})` : k)), ...Object.entries(dev.learned).filter(([, v]: Any) => v.level).map(([k, v]: Any) => `${v.level > 1 ? 'very ' : v.level < 0 ? 'less ' : ''}${k}`)].join('; ')}. A bad day changes the mood, not this.`);
                if (id !== player) for (const d of Object.values(t.drives[id] ?? {}) as Any[]) if (d.level >= 60 && d.act) line(`drive:${id}:${d.id}`, `${first(id)} feels the pull of ${d.name}: ${d.act}. They may act on it when a moment suits, or not.`, [id]);
            }
            if (has('love') && w['love'].on && w['love'].people[id]) line(`love:${id}`, `${first(id)} feels loved through ${(w['love'].people[id].receives ?? []).join(', ') || 'no one thing'}; shows it through ${(w['love'].people[id].gives ?? []).join(', ') || 'no one thing'}.`, [id]);
        }
    });
    section('ties', 'Between them (each line is one direction; a feeling not listed is not known, which is not the same as none)', 1, () => {
        if (!has('relation')) return;
        for (const p of r.select<Any[]>('relation', 'pairs')) if (here.has(p.a) || here.has(p.b)) line(`pair:${p.key}`, `${first(p.a)} and ${first(p.b)}: ${r.select<string[]>('relation', 'statuses', p.a, p.b).join(', ') || p.status}${p.since ? ` since ${dateText(p.since)}` : ''}${p.firsts.length ? `. Already happened between them: ${p.firsts.map((x: Any) => x.what).join(', ')}` : ''}.`, [p.a, p.b]);
        for (const t of r.select<Any[]>('relation', 'ties')) if (here.has(t.from)) {
            const vals = Object.entries(t.values as Record<string, number>).filter(([, v]) => v).sort((a, b) => Math.abs(b[1]) - Math.abs(a[1])).slice(0, 6).map(([k, v]) => `${k} ${v}`).join(', ');
            line(`tie:${t.from}:${t.to}`, (t.summary || vals) && `${first(t.from)} toward ${first(t.to)}: ${[t.summary, vals].filter(Boolean).join('; ')}.`, [t.from]);
        }
    }, 4);
    section('wants', 'What they want', 2, () => {
        if (!has('goal')) return;
        const open = r.select<Any[]>('goal', 'goals').filter(g => g.status === 'open' && here.has(g.who) && g.who !== player).sort((a, b) => b.priority - a.priority);
        for (const g of open) line(`goal:${g.id}`, `${first(g.who)} wants to ${g.title}${g.motive ? `, because ${g.motive}` : ''}${g.deadline ? `, by ${longText(g.deadline)}` : ''}.`, [g.who]);
        // What was agreed or asked is known to those it concerns (goal 1.1.0).
        const all = new Map(r.select<Any[]>('goal', 'goals').map(g => [g.id, g])), doing = (g: Any, alt?: number) => (alt ? g.alternatives?.[alt - 1]?.title : g.doing) ?? g.title;
        for (const g of all.values()) if (g.status === 'open' && g.kind === 'appointment' && g.at && g.agreed?.length) {
            const who = [g.who, ...g.agreed];
            if (who.some(x => here.has(x))) line(`agreed:${g.id}`, `${who.map(first).join(' and ')} have agreed: ${doing(g)}, ${longText(g.at)}.`, who);
        }
        for (const a of (w['goal'].asks ? r.select<Any[]>('goal', 'asks') : [])) if (a.status === 'open' && all.has(a.goal) && (here.has(a.who) || here.has(a.to))) line(`ask:${a.id}`, `${first(a.who)} has asked ${first(a.to)}${a.kind === 'move' ? ' to move what they had planned' : ''}: ${doing(all.get(a.goal), a.alt)}, ${longText(a.at)}. No answer yet${a.to === player ? `; only ${first(a.to)} can give it` : ''}.`, [a.who, a.to]);
        for (const a of r.select<Any[]>('goal', 'away').slice(-12)) if (here.has(a.who) && ago(a.to) < 2880) {
            line(`away:${a.id}`, `${first(a.who)} ${a.what} (${clockText(a.from)} to ${clockText(a.to)}).`, a.knownBy.length ? a.knownBy : [a.who]);
            if (a.visible.length) line(`away-shows:${a.id}`, `It shows on ${first(a.who)}: ${a.visible.join(', ')}.`);
        }
    });
    section('routine', 'Their usual week', 3, () => {
        if (has('habit')) for (const h of r.select<Any[]>('habit', 'all')) if (h.who !== player && (here.has(h.who) || mentioned(h.what))) line(`habit:${h.id}`, `${first(h.who)}: ${h.what}${h.when ? `, ${h.when}` : ''}${h.place ? `, ${placeName(h.place)}` : ''}${h.perWeek ? ` (${r.select<number>('habit', 'count', h.id, now)} of ${h.perWeek} this week)` : ''}.`, h.private ? [h.who] : 'all');
        if (has('skill') && has('meter')) for (const id of present) {
            const vals = r.select<Record<string, number>>('meter', 'of', id);
            for (const t of r.select<Any[]>('skill', 'tasks')) { const v = vals[t.skill] ?? vals[`skill-${t.skill}`]; if (v !== undefined && mentioned(t.name, ...(t.words ?? []))) line(`skill:${id}:${t.id}`, `${first(id)} at ${t.name}: ${skillBand(v)}.`); }
        }
    });

    // ---- people and business around ----
    section('elsewhere', 'Elsewhere (not here; they do not walk in unless the story brings them)', 3, () => {
        if (has('place')) for (const id of Object.keys(f.names)) if (!here.has(id)) {
            const at = r.select<string | null>('place', 'placeOf', id), d: Any = has('person') ? r.select('person', 'get', id) : null;
            line(`else:${id}`, `${name(id)}: ${at ? placeName(at) : 'whereabouts not recorded'}${d?.activity && !(d.activityAt && ago(d.activityAt) > 720) ? `, ${d.activity}` : ''}.`);
        }
        if (has('resident')) {
            const day = new Date(Date.UTC(+now.slice(0, 4), +now.slice(5, 7) - 1, +now.slice(8, 10))).getUTCDay(), hm = now.slice(11, 16);
            for (const x of r.select<Any[]>('resident', 'all')) {
                const slot = x.routine.find((q: Any) => q.days.includes(day) && hm >= q.from && hm < q.to), lives = cityLives ? r.select<Any>('city', 'lifeNow', x.id, x.name, now) : null;
                const around = !lives?.away && !lives?.sick && slot && place && slot.place && r.select<string[]>('place', 'up', place).includes(slot.place);
                if (!around && !mentioned(x.name)) continue;
                line(`resident:${x.id}`, `${x.name}${x.age ? `, ${x.age}` : ''}${x.job ? `, ${x.job}` : ''}${around ? `: here now, ${slot.doing}` : ''}${x.manner ? `. ${x.manner}` : ''}.${mentioned(x.name) ? latelyOf(x, lives) : ''}`);
            }
        }
    });
    /** How a resident is doing and what has lately happened to them: more for someone the story follows closely. */
    function latelyOf(x: Any, lives: Any): string {
        if (!lives) return '';
        const n = TIER_DETAIL[has('tier') ? r.select<Tier>('tier', 'of', x.id) : 'background'];
        const state = [lives.partner && `seeing ${lives.partner.name}${lives.partner.engaged ? ' (engaged)' : ''}`, lives.away && `away (${lives.away.where}) until ${dateText(lives.away.until)}`, lives.sick && 'home sick'].filter(Boolean).slice(0, n);
        const news = [...x.notes.filter((q: Any) => q.at <= now), ...r.select<Any[]>('city', 'lifeOf', x.name, now)].sort((p: Any, q: Any) => p.at.localeCompare(q.at)).slice(n ? -n : Infinity);
        return `${state.length ? ` Now: ${state.join('; ')}.` : ''}${news.length ? ` Lately: ${news.map((q: Any) => `${q.text} (${dateText(q.at)})`).join('; ')}.` : ''}`;
    }
    section('stranger', 'Someone here', 1, () => {
        if (has('encounter')) for (const e of r.select<Any[]>('encounter', 'open')) if (e.name && e.place === place) stranger(e);
    }, ALL);
    function stranger(e: Any) {
        line(`encounter:${e.id}`, `${e.name}${e.age ? `, ${e.age}` : ''}: ${[e.look, e.style, e.manner, e.job, e.reason && `here because ${e.reason}`].filter(Boolean).join('; ')}. A stranger: they give their name if asked, and may leave.`);
        // Whom they have warmed to by now, what they like and the campaign's own word on them: the writer's to know.
        const def: Any = w['encounter'].defs[e.def], drawn = (def?.drawnTo ?? []).filter((d: Any) => diffMinutes(e.at, now) >= d.from).map((d: Any) => first(d.who));
        if (drawn.length) line(`encounter-drawn:${e.id}`, `${e.name} is drawn to ${drawn.join(' and ')} by now. They can be turned down, and nothing about it is settled.`, 'narrator');
        if (e.interests?.length) line(`encounter-likes:${e.id}`, `What ${e.name} is into (it shows only in how they act, or if it comes up): ${e.interests.join('; ')}.`, 'narrator');
        if (def?.note) line(`encounter-note:${e.id}`, def.note, 'narrator');
        if (e.limits?.length) line(`encounter-limits:${e.id}`, `${e.name}'s limits: ${e.limits.join('; ')}.`, 'narrator');
    }
    section('money', 'Money and work', 2, () => {
        if (has('money')) {
            for (const a of r.select<Any[]>('money', 'accounts')) line(`account:${a.id}`, `${a.name}: ${usd(a.cents)}.`, a.owner ? [a.owner] : 'all');
            for (const d of r.select<Any[]>('money', 'debts')) if (d.cents) line(`debt:${d.id}`, `Owed: ${usd(d.cents)}, ${d.name}${d.due ? `, due ${longText(d.due)}` : ''}.`, d.owner ? [d.owner] : 'all');
            for (const b of r.select<Any[]>('money', 'bills')) if (b.next && -ago(b.next) <= horizon) line(`bill:${b.id}`, `${b.name}: ${usd(b.cents)}, ${ago(b.next) > 0 ? 'overdue since' : 'due'} ${dateText(b.next)}${b.autopay ? ' (paid automatically)' : ''}.`, b.owner ? [b.owner] : 'all');
        }
        if (has('work')) for (const [id, list] of Object.entries(w['work'].employment) as Array<[string, Any[]]>) for (const j of list) if (here.has(id)) { const job = w['work'].jobs[j.job]; line(`job:${id}:${j.job}`, job && `${first(id)} works as ${job.name}${job.place ? ` at ${placeName(job.place)}` : ''}${job.schedule ? `, ${job.schedule}` : ''}, ${usd(job.payCents)} a shift${j.owed ? `, ${usd(j.owed)} owed` : ''}.`); }
        if (has('work') && mentioned('work job jobs hiring wages')) for (const j of (Object.values(w['work'].jobs) as Any[]).filter(x => x.open).slice(0, 4)) line(`opening:${j.id}`, `Hiring: ${j.name}${j.place ? ` at ${placeName(j.place)}` : ''}, ${usd(j.payCents)} a shift.`);
        if (has('business')) for (const b of r.select<Any[]>('business', 'all')) {
            const perks = r.select<Any[]>('business', 'openPerks', b.id);
            if (perks.length || mentioned(b.name, b.kind)) line(`business:${b.id}`, `${b.name} (${b.kind})${b.person ? `, ${name(b.person)}` : ''}${b.about ? `: ${b.about}` : ''}${perks.length ? `. Open offers: ${perks.map(x => x.text).join('; ')}` : ''}.`, b.knownBy === 'all' ? 'all' : b.knownBy);
        }
    });
    section('gear', 'Equipment status for existing items (do not count again)', 2, () => {
        if (has('gear')) for (const g of r.select<Any[]>('gear', 'fitted')) {
            const def: Any = r.select('gear', 'def', g.profile), item: Any = r.select('item', 'get', g.item);
            if (!def || !item) continue;
            const stats = def.stats.filter((s: Any) => g.stats[s.id] !== undefined).map((s: Any) => {
                const v = g.stats[s.id], text = v <= s.min && s.zeroText ? s.zeroText : s.low !== undefined && v <= s.low ? s.lowText || 'low' : s.ready !== undefined && v >= s.ready ? s.readyText : '';
                return { text: `${s.name} ${Math.round(v * 10) / 10}${s.unit ? ` ${s.unit}` : ''}${text ? ` (${text})` : ''}`, matters: !!text };
            });
            const parts = r.select<Any[]>('gear', 'parts', g.item).filter(x => x.state !== 'ok').map(x => { const pd = def.parts.find((q: Any) => q.id === x.id); return `${x.name}: ${x.state === 'failed' ? pd?.failure || 'failed' : pd?.symptom || x.state}`; });
            const news = g.news.filter((x: Any) => ago(x.at) < 1440).map((x: Any) => x.text);
            const held = ['carried','worn'].includes(item.holder?.kind) && here.has(item.holder.id);
            const local = !!place && item.holder?.kind === 'place' && item.holder.id === place;
            const near = held || local;
            const scope = near ? 'quantity ' + item.qty + (held ? ', with ' + name(item.holder.id) : ', in this location') : 'availability here unconfirmed';
            if (near || mentioned(item.name, ...(def.words ?? [])) || news.length || parts.length) line(`gear:${g.item}`, `${item.name} (${scope}): ${[...stats.filter((s: Any) => near || s.matters).map((s: Any) => s.text), ...parts, ...news].join('; ') || 'in order'}.`);
        }
    });

    // ---- media ----
    if (has('media')) media();
    function media() {
        const m = w['media'];
        const who = (list: string[]) => list.map(first).join(', ');
        const outlets = Object.values(m.outlets) as Any[], projects = Object.values(m.projects) as Any[];
        const project = (id: string | null) => m.projects[id ?? '']?.title ?? 'a video';
        section('cameras', 'Cameras', 0, () => {
            for (const p of projects) if (p.recording) line(`rolling:${p.id}`, `Recording now: "${p.title}"${p.recordingSince ? `, since ${clockText(p.recordingSince)}` : ''}${p.participants.length ? `, with ${who(p.participants)}` : ''}.`);
            for (const c of Object.values(m.cameras) as Any[]) if (c.on || c.place === place || here.has(c.holder)) line(`camera:${c.id}`, `${c.name}: ${c.on ? 'on' : 'off'}${c.shot ? `, ${c.shot} shot` : ''}${c.target ? ` of ${m.cameras[c.target]?.name ?? f.names[c.target] ?? c.target}` : ''}.`);
            if (m.live) line('live', `Live on ${m.outlets[m.live.outlet]?.name}: ${m.live.title || 'untitled'}, ${Math.round(m.live.viewers)} watching, ${usd(m.live.tipsCents)} in tips, with ${who(m.live.who)}. Only these numbers exist.`);
            const shoot: Any = m.shootOn ? m.shoots[m.shootOn] : null;
            if (shoot) line(`shoot:${m.shootOn}`, `On set: "${shoot.title}", with ${who(shoot.cast)}${shoot.beats[shoot.beat] ? `. Now: ${shoot.beats[shoot.beat].text}` : ''}${shoot.beats[shoot.beat + 1] ? `. Next: ${shoot.beats[shoot.beat + 1].text}` : ''}${shoot.takes.at(-1)?.light === 'dark' ? '. It is too dark to film well' : ''}.`);
            if (m.watching) line('watching', `${who(m.watching.who)} watching "${m.watching.video.title ?? 'a video'}" on ${m.outlets[m.watching.outlet]?.name ?? m.watching.outlet}, until ${clockText(m.watching.until)}.`);
        }, ALL);
        section('platforms', 'Their channels (the only numbers that exist)', 2, () => {
            const money = mentioned('video videos channel page fans followers subscribers views sales post posted upload money') || projects.some(p => p.recording);
            for (const o of outlets) {
                if (!o.registered || !(money || mentioned(o.name, o.handle))) continue;
                const posted = projects.filter(p => p.release?.outlet === o.id);
                const nums = Object.entries(o.metrics as Record<string, number>).map(([k, v]) => `${Math.round(v).toLocaleString('en-US')} ${k}`).join(', ');
                line(`outlet:${o.id}`, `${o.name}${o.handle ? ` (${o.handle})` : ''}: ${posted.length ? `${posted.length} posted; ${nums || 'no audience yet'}; ${usd(o.grossCents)} earned, ${usd(o.paidCents)} paid out` : 'nothing posted: no views, sales or buyers exist'}.`);
                for (const q of (o.inbox ?? []).filter((x: Any) => x.req && ['new', 'accepted'].includes(x.req.status)).slice(-4)) line(`request:${o.id}:${q.id ?? q.at}`, `Request on ${o.name} from ${q.user}: ${q.req.kind}${q.req.callAt ? `, ${longText(q.req.callAt)}` : ''} (${q.req.status === 'accepted' ? 'accepted' : 'not answered'}).`);
                for (const q of (o.inbox ?? []).filter((x: Any) => x.outbound && ago(x.at) < 20160).slice(-2)) if (!(o.inbox ?? []).some((x: Any) => x.user === q.user && !x.outbound && x.at > q.at)) line(`unanswered:${o.id}:${q.at}`, `${q.user} on ${o.name} has not written back. No answer from them exists.`);
            }
            for (const [site, s] of Object.entries(m.socials) as Any[]) if (!s.closed && mentioned(site, s.handle, 'post followers')) line(`social:${site}`, `${s.site}${s.handle ? ` (${s.handle})` : ''}: ${Math.round(s.followers).toLocaleString('en-US')} followers, ${s.posts} posts.`);
        });
        // The fan page's own business: a rule for the narrator, not something everyone in the room knows.
        section('booked', 'Booked on the fan page, coming up', 1, () => { for (const x of bookedSoon(m, f.now)) line(`booked:${x.id}`, x.text, 'narrator'); }, ALL);
        section('crew', 'Fan page news someone may bring up', 2, () => { const x = crewNote(m, f.now, f.names, f.present); if (x) line('crew', x.text, 'narrator'); });
        section('autopilot', 'Done on the fan page in the background (already handled; mention it only if it comes up)', 3, () => { for (const x of autopilotDid(m, f.now).slice(-8)) line(`autopilot:${x.at}:${x.text}`, `${clockText(x.at)}: ${x.text}.`, 'narrator'); });
        section('projects', 'Their videos', 2, () => {
            for (const p of projects.filter(x => x.stage !== 'archived' && !x.recording).slice(-8)) line(`project:${p.id}`, `"${p.title}" (${p.kind}): ${p.release ? `out on ${m.outlets[p.release.outlet]?.name} since ${dateText(p.release.at)}, ${p.sales} sold` : `${p.stage}, not posted anywhere`}.`);
            for (const g of (Object.values(m.media) as Any[]).slice(-6)) if (mentioned(g.title, 'photo picture video')) line(`media:${g.id}`, `${g.kind} "${g.title}", ${dateText(g.at)}${g.shows.length ? `, shows ${who(g.shows)}` : ''}${g.copies.length ? `; on ${g.copies.map((c: Any) => c.where).join(', ')}` : ''}.`, [...new Set([...g.by, ...g.shows, ...g.copies.map((c: Any) => c.holder).filter(Boolean)])] as string[]);
            for (const [k, d] of Object.entries(m.sponsorDeals) as Any[]) if (['offered', 'accepted'].includes(d.status)) line(`sponsor:${k}`, `${m.sponsors[d.sponsor]?.name ?? k} ${d.status === 'offered' ? `offered ${usd(d.pay.cents)}${d.pay.kind === 'credit' ? ' in credit' : ''} for ${d.deliver.text}; answer by ${longText(d.respondBy)}` : `is owed ${d.deliver.text}${d.due ? ` by ${longText(d.due)}` : ''}${d.project ? ` ("${project(d.project)}")` : ''}`}.`);
            for (const [k, x] of Object.entries(m.dated ?? {}) as Any[]) line(`dated:${k}`, x.failed ? `"${x.title}" was to go up on ${m.outlets[x.outlet]?.name ?? 'the channel'} ${longText(x.at)} and did not: ${x.failed.why}.` : `"${x.title}" is set to go up by itself on ${m.outlets[x.outlet]?.name ?? 'the channel'} ${longText(x.at)}; until then nobody can see it.`);
            for (const [k, x] of Object.entries(m.postPlans) as Any[]) line(`postplan:${k}`, `Posting plan on ${m.outlets[x.outlet]?.name ?? k}: ${x.perWeek} a week${x.days.length ? `, ${x.days.join(', ')}` : ''}${x.time ? `, at ${x.time}` : ''}.`);
            const kit = Object.values(m.kit) as Any[];
            if (kit.length && mentioned('camera light microphone gear film shoot record')) line('kit', `Filming gear: ${kit.map(k => `${k.role}, grade ${k.grade}`).join('; ')}.`);
        });
    }

    // ---- the longer story ----
    section('threads', 'Open threads', 2, () => {
        if (has('story')) for (const t of r.select<Any[]>('story', 'threads').filter(x => x.status === 'open')) line(`thread:${t.id}`, `${t.title}${t.detail ? `: ${t.detail}` : ''}${ago(t.at) > 1440 ? ` (since ${dateText(t.at)})` : ''}.`, 'narrator');
    }, 4);
    section('slips', 'Put right in this reply, without remark', 1, () => {
        if (has('story')) for (const s of r.select<Any[]>('story', 'slips').filter(x => !x.fixed).slice(-3)) line(`slip:${s.at}:${s.said}`, `An earlier reply said "${s.said}"; the truth is: ${s.truth}.`, 'narrator');
    }, ALL);
    section('city', 'Around town lately', 4, () => {
        if (!has('city')) return;
        for (const n of w['city'].news.slice(-5)) if (ago(n.at) < 10080) line(`news:${n.at}:${n.headline}`, `${n.headline}${n.text ? `. ${n.text}` : ''} (${dateText(n.at)}).`);
        // The newest word on each matter, said for what it is; what it corrects is not repeated as if it stood.
        for (const n of [...new Map<string, Any>((w['city'].reports ?? []).map((q: Any) => [q.of, q])).values()].filter(q => q.at <= now && ago(q.at) < 10080).slice(-5)) line(`report:${n.id}`, `${n.as === 'rumour' ? 'Rumour, unconfirmed: ' : ''}${n.change ? `${n.change[0].toUpperCase()}${n.change.slice(1)}: ` : ''}${n.headline}${n.text ? `. ${n.text}` : ''}${n.starts ? `, from ${longText(n.starts)}` : ''}${n.ends ? `, until ${longText(n.ends)}` : ''} (${n.by ? `${n.by}, ` : ''}${dateText(n.at)}).`);
        for (const n of w['city'].log.slice(-3)) if (ago(n.at) < 10080) line(`log:${n.at}`, `${n.text} (${dateText(n.at)}).`);
        if (!cityLives) return;
        const lived = r.select<Any[]>('city', 'lived').filter(n => n.at <= now), cast = Object.values(f.names).map(n => n.toLowerCase().split(' ')[0]!);
        // News from people tied to the story's own (they would have heard), two weeks; the town's, one week.
        const close = new Set((has('resident') ? r.select<Any[]>('resident', 'all') : []).filter(x => x.ties.some((t: Any) => cast.includes(t.to.toLowerCase().split(' ')[0]))).map(x => x.name));
        for (const n of lived.filter(x => ago(x.at) <= 20160 && x.who?.some((q: string) => close.has(q))).slice(-5)) line(`lived:${n.at}:${n.kind}:${n.who[0]}`, `${n.text} (${dateText(n.at)}).`);
        for (const n of lived.filter(x => x.place && !x.who && ago(x.at) <= 10080).slice(-3)) line(`lived:${n.at}:${n.kind}:${n.place}`, `${n.text} (${dateText(n.at)}).`);
    });
    return out;
}
