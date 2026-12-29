// The player's character's phone (P10.2-3): what is on it, and what they do with it by hand. Nothing here speaks for
// anyone else: a text is sent, a call rings, and what comes of it is the story's.
import type { Context, Operation } from '@cn2/core';
import { partyRef } from '@cn2/modules';
import type { PhoneView } from '@cn2/contracts';
import type { Ports } from './ports.ts';
import { commitChange, headOf, planAtHead, refusedBy, type ChangeResult, type Publish } from './change.ts';
import { know } from './things.ts';

export function readPhone(ctx: Context, p: Ports, storyId: string): PhoneView | null {
    const role = p.stories.role(storyId, ctx.accountId);
    if (!role) return null;
    const b = p.history.currentBranch(storyId), k = know(p, b.id, role);
    return { head: headOf(b), you: k.you, phone: k.phone(), apps: k.apps() };
}

export type PhoneAct = { op: 'text'; to: string; text: string } | { op: 'call'; to: string } | { op: 'answer' | 'decline' | 'hangup' | 'seen'; to: string };
/** `to`: whom, by the key the phone view gives. Checked against what the view would show now. */
export function usePhone(ctx: Context, p: Ports, storyId: string, c: { commandId: string; expectedHead: string } & PhoneAct, publish: Publish): ChangeResult {
    return commitChange(ctx, p, storyId, {
        commandId: c.commandId, expectedHead: c.expectedHead, digestOf: { op: c.op, to: c.to, ...(c.op === 'text' ? { text: c.text } : {}) },
        build: (role, b) => {
            const k = know(p, b.id, role), f = k.phone(), who = f?.people.find(x => x.key === c.to);
            if (!f || !k.you) return { refused: 'This story has no phone.' };
            if (!who) return { refused: 'You do not know how to reach them.' };
            const out = c.op === 'text' || c.op === 'call', you = k.you.id, ref = who.id ?? partyRef(who.key), op = (kind: string, payload: object): Operation => ({ kind, schema: 1, payload });
            if (out && !f.on) return { refused: 'Your phone is off.' };
            if (out && f.reception === false) return { refused: 'There is no reception here.' };
            if (c.op === 'text' ? !f.can.text : c.op !== 'seen' && !f.can.call) return { refused: 'Your phone cannot do that in this story.' };
            if (c.op === 'call' && who.here) return { refused: `${who.name} is here with you.` };
            if (c.op === 'call' && f.calls.some(x => x.status === 'ringing' || x.status === 'connected')) return { refused: 'You are on the phone already.' };
            if (c.op === 'seen' && !f.threads.some(t => t.who.key === who.key && t.unread)) return { noop: true };
            if ((c.op === 'answer' || c.op === 'decline') && !f.calls.some(x => x.who.key === who.key && !x.mine && x.status === 'ringing')) return { refused: 'The phone is not ringing any more.' };
            if (c.op === 'hangup' && !f.calls.some(x => x.who.key === who.key && (x.status === 'connected' || (x.mine && x.status === 'ringing')))) return { refused: 'The call is over.' };
            const ops = c.op === 'text' ? [op('text.add', { from: you, to: ref, text: c.text })] : c.op === 'seen' ? [op('text.read', { who: you, from: ref })]
                : c.op === 'call' ? [op('phone.call', { from: you, to: ref })] : [op(`phone.${c.op}`, { who: you, with: ref })];
            const r = planAtHead(p, b.id, ops, role);
            return r.ok ? { body: { type: 'module', ops: [...r.ops], events: [...r.events] } } : refusedBy(r.errors);
        },
    }, publish);
}
