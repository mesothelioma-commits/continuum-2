// Shared ordering for a new reply and background re-reads.
import { effective, type EventBody, type HistoryEvent, type State } from '@cn2/core';
import type { JobSpec, Ports } from './ports.ts';
import { aiSettings, readKey } from './scene.ts';

/** Reading a saved reply for what it changed. `at` is the head that asked for it, `n` which of the three tries this is. */
export const TRIES = 3;
export type TrackPayload = Readonly<{ occurrence: string; revision: string; at: number; n: number; parent?:string; handoff?: boolean; trackerRetry?: boolean }>;
export const trackJob = (branchId: string, x: TrackPayload): JobSpec => ({ workKey: `track:${branchId}:${x.occurrence}:${x.at}:${x.n}`, kind: 'track', payload: x });
type TurnBody = Extract<EventBody, { type: 'turn.committed' }>;
export type ReadTurn = Readonly<{
    seq: number; body: TurnBody;
    /** The revisions of its two lines active now. */
    player: string; reply: string;
    /** Those two as one key, and the key its changes were read from (null: never read). */
    now: string; from: string | null;
}>;
/** Every turn on the branch whose changes are read from its text, with both its lines still there, oldest first. */
export function readTurns(events: readonly HistoryEvent[], state: Pick<State, 'lines'>): ReadTurn[] {
    const { undone, corrected } = effective(events), active = new Map(state.lines.map(l => [l.occurrence, l.revision])), out: ReadTurn[] = [];
    // Only a wording revision of the already tracked reply inherits its read.
    // Edits to either side and explicit later reads still invalidate the link.
    const roots=new Map<string,string>();
    for(const e of events){
        const b=e.body;
        if(b.type==='revision.added' && b.rewriteFrom && !undone.has(e.seq))
            roots.set(b.revision,roots.get(b.rewriteFrom)??b.rewriteFrom);
    }
    for (const e of events) {
        const b = e.body;
        if (b.type !== 'turn.committed' || undone.has(e.seq) || !(b.events || b.tracked === false)) continue;
        const player = active.get(b.player.occurrence), reply = active.get(b.reply.occurrence);
        if (!player || !reply) continue;
        const own = b.events && b.tracked !== false ? readKey(b.player.revision, b.reply.revision) : null, fix = corrected.get(e.seq);
        // A correction by hand is a person's word on the text as it was then: it counts as read from it.
        const now=readKey(player,reply), from=fix ? fix.revision ?? own ?? readKey(b.player.revision,b.reply.revision) : own;
        out.push({seq:e.seq,body:b,player,reply,now,from:from===readKey(player,roots.get(reply)??reply)?now:from});
    }
    return out;
}
export const toRead = (events: readonly HistoryEvent[], state: Pick<State, 'lines'>): ReadTurn[] => readTurns(events, state).filter(t => t.now !== t.from);
/** Reviews from a sibling branch never exhaust this branch. */
export function lineage(p:Ports, branch:string): Set<string>{
    const ids=new Set<string>();
    for(let b=p.history.branch(branch);b&&!ids.has(b.id);b=b.parentId?p.history.branch(b.parentId):null) ids.add(b.id);
    return ids;
}
/** Queue the oldest unread turn, including one inherited on a fork. */
export function firstUnread(p: Ports, storyId: string, branchId: string, turns: readonly ReadTurn[], seq: number): ReadTurn | null {
    if (!aiSettings(p, storyId).track) return null;
    // One given up on holds nothing back, until a person asks for it again.
    const asked = (x: ReadTurn) => p.jobs.pending(branchId, 'track', x.body.reply.occurrence);
    // Load exhausted attempts once per scan. Re-reading the entire review log for
    // every earlier failure made long queues quadratic in database reads.
    let exhausted: Set<string> | undefined;
    let branches:Set<string>|undefined;
    const t = turns.find(x => {
        if (x.seq > seq || x.now === x.from) return false;
        branches??=lineage(p,branchId);
        exhausted ??= new Set(p.direction.reviews(storyId,null).filter(r => branches!.has(r.branchId) && r.finding.kind === 'untracked')
            .map(r => r.occurrence + ':' + r.revision));
        return !exhausted.has(x.body.reply.occurrence + ':' + x.now) || asked(x);
    });
    if (!t) return null;
    if (!asked(t)) {
        const job = trackJob(branchId, { occurrence: t.body.reply.occurrence, revision: t.now, at: p.history.branch(branchId)!.head, n: 1 });
        p.jobs.add([{ ...job, workKey: `${job.workKey}:${p.ids.next()}` }], branchId, p.clock.now().toISOString());
    }
    return t;
}
