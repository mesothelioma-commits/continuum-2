// Shared by synchronous turns and asynchronous tracking. Neither depends on the other.
import type { Background, Finding, Scene, StoryLine } from './director.ts';
import type { JobSpec, Ports, ReviewRecord } from './ports.ts';
import { sceneAt } from './scene.ts';

export type WorkPayload = Readonly<{ work: Background; attemptId: string; revision: string }>;
export const workJobs = (due: readonly Background[], attemptId: string, revision: string): JobSpec[] =>
    due.map(work => ({ workKey: `work:${work}:${attemptId}:${revision}`, kind: 'work', payload: { work, attemptId, revision } satisfies WorkPayload }));

export type ReviewOf = Readonly<{ traceKey?: string; storyId: string; branchId: string; occurrence: string | null; revision: string | null; source: string }>;
export const reviewsOf = (p: Ports, of: ReviewOf, findings: readonly Finding[], now: string): ReviewRecord[] =>
    findings.map(finding => ({ id: p.ids.next(), ...of, status: 'open', finding, createdAt: now, closedAt: null }));

/** The scene just after a turn, before it is stored: what decides which background work it calls for. */
export function sceneAfter(scene: Scene, world: Scene['state']['world'], reply: string, ids: { player: string; playerRevision: string; reply: string; replyRevision: string }, p: Ports): Scene {
    const seq = scene.head + 1, talk: StoryLine[] = [...scene.lines, { occurrence: ids.player, revision: ids.playerRevision, role: 'player', text: scene.player, seq }, { occurrence: ids.reply, revision: ids.replyRevision, role: 'reply', text: reply, seq }];
    const state = { ...scene.state, seq, world, lines: [...scene.state.lines, ...talk.slice(-2).map(l => ({ occurrence: l.occurrence, revision: l.revision, role: l.role, seq }))] };
    return sceneAt(p, { storyId: scene.storyId, branchId: scene.branchId, seq, player: scene.player, attemptId: scene.attemptId }, { state, talk, events: scene.events });
}
