// What the player's character may know of here and now (P10.1-3, docs/UX-INTEGRATION.md U01). Not a module: reads the
// state, decides nothing. A screen gets this and never the whole state, so what is left out here cannot be shown,
// searched for or found in the page. When a rule cannot tell, the thing is left out.
//
//   people   those they see (same room and light, or through an open door), and in the dark whoever touches them
//   things   what they have on them; what lies in sight; what others visibly wear or hold. Not what is put away, in
//            something closed, under other clothes, or an outfit pick the story has not shown
//   places   those they have found (not hidden, nor inside a hidden one), and where they are
//
// The engine does not record whose name someone has learned, so a person in sight is named. Everyone else (contacts,
// people remembered) comes with the screens about them.
import type { Bundle, Reader } from '@cn2/core';
import { layerOf } from './clothing.ts';
import { currentPosture } from './person.ts';
import { STORY_START } from './clock200.ts';
import { canSee, lightAt, type Ask } from './space.ts';
import { ON_THE_WAY, wayText } from './travel.ts';
import { diffMinutes } from './when.ts';

export type WorldEntity = { id: string; kind: 'actor' | 'item'; name: string; holder: string | null; place: string | null };
export type WorldView = { minute: number | null; entities: WorldEntity[]; places: Array<{ id: string; name: string; kind?: string }> };
export type Named = { id: string; name: string };
export type ScenePerson = Named & { posture: string | null; activity: string | null; looks: string | null };
export type SceneView = {
    /** The story's date and time; null when the story never said when it begins. */
    at: string | null;
    you: Named;
    /** Where they are; `within` is what it is in, nearest first. */
    place: (Named & { detail: string; within: string[] }) | null;
    light: 'lit' | 'dim' | 'dark' | null;
    weather: string | null;
    /** `to` is null when they have not found what is behind it; then only the kind of door is said, for its name and id can name the place. */
    exits: Array<{ name: string; state: string; to: string | null }>;
    /** Who is here with them, as far as they can tell. */
    people: ScenePerson[];
    /** What waits on their phone; null when the story has none (index.ts adds it, from contacts.ts). */
    phone: { unread: number; ringing: string | null } | null;
    /** Requests and sponsors waiting for their answer on the pages they run. */
    waiting: number;
};

export type Holder = { kind: string; id: string } | null;
export type Item = { id: string; name: string; sort: string; condition: string; detail?: string; qty?: number; unit?: string; capacity?: number; open?: boolean; owner: string | null; holder: Holder; inHand?: 1 | 2; pocketed?: true; lent?: { to: string; by: string; since: number | null; until?: number }; tentative?: { from: { kind: 'carried' | 'worn' | 'in' | 'on' | 'place'; id: string } | null } };
type Place = { id: string; name: string; kind?: string; sort?: string; detail: string; hidden?: true };
type Door = { id: string; a: string; b: string; name: string; kind: string; state: string };
export type Details = { mood?: string; moodAt?: string; description?: string; posture?: string; postureAt?: string; activity?: string; activityAt?: string; appearance?: string; appearanceAt?: string };
/** How far out a kind of garment is worn. A thing without a layer (a ring, a bag) lies on top. */
const DEPTH: Readonly<Record<string, number>> = { bra: 0, under: 0, garter: 0, legwear: 0, socks: 0, top: 1, bottom: 1, dress: 1, shoes: 2, outer: 2, robe: 3, towel: 3 };
export const depth = (i: Item) => DEPTH[layerOf(i) ?? ''] ?? 4;

/** What this character can tell about, one question at a time. The scene, the things and the people pages all ask here. */
export type Eyes = ReturnType<typeof eyesOf>;
export function eyesOf(r: Ask & Reader, bundle: Bundle, you: string) {
    const actors = r.select<Named[]>('actor', 'all'), self = actors.find(a => a.id === you) ?? { id: you, name: '' };
    const get = (id: string) => r.select<Place | null>('place', 'get', id);
    const placeOf = (id: string) => r.select<string | null>('place', 'placeOf', id);
    const up = (id: string) => r.select<string[]>('place', 'up', id);
    const at = placeOf(you), here = new Set(at ? up(at) : []);
    /** Where travellers are is a place only while one is in it. */
    const found = (id: string) => here.has(id) || (get(id)?.sort !== ON_THE_WAY && up(id).every(p => here.has(p) || !get(p)?.hidden));
    const same = (id: string | null) => !!at && !!id && r.select<string>('place', 'relation', at, id) === 'same';
    const seen = (id: string) => canSee(r, you, id).answer === 'yes';

    const touching = new Set(r.has('touch') ? ['contacts', 'acts'].flatMap(s => r.select<Array<{ a: string; b: string }>>('touch', s)).flatMap(c => (c.a === you ? [c.b] : c.b === you ? [c.a] : [])) : []);
    const visible = new Set(actors.filter(a => { const p = placeOf(a.id); return a.id !== you && !!p && found(p) && (seen(a.id) || (touching.has(a.id) && same(p))); }).map(a => a.id));

    /** Installed at version 2 or later: 1.0.0 has no dates, and its things no containers to look through. */
    const v2 = (m: string) => bundle.some(e => e.id === m && Number(e.version.split('.')[0]) >= 2);
    const minute = r.has('clock') ? r.select<number>('clock', 'now') : null;
    const now = v2('clock') ? r.select<string>('clock', 'at') : null, begun = now !== null && r.select<string>('clock', 'start') !== STORY_START;
    const fresh = (t: string | undefined, minutes: number) => !t || !now || diffMinutes(t, now) <= minutes;

    const all = r.has('item') ? r.select<Item[]>('item', 'all') : [], byId = new Map(all.map(i => [i.id, i]));
    /** The thing, what it is in or on, what that is in or on… */
    const chain = (i: Item): Item[] => { const out = [i]; for (let h = i.holder; h && (h.kind === 'in' || h.kind === 'on' || h.kind === 'item') && out.length < 20; h = out.at(-1)!.holder) { const b = byId.get(h.id); if (!b) break; out.push(b); } return out; };
    /** Something worn shows where nothing worn over it covers the same part of the body. */
    const shows = (i: Item, who: string): boolean => {
        if (!r.has('clothing')) return true;
        const zones = r.select<string[]>('clothing', 'zonesOf', i);
        if (!zones.length) return true;
        const over = r.select<Item[]>('item', 'wornBy', who).filter(o => o.id !== i.id && !o.tentative && depth(o) > depth(i)), left = r.select<Record<string, string> | null>('clothing', 'exposure', who, over, minute);
        return zones.some(z => !left || left[z] === 'bare' || left[z] === 'sheer');
    };
    const knows = (i: Item): boolean => {
        const links = chain(i), outer = links.at(-1)!, h = outer.holder;
        if (!h || links.some(x => x.tentative)) return false;
        if (h.id === you) return links.slice(1).every((box, n) => links[n]!.holder!.kind === 'on' || box.open || i.owner === you);
        if (!v2('item') && links.length > 1) return false;
        if (h.kind === 'place') { if (!found(h.id)) return false; } else if (!visible.has(h.id) || !seen(h.id) || outer.pocketed || (h.kind === 'worn' && !shows(outer, h.id))) return false;
        return v2('item') ? seen(i.id) : h.kind === 'place' ? same(h.id) && lightAt(r, at!) !== 'dark' : true;
    };

    return { r, bundle, you, self, actors, at, get, placeOf, up, found, same, seen, visible, v2, minute, now, begun, fresh, all, byId, chain, shows, knows };
}

export function characterView(r: Ask & Reader, bundle: Bundle, you: string, eyes: Eyes = eyesOf(r, bundle, you)): { world: WorldView; scene: SceneView } {
    const { self, actors, at, get, placeOf, up, found, same, visible, minute, now, begun, fresh, all, knows } = eyes;
    const people = actors.filter(a => a.id === you || visible.has(a.id));
    const world: WorldView = {
        minute,
        entities: [
            ...people.map((a): WorldEntity => ({ id: a.id, kind: 'actor', name: a.name, holder: null, place: placeOf(a.id) })),
            ...all.filter(knows).map((i): WorldEntity => ({ id: i.id, kind: 'item', name: i.name, holder: i.holder!.id, place: null })),
        ],
        places: r.select<Place[]>('place', 'all').filter(p => found(p.id)).map(p => ({ id: p.id, name: p.name, ...(p.kind ? { kind: p.kind } : {}) })),
    };

    const p = at ? get(at) : null, rooms = at ? up(at).filter(x => same(x)) : [], light = at ? lightAt(r, at) : null;
    const weather = r.has('environment') ? r.select<{ text: string; at?: string | null }>('environment', 'weather') : null;
    const person = (a: Named): ScenePerson => {
        const d = light !== 'dark' && r.has('person') ? r.select<Details | null>('person', 'get', a.id) : null;
        // What they were doing before they last moved may be over.
        const doing = d?.activity && !(d.activityAt && d.postureAt && d.activityAt < d.postureAt) ? d.activity : null;
        const pose = light !== 'dark' && r.has('posture') ? r.select<{pose?:string} | null>('posture', 'get', a.id)?.pose : undefined;
        return { id: a.id, name: a.name, posture: currentPosture(d, pose).text, activity: doing, looks: d?.appearance && fresh(d.appearanceAt, 120) ? d.appearance : null };
    };
    return {
        world,
        scene: {
            at: begun ? now : null, you: { id: self.id, name: self.name }, light,
            place: p && { id: p.id, name: wayText(r, p) ?? p.name, detail: p.detail, within: up(p.id).slice(1).filter(found).map(x => get(x)!.name) },
            weather: weather?.text && fresh(weather.at ?? undefined, 240) ? weather.text : null,
            exits: rooms.length ? r.select<Door[]>('place', 'doors').filter(d => rooms.includes(d.a) !== rooms.includes(d.b)).map(d => {
                const to = rooms.includes(d.a) ? d.b : d.a, known = found(to);
                // A door nobody named is called after both its places ("Lounge – Study").
                return { name: known && d.name && !d.name.includes(' – ') ? d.name : d.kind, state: d.state, to: known ? get(to)!.name : null };
            }) : [],
            people: people.filter(a => a.id !== you && same(placeOf(a.id))).map(person),
            phone: null, waiting: 0,
        },
    };
}
