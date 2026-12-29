// Clothing 1.0.0 (P06.1, legacy wear and outfit operations): which parts of the body each worn thing covers and how
// (from its name unless set: a robe covers chest to legs; lace is thin; an open robe leaves the front bare), what is in
// view of each person as layers (the most covering layer wins), someone known to be wearing nothing for four hours,
// what someone chooses to wear at home, and outfit picks: pieces an outfit writer chose that the story has not shown
// yet. A model putting something on takes off what it replaces (one top, one pair of shoes); a hand edit may layer
// freely. Follows Continuum Next 0.99.160 (src/state/physical.js, outfits.js). The things themselves are the item
// module's; this module only proposes item operations.
import { z } from 'zod';
import type { ModuleDef, Operation, PlanCtx } from '@cn2/core';
import { Ref, Text, no, op } from './shared.ts';

export const ZONES = ['head', 'chest', 'waist', 'hips', 'back', 'arms', 'hands', 'legs', 'feet'] as const;
type Zone = typeof ZONES[number];
const COVER_RULES: Array<[RegExp, Zone[]]> = [
    [/\b(robe|kimono|dressing gown|housecoat)\b/, ['chest', 'waist', 'hips', 'back', 'arms', 'legs']],
    [/\btowel\b/, ['chest', 'waist', 'hips']],
    [/\b(dress|sundress|gown|nightgown|nightie|chemise|babydoll)\b/, ['chest', 'waist', 'hips', 'back']],
    [/\b(bra|bralette|bikini top|pasties|sports bra|bustier|corset)\b/, ['chest']],
    [/\b(briefs?|panties|panty|thong|g-string|underwear|boxers?|knickers|bikini bottoms?|trunks)\b/, ['hips']],
    [/\b(hoodie|sweater|sweatshirt|cardigan|jacket|coat|long-sleeve|long sleeve|flannel)\b/, ['chest', 'waist', 'back', 'arms']],
    [/\b(t-shirt|tee|shirt|top|blouse|tank|camisole|crewneck|polo|crop top)\b/, ['chest', 'waist', 'back']],
    [/\b(joggers|pants|jeans|trousers|leggings|sweatpants|slacks|overalls)\b/, ['hips', 'legs']],
    [/\bshorts\b/, ['hips']],
    [/\b(skirt|miniskirt)\b/, ['hips']],
    [/\b(stockings|thigh-highs|tights|pantyhose)\b/, ['legs']],
    [/\b(socks?|shoes?|boots?|sneakers|slippers|heels|sandals)\b/, ['feet']],
    [/\bgloves?\b/, ['hands']],
    [/\b(hat|cap|beanie|hood)\b/, ['head']],
];
const SHEER = /\b(lace|lacy|chiffon|mesh|sheer|tulle|fishnet|organza|see-through)\b/;
const FRONT = new Set<Zone>(['chest', 'waist', 'hips']);
const LAYERS: Array<[string, RegExp]> = [
    ['towel', /\btowel\b/],
    ['robe', /\b(robe|kimono|dressing gown|housecoat)\b/],
    ['garter', /\bgarter/],
    ['bra', /\b(bra|bralette|bikini top|sports bra|bustier|corset)\b/],
    ['under', /\b(briefs?|panties|panty|thong|g-string|underwear|boxers?|knickers|bikini bottoms?|trunks)\b/],
    ['dress', /\b(dress|sundress|gown|nightgown|nightie|chemise|babydoll)\b/],
    ['outer', /\b(hoodie|sweater|sweatshirt|cardigan|jacket|coat|windbreaker|parka|blazer)\b/],
    ['top', /\b(t-shirt|tee|shirt|top|blouse|tank|camisole|crewneck|polo)\b/],
    ['bottom', /\b(joggers|pants|jeans|trousers|leggings|sweatpants|slacks|overalls|shorts|skirt|miniskirt)\b/],
    ['legwear', /\b(stockings|thigh-highs|tights|pantyhose)\b/],
    ['shoes', /\b(shoes?|boots?|sneakers|slippers|heels|sandals|loafers)\b/],
    ['socks', /\bsocks?\b/],
];
const RANK = { bare: 0, sheer: 1, thin: 2, covered: 3 } as const;
type Level = keyof typeof RANK;
/** Known to be naked for this long; after that, with nothing worn tracked, clothing is unknown again. */
export const NUDE_MINUTES = 4 * 60;
const PREF_KINDS = new Set(['lingerie']);

type Holder = { kind: 'carried' | 'worn' | 'in' | 'on' | 'place'; id: string } | null;
type Thing = { id: string; name: string; sort: string; condition: string; owner: string | null; open?: boolean; holder: Holder; tentative?: { from: Holder } };
const Garment = z.strictObject({ covers: z.array(z.enum(ZONES)).optional(), sheer: z.boolean().optional() });
type Garment = z.infer<typeof Garment>;
const Pref = z.strictObject({ home: z.union([z.literal('lingerie'), z.array(z.string())]), note: z.string().optional() });
const State = z.strictObject({
    garments: z.record(z.string(), Garment), bare: z.record(z.string(), z.number().int().nullable()),
    prefs: z.record(z.string(), Pref), config: z.strictObject({ on: z.boolean(), auto: z.boolean() }), tried: z.record(z.string(), z.number().int().nullable()),
});
type State = z.infer<typeof State>;
type Ctx = PlanCtx<State>;
type Found = { id: string } | { refuse: never };

/** Zones a thing covers and how. Set covers and sheer beat what its name suggests. */
export function coverage(g: Garment | undefined, it: Pick<Thing, 'name' | 'sort' | 'condition' | 'open'>): { zones: Zone[]; sheer: boolean; thin: boolean; open: boolean } {
    const name = `${it.name} ${it.sort}`.toLowerCase();
    let zones = g?.covers ?? COVER_RULES.find(([re]) => re.test(name))?.[1] ?? [];
    const sheer = g?.sheer ?? false;
    const thin = !sheer && g?.sheer !== false && SHEER.test(name);
    const open = it.open ?? /\b(open|untied|unbuttoned|unzipped)\b/.test(it.condition.toLowerCase());
    if (open) zones = zones.filter(z => !FRONT.has(z));
    return { zones: [...zones], sheer, thin, open };
}
export const layerOf = (it: Pick<Thing, 'name'>) => LAYERS.find(([, re]) => re.test(it.name.toLowerCase()))?.[0] ?? null;
const covering = (s: State, worn: readonly Thing[]) => worn.filter(i => coverage(s.garments[i.id], i).zones.length);
const nudeNow = (s: State, who: string, now: number | null) => Object.hasOwn(s.bare, who) && (s.bare[who] === null || now === null || now - s.bare[who]! <= NUDE_MINUTES);
/** Per zone: covered, thin, sheer or bare; null when nothing covering is worn and nobody knows them to be naked. */
export function exposure(s: State, who: string, worn: readonly Thing[], now: number | null): Record<Zone, Level> | null {
    if (!covering(s, worn).length && !nudeNow(s, who, now)) return null;
    const out = Object.fromEntries(ZONES.map(z => [z, 'bare'])) as Record<Zone, Level>;
    for (const it of worn) {
        const c = coverage(s.garments[it.id], it);
        const level: Level = c.sheer ? 'sheer' : c.thin ? 'thin' : 'covered';
        for (const z of c.zones) if (RANK[level] > RANK[out[z]]) out[z] = level;
    }
    return out;
}

const thing = (c: { read: Ctx['read'] }, id: string) => c.read.select<Thing | null>('item', 'get', id);
const wornBy = (c: { read: Ctx['read'] }, who: string) => c.read.select<Thing[]>('item', 'wornBy', who);
const placeOf = (c: { read: Ctx['read'] }, who: string) => (c.read.has('place') ? c.read.select<string | null>('place', 'placeOf', who) : null);
const now = (c: { read: Ctx['read'] }) => (c.read.has('clock') ? c.read.select<number>('clock', 'now') : null);
const toPlace = (where: string | null) => (where ? { kind: 'place', ref: where } : { kind: 'nowhere' });
/** A pick goes back: a closet piece to where it came from, a made-up piece away. */
function unpick(it: Thing): Operation {
    const f = it.tentative?.from ?? null;
    return f ? op('item.move', { item: it.id, to: { kind: f.kind, ref: f.id }, tentative: false }) : op('item.remove', { item: it.id });
}

function clothingModule(version: '1.0.0' | '1.1.0'): ModuleDef<State> {
    const forgets = version === '1.1.0';
    return {
    id: 'clothing', version, engine: '^1.0.0',
    summary: 'What worn things cover and how, layer by layer; who is known to be naked; home-wear choices; outfit picks the story has not shown yet.',
    requires: { actor: '^1.0.0', item: '^2.0.0' },
    optional: { clock: '>=1.0.0 <3.0.0', place: '^1.2.0' },
    state: State, initial: { garments: {}, bare: {}, prefs: {}, config: { on: false, auto: false }, tried: {} },
    commands: {
        ...(forgets ? {
            'clothing.forgetPerson': {
                summary: 'Someone who left the story is no longer known to be naked, has no home-wear choice, and is not waited on by the outfit writer. Recorded by the engine.',
                schema: 1, payload: z.strictObject({ who: z.string().min(1) }), permissions: ['system'],
                plan: (c: Ctx, p: { who: string }) => ([c.state.bare, c.state.prefs, c.state.tried].some(m => Object.hasOwn(m, p.who)) ? { events: [{ type: 'clothing.personForgotten', data: { who: p.who } }] } : { events: [] }),
            },
        } : {}),
        'clothing.wear': {
            summary: 'Say how a worn thing is worn: open or shut, see-through or not, and which parts of the body it covers (empty: as its name suggests). It is the story\'s own now, not a pick.',
            schema: 1,
            payload: z.strictObject({ item: Ref, open: z.boolean().optional(), sheer: z.boolean().optional(), covers: z.union([z.array(z.enum(ZONES)).max(9), z.literal('')]).optional() }),
            permissions: ['owner', 'player', 'system', 'model'],
            plan: (c: Ctx, p: { item: string; open?: boolean; sheer?: boolean; covers?: Zone[] | '' }) => {
                const f = c.read.select<Found>('item', 'find', p.item, 'payload.item');
                if ('refuse' in f) return f;
                const it = thing(c, f.id)!;
                const g: Garment = { ...(c.state.garments[f.id] ?? {}) };
                if (p.sheer !== undefined) g.sheer = p.sheer;
                if (p.covers !== undefined) { if (p.covers === '') delete g.covers; else g.covers = [...new Set(p.covers)]; }
                const events = p.sheer !== undefined || p.covers !== undefined ? [{ type: 'clothing.styled', data: { item: f.id, garment: g } }] : [];
                const upd = { ...(p.open !== undefined ? { open: p.open } : {}), ...(it.tentative ? { tentative: false } : {}) };
                return { events, proposals: Object.keys(upd).length ? [op('item.update', { item: f.id, ...upd })] : [] };
            },
        },
        'clothing.strip': {
            summary: 'Someone takes off everything they wear (a shower, bed), leaving it where they are; keep: words for what stays on (earrings).',
            schema: 1, payload: z.strictObject({ who: Ref, keep: z.array(Text(60).min(1)).max(12).optional() }),
            permissions: ['owner', 'player', 'system', 'model'],
            plan: (c: Ctx, p: { who: string; keep?: string[] }) => {
                const w = c.read.select<Found>('actor', 'find', p.who, 'payload.who');
                if ('refuse' in w) return w;
                const keep = (p.keep ?? []).map(k => k.toLowerCase());
                const to = toPlace(placeOf(c, w.id));
                const off = wornBy(c, w.id).filter(it => !keep.some(k => `${it.name} ${it.sort}`.toLowerCase().includes(k)));
                return { events: [], proposals: off.map(it => op('item.move', { item: it.id, to, ...(it.tentative ? { tentative: false } : {}) })) };
            },
        },
        'clothing.bare': {
            summary: 'Whatever covers a zone of someone comes off or open (oral sex and intercourse cannot happen through underwear): a robe, dress, outer layer or top opens; the rest is left where they are (the engine, from touch).',
            schema: 1, payload: z.strictObject({ who: z.string(), zone: z.enum(ZONES) }), permissions: ['system'],
            plan: (c: Ctx, p: { who: string; zone: Zone }) => {
                const to = toPlace(placeOf(c, p.who));
                const hit = wornBy(c, p.who).filter(it => coverage(c.state.garments[it.id], it).zones.includes(p.zone));
                return { events: [], proposals: hit.map(it => (['robe', 'dress', 'outer', 'top'].includes(layerOf(it) ?? '') ? op('item.update', { item: it.id, open: true }) : op('item.move', { item: it.id, to, ...(it.tentative ? { tentative: false } : {}) }))) };
            },
        },
        'clothing.prefer': {
            summary: 'What someone chooses to wear at home: "lingerie", or words for the clothes; clear: no choice. By hand or the campaign.',
            schema: 1, payload: z.strictObject({ who: Ref, home: z.union([z.string(), z.array(z.string())]).optional(), note: Text(200).optional(), clear: z.literal(true).optional() }),
            permissions: ['owner', 'player', 'system'],
            plan: (c: Ctx, p: { who: string; home?: string | string[]; note?: string; clear?: true }) => {
                const w = c.read.select<Found>('actor', 'find', p.who, 'payload.who');
                if ('refuse' in w) return w;
                if (p.clear) return { events: [{ type: 'clothing.preferred', data: { who: w.id, pref: null } }] };
                const kind = typeof p.home === 'string' && PREF_KINDS.has(p.home.toLowerCase()) ? 'lingerie' as const : null;
                const words = kind ? null : [p.home ?? []].flat().flatMap(x => x.split(',')).map(x => x.trim().toLowerCase()).filter(Boolean).slice(0, 12);
                if (!kind && !words?.length) return no('payload.home', 'home is "lingerie" or a list of words for the clothes', 'invalid');
                return { events: [{ type: 'clothing.preferred', data: { who: w.id, pref: { home: kind ?? words!, ...(p.note ? { note: p.note } : {}) } } }] };
            },
        },
        'clothing.config': {
            summary: 'Switch outfit picking on or off, and automatic picking (the Outfits pack).',
            schema: 1, payload: z.strictObject({ on: z.boolean().optional(), auto: z.boolean().optional() }), permissions: ['owner', 'system'],
            plan: (c: Ctx, p: { on?: boolean; auto?: boolean }) => ({ events: [{ type: 'clothing.configured', data: { on: p.on ?? c.state.config.on, auto: p.auto ?? c.state.config.auto } }] }),
        },
        'clothing.pick': {
            summary: 'An outfit for someone, by the outfit writer or by hand: 1 to 12 pieces, each a name (made up) or a thing they own (taken from where it is kept). replace: take off what they have on first (picks go back; their own clothes are put away). naked: known to be wearing nothing.',
            schema: 1,
            payload: z.strictObject({
                who: Ref, wear: z.array(z.union([z.strictObject({ name: Text(120).min(1), detail: Text(200).optional() }), z.strictObject({ item: Ref })])).max(12).optional(),
                replace: z.literal(true).optional(), naked: z.literal(true).optional(),
            }),
            permissions: ['owner', 'player', 'system'],
            plan: (c: Ctx, p: { who: string; wear?: Array<{ name: string; detail?: string } | { item: string }>; replace?: true; naked?: true }) => {
                const w = c.read.select<Found>('actor', 'find', p.who, 'payload.who');
                if ('refuse' in w) return w;
                const who = w.id, list = p.wear ?? [];
                if (!p.naked && !list.length) return no('payload.wear', 'wear: 1 to 12 pieces', 'invalid');
                const worn = wornBy(c, who);
                if (!p.replace && covering(c.state, worn).length) return no('payload.replace', 'they already have clothes on: replace them, or leave them');
                const pieces: Array<{ id: string } | { name: string; detail?: string }> = [];
                if (!p.naked) for (const [i, x] of list.entries()) {
                    if ('item' in x) {
                        const f = c.read.select<Found>('item', 'find', x.item, `payload.wear.${i}.item`);
                        if ('refuse' in f) return f;
                        const h = thing(c, f.id)!.holder;
                        if (h?.kind === 'worn' && h.id !== who) return no(`payload.wear.${i}.item`, `${thing(c, f.id)!.name} is on someone else`);
                        pieces.push({ id: f.id });
                    } else pieces.push(x);
                }
                const proposals: Operation[] = [];
                if (p.replace) {
                    const away = closetPlace(c, who);
                    for (const it of worn) {
                        if (it.tentative) proposals.push(unpick(it));
                        else if (coverage(c.state.garments[it.id], it).zones.length) proposals.push(op('item.move', { item: it.id, to: toPlace(away) }));
                    }
                }
                for (const x of pieces) {
                    if ('id' in x) { if (thing(c, x.id)!.holder?.kind !== 'worn') proposals.push(op('item.move', { item: x.id, to: { kind: 'worn', ref: who }, tentative: true })); }
                    else proposals.push(op('item.create', { name: x.name, sort: 'clothing', ...(x.detail ? { detail: x.detail } : {}), owner: who, holder: { kind: 'worn', ref: who }, tentative: true }, 2));
                }
                const t = now(c);
                return { events: [{ type: 'clothing.marked', data: { who, bare: p.naked ? t : false } }, { type: 'clothing.tried', data: { who, at: t } }], proposals };
            },
        },
        'clothing.tried': {
            summary: 'The outfit writer asked about someone and got nothing usable: wait before asking again.',
            schema: 1, payload: z.strictObject({ who: Ref }), permissions: ['owner', 'system'],
            plan: (c: Ctx, p: { who: string }) => {
                const w = c.read.select<Found>('actor', 'find', p.who, 'payload.who');
                if ('refuse' in w) return w;
                return { events: [{ type: 'clothing.tried', data: { who: w.id, at: now(c) } }] };
            },
        },
        'clothing.shown': {
            summary: 'The story has shown a picked piece, so it is no longer only a pick.',
            schema: 1, payload: z.strictObject({ item: Ref }), permissions: ['owner', 'player', 'system', 'model'],
            plan: (c: Ctx, p: { item: string }) => {
                const f = c.read.select<Found>('item', 'find', p.item, 'payload.item');
                if ('refuse' in f) return f;
                return { events: [], proposals: thing(c, f.id)!.tentative ? [op('item.update', { item: f.id, tentative: false })] : [] };
            },
        },
        'clothing.mark': {
            summary: 'Someone is known to be wearing nothing now, or no longer. Recorded by the engine as clothes come off and go on.',
            schema: 1, payload: z.strictObject({ who: Ref, bare: z.boolean() }), permissions: ['system'],
            plan: (c: Ctx, p: { who: string; bare: boolean }) => {
                const w = c.read.select<Found>('actor', 'find', p.who, 'payload.who');
                if ('refuse' in w) return w;
                if (!p.bare && !Object.hasOwn(c.state.bare, w.id)) return { events: [] };
                return { events: [{ type: 'clothing.marked', data: { who: w.id, bare: p.bare ? now(c) : false } }] };
            },
        },
        'clothing.forget': {
            summary: 'A thing that is gone no longer has clothing details. Recorded by the engine.',
            schema: 1, payload: z.strictObject({ item: z.string() }), permissions: ['system'],
            plan: (c: Ctx, p: { item: string }) => (Object.hasOwn(c.state.garments, p.item) ? { events: [{ type: 'clothing.forgotten', data: { item: p.item } }] } : { events: [] }),
        },
    },
    events: {
        ...(forgets ? {
            'clothing.personForgotten': {
                summary: 'What clothing knew about someone who left the story is dropped.', data: z.strictObject({ who: z.string() }),
                reduce: (s: State, d: { who: string }) => { const drop = <T,>(m: Record<string, T>) => Object.fromEntries(Object.entries(m).filter(([k]) => k !== d.who)); return { ...s, bare: drop(s.bare), prefs: drop(s.prefs), tried: drop(s.tried) }; },
                affected: (d: { who: string }) => [d.who],
            },
        } : {}),
        'clothing.styled': {
            summary: 'How a thing is worn: covers and sheer.', data: z.strictObject({ item: z.string(), garment: Garment }),
            reduce: (s, d: { item: string; garment: Garment }) => ({ ...s, garments: { ...s.garments, [d.item]: { ...d.garment } } }), affected: (d: { item: string }) => [d.item],
        },
        'clothing.forgotten': {
            summary: 'A gone thing\'s clothing details are dropped.', data: z.strictObject({ item: z.string() }),
            reduce: (s, d: { item: string }) => { const garments = { ...s.garments }; delete garments[d.item]; return { ...s, garments }; },
        },
        'clothing.marked': {
            summary: 'Someone is known to be naked since a minute (null: no clock), or is no longer (false).', data: z.strictObject({ who: z.string(), bare: z.union([z.number().int(), z.null(), z.literal(false)]) }),
            reduce: (s, d: { who: string; bare: number | null | false }) => { const bare = { ...s.bare }; if (d.bare === false) delete bare[d.who]; else bare[d.who] = d.bare; return { ...s, bare }; },
            affected: (d: { who: string }) => [d.who],
        },
        'clothing.preferred': {
            summary: 'What someone chooses to wear at home (null: no choice).', data: z.strictObject({ who: z.string(), pref: Pref.nullable() }),
            reduce: (s, d: { who: string; pref: z.infer<typeof Pref> | null }) => { const prefs = { ...s.prefs }; if (d.pref) prefs[d.who] = d.pref; else delete prefs[d.who]; return { ...s, prefs }; },
        },
        'clothing.configured': { summary: 'Outfit picking is on or off, automatic or not.', data: z.strictObject({ on: z.boolean(), auto: z.boolean() }), reduce: (s, d: { on: boolean; auto: boolean }) => ({ ...s, config: { ...d } }) },
        'clothing.tried': { summary: 'When the outfit writer last asked about someone.', data: z.strictObject({ who: z.string(), at: z.number().int().nullable() }), reduce: (s, d: { who: string; at: number | null }) => ({ ...s, tried: { ...s.tried, [d.who]: d.at } }) },
    },
    selectors: {
        garment: (s, item: string) => s.garments[item] ?? null,
        coverage: (s, it: Thing) => coverage(s.garments[it.id], it),
        zonesOf: (s, it: Thing) => coverage(s.garments[it.id], it).zones,
        exposure: (s, who: string, worn: Thing[], at: number | null) => exposure(s, who, worn, at),
        bare: (s, who: string) => Object.hasOwn(s.bare, who),
        pref: (s, who: string) => s.prefs[who] ?? null,
        config: s => s.config,
        tried: s => s.tried,
    },
    hooks: [
        {
            on: 'item.moved',
            summary: 'Putting something on: no longer known to be naked; a model\'s putting on takes off what it replaces and sends back picks it covers. Taking the last covering thing off (not to another room): known to be naked.',
            react: (c, d: { item: string; from: Holder; to: Holder; story?: true }): Operation[] => {
                const out: Operation[] = [];
                const g = (id: string) => c.read.select<Garment | null>('clothing', 'garment', id) ?? undefined;
                if (d.to?.kind === 'worn') {
                    const who = d.to.id;
                    if (c.read.select<boolean>('clothing', 'bare', who)) out.push(op('clothing.mark', { who, bare: false }));
                    if (d.story) {
                        const it = thing(c, d.item)!, layer = layerOf(it), zones = new Set(coverage(g(it.id), it).zones);
                        for (const o of wornBy(c, who)) {
                            if (o.id === it.id) continue;
                            const l = layerOf(o);
                            const clash = layer && (l === layer || (l === 'towel' && !['shoes', 'socks', 'robe'].includes(layer)));
                            if (clash) out.push(o.tentative ? unpick(o) : op('item.move', { item: o.id, to: toPlace(placeOf(c, who)) }));
                            else if (o.tentative && coverage(g(o.id), o).zones.some(z => zones.has(z))) out.push(unpick(o));
                        }
                    }
                }
                if (d.from?.kind === 'worn' && !(d.to?.kind === 'worn' && d.to.id === d.from.id)) out.push(...noteBare(c, d.from.id, d.to));
                return out;
            },
        },
        {
            on: 'item.created',
            summary: 'Something created on someone: no longer known to be naked.',
            react: (c, d: { holder: Holder }): Operation[] => (d.holder?.kind === 'worn' && c.read.select<boolean>('clothing', 'bare', d.holder.id) ? [op('clothing.mark', { who: d.holder.id, bare: false })] : []),
        },
        {
            on: 'item.removed',
            summary: 'A worn thing that leaves the story may leave its wearer naked; its clothing details go with it.',
            react: (c, d: { id: string; from: Holder }): Operation[] => [
                ...(d.from?.kind === 'worn' ? noteBare(c, d.from.id, null) : []),
                ...(c.read.select('clothing', 'garment', d.id) ? [op('clothing.forget', { item: d.id })] : []),
            ],
        },
    ],
    invariants: (s, read) => [
        ...Object.keys(s.garments).filter(i => !read.select('item', 'exists', i)).map(i => `clothing details for unknown item ${i}`),
        ...[...Object.keys(s.bare), ...Object.keys(s.prefs), ...Object.keys(s.tried)].filter(a => !read.select('actor', 'exists', a)).map(a => `clothing record for unknown actor ${a}`),
    ],
    modelView: s => ({ garments: { ...s.garments }, bare: Object.keys(s.bare).sort() }), modelFields: ['garments', 'bare'],
    examples: (() => {
        const robin = [op('actor.create', { name: 'Robin' }), op('place.create', { name: 'Bathroom' }, 2), op('place.move', { actor: 'Robin', to: 'Bathroom' })];
        const dressed = [...robin, op('item.create', { name: 'robe', holder: { kind: 'worn', ref: 'Robin' }, owner: 'Robin' }, 2), op('item.create', { name: 'earrings', holder: { kind: 'worn', ref: 'Robin' } }, 2)];
        return [
            { name: 'the robe falls open', setup: dressed, ops: [op('clothing.wear', { item: 'robe', open: true })], expect: 'ok' as const },
            { name: 'not a part of the body', setup: dressed, ops: [op('clothing.wear', { item: 'robe', covers: ['tail'] })], expect: 'invalid' as const },
            { name: 'into the shower: everything but the earrings', setup: dressed, ops: [op('clothing.strip', { who: 'Robin', keep: ['earrings'] })], expect: 'ok' as const },
            { name: 'Robin wears lingerie at home', setup: robin, ops: [op('clothing.prefer', { who: 'Robin', home: 'lingerie' })], expect: 'ok' as const },
            { name: 'a model cannot choose what someone wears at home', role: 'model' as const, setup: robin, ops: [op('clothing.prefer', { who: 'Robin', home: 'lingerie' })], expect: 'forbidden' as const },
            { name: 'switch outfit picking on', ops: [op('clothing.config', { on: true })], expect: 'ok' as const },
            { name: 'an outfit for Robin: a made-up shirt and jeans', setup: robin, ops: [op('clothing.pick', { who: 'Robin', wear: [{ name: 'Grey shirt' }, { name: 'Jeans' }] })], expect: 'ok' as const },
            { name: 'not over what Robin has on, unless replacing it', setup: dressed, ops: [op('clothing.pick', { who: 'Robin', wear: [{ name: 'Grey shirt' }] })], expect: 'refused' as const },
            { name: 'nothing usable for Robin this time', setup: robin, ops: [op('clothing.tried', { who: 'Robin' })], expect: 'ok' as const },
            { name: 'the story shows the shirt', setup: [...robin, op('clothing.pick', { who: 'Robin', wear: [{ name: 'Grey shirt' }] })], ops: [op('clothing.shown', { item: 'Grey shirt' })], expect: 'ok' as const },
            { name: 'Robin is known to be naked', role: 'system' as const, setup: robin, ops: [op('clothing.mark', { who: 'Robin', bare: true })], expect: 'ok' as const },
            { name: 'only touch bares a zone', ops: [op('clothing.bare', { who: 'x', zone: 'hips' })], expect: 'forbidden' },
        { name: 'only the engine forgets clothing details', setup: dressed, ops: [op('clothing.forget', { item: 'robe' })], expect: 'forbidden' as const },
        ...(forgets ? [{ name: 'only the engine forgets a person', setup: robin, ops: [op('clothing.forgetPerson', { who: 'x1' })], expect: 'forbidden' as const }] : []),
        ];
    })(),
    ...(forgets ? { migration: { summary: 'Up from 1.0.0: the same records; clothing.forgetPerson is new. Down: the same records.', up: (prev: unknown) => structuredClone(prev), down: (cur: unknown) => structuredClone(cur) } } : {}),
    };
}

export const clothing = clothingModule('1.0.0');
export const clothing110 = clothingModule('1.1.0');

/** The last covering thing came off someone (not put away in another room): they are known to be naked. */
function noteBare(c: { read: Ctx['read'] }, who: string, to: Holder): Operation[] {
    const at = placeOf(c, who);
    if (to?.kind === 'place' && at && to.id !== at && !c.read.select<boolean>('place', 'within', to.id, at)) return [];
    const g = (id: string) => c.read.select<Garment | null>('clothing', 'garment', id) ?? undefined;
    if (wornBy(c, who).some(i => coverage(g(i.id), i).zones.length)) return [];
    return [op('clothing.mark', { who, bare: true })];
}
/** Where someone's clothes are kept: the place holding most of the garments they own, else where they are. */
function closetPlace(c: Ctx, who: string): string | null {
    const n = new Map<string, number>();
    for (const i of c.read.select<Thing[]>('item', 'all')) {
        if (i.owner === who && i.holder?.kind === 'place' && (/garment|cloth|accessor|jewel|shoe|underwear|lingerie|sleepwear|swim/i.test(i.sort) || coverage(c.state.garments[i.id], i).zones.length)) n.set(i.holder.id, (n.get(i.holder.id) ?? 0) + 1);
    }
    return [...n].sort((a, b) => b[1] - a[1])[0]?.[0] ?? placeOf(c, who);
}
