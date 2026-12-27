// Questions about space that answer yes, no or unknown, each with the reason (legacy src/state/space.js, Continuum
// Next 0.99.160). Not a module: pure functions over a reader of the installed modules' selectors, so a module's plan
// can ask them through its own reader (which allows only what it declares) and the app can ask them of a whole world.
// A module that is not installed answers nothing: a question that needs it answers "unknown".
export type Ask = Readonly<{ has: (module: string) => boolean; select: <T = unknown>(module: string, selector: string, ...args: unknown[]) => T }>;
export type Answer = Readonly<{ answer: 'yes' | 'no' | 'unknown'; why: string; plan?: readonly string[] }>;
type Holder = { kind: 'carried' | 'worn' | 'in' | 'on' | 'place'; id: string } | null;
type PlaceRec = { id: string; name: string; parent: string | null; sort: string; seats?: number; reach?: string[] };
type DoorRec = { kind: string; state: string; see: string; sound: string };

const answer = (yes: Answer['answer'], why: string, plan?: readonly string[]): Answer => (plan?.length ? { answer: yes, why, plan } : { answer: yes, why });
const HANDS = 2;
const place = (r: Ask, id: string | null): PlaceRec | null => (id ? r.select<PlaceRec | null>('place', 'get', id) : null);
const pname = (r: Ask, id: string | null) => place(r, id)?.name ?? id ?? '?';
const aname = (r: Ask, id: string) => r.select<{ name: string } | null>('actor', 'get', id)?.name ?? id;
const placeOf = (r: Ask, actor: string) => (r.has('place') ? r.select<string | null>('place', 'placeOf', actor) : null);
const seatOf = (r: Ask, actor: string) => (r.has('posture') ? r.select<string | null>('posture', 'seatOf', actor) : null);
const relation = (r: Ask, a: string | null, b: string | null) => r.select<'same' | 'near' | 'apart' | 'unknown'>('place', 'relation', a, b);
const doorName = (d: DoorRec) => (d.kind === 'door' ? 'the door' : `the ${d.kind}`);
const up = (r: Ask, id: string) => r.select<string[]>('place', 'up', id);

/** The holder an item's containers end in: a place, someone, or nowhere (null). */
export function outerHolder(r: Ask, item: string): Holder {
    return r.select<{ outer: Holder }>('item', 'chain', item).outer;
}
/** The place an item is in, through its containers and whoever carries or wears them; null when nowhere. */
export function itemPlace(r: Ask, item: string): string | null {
    const o = outerHolder(r, item);
    if (!o) return null;
    if (o.kind === 'place') return o.id;
    return placeOf(r, o.id);
}
/** Within arm's reach of where someone sits, by the places' reach lists (either way round). */
function withinReach(r: Ask, from: string, to: string): boolean {
    const ups = up(r, to).slice(0, 2);
    return ups.includes(from) || ups.some(x => place(r, from)?.reach?.includes(x) || place(r, x)?.reach?.includes(from));
}

/** Can `who` reach the item now: take it, put something in it, hand it over? */
export function canReach(r: Ask, who: string, item: string): Answer {
    const it = r.select<{ name: string } | null>('item', 'get', item);
    if (!it || !r.select('actor', 'exists', who)) return answer('unknown', 'no such person or thing');
    const outer = outerHolder(r, item);
    const name = aname(r, who);
    if (outer && (outer.kind === 'carried' || outer.kind === 'worn') && outer.id === who) return answer('yes', `${name} has it`);
    if (!outer) return answer('unknown', `nobody knows where the ${it.name} is`);
    const where = itemPlace(r, item), at = placeOf(r, who);
    if (!at || !where || !r.has('place')) return answer('unknown', 'a place is not known');
    const rel = relation(r, at, where);
    const seat = seatOf(r, who);
    if (rel === 'same' && seat && outer.kind === 'place' && where !== at && !withinReach(r, seat, where)) {
        const known = place(r, seat)?.reach || place(r, where)?.reach || place(r, where)?.parent === at;
        if (known) return answer('no', `${name} is sitting on the ${pname(r, seat)}; it is on the ${pname(r, where)}`, [`${name} gets up`, `takes it from the ${pname(r, where)}`]);
    }
    if (rel === 'same') return answer('yes', outer.kind === 'place' ? `it is here (${pname(r, where)})` : `${aname(r, outer.id)} is here and has it`);
    if (rel === 'near') return answer('unknown', `it is in ${pname(r, where)}, and ${name} is in ${pname(r, at)}: maybe a few steps away`);
    return answer('no', `it is in ${pname(r, where)}, and ${name} is in ${pname(r, at)}`);
}

/** How light a place is: its own or this visit's light, else the light of the place it is in; lit outside every place, and without the environment module. */
export function lightAt(r: Ask, place: string): 'lit' | 'dim' | 'dark' {
    if (!r.has('environment')) return 'lit';
    for (const p of r.select<string[]>('place', 'up', place)) { const l = r.select<'lit' | 'dim' | 'dark' | null>('environment', 'lightOf', p); if (l) return l; }
    return 'lit';
}

/** Can `who` see a person or a thing now? A dark place needs the environment module; without it, every place is lit. */
export function canSee(r: Ask, who: string, target: string): Answer {
    const at = placeOf(r, who);
    if (!at) return answer('unknown', 'where they are is not known');
    const isActor = r.select<boolean>('actor', 'exists', target), isItem = r.has('item') && r.select<boolean>('item', 'exists', target);
    const where = isActor ? placeOf(r, target) : isItem ? itemPlace(r, target) : null;
    if (!where) return answer('unknown', 'where it is is not known');
    if (isItem) {
        const hidden = r.select<{ chain: Array<{ rel: string; id: string }> }>('item', 'chain', target).chain.find(x => x.rel === 'in' && !showsInside(r, x.id));
        if (hidden) return answer('no', `it is in the ${r.select<{ name: string }>('item', 'get', hidden.id).name}`);
    }
    const dark = (p: string) => lightAt(r, p) === 'dark';
    const rel = relation(r, at, where);
    if (rel === 'apart') return answer('no', 'not in the same place');
    if (rel === 'near') {
        const d = r.select<DoorRec | null>('place', 'doorOn', at, where);
        if (!d) return answer('unknown', 'nearby, not in the same room');
        if (d.state === 'open' || d.see === 'clear') return dark(where) ? answer('no', 'it is dark there') : answer('yes', `through ${doorName(d)}${d.state === 'open' ? ', which is open' : ''}`);
        return answer('no', `${doorName(d)} is ${d.state}`, [`open ${doorName(d)}`]);
    }
    if (dark(at)) return answer('no', 'it is dark');
    return answer('yes', 'in the same room');
}
/** An open container shows what is in it, unless it is something worn (a robe opens; its pockets stay hidden). */
function showsInside(r: Ask, box: string): boolean {
    const b = r.select<{ open?: boolean } | null>('item', 'get', box);
    const covers = b && r.has('clothing') ? r.select<string[]>('clothing', 'zonesOf', b) : [];
    return !!b?.open && !covers.length;
}

/** Can `who` hear `other` talking normally? Shouting through a wall is the story's call: unknown. */
export function canHear(r: Ask, who: string, other: string): Answer {
    const a = placeOf(r, who), b = placeOf(r, other);
    if (!a || !b) return answer('unknown', 'where they are is not known');
    const rel = relation(r, a, b);
    if (rel === 'same') return answer('yes', 'in the same room');
    if (rel === 'apart') return answer('no', 'not in the same place');
    const d = r.select<DoorRec | null>('place', 'doorOn', a, b);
    if (!d) return answer('unknown', 'nearby: depends on doors and volume');
    if (d.state === 'open' || d.sound === 'open') return answer('yes', `through ${doorName(d)}`);
    if (d.sound === 'blocks') return answer('no', `${doorName(d)} is ${d.state} and keeps sound in`);
    return answer('unknown', `${doorName(d)} is ${d.state}: raised voices carry, talk does not`);
}

/** Can `who` get to a place now? Locked doors stop them; a shut one is opened on the way. */
export function canTraverse(r: Ask, who: string, to: string): Answer {
    if (!r.select('actor', 'exists', who) || !place(r, to)) return answer('unknown', 'no such person or place');
    const at = placeOf(r, who);
    if (!at) return answer('unknown', 'where they are is not known');
    const rel = relation(r, at, to);
    if (rel === 'same') return answer('yes', 'already there');
    const d = rel === 'near' ? r.select<DoorRec | null>('place', 'doorOn', at, to) : null;
    const plan: string[] = [];
    if (seatOf(r, who)) plan.push(`${aname(r, who)} gets up`);
    if (d?.state === 'locked') return answer('no', `${doorName(d)} is locked`, [...plan, `unlock ${doorName(d)}`, `go to the ${pname(r, to)}`]);
    if (d?.kind === 'window') return answer('no', 'only a window joins them');
    if (rel === 'near') return answer(d ? 'yes' : 'unknown', d ? (d.state === 'open' ? `through ${doorName(d)}` : `opening ${doorName(d)}`) : 'nearby; the map shows no way between them', plan);
    return answer('yes', `a trip to the ${pname(r, to)}`, plan);
}

/** How many hands `who` has free, and what holds the others. */
export function freeHands(r: Ask, who: string): { answer: 'yes' | 'no' | 'unknown'; free: number | null; why: string } {
    if (!r.select('actor', 'exists', who)) return { answer: 'unknown', free: null, why: 'no such person' };
    const held = r.has('item') ? r.select<Array<{ name: string; inHand?: number }>>('item', 'carriedBy', who).filter(i => i.inHand) : [];
    const free = Math.max(0, HANDS - held.reduce((n, i) => n + (i.inHand ?? 0), 0));
    return { answer: free > 0 ? 'yes' : 'no', free, why: held.length ? `holding ${held.map(i => i.name).join(' and ')}` : 'nothing in hand that the story says' };
}

/** Free seats on a place that seats people; unknown when it does not say how many. */
export function availableSeats(r: Ask, at: string): { answer: 'yes' | 'no' | 'unknown'; free: number | null; why: string } {
    const p = place(r, at);
    if (!p) return { answer: 'unknown', free: null, why: 'no such place' };
    const on = r.has('posture') ? r.select<string[]>('posture', 'seatedOn', at) : [];
    if (p.seats === undefined) return { answer: 'unknown', free: null, why: on.length ? `${on.length} sitting; how many it seats is not set` : 'how many it seats is not set' };
    const free = Math.max(0, p.seats - on.length);
    return { answer: free > 0 ? 'yes' : 'no', free, why: `${on.length} of ${p.seats} seats taken` };
}
