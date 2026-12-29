// The pages the player's character runs, their money, and what they do there by hand (P10.2-3, UX09.03 points 6 to 9).
// All of it is the story's: nothing here reaches a real service, and no real money is meant.
import type { Context, Operation } from '@cn2/core';
import type { PagesView } from '@cn2/contracts';
import type { Ports } from './ports.ts';
import { commitChange, headOf, planAtHead, refusedBy, type ChangeResult, type Publish } from './change.ts';
import { know } from './things.ts';

export function readPages(ctx: Context, p: Ports, storyId: string): PagesView | null {
    const role = p.stories.role(storyId, ctx.accountId);
    if (!role) return null;
    const b = p.history.currentBranch(storyId), k = know(p, b.id, role);
    return { head: headOf(b), you: k.you, ...k.pages() ?? { pages: [], drafts: [], canSet: false }, bank: k.bank() };
}

type Access = 'ppv' | 'subscribers' | 'free';
export type PageAct = { op: 'post'; project: string; page: string; access: Access; priceCents: number | null; title: string | null; at: string | null } | { op: 'unpost'; project: string } | { op: 'cashOut'; page: string } | { op: 'pageSeen'; page: string; what: 'comments' | 'inbox' }
    | { op: 'answerFan'; page: string; item: string; text: string } | { op: 'request'; page: string; request: string; say: 'accept' | 'decline' | 'counter'; cents: number | null } | { op: 'sponsor'; page: string; deal: string; say: 'accept' | 'decline' | 'counter'; cents: number | null };
const OPS = ['post', 'unpost', 'cashOut', 'pageSeen', 'answerFan', 'request', 'sponsor'];
export const isPageAct = <C extends { op: string }>(c: C): c is Extract<C, { op: PageAct['op'] }> => OPS.includes(c.op);
const OVER = 'That was answered already, or it is over.', GONE = 'That is not on your page.';

/** Checked against what the page would show now, as every act of the character's is. */
export function usePages(ctx: Context, p: Ports, storyId: string, c: { commandId: string; expectedHead: string } & PageAct, publish: Publish): ChangeResult {
    const { commandId, expectedHead, ...digestOf } = c;
    return commitChange(ctx, p, storyId, {
        commandId, expectedHead, digestOf,
        build: (role, b) => {
            const k = know(p, b.id, role), all = k.pages(), you = k.you, op = (kind: string, payload: object): Operation => ({ kind, schema: 1, payload });
            if (!all || !you) return { refused: 'This story has no pages.' };
            const make = (o: Operation) => { const r = planAtHead(p, b.id, [o], role); return r.ok ? { body: { type: 'module' as const, ops: [...r.ops], events: [...r.events] } } : refusedBy(r.errors); };
            if (c.op === 'unpost') return all.pages.some(x => x.dated.some(d => d.id === c.project)) ? make(op('media.post', { project: c.project, cancel: true })) : { refused: 'It is not waiting to go up.' };
            const page = all.pages.find(x => x.id === c.page);
            if (!page) return { refused: 'You do not run that page.' };
            switch (c.op) {
                case 'post': {
                    // One that failed at its time may be set again; one that waits may be moved or posted now.
                    const d = all.drafts.find(x => x.id === c.project), set = all.pages.some(x => x.dated.some(y => y.id === c.project));
                    if (!d) return { refused: 'There is nothing to post.' };
                    if (!d.can && !(set && !/said no/.test(d.why))) return { refused: d.why };
                    if (c.at !== null && !all.canSet) return { refused: 'This story’s “media” module cannot set a time. Update it under Modules.' };
                    const how = { project: c.project, outlet: page.id, access: c.access, ...(c.priceCents !== null ? { priceCents: c.priceCents } : {}), ...(c.title ? { title: c.title } : {}) };
                    return make(c.at === null ? op('media.release', how) : op('media.post', { ...how, at: c.at }));
                }
                case 'cashOut': return page.money.can ? make(op('media.payout', { outlet: page.id })) : { refused: page.money.why === 'less' ? 'That is less than this page pays out at once.' : page.money.why };
                case 'pageSeen': return page.unread[c.what === 'inbox' ? 'messages' : 'comments'] || (c.what === 'inbox' && page.asks.some(a => a.unread)) ? make(op('media.fansRead', { what: c.what, outlet: page.id })) : { noop: true };
                case 'answerFan': {
                    const said = page.comments.find(x => x.id === c.item), wrote = page.messages.find(x => x.id === c.item);
                    if (!said && !wrote) return { refused: GONE };
                    if (wrote?.mine) return { refused: 'That one is yours.' };
                    return make(said ? op('media.commentUpdate', { comment: said.id, reply: c.text, by: you.name }) : op('media.reply', { message: wrote!.id, text: c.text, by: you.name }));
                }
                case 'request': {
                    const a = page.asks.find(x => x.id === c.request);
                    if (!a) return { refused: GONE };
                    if (!a.can) return { refused: OVER };
                    if (c.say === 'counter' && !c.cents) return { refused: 'Say what you would do it for.' };
                    // A call is priced by the minute and a meetup by the hour; the page names all of it, as they would.
                    const each = c.say !== 'counter' ? null : !a.booked ? c.cents! : Math.round(c.cents! / (a.minutes || 1) * (a.kind === 'Meetup' ? 60 : 1));
                    return make(op('media.answer', { request: a.id, answer: c.say, by: you.name, ...(each !== null ? { priceCents: each } : {}) }));
                }
                case 'sponsor': {
                    const d = page.sponsors.find(x => x.id === c.deal);
                    if (!d) return { refused: GONE };
                    if (!d.can) return { refused: OVER };
                    if (c.say === 'counter') return !c.cents ? { refused: 'Say what you would do it for.' } : d.countered ? { refused: 'They have gone as far as they will.' } : make(op('media.sponsorCounter', { deal: d.id, cents: c.cents }));
                    return make(op(c.say === 'accept' ? 'media.sponsorAccept' : 'media.sponsorDecline', { deal: d.id }));
                }
            }
        },
    }, publish);
}
