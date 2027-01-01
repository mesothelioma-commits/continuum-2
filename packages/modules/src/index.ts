// The module catalog: every module version this build can run (P05). A version, once released, never changes its
// behaviour: histories recorded with it are replayed with it, and the generated fixtures (fixtures/modules) catch
// any drift. A change of behaviour is a new version with a migration.
import { defineCatalog, runtime, type Bundle, type LegacyWorldOp, type ModuleEvent, type Operation, type State } from '@cn2/core';
import { actor, actor110 } from './actor.ts';
import { person } from './person.ts';
import { rules, rules110, ruleNotes, ruleClosing, impaired, holds } from './rules.ts';
import { voice } from './voice.ts';
import { CARD_PARTS, cast, castMark, type CardPart, type CastUsed } from './cast.ts';
export { CARD_PARTS, castMark, type CardPart, type CastUsed };
import { skill } from './skill.ts';
import { habit } from './habit.ts';
import { notes } from './notes.ts';
import { game } from './game.ts';
import { resident, resident110 } from './resident.ts';
import { trait } from './trait.ts';
import { goal, goal110, goal120 } from './goal.ts';
import { journalOf, livedOf, type JournalKnown, type Lived } from './journal.ts';
import { profile, profile110 } from './profile.ts';
import { story } from './story.ts';
import { city, city110, city120 } from './city.ts';
import { clock } from './clock.ts';
import { item } from './item.ts';
import { item200, item210 } from './item200.ts';
import { place100, place110 } from './place.ts';
import { place120, place121, place130, place131 } from './place120.ts';
import { posture, posture110 } from './posture.ts';
import { scene } from './scene.ts';
import { clothing, clothing110 } from './clothing.ts';
import { money, money110 } from './money.ts';
import { work, work110 } from './work.ts';
import { prices } from './prices.ts';
import { continuity } from './continuity.ts';
export { available, continuity, type ContinuityState } from './continuity.ts';
import { order, order110 } from './order.ts';
import { business, business110 } from './business.ts';
import { gear, gear110 } from './gear.ts';
import { travel, travel110, travel120 } from './travel.ts';
export { ON_THE_WAY, routeOptions, type Line as TravelLine, type RouteOption, type Way } from './travel.ts';
import { floorplan } from './floorplan.ts';
import { hours, hours110 } from './hours.ts';
import { queue } from './queue.ts';
import { tier } from './tier.ts';
import { encounter } from './encounter.ts';
import { media } from './media/index.ts';
import { media110 as newerMedia } from './media/v110.ts';
import { clock200 } from './clock200.ts';
import { schedule } from './schedule.ts';
import { calendar } from './calendar.ts';
import { timer } from './timer.ts';
import { awaiting, awaiting110 } from './awaiting.ts';
import { environment } from './environment.ts';
import { knowledge, knowledge110 } from './knowledge.ts';
import { memory, memory110 } from './memory.ts';
import { senses } from './senses.ts';
import { privacy } from './privacy.ts';
import { relation } from './relation.ts';
import { text, text110 } from './text.ts';
import { phone } from './phone.ts';
import { meter, meter110 } from './meter.ts';
import { mark } from './mark.ts';
import { cycle } from './cycle.ts';
import { fluid, expectedMl, markWet } from './fluid.ts';
import { physique } from './physique.ts';
import { touch } from './touch.ts';
import { bed } from './bed.ts';
import { substance } from './substance.ts';
import { love } from './love.ts';
import { consent, consent110 } from './consent.ts';
import { willingness } from './willing.ts';
import { op } from './shared.ts';
import { characterView, eyesOf, type SceneView, type WorldEntity, type WorldView } from './pov.ts';
import { inventory, knownPerson, knownThing, readTrail, since, spotsFor, thingHistory, type Change, type Entry, type HeldThing, type PersonKnown, type Source, type Spot, type ThingKnown } from './known.ts';
import { tiesOf, type TiesKnown } from './ties.ts';
import { acquaintances, phoneNews, phoneOf, type PhoneKnown } from './contacts.ts';
import { appsOf, bankOf, pagesNews, pagesOf, type BankKnown, type PagesKnown } from './pages.ts';
import { mapOf, routesOf, type MapKnown, type RoutesKnown } from './map.ts';
import { worldOf, type WorldKnown } from './world.ts';
import { askOf } from './prompt.ts';

export { cast, phone, awaiting110, text110, queue, tier, resident110, city110, city120, hours110, resident, trait, goal, goal110, goal120, profile, profile110, story, city, voice, skill, habit, notes, game, rules, rules110, consent110, ruleNotes, ruleClosing, impaired, holds, actor, actor110, person, place121, place131, clothing110, meter110, order110, clock, clock200, item, item200, place100, place110, place120, place130, posture, scene, clothing, schedule, calendar, timer, awaiting, environment, knowledge, memory, privacy, relation, love, consent, willingness, text, meter, mark, cycle, fluid, expectedMl, markWet, physique, touch, bed, substance, money, work, work110, prices, order, business, gear, gear110, travel, travel110, travel120, floorplan, hours, encounter, media, money110, business110, item210, posture110, knowledge110, memory110, senses, op };
export * as when from './when.ts';
export { DETAIL as TIER_DETAIL, GRACE as TIER_GRACE, TIERS, type Tier } from './tier.ts';
export { DOMAINS as QUEUE_DOMAINS, RUN_MAX as QUEUE_RUN_MAX } from './queue.ts';
export * as space from './space.ts';
export { autopilotPlan, autopilotScene, billsDue, crewNote, leastPlan, reportText, running as pagesRun, type Choice, type QueueItem } from './media/plan.ts';
export { characterView } from './pov.ts';
export type { ScenePerson, SceneView, WorldEntity, WorldView } from './pov.ts';
export { partyRef, type Called, type Contact, type PhoneKnown, type Texted } from './contacts.ts';
export { MOMENTS } from './known.ts';
export type { MapKnown, PlaceKnown, RouteKnown, RoutesKnown, TripKnown } from './map.ts';
export type { DateKnown, LineKnown, MatterKnown, SaidAs, ShutKnown, VersionKnown, WorldKnown } from './world.ts';
export type { Coming, GoalKnown, JournalKnown, Lived, ThreadKnown } from './journal.ts';
export type { Change, Entry, HeldThing, PersonFact, PersonKnown, Source, ThingAct, ThingKnown } from './known.ts';
export { askOf, clockText, dateText, piercingSight, promptSections, sceneFrame, spanText, type Audience, type PromptLine, type PromptOptions, type PromptSection, type SceneFrame } from './prompt.ts';
export { renderOperationsDoc, renderFixtures, runExample, exampleBundle, FixtureFile } from './reference.ts';

/** What every history ran before modules could be chosen, and what new stories start with. */
export const BASE_BUNDLE: Bundle = Object.freeze([
    { id: 'actor', version: '1.0.0' }, { id: 'clock', version: '1.0.0' }, { id: 'item', version: '1.0.0' }, { id: 'place', version: '1.0.0' },
].map(e => Object.freeze(e)));

/** Schema-4 world operations, read as the module events they meant (docs/ENGINE-CONTRACTS.md: legacy adapters stay separate). */
export function legacyEvents(ops: readonly LegacyWorldOp[]): ModuleEvent[] {
    return ops.map((o): ModuleEvent => {
        switch (o.op) {
            case 'entity.create': return o.kind === 'actor'
                ? { type: 'actor.created', data: { id: o.id, name: o.name } }
                : { type: 'item.created', data: { id: o.id, name: o.name, holder: o.holder ? { kind: 'actor', id: o.holder } : null, owner: null } };
            case 'item.transfer': return { type: 'item.moved', data: { item: o.item, to: o.to === null ? null : { kind: 'actor', id: o.to } } };
            case 'clock.advance': return { type: 'clock.advanced', data: { minutes: o.minutes } };
        }
    });
}

const media110 = newerMedia(media);
import { configurePacks, packModule } from './packs/index.ts';
export { packSettings, trackerNote, active as activePacks, choices as packChoices, technicalEditions, editions, packBundle, defaults as packDefaults, allowed as packAllows, type Choice as PackChoice } from './packs/index.ts';
export const CATALOG = defineCatalog({ configure: configurePacks, modules: [clock, clock200, actor, actor110, person, rules, voice, skill, habit, notes, game, resident, trait, goal, goal110, goal120, profile, profile110, story, city, place100, place110, place120, place121, place130, place131, clothing110, meter110, order110, item, item200, posture, scene, clothing, schedule, calendar, timer, awaiting, environment, knowledge, memory, privacy, relation, love, consent, text, meter, mark, cycle, fluid, physique, touch, bed, substance, money, work, work110, prices, order, business, gear, gear110, travel, travel110, travel120, floorplan, hours, encounter, media, money110, business110, item210, posture110, knowledge110, memory110, senses, consent110, rules110, queue, tier, resident110, hours110, city110, city120, text110, awaiting110, phone, media110, cast, packModule, continuity], base: BASE_BUNDLE, legacy: legacyEvents });

/** The test world (docs/ARCHITECTURE.md, "First slice"): Robin and Sam in the kitchen, a garden next door, Robin holding a mug. */
export const MUG_TEMPLATE: Operation[] = [
    op('actor.create', { name: 'Robin' }), op('actor.create', { name: 'Sam' }),
    op('place.create', { name: 'Kitchen' }), op('place.create', { name: 'Garden' }),
    op('place.move', { actor: 'Robin', to: 'Kitchen' }), op('place.move', { actor: 'Sam', to: 'Kitchen' }),
    op('item.create', { name: 'mug', holder: { kind: 'actor', ref: 'Robin' }, owner: 'Robin' }),
];

/** Everyone, everything and everywhere, whoever may know of it: for the engine and the story's owner, never for a page as it is (memberView below). */
export function worldView(state: State): WorldView {
    const rt = runtime(CATALOG, state.bundle);
    const sel = <T>(m: string, s: string, ...a: unknown[]): T | null => {
        const x = rt.active.get(m);
        return x ? x.def.selectors[s]!(state.world[m], ...a) as T : null;
    };
    const placeOf = (id: string) => sel<string | null>('place', 'placeOf', id) ?? null;
    const actors = (sel<Array<{ id: string; name: string }>>('actor', 'all') ?? []).map((a): WorldEntity => ({ id: a.id, kind: 'actor', name: a.name, holder: null, place: placeOf(a.id) }));
    const items = (sel<Array<{ id: string; name: string; holder: { id: string } | null }>>('item', 'all') ?? []).map((i): WorldEntity => ({ id: i.id, kind: 'item', name: i.name, holder: i.holder?.id ?? null, place: null }));
    const places = (sel<Array<{ id: string; name: string; kind?: string }>>('place', 'all') ?? []).map(p => ({ id: p.id, name: p.name, ...(p.kind ? { kind: p.kind } : {}) }));
    return { minute: sel<number>('clock', 'now'), entities: [...actors, ...items], places };
}

/**
 * What a member may be shown: what the player's character may know (pov.ts). A story that has not said who the
 * character is has nobody to ask: its owner sees all of it, and other members only the time.
 */
export function memberView(state: State, owner: boolean): { world: WorldView; scene: SceneView | null } {
    const r = askOf(CATALOG, state.bundle, state.world), you = r.has('scene') ? r.select<string | null>('scene', 'player') : null;
    if (you) { const e = eyesOf(r, state.bundle, you), v = characterView(r, state.bundle, you, e); return { ...v, scene: { ...v.scene, phone: phoneNews(e), waiting: pagesNews(e) } }; }
    const world = worldView(state);
    return { world: owner ? world : { minute: world.minute, entities: [], places: [] }, scene: null };
}
/** What a member may know beyond the glance memberView gives, from the state and the branch's history (known.ts). */
export function knowing(state: State, owner: boolean, entries: Iterable<Entry>) {
    const r = askOf(CATALOG, state.bundle, state.world), you = r.has('scene') ? r.select<string | null>('scene', 'player') : null;
    const eyes = you ? eyesOf(r, state.bundle, you) : null, v = eyes ? characterView(r, state.bundle, you!, eyes) : memberView(state, owner);
    const trail = readTrail(r, state.bundle, you, entries), hand = eyes && { e: eyes, trail };
    return {
        you: v.scene?.you ?? null,
        scene: v.scene,
        /** Ids to ask about; most of them will answer null. */
        items: r.has('item') ? r.select<Array<{ id: string }>>('item', 'all').map(i => i.id) : [],
        people: r.has('actor') ? r.select<Array<{ id: string }>>('actor', 'all').map(a => a.id) : [],
        /** Where a thing can be said to be: with someone they know, in a place they know of, in something they see. */
        spots: (id: string): Spot[] => spotsFor(r, v, hand, id, hand ? [...acquaintances(hand).values()] : [], hand && since(state.bundle, 'place', 1, 2) ? mapOf(hand).places : []),
        /** The story's date and time, when it has said one. */
        at: v.scene?.at ?? null,
        /** One thing; null when they cannot know of it. */
        thing: (id: string): (ThingKnown & { source: Source | null; history: Change[] }) | null => {
            const t = knownThing(r, v, hand, id);
            // Out of sight, what last happened to it is not theirs to know: only what they did or saw is.
            return t && { ...t, source: t.away ? trail.moves(id)[0]?.source ?? null : trail.source(`thing:${id}`), history: hand ? thingHistory(hand, id) : [] };
        },
        things: (): HeldThing[] => (hand ? inventory(v, hand) : []),
        person: (id: string): PersonKnown | null => (hand ? knownPerson(hand, v, id, acquaintances(hand).get(id)?.name ?? null) : null),
        /** What they have with the people they know; null when nobody is played. */
        ties: (): TiesKnown | null => (hand ? tiesOf(hand, inventory(v, hand), id => knownThing(r, v, hand, id)?.lent ?? null) : null),
        /** Their phone; null when the story has none. */
        phone: (): PhoneKnown | null => (hand ? phoneOf(hand) : null),
        /** What else is on it: the pages they run, and their money. */
        apps: () => (hand ? appsOf(hand) : { pages: [], bank: false }),
        pages: (): PagesKnown | null => (hand ? pagesOf(hand) : null),
        bank: (): BankKnown | null => (hand ? bankOf(hand) : null),
        /** What is coming, their goals, and threads the story named. */
        journal: (): JournalKnown | null => { if (!hand) return null; const things = inventory(v, hand); return journalOf(hand, { ties: tiesOf(hand, things, id => knownThing(r, v, hand, id)?.lent ?? null), pages: pagesOf(hand), bank: bankOf(hand), things }); },
        /** What goes on in public, and what of it touches what they planned. */
        around: (coming: Parameters<typeof worldOf>[1]): WorldKnown | null => (hand ? worldOf(hand, coming) : null),
        /** The places they know of, and the trip they are on. */
        map: (): MapKnown | null => (hand && since(state.bundle, 'place', 1, 2) ? mapOf(hand) : null),
        /** The ways to one of them; null when they do not know of it. */
        routes: (to: string, others: readonly string[]): RoutesKnown | null => (hand && since(state.bundle, 'place', 1, 2) ? routesOf(hand, to, others) : null),
        /** What they lived through and have in mind, oldest first. */
        lived: (): Lived[] => (hand ? livedOf(hand) : []),
    };
}
export { conflicts as goalConflicts, options as goalOptions } from './planning.ts';
export { PUBLIC_KINDS, publicParts, serviceListings, type Ask, type PublicPart } from './public.ts';
export { addMinutes, diffMinutes, stamp as timeOf } from './when.ts';
