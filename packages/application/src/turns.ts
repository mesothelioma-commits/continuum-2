// A player's turn, from the accepted message to one commit (P08.3, docs/TURN-CONTRACT.md). The Director drafts, reads
// and checks; the draft's changes are staged on a copy; then text, changes, what a person should look at, the turn's
// account of itself and the work that follows go into history in one transaction, only if the branch is still where the
// turn began. Anything that stops the turn before that commits nothing and keeps the draft.
import { invariants, replay, runtime, InvalidEvent, type Context, type Role } from '@cn2/core';
import { CATALOG } from '@cn2/modules';
import { commitChange, maybeCheckpoint, parseHead, type ChangeResult, type Publish } from './change.ts';
import type { Background, Director, Draft, Finding, Scene, StoryLine } from './director.ts';
import type { DiscardReason, JobSpec, Ports, Provider, ReviewRecord, StoredEvent, TurnExtras } from './ports.ts';
import { firstUnread, readTurns, trackJob } from './read-queue.ts';
import { readKey, sceneAt } from './scene.ts';
import { atCommit } from './decisions.ts';
import { afterTurn, stageTurn } from './stage.ts';

/** Background work recorded with each committed turn (the outbox): a note on it, written by the worker. */
export const turnJobs = (attemptId: string): JobSpec[] => [{ workKey: `turn-note:${attemptId}`, kind: 'turn-note', payload: { attemptId } }];
export { TRIES, trackJob, type TrackPayload } from './read-queue.ts';
export type WorkPayload = Readonly<{ work: Background; attemptId: string; revision: string }>;
export const workJobs = (due: readonly Background[], attemptId: string, revision: string): JobSpec[] =>
    due.map(work => ({ workKey: `work:${work}:${attemptId}:${revision}`, kind: 'work', payload: { work, attemptId, revision } satisfies WorkPayload }));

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

export type ReviewOf = Readonly<{ traceKey?: string; storyId: string; branchId: string; occurrence: string | null; revision: string | null; source: string }>;
export const reviewsOf = (p: Ports, of: ReviewOf, findings: readonly Finding[], now: string): ReviewRecord[] =>
    findings.map(finding => ({ id: p.ids.next(), ...of, status: 'open', finding, createdAt: now, closedAt: null }));

/** The scene just after a turn, before it is stored: what decides which background work it calls for. */
export function sceneAfter(scene: Scene, world: Scene['state']['world'], reply: string, ids: { player: string; playerRevision: string; reply: string; replyRevision: string }, p: Ports): Scene {
    const seq = scene.head + 1, talk: StoryLine[] = [...scene.lines, { occurrence: ids.player, revision: ids.playerRevision, role: 'player', text: scene.player, seq }, { occurrence: ids.reply, revision: ids.replyRevision, role: 'reply', text: reply, seq }];
    const state = { ...scene.state, seq, world, lines: [...scene.state.lines, ...talk.slice(-2).map(l => ({ occurrence: l.occurrence, revision: l.revision, role: l.role, seq }))] };
    return sceneAt(p, { storyId: scene.storyId, branchId: scene.branchId, seq, player: scene.player, attemptId: scene.attemptId }, { state, talk, events: scene.events });
}

/**
 * Run an accepted turn to its one outcome. Only the Director and the commit decide it: once the commit is stored, a
 * failure to deliver or checkpoint never discards it (A03); open pages catch up from the stored event.
 */
export async function runAttempt(p: Ports, writer: Provider | Director, storyId: string, attemptId: string, playerText: string, publish: (e: StoredEvent) => void, signal: AbortSignal): Promise<'committed' | 'discarded'> {
    const director = 'stream' in writer ? plainWriter(writer) : writer;
    const deliver = (e: StoredEvent | null) => { if (e) try { publish(e); } catch { /* a page that misses it reads it from the stream */ } };
    const now = () => p.clock.now().toISOString();
    let done: StoredEvent;
    try {
        const a = p.turns.attempt(attemptId);
        if (!a) throw new Error('unknown attempt');
        const base = sceneAt(p, { storyId, branchId: a.branchId, seq: a.baseHead, player: playerText, attemptId });
        // An untouched, already tracked transcript cannot have a stale read.
        const pending = !director.open && base.settings.track && base.events.some(({ body }) =>
            body.type === 'revision.added' || body.type === 'event.corrected' ||
            (body.type === 'turn.committed' && body.tracked === false)) && firstUnread(p,storyId,a.branchId,readTurns(base.events,base.state),base.head);
        const scene = pending ? { ...base,deferTracking:true } : base;
        // A draft is shown as it is written only where nobody else reads along: what it holds is not checked yet.
        const shown = () => director.open || p.stories.members(storyId) === 1;
        const draft = await director.turn({ ...scene, allowTrackingHandoff: true }, signal, piece => { if (shown()) deliver(p.turns.token(storyId, attemptId, piece)); });
        const trace = director.open ? undefined : { key: attemptId, storyId, createdAt: now(), trace: draft.trace };
        if (draft.kind === 'stopped') {
            deliver(p.turns.discard(storyId, attemptId, draft.reason, { message: draft.message, text: draft.reason === 'withheld' ? '' : draft.text, ...(trace ? { trace } : {}) }));
            return 'discarded';
        }
        const ids = { event: p.ids.next(), player: p.ids.next(), playerRevision: p.ids.next(), reply: p.ids.next(), replyRevision: p.ids.next() };
        const { jobs, extras } = director.open ? { jobs: [], extras: { text: draft.text } } : settle(p, director, scene, draft, ids, now());
        done = p.turns.commit(storyId, attemptId, ids, now(), [...turnJobs(attemptId), ...jobs], { ...extras, draft: draft.draft });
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
