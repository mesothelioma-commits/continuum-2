// The durable job worker's loop (P04.4, docs/STATE-MANAGEMENT.md "Replay and workers"). A worker claims a job with a
// lease and a fencing token; only the holder of the current fence can finish it and write its result. A job whose
// lease runs out goes back to the queue if it is safe to run twice, and otherwise becomes "unknown" and waits for
// the owner's decision: work that may have been billed is never repeated automatically.
import { effective } from '@cn2/core';
import type { Derivation, JobRecord, Lease, Ports } from './ports.ts';
import { stateAt } from './state.ts';

export type Handler = (p: Ports, job: JobRecord, heartbeat: () => void, signal: AbortSignal) => Promise<{ derivation?: Derivation; reason?: string; /** Not now: something it needs is not there yet. */ defer?: { until: string; reason: string; counts?: boolean }; /** It ended without its result, and why. */ failed?: string }>;
export type WorkResult = 'idle' | 'completed' | 'failed' | 'deferred' | 'lost';

export class LeaseLost extends Error {}

/** Kinds safe to run again: their only result is a derivation keyed by the job, or (a skip) each step is taken from where the story's clock stands and commits once. */
export const IDEMPOTENT_KINDS = ['turn-note', 'skip'] as const;

export const handlers: Record<string, Handler> = {
    /**
     * A short note about a committed turn, written from the reply's revision active on the branch when it runs, and
     * recording that revision (ce9ebc9 audit A11): an edit queues another note, and a reader can tell a note on replaced
     * text from a current one. Does nothing if the turn was undone or is not in the branch.
     */
    'turn-note': async (p, job) => {
        const { attemptId } = job.payload as { attemptId: string };
        if (!job.branchId) return { reason: 'no branch' };
        const events = p.history.events(job.branchId);
        const { undone } = effective(events);
        const turn = events.find(e => e.body.type === 'turn.committed' && e.body.attemptId === attemptId);
        if (!turn || undone.has(turn.seq) || turn.body.type !== 'turn.committed') return { reason: 'superseded: the turn is not in the branch' };
        const occurrence = turn.body.reply.occurrence;
        const line = stateAt(p, job.branchId).lines.find(l => l.occurrence === occurrence);
        if (!line) return { reason: 'superseded: the reply is not in the branch' };
        const reply = p.history.revision(line.revision)?.text ?? '';
        return { derivation: { workKey: job.workKey, kind: 'turn-note', branchId: job.branchId, ofSeq: turn.seq, text: `Turn at ${turn.seq}: ${reply.slice(0, 60)}`, sourceRevision: line.revision } };
    },
};

export async function workOnce(p: Ports, owner: string, opts: { leaseMs: number; handlers?: Record<string, Handler>; signal?: AbortSignal }): Promise<WorkResult> {
    const hs = opts.handlers ?? handlers;
    p.jobs.expire(p.clock.now(), [...IDEMPOTENT_KINDS]);
    const lease: Lease | null = p.jobs.claim(owner, p.clock.now(), opts.leaseMs, Object.keys(hs));
    if (!lease) return 'idle';
    const heartbeat = () => { if (!p.jobs.renew(lease, p.clock.now(), opts.leaseMs)) throw new LeaseLost('the lease was taken or the job cancelled'); };
    // Work that waits on a model holds its lease for as long as it runs; losing it stops the work.
    const lost = new AbortController();
    const beat = setInterval(() => { try { heartbeat(); } catch { lost.abort(); } }, Math.max(1000, opts.leaseMs / 3));
    try {
        const out = await hs[lease.job.kind]!(p, lease.job, heartbeat, opts.signal ? AbortSignal.any([opts.signal, lost.signal]) : lost.signal);
        if (out.defer) return p.jobs.defer(lease, out.defer.until, out.defer.reason, out.defer.counts) ? 'deferred' : 'lost';
        if (out.failed) return p.jobs.finish(lease, 'failed', out.failed.slice(0, 200)) ? 'failed' : 'lost';
        return p.jobs.finish(lease, 'completed', out.reason ?? null, out.derivation ?? null) ? 'completed' : 'lost';
    } catch (e) {
        if (e instanceof LeaseLost || lost.signal.aborted) return 'lost';
        // A stopping server leaves its work as it is: the lease runs out, and what may have been billed is asked about, never repeated.
        if (opts.signal?.aborted) return 'lost';
        return p.jobs.finish(lease, 'failed', e instanceof Error ? e.message.slice(0, 200) : 'failed') ? 'failed' : 'lost';
    } finally { clearInterval(beat); }
}
