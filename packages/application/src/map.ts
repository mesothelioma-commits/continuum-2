// The map (P10.2-4, UX09.06): the places the player's character has found, the ways to one of them, and going there.
// What is offered is worked out here when it is shown and again at departure, on the story as it then stands: a trip
// leaves only on the terms that were shown. Going on moves the clock to the arrival or to the first thing that needs
// the player, whichever comes first, in one change; what is left of the trip stays in the story for later.
import { plan, type Context, type Operation, type Role } from '@cn2/core';
import { CATALOG, addMinutes, clockText, diffMinutes, type Coming, type RouteKnown, type RoutesKnown } from '@cn2/modules';
import type { MapView, RoutesView } from '@cn2/contracts';
import type { Ports } from './ports.ts';
import { commitChange, headOf, planAtHead, refusedBy, type ChangeResult, type Publish } from './change.ts';
import { know } from './things.ts';

type Know = ReturnType<typeof know>;
const op = (kind: string, payload: object): Operation => ({ kind, schema: 1, payload });
const usd = (c: number) => `$${(c / 100).toFixed(c % 100 ? 2 : 0)}`;
const LONG = 30;

/** What needs the player at a time of its own: what they planned or agreed to, and a message on its way to their phone. */
const mustStop = (c: Coming) => ['plan', 'meeting'].includes(c.kind) && c.state !== 'waiting';
type Msg = { id: string; to: { actor?: string }; at: string; read: boolean };
const textsOf = (k: Know) => (k.phone()?.on ? ((k.state.world['text'] as { texts: Msg[] } | undefined)?.texts ?? []).filter(t => t.to.actor === k.you!.id && !t.read) : []);
/** The first time after now, and before `end`, that something needs them; null when nothing does. */
function firstStop(k: Know, end: string): string | null {
    const now = k.at!, times = [...(k.journal()?.coming ?? []).filter(mustStop).map(c => c.at), ...textsOf(k).map(t => t.at)];
    return times.filter(t => t > now && t < end).sort()[0] ?? null;
}
function because(k: Know): string | null {
    if (!k.at) return null;
    if (k.phone()?.calls.some(c => c.status === 'ringing' && !c.mine)) return 'Your phone is ringing.';
    if (textsOf(k).some(t => t.at <= k.at! && diffMinutes(t.at, k.at!) < 1)) return 'A message came.';
    const due = (k.journal()?.coming ?? []).find(c => mustStop(c) && c.at <= k.at! && diffMinutes(c.at, k.at!) < 1);
    return due ? `It is time for “${due.title}”.` : null;
}

export function readMap(ctx: Context, p: Ports, storyId: string): MapView | null {
    const role = p.stories.role(storyId, ctx.accountId);
    if (!role) return null;
    const b = p.history.currentBranch(storyId), k = know(p, b.id, role), m = k.map();
    return { head: headOf(b), you: k.you, at: k.at, places: m?.places ?? [], streets: m?.streets ?? [], plans: m?.plans ?? [], trip: m?.trip ? { ...m.trip, because: because(k) } : null, canGo: m?.canGo ?? false, company: m?.company ?? [] };
}

/** The player's own character pays; in a story without money nobody does. */
const startOp = (k: Know, r: { to: string; by: string; cents: number }, others: readonly string[]) => op('travel.start', { who: [k.you!.id, ...others], to: r.to, by: r.by, ...(r.cents && k.state.bundle.some(m => m.id === 'money') ? { payFrom: k.you!.id } : {}) });
/** The ways there with everything known now: tried on the engine, and what they would cost the player. */
function waysTo(k: Know, role: Role, to: string, others: readonly string[], newId: () => string): RoutesKnown | null {
    const r = k.routes(to, others);
    if (!r || !k.you) return r;
    const coming = (k.journal()?.coming ?? []).filter(c => ['plan', 'meeting', 'goal'].includes(c.kind) && k.at && c.at > k.at);
    const routes = r.routes.map((o): RouteKnown => {
        const notes = [...(o.cents ? [`It costs ${usd(o.cents)}, paid when you leave.`] : []), ...(o.minutes >= LONG ? [`It takes ${o.minutes} minutes.`] : []), ...(r.staying.length ? [`${r.staying.map(x => x.name).join(' and ')} ${r.staying.length > 1 ? 'stay' : 'stays'} here.`] : []),
            ...coming.filter(c => c.at < o.arrives).map(c => (c.place === r.to.name ? `You would be late for “${c.title}” at ${clockText(c.at)}.` : `“${c.title}” is at ${clockText(c.at)}, before you get there.`)), ...o.notes];
        if (!o.ok) return { ...o, notes };
        const t = plan(CATALOG, k.state.bundle, k.state.world, { ops: [startOp(k, { to, by: o.by, cents: o.cents }, others)], role, actorId: null, newId });
        const e = t.ok ? null : t.errors[0]!;
        // What the engine says of the vehicle is theirs to know; anything else it may refuse for could name what they do not know of.
        return { ...o, ok: t.ok, why: !e ? null : e.field === 'payload.by' || e.field === 'payload.fuel' ? `${e.message.replace(/\.$/, '')}.` : 'That way is not open now.', notes };
    });
    return { ...r, routes: [...routes.filter(x => x.ok), ...routes.filter(x => !x.ok)] };
}
export function readRoutes(ctx: Context, p: Ports, storyId: string, q: { to: string; with: string[] }): RoutesView | null {
    const role = p.stories.role(storyId, ctx.accountId);
    if (!role) return null;
    const b = p.history.currentBranch(storyId), k = know(p, b.id, role), here = new Set(k.map()?.company.map(x => x.id)), r = waysTo(k, role, q.to, q.with.filter(x => here.has(x)), () => p.ids.next());
    return r && { head: headOf(b), at: k.at, ...r };
}

export type MapAct = { op: 'move'; to: string } | { op: 'setOut'; to: string; by: string; with: string[]; minutes: number; cents: number; for: number | null } | { op: 'travelOn'; for: number | null } | { op: 'turnBack' } | { op: 'standStill' };
export const isMapAct = <C extends { op: string }>(c: C): c is Extract<C, { op: MapAct['op'] }> => ['move', 'setOut', 'travelOn', 'turnBack', 'standStill'].includes(c.op);
export function useMap(ctx: Context, p: Ports, storyId: string, c: { commandId: string; expectedHead: string } & MapAct, publish: Publish): ChangeResult {
    const { commandId, expectedHead, ...digestOf } = c;
    return commitChange(ctx, p, storyId, {
        commandId, expectedHead, digestOf,
        build: (role, b) => {
            const k = know(p, b.id, role), m = k.map(), make = (...o: Operation[]) => { const r = planAtHead(p, b.id, o, role); return r.ok ? { body: { type: 'module' as const, ops: [...r.ops], events: [...r.events] } } : refusedBy(r.errors); };
            if (!m || !k.you) return { refused: 'The story has not said who you play.' };
            if (c.op === 'move') {
                const to = m.places.find(x => x.id === c.to);
                if (!to) return { refused: 'You do not know of such a place.' };
                if (to.here === 'at') return { noop: true };
                return to.move?.ok ? make(op('place.move', { actor: k.you.id, to: to.id })) : { refused: to.move?.why ?? 'That is not next to where you are.' };
            }
            if (!m.canGo) return { refused: 'This story’s “travel” module cannot do that yet. Add or update it under Modules.' };
            const on = (left: number, first: Operation[]) => {
                const end = addMinutes(k.at!, c.op === 'setOut' || c.op === 'travelOn' ? Math.min(left, c.for ?? left) : left), stop = firstStop(k, end) ?? end;
                return make(...first, op('clock.advance', { minutes: Math.max(1, Math.ceil(diffMinutes(k.at!, stop))) }));
            };
            if (c.op === 'setOut') {
                if (m.trip) return { refused: `You are on the way to ${m.trip.to.name} already.` };
                const gone = c.with.find(x => !m.company.some(y => y.id === x));
                if (gone) return { refused: 'Someone who was to come along is not here any more.' };
                const r = waysTo(k, role, c.to, c.with, () => p.ids.next()), o = r?.routes.find(x => x.by === c.by);
                if (!r || !k.at) return { refused: 'You do not know of such a place.' };
                if (!o) return { refused: 'There is no such way there now.' };
                if (!o.ok) return { refused: o.why! };
                if (o.minutes !== c.minutes || o.cents !== c.cents) return { refused: `It is ${o.minutes} minutes and ${o.cents ? usd(o.cents) : 'free'} now. Look again before you leave.` };
                return on(o.minutes, [startOp(k, c, c.with)]);
            }
            const t = m.trip;
            if (!t || !k.at) return { refused: 'You are not on the way anywhere.' };
            if (c.op === 'turnBack') return t.canTurn ? make(op('travel.turn', {})) : { refused: 'You cannot turn back from here.' };
            if (c.op === 'standStill') return t.held ? { noop: true } : make(op('travel.hold', { on: true }));
            return on(t.left, t.held ? [op('travel.hold', { on: false })] : []);
        },
    }, publish);
}
