// A replaceable look for one slot of a story's page (UI-EXT-01, P10.1-5): a description and its pictures, never code. It
// names things by id and says where they are in a picture; what a thing is, whether it is there at all and what may be
// done with it come from the server's answer and stay with the page. Making, sharing and installing them is P12: until
// then one can only be put on this device by hand, and nothing in the app offers to.
//
// The version in use is changed only after the new one has passed every check, and the one before it is kept. A look that
// stops while it is drawn is off for the rest of the visit; ?safe in the address starts without reading any.
import { z } from 'zod';

export const API = '1.x-proposal';
/** What a look may be drawn with: the parts there are, what each is given, and what one may do in it. */
export const COMPONENTS = {
    'builtin.inventoryList': { data: 'things@1', acts: ['inspect'] },
    'builtin.photo': { data: 'things@1', acts: ['inspect'] },
    'builtin.inspectItem': { data: 'thing@1', acts: ['source', 'give', 'take', 'drop'] },
} as const;
const LIMIT = { regions: 60, files: 12, bytes: 3_000_000, side: 8192 };

const Fraction = z.number().min(0).max(1), Key = z.string().regex(/^[a-z0-9][a-z0-9._-]{0,59}$/i);
const Region = z.strictObject({
    id: Key, entity: z.string().min(1).max(100), labelFrom: z.literal('label'), action: z.literal('inspect'),
    /** Circles, outlines and masks wait until their geometry is tested (P12). */
    shape: z.literal('rect'), bounds: z.tuple([Fraction, Fraction, Fraction.gt(0), Fraction.gt(0)]).refine(([l, t, w, h]) => l + w <= 1.000001 && t + h <= 1.000001, 'reaches outside the picture'),
    fallback: z.literal('builtin.inspectItem'),
});
const Shot = z.strictObject({ asset: Key, width: z.int().min(1).max(LIMIT.side), height: z.int().min(1).max(LIMIT.side), fit: z.enum(['contain', 'cover']), focal: z.tuple([Fraction, Fraction]) });
/** Things that can be made out in the picture itself, marked or not. It is shown only while all of them may be known of. */
const Shows = z.array(z.string().min(1).max(100)).max(200).default([]);
export const Pack = z.strictObject({
    id: Key, version: z.string().regex(/^\d+\.\d+\.\d+$/), author: z.string().max(120), interfaceApi: z.literal(API),
    permissions: z.array(z.enum(['visibleItems.read', 'visibleFacts.inspect'])).max(2), required: z.array(z.enum(['inventory'])).max(1), optional: z.array(z.enum(['media'])).max(1),
    layouts: z.array(z.enum(['compact', 'expanded', 'desktop'])).max(3), slot: z.literal('inventory.detail'), fallback: z.literal('builtin.inventoryList'),
    assets: z.array(z.strictObject({ id: Key, path: z.string().regex(/^(?!.*\.\.)[a-z0-9][a-z0-9_-]*(\/[a-z0-9][a-z0-9_.-]*)*\.(webp|png|jpe?g)$/i, 'is not a plain path to a picture'), rights: z.string().min(1).max(300), optional: z.boolean().default(false) })).max(LIMIT.files),
    image: Shot, shows: Shows, regions: z.array(Region).max(LIMIT.regions),
    /** Other pictures of the same place, each with its own marks, in order of preference after the first. */
    alternates: z.array(z.strictObject({ image: Shot, shows: Shows, regions: z.array(Region).max(LIMIT.regions) })).max(LIMIT.files).default([]),
}).superRefine((p, c) => {
    const twice = (ids: string[], what: string) => { if (new Set(ids).size !== ids.length) c.addIssue({ code: 'custom', message: `two ${what} have the same id` }); };
    twice(p.assets.map(a => a.id), 'pictures');
    for (const s of [p, ...p.alternates]) {
        twice(s.regions.map(r => r.id), 'marks');
        if (!p.assets.some(a => a.id === s.image.asset)) c.addIssue({ code: 'custom', message: `picture ${s.image.asset} is not listed` });
    }
    if (!p.permissions.includes('visibleItems.read') || !p.permissions.includes('visibleFacts.inspect')) c.addIssue({ code: 'custom', message: 'it marks things without asking to read them' });
});
export type Pack = z.infer<typeof Pack>;
export type Region = z.infer<typeof Region>;
/** Pictures by their path, as they are kept: the file's own bytes, never an address to fetch. */
const Files = z.record(z.string().max(200), z.string().max(LIMIT.bytes).regex(/^data:image\/(webp|png|jpeg);base64,[a-z0-9+/]+=*$/i, 'is not a picture kept with it'));
const Bundle = z.strictObject({ pack: Pack, files: Files }).superRefine((b, c) => {
    for (const f of Object.keys(b.files)) if (!b.pack.assets.some(a => a.path === f)) c.addIssue({ code: 'custom', message: `${f} is not listed` });
    for (const a of b.pack.assets) if (!a.optional && !Object.hasOwn(b.files, a.path)) c.addIssue({ code: 'custom', message: `${a.path} is missing` });
});
export type Bundle = z.infer<typeof Bundle>;

export function check(raw: unknown): { ok: true; bundle: Bundle } | { ok: false; problems: string[] } {
    const r = Bundle.safeParse(raw);
    return r.success ? { ok: true, bundle: r.data } : { ok: false, problems: r.error.issues.slice(0, 20).map(i => `${i.path.join('.') || 'it'}: ${i.message}`) };
}

export type Shot = { image: Pack['image']; regions: Region[]; src: string | null };
/**
 * The picture to show now, with the marks of what may be known: the first of which everything in it may be. None: `image`
 * is still the first one's frame, without a picture, so that nothing hidden is drawn or even loaded.
 */
export function shotFor(b: Bundle, known: ReadonlySet<string>): Shot {
    const all = [{ image: b.pack.image, shows: b.pack.shows, regions: b.pack.regions }, ...b.pack.alternates];
    const safe = all.find(s => [...s.shows, ...s.regions.map(r => r.entity)].every(id => known.has(id)));
    const from = safe ?? all[0]!, path = safe && b.pack.assets.find(a => a.id === safe.image.asset)!.path;
    return { image: from.image, regions: from.regions.filter(r => known.has(r.entity)), src: (path && b.files[path]) ?? null };
}

type Kept = { now: unknown; before: unknown; shown: boolean };
export type PackState = { bundle: Bundle | null; before: boolean; off: string | null; shown: boolean; /** One is kept, and a safe start leaves it out. */ left?: boolean };
export function packStore(account: string, story: string) {
    const key = `cn2.10:look:${JSON.stringify([account, story])}`, trying = `${key}:drawing`, stopped = `${key}:off`;
    const kept = (): Kept => { try { const k = JSON.parse(localStorage.getItem(key) ?? 'null') as Partial<Kept> | null; return { now: k?.now ?? null, before: k?.before ?? null, shown: k?.shown === true }; } catch { return { now: null, before: null, shown: false }; } };
    const save = (k: Kept) => { try { localStorage.setItem(key, JSON.stringify(k)); return true; } catch { return false; } };
    const visit = (k: string, v: string | null) => { try { if (v === null) sessionStorage.removeItem(k); else sessionStorage.setItem(k, v); } catch { /* this visit only */ } };
    const visited = (k: string) => { try { return sessionStorage.getItem(k); } catch { return null; } };
    const store = {
        /** What there is to draw. In a safe start nothing of a look is, only that there is one. */
        read(safe: boolean): PackState {
            const k = kept();
            if (safe) return { bundle: null, before: k.before !== null, off: null, shown: false, left: k.now !== null };
            if (k.now === null) return { bundle: null, before: false, off: null, shown: false };
            // Still marked as being drawn: the page went down with it.
            if (visited(trying)) { visit(trying, null); visit(stopped, 'The page stopped while it was being drawn.'); }
            const r = check(k.now), off = visited(stopped) ?? (r.ok ? null : `It cannot be used: ${r.problems[0]}.`);
            return { bundle: r.ok && !off ? r.bundle : null, before: k.before !== null, off, shown: k.shown };
        },
        /** Puts a look in place of the one in use, which is kept. One that fails a check changes nothing. */
        put(raw: unknown): { ok: true } | { ok: false; problems: string[] } {
            const r = check(raw), k = kept();
            if (!r.ok) return r;
            if (!save({ now: raw, before: k.now, shown: k.shown })) return { ok: false, problems: ['This device has no room for it.'] };
            visit(stopped, null);
            return { ok: true };
        },
        back() { const k = kept(); if (k.before !== null && save({ now: k.before, before: null, shown: k.shown })) visit(stopped, null); },
        remove() { try { localStorage.removeItem(key); } catch { /* nothing was kept */ } visit(stopped, null); },
        show(shown: boolean) { save({ ...kept(), shown }); },
        drawing(on: boolean) { visit(trying, on ? '1' : null); },
        stop(why: string) { visit(trying, null); visit(stopped, why); },
        again() { visit(stopped, null); },
    };
    return store;
}
export type PackStore = ReturnType<typeof packStore>;
