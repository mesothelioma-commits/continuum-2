// What the player's character has with the people they know (P10.2-3, UX09.04), and what they answer by hand. Every
// answer here is the character's own: nothing on this page can say yes, no or anything else for someone else.
import type { Context, Operation } from '@cn2/core';
import type { TiesView } from '@cn2/contracts';
import type { Ports } from './ports.ts';
import { commitChange, headOf, planAtHead, refusedBy, type ChangeResult, type Publish } from './change.ts';
import { know } from './things.ts';

export function readTies(ctx: Context, p: Ports, storyId: string): TiesView | null {
    const role = p.stories.role(storyId, ctx.accountId);
    if (!role) return null;
    const b = p.history.currentBranch(storyId), k = know(p, b.id, role);
    return { head: headOf(b), you: k.you, ...k.ties() ?? { people: [], limits: [], likes: [] } };
}

export type AnswerAct = { op: 'respond'; deal: string; say: 'yes' | 'no' | 'maybe' } | { op: 'withdraw'; deal: string } | { op: 'reply'; ask: string; say: 'yes' | 'no' | 'later'; at: string | null } | { op: 'revoke'; goAhead: string };
const OPS = ['respond', 'withdraw', 'reply', 'revoke'];
export const isAnswer = <C extends { op: string }>(c: C): c is Extract<C, { op: AnswerAct['op'] }> => OPS.includes(c.op);

export function answerFor(ctx: Context, p: Ports, storyId: string, c: { commandId: string; expectedHead: string } & AnswerAct, publish: Publish): ChangeResult {
    const { commandId, expectedHead, ...digestOf } = c;
    return commitChange(ctx, p, storyId, {
        commandId, expectedHead, digestOf,
        build: (role, b) => {
            const k = know(p, b.id, role), people = k.ties()?.people ?? [], you = k.you?.id ?? '', op = (kind: string, payload: object): Operation => ({ kind, schema: 1, payload });
            const make = (o: Operation) => { const r = planAtHead(p, b.id, [o], role); return r.ok ? { body: { type: 'module' as const, ops: [...r.ops], events: [...r.events] } } : refusedBy(r.errors); };
            if (c.op === 'reply') {
                const m = people.flatMap(x => x.meetings).find(x => x.id === c.ask);
                if (!m?.can) return { refused: m ? 'That was answered already, or it is over.' : 'Nobody is waiting for that answer.' };
                return make(op('goal.answer', { ask: m.id, answer: c.say, ...(c.say === 'later' && c.at ? { at: c.at } : {}) }));
            }
            if (c.op === 'revoke') {
                const g = people.flatMap(x => x.goAheads).find(x => x.id === c.goAhead);
                return g?.mine ? make(op('consent.revoke', { permit: g.id })) : { refused: g ? 'Only the one who gave it can take it back.' : 'That no longer holds.' };
            }
            const d = people.flatMap(x => x.deals).find(x => x.id === c.deal);
            if (!d) return { refused: 'You are not part of that.' };
            if (c.op === 'withdraw') return d.can.withdraw ? make(op('consent.withdraw', { deal: d.id, who: you })) : { refused: 'There is nothing to step out of.' };
            if (!d.can.answer) return { refused: 'That is over. It can be proposed again in the story.' };
            return d.mine === c.say && d.status !== 'recheck' ? { noop: true } : make(op('consent.respond', { deal: d.id, who: you, answer: c.say }));
        },
    }, publish);
}
