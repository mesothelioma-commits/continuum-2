// Skip ahead (P09.4, docs/WORLD-SIMULATION.md "Skipping ahead"): a durable job that moves a story's clock a step at a
// time. Each step is one event of the story's history: the clock, whatever came due on the way, and the engine's passes
// as after a turn; then the story and its shared world catch up. A step ends a day on, or sooner where something
// published in the world happens, so that it arrives at its own time. The next step is always taken from where the
// clock stands: a server that stops in the middle goes on from there, and no step is taken twice. A person comes
// first: a skip waits for a reply being written, and ends when anyone has changed the story.
import { canonical, plan, type Context, type HistoryEvent } from '@cn2/core';
import { CATALOG, addMinutes, diffMinutes, pagesRun, timeOf } from '@cn2/modules';
import type { SkipView } from '@cn2/contracts';
import { SKIP, afterWork, bind, engineWork, headText, parseHead, type Publish } from './change.ts';
import type { JobRecord, Ports } from './ports.ts';
import { afterTurn, keepPages } from './stage.ts';
import { stateAt } from './state.ts';
import { commitWork, firstUnread, later, readTurns, whenIdle } from './tracking.ts';
import type { Handler } from './worker.ts';
import { clockOf, nextArrival, syncBranch, type WorldResult } from './worlds.ts';

const DAY = 1440, YEAR = 525_600;
type Payload = Readonly<{ id: string; from: string; to: string; after: number; digest: string; /** See to the character's pages on the way. */ pages?: true }>;
/** Whether there are pages that nobody runs: what a skip can be asked to see to. */
export const pagesToKeep = (world: Readonly<Record<string, unknown>>) => { const m = world['media'] as { outlets?: Record<string, { fans?: unknown }> } | undefined; return !!m && !pagesRun(m) && Object.values(m.outlets ?? {}).some(o => o.fans); };
export const underway = (j: JobRecord | null): j is JobRecord => !!j && ['queued', 'running', 'unknown'].includes(j.state);
const latest = (p: Ports, branchId: string): JobRecord | null => { const l = p.jobs.recent(branchId, [SKIP], 20).map(x => x.job); return l.find(underway) ?? l[0] ?? null; };

export type SkipResult = WorldResult<{ id: string }> | { kind: 'busy' } | { kind: 'conflict' };
/** Ask for a skip of so many minutes, or until a time. The worker does it; the same command twice asks once. */
export function startSkip(ctx: Context, p: Ports, storyId: string, input: { commandId: string; expectedHead: string; until: number | string; pages?: boolean }): SkipResult {
    const role = p.stories.role(storyId, ctx.accountId), no = (reason: string) => ({ kind: 'refused' as const, reason });
    if (!role) return { kind: 'not-found' };
    if (role === 'viewer') return no('Viewers cannot move time.');
    const b = p.history.currentBranch(storyId), id = `${SKIP}:${ctx.accountId}:${storyId}:${input.commandId}`, digest = canonical({ until: input.until, ...(input.pages ? { pages: true } : {}) });
    const had = p.jobs.get(id);
    if (had) return (had.payload as Payload).digest === digest ? { kind: 'ok', id } : { kind: 'conflict' };
    if (p.turns.running(storyId)) return { kind: 'busy' };
    const h = afterWork(p, storyId, parseHead(input.expectedHead));
    if (!h?.branchId || !bind(p, storyId, headText(h.seq, h.branchId)).fresh) return { kind: 'stale' };
    if (underway(latest(p, b.id))) return no('Time is already being skipped. Stop that first, or let it finish.');
    const now = clockOf(stateAt(p, b.id));
    if (!now) return no('The story has no date and time yet. Set its clock first.');
    const to = typeof input.until === 'number' ? addMinutes(now, input.until) : timeOf(input.until), minutes = to === null ? 0 : diffMinutes(now, to);
    if (to === null || minutes < 1) return no('That is not later than it is now in the story.');
    if (minutes > YEAR) return no('A skip is a year at most.');
    p.jobs.add([{ workKey: id, kind: SKIP, payload: { id, from: now, to, after: b.head, digest, ...(input.pages ? { pages: true as const } : {}) } satisfies Payload }], b.id, ctx.now.toISOString());
    return { kind: 'ok', id };
}

/** Stop it where it is. What it has done stays. */
export function stopSkip(ctx: Context, p: Ports, storyId: string): WorldResult {
    const role = p.stories.role(storyId, ctx.accountId);
    if (!role) return { kind: 'not-found' };
    if (role === 'viewer') return { kind: 'refused', reason: 'Viewers cannot move time.' };
    const j = latest(p, p.history.currentBranch(storyId).id);
    if (!underway(j) || !p.jobs.cancel(j.workKey, 'stopped by hand')) return { kind: 'refused', reason: 'No time is being skipped.' };
    return { kind: 'ok' };
}

/** The latest skip on the timeline as it stands, for anyone in the story; `skip` is null if there was none. */
export function readSkip(ctx: Context, p: Ports, storyId: string): { skip: SkipView | null } | null {
    if (!p.stories.role(storyId, ctx.accountId)) return null;
    const b = p.history.currentBranch(storyId), j = latest(p, b.id);
    if (!j) return { skip: null };
    const x = j.payload as Payload, now = clockOf(stateAt(p, b.id)) ?? x.from;
    const state = j.state === 'queued' ? 'waiting' : j.state === 'running' ? 'running' : j.state === 'completed' && !j.reason ? 'done' : 'stopped';
    return { skip: { id: j.workKey, state, from: x.from, to: x.to, now, why: j.reason, before: headText(x.after, b.id), did: didOf(p.history.events(b.id), x.after) } };
}

/** What was seen to on the pages, counted from what the skip's own steps did. */
function didOf(events: readonly HistoryEvent[], after: number): { accepted: number; sent: number; paid: number } {
    const out = { accepted: 0, sent: 0, paid: 0 };
    for (const e of events) if (e.seq > after && e.body.type === 'module' && e.body.work === SKIP) for (const o of e.body.ops) {
        if (o.kind === 'media.answer') out.accepted++; else if (o.kind === 'media.deliver') out.sent++; else if (o.kind === 'money.debt') out.paid++;
    }
    return out;
}

/** Did a person change the story since the skip was asked for? */
const changedSince = (events: readonly HistoryEvent[], after: number) => events.some(e => e.seq > after && !engineWork(e.body));

export function skipHandler(publish: Publish): Handler {
    return async (p, job, beat, signal) => {
        const x = job.payload as Payload, branchId = job.branchId ?? '', storyId = p.history.branch(branchId)?.storyId;
        if (!storyId) return { reason: 'no branch' };
        for (let first = true; ; first = false) {
            // Let requests and other work in between steps; a skip of a year is hundreds of them.
            await new Promise(r => setImmediate(r));
            await whenIdle(p, storyId, signal);
            // From here to the commit nothing else runs. The lease is asked for each time: a skip stopped by hand takes no further step.
            beat();
            if (p.history.currentBranch(storyId).id !== branchId) return { reason: 'another timeline is the current one now' };
            let events = p.history.events(branchId);
            if (changedSince(events, x.after)) return { reason: 'the story was changed meanwhile' };
            if (first) {
                const s = stateAt(p, branchId), unread = firstUnread(p, storyId, branchId, readTurns(events, s), s.seq);
                if (unread) return { defer: { until: later(p, 5), reason: `waits for the turn at ${unread.seq} to be read` } };
                while (syncBranch(p, publish, branchId)?.more);
                events = p.history.events(branchId);
            }
            const s = stateAt(p, branchId), now = clockOf(s);
            if (!now) return { reason: 'the story has no time any more' };
            if (now >= x.to) return {};
            const stop = [x.to, addMinutes(now, DAY), nextArrival(p, branchId, events, now)].filter(t => t !== null).sort()[0]!;
            // A time published with seconds is reached at the next whole minute.
            const minutes = Math.max(1, Math.ceil(diffMinutes(now, stop)));
            const newId = () => p.ids.next(), moved = plan(CATALOG, s.bundle, s.world, { ops: [{ kind: 'clock.advance', schema: 1, payload: { minutes } }], role: 'system', actorId: null, newId });
            if (!moved.ok) return { failed: `Time cannot pass here: ${moved.errors.map(e => e.message).join('; ')}` };
            const kept = x.pages ? keepPages(s.bundle, moved.world, newId) : { ops: [], events: [], world: moved.world }, after = afterTurn(s.bundle, kept.world, newId, s.world);
            const body = { type: 'module' as const, ops: [...moved.ops, ...kept.ops, ...after.ops], events: [...moved.events, ...kept.events, ...after.events], work: SKIP };
            if (!commitWork(p, publish, storyId, branchId, { workKey: `${x.id}:${addMinutes(now, minutes)}` }, body, {})) return { failed: 'the story changed as it was written' };
            while (syncBranch(p, publish, branchId)?.more);
        }
    };
}
