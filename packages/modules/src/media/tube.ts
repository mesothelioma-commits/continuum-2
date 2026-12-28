// Browsing a free tube site (Continuum Next 0.99.160 src/state/tube.js): a catalogue of other people's videos, built
// from the platform's own word lists (its tube.catalog), the same for everyone on the same story day, so a video stays
// the same each time it comes up. People browse, search and watch; the story is told what is on screen.
import { type Work, fail, lookup } from './core.ts';
import { addMinutes, diffMinutes, hash } from '../when.ts';

const POOL = 240, PAGE = 8, BROWSE_MIN = 45;
const rnd = (k: string) => parseInt(hash(String(k)), 36) / 2 ** 53;
const pick = (list: unknown, k: string): string => (Array.isArray(list) && list.length ? String(list[Math.floor(rnd(k) * list.length) % list.length]) : '');
const cap = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);
const dayOf = (at: string) => String(at).slice(0, 10);
const words = (t: unknown) => String(t ?? '').toLowerCase().split(/[^a-z0-9']+/).filter(x => x.length > 1);
type O = Work['s']['outlets'][string];
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- a catalogue of word lists, as v1 keeps it
type Cat = any;
export type Video = { id: string; title: string; creator: string; minutes: number | null; views: number; rating: number | null; ageDays: number; tags: string[]; shows: string; own?: true };

function fill(tpl: string, cat: Cat, k: string, tags: string[]) {
    return String(tpl).replace(/\{(\w+)\}/g, (_, x: string) => (x === 'tag' ? tags[0] : pick(cat.words?.[x], `${k}:${x}`)) || '').replace(/\s+/g, ' ').trim();
}
/** One video on the site: the same for the same id, every time. */
export function tubeVideo(o: O, id: string): Video | null {
    const cat: Cat = o.tube?.['catalog'];
    if (!cat) return null;
    if (!/^(\d{4}-\d{2}-\d{2}):(\d+)$/.test(String(id))) return null;
    const k = `${o.seed ?? o.id}:${id}`;
    const tags = [...new Set([0, 1, 2, 3].slice(0, 2 + Math.floor(rnd(`${k}:n`) * 3)).map(i => pick(cat.tags, `${k}:t${i}`)).filter(Boolean))];
    const lo = cat.minMinutes ?? 5, hi = Math.max(lo, cat.maxMinutes ?? 40);
    const ageDays = 1 + Math.floor(rnd(`${k}:age`) ** 2 * 900);
    return {
        id: String(id), title: cap(fill(pick(cat.titles, `${k}:title`), cat, k, tags)), creator: pick(cat.creators, `${k}:by`),
        minutes: lo + Math.floor(rnd(`${k}:len`) * (hi - lo + 1)), views: Math.round(10 ** (2 + 4.6 * rnd(`${k}:views`) ** 1.4)),
        rating: 62 + Math.floor(rnd(`${k}:rate`) * 36), ageDays, tags, shows: cap(fill(pick(cat.describe, `${k}:what`), cat, k, tags)),
    };
}
/** The site's videos for a search on the story day (newest first for no search, best match first for one). */
export function tubeSearch(w: Work, o: O, query = '', page = 0) {
    const day = dayOf(w.now);
    const want = words(query);
    const pool = Array.from({ length: POOL }, (_, i) => tubeVideo(o, `${day}:${i}`)).filter((v): v is Video => !!v);
    // The chat's own free videos on this site are on it too, with their real numbers.
    const own: Video[] = Object.values(w.s.projects).filter(p => p.release?.outlet === o.id).map(p => ({
        id: `own:${p.seed ?? p.id}`, title: p.release!.title ?? p.title, creator: o.handle || 'their channel', minutes: null, views: p.views ?? 0,
        rating: null, ageDays: Math.max(0, Math.floor(diffMinutes(p.release!.at, w.now) / 1440)), tags: [], shows: '', own: true,
    }));
    const score = (v: Video) => { const hay = new Set(words(`${v.title} ${v.tags.join(' ')} ${v.creator}`)); return want.filter(x => hay.has(x) || [...hay].some(h => h.startsWith(x))).length; };
    let list = [...own, ...pool];
    if (want.length) list = list.map(v => ({ v, n: score(v) })).filter(x => x.n > 0).sort((a, b) => b.n - a.n || b.v.views - a.v.views).map(x => x.v);
    else list = [...own, ...pool.sort((a, b) => a.ageDays - b.ageDays || b.views - a.views)];
    return { total: list.length, page, videos: list.slice(page * PAGE, page * PAGE + PAGE) };
}
function tubeOf(w: Work, ref: unknown): O {
    const r = ref == null ? '' : String(ref);
    const id = lookup(w.s.outlets, r) ?? Object.values(w.s.outlets).find(o => r && o.seed === r.trim())?.id ?? (ref ? null : Object.values(w.s.outlets).find(o => o.kind === 'tube' && o.tube?.['catalog'])?.id ?? null);
    const o = id ? w.s.outlets[id] : undefined;
    if (!o) return fail(`Unknown platform "${ref ?? ''}"`, 'payload.outlet', 'not_found');
    if (o.kind !== 'tube' || !o.tube?.['catalog']) fail(`${o.name} is not a tube site to browse`);
    return o;
}
function viewers(w: Work, who: unknown) {
    if (who != null) return ([] as unknown[]).concat(who).map(x => w.charId(x, 'payload.who'));
    const me = w.player();
    const at = me ? w.read.select<string | null>('place', 'placeOf', me) : null;
    return w.read.select<Array<{ id: string }>>('actor', 'all').map(a => a.id).filter(id => id === me || (at && w.read.select<string | null>('place', 'placeOf', id) === at));
}
function findOwn(w: Work, o: O, id: string): Video | null {
    const seed = String(id).slice(4);
    const p = Object.values(w.s.projects).find(x => (x.seed ?? x.id) === seed);
    return p?.release?.outlet === o.id ? { id, title: p.release.title ?? p.title, creator: o.handle || 'their channel', minutes: 20, views: p.views ?? 0, rating: null, ageDays: 0, tags: [], shows: 'their own video', own: true } : null;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- v1 operations, checked field by field as v1 checked them
type In = any;
export const TUBE = {
    'tube.browse': (w: Work, op: In) => {
        const o = tubeOf(w, op.outlet);
        const q = String(op.search ?? '').trim().slice(0, 80);
        w.s.browsing = { outlet: o.id, search: q, page: Math.max(0, Math.min(20, Math.round(Number(op.page) || 0))), at: w.now, who: viewers(w, op.who) };
    },
    'tube.watch': (w: Work, op: In) => {
        const o = tubeOf(w, op.outlet);
        let v: Video | null = null;
        // A video from an earlier day is still on the site; one from a later day is not there yet.
        const okId = (id: unknown) => { const m = /^(\d{4}-\d{2}-\d{2}):(\d+)$/.exec(String(id)); return !!m && m[1]! <= dayOf(w.now) && Number(m[2]) < POOL; };
        if (op.video) v = String(op.video).startsWith('own:') ? findOwn(w, o, op.video) : okId(op.video) ? tubeVideo(o, op.video) : null;
        if (!v && (op.title || op.search)) {
            const shown = w.s.browsing?.outlet === o.id ? tubeSearch(w, o, w.s.browsing.search, w.s.browsing.page).videos : [];
            const t = words(op.title ?? '').join(' ');
            v = (t && shown.find(x => words(x.title).join(' ') === t)) || (t && shown.find(x => words(x.title).join(' ').includes(t))) || tubeSearch(w, o, op.search ?? op.title ?? '').videos[0] || null;
        }
        if (!v) fail(op.video ? `No video "${op.video}" on ${o.name} today` : `Nothing on ${o.name} matches that: browse or search first`);
        w.s.watching = { outlet: o.id, video: v!, who: viewers(w, op.who), since: w.now, until: addMinutes(w.now, (v!.minutes ?? 20) + 5) };
        w.s.browsing = null;
    },
    'tube.stop': (w: Work) => { w.s.watching = null; w.s.browsing = null; },
};
/** As story time passes: a video ends, a page left open is forgotten. */
export function tubePass(w: Work) {
    if (w.s.watching && diffMinutes(w.s.watching.until, w.now) >= 0) w.s.watching = null;
    if (w.s.browsing && diffMinutes(w.s.browsing.at, w.now) > BROWSE_MIN) w.s.browsing = null;
}
