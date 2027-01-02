// Reading saved replies for what they changed (P08.3): after a failure, when a draft is kept, or when a line of a turn
// is edited. What was read replaces the turn's changes in place, with the turn's own state before it, so an edit
// changes what it changed once. A reading that failed, or that the story takes only in part, never replaces changes
// that were read before. Oldest first: a turn waits while one before it is still to be read.
import { asItStands, before, canonical, effective, replay, validate, InvalidEvent, type Context, type EventBody, type HistoryEvent, type ModuleEvent, type Operation } from '@cn2/core';
import { CATALOG } from '@cn2/modules';
import { maybeCheckpoint, type Publish } from './change.ts';
import { finishTracking } from './turn-timing.ts';
import { atCommit } from './decisions.ts';
import type { Director, Finding, Trace, ReadDecision } from './director.ts';
import type { CommandKey, Commit, JobRecord, Ports } from './ports.ts';
import { aiSettings, readKey, sceneAt } from './scene.ts';
import { afterTurn, priorSpeech, stageTurn } from './stage.ts';
import { stateAt } from './state.ts';
import { TRIES, trackJob, type TrackPayload } from './read-queue.ts';
import { reviewsOf, sceneAfter, workJobs } from './turn-support.ts';
import type { Handler } from './worker.ts';

import { firstUnread, lineage, readTurns, toRead, type ReadTurn } from './read-queue.ts';
export { firstUnread, readTurns, toRead, type ReadTurn } from './read-queue.ts';

/** After an edit, a restore or an undo: the turns whose text is no longer the text their changes came from. */
export function rereadJobs(p: Ports, storyId: string, branchId: string, events: readonly HistoryEvent[], body: EventBody) {
    if (!aiSettings(p, storyId).track) return [];
    const seq = (events.at(-1)?.seq ?? 0) + 1, had = new Set(toRead(events, stateAt(p, branchId)).map(t => `${t.seq}:${t.now}`));
    const all: HistoryEvent[] = [...events, { seq, id: 'next', body }];
    return toRead(all, replay(CATALOG, all)).filter(t => !had.has(`${t.seq}:${t.now}`)).map(t => trackJob(branchId, { occurrence: t.body.reply.occurrence, revision: t.now, at: seq, n: 1 }));
}

/** The engine's own principal in command receipts: a piece of work commits once, whatever happens to its worker. */
const ENGINE = 'engine';
/** Commit background work at the branch's head now. The caller has checked that no reply is being written. */
export function commitWork(p: Ports, publish: Publish, storyId: string, branchId: string, job: Pick<JobRecord, 'workKey'>, body: EventBody, extra: Partial<Commit>): boolean {
    const b = p.history.branch(branchId)!, command: CommandKey = { principal: ENGINE, key: job.workKey, digest: job.workKey };
    const r = p.history.commit({ branchId, expectedHead: b.head, eventId: p.ids.next(), body, actorId: null, now: p.clock.now().toISOString(), command, announce: p.history.currentBranch(storyId).id === branchId, ...extra });
    if (r.kind === 'committed') {
        maybeCheckpoint(p, branchId, r.seq);
        if (r.delivery) try { publish(storyId)(r.delivery); } catch { /* read from the stream later */ }
    }
    return r.kind === 'committed' || r.kind === 'duplicate';
}
/** Open pages look again: what waits for the owner changed and the history did not. */
export function refresh(p: Ports, publish: Publish, storyId: string, branchId: string): void {
    const b = p.history.currentBranch(storyId);
    if (b.id === branchId) publish(storyId)(p.turns.refresh(storyId, branchId, b.head));
}
/** Wait until no reply is being written, so work never makes the player's turn stale. */
export async function whenIdle(p: Ports, storyId: string, signal: AbortSignal): Promise<void> {
    signal.throwIfAborted();
    while (p.turns.running(storyId)) {
        await new Promise<void>(resolve => {
            const done = () => { clearTimeout(timer); signal.removeEventListener('abort', done); resolve(); };
            const timer = setTimeout(done, 250);
            signal.addEventListener('abort', done, { once: true });
        });
        signal.throwIfAborted();
    }
}
export const later = (p: Ports, seconds: number): string => new Date(p.clock.now().getTime() + seconds * 1000).toISOString();

type TrackJob = TrackPayload & { again?: boolean };
export function trackHandler(director: Director, publish: Publish): Handler {
    return async (p, job, _beat, signal) => {
        const x = job.payload as TrackJob, branchId = job.branchId ?? '', storyId = p.history.branch(branchId)?.storyId;
        if (!storyId) return { reason: 'no branch' };
        try { return await read(p, job, x, storyId, branchId, signal); }
        catch (e) {
            if (signal.aborted) throw e;
            const active = readTurns(p.history.events(branchId),stateAt(p,branchId));
            if (!active.some(t => t.body.reply.occurrence === x.occurrence && t.now === x.revision))
                return { reason:'superseded during extraction' };
            // An error of the engine's own: told to a person once, never tried in a circle.
            const why = `Reading this reply for changes failed: ${e instanceof Error ? e.message.slice(0, 200) : 'unknown error'}.`;
            p.direction.record(reviewsOf(p, { storyId, branchId, occurrence: x.occurrence, revision: x.revision, source: 'tracking', traceKey: job.workKey }, [{ kind: 'untracked', why, quote: '', ops: [], cites: [] }], p.clock.now().toISOString()), null);
            refresh(p, publish, storyId, branchId);
            return { failed: why };
        }
    };
    async function read(p: Ports, job: JobRecord, x: TrackJob, storyId: string, branchId: string, signal: AbortSignal): ReturnType<Handler> {
        const look = () => { const events = p.history.events(branchId), turns = readTurns(events, stateAt(p, branchId)); return { events, turns, turn: turns.find(t => t.body.reply.occurrence === x.occurrence && t.now === x.revision) }; };
        const at = look(), turn = at.turn;
        if (!turn) return { reason: 'superseded: the reply was changed or taken out' };
        if (turn.from === turn.now && !x.again) return { reason: 'read already' };
        if (!x.again && !aiSettings(p, storyId).track) return { reason: 'reading replies for changes is turned off' };
        const branches=lineage(p,branchId);
        // A correction by hand can retain the same text and revision key.
        // Compare the actual correction and any new changes to the pre-turn history.
        const unchanged = (next:ReturnType<typeof look>) => {
            if(!next.turn || next.turn.from!==turn.from || next.turn.seq!==turn.seq ||
                (!x.again && !aiSettings(p,storyId).track)) return false;
            if(next.events.length===at.events.length) return true;
            return next.events.slice(at.events.length).every(({body:b})=>
                !('seq' in b && typeof b.seq==='number' && b.seq<=turn.seq) &&
                b.type!=='revision.added');
        };
        const first = firstUnread(p, storyId, branchId, at.turns, turn.seq - 1);
        if (first) return { defer: { until: later(p, 5), reason: `waits for the turn at ${first.seq} to be read` } };

        const text = (id: string) => p.history.revision(id)?.text ?? '';
        const player = text(turn.player), reply = text(turn.reply), had = turn.from !== null, now = () => p.clock.now().toISOString();
        const of = { storyId, branchId, occurrence: x.occurrence, revision: turn.now, source: 'tracking', traceKey: job.workKey };
        const scene = sceneAt(p, { storyId, branchId, seq: turn.seq - 1, player, attemptId: turn.body.attemptId }, before(CATALOG, at.events, turn.seq));
        const kept = had ? ' What it changed before stays as it was.' : '';
        let trace:Trace={steps:[],manifest:null,edits:[],notes:[]};
        const audit=(result:ReadDecision['result'],extra:Partial<ReadDecision>={})=>({
            key:job.workKey,storyId,createdAt:now(),trace:{...trace,decision:{
                branch:branchId,occurrence:x.occurrence,revision:turn.now,parent:x.parent??turn.body.attemptId,
                mode:known?'restored' as const:x.handoff && x.n===1?'handoff' as const:x.again?'manual' as const:'queued' as const,
                result,...extra
            }}
        });
        const giveUp = (why: string, held: Finding[] = [],result:ReadDecision['result']='unresolved') => {
            p.direction.record([],audit(result));
            const earlier = p.direction.reviews(storyId,null).filter(r => r.branchId === branchId &&
                r.occurrence === x.occurrence && r.revision === turn.now);
            const pending: Finding[] = [...held,{ kind:'untracked',why:why+kept,quote:'',ops:[],cites:[] }];
            const fresh = pending.filter(f => !earlier.some(r => canonical(r.finding) === canonical(f)));
            if (fresh.length) {
                p.direction.record(reviewsOf(p,of,fresh,now()),null);
                refresh(p,publish,storyId,branchId);
            }
            return { failed:why };
        };
        let speechCarry: number | undefined;
        let ops: Operation[], events: ModuleEvent[], findings: Finding[] = [], world = scene.state.world;
        const known = x.again ? null : sameWords(p, at.events, turn, player, reply);
        if (known) ({ ops, events, speechCarry } = known);
        else {
            const got = await director.track({ ...scene, retryFormat: x.n > 1, trackerRetry: !!x.trackerRetry, requireTrackingHandoff: !!x.handoff && x.n === 1 }, reply, signal);
            signal.throwIfAborted();
            trace=got.trace;
            p.direction.record([],audit("pending"));
            // A failed or partially refused extraction can also enqueue retries or
            // reviews. Fence those writes just like a successful correction.
            if (!unchanged(look())) { p.direction.record([],audit("stale")); return { reason:"superseded during extraction" }; }
            if (got.kind === 'unread') {
                if (x.trackerRetry || !got.retry || x.n >= TRIES) return giveUp(`Reading this reply for changes failed${x.n > 1 ? ` ${x.n} times` : ''}: ${got.why}.`);
                p.direction.record([],audit('retry'));
                const next = trackJob(branchId, { ...x, parent:job.workKey,n: x.n + 1, trackerRetry:got.trace.steps.findLast(s=>s.role==='extract')?.receipt?.finish==='length' });
                p.jobs.add([x.again ? { ...next, workKey: `${next.workKey}:${job.workKey}` } : next], branchId, now(), later(p, x.n * 20));
                return { failed: `${got.why}; tried again shortly` };
            }
            // Deferred extraction must respect the same disputed wording as inline extraction.
            const conflicts = p.direction.reviews(storyId,'open').filter(r => branches.has(r.branchId) && r.occurrence === x.occurrence &&
                r.revision === turn.now && r.finding.kind === 'conflict');
            const disputed: Finding[] = [];
            const candidates = got.candidates.filter(c => {
                if (!conflicts.some(r => r.finding.quote.includes(c.quote) || c.quote.includes(r.finding.quote))) return true;
                disputed.push({ kind:'held',why:'The words this rests on contradict the story. Decide that first.',quote:c.quote,ops:[c.op],cites:[] });
                return false;
            });
            const newId = () => p.ids.next(), staged = stageTurn(scene, reply, candidates, [...got.findings,...disputed], newId);
            const clockEffects = (events: readonly ModuleEvent[]) => canonical(events.filter(e => e.type.startsWith('clock.')).map(({type,data}) => ({type,data})));
            // A disputed retry must not erase the engine's timing or offer it again as an extra advance.
            if (!had && (turn.body.events || turn.body.speechCarry !== undefined) &&
                (turn.body.speechCarry !== staged.speechCarry ||
                    clockEffects(turn.body.events ?? []) !== clockEffects(staged.events)) &&
                [...got.findings,...disputed,...staged.refused].some(f => f.ops.some(o => o.kind.startsWith('clock.')))) {
                return giveUp('The new reading disputed the clock. The previous timing stays in place. Check the reply before reading it again.');
            }
            // Changes read before are replaced whole or not at all; "nothing changed" counts only when said outright.
            if (had && (got.partial || staged.refused.length || got.findings.length || disputed.length)) {
                const previous = effective(at.events).corrected.get(turn.seq)?.operations ?? turn.body.ops ?? [];
                const pending = staged.ops.filter(op => !previous.some(old => canonical(old) === canonical(op)));
                const why = (staged.refused[0] ?? got.findings[0] ?? disputed[0])?.why ?? 'A change was unknown or its quote was missing.';
                const held: Finding[] = pending.length ? [{ kind:'held',quote:reply,ops:pending,cites:[],
                    why:'These changes were held because another change from the same reply was refused. Check them against what already happened.' }] : [];
                return giveUp(`The reply was read again, but the story refused part of what it changed (${why}).`,held,"stage_refused");
            }
            if (had && !got.candidates.length && !got.nothing) return giveUp('The reply was read again, but no changes could be read from it.');
            const after = afterTurn(scene.state.bundle, staged.world, newId, scene.state.world);
            if (had && turn.from) {
                const prior=effective(at.events).corrected.get(turn.seq)?.operations??turn.body.ops??[];
                const [p0,r0]=turn.from.split('|');
                const stillSays=(id:string|undefined,line:string)=>{
                    const old=id && text(id).trim();
                    return !!old && line.includes(old);
                };
                // Compare the complete staged set, including automatic consequences.
                // Each matching operation can account for only one prior occurrence.
                // A manual reread may replace one supported interval with
                // another amount. An unrelated operation cannot stand in for it.
                const retime=x.again && !got.nothing &&
                    prior.filter(op=>op.kind==='clock.advance').length===1 &&
                    candidates.filter(c=>c.op.kind==='clock.advance').length===1 &&
                    staged.ops.filter(op=>op.kind==='clock.advance').length===1;
                const identity=(op:Operation)=>retime && op.kind==='clock.advance'?op.kind:canonical(op);
                const counts=new Map<string,number>();
                for(const op of [...staged.ops,...after.ops]){
                    const key=identity(op);
                    counts.set(key,(counts.get(key)??0)+1);
                }
                const removed=prior.filter(old=>{
                    const key=identity(old), left=counts.get(key)??0;
                    if(!left)return true;
                    counts.set(key,left-1);
                    return false;
                });
                // Same-revision retraction, an appended aside, or a remaining
                // explicit duration cannot erase independently accepted changes.
                if(removed.length && (turn.now===turn.from ||
                    (stillSays(p0,player) && stillSays(r0,reply)) ||
                    (got.nothing && removed.some(op=>op.kind==='clock.advance') &&
                        /\b(?:wait(?:ed|s)?|spent|took|lasted|later|passed)\b[^.!?\n]{0,60}\b(?:minute|hour|day)s?\b/i.test(player+'\n'+reply))))
                    return giveUp('The earlier reading still has supporting words. Check the changes before removing them.');
            }
            speechCarry = staged.speechCarry ?? (had || turn.body.speechCarry !== undefined ? priorSpeech(scene) : undefined);
            ops = [...staged.ops, ...after.ops]; events = [...staged.events, ...after.events]; world = after.world;
            findings = [...got.findings, ...disputed, ...staged.refused];
        }

        await whenIdle(p, storyId, signal);
        const then = look();
        if (!unchanged(then)) {
            p.direction.record([],audit('stale'));
            return { reason: 'superseded while it was read' };
        }
        let body: Extract<EventBody, { type: 'event.corrected' }> = { type: 'event.corrected', seq: turn.seq, operations: ops, events, ...(speechCarry !== undefined ? { speechCarry } : {}), revision: turn.now };
        const prior=effective(then.events).corrected.get(turn.seq);
        const previous=prior?.events ?? turn.body.events ?? [];
        const timing=atCommit(scene,events,speechCarry,findings.length,ops.length,previous);
        try {
            validate(CATALOG, then.events, body);
            // Replay validates the stored events, but cannot move the timestamp
            // of a later call or recalculate another accepted speech remainder.
            if (had || previous.length || turn.body.speechCarry!==undefined) {
                const carry=prior?.speechCarry??turn.body.speechCarry??timing.carryIn;
                const changed=timing.carryOut!==carry;
                if(timing.net || changed) for(const e of asItStands(then.events)){
                    const b=e.body;
                    if(e.seq<=turn.seq || (b.type!=='turn.committed' && b.type!=='module')) continue;
                    if(changed && b.type==='turn.committed' && b.tracked!==false && b.speechCarry!==undefined)
                        throw new InvalidEvent('a later turn already spent or carried dialogue time');
                    if(timing.net && b.events?.some(ev=>/^(phone\.|schedule\.due|clock\.set|travel\.)/.test(ev.type)))
                        throw new InvalidEvent('a later event depends on the saved clock');
                    if(b.events?.some(ev=>ev.type==='clock.began'||ev.type==='clock.set'))break;
                }
            }
        }
        catch (e) {
            if (!(e instanceof InvalidEvent)) throw e;
            if (had || turn.body.events || turn.body.speechCarry !== undefined) return giveUp(`The reply as it is now no longer fits what came after it (${e.message}).`,[],"replay_conflict");
            findings.push({ kind: 'held', why: `These changes do not fit what came after this reply: ${e.message}`, quote: '', ops, cites: [] });
            body = { type:'event.corrected', seq:turn.seq, revision:turn.now, operations: [], events: [] };
            world = scene.state.world;
        }
        // The work that follows a turn follows its first reading, if it is still the newest.
        const lines = { player: turn.body.player.occurrence, playerRevision: turn.player, reply: x.occurrence, replyRevision: turn.reply };
        const due = !had && then.turns.at(-1)?.seq === turn.seq && scene.settings.background ? director.due(sceneAfter(scene, world, reply, lines, p), reply, body.operations ?? []) : [];
        const settled = p.direction.reviews(storyId, 'open').filter(r => r.branchId===branchId && r.occurrence === x.occurrence &&
            r.finding.kind !== 'conflict' && (r.revision===turn.now || r.source==='tracking')).map(r => r.id);
        const decision=audit(body.events!==events?'replay_conflict':had?'replaced':findings.length?'held':'applied',
            atCommit(scene,body.events??[],body.speechCarry,findings.length,body.operations?.length??0,previous,events));
        const done = commitWork(p, publish, storyId, branchId, job, body, { expectedHead:then.events.at(-1)?.seq??0,trace:decision, reviews: reviewsOf(p, of, findings, now()), closeReviews: { ids: settled, status: 'settled' }, jobs: workJobs(due, turn.body.attemptId, turn.now) });
        if (!done) p.direction.record([],audit("commit_conflict"));
        else if (!had && !x.again && decision.trace.decision.result!=='replay_conflict')
            finishTracking(p,storyId,turn.body.attemptId);
        return done ? {} : { failed: 'the story changed as it was written' };
    }
}

/** What the same words changed when they were read before: an edit undone or restored brings its own changes back, without a model. */
function sameWords(p: Ports, events: readonly HistoryEvent[], turn: ReadTurn, player: string, reply: string): { speechCarry: number | undefined; ops: Operation[]; events: ModuleEvent[] } | null {
    const read: Array<{ speechCarry: number | undefined; key: string; ops: Operation[]; events: ModuleEvent[] }> = [];
    if (turn.body.events && turn.body.tracked !== false) read.push({ speechCarry:turn.body.speechCarry, key: readKey(turn.body.player.revision, turn.body.reply.revision), ops: turn.body.ops ?? [], events: turn.body.events });
    for (const e of events) if (e.body.type === 'event.corrected' && e.body.seq === turn.seq && e.body.revision && e.body.events) read.push({ speechCarry:e.body.speechCarry, key: e.body.revision, ops: e.body.operations ?? [], events: e.body.events });
    // An earlier turn read again since would have changed what these were planned on; validate() decides whether they still fit.
    const k = read.reverse().find(r => { const [a, b] = r.key.split('|') as [string, string]; return p.history.revision(a)?.text === player && p.history.revision(b)?.text === reply; });
    return k ? { speechCarry:k.speechCarry, ops: [...k.ops], events: [...k.events] } : null;
}

export type AskResult = { kind: 'not-found' } | { kind: 'refused'; reason: string } | { kind: 'queued' };
/** Read a reply again because a person asked: as many times as they ask. */
export function askToRead(ctx: Context, p: Ports, storyId: string, occurrence: string): AskResult {
    const role = p.stories.role(storyId, ctx.accountId);
    if (!role) return { kind: 'not-found' };
    if (role === 'viewer') return { kind: 'refused', reason: 'Viewers cannot change the story.' };
    if (p.direction.settings(storyId)?.practice) return { kind: 'refused', reason: 'This is a practice story: no AI reads its replies.' };
    const b = p.history.currentBranch(storyId), turn = readTurns(p.history.events(b.id), stateAt(p, b.id)).find(t => t.body.reply.occurrence === occurrence);
    if (!turn) return { kind: 'refused', reason: 'That line is not a reply that is read for changes.' };
    if (p.jobs.pending(b.id, 'track', occurrence)) return { kind: 'queued' };
    const job = trackJob(b.id, { occurrence, revision: turn.now, at: b.head, n: 1 });
    p.jobs.add([{ ...job, workKey: `${job.workKey}:${p.ids.next()}`, payload: { ...(job.payload as TrackPayload), again: true } satisfies TrackJob }], b.id, ctx.now.toISOString());
    return { kind: 'queued' };
}

/** Work a stopped server left half done may have been billed: it is never run again by itself, and a person is told. */
export function settleUnknown(p: Ports): number {
    const list = p.jobs.unknown(['track', 'work']);
    for (const job of list) {
        const storyId = job.branchId ? p.history.branch(job.branchId)?.storyId : undefined;
        if (job.kind === 'track' && storyId) {
            const x = job.payload as TrackJob;
            const saved=p.direction.trace(storyId,job.workKey)?.trace.decision;
            const committed=saved && ['replaced','applied','held'].includes(saved.result);
            const active=readTurns(p.history.events(job.branchId!),stateAt(p,job.branchId!));
            if(!committed && active.some(t=>t.body.reply.occurrence===x.occurrence && t.now===x.revision && (t.now!==t.from || x.again)))
                p.direction.record(reviewsOf(p, { storyId, branchId: job.branchId!, occurrence: x.occurrence, revision: x.revision, source: 'tracking', traceKey: job.workKey }, [{ kind: 'untracked', why: 'The server stopped while this reply was being read for changes. It may have been billed, so it was not read again by itself.', quote: '', ops: [], cites: [] }], p.clock.now().toISOString()), null);
        }
        p.jobs.resolve(job.workKey, 'fail', 'the server stopped while it ran; it may have been billed, so it was not run again');
    }
    return list.length;
}
