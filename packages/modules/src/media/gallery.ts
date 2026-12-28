// The gallery (Continuum Next 0.99.160 src/state/gallery.js): photos, videos and audio as things that exist: who
// recorded them, who is in them, what they are for, and every copy: on which device, held by whom (a character, one of
// the world's residents, or anyone else, even someone from outside this story), and how it got there. A copy only
// moves when someone copies, sends, uploads or deletes it.
import { MEDIA_KINDS, PURPOSES, type Copy, type Media } from './state.ts';
import { type Work, fail, localId, lookup } from './core.ts';
import { FAN_OPS, fanOrder } from './fans.ts';

export const VIA = ['text', 'email', 'airdrop', 'message', 'cable', 'hand', 'cloud'] as const;
const DEVICE_WORDS: Array<[RegExp, RegExp]> = [
    [/phone|cell|mobile/, /phone/], [/laptop|notebook|macbook/, /laptop|notebook/], [/pc|computer|desktop/, /pc|computer|desktop/], [/tablet|ipad/, /tablet|ipad/],
    [/camera|camcorder|dslr|go ?pro/, /camera|camcorder/], [/sd|memory card|card/, /sd|memory card|card/], [/thumb|usb|flash/, /thumb|usb|flash/], [/disk|drive|ssd|hdd/, /disk|drive|ssd|hdd/],
];
const STORAGE = /phone|laptop|notebook|pc|computer|desktop|tablet|ipad|camera|camcorder|sd|memory card|thumb|usb|flash|disk|drive|ssd|hdd|server|nas/i;
type ItemRec = { id: string; name: string; owner: string | null };

const items = (w: Work) => (w.read.has('item') ? w.read.select<ItemRec[]>('item', 'all') : []);
const gearProfile = (w: Work, id: string) => (w.read.has('gear') ? w.read.select<{ profile: string } | null>('gear', 'of', id)?.profile ?? '' : '');
const storageItems = (w: Work) => items(w).filter(i => STORAGE.test(`${i.name} ${gearProfile(w, i.id)}`));
const nameOf = (w: Work, v: string | null) => (v && w.isChar(v) ? w.name(v) : v ?? '');
const first = (w: Work, v: string | null) => nameOf(w, v).split(' ')[0]!;
const residents = (w: Work) => (w.read.has('resident') ? w.read.select<Array<{ name: string }>>('resident', 'all') : []);

/** A person: a character's id, else the name as given (a resident, or anyone outside this story). */
export function party(w: Work, v: unknown): string | null {
    const t = String(v ?? '').trim();
    if (!t || /^(both|everyone|all)$/i.test(t)) return null;
    let id: string | null = null;
    try { id = w.charOr(t); } catch { id = null; }
    if (id) return id;
    const r = residents(w).find(x => x.name.toLowerCase() === t.toLowerCase() || x.name.split(' ')[0]!.toLowerCase() === t.toLowerCase());
    return r ? r.name : t.slice(0, 80);
}
/** Where a copy is: an item, or free words ("a thumb drive in the glovebox", "Nina's phone"). */
export function deviceOf(w: Work, ref: unknown, fallbackHolder: string | null = null): { item: string | null; where: string; holder: string | null } {
    const t = String(ref ?? '').trim();
    if (!t) return fail('Say where it is (a device or a place)');
    let item: string | null = null;
    if (w.read.has('item')) { const f = w.read.select<{ id: string } | { refuse: unknown }>('item', 'find', t, 'payload'); if ('id' in f) item = f.id; }
    if (item) { const it = items(w).find(i => i.id === item)!; return { item, where: it.name, holder: it.owner ?? null }; }
    const m = t.match(/^(.+?)['’]s?\s+(.+)$/);
    if (m) {
        const who = party(w, m[1]);
        const word = m[2]!.toLowerCase();
        const kind = DEVICE_WORDS.find(([x]) => x.test(word));
        if (who && w.isChar(who) && kind) {
            const own = storageItems(w).filter(i => i.owner === who && kind[1].test(`${i.name} ${gearProfile(w, i.id)}`.toLowerCase()));
            if (own.length === 1) return { item: own[0]!.id, where: own[0]!.name, holder: who };
        }
        return { item: null, where: `${nameOf(w, who) || m[1]}'s ${m[2]}`.slice(0, 80), holder: who };
    }
    return { item: null, where: t.slice(0, 80), holder: fallbackHolder };
}
function itemLabel(w: Work, it: ItemRec) {
    if (!it.owner) return `${it.name} (shared)`;
    const f = first(w, it.owner);
    return new RegExp(`^${f.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}['’]s\\b`, 'i').test(it.name) ? it.name : `${f}'s ${it.name.toLowerCase()}`;
}
export function copyLabel(w: Work, c: Copy) {
    if (c.online) return `${c.where} (online)`;
    const it = c.item ? items(w).find(i => i.id === c.item) : undefined;
    return it ? itemLabel(w, it) : c.where;
}
export function mediaOf(w: Work, ref: unknown): Media {
    const id = lookup(w.s.media, ref);
    if (!id) return fail(`Unknown photo or video "${ref}"`, 'payload.media', 'not_found');
    return w.s.media[id]!;
}
const list = (w: Work, v: unknown) => ([] as unknown[]).concat(v ?? []).flatMap(x => String(x).split(/\s*(?:,|&|\band\b)\s*/)).map(x => party(w, x)).filter((x): x is string => !!x);
function log(m: Media, at: string, text: string) {
    m.log.push({ at, text: text.slice(0, 200) });
    if (m.log.length > 40) m.log.splice(0, m.log.length - 40);
}
function addCopy(w: Work, m: Media, d: { item: string | null; where: string; holder: string | null }, extra: Partial<Copy> = {}): Copy {
    if (m.copies.some(c => (d.item ? c.item === d.item : !c.item && c.where.toLowerCase() === d.where.toLowerCase()) && !!c.online === !!extra.online)) fail(`There is already a copy on ${d.where}`);
    const c: Copy = { id: localId(Object.fromEntries(m.copies.map(x => [x.id, 1])), 'copy'), item: d.item ?? null, where: d.where, holder: d.holder ?? null, at: w.now, ...extra };
    m.copies.push(c);
    return c;
}

export type MediaIn = { kind?: string; title?: string; by?: unknown; shows?: unknown; purpose?: string; project?: string; on?: string; holder?: string; minutes?: number; detail?: string; unheld?: boolean };
/** Record a new photo, video or clip (media.add, and the cameras: a still, a take that ends). */
export function addMedia(w: Work, op: MediaIn): string {
    const kind = op.kind ?? 'photo';
    if (!(MEDIA_KINDS as readonly string[]).includes(kind)) fail(`kind must be one of: ${MEDIA_KINDS.join(', ')}`);
    const title = String(op.title ?? '').trim().slice(0, 120);
    if (!title) fail('Say what it is (title)');
    const project = op.project ? (lookup(w.s.projects, op.project) ?? fail(`Unknown project "${op.project}"`, 'payload.project', 'not_found')) : null;
    const p = project ? w.s.projects[project] : undefined;
    let by = list(w, op.by);
    if (!by.length && p) by = [...p.participants];
    const purpose = op.purpose ?? (p ? 'channel' : 'private');
    if (!(PURPOSES as readonly string[]).includes(purpose)) fail(`purpose must be one of: ${PURPOSES.join(', ')}`);
    const holder = op.holder ? party(w, op.holder) : null;
    if (!by.length) by = [holder ?? w.player()].filter((x): x is string => !!x);
    const d = op.on ? deviceOf(w, op.on, op.unheld ? null : holder ?? by[0] ?? null) : by[0] ? deviceOf(w, `${nameOf(w, by[0])}'s phone`, by[0]) : fail('Say which device it is on');
    if (holder) d.holder = holder;
    if (Object.values(w.s.media).some(x => x.title.toLowerCase() === title.toLowerCase() && x.kind === kind && x.at === w.now)) fail('That is already recorded');
    const id = w.newId();
    const m: Media = {
        id, kind: kind as Media['kind'], title, at: w.now, by, shows: list(w, op.shows), purpose: purpose as Media['purpose'], project,
        minutes: op.minutes != null ? Math.max(0, Math.round(Number(op.minutes) || 0)) : null, detail: String(op.detail ?? '').slice(0, 300), copies: [], log: [],
    };
    w.s.media[id] = m;
    addCopy(w, m, d, { via: 'recorded' });
    log(m, w.now, `${kind === 'photo' ? 'Taken' : 'Recorded'} on ${copyLabel(w, m.copies[0]!)}`);
    return id;
}

export const GALLERY = {
    'media.add': (w: Work, op: MediaIn) => addMedia(w, op),
    'media.set': (w: Work, op: { media: string; title?: string; purpose?: string; by?: unknown; shows?: unknown; detail?: string }) => {
        const m = mediaOf(w, op.media);
        if (op.purpose !== undefined && !(PURPOSES as readonly string[]).includes(op.purpose)) fail(`purpose must be one of: ${PURPOSES.join(', ')}`);
        if (op.title !== undefined) { const t = String(op.title).trim().slice(0, 120); if (!t) fail('Title cannot be empty'); m.title = t; }
        if (op.purpose !== undefined) m.purpose = op.purpose as Media['purpose'];
        if (op.by !== undefined) m.by = list(w, op.by);
        if (op.shows !== undefined) m.shows = list(w, op.shows);
        if (op.detail !== undefined) m.detail = String(op.detail).slice(0, 300);
    },
    'media.copy': (w: Work, op: { media: string; to: string; holder?: string; from?: string; move?: boolean }) => {
        const m = mediaOf(w, op.media);
        if (!m.copies.length) fail(`"${m.title}" has no copy left to copy from`);
        const d = deviceOf(w, op.to, op.holder ? party(w, op.holder) : null);
        if (op.holder) d.holder = party(w, op.holder);
        let from: Copy | null = null;
        if (op.from) {
            const f = deviceOf(w, op.from);
            from = m.copies.find(c => (f.item ? c.item === f.item : c.where.toLowerCase() === f.where.toLowerCase())) ?? fail(`No copy of "${m.title}" on ${f.where}`);
        } else if (op.move) fail('Say where it moves from');
        const c = addCopy(w, m, d, { via: op.move ? 'moved' : 'copied' });
        if (op.move) m.copies.splice(m.copies.indexOf(from!), 1);
        log(m, w.now, `${op.move ? 'Moved' : 'Copied'}${from ? ` from ${copyLabel(w, from)}` : ''} to ${copyLabel(w, c)}`);
    },
    'media.send': (w: Work, op: { media: string; to: string; from?: string; via?: string; caption?: string }) => {
        const m = mediaOf(w, op.media);
        const to = party(w, op.to) ?? fail('Say who it is sent to');
        const via = op.via ?? 'text';
        if (!(VIA as readonly string[]).includes(via)) fail(`via must be one of: ${VIA.join(', ')}`);
        const from = op.from ? party(w, op.from) : (m.copies.find(c => c.holder && w.isChar(c.holder))?.holder ?? null);
        if (!from) fail('Say who sends it');
        if (from === to) fail('Nobody sends a copy to themselves');
        const shared = (c: Copy) => !c.holder && (!c.item || items(w).some(i => i.id === c.item && !i.owner));
        if (!m.copies.some(c => c.holder === from || shared(c))) fail(`${nameOf(w, from)} has no copy of "${m.title}" to send`);
        const order = fanOrder(w, to, m.kind);
        const d = deviceOf(w, `${nameOf(w, to)}'s phone`, to);
        d.holder = to;
        if (via === 'email') { d.where = `${nameOf(w, to)}'s email`; d.item = null; }
        const caption = String(op.caption ?? '').trim().slice(0, 300);
        const label = `[${m.kind === 'photo' ? 'Photo' : m.kind === 'video' ? 'Video' : 'Audio'}: ${m.title}]${caption ? ` ${caption}` : ''}`;
        const already = m.copies.find(c => c.holder === to && (d.item ? c.item === d.item : c.where === d.where));
        if (!already) addCopy(w, m, d, { via, from: from! });
        log(m, w.now, `Sent by ${first(w, from)} to ${first(w, to)} (${via})${already ? '; they already had it' : ''}`);
        if (via === 'text') {
            if (!w.read.has('text')) fail('Texting needs the text module');
            w.propose('text.add', { from: nameOf(w, from), to: nameOf(w, to), text: label });
        }
        // Sent to the fan who ordered it, it is their custom delivered: they pay.
        if (order) FAN_OPS['request.deliver'](w, { request: order.id, ...(m.project ? { project: m.project } : {}) });
    },
    'media.upload': (w: Work, op: { media: string; to: string; public?: boolean }) => {
        const m = mediaOf(w, op.media);
        const where = String(op.to ?? '').trim().slice(0, 80) || fail('Say where it is uploaded');
        if (!m.copies.length) fail(`"${m.title}" has no copy left to upload`);
        const c = addCopy(w, m, { item: null, where, holder: null }, { online: true, public: !!op.public, via: 'uploaded' });
        log(m, w.now, `Uploaded to ${copyLabel(w, c)}${op.public ? ', public' : ''}`);
    },
    'media.delete': (w: Work, op: { media: string; from?: string; all?: boolean }) => {
        const m = mediaOf(w, op.media);
        if (op.all) {
            if (!m.copies.length) fail('No copies left');
            m.copies = [];
            log(m, w.now, 'Every copy deleted');
            return;
        }
        const f = deviceOf(w, op.from);
        const i = m.copies.findIndex(c => (f.item ? c.item === f.item : c.where.toLowerCase() === f.where.toLowerCase()));
        if (i < 0) fail(`No copy of "${m.title}" on ${f.where}`);
        const [c] = m.copies.splice(i, 1);
        log(m, w.now, `Deleted from ${copyLabel(w, c!)}`);
    },
};
