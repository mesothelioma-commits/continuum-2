// P11.2-4. No player supplies engine operations. The GM chooses from the story's current projection.
import type { Context, Operation } from '@cn2/core';
import type { PartyControl, PartyDecision, PartyFinding, PartyVersion } from '@cn2/contracts';
import type { PartyRecord, PartyReview, Ports } from './ports.ts';
import { commitChange, headOf, headText, planAtHead, refusedBy, type Publish } from './change.ts';
import { know } from './things.ts';

export const rulesOf = (q: PartyRecord) => q.rules ?? { mode: 'simultaneous', missing: 'wait', joining: false, deadline: null } as const;
export const active = (p: Ports, s: PartyRecord['seats'][number]) => {
    const a = p.accounts.byId(s.account);
    return !!a && !a.disabled && a.authEpoch === s.auth;
};
export function options(p: Ports, id: string) {
    const k = know(p, p.history.currentBranch(id).id, 'owner');
    const actors = k.people.flatMap(id => {
        const a = k.person(id);
        return a && (a.here || a.self) ? [{ id, name: a.name }] : [];
    });
    const items = k.items.flatMap(id => {
        const t = k.thing(id);
        return t && !t.away ? [{ id, name: t.name }] : [];
    });
    return { actors, items };
}
export function fresh(p: Ports, q: PartyRecord) {
    return headOf(p.history.currentBranch(q.id)) === (q.review?.head ?? q.head) && q.seats.every(s => s.next || active(p, s));
}

const personal = {
    accepted: 'Your action succeeded.', pass: 'You passed.', absent: 'No action was submitted.',
    denied: 'The GM declined your action.', contested: 'Another action took precedence.',
    blocked: 'The action you depended on did not succeed.', invalid: 'That change was unavailable.',
};
type Outcome = PartyFinding['outcome'];
/** All candidates are checked on the frozen world before deciding a winner. Resolve only eligible
 * dependencies. Ties use frozen seat order, never network timing or the order of a GM request. */
function decide(p: Ports, snapshot: PartyRecord, choices: PartyDecision[]) {
    const seats = snapshot.seats, decisions = new Map(choices.map(d => [d.seatId, d]));
    if (decisions.size !== choices.length || choices.some(d => !seats.some(s => s.id === d.seatId))) return null;
    const { actors, items } = choices.some(c => c.item) ? options(p, snapshot.id) : { actors: [], items: [] };
    const branch = p.history.currentBranch(snapshot.id).id;
    const done = new Map<string, Outcome>(), ops: Operation[] = [], moves = new Map<string, Operation>();
    const pending: PartyDecision[] = [];
    for (const seat of seats) {
        const d = decisions.get(seat.id);
        if (!seat.words || seat.words.pass) { done.set(seat.id, seat.absent ? 'absent' : 'pass'); continue; }
        if (!d || (d.after && !seats.some(s => s.id === d.after))) return null;
        if (!d.allow) { done.set(seat.id, 'denied'); continue; }
        if (d.item) {
            if (!seat.actor || !actors.some(a => a.id === seat.actor) || !items.some(t => t.id === d.item)) return null;
            const move = { kind: 'item.move', schema: 1, payload: { item: d.item, to: { kind: 'carried', ref: seat.actor } } };
            if (!planAtHead(p, branch, [move], 'owner').ok) { done.set(seat.id, 'invalid'); continue; }
            moves.set(seat.id, move);
        }
        pending.push(d);
    }
    if (rulesOf(snapshot).mode === 'simultaneous') pending.sort((a, b) => b.initiative - a.initiative);
    const claimed = new Set<string>();
    while (pending.length) {
        const index = pending.findIndex(d => !d.after || done.has(d.after));
        if (index < 0) { for (const d of pending) done.set(d.seatId, 'blocked'); break; }
        const d = pending.splice(index, 1)[0]!;
        const keys = [d.item && 'item:' + d.item, d.claim && 'claim:' + d.claim.normalize('NFKC').toLowerCase()].filter((k): k is string => !!k);
        if (d.after && done.get(d.after) !== 'accepted') done.set(d.seatId, 'blocked');
        else if (keys.some(k => claimed.has(k))) done.set(d.seatId, 'contested');
        else {
            const move = moves.get(d.seatId);
            if (move && !planAtHead(p, branch, [...ops, move], 'owner').ok) { done.set(d.seatId, 'invalid'); continue; }
            if (move) ops.push(move);
            for (const k of keys) claimed.add(k);
            done.set(d.seatId, 'accepted');
        }
    }
    return { ops, findings: seats.map(s => ({ seatId: s.id, outcome: done.get(s.id)! })) };
}

// Never transplant another audience's full draft or a GM instruction. This complements
// structural separation. A GM must still review paraphrases and newly authored claims.
export function safeText(p: Ports, q: PartyRecord, target: string | null, text: string) {
    const normalize = (s: string) => s.normalize('NFKC').replace(/\s+/g, ' ').trim().toLowerCase();
    const body = normalize(text);
    const contains = (s: string) => {
        const part = normalize(s);
        return !!part && (part.length < 4 ? part === body : body.includes(part));
    };
    if (q.seats.some(s => contains(s.words?.gmNote ?? ''))) return false;
    return !p.parties.versions(q.id, q.lock).some(v => v.target !== null && v.target !== target &&
        v.source !== 'record' && contains(v.text));
}

export function stage(p: Ports, q: PartyRecord, target: string | null, source: PartyVersion['source'], text: string, finish: PartyVersion['finish'], callId?: string) {
    const r = q.review!;
    const v = { target, source, id: p.ids.next(), text, finish, selected: true, ...(callId ? { callId } : {}) };
    p.parties.version(q.id, q.lock, v);
    select(r, v);
}
function select(r: PartyReview, v: PartyVersion) {
    r.approval = null;
    r.selected = [...r.selected.filter(s => s.target !== v.target), v];
    r.recovery = r.selected.some(s => s.finish !== 'stop' || !s.text.trim());
}

function resolve(ctx: Context, p: Ports, q: PartyRecord, x: Extract<PartyControl, { action: 'resolve' }>, publish: Publish) {
    if (q.review || p.turns.running(q.id)) return false;
    const frozen = p.parties.frozen(q.id, q.lock);
    if (!frozen || frozen.head !== q.head || frozen.roundId !== q.roundId ||
        frozen.seats.some(s => !active(p, s) || !q.seats.some(t => t.id === s.id && t.epoch === s.epoch && t.revision === s.revision && t.account === s.account))) return false;
    const result = decide(p, frozen, x.decisions);
    if (!result) return false;
    const { ops, findings } = result;
    const group = frozen.seats.flatMap((s, i) => findings[i]!.outcome === 'accepted' && s.words?.publicText
        ? [s.label + ': ' + s.words.publicText] : []);
    const account = group.join('\n') || 'The round ends without a public action.';
    if (!safeText(p, q, null, account)) return false;
    let head = q.head;
    if (ops.length) {
        const saved = commitChange(ctx, p, q.id, {
            commandId: p.ids.next(), expectedHead: head, digestOf: { lock: q.lock, ops },
            build: (role, b) => {
                const r = planAtHead(p, b.id, ops, role);
                return r.ok ? { body: { type: 'module', ops: [...r.ops], events: [...r.events] } } : refusedBy(r.errors);
            },
        }, publish);
        if (saved.kind !== 'committed' || saved.duplicate) return false;
        head = headText(saved.head, saved.branchId);
    }
    q.review = { head, findings, selected: [], approval: null, pending: null, published: false, cancelled: false, recovery: false };
    p.parties.resolve(q.id, q.lock, { ...result, head, choices: x.decisions, round: q.roundId });
    for (const [i, s] of frozen.seats.entries()) {
        const outcome = findings[i]!.outcome;
        stage(p, q, s.id, 'record', personal[outcome], 'stop');
    }
    stage(p, q, null, 'record', account, 'stop');
    return true;
}

export function cancel(q: PartyRecord) {
    if (q.review && !q.review.published) {
        q.review.cancelled = true;
        q.review.pending = null;
        q.review.approval = null;
    }
}

export function adjudicate(ctx: Context, p: Ports, q: PartyRecord, x: PartyControl, publish: Publish) {
    if (!q.locked) return false;
    const r = q.review;
    if (x.action === 'next' && r && (r.published || r.cancelled)) {
        q.seats = q.seats.filter(s => active(p, s));
        for (const s of q.seats) { s.next = false; s.epoch++; s.revision = 0; s.words = null; delete s.absent; }
        q.roundId = p.ids.next(); q.locked = false; q.number = (q.number ?? 1) + 1;
        q.head = headOf(p.history.currentBranch(q.id));
        if (q.rules) q.rules.deadline = null;
        delete q.review;
        return true;
    }
    if (r?.published || r?.cancelled) return false;
    if (x.action === 'cancel' && r) { cancel(q); return true; }
    if (!fresh(p, q)) return false;
    if (x.action === 'resolve') return resolve(ctx, p, q, x, publish);
    if (!r) return false;
    if (x.action === 'interrupt' && r.pending) {
        stage(p, q, r.pending.target, 'model', '', 'cancelled');
        r.pending = null;
        return true;
    }
    if (r.pending) return false;
    switch (x.action) {
        case 'write':
        case 'generate': {
            if (!r.selected.some(v => v.target === x.target)) return false;
            if (x.action === 'write' && !safeText(p, q, x.target, x.text)) return false;
            if (x.action === 'write') stage(p, q, x.target, 'gm', x.text, 'stop');
            else {
                r.approval = null;
                r.pending = { id: x.commandId, target: x.target, ownerEpoch: p.accounts.byId(ctx.accountId)!.authEpoch };
            }
            return true;
        }
        case 'choose': {
            const v = p.parties.versions(q.id, q.lock).find(a => a.id === x.version);
            if (!v || v.finish !== 'stop' || !safeText(p, q, v.target, v.text)) return false;
            select(r, v);
            return true;
        }
        case 'approve':
            if (r.recovery || r.selected.length !== x.versions.length || r.selected.some(v => v.finish !== 'stop' || !v.text.trim() || !x.versions.includes(v.id))) return false;
            if (r.selected.some(v => !safeText(p, q, v.target, v.text))) return false;
            r.approval = p.ids.next();
            return true;
        case 'publish': {
            if (r.recovery || !r.approval || x.approval !== r.approval || p.turns.running(q.id)) return false;
            const group = r.selected.find(v => v.target === null)!;
            const recipients = q.seats.filter(s => !s.next);
            if (recipients.some(s => !r.selected.some(v => v.target === s.id))) return false;
            const shared = { roundId: q.roundId, cursor: q.lock, at: p.clock.now().toISOString(), approval: r.approval,
                publicVersion: group.id, shared: group.text };
            p.parties.deliver(q.id, ctx.accountId, { ...shared, id: p.ids.next(), seatId: null, epoch: 0, privateVersion: null, personal: null });
            for (const s of recipients) {
                const own = r.selected.find(v => v.target === s.id)!;
                p.parties.deliver(q.id, s.account, { ...shared, id: p.ids.next(), seatId: s.id, epoch: s.epoch, privateVersion: own.id, personal: own.text });
            }
            r.published = true;
            return true;
        }
        default: return false;
    }
}
