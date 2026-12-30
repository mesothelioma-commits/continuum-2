// An account's cards, personas and presets, and taking one into a story (P10.2-6, gap U11, UX02-12, UX02-15). A record is
// versioned: saving writes the next version, never over an old one. Taking a card into a story writes its parts as
// ordinary facts of the story, on this branch, in one change that can be undone; from then on they are the story's own,
// and only a fingerprint of each says what the card wrote (module `cast`). A later version of the card changes nothing by itself.
// What the story has made of someone is not shown here, unless it is the player's own character or the card's own words.
import { canonical, type Context, type Operation, type State } from '@cn2/core';
import { CARD_PARTS, CATALOG, castMark, memberView, type CardPart, type CastUsed } from '@cn2/modules';
import type { CardBody, CardPartView, CardPreview, CastView, ChangeItem, LibraryItem, LibraryKind, LibraryList, LibraryVersions, PersonaBody, SaveItem, UseCard } from '@cn2/contracts';
import { bind, commitChange, headOf, planAtHead, refusedBy, staleOf, type ChangeResult, type Publish } from './change.ts';
import type { LibraryRecord, Ports } from './ports.ts';
import { know } from './things.ts';

const MOST = 500;
const shown = ({ accountId: _a, ...x }: LibraryRecord): LibraryItem => x;
const mine = (ctx: Context, p: Ports, id: string) => { const x = p.library.get(id); return x?.accountId === ctx.accountId ? x : null; };

export const readLibrary = (ctx: Context, p: Ports): LibraryList => ({ items: p.library.list(ctx.accountId).map(shown) });
export const readVersions = (ctx: Context, p: Ports, id: string): LibraryVersions | null => (mine(ctx, p, id) ? { versions: p.library.versions(id) } : null);
export type ItemResult = { kind: 'not-found' } | { kind: 'refused'; reason: string } | { kind: 'changed'; item: LibraryItem } | { kind: 'ok'; item: LibraryItem };
/** The next version. The same words again make none, so asking twice is safe. */
export function saveItem(ctx: Context, p: Ports, id: string, x: SaveItem): ItemResult {
    const was = p.library.get(id);
    if (was ? was.accountId !== ctx.accountId || was.kind !== x.kind : x.base !== 0) return { kind: 'not-found' };
    if (was && canonical(was.body) === canonical(x.body)) return { kind: 'ok', item: shown(was) };
    if (was && was.version !== x.base) return { kind: 'changed', item: shown(was) };
    if (!was && p.library.list(ctx.accountId).length >= MOST) return { kind: 'refused', reason: `The library holds ${MOST}. Delete one first.` };
    if (!p.library.save({ id, accountId: ctx.accountId, kind: x.kind, body: x.body, now: ctx.now.toISOString() }, x.base)) return { kind: 'refused', reason: 'It could not be kept. Try again.' };
    return { kind: 'ok', item: shown(p.library.get(id)!) };
}
export function changeItem(ctx: Context, p: Ports, id: string, x: ChangeItem): ItemResult {
    const was = mine(ctx, p, id);
    if (!was) return { kind: 'not-found' };
    if (x.standard && was.kind !== 'preset') return { kind: 'refused', reason: 'Only a preset can be what new stories start with.' };
    if (x.standard && (x.archived ?? was.archived)) return { kind: 'refused', reason: 'It is put away. Bring it back first.' };
    p.library.change(id, x);
    return { kind: 'ok', item: shown(p.library.get(id)!) };
}
/** With all its versions. Stories that used it keep what they took. */
export function deleteItem(ctx: Context, p: Ports, id: string): boolean {
    if (!mine(ctx, p, id)) return false;
    p.library.delete(id);
    return true;
}

// ---- into a story -------------------------------------------------------------------------------------------------
type Card = PersonaBody & Partial<CardBody>;
const PERSONA: readonly CardPart[] = ['name', 'age', 'gender', 'pronouns', 'looks', 'about'];
const HOME: Record<CardPart, string> = { name: 'actor', age: 'profile', gender: 'profile', pronouns: 'profile', looks: 'person', about: 'person', manner: 'voice', phrases: 'voice', never: 'voice', examples: 'voice', traits: 'profile', values: 'profile', belief: 'profile' };
const flat = (v: unknown): string => (Array.isArray(v) ? v.map(x => String(x).trim()).join('\n') : v === null || v === undefined ? '' : String(v).replace(/[ \t\r\n]+/g, ' ').trim());
/** What a card says, part by part; an empty part is not there. */
const saysOf = (kind: LibraryKind, b: Card): Map<CardPart, string> => new Map(CARD_PARTS.filter(k => kind === 'card' || PERSONA.includes(k)).map(k => [k, flat(b[k])] as const).filter(([, t]) => t));

type Any = Record<string, any>;
/** The same parts as the story has them. */
function hasOf(state: State, who: string): Map<CardPart, string> {
    const w = state.world as Any, d = w['person']?.people[who], q = w['profile']?.persons[who], v = w['voice']?.voices[who], core = w['profile']?.personas[who]?.core;
    const all: Record<CardPart, unknown> = {
        name: w['actor']?.actors[who]?.name, age: q?.age, gender: q?.gender, pronouns: q?.pronouns, looks: d?.description, about: d?.profile,
        manner: v?.manner, phrases: v?.phrases, never: v?.never, examples: v?.examples, traits: core?.traits, values: core?.values, belief: core?.belief,
    };
    return new Map(CARD_PARTS.map(k => [k, flat(all[k])] as const).filter(([, t]) => t));
}
const usedOf = (state: State): Record<string, CastUsed> => (state.world['cast'] as { used: Record<string, CastUsed> } | undefined)?.used ?? {};
const op = (kind: string, payload: object): Operation => ({ kind, schema: CATALOG.modules.filter(m => m.commands[kind]).at(-1)!.commands[kind]!.schema, payload });

/** The operations that write these parts of a card for someone, and say where they came from. */
function writing(state: State | null, who: string, x: { id: string; version: number; kind: 'card' | 'persona'; body: Card }, parts: ReadonlySet<CardPart>, known: { id: string } | null): Operation[] {
    const b = x.body, out: Operation[] = [], has = (k: CardPart) => parts.has(k), pick = (...ks: CardPart[]) => Object.fromEntries(ks.filter(has).map(k => [k, b[k]]));
    if (has('looks')) out.push(op('person.set', { who, description: b.looks }));
    if (has('about')) out.push(op('person.profile', { who, text: b.about }));
    if (has('age') || has('gender') || has('pronouns')) out.push(op('profile.person', { who, by: 'you', ...pick('age', 'gender', 'pronouns') }));
    if (has('manner') || has('phrases') || has('never') || has('examples')) out.push(op('voice.set', { who, ...pick('manner', 'phrases', 'never', 'examples') }));
    if (has('traits') || has('values') || has('belief')) {
        // A personality is written whole: what the card does not speak of stays as it was.
        const was = known && (state?.world as Any | undefined)?.['profile']?.personas[known.id];
        out.push(op('profile.persona', { who, ...(was ? { contradictions: was.contradictions, situations: was.situations, history: was.history, growth: was.growth, ...(was.new ? { new: was.new } : {}) } : {}), core: { ...was?.core, ...pick('traits', 'values', 'belief') } }));
    }
    if (known && has('name')) out.push(op('actor.rename', { actor: who, name: b.name }));
    const says = saysOf(x.kind, b);
    out.push(op('cast.use', { who: known ? who : b.name, card: x.id, version: x.version, title: b.title, kind: x.kind, wrote: Object.fromEntries([...parts].map(k => [k, castMark(says.get(k)!)])) }));
    return out;
}
/** Someone new in a new story, written from a persona. Null: this account has no such persona. */
export function personaStart(ctx: Context, p: Ports, want: { id: string; version: number }, called: string | undefined): { name: string; ops: Operation[] } | null {
    const x = mine(ctx, p, want.id), found = x?.kind === 'persona' ? p.library.body(want.id, want.version) as PersonaBody | null : null;
    if (!found) return null;
    const body = { ...found, name: called ?? found.name }, parts = new Set(saysOf('persona', body).keys());
    if (called && called !== found.name) parts.delete('name');
    return { name: body.name, ops: writing(null, body.name, { id: want.id, version: want.version, kind: 'persona', body }, parts, null) };
}

const installed = (state: State) => new Set(state.bundle.map(m => m.id));
const NOT_OWNER = 'Only the story\'s owner can do that.', NO_MODULE = 'This story does not keep where someone came from. Add “cast” under Modules.';
/** For the owner only: it is about people as they were written, not as the character knows them. Null to anyone else. */
export function readCast(ctx: Context, p: Ports, storyId: string): CastView | null {
    if (p.stories.role(storyId, ctx.accountId) !== 'owner') return null;
    const b = p.history.currentBranch(storyId), k = know(p, b.id, 'owner'), have = installed(k.state), { scene } = memberView(k.state, true), names = (k.state.world['actor'] as { actors: Record<string, { name: string }> } | undefined)?.actors ?? {};
    const you = k.you ? { id: k.you.id, name: k.you.name } : null, own = you && hasOf(k.state, you.id);
    return {
        head: headOf(b), you, place: scene?.place?.name ?? null,
        own: own && you ? { title: you.name, note: '', name: you.name.slice(0, 80), age: Number(own.get('age')) || null, gender: (own.get('gender') ?? null) as PersonaBody['gender'], pronouns: own.get('pronouns') ?? '', looks: (own.get('looks') ?? '').slice(0, 2000), about: (own.get('about') ?? '').slice(0, 4000) } : null,
        people: people(k),
        used: Object.entries(usedOf(k.state)).filter(([who]) => names[who]).map(([who, u]) => {
            const now = hasOf(k.state, who), x = mine(ctx, p, u.card);
            return { who: { id: who, name: names[who]!.name }, card: u.card, version: u.version, title: u.title, kind: u.kind, newest: x?.version ?? null, at: u.at, since: CARD_PARTS.filter(c => u.wrote[c] && u.wrote[c] !== castMark(now.get(c) ?? '')) };
        }),
        missing: [...new Set(['cast', ...Object.values(HOME)])].filter(m => !have.has(m)),
    };
}
const people = (k: ReturnType<typeof know>) => [...new Map((k.ties()?.people ?? []).flatMap(x => (x.id && x.id !== k.you?.id ? [[x.id, { id: x.id, name: x.name }] as const] : []))).values()];

type Asked = { card: string; version: number; who: string | null };
type Meant = { x: { id: string; version: number; kind: 'card' | 'persona'; body: Card }; who: { id: string } | null; parts: CardPartView[]; state: State } | { refused: string };
function meant(ctx: Context, p: Ports, branchId: string, c: Asked): Meant {
    const rec = mine(ctx, p, c.card), body = rec && rec.kind !== 'preset' ? p.library.body(c.card, c.version) as Card | null : null;
    if (!rec || rec.kind === 'preset' || !body) return { refused: 'That version is not in your library.' };
    const k = know(p, branchId, 'owner'), have = installed(k.state), used = usedOf(k.state);
    if (!have.has('cast')) return { refused: NO_MODULE };
    if (rec.kind === 'persona' && (!k.you || c.who !== k.you.id)) return { refused: k.you ? `A persona is for ${k.you.name}, whom you play.` : 'The story has not said who you play.' };
    if (rec.kind === 'card' && c.who === k.you?.id && c.who !== null) return { refused: 'That is whom you play. Use a persona.' };
    // Only someone the character knows of, or whom a card made: anyone else is not given away.
    if (c.who !== null && c.who !== k.you?.id && !used[c.who] && !people(k).some(x => x.id === c.who)) return { refused: 'They are not in the story any more.' };
    const now = c.who === null ? new Map<CardPart, string>() : hasOf(k.state, c.who), from = c.who !== null && used[c.who]?.card === c.card ? used[c.who]!.wrote : {}, own = c.who === k.you?.id;
    const parts = [...saysOf(rec.kind, body)].map(([part, to]): CardPartView => {
        const is = now.get(part) ?? '', how = !is ? 'new' : is === to ? 'same' : from[part] === castMark(is) ? 'card' : 'story';
        return { part, to: Array.isArray(body[part]) ? to : String(body[part]), now: is && (own || part === 'name' || how === 'card' || how === 'same') ? is : null, how, can: have.has(HOME[part]) };
    });
    return { x: { id: c.card, version: c.version, kind: rec.kind, body }, who: c.who === null ? null : { id: c.who }, parts, state: k.state };
}

export type CardPreviewResult = { kind: 'not-found' } | { kind: 'refused'; reason: string } | { kind: 'stale'; head: number; branchId: string } | { kind: 'ok'; preview: CardPreview };
/** What taking it would write, part by part, against what the story has. Nothing is written. */
export function previewCard(ctx: Context, p: Ports, storyId: string, c: Asked & { expectedHead: string }): CardPreviewResult {
    const role = p.stories.role(storyId, ctx.accountId);
    if (role !== 'owner') return role ? { kind: 'refused', reason: NOT_OWNER } : { kind: 'not-found' };
    const { current: b, fresh } = bind(p, storyId, c.expectedHead);
    if (!fresh) return staleOf(b);
    const m = meant(ctx, p, b.id, c);
    return 'refused' in m ? { kind: 'refused', reason: m.refused } : { kind: 'ok', preview: { head: headOf(b), name: m.x.body.name, parts: m.parts } };
}
export function useCard(ctx: Context, p: Ports, storyId: string, c: UseCard, publish: Publish): ChangeResult {
    const { commandId, expectedHead, ...digestOf } = c;
    return commitChange(ctx, p, storyId, {
        commandId, expectedHead, digestOf,
        build: (role, b) => {
            if (role !== 'owner') return { refused: NOT_OWNER };
            const m = meant(ctx, p, b.id, c);
            if ('refused' in m) return m;
            const asked = new Set<CardPart>(c.parts as CardPart[]), wrong = m.parts.find(x => asked.has(x.part as CardPart) && !x.can);
            if (wrong) return { refused: `This story has no place for that. Add “${HOME[wrong.part as CardPart]}” under Modules.` };
            const parts = new Set(m.parts.filter(x => asked.has(x.part as CardPart)).map(x => x.part as CardPart)), name = m.x.body.name, ops: Operation[] = [];
            if (!m.who) {
                const all = Object.values((m.state.world['actor'] as { actors: Record<string, { name: string }> }).actors);
                if (all.some(a => a.name.toLowerCase() === name.toLowerCase())) return { refused: `Someone in this story is called ${name} already. Give the card another name, or take it for them.` };
                parts.add('name'); ops.push(op('actor.create', { name }));
                const { scene } = memberView(m.state, true);
                if (c.here && scene?.place) ops.push(op('place.move', { actor: name, to: scene.place.id }));
            }
            if (!parts.size) return { refused: 'Choose what to take from it.' };
            const r = planAtHead(p, b.id, [...ops, ...writing(m.state, m.who?.id ?? name, m.x, parts, m.who)], role);
            return r.ok ? { body: { type: 'module', ops: [...r.ops], events: [...r.events] } } : refusedBy(r.errors);
        },
    }, publish);
}

export function campaignCard(body: CardBody, ref:{id:string;version:number}, player:boolean) {
    const kind=player?'persona':'card';
    const ops=writing(null,body.name,{...ref,kind,body},new Set(saysOf(kind,body).keys()),null);
    if(!player) return ops;
    const voice=new Set([...saysOf('card',body).keys()].filter(k=>!saysOf('persona',body).has(k)));
    return [...ops,...writing(null,body.name,{...ref,kind:'card',body},voice,null).filter(o=>o.kind!=='cast.use')];
}
