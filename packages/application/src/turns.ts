// A player's turn, from the accepted message to one commit (P08.3, docs/TURN-CONTRACT.md). The Director drafts, reads
// and checks; the draft's changes are staged on a copy; then text, changes, what a person should look at, the turn's
// account of itself and the work that follows go into history in one transaction, only if the branch is still where the
// turn began. Anything that stops the turn before that commits nothing and keeps the draft.
import { invariants, replay, runtime, InvalidEvent, type Context, type Role } from '@cn2/core';
import { CATALOG } from '@cn2/modules';
import { commitChange, maybeCheckpoint, parseHead, type ChangeResult, type Publish } from './change.ts';
import type { Director, Draft, Finding, Scene } from './director.ts';
import type { DiscardReason, JobSpec, Ports, Provider, StoredEvent, TurnExtras } from './ports.ts';
import { firstUnread, readTurns, trackJob } from './read-queue.ts';
import { readKey, sceneAt } from './scene.ts';
import { atCommit } from './decisions.ts';
import { campaignChat } from './launch.ts';
import { beginTiming } from './turn-timing.ts';
import { afterTurn, stageTurn } from './stage.ts';

/** Background work recorded with each committed turn (the outbox): a note on it, written by the worker. */
export const turnJobs = (attemptId: string): JobSpec[] => [{ workKey: `turn-note:${attemptId}`, kind: 'turn-note', payload: { attemptId } }];
export { TRIES, trackJob, type TrackPayload } from './read-queue.ts';
import { reviewsOf, sceneAfter, workJobs } from './turn-support.ts';
export { reviewsOf, sceneAfter, workJobs, type ReviewOf, type WorkPayload } from './turn-support.ts';

/** A plain text provider as a Director: it writes, reads nothing and changes nothing (the mock, for development and tests). */
export function plainWriter(provider: Provider): Director {
    const trace = { manifest: null, steps: [], edits: [], notes: [] };
    return {
        open: true,
        async turn(scene, signal, onText) {
            let text = '';
            for await (const piece of provider.stream(scene.player, signal)) { text += piece; onText(piece); }
            return { kind: 'reply', text, draft: text, candidates: [], tracked: true, retry: false, findings: [], trace };
        },
        track: async () => ({ kind: 'read', candidates: [], findings: [], nothing: true, trace }),
        due: () => [],
        background: async () => ({ kind: 'nothing', why: 'nothing to do', retry: false, waits: false, ambiguous: false, trace }),
    };
}

async function rewriteAttempt(p:Ports,director:Director,base:Scene,attemptId:string,rewrite:string,signal:AbortSignal,timing:ReturnType<typeof beginTiming>) {
    const {storyId,branchId}=base, now=()=>p.clock.now().toISOString();
    // Only refresh the text note. Never plan campaign actions or extract effects here.
    const last=base.lines.at(-1), previous=base.lines.at(-2);
    const turn=last && p.history.eventAt(branchId,last.seq)?.body;
    const stop=(message:string)=>{
        return p.turns.discard(storyId,attemptId,'failed',{message});
    };
    if(!last || last.occurrence!==rewrite || last.role!=='reply' || !previous ||
        turn?.type!=='turn.committed' || turn.reply.occurrence!==rewrite ||
        turn.player.occurrence!==previous.occurrence || p.history.revision(turn.reply.revision)?.source!=='generated')
        return stop('Only the latest generated reply can be rewritten.');
    const read=readTurns(base.events,base.state).find(x=>x.seq===last.seq);
    if((read && read.now!==read.from) || p.jobs.pending(branchId,'track',rewrite))
        return stop('Finish tracking the original reply before rewriting it.');
    const start=sceneAt(p,{storyId,branchId,seq:last.seq-1,player:previous.text,attemptId});
    const writing:Scene={...base,player:previous.text,lines:base.lines.slice(0,-2),resolvedCampaign:true,
        rewriteText:last.text,campaignStart:start.frame.now,settings:{...base.settings,track:false,background:false}};
    timing.lap('scene');
    const draft=await director.turn({...writing,measure:timing.add},signal,()=>{});
    timing.lap('direction');
    const trace=director.open?undefined:{key:attemptId,storyId,createdAt:now(),trace:draft.trace};
    if(signal.aborted || draft.kind==='stopped'){
        return p.turns.discard(storyId,attemptId,signal.aborted?'interrupted':draft.kind==='stopped'?draft.reason:'failed',
            {message:draft.kind==='stopped'?draft.message:'Rewrite stopped.',...(trace?{trace}:{})});
    }
    if(!draft.text.trim() || draft.findings.some(f=>f.kind==='conflict'))
        return stop('The rewrite did not fit the saved scene. The original reply is unchanged.');
    const revision=p.ids.next();
    const job={workKey:'turn-note:'+turn.attemptId+':'+revision,kind:'turn-note',payload:{attemptId:turn.attemptId}};
    timing.lap('validation');
    return p.turns.commit(storyId,attemptId,{event:p.ids.next(),player:previous.occurrence,playerRevision:previous.revision,
        reply:rewrite,replyRevision:revision},now(),[job],{text:draft.text,draft:draft.draft,
        rewrite:{occurrence:rewrite,parent:last.revision},...(trace?{trace}:{})});
}

/**
 * Run an accepted turn to its one outcome. Only the Director and the commit decide it: once the commit is stored, a
 * failure to deliver or checkpoint never discards it (A03); open pages catch up from the stored event.
 */
export async function runAttempt(p: Ports, writer: Provider | Director, storyId: string, attemptId: string, playerText: string, publish: (e: StoredEvent) => void, signal: AbortSignal, rewrite?:string): Promise<'committed' | 'discarded'> {
    const director = 'stream' in writer ? plainWriter(writer) : writer;
    const deliver = (e: StoredEvent | null) => { if (e) try { publish(e); } catch { /* a page that misses it reads it from the stream */ } };
    const now = () => p.clock.now().toISOString();
    let done: StoredEvent;
    const timing=beginTiming(p,storyId,attemptId);
    let tracked=true;
    try {
        const a = p.turns.attempt(attemptId);
        if (!a) throw new Error('unknown attempt');
        const base = sceneAt(p, { storyId, branchId: a.branchId, seq: a.baseHead, player: playerText, attemptId });
        if(rewrite){
            const result=await rewriteAttempt(p,director,base,attemptId,rewrite,signal,timing);
            if(result?.type==='changed') { timing.lap('commit'); timing.saved(false); }
            deliver(result);
            if(result?.type!=='changed')return 'discarded';
            try { maybeCheckpoint(p,a.branchId,a.baseHead+1); } catch { /* saved already */ }
            return 'committed';
        }
        // An untouched, already tracked transcript cannot have a stale read.
        const pending = !director.open && base.settings.track && base.events.some(({ body }) =>
            body.type === 'revision.added' || body.type === 'event.corrected' ||
            (body.type === 'turn.committed' && body.tracked === false)) && firstUnread(p,storyId,a.branchId,readTurns(base.events,base.state),base.head);
        const scene = pending ? { ...base,deferTracking:true } : base;
        timing.lap('scene');
        const routing=director.open ? null : p.models.routingRevision();
        const action = await campaignChat(p,scene,director,signal);
        timing.lap('campaign');
        if(routing!==null && routing!==p.models.routingRevision()) {
            deliver(p.turns.discard(storyId,attemptId,'failed',{message:'AI routing changed. Check the current assignments before retrying.'}));
            return 'discarded';
        }
        if (action==='limit') {
            deliver(p.turns.discard(storyId,attemptId,'limit',{message:'Campaign interpretation paused by the configured provider limit.'}));
            return 'discarded';
        }
        if (signal.aborted || action==='blocked') {
            deliver(p.turns.discard(storyId,attemptId,signal.aborted?'interrupted':'clarify',
                {message:'That action could not be applied to the current scene. Check the latest turn and try again.'}));
            return 'discarded';
        }
        const writing=action?.scene??scene;
        const shown = () => !action && (director.open || p.stories.members(storyId) === 1);
        const draft = await director.turn({ ...writing, measure:timing.add, allowTrackingHandoff: !action }, signal, piece => { if (shown()) deliver(p.turns.token(storyId, attemptId, piece)); });
        timing.lap('direction');
        const trace = director.open ? undefined : { key: attemptId, storyId, createdAt: now(), trace: draft.trace };
        if (draft.kind === 'stopped') {
            deliver(p.turns.discard(storyId, attemptId, draft.reason, { message: draft.message, text: draft.reason === 'withheld' ? '' : draft.text, ...(trace ? { trace } : {}) }));
            return 'discarded';
        }
        const ids = { event: p.ids.next(), player: p.ids.next(), playerRevision: p.ids.next(), reply: p.ids.next(), replyRevision: p.ids.next() };
        if(action) {
            // Do not expose an uncommitted outcome on cancellation, or fall back to a node's script.
            const normalize=(s:string)=>s.trim().toLowerCase().replace(/\s+/g,' ');
            const copy=action.outcomes.some(t=>normalize(t).length>0 && normalize(draft.text).includes(normalize(t)));
            if(signal.aborted || !draft.text.trim() || copy) {
                deliver(p.turns.discard(storyId,attemptId,signal.aborted?'interrupted':'failed',{message:'Narration did not complete. Your action has not been applied.'}));
                return 'discarded';
            }
            const revision=readKey(ids.playerRevision,ids.replyRevision);
            const reviews=reviewsOf(p,{storyId,branchId:scene.branchId,occurrence:ids.reply,revision,source:'turn',traceKey:attemptId},draft.findings,now());
            const due=writing.settings.background ? director.due(sceneAfter(writing,writing.state.world,draft.text,ids,p),draft.text,action.changes.ops??[]) : [];
            const audit=trace && {...trace,trace:{...trace.trace,decision:{
                branch:scene.branchId,occurrence:ids.reply,revision,mode:'inline' as const,result:'applied' as const,
                ...atCommit(scene,action.changes.events??[],undefined,draft.findings.filter(f=>f.kind==='held'||f.kind==='conflict').length,
                    action.changes.ops?.length??0),
            }}};
            timing.lap('validation');
            done=p.turns.commit(storyId,attemptId,ids,now(),[...turnJobs(attemptId),...workJobs(due,attemptId,revision)],
                {...action.changes,text:draft.text,draft:draft.draft,reviews,...(audit?{trace:audit}:{})});
        } else {
            const { jobs, extras } = director.open ? { jobs: [], extras: { text: draft.text } } : settle(p, director, scene, draft, ids, now());
            tracked=scene.settings.track && extras.tracked!==false;
            timing.lap('validation');
            done = p.turns.commit(storyId, attemptId, ids, now(), [...turnJobs(attemptId), ...jobs], { ...extras, draft: draft.draft });
        }
        timing.lap('commit');
        if(done.type==='committed') timing.saved(tracked);
    } catch {
        deliver(p.turns.discard(storyId, attemptId, signal.aborted ? 'interrupted' : 'failed'));
        return 'discarded';
    }
    deliver(done);
    if (done.type !== 'committed') return 'discarded';
    try { const h = parseHead(done.data.head); if (h?.branchId) maybeCheckpoint(p, h.branchId, h.seq); } catch { /* a checkpoint only saves time */ }
    return 'committed';
}

type TurnIds = { event: string; player: string; playerRevision: string; reply: string; replyRevision: string };
/** What a draft's commit carries: its changes, staged; what was held; and the work it calls for. */
function settle(p: Ports, director: Director, scene: Scene, draft: Extract<Draft, { kind: 'reply' }>, ids: TurnIds, now: string): { jobs: JobSpec[]; extras: TurnExtras } {
    const { storyId, branchId } = scene, revision = readKey(ids.playerRevision, ids.replyRevision);
    const review = (f: readonly Finding[]) => reviewsOf(p, { storyId, branchId, occurrence: ids.reply, revision, source: 'turn', ...(scene.attemptId ? {traceKey:scene.attemptId} : {}) }, f, now);
    const pending = scene.deferTracking || !draft.tracked;
    const candidates = pending ? (draft.independentTime ? [draft.independentTime] : []) : draft.candidates;
    const newId = () => p.ids.next(), staged = stageTurn(scene, draft.text, candidates, draft.findings, newId);
    const after = pending ? {ops:[],events:[],world:staged.world} : afterTurn(scene.state.bundle, staged.world, newId, scene.state.world);
    let valid = true;
    let ops = [...staged.ops, ...after.ops], events = [...staged.events, ...after.events], world = after.world;
    const held: Finding[] = [...draft.findings, ...staged.refused];
    try {
        // The immutable scene is already replayed to the attempt's base. A module
        // event neither consults nor edits transcript lines. Recheck all invariants.
        const state = replay(CATALOG, [{ seq: scene.state.seq + 1, id: 'check', body: { type: 'module', ops, events } }],
            { ...scene.state, lines: [] });
        const broken = invariants(runtime(CATALOG, state.bundle), state.world);
        if (broken.length) throw new InvalidEvent(broken.join('; '));
    }
    catch (e) {
        // Planned one by one they were fine; together they are not. The text stands, and a person decides the rest.
        if (!(e instanceof InvalidEvent)) throw e;
        if (staged.ops.length) held.push({ kind: 'held', why: `These changes do not fit together: ${e.message}`, quote: '', ops: candidates.map(c => c.op), cites: [] });
        valid = false; ops = []; events = []; world = scene.state.world;
    }
    const audit=(result:'stage_refused'|'pending'|'applied'|'held'|'unresolved')=>({
        key:scene.attemptId!, storyId,createdAt:now,trace:{...draft.trace,decision:{
            branch:branchId,occurrence:ids.reply,revision,mode:'inline' as const,result,
            ...atCommit(scene,events,valid?staged.speechCarry:undefined,held.filter(f=>f.kind==='held'||f.kind==='conflict').length,
                ops.length,undefined,[...staged.events,...after.events]),
        }}
    });
    if (pending) {
        const firstRead = scene.deferTracking || draft.trackingPending;
        const retry = firstRead || draft.retry;
        const cutoff = !firstRead && draft.trace.steps.findLast(s=>s.role==='extract')?.receipt?.finish === 'length';
        const jobs = retry ? [trackJob(branchId, { occurrence: ids.reply, revision, at: scene.head + 1, n: firstRead ? 1 : 2, ...(draft.trackingPending ? { handoff:true } : {}), ...(cutoff ? {trackerRetry:true} : {}) })] : [];
        return { jobs, extras: { trace:audit(retry?'pending':'unresolved'),text:draft.text, tracked:false, ...(events.length ? { ops, events } : {}),
            ...(valid && staged.speechCarry !== undefined ? { speechCarry:staged.speechCarry } : {}),
            reviews:review(held.filter(f => !(retry && f.kind === 'untracked'))) } };
    }
    const due = scene.settings.background ? director.due(sceneAfter(scene, world, draft.text, ids, p), draft.text, ops) : [];
    return { jobs: workJobs(due, scene.attemptId!, revision), extras: { trace:audit(!valid?'stage_refused':held.some(f=>f.kind==='held'||f.kind==='conflict')?'held':'applied'),text: draft.text, ops, events, ...(valid && staged.speechCarry !== undefined ? { speechCarry:staged.speechCarry } : {}), reviews: review(held) } };
}

/** A stopped draft was never checked for what its reader may not know: in a shared story only the owner sees it. */
export const mayReadDraft = (p: Ports, storyId: string, accountId: string): boolean => p.stories.role(storyId, accountId) === 'owner' || p.stories.members(storyId) === 1;
const KEEPABLE: readonly DiscardReason[] = ['interrupted', 'incomplete', 'failed', 'limit'];
/**
 * Keep a stopped turn's draft as the reply, as it stands (NARRATIVE-INTELLIGENCE "Interrupted generation"). Only a
 * person does this, only while the story is where the turn began; it is then read for changes like any reply (LLM-205).
 */
export function keepDraft(ctx: Context, p: Ports, storyId: string, c: { commandId: string; expectedHead: string; turn: string }, publish: Publish): ChangeResult {
    return commitChange(ctx, p, storyId, {
        commandId: c.commandId, expectedHead: c.expectedHead, digestOf: { keep: c.turn },
        build: (_role: Role, b) => {
            const t = p.turns.status(storyId, ctx.accountId, c.turn);
            if (!t) return { notFound: true };
            if (!mayReadDraft(p, storyId, ctx.accountId)) return { refused: 'That draft was not checked. Only the story\'s owner can keep it.' };
            if (t.status !== 'discarded' || !KEEPABLE.includes(t.reason as DiscardReason) || !t.text.trim()) return { refused: 'That turn has no draft to keep.' };
            if (t.branchId !== b.id || t.baseHead !== b.head) return { refused: 'The story has gone on since that draft was written.' };
            const [player, playerRevision, reply, replyRevision] = [p.ids.next(), p.ids.next(), p.ids.next(), p.ids.next()], revision = readKey(playerRevision, replyRevision);
            return {
                body: { type: 'turn.committed', attemptId: t.attemptId, player: { occurrence: player, revision: playerRevision }, reply: { occurrence: reply, revision: replyRevision }, tracked: false },
                extra: {
                    kept: t.attemptId,
                    occurrences: [{ id: player, role: 'player', authorId: ctx.accountId }, { id: reply, role: 'reply', authorId: null }],
                    revisions: [{ id: playerRevision, occurrence: player, text: t.playerText, source: 'typed', parentId: null }, { id: replyRevision, occurrence: reply, text: t.text.trim(), source: 'generated', parentId: null }],
                    jobs: [...turnJobs(t.attemptId), trackJob(b.id, { occurrence: reply, revision, at: b.head + 1, n: 1 })],
                },
            };
        },
    }, publish);
}
