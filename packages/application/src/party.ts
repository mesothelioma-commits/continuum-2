// P11.1. A separate authority for collecting actions. Nothing here publishes a line or grants story membership.
import { canonical, type Context } from '@cn2/core';
import type { OpenParty, PartyControl, PartyReceipt, PartySubmission, PartyView } from '@cn2/contracts';
import { headOf } from './change.ts';
import type { PartyRecord, Ports } from './ports.ts';

type Seat = PartyRecord['seats'][number];
export type PartyResult = { kind: 'ok'; receipt: PartyReceipt } | { kind: 'not-found' | 'conflict' | 'stale' | 'refused' };
const active = (p: Ports, seat: Seat) => {
    const a = p.accounts.byId(seat.account);
    return !!a && !a.disabled && a.authEpoch === seat.auth;
};
function authority(ctx: Context, p: Ports, id: string) {
    const owner = p.stories.get(id)?.ownerId;
    if (!owner || p.stories.role(id, owner) !== 'owner' || p.accounts.byId(owner)?.disabled) return null;
    const party = p.parties.get(id), gm = owner === ctx.accountId;
    const mine = party?.seats.find(s => s.account === ctx.accountId && active(p, s));
    return gm || mine ? { gm, mine, party } : null;
}

export function listParties(ctx: Context, p: Ports) {
    return p.parties.atomic(() => ({ parties: p.parties.ids(ctx.accountId).flatMap(id => {
        const a = authority(ctx, p, id);
        return a?.party ? [{ id, name: a.party.name, gm: a.gm }] : [];
    }) }));
}

export function readParty(ctx: Context, p: Ports, id: string): PartyView | null {
    return p.parties.atomic(() => {
        const a = authority(ctx, p, id);
        if (!a?.party) return null;
        const { gm, mine, party: q } = a, head = headOf(p.history.currentBranch(id));
        const stale = head !== q.head || q.seats.some(s => !s.next && !active(p, s));
        return {
            id, name: q.name, gm, roundId: q.roundId, revision: q.revision, paused: q.paused, lock: q.lock,
            state: q.locked ? 'locked' : 'collecting', stale, ...(gm ? { currentHead: head } : {}),
            seats: q.seats.filter(s => gm || (mine?.next ? s === mine : !s.next && active(p, s))).map(s => {
                const enabled = active(p, s);
                return { id: s.id, label: s.label, mine: s === mine, epoch: s.epoch, revision: s.revision,
                    status: !enabled ? 'inactive' : s.next ? 'next' : s.words ? 'ready' : 'waiting',
                    ...(enabled && (gm || s === mine) && s.words ? { words: s.words } : {}) };
            }),
        };
    });
}

type Request = { kind: 'open'; story: string; body: OpenParty }
    | { kind: 'submit'; story: string; body: PartySubmission }
    | { kind: 'control'; round: string; body: PartyControl };

function reopen(q: PartyRecord, head: string) {
    // A new collection epoch rejects even a delayed request for identical text.
    for (const s of q.seats) {
        s.next = false;
        s.epoch++;
        if (head !== q.head) { s.words = null; s.revision = 0; }
    }
    q.locked = false;
    q.head = head;
}

/** Check permission before receipts, and serialize the roster, branch, command and immutable snapshot together. */
export function changeParty(ctx: Context, p: Ports, request: Request): PartyResult {
    return p.parties.atomic((): PartyResult => {
        const id = request.kind === 'control' ? p.parties.story(request.round) : request.story;
        if (!id) return { kind: 'not-found' };
        const a = authority(ctx, p, id);
        if (!a || (request.kind === 'submit' ? a.mine?.id !== request.body.seatId : !a.gm)) return { kind: 'not-found' };
        const actor = ctx.accountId, key = request.body.commandId, digest = canonical(request);
        const prior = p.parties.receipt(id, actor, key, digest);
        if (prior === 'conflict') return { kind: 'conflict' };
        if (prior) return { kind: 'ok', receipt: { ...prior, duplicate: true } };
        const head = headOf(p.history.currentBranch(id));
        let q = a.party;
        if (request.kind === 'open') {
            if (q) return { kind: 'conflict' };
            if (request.body.expectedHead !== head) return { kind: 'stale' };
            q = { id, name: request.body.name, roundId: p.ids.next(), head, paused: false, locked: false, lock: 0, revision: 0, seats: [] };
        } else if (!q) return { kind: 'not-found' };
        else if (request.kind === 'submit') {
            const x = request.body, seat = a.mine;
            if (!seat || q.roundId !== x.roundId || seat.epoch !== x.epoch || seat.revision !== x.revision || q.head !== head) return { kind: 'stale' };
            if (q.paused || q.locked || seat.next) return { kind: 'refused' };
            seat.words = x.words;
            seat.revision++;
        } else {
            const x = request.body;
            if (q.revision !== x.revision) return { kind: 'stale' };
            if (q.paused && x.action !== 'pause' && x.action !== 'revoke') return { kind: 'refused' };
            switch (x.action) {
                case 'seat': {
                    const account = p.accounts.byName(x.account);
                    if (!account || account.disabled || q.seats.length >= 5 || q.seats.some(s => s.account === account.id || s.label === x.label)) return { kind: 'refused' };
                    q.seats.push({ id: p.ids.next(), account: account.id, auth: account.authEpoch, label: x.label,
                        epoch: 1, revision: 0, next: q.locked, words: null });
                    break;
                }
                case 'revoke': {
                    const seat = q.seats.find(s => s.id === x.seatId);
                    if (!seat) return { kind: 'stale' };
                    q.seats = q.seats.filter(s => s !== seat);
                    if (q.locked && !seat.next) reopen(q, q.head);
                    break;
                }
                case 'pause': q.paused = x.paused; break;
                case 'lock':
                    if (x.expectedHead !== head || q.head !== head) return { kind: 'stale' };
                    if (q.locked || !q.seats.length || q.seats.some(s => !s.words || s.next || !active(p, s))) return { kind: 'refused' };
                    q.locked = true;
                    q.lock++;
                    break;
                case 'reopen':
                    if (x.expectedHead !== head) return { kind: 'stale' };
                    if (!q.locked && q.head === head) return { kind: 'refused' };
                    reopen(q, head);
                    break;
            }
        }
        q.revision++;
        p.parties.save(q, actor, key, digest, request.kind === 'control' ? request.body.action : request.kind, p.clock.now().toISOString());
        return { kind: 'ok', receipt: { revision: q.revision, roundId: q.roundId, duplicate: false } };
    });
}
