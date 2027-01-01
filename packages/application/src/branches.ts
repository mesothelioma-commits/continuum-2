// The ways one story can go (P10.2-1, docs/UX-INTEGRATION.md U03, U05): its branches by name, moving between them, what
// two of them differ in, and other replies to the same turn.
//
// Another reply is a branch too, made from just before the turn and marked `again`. The first reply keeps everything
// that followed it, and nothing taken from it (its changes, memories, work still under way) can reach the other. Which
// replies belong together is read from where their branches begin; nothing else is recorded.
import { canonical, type EventBody, type HistoryEvent } from '@cn2/core';
import type { BranchDiff, BranchInfo, Message } from '@cn2/contracts';
import { memberView } from '@cn2/modules';
import type { Context } from '@cn2/core';
import { bind, headText, staleOf, type ChangeResult, type Publish } from './change.ts';
import type { BranchRecord, Ports } from './ports.ts';
import { stateAt } from './state.ts';

type Turn = Extract<EventBody, { type: 'turn.committed' }>;
const turnOf = (e: HistoryEvent | null): (HistoryEvent & { body: Turn }) | null => (e?.body.type === 'turn.committed' ? e as HistoryEvent & { body: Turn } : null);
/** A mapped choice may have been narrated in chat or inserted verbatim.
 * Inspect the original revision even after the displayed text was edited. */
export function fixedCampaignReply(p:Ports,story:string,branch:string,run:ReturnType<Ports['library']['instance']>,seq:number,id:string) {
    if(!run)return false;
    if(seq<=run.boundary)return true;
    if(!run.script.narrative.length || !p.history.mapped(story, 'cn2.campaign.choice',id))return false;
    const turn=turnOf(p.history.eventAt(branch,seq));
    return !turn || turn.body.reply.occurrence!==id || p.history.revision(turn.body.reply.revision)?.source!=='generated';
}

/** Made for a reply that never came: nothing is on it and nobody is shown it. */
const isEmpty = (b: BranchRecord) => b.again && b.head === b.forkSeq;
const cut = (s: string) => { const t = s.replace(/\s+/g, ' ').trim(); return t.length > 140 ? `${t.slice(0, 139)}…` : t; };

/** For each reply on the branch that has others: which of how many it is, and the branch the ones beside it are on. */
export function alternates(p: Ports, storyId: string, on: BranchRecord): Map<string, NonNullable<Message['alternates']>> {
    const out = new Map<string, NonNullable<Message['alternates']>>(), all = p.history.branches(storyId).filter(b => !isEmpty(b)), again = all.filter(b => b.again);
    if (!again.length) return out;
    // Branches come in the order they were made, so the replies do too.
    const groups = new Map<string, { seq: number; turns: Map<string, HistoryEvent & { body: Turn }> }>();
    for (const b of again) {
        const f = b.forkSeq!, node = f ? p.history.eventAt(b.id, f)!.id : 'start', g = groups.get(node) ?? { seq: f + 1, turns: new Map() };
        for (const id of [b.parentId!, b.id]) { const t = turnOf(p.history.eventAt(id, f + 1)); if (t) g.turns.set(t.id, t); }
        groups.set(node, g);
    }
    for (const { seq, turns } of groups.values()) {
        const mine = turnOf(p.history.eventAt(on.id, seq));
        if (!mine || !turns.has(mine.id)) continue;
        // Where each can be read: the branch it stands on that was played last.
        const where = new Map<string, { branch: string; last: string }>();
        for (const b of all) {
            const t = p.history.eventAt(b.id, seq);
            if (!t || !turns.has(t.id) || (b.archivedAt && b.id !== on.id) || !p.history.stands(b.id, seq)) continue;
            const last = p.history.lastAt(b.id), was = where.get(t.id);
            if (b.id === on.id || !was || (was.branch !== on.id && last >= was.last)) where.set(t.id, { branch: b.id, last });
        }
        const order = [...turns.values()].filter(t => where.has(t.id)), n = order.findIndex(t => t.id === mine.id);
        if (n < 0 || order.length < 2) continue;
        out.set(mine.body.reply.occurrence, { n: n + 1, of: order.length, before: n ? where.get(order[n - 1]!.id)!.branch : null, after: order[n + 1] ? where.get(order[n + 1]!.id)!.branch : null });
    }
    return out;
}

/** The story's branches in the order they were made; null for anyone who is not a member. */
export function listBranches(ctx: Context, p: Ports, storyId: string): BranchInfo[] | null {
    if (!p.stories.role(storyId, ctx.accountId)) return null;
    const current = p.history.currentBranch(storyId).id, all = p.history.branches(storyId);
    return all.map((b, i): BranchInfo => {
        const lines = stateAt(p, b.id).lines, texts = (o: string | undefined) => { const r = o ? p.history.revision(o) : null; return r && cut(r.text); };
        const shared = b.forkSeq === null ? undefined : lines.filter(l => l.seq <= b.forkSeq!).at(-1), own = lines.filter(l => l.seq > (b.forkSeq ?? 0));
        return { id: b.id, number: i + 1, name: b.name, archived: b.archivedAt !== null, alternate: b.again, current: b.id === current, parentId: b.parentId, lines: own.length, from: texts(shared?.revision) ?? null, last: texts(own.at(-1)?.revision) ?? null, createdAt: b.createdAt, lastAt: p.history.lastAt(b.id) };
    }).filter((_, i) => !isEmpty(all[i]!) || all[i]!.id === current);
}

const mine = (p: Ports, storyId: string, id: string): BranchRecord | null => { const b = p.history.branch(id); return b && b.storyId === storyId ? b : null; };

/** Go on with another branch. Asked twice, or asked for where the story already is, nothing changes. */
export function switchBranch(ctx: Context, p: Ports, storyId: string, id: string, c: { expectedHead: string }, publish: Publish): ChangeResult {
    const role = p.stories.role(storyId, ctx.accountId), to = mine(p, storyId, id);
    if (!role || !to) return { kind: 'not-found' };
    if (role === 'viewer') return { kind: 'refused', reason: 'Viewers cannot change the story.' };
    const { current, fresh, seq } = bind(p, storyId, c.expectedHead);
    if (current.id === to.id) return { kind: 'committed', head: to.head, duplicate: true, branchId: to.id };
    if (p.turns.running(storyId)) return { kind: 'busy' };
    if (!fresh) return staleOf(current);
    if (isEmpty(to)) return { kind: 'refused', reason: 'There is nothing on that branch.' };
    const e = p.history.switchTo(storyId, { from: current.id, head: seq, to: to.id });
    if (!e) return staleOf(p.history.currentBranch(storyId));
    publish(storyId)(e);
    return { kind: 'committed', head: to.head, duplicate: false, branchId: to.id };
}

export type BranchChange = { kind: 'not-found' } | { kind: 'refused'; reason: string } | { kind: 'ok' };
/** A branch's name, and whether it is put away. The one being played stays where it can be seen. */
export function updateBranch(ctx: Context, p: Ports, storyId: string, id: string, c: { name?: string | null | undefined; archived?: boolean | undefined }): BranchChange {
    const role = p.stories.role(storyId, ctx.accountId), b = mine(p, storyId, id);
    if (!role || !b) return { kind: 'not-found' };
    if (role === 'viewer') return { kind: 'refused', reason: 'Viewers cannot change the story.' };
    if (c.archived && p.history.currentBranch(storyId).id === id) return { kind: 'refused', reason: 'The branch being played cannot be put away. Go to another one first.' };
    p.history.describe(id, { name: c.name === undefined ? b.name : c.name, archivedAt: c.archived === undefined ? b.archivedAt : c.archived ? b.archivedAt ?? ctx.now.toISOString() : null });
    return { kind: 'ok' };
}

/** Up to which seq each branch on the way to the root is part of this one. */
function path(p: Ports, b: BranchRecord): Map<string, number> {
    const out = new Map<string, number>();
    for (let x: BranchRecord | null = b, upTo = b.head; x; x = x.parentId ? p.history.branch(x.parentId) : null) { out.set(x.id, upTo); upTo = Math.min(upTo, x.forkSeq ?? 0); }
    return out;
}
const LINES = 20;
/** What the branch being played and another one have after they part: their next lines, and what is different now, as the player's character can tell. */
export function compareBranches(ctx: Context, p: Ports, storyId: string, id: string): BranchDiff | null {
    const role = p.stories.role(storyId, ctx.accountId), there = mine(p, storyId, id);
    if (!role || !there) return null;
    const here = p.history.currentBranch(storyId), a = path(p, here), b = path(p, there), seq = Math.max(0, ...[...a].filter(([x]) => b.has(x)).map(([x, n]) => Math.min(n, b.get(x)!)));
    const side = (x: BranchRecord) => {
        const s = stateAt(p, x.id), own = s.lines.filter(l => l.seq > seq), v = memberView(s, role === 'owner');
        const names = new Map([...v.world.entities, ...v.world.places].map(e => [e.id, e.name])), facts = new Map<string, string>();
        if (v.scene?.at) facts.set('Time', v.scene.at); else if (v.world.minute !== null) facts.set('Time', String(v.world.minute));
        if (v.scene?.place) facts.set('Place', v.scene.place.name);
        for (const e of v.world.entities) { const at = e.kind === 'item' ? e.holder : e.place; facts.set(`${e.kind}:${e.id}:${e.name}`, (at && names.get(at)) || ''); }
        return { facts, lines: own.length, next: own.slice(0, LINES).map(l => ({ role: l.role, text: p.history.revision(l.revision)?.text ?? '' })) };
    };
    const h = side(here), t = side(there), name = (k: string) => k.split(':').slice(2).join(':') || k;
    const facts = [...new Set([...h.facts.keys(), ...t.facts.keys()])].filter(k => h.facts.get(k) !== t.facts.get(k)).map(k => ({ what: name(k), kind: k === 'Time' ? 'time' as const : k === 'Place' ? 'place' as const : k.startsWith('actor:') ? 'person' as const : 'thing' as const, here: h.facts.get(k) ?? null, there: t.facts.get(k) ?? null }));
    return { here: { lines: h.lines, next: h.next }, there: { lines: t.lines, next: t.next }, facts };
}

export type AgainResult = { kind: 'not-found' } | { kind: 'refused'; reason: string } | { kind: 'conflict' } | { kind: 'busy' } | { kind: 'stale'; head: number; branchId: string } | { kind: 'ready'; text: string; expectedHead: string };
/**
 * Make room for another reply to the turn this reply answers: a branch from just before it, made current. The caller then
 * sends the same words as a turn with the same command id, so asking twice makes one branch and one reply. If no reply
 * comes of it, the story goes back to where it was (the discard does that, in one step).
 */
export function anotherReply(ctx: Context, p: Ports, storyId: string, occurrence: string, c: { commandId: string; expectedHead: string }, publish: Publish): AgainResult {
    const role = p.stories.role(storyId, ctx.accountId);
    if (!role) return { kind: 'not-found' };
    if (role === 'viewer') return { kind: 'refused', reason: 'Viewers cannot change the story.' };
    const { current, target, fresh, seq } = bind(p, storyId, c.expectedHead), from = target ?? current;
    const command = { principal: ctx.accountId, key: c.commandId, digest: canonical({ again: occurrence }) }, known = target && p.history.receipt(command.principal, target.id, command.key, command.digest);
    if (known?.kind === 'conflict') return known;
    if (!known) {
        if (p.turns.running(storyId)) return { kind: 'busy' };
        if (!fresh) return staleOf(current);
    }
    const turn = p.history.events(from.id).map(turnOf).find(t => t?.body.reply.occurrence === occurrence);
    if(turn && fixedCampaignReply(p,storyId,from.id,p.library.instance(storyId),turn.seq,occurrence))
        return {kind:'refused',reason:'This line was supplied by the campaign.'};
    const said = turn && stateAt(p, from.id).lines.find(l => l.occurrence === turn.body.player.occurrence);
    if (!turn || !said) return known ? { kind: 'refused', reason: 'That turn is not in the story any more.' } : { kind: 'not-found' };
    const r = p.history.forkCommand({ storyId, sourceId: from.id, expectedHead: seq, atSeq: turn.seq - 1, newId: p.ids.next(), now: ctx.now.toISOString(), command, makeCurrent: true, again: true });
    if (r.kind === 'stale') return staleOf(current);
    if (r.kind === 'conflict') return r;
    if (r.kind === 'forked' && r.delivery) publish(storyId)(r.delivery);
    const b = r.kind === 'forked' ? r.branch : p.history.branch(r.branchId)!;
    return { kind: 'ready', text: p.history.revision(said.revision)!.text, expectedHead: headText(b.forkSeq!, b.id) };
}

/** The newest change a person made by hand, if nothing came after it: what "Undo" undoes, or does again. */
export function lastChange(p: Ports, b: BranchRecord): { seq: number; what: 'change' | 'edit' | 'delete'; redo: boolean } | null {
    const what = (e: HistoryEvent | null) => (e?.body.type === 'module' && !e.body.work ? 'change' as const : e?.body.type === 'revision.added' ? 'edit' as const : e?.body.type === 'occurrence.deleted' ? 'delete' as const : null);
    // Reading an edited reply again follows the edit by itself: the edit is still the last thing a person did.
    let e = b.head ? p.history.eventAt(b.id, b.head) : null;
    while (e && e.body.type === 'event.corrected' && e.body.revision !== undefined && e.seq > 1) e = p.history.eventAt(b.id, e.seq - 1);
    // What the story was started with is not something done in it: taking that back would leave a story with nobody in it.
    const start = e?.seq === 2 ? p.history.eventAt(b.id, 1)?.body : null;
    if (e && e.seq <= (p.library.instance(b.storyId)?.boundary ?? 0)) return null;
    if (!e || (start?.type === 'modules.changed' && start.action === 'set' && start.bundle.length > 1)) return null;
    let redo = false, x: HistoryEvent | null = e;
    while (x?.body.type === 'event.undone' && !x.body.work) { redo = !redo; x = p.history.eventAt(b.id, x.body.seq); }
    const w = what(x);
    return w && { seq: e.seq, what: w, redo };
}
