// One thing by its id (P10.1-5, docs/UX-INTEGRATION.md U04): what it is, who has it, the line it came from, and what the
// player's character can do with it. The one source for a list, a picture and a detail panel, and for the change itself:
// what may be done is worked out here when it is shown and again when it is asked for.
import { effective, plan, type Context, type EventBody, type HistoryEvent, type Operation, type Role, type State } from '@cn2/core';
import { CATALOG, thingView, type ThingAct } from '@cn2/modules';
import type { ThingView } from '@cn2/contracts';
import type { Ports } from './ports.ts';
import { commitChange, headOf, planAtHead, refusedBy, type ChangeResult, type Publish } from './change.ts';
import { stateAt } from './state.ts';

const opFor = (thing: string, a: ThingAct, you: string): Operation => a.act === 'give' ? { kind: 'item.give', schema: 1, payload: { item: thing, to: a.to!.id } }
    : a.act === 'take' ? { kind: 'item.take', schema: 1, payload: { item: thing, actor: you } } : { kind: 'item.drop', schema: 1, payload: { item: thing } };

/** The thing as this account may know it, with each act checked against the engine; null when they cannot know of it. */
function thingAt(state: State, role: Role, id: string, newId: () => string) {
    const v = thingView(state, role === 'owner', id);
    if (!v) return null;
    const actions = v.actions.map((a): ThingAct => {
        if (!a.ok) return a;
        if (role === 'viewer') return { ...a, ok: false, why: 'You are reading along.' };
        // The engine's own reason may name someone or something the character does not know of.
        return plan(CATALOG, state.bundle, state.world, { ops: [opFor(id, a, v.you!)], role, actorId: null, newId }).ok ? a : { ...a, ok: false, why: 'That cannot be done now.' };
    });
    return { ...v, actions };
}

/** The last change to where the thing is, and the line that says it; none when it was set by hand or its line is gone. */
function sourceOf(events: readonly HistoryEvent[], lines: State['lines'], id: string): ThingView['source'] {
    const { undone, corrected } = effective(events);
    const moves = (b: Pick<Extract<EventBody, { type: 'module' }>, 'events'> | { events?: undefined }) => (b.events ?? []).some(e => { const d = e.data as { id?: string; item?: string }; return (e.type === 'item.moved' && d.item === id) || (e.type === 'item.created' && d.id === id); });
    for (const e of [...events].reverse()) {
        if (undone.has(e.seq) || (e.body.type !== 'module' && e.body.type !== 'turn.committed')) continue;
        if (!moves(corrected.get(e.seq) ?? e.body)) continue;
        const said = e.body.type === 'turn.committed' ? e.body.reply.occurrence : null;
        return { line: lines.some(l => l.occurrence === said) ? said : null, story: said !== null };
    }
    return null;
}

export function readThing(ctx: Context, p: Ports, storyId: string, id: string): ThingView | null {
    const role = p.stories.role(storyId, ctx.accountId);
    if (!role) return null;
    const b = p.history.currentBranch(storyId), state = stateAt(p, b.id), t = thingAt(state, role, id, () => p.ids.next());
    if (!t) return null;
    const { you: _, ...thing } = t;
    return { ...thing, head: headOf(b), source: sourceOf(p.history.events(b.id), state.lines, id) };
}

/** The player's character does something with a thing. Refused as it would have been shown, whatever the page believed. */
export function actOnThing(ctx: Context, p: Ports, storyId: string, c: { commandId: string; expectedHead: string; thing: string; act: ThingAct['act']; to: string | null }, publish: Publish): ChangeResult {
    return commitChange(ctx, p, storyId, {
        commandId: c.commandId, expectedHead: c.expectedHead, digestOf: { op: 'act', thing: c.thing, act: c.act, to: c.to },
        build: (role, b) => {
            const t = thingAt(stateAt(p, b.id), role, c.thing, () => p.ids.next());
            const a = t?.actions.find(x => x.act === c.act && (x.to?.id ?? null) === c.to) ?? t?.actions.find(x => x.act === c.act && !x.ok);
            if (!t || !a) return { refused: 'That cannot be done now.' };
            if (!a.ok) return { refused: a.why! };
            const r = planAtHead(p, b.id, [opFor(c.thing, a, t.you!)], role);
            return r.ok ? { body: { type: 'module', ops: [...r.ops], events: [...r.events] } } : refusedBy(r.errors);
        },
    }, publish);
}
