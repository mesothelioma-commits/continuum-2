// What someone can see of another's body, and what a touch teaches (helpers, not a module): whose body a body fact is
// about, which zone, whether it shows now, whether a viewer can see that zone (same room, light, what covers it, which
// way they face), and the notes a contact gives from the two bodies' measurements. Used by the senses module (seeing
// and feeling are knowing, P07.2); the story's prompt lines will use the notes too (P08.2). Follows Continuum Next
// 0.99.160 (src/state/physical.js canSee, bodyOwner, factShowsNow, sightPass, touchReveal, contactNotes and the notes
// it calls, learnFromContact), except that a pose comes from the posture module only (v1 also guessed it from the
// free-text posture, which the person module keeps in step with the posture module).
import type { Reader } from '@cn2/core';
import { factZone, isErect } from './anatomy.ts';
import { lightAt } from './space.ts';

const FRONT = new Set(['chest', 'waist', 'hips']);
const INTIMATE = new Set(['chest', 'hips']);
const SEATED = new Set(['seated', 'seated upright', 'reclining', 'straddling']);
const UPRIGHT = new Set(['standing', 'walking']);
/** Only hands (and a lap) learn by touch; a hug through clothes teaches nothing new. */
export const TOUCH_ZONES: Readonly<Record<string, readonly string[]>> = { 'hand-penis': ['hips'], 'hand-pussy': ['hips'], 'hand-breast': ['chest'], 'hand-waist': ['waist'], lap: ['legs'], oral: ['hips'], intercourse: ['hips'] };
/** Things one can only see, never feel. */
export const VISUAL_ONLY = /pigment|colou?r|tattoo|artwork|freckle|skin tone|areola|eye/i;
/** Search keys for a felt fact, by the zone touched. */
export const ZONE_KEYS: Readonly<Record<string, readonly string[]>> = {
    hips: ['cock', 'dick', 'penis', 'erection', 'hard', 'grip', 'stroke', 'pussy', 'between'],
    chest: ['breast', 'breasts', 'boobs', 'tits', 'chest', 'hug', 'cleavage'],
    waist: ['waist', 'hips', 'stomach', 'belly'],
    legs: ['thigh', 'thighs', 'legs', 'lap'],
};

type Actor = { id: string; name: string };
type Pos = { pose?: string; legs?: string; facing?: string; to?: string };
type BodyFact = { name: string; about?: string; tags: string[]; zone?: string };
const placeOf = (r: Reader, who: string) => (r.has('place') ? r.select<string | null>('place', 'placeOf', who) : null);
const posOf = (r: Reader, who: string): Pos | null => (r.has('posture') ? r.select<Pos | null>('posture', 'get', who) : null);
const values = (r: Reader, who: string): Record<string, number> => (r.has('physique') ? r.select<{ values: Record<string, number> } | null>('physique', 'of', who)?.values ?? {} : {});
const first = (r: Reader, who: string) => (r.select<Actor | null>('actor', 'get', who)?.name ?? who).split(' ')[0]!;
export function exposureOf(r: Reader, who: string): Record<string, string> | null {
    if (!r.has('clothing') || !r.has('item')) return null;
    return r.select<Record<string, string> | null>('clothing', 'exposure', who, r.select('item', 'wornBy', who), r.has('clock') ? r.select<number>('clock', 'now') : null);
}

/** Whose body a body fact is about: its about, else a name it starts with ("Sam Carter — …"), when one person has it. */
export function bodyOwner(r: Reader, f: BodyFact): string | null {
    if (f.about) return f.about;
    const m = /^([^—:\n]{1,60}?)\s+—\s/.exec(f.name);
    if (!m) return null;
    const name = m[1]!.trim().toLowerCase();
    const hits = r.select<Actor[]>('actor', 'all').filter(a => { const n = a.name.toLowerCase(); return n === name || n.split(' ')[0] === name; });
    return hits.length === 1 ? hits[0]!.id : null;
}
/** An erect or flaccid detail shows only while it is so. */
export function showsNow(r: Reader, f: BodyFact): boolean {
    const who = bodyOwner(r, f);
    const erect = !!who && r.has('physique') && isErect(r, who);
    if (/\berect/i.test(f.name)) return erect;
    if (/\bflaccid/i.test(f.name)) return !erect;
    return true;
}
export const zoneOf = (f: BodyFact) => f.zone ?? factZone(f.name);

/** Can `viewer` see `target`'s zone ('any': whenever they share a room that is not dark)? */
export function seesZone(r: Reader, viewer: string, target: string, zone: string): boolean {
    const at = placeOf(r, viewer);
    if (viewer === target || !at || at !== placeOf(r, target)) return false;
    const light = lightAt(r, at);
    if (light === 'dark') return false;
    if (zone === 'any') return true;
    const p = posOf(r, target);
    // Turned away hides the front, except the hips of someone lying with legs drawn up or apart, bent forward, or on all
    // fours: from behind, those show between the thighs.
    const behind = zone === 'hips' && (p?.legs === 'spread' || ['on all fours', 'leaning forward'].includes(p?.pose ?? '') || (p?.pose === 'lying down' && p?.legs === 'tucked'));
    if (p?.to === viewer && p.facing === 'away' && FRONT.has(zone) && !behind) return false;
    if (p?.to === viewer && p.facing === 'toward' && zone === 'back') return false;
    const ex = exposureOf(r, target);
    if (!ex) return false;
    return ex[zone] === 'bare' || (light === 'lit' && (ex[zone] === 'sheer' || (ex[zone] === 'thin' && !INTIMATE.has(zone))));
}

// ---------- notes from measurements (millimetres and kilograms) ----------
const MM = 25.4;
/** "5 in", "2.5 in", "18 in": half-inch steps below two feet. */
export function fmtIn(mm: number): string {
    const i = Math.abs(mm) / MM;
    if (i >= 24) return `${Math.round(i)} in`;
    return `${Math.max(0.5, Math.round(i * 2) / 2)} in`;
}
type Mark = readonly [number, string];
const nearest = (v: number, marks: readonly Mark[]) => marks.reduce((b, m) => (Math.abs(m[0] - v) < Math.abs(b[0] - v) ? m : b));
const HUG_MARKS: Mark[] = [[0.79, 'chest'], [0.82, 'shoulder'], [0.86, 'neck'], [0.89, 'jaw']];
const TORSO_MARKS: Mark[] = [[0.8, 'collarbone'], [0.74, 'upper chest'], [0.69, 'lower chest'], [0.62, 'stomach']];
const FRACTION = (x: number) => (x >= 0.95 ? 'about the same as' : x >= 0.85 ? 'nearly' : x >= 0.7 ? 'about three-quarters of' : x >= 0.6 ? 'about two-thirds of' : x >= 0.45 ? 'about half of' : 'well under half of');
const bustDepth = (B: Record<string, number>) => (B['bust'] && B['underbust'] ? B['bust'] - B['underbust'] : null);
const poseOf = (r: Reader, who: string) => posOf(r, who)?.pose ?? null;

function gripNote(r: Reader, a: string, b: string): string | null {
    const A = values(r, a), B = values(r, b);
    const erect = r.has('physique') && isErect(r, b);
    const girth = erect ? B['erectCirc'] : B['flaccidCirc'], len = erect ? B['erectLength'] : B['flaccidLength'];
    if (!girth || !A['fingerLoop']) return null;
    const what = erect ? `${first(r, b)}'s erection` : `${first(r, b)}'s soft penis`;
    const gap = A['fingerLoop'] - girth;
    let out = gap < 0 ? `${first(r, a)}'s fingers do not meet around ${what} (about ${fmtIn(-gap)} short)`
        : gap < 15 ? `${first(r, a)}'s thumb and fingers only just meet around ${what}`
            : `${first(r, a)}'s hand closes easily around ${what}`;
    if (len && A['palmWidth']) {
        const one = len - A['palmWidth'], two = len - 2 * A['palmWidth'];
        out += one <= 10 ? '; one hand covers its length'
            : two <= 10 ? `; about ${fmtIn(one)} shows past one fist, and two hands cover it`
                : `; about ${fmtIn(one)} shows past one fist and about ${fmtIn(two)} past two stacked fists`;
    }
    return out;
}
function hugNotes(r: Reader, a: string, b: string): string[] {
    const out: string[] = [];
    const ha = values(r, a)['height'], hb = values(r, b)['height'];
    if (ha && hb && Math.abs(ha - hb) >= 25) {
        const [t, sh] = ha > hb ? [a, b] : [b, a];
        const mark = nearest((Math.min(ha, hb) * 0.91) / Math.max(ha, hb), HUG_MARKS)[1];
        out.push(`in the hug ${first(r, sh)}'s cheek comes to ${first(r, t)}'s ${mark}`);
    }
    for (const [x, y] of [[a, b], [b, a]] as const) {
        const X = values(r, x), Y = values(r, y);
        const d = bustDepth(X);
        if (!d || d < 75) continue;
        const spot = X['height'] && Y['height'] ? nearest((X['height'] * 0.72) / Y['height'], TORSO_MARKS)[1] : 'chest';
        const ex = exposureOf(r, x), ey = exposureOf(r, y);
        const skin = ex?.['chest'] === 'bare' && ey?.['chest'] === 'bare' ? ', skin to skin' : ['sheer', 'thin'].includes(ex?.['chest'] ?? '') ? ', through thin fabric' : '';
        out.push(`${first(r, x)}'s ${d >= 125 ? 'large, full' : 'full'} breasts press into ${first(r, y)}'s ${spot} before the rest of ${first(r, x)} does${skin}`);
    }
    return out;
}
function kissNote(r: Reader, a: string, b: string): string | null {
    if (!UPRIGHT.has(poseOf(r, a) ?? '') || !UPRIGHT.has(poseOf(r, b) ?? '')) return null;
    const ha = values(r, a)['height'], hb = values(r, b)['height'];
    if (!ha || !hb || Math.abs(ha - hb) < 75) return null;
    const [t, sh] = ha > hb ? [a, b] : [b, a];
    return Math.abs(ha - hb) >= 200
        ? `standing, ${first(r, t)} has to bend well down to kiss ${first(r, sh)}, or ${first(r, sh)} rises on tiptoe`
        : `standing, ${first(r, t)} dips down and ${first(r, sh)} tips up to kiss`;
}
function handsNote(r: Reader, a: string, b: string): string | null {
    const ha = values(r, a)['handLength'], hb = values(r, b)['handLength'];
    if (!ha || !hb) return null;
    if (Math.abs(ha - hb) < 8) return `${first(r, a)}'s and ${first(r, b)}'s hands are about the same size`;
    const [big, small] = ha > hb ? [a, b] : [b, a];
    return Math.abs(ha - hb) >= 25
        ? `${first(r, big)}'s hand is much larger; ${first(r, small)}'s hand disappears inside it`
        : `${first(r, big)}'s hand is a little larger and wraps around ${first(r, small)}'s`;
}
function waistNote(r: Reader, a: string, b: string): string | null {
    const hand = values(r, a)['handLength'], waist = values(r, b)['waist'];
    if (!hand || !waist) return null;
    const x = (2 * hand) / waist;
    return `${first(r, a)}'s two hands span ${x >= 0.85 ? 'nearly all the way around' : x >= 0.45 ? 'about half of' : 'only a small part of'} ${first(r, b)}'s waist`;
}
function breastNote(r: Reader, a: string, b: string): string | null {
    const d = bustDepth(values(r, b));
    if (!d) return null;
    return d >= 125 ? `${first(r, b)}'s breast fills ${first(r, a)}'s hand and spills past the fingers, heavy in the palm`
        : d >= 75 ? `${first(r, b)}'s breast fills ${first(r, a)}'s hand`
            : `${first(r, b)}'s breast fits inside ${first(r, a)}'s hand`;
}
function lapNotes(r: Reader, a: string, b: string): string[] {
    const A = values(r, a), B = values(r, b);
    const out: string[] = [];
    if (A['weight'] && B['weight']) {
        const x = A['weight'] / B['weight'];
        out.push(x > 1.05 ? `${first(r, a)} is heavier than ${first(r, b)}; ${first(r, b)} takes real weight across the thighs`
            : `${first(r, a)} weighs ${FRACTION(x)} ${first(r, b)}'s weight; ${first(r, b)} feels it settle across the thighs`);
    }
    if (A['height'] && B['height']) {
        const lift = A['height'] * 0.43 + 140 - B['height'] * 0.43; // seated eye height plus a thigh's thickness
        out.push(lift > 25 ? `on ${first(r, b)}'s lap, ${first(r, a)}'s eyes sit about ${fmtIn(lift)} above ${first(r, b)}'s, so ${first(r, b)} looks up`
            : lift < -25 ? `even on ${first(r, b)}'s lap, ${first(r, a)} sits a little lower than ${first(r, b)}` : `on ${first(r, b)}'s lap, they are eye to eye`);
    }
    if (poseOf(r, a) === 'straddling' && A['thigh'] && B['hips']) {
        out.push(`straddling, ${first(r, a)}'s knees spread about ${fmtIn((2 * A['thigh']) / Math.PI + B['hips'] / Math.PI)} apart around ${first(r, b)}'s hips`);
    }
    return out;
}
/** The notes one contact gives (a: whose hand it is, who sits on the lap, who starts the hug). */
export function contactNotes(r: Reader, kind: string, a: string, b: string): string[] {
    const one = (x: string | null) => (x ? [x] : []);
    switch (kind) {
        case 'hand-penis': return one(gripNote(r, a, b));
        case 'hug': return hugNotes(r, a, b);
        case 'kiss': return one(kissNote(r, a, b));
        case 'hold-hands': return one(handsNote(r, a, b));
        case 'hand-waist': return one(waistNote(r, a, b));
        case 'hand-breast': return one(breastNote(r, a, b));
        case 'lap': return lapNotes(r, a, b);
        default: return [];
    }
}
