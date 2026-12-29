// One thing or one person by id, and everything the player's character can tell about (P10.1-5, P10.2-2, UX-INTEGRATION.md
// U04, U06). The one source for a list, a picture and a page, and for the change itself: what may be done is worked out
// here when it is shown and again when it is asked for.
import { effective, plan, type Context, type HistoryEvent, type ModuleEvent, type Operation, type Role, type State, type World } from '@cn2/core';
import { CATALOG, knowing, type Entry, type ThingAct, type ThingKnown } from '@cn2/modules';
import type { PersonView, ThingList, ThingView } from '@cn2/contracts';
import type { Ports } from './ports.ts';
import { commitChange, headOf, planAtHead, refusedBy, type ChangeResult, type Publish } from './change.ts';
import { fixFor } from './fixes.ts';
import { stateAt } from './state.ts';

/** The branch's history as it stands: undone changes left out, corrected ones as corrected, each with its reply if that is still there. */
function* entriesOf(events: readonly HistoryEvent[], lines: State['lines']): Iterable<Entry> {
    const { undone, corrected } = effective(events), there = new Set(lines.map(l => l.occurrence));
    for (const e of events) {
        const b = e.body;
        if (undone.has(e.seq) || (b.type !== 'world' && b.type !== 'module' && b.type !== 'turn.committed')) continue;
        const fix = corrected.get(e.seq), evs = fix?.events ?? (fix?.ops ? CATALOG.legacy(fix.ops) : b.type === 'world' ? CATALOG.legacy(b.ops) : b.events ?? []);
        const said = b.type === 'turn.committed' ? b.reply.occurrence : null;
        yield { seq: e.seq, events: evs, line: said && there.has(said) ? said : null, story: said !== null, ...(b.type === 'turn.committed' ? { ops: fix ? fix.operations ?? [] : b.ops ?? [] } : {}) };
    }
}
export function know(p: Ports, branch: string, role: Role) {
    const state = stateAt(p, branch);
    return { state, ...knowing(state, role === 'owner', entriesOf(p.history.events(branch), state.lines)) };
}
export type Know = ReturnType<typeof know>;
/** What they can tell now, and what they could once a plan made at the head was carried out by hand. */
export function knowBoth(p: Ports, branch: string, role: Role, planned: { world: World; events: readonly ModuleEvent[] }): { was: Know; now: Know } {
    const state = stateAt(p, branch), then: State = { ...state, seq: state.seq + 1, world: planned.world }, entries = [...entriesOf(p.history.events(branch), state.lines)], owner = role === 'owner';
    return { was: { state, ...knowing(state, owner, entries) }, now: { state: then, ...knowing(then, owner, [...entries, { seq: then.seq, events: planned.events, line: null, story: false }]) } };
}

function opFor(t: ThingKnown, a: ThingAct, you: string): Operation {
    const op = (kind: string, payload: object): Operation => ({ kind, schema: 1, payload: { item: t.id, ...payload } });
    const to = a.to?.id, mine = (kind: 'carried' | 'worn') => op('item.move', { to: { kind, ref: you } });
    switch (a.act) {
        case 'give': return op('item.give', { to });
        case 'take': return t.where[0]?.how === 'place' ? op('item.take', { actor: you }) : mine('carried');
        case 'drop': return op('item.drop', {});
        case 'wear': return mine('worn');
        case 'remove': return mine('carried');
        case 'stow': return op('item.put', { into: to });
        case 'lend': return op('item.lend', { to, by: you });
        case 'return': return op('item.return', {});
    }
}
/** The thing as this account may know it, with each act checked against the engine; null when they cannot know of it. */
function thingAt(k: Know, role: Role, id: string, newId: () => string) {
    const t = k.thing(id);
    if (!t) return null;
    const actions = t.actions.map((a): ThingAct => {
        if (!a.ok) return a;
        if (role === 'viewer') return { ...a, ok: false, why: 'You are reading along.' };
        // Out of sight, the engine's answer would tell where it really is.
        if (t.away) return a;
        // The engine's own reason may name someone or something the character does not know of.
        return plan(CATALOG, k.state.bundle, k.state.world, { ops: [opFor(t, a, k.you!.id)], role, actorId: null, newId }).ok ? a : { ...a, ok: false, why: 'That cannot be done now.' };
    });
    return { ...t, actions };
}

export function readThing(ctx: Context, p: Ports, storyId: string, id: string): ThingView | null {
    const role = p.stories.role(storyId, ctx.accountId);
    if (!role) return null;
    const b = p.history.currentBranch(storyId), t = thingAt(know(p, b.id, role), role, id, () => p.ids.next());
    return t && { ...t, head: headOf(b) };
}
export function readThings(ctx: Context, p: Ports, storyId: string): ThingList | null {
    const role = p.stories.role(storyId, ctx.accountId);
    if (!role) return null;
    const b = p.history.currentBranch(storyId), k = know(p, b.id, role);
    return { head: headOf(b), you: k.you, things: k.things() };
}
/** Someone's page as the player's character knows them: themself, or someone here with them. */
export function readPerson(ctx: Context, p: Ports, storyId: string, id: string): PersonView | null {
    const role = p.stories.role(storyId, ctx.accountId);
    if (!role) return null;
    const b = p.history.currentBranch(storyId), k = know(p, b.id, role), who = k.person(id);
    const you = role === 'owner' ? k.you?.id : undefined;
    return who && { ...who, facts: who.facts.map(f => ({ ...f, fix: you ? fixFor(k.state, id, f, you)?.by ?? null : null })), head: headOf(b) };
}

/** Is it where they last knew it to be? Only asked when they look. */
function stillThere(k: Know, t: ThingKnown): boolean {
    const items = (k.state.world['item'] as { items: Record<string, { holder: { kind: string; id: string } | null }> }).items;
    let id = t.id;
    return t.where.every(s => { const h = items[id]?.holder; if (h?.id !== s.id) return false; id = s.id; return true; });
}
/** The player's character does something with a thing. Refused as it would have been shown, whatever the page believed. */
export function actOnThing(ctx: Context, p: Ports, storyId: string, c: { commandId: string; expectedHead: string; thing: string; act: ThingAct['act']; to: string | null }, publish: Publish): ChangeResult {
    return commitChange(ctx, p, storyId, {
        commandId: c.commandId, expectedHead: c.expectedHead, digestOf: { op: 'act', thing: c.thing, act: c.act, to: c.to },
        build: (role, b) => {
            const k = know(p, b.id, role), t = thingAt(k, role, c.thing, () => p.ids.next());
            const a = t?.actions.find(x => x.act === c.act && (x.to?.id ?? null) === c.to) ?? t?.actions.find(x => x.act === c.act && !x.ok);
            if (!t || !a) return { refused: 'That cannot be done now.' };
            if (!a.ok) return { refused: a.why! };
            if (t.away && !stillThere(k, t)) return { refused: 'It is not where you last knew it to be.' };
            const r = planAtHead(p, b.id, [opFor(t, a, k.you!.id)], role);
            return r.ok ? { body: { type: 'module', ops: [...r.ops], events: [...r.events] } } : refusedBy(r.errors);
        },
    }, publish);
}
