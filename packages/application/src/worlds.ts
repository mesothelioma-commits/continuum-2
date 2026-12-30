import { canonical } from '@cn2/core';
// Worlds several stories are set in (P09.3, docs/WORLD-SIMULATION.md "Shared publication protocol"). A story keeps to
// itself; what the allowlist (public.ts) finds public in its own committed history is published to the world's log, one
// revision a row, never rewritten. Another story takes a publication when its own clock reaches it, as an event of its own
// history by the engine; one that is withdrawn is taken back by another event. Everything here is worked out from the two
// logs and the watermarks, so it can stop anywhere, start again, or start over, and nothing is published or taken twice.
//
// Scarce things: a claim is decided where it is written, at a checked revision of the log, first come first served. The
// decision depends on the log alone, so any story reading the same revision sees the same holder. A claim that lost is
// kept as a conflict and shown to its story's owner; neither story is rewritten.
import { InvalidEvent, before as beforeEvent, effective, plan, runtime, validate, type Context, type EventBody, type HistoryEvent, type ModuleEvent, type Operation, type State } from '@cn2/core';
import { CATALOG, PUBLIC_KINDS, publicParts, serviceListings, type Ask, type PublicPart } from '@cn2/modules';
import { headOf, parseHead, type Publish } from './change.ts';
import type { BranchRecord, Ports, ReviewRecord, WorldChoices, WorldEntry, WorldMember, WorldMode, WorldRecord } from './ports.ts';
import { stateAt } from './state.ts';
import { commitWork, refresh, whenIdle } from './tracking.ts';
import { claimOf, holders, standing, takenBack, type Claim, type Holder } from './world-log.ts';

export { holders, standing, type Holder } from './world-log.ts';

const TRIES = 5, AT_ONCE = 500;
type NewEntry = Omit<WorldEntry, 'rev'>;
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const isListing = (slot: string) => slot.startsWith('service:');

export function askOf(state: Pick<State, 'bundle' | 'world'>): Ask {
    const rt = runtime(CATALOG, state.bundle);
    return {
        sel: <T>(m: string, s: string, ...a: unknown[]) => { const x = rt.active.get(m); return x ? x.def.selectors[s]!(state.world[m] as never, ...a) as T : null; },
        slice: <T>(m: string) => (rt.active.has(m) ? state.world[m] as T : null),
    };
}
/** The story's date and time; null without a clock that has them. */
export const clockOf = (s: Pick<State, 'bundle' | 'world'>): string | null => { try { return askOf(s).sel<string>('clock', 'at'); } catch { return null; } };

// ---- what a story publishes --------------------------------------------------------------------------------------

type Found = { event: HistoryEvent; undone: boolean; parts: Array<PublicPart & { slot: string }>; at: string };
const byEngine = (e: HistoryEvent) => (e.body.type === 'module' || e.body.type === 'event.undone') && e.body.work === 'world';
/** The event a change is about in the end: an undo's or a correction's target, through any undos in between. */
function root(e: HistoryEvent, bySeq: ReadonlyMap<number, HistoryEvent>): HistoryEvent | undefined {
    let x: HistoryEvent | undefined = e;
    while (x && (x.body.type === 'event.undone' || x.body.type === 'event.corrected')) x = bySeq.get(x.body.seq);
    return x;
}
/** The public parts of what happened in the events after `from`, and of any earlier event (after `since`) those changed, as they stand now. */
function found(p: Ports, b: BranchRecord, events: readonly HistoryEvent[], since: number, from: number, log: readonly WorldEntry[]): Found[] {
    const bySeq = new Map(events.map(e => [e.seq, e])), seqs = new Set(events.filter(e => e.seq > from).flatMap(e => { const r = root(e, bySeq); return r && r.seq > since ? [r.seq] : []; }));
    const { undone, corrected } = effective(events), plainly = !undone.size && !corrected.size;
    const at = (seq: number) => (plainly || seq > events.length ? stateAt(p, b.id, Math.min(seq, b.head)) : beforeEvent(CATALOG, events, seq + 1).state);
    return [...seqs].sort((x, y) => x - y).flatMap((seq): Found[] => {
        const event = bySeq.get(seq)!;
        if (byEngine(event) || (event.body.type !== 'module' && event.body.type !== 'turn.committed')) return [];
        const gone = undone.has(seq), ops = gone ? [] : corrected.get(seq)?.operations ?? event.body.ops ?? [];
        if (!ops.some(o => PUBLIC_KINDS.has(o.kind))) return [{ event, undone: gone, parts: [], at: '' }];
        const after = at(seq), before = at(seq - 1);
        const parts = publicParts(ops, { before: askOf(before), after: askOf(after), asker: user => askerOf(events, log, user, seq) });
        return [{ event, undone: gone, parts: parts.map(x => ({ ...x, slot: String(x.index) })), at: clockOf(after) ?? '' }];
    });
}
/** The story whose person last wrote in under this name, if it was another story's. */
function askerOf(events: readonly HistoryEvent[], log: readonly WorldEntry[], user: string, upTo: number): string | null {
    const byId = new Map(log.map(e => [e.id, e]));
    for (const e of [...events].reverse()) {
        if (e.seq > upTo || e.body.type !== 'module' || !e.body.took) continue;
        const x = byId.get(e.body.took.id);
        if (x?.op?.kind === 'media.use' && String((x.op.payload as { by: string }).by).toLowerCase() === user.toLowerCase()) return x.storyId;
    }
    return null;
}
const CREATES = new Set(['place.create', 'business.add', 'resident.add', 'work.add']);

/** The rows that bring the log up to date with this branch's history, decided against `log` as it stands. */
function toPublish(p: Ports, m: WorldMember, b: BranchRecord, events: readonly HistoryEvent[], log: readonly WorldEntry[]): NewEntry[] {
    const now = p.clock.now().toISOString(), all = [...log], out: NewEntry[] = [], withheld = new Set(m.choices.withheld ?? []);
    const mine = new Map<string, WorldEntry[]>();
    for (const e of standing(log)) if (e.storyId === m.storyId) mine.set(e.eventId, [...(mine.get(e.eventId) ?? []), e]);
    const base = { storyId: m.storyId, branchId: b.id, writer: m.writer, recordedAt: now };
    const add = (x: Omit<NewEntry, 'id' | 'conflict' | 'deps' | keyof typeof base>) => {
        const rev = (all.at(-1)?.rev ?? 0) + 1, c = claimOf(x), holding = (key: string) => holders(all).get(key.toLowerCase());
        let conflict: number | null = null;
        if (c && !c.release) { const h = holding(c.resource); if (h && h.storyId !== m.storyId) conflict = h.rev; }
        // Taking back a release, when another story has claimed the thing since: the thing stays theirs.
        const back = x.previous === null ? undefined : all.find(e => e.rev === x.previous), old = back && claimOf(back);
        if (x.kind === 'withdrawal' && old?.release) { const h = holding(old.resource); if (h && h.storyId !== m.storyId) conflict = h.rev; }
        const deps = x.kind === 'fact' && x.entity && !CREATES.has(x.op!.kind) ? standing(all).filter(e => e.entity === x.entity && e.storyId !== m.storyId && CREATES.has(e.op!.kind)).map(e => e.rev).slice(0, 4) : [];
        const e: NewEntry = { ...base, ...x, id: p.ids.next(), conflict, deps };
        all.push({ ...e, rev }); out.push(e);
    };
    const withdraw = (e: WorldEntry) => add({ kind: 'withdrawal', eventId: e.eventId, slot: e.slot, at: e.at, op: null, text: `Withdrawn: ${e.text}`, entity: e.entity, audience: e.audience, previous: e.rev });
    for (const f of found(p, b, events, m.sinceSeq, m.publishedSeq, log)) {
        const had = (mine.get(f.event.id) ?? []).filter(e => f.undone || !isListing(e.slot)), want = f.parts.filter(x => !withheld.has(`${f.event.id}:${x.slot}`));
        for (const e of had) if (!want.some(x => x.slot === e.slot)) withdraw(e);
        for (const x of want) {
            const e = had.find(h => h.slot === x.slot);
            if (e && same(e.op, x.op) && e.audience === (x.to ?? null)) continue;
            add({ kind: 'fact', eventId: f.event.id, slot: x.slot, at: f.at, op: x.op, text: x.text, entity: x.entity, audience: x.to ?? null, previous: e?.rev ?? null });
        }
    }
    // The services this story runs, as they stand at its head: a new row when one is new or has changed.
    const last = events.at(-1);
    if (last && last.seq > m.sinceSeq) {
        const s = stateAt(p, b.id), at = clockOf(s) ?? '', plain = (o: Operation) => { const { stamp: _, ...rest } = o.payload as { stamp?: number }; return rest; }, still = standing(all);
        for (const x of serviceListings(askOf(s), m.storyId, 0)) {
            const had = still.findLast(e => e.storyId === m.storyId && isListing(e.slot) && e.entity === x.entity);
            if (!had || !same(plain(had.op!), plain(x.op))) add({ kind: 'fact', eventId: last.id, slot: x.entity!, at, op: x.op, text: x.text, entity: x.entity, audience: null, previous: null });
        }
    }
    return out;
}

// ---- what a story takes ------------------------------------------------------------------------------------------

type Taken = { seq: number; undone: boolean };
/** Publications this branch has taken, and which of those stand. */
function takenIn(events: readonly HistoryEvent[]): Map<string, Taken> {
    const { undone } = effective(events), out = new Map<string, Taken>();
    for (const e of events) if (e.body.type === 'module' && e.body.took) out.set(e.body.took.id, { seq: e.seq, undone: undone.has(e.seq) });
    return out;
}
const horizon = (m: WorldMember, w: WorldRecord) => (m.mode === 'alternate' ? m.atRev! : w.revision);
/** What others publish that this branch may read and has not taken: due now, and still ahead of its clock. */
function offered(m: WorldMember, events: readonly HistoryEvent[], log: readonly WorldEntry[]): WorldEntry[] {
    const own = new Set(events.map(e => e.id)), taken = takenIn(events), declined = new Set(m.choices.declined ?? []);
    return standing(log).filter(e => e.conflict === null && !own.has(e.eventId) && !taken.has(e.id) && !declined.has(e.id)
        && (e.audience === null || e.audience === m.storyId) && !(m.mode === 'readonly' && e.storyId === m.storyId))
        .sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : a.rev - b.rev));
}
const DATED = new Set(['city.event', 'city.news', 'city.report', 'resident.note']);
/** When the next thing this branch will be told of happens, after `now`: a skip ahead stops there. */
export function nextArrival(p: Ports, branchId: string, events: readonly HistoryEvent[], now: string): string | null {
    const m = p.worlds.member(branchId), w = m && p.worlds.get(m.worldId);
    if (!m || !w || w.paused) return null;
    return offered(m, events, p.worlds.log(w.id, horizon(m, w))).find(e => e.at > now)?.at ?? null;
}
/** A publication as this story's engine applies it, saying where it came from. */
function arriving(e: WorldEntry): Operation {
    const from = e.writer ?? 'another story', o = e.op!, extra = DATED.has(o.kind) ? { at: e.at, from } : o.kind === 'city.claim' ? { from, chat: e.storyId, rank: e.rev } : o.kind === 'media.serviceList' ? { stamp: e.rev } : {};
    return { ...o, payload: { ...(o.payload as object), ...extra } };
}
/** Why there is nothing to do for it here: it is so already, or it is over. */
function already(e: WorldEntry, a: Ask, now: string): string | null {
    const x = e.op!.payload as { name?: string; title?: string; until?: string; place?: string }, low = (t: unknown) => String(t).toLowerCase(), have = (m: string, sel: string, name: unknown) => (a.sel<Array<{ name: string }>>(m, sel) ?? []).some(r => low(r.name) === low(name));
    switch (e.op!.kind) {
        case 'place.create': return have('place', 'all', x.name) ? 'it is here already' : null;
        case 'business.add': return have('business', 'all', x.name) ? 'it is here already' : null;
        case 'resident.add': return have('resident', 'all', x.name) ? 'they live here already' : null;
        case 'work.add': return have('work', 'jobs', x.title) ? 'it is here already' : null;
        case 'hours.close': return x.until && x.until <= now ? 'it is over' : null;
        case 'hours.reopen': { const f = a.sel<{ id: string } | object>('place', 'find', x.place, 'payload.place'); return f && 'id' in f && !a.sel('hours', 'closedAt', f.id, now) ? 'it is open here' : null; }
        default: return null;
    }
}
type Try = { ops: Operation[]; events: ModuleEvent[]; world: State['world']; kept?: string } | { why: string };
function tryTake(p: Ports, s: Pick<State, 'bundle' | 'world'>, e: WorldEntry, now: string): Try {
    const a = askOf(s), kept = already(e, a, now);
    if (kept) return { ops: [], events: [], world: s.world, kept };
    const r = plan(CATALOG, s.bundle, s.world, { ops: [arriving(e)], role: 'system', actorId: null, newId: () => p.ids.next() });
    return r.ok ? { ops: [...r.ops], events: [...r.events], world: r.world } : { why: r.errors.map(x => x.message).join('; ') };
}
/** What it waits for: other publications it follows from, that have not arrived. */
const waitsFor = (e: WorldEntry, log: readonly WorldEntry[], arrived: ReadonlySet<string>, own: ReadonlySet<string>) => e.deps.map(d => log.find(x => x.rev === d)).filter(x => x && !arrived.has(x.id) && !own.has(x.eventId)).map(x => x!.text);

// ---- keeping a branch and its world in step -----------------------------------------------------------------------

export type Sync = Readonly<{ published: number; taken: number; withdrawn: number; more: boolean }>;
/** One branch: publish what is new in it, take back what was withdrawn, take what its clock has reached. The caller has checked that no reply is being written. */
export function syncBranch(p: Ports, publish: Publish, branchId: string): Sync | null {
    let m = p.worlds.member(branchId), w = m && p.worlds.get(m.worldId), b = p.history.branch(branchId);
    if (!m || !w || !b || w.paused) return null;
    let events = p.history.events(branchId), published = 0;
    if (m.mode === 'shared' && m.publishedSeq < b.head) {
        for (let i = 0; ; i++) {
            const rows = toPublish(p, m, b, events, p.worlds.log(w.id));
            const rev = p.worlds.publish({ worldId: w.id, expectedRev: w.revision, rows, branchId, publishedSeq: b.head });
            if (rev !== null) { published = rows.length; break; }
            // Another story published in between: look again at the world as it is now.
            w = p.worlds.get(w.id)!;
            if (w.paused || i === TRIES) return null;
        }
        w = p.worlds.get(w.id)!; m = p.worlds.member(branchId)!;
    }
    const upTo = horizon(m, w), log = p.worlds.log(w.id, upTo), gone = takenBack(log), byId = new Map(log.map(e => [e.id, e])), told = new Set(m.choices.told ?? []), tell: ReviewRecord[] = [];
    const say = (e: WorldEntry, why: string, ops: Operation[] = []) => {
        if (told.has(e.id)) return;
        told.add(e.id);
        tell.push({ id: p.ids.next(), storyId: b!.storyId, branchId, occurrence: null, revision: null, status: 'open', source: 'world', finding: { kind: 'conflict', why, quote: e.text, ops, cites: [] }, createdAt: p.clock.now().toISOString(), closedAt: null });
    };
    for (const e of log) if (e.conflict !== null && e.branchId === branchId && !gone.has(e.rev)) {
        const c = claimOf(e) ?? claimOf(log.find(x => x.rev === e.previous) ?? e), by = log.find(x => x.rev === e.conflict)?.writer ?? 'Another story';
        if (c) say(e, `${by} claimed "${c.resource}" first in this world. Let it go here, or keep this story apart from the world.`, [{ kind: 'city.claim', schema: 1, payload: { resource: c.resource, release: true } }]);
    }
    let withdrawn = 0, taken = 0, head = b.head;
    const step = (key: string, body: EventBody) => { if (!commitWork(p, publish, b!.storyId, branchId, { workKey: `world:${key}` }, body, {})) return false; head = p.history.branch(branchId)!.head; events = p.history.events(branchId); return true; };
    for (const [id, t] of [...takenIn(events)].reverse()) {
        const e = byId.get(id);
        if (!e || t.undone || !gone.has(e.rev)) continue;
        const body: EventBody = { type: 'event.undone', seq: t.seq, work: 'world' };
        // What the story has since built on it stands in the way: a person decides, nothing is forced.
        try { validate(CATALOG, events, body); } catch (x) { if (!(x instanceof InvalidEvent)) throw x; say(e, `This was withdrawn by the story it came from, but this story has built on it: ${x.message}`); continue; }
        if (!step(`${id}:back`, body)) return null;
        withdrawn++;
    }
    let state = stateAt(p, branchId), more = false;
    const now = clockOf(state), refused = new Set<string>(), arrived = new Set([...takenIn(events)].filter(([, t]) => !t.undone).map(([id]) => id)), own = new Set(events.map(e => e.id));
    for (let moved = now !== null; moved;) {
        moved = false;
        for (const e of offered(m, events, log)) {
            if (e.at > now! || refused.has(e.id) || waitsFor(e, log, arrived, own).length) continue;
            if (taken >= AT_ONCE) { more = true; break; }
            const r = tryTake(p, state, e, now!);
            if ('why' in r) { refused.add(e.id); continue; }
            if (!step(e.id, { type: 'module', ops: r.ops, events: r.events, work: 'world', took: { id: e.id, rev: e.rev, ...(r.kept ? { kept: r.kept } : {}) } })) return null;
            state = { ...state, world: r.world }; arrived.add(e.id); taken++; moved = true;
        }
        if (more) break;
        // Something that did not fit may fit now that other things have arrived.
        if (moved) refused.clear();
    }
    if (tell.length) { p.direction.record(tell, null); refresh(p, publish, b.storyId, branchId); }
    p.worlds.ack(branchId, head, upTo);
    p.worlds.save({ ...p.worlds.member(branchId)!, syncedSeq: more ? -1 : head, readRev: upTo, choices: { ...m.choices, ...(told.size ? { told: [...told] } : {}) } });
    return { published, taken, withdrawn, more };
}

/** Every branch that is behind, until none is: the world worker's whole job. Safe to stop and to run again. */
export async function syncWorlds(p: Ports, publish: Publish, signal: AbortSignal): Promise<number> {
    let done = 0;
    const stuck = new Set<string>();
    for (let next = p.worlds.behind(); next.length && done < 10_000;) {
        for (const id of next) {
            const b = p.history.branch(id);
            if (!b) continue;
            await whenIdle(p, b.storyId, signal);
            if (syncBranch(p, publish, id)) done++; else stuck.add(id);
        }
        next = p.worlds.behind().filter(x => !stuck.has(x));
    }
    return done;
}

// ---- use cases ----------------------------------------------------------------------------------------------------

export type WorldResult<T = object> = { kind: 'not-found' } | { kind: 'refused'; reason: string } | { kind: 'stale' } | ({ kind: 'ok' } & T);
const NOT_YOURS = 'Only the story\'s owner decides which world it is part of.';
const no = (reason: string) => ({ kind: 'refused' as const, reason });
const ownWorld = (ctx: Context, p: Ports, id: string) => { const w = p.worlds.get(id); return w && w.ownerId === ctx.accountId ? w : null; };

export function createWorld(ctx: Context, p: Ports, name: string): WorldRecord {
    const id = p.ids.next();
    p.worlds.create({ id, name, ownerId: ctx.accountId, createdAt: ctx.now.toISOString() });
    return p.worlds.get(id)!;
}
export const listWorlds = (ctx: Context, p: Ports): WorldRecord[] => p.worlds.listFor(ctx.accountId);
export function pauseWorld(ctx: Context, p: Ports, id: string, paused: boolean): WorldRecord | null {
    const w = ownWorld(ctx, p, id);
    if (!w) return null;
    if (w.paused !== paused) p.worlds.pause(id, paused);
    return p.worlds.get(id);
}
export type WorldAt = Readonly<{ world: WorldRecord; revision: number; facts: Array<{ rev: number; at: string; text: string; writer: string | null; entity: string | null; storyId: string }>; claims: Holder[]; conflicts: Array<{ rev: number; text: string; writer: string | null; with: number }> }>;
/** The world as it was at a revision: the same for whoever asks, whenever they ask. What was sent to one story alone is left out. */
export function worldAt(ctx: Context, p: Ports, id: string, revision?: number): WorldAt | null {
    const world = ownWorld(ctx, p, id);
    if (!world) return null;
    const upTo = Math.min(revision ?? world.revision, world.revision), log = p.worlds.log(id, upTo), now = standing(log);
    return {
        world, revision: upTo, facts: now.filter(e => e.audience === null && e.conflict === null).map(e => ({ rev: e.rev, at: e.at, text: e.text, writer: e.writer, entity: e.entity, storyId: e.storyId })),
        claims: [...holders(log).values()], conflicts: now.filter(e => e.conflict !== null).map(e => ({ rev: e.rev, text: e.text, writer: e.writer, with: e.conflict! })),
    };
}

export type JoinInput = Readonly<{ worldId: string; mode: WorldMode; writer: string | null; from: 'now' | 'start'; atRev?: number | undefined }>;
/** Put the story's current branch in a world, or change how it is part of the one it is in. */
export function setWorld(ctx: Context, p: Ports, storyId: string, x: JoinInput): WorldResult {
    const role = p.stories.role(storyId, ctx.accountId);
    if (!role) return { kind: 'not-found' };
    if (role !== 'owner') return no(NOT_YOURS);
    if (p.direction.settings(storyId)?.practice) return no('This is a practice story: nothing of it goes into another.');
    const run = p.library.instance(storyId);
    if(!run && p.library.campaignWorld(x.worldId)) return no('Start a compatible campaign to join that world.');
    if(run?.test) return no('Playtests are isolated.');
    if(run) {
        const template=p.library.campaign(ctx.accountId,run.id,run.version);
        if(!template?.world.shared || !p.library.worldMatches(ctx.accountId,x.worldId,p.library.digest(canonical(template.world)))) return no('Incompatible campaign world.');
    }
    const w = ownWorld(ctx, p, x.worldId);
    if (!w) return { kind: 'not-found' };
    const b = p.history.currentBranch(storyId), was = p.worlds.member(b.id);
    if (!clockOf(stateAt(p, b.id))) return no('A shared world needs a story whose clock has a date. Update the clock module first.');
    if (was && was.worldId !== w.id) return no('This story is part of another world. Leave that one first.');
    if (was?.mode === 'alternate' && x.mode === 'shared') return no('This is a timeline of its own. Merge it to share again.');
    if (x.atRev !== undefined && (x.mode !== 'alternate' || x.atRev > w.revision)) return no(x.mode === 'alternate' ? 'The world has not come that far.' : 'Only a timeline of its own stays at one revision.');
    const since = was ? was.sinceSeq : x.from === 'start' ? 0 : b.head;
    p.worlds.save({
        branchId: b.id, storyId, worldId: w.id, mode: x.mode, atRev: x.mode === 'alternate' ? x.atRev ?? was?.readRev ?? w.revision : null, writer: x.writer,
        // Read-only for a while, then shared: what happened meanwhile stays private.
        sinceSeq: was && was.mode !== 'shared' && x.mode === 'shared' ? b.head : since, publishedSeq: was && was.mode !== 'shared' && x.mode === 'shared' ? b.head : was?.publishedSeq ?? since, syncedSeq: -1, readRev: was?.readRev ?? 0,
        choices: was?.choices ?? {}, joinedAt: was?.joinedAt ?? ctx.now.toISOString(),
    });
    return { kind: 'ok' };
}
/** Leave the world. What the story took stays part of it; what it published stays in the world, unless it is taken back. */
export function leaveWorld(ctx: Context, p: Ports, storyId: string, takeBack: boolean): WorldResult {
    const role = p.stories.role(storyId, ctx.accountId);
    if (!role) return { kind: 'not-found' };
    if (role !== 'owner') return no(NOT_YOURS);
    const b = p.history.currentBranch(storyId), m = p.worlds.member(b.id);
    if (!m) return { kind: 'ok' };
    if (takeBack && !withdrawAll(p, m, b, () => true)) return no('This world is paused, or busy. Try again in a moment.');
    p.worlds.leave(b.id);
    return { kind: 'ok' };
}
/** Withdraw this story's standing publications that `which` picks. */
function withdrawAll(p: Ports, m: WorldMember, b: BranchRecord, which: (e: WorldEntry) => boolean): boolean {
    for (let i = 0; i <= TRIES; i++) {
        const w = p.worlds.get(m.worldId)!, rows = standing(p.worlds.log(w.id)).filter(e => e.storyId === m.storyId && which(e))
            .map((e): NewEntry => ({ id: p.ids.next(), kind: 'withdrawal', storyId: m.storyId, branchId: b.id, writer: m.writer, eventId: e.eventId, slot: e.slot, at: e.at, op: null, text: `Withdrawn: ${e.text}`, entity: e.entity, audience: e.audience, deps: [], previous: e.rev, conflict: null, recordedAt: p.clock.now().toISOString() }));
        if (!rows.length) return true;
        if (p.worlds.publish({ worldId: w.id, expectedRev: w.revision, rows, branchId: b.id, publishedSeq: m.publishedSeq }) !== null) return true;
        if (w.paused) return false;
    }
    return false;
}

export type WorldLine = { at: string; text: string; from: string | null };
export type StoryWorld = Readonly<{
    world: { id: string; name: string; revision: number; paused: boolean }; mode: WorldMode; atRev: number | null; writer: string | null;
    /** For the owner alone: what lies ahead is in here. */
    own?: { taken: WorldLine[]; waiting: Array<WorldLine & { why: string }>; ahead: WorldLine[]; published: WorldLine[]; conflicts: WorldLine[] };
}>;
/** How a story stands to its world; null in `world` when it is in none. */
export function storyWorld(ctx: Context, p: Ports, storyId: string): { world: StoryWorld | null } | null {
    const role = p.stories.role(storyId, ctx.accountId);
    if (!role) return null;
    const b = p.history.currentBranch(storyId), m = p.worlds.member(b.id), w = m && p.worlds.get(m.worldId);
    if (!m || !w) return { world: null };
    const basic = { world: { id: w.id, name: w.name, revision: w.revision, paused: w.paused }, mode: m.mode, atRev: m.atRev, writer: m.writer };
    if (role !== 'owner') return { world: basic };
    const events = p.history.events(b.id), log = p.worlds.log(w.id, horizon(m, w)), s = stateAt(p, b.id), now = clockOf(s) ?? '', took = takenIn(events), byId = new Map(log.map(e => [e.id, e]));
    const line = (e: WorldEntry): WorldLine => ({ at: e.at, text: e.text, from: e.writer }), arrived = new Set([...took].filter(([, t]) => !t.undone).map(([id]) => id)), own = new Set(events.map(e => e.id)), left = offered(m, events, log);
    return { world: { ...basic, own: {
        taken: [...took].filter(([, t]) => !t.undone).slice(-50).flatMap(([id]) => (byId.has(id) ? [line(byId.get(id)!)] : [])),
        waiting: left.filter(e => e.at <= now).slice(0, 50).map(e => { const deps = waitsFor(e, log, arrived, own), r = deps.length ? null : tryTake(p, s, e, now); return { ...line(e), why: deps.length ? `waits for: ${deps.join('; ')}` : r && 'why' in r ? r.why : 'on its way' }; }),
        ahead: left.filter(e => e.at > now).slice(0, 50).map(line),
        published: standing(log).filter(e => e.storyId === storyId && e.conflict === null).slice(-100).map(line),
        conflicts: standing(log).filter(e => e.storyId === storyId && e.conflict !== null).map(e => ({ ...line(e), from: log.find(x => x.rev === e.conflict)?.writer ?? null })),
    } } };
}

// ---- merging a timeline back ----------------------------------------------------------------------------------------

export type Settle = 'mine' | 'theirs';
export type MergeConflict = Readonly<{ about: string; mine: string[]; theirs: string[]; ways: readonly Settle[] }>;
export type MergePreview = Readonly<{ head: string; revision: number; publishes: WorldLine[]; arrives: WorldLine[];
    /** What the story's other line published after this one left it: withdrawn by the merge. */
    withdraws: WorldLine[]; conflicts: MergeConflict[] }>;
type Plan = MergePreview & { m: WorldMember; b: BranchRecord; declined: Map<string, string[]>; withheld: Map<string, string[]>; others: Set<string> };

function mergePlan(p: Ports, storyId: string): Plan | { why: string } {
    const b = p.history.currentBranch(storyId), m = p.worlds.member(b.id), w = m && p.worlds.get(m.worldId);
    if (!m || !w) return { why: 'This story is in no shared world.' };
    if (m.mode !== 'alternate') return { why: 'Only a timeline of its own can be merged.' };
    const events = p.history.events(b.id), own = new Set(events.map(e => e.id)), log = p.worlds.log(w.id), now = standing(log);
    const mine = found(p, b, events, m.sinceSeq, m.sinceSeq, log).flatMap(f => f.parts.map(x => ({ ...x, key: `${f.event.id}:${x.slot}`, at: f.at })));
    const other = now.filter(e => e.storyId === storyId && !own.has(e.eventId)), since = now.filter(e => e.storyId !== storyId && e.rev > m.atRev! && e.conflict === null && e.audience === null), held = holders(log);
    const declined = new Map<string, string[]>(), withheld = new Map<string, string[]>(), conflicts: MergeConflict[] = [];
    for (const about of [...new Set(mine.flatMap(x => (x.entity ? [x.entity] : [])))]) {
        const ours = mine.filter(x => x.entity === about), claim = ours.some(x => x.op.kind === 'city.claim');
        if (claim) {
            const last = ours.at(-1)!.op.payload as Claim, h = held.get(last.resource.toLowerCase());
            if (last.release || !h || h.storyId === storyId) continue;
            // Something scarce is held once: the world's holder stands.
            conflicts.push({ about, mine: ours.map(x => x.text), theirs: [`${h.writer ?? 'another story'} holds it`], ways: ['theirs'] });
        } else {
            const theirs = since.filter(e => e.entity === about && !ours.some(x => same(x.op, e.op)));
            if (!theirs.length) continue;
            conflicts.push({ about, mine: ours.map(x => x.text), theirs: theirs.map(e => e.text), ways: ['mine', 'theirs'] });
            declined.set(about, theirs.map(e => e.id));
        }
        withheld.set(about, ours.map(x => x.key));
    }
    const line = (e: WorldEntry): WorldLine => ({ at: e.at, text: e.text, from: e.writer });
    return { head: headOf(b), revision: w.revision, publishes: mine.map(x => ({ at: x.at, text: x.text, from: m.writer })), arrives: since.map(line), withdraws: other.map(line), conflicts, m, b, declined, withheld, others: new Set(other.map(e => e.id)) };
}
const shown = (x: Plan): MergePreview => ({ head: x.head, revision: x.revision, publishes: x.publishes, arrives: x.arrives, withdraws: x.withdraws, conflicts: x.conflicts });
/** What bringing this timeline back into the shared world would do. Nothing is written. */
export function previewMerge(ctx: Context, p: Ports, storyId: string): WorldResult<{ preview: MergePreview }> {
    const role = p.stories.role(storyId, ctx.accountId);
    if (!role) return { kind: 'not-found' };
    if (role !== 'owner') return no(NOT_YOURS);
    const x = mergePlan(p, storyId);
    return 'why' in x ? no(x.why) : { kind: 'ok', preview: shown(x) };
}
/** Merge, exactly as previewed: at the same head and the same revision, with every conflict settled, or not at all. */
export function mergeTimeline(ctx: Context, p: Ports, storyId: string, c: { expectedHead: string; revision: number; settle: Readonly<Record<string, Settle>> }): WorldResult {
    const role = p.stories.role(storyId, ctx.accountId);
    if (!role) return { kind: 'not-found' };
    if (role !== 'owner') return no(NOT_YOURS);
    const x = mergePlan(p, storyId);
    if ('why' in x) return no(x.why);
    if (c.expectedHead !== x.head || c.revision !== x.revision || !parseHead(c.expectedHead) || p.turns.running(storyId)) return { kind: 'stale' };
    const open = x.conflicts.filter(k => { const s = c.settle[k.about]; return !s || !k.ways.includes(s); });
    if (open.length) return no(`Settle these first: ${open.map(k => k.about).join(', ')}.`);
    if (x.others.size && !withdrawAll(p, x.m, x.b, e => x.others.has(e.id))) return no('This world is paused, or busy. Try again in a moment.');
    // The story has one line in the world at a time: any other goes its own way from here.
    for (const o of p.worlds.members(x.m.worldId)) if (o.storyId === storyId && o.branchId !== x.b.id && o.mode === 'shared') p.worlds.save({ ...o, mode: 'alternate', atRev: o.readRev });
    const pickOf = (way: Settle, from: ReadonlyMap<string, string[]>) => x.conflicts.filter(k => c.settle[k.about] === way).flatMap(k => from.get(k.about) ?? []);
    const choices: WorldChoices = { ...x.m.choices, declined: [...(x.m.choices.declined ?? []), ...pickOf('mine', x.declined)], withheld: [...(x.m.choices.withheld ?? []), ...pickOf('theirs', x.withheld)] };
    p.worlds.save({ ...x.m, mode: 'shared', atRev: null, syncedSeq: -1, choices });
    return { kind: 'ok' };
}
