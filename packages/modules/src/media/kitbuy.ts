// Buying from a price list (Continuum Next 0.99.160 src/state/kit.js kit.buy): the listed price at the named shop, or
// where the player is (and the places around it), paid from an account (sponsor store credit at that shop first), and
// the thing comes into the story. The prices module keeps the lists; which listed things are creator gear (a role and
// a grade) is kept here (kit offers), and a piece of gear bought joins their kit once the item exists.
import { type Work, fail } from './core.ts';
import { kitSpec } from './audience.ts';
import { creditAt, spendCredit } from './deals.ts';

type Offer = { item: string; cents: number; note?: string };
const key = (item: string) => item.toLowerCase();

/** What a bought item is called: "Strain: Wedding Cake (indica…)" with note "an eighth" is "Wedding Cake, an eighth". */
export function itemName(offer: Offer) {
    const bare = offer.item.replace(/\s*\([^)]*\)/g, '').trim();
    const [head, rest] = bare.includes(': ') ? [bare.slice(0, bare.indexOf(': ')), bare.slice(bare.indexOf(': ') + 2)] : [bare, ''];
    const name = rest && !rest.includes(',') ? rest : head;
    const note = offer.note && offer.note.length <= 12 && !/^(from|free|per )/i.test(offer.note) ? `, ${offer.note}` : '';
    return (name || offer.item) + note;
}
const placeName = (w: Work, id: string) => w.read.select<{ name: string } | null>('place', 'get', id)?.name ?? id;

function findOffer(w: Work, itemRef: unknown, placeRef: unknown): { place: string; offer: Offer } {
    const want = String(itemRef ?? '').trim().toLowerCase();
    if (!want) fail('Missing item');
    let places: string[];
    if (placeRef) {
        const f = w.read.select<{ id: string } | { refuse: unknown }>('place', 'find', String(placeRef), 'payload.place');
        places = ['id' in f ? f.id : fail(`Unknown place "${placeRef}"`, 'payload.place', 'not_found')];
    } else {
        const me = w.player();
        const at = me ? w.read.select<string | null>('place', 'placeOf', me) : null;
        places = at ? w.read.select<string[]>('place', 'up', at).slice(0, 6) : [];
    }
    for (const pid of places) {
        const offers = Object.values(w.read.has('prices') ? w.read.select<{ offers: Record<string, Offer> } | null>('prices', 'venue', pid)?.offers ?? {} : {});
        const hit = offers.find(o => o.item.toLowerCase() === want) ?? (() => { const m = offers.filter(o => o.item.toLowerCase().includes(want)); return m.length === 1 ? m[0] : null; })();
        if (hit) return { place: pid, offer: hit };
    }
    return fail(placeRef ? `"${itemRef}" is not on ${placeName(w, places[0]!)}'s price list` : `"${itemRef}" is not on the price list where they are: name the shop (place)`, 'payload.item', 'not_found');
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- v1 operations, checked field by field as v1 checked them
type In = any;
export const KIT_BUY = {
    /** By hand or by the world: a thing on a shop's price list is creator gear (role, grade), or no longer (off). */
    'kit.offer': (w: Work, op: In) => {
        if (w.model) fail('A gear grade is set by the world, not the story');
        const f = w.read.select<{ id: string } | { refuse: unknown }>('place', 'find', String(op.place ?? ''), 'payload.place');
        const place = 'id' in f ? f.id : fail(`Unknown place "${op.place}"`, 'payload.place', 'not_found');
        const item = String(op.item ?? '').trim();
        if (!item) fail('Missing item');
        const list = (w.s.kitOffers[place] ??= {});
        if (op.off) {
            const { [key(item)]: _gone, ...rest } = list;
            if (Object.keys(rest).length) w.s.kitOffers[place] = rest;
            else w.s.kitOffers = Object.fromEntries(Object.entries(w.s.kitOffers).filter(([k]) => k !== place));
            return;
        }
        list[key(item)] = kitSpec(op);
    },
    'kit.buy': (w: Work, op: In) => {
        const { place, offer } = findOffer(w, op.item, op.place);
        const qty = op.qty == null ? 1 : Math.round(Number(op.qty));
        if (!(qty >= 1 && qty <= 20)) fail('qty must be 1–20');
        const cents = offer.cents * qty;
        const owner = op.owner ? w.charId(op.owner, 'payload.owner') : (w.player() ?? fail('Say who buys it (owner)'));
        const accts = w.read.has('money') ? w.read.select<Array<{ id: string; name: string; owner: string | null; cents: number; growth?: unknown }>>('money', 'accounts').filter(a => !a.growth) : [];
        let acct: string | null;
        if (op.account) acct = w.account(op.account) ?? fail(`Unknown account "${op.account}"`, 'payload.account', 'not_found');
        else acct = [...accts].filter(a => a.owner === owner).sort((a, b) => b.cents - a.cents)[0]?.id ?? [...accts].sort((a, b) => b.cents - a.cents)[0]?.id ?? null;
        // Sponsor store credit at this shop pays first; the account only the rest.
        const credit = Math.min(creditAt(w.s, place)?.left ?? 0, cents);
        const owe = cents - credit;
        const name = itemName(offer);
        const shop = placeName(w, place);
        if (owe > 0) {
            if (!acct) fail('No account to pay from');
            const a = w.read.select<{ name: string; cents: number }>('money', 'account', acct!);
            if (a.cents < owe) fail(`${a.name} has $${(a.cents / 100).toFixed(2)}; ${offer.item} costs $${(owe / 100).toFixed(2)}${credit ? ' after the store credit' : ''}`);
        }
        if (!w.read.has('item')) fail('Things bought need the item module');
        const kit = w.s.kitOffers[place]?.[key(offer.item)];
        w.propose('item.create', { name, sort: kit ? 'equipment' : 'purchase', owner, holder: { kind: 'carried', ref: owner }, ...(qty > 1 ? { qty } : {}), detail: `Bought at ${shop}` }, 2);
        const first = w.read.select<{ name: string } | null>('actor', 'get', owner)?.name.split(' ')[0];
        if (credit) spendCredit(w, place, credit, `${qty > 1 ? `${qty}× ` : ''}${name}${first ? ` (${first})` : ''}`);
        if (owe > 0) w.propose('money.post', { account: acct!, cents: -owe, memo: `${qty > 1 ? `${qty}× ` : ''}${name} (${shop})`.slice(0, 200), at: w.now });
        if (kit) w.s.kitPending.push({ name, owner, role: kit.role, grade: kit.grade, cents: offer.cents, at: w.now });
    },
    /** The engine: a piece of gear just bought now exists as an item, and joins their kit. */
    'kit.claim': (w: Work, op: In) => {
        const i = w.s.kitPending.findIndex(k => k.name === op.name && k.owner === op.owner);
        if (i < 0) return;
        const k = w.s.kitPending.splice(i, 1)[0]!;
        w.s.kit[String(op.item)] = { role: k.role, grade: k.grade, cents: k.cents, at: k.at };
    },
};
