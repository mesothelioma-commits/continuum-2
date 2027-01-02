// The port between the story and the models that write it (P08.2-P08.4, docs/AI-ORCHESTRATION.md). The application
// gives a scene: the branch's state and history as they stand, what the state says in lines that carry who may know
// them, and the newest message. A Director answers with a draft: text, proposed operations with their evidence, and
// what a person should look at. It reads and proposes; only the application plans, validates and commits.
import type { HistoryEvent, Operation, State } from '@cn2/core';
import type { PromptSection, SceneFrame } from '@cn2/modules';
import type { GivenView } from '@cn2/contracts';
import type { CallReceipt, Finish } from './models.ts';

export type StoryLine = Readonly<{ occurrence: string; revision: string; role: 'player' | 'reply'; text: string; seq: number }>;

/** What the owner chose for a story's AI. Every step is on unless turned off; none of these lowers a step's quality. */
export type AiSettings = Readonly<{
    /** Read each reply for what changed (tracking). */
    track: boolean;
    /** Check each reply against the story and put contradictions right before it is saved. */
    review: boolean;
    /** Targeted edits where the prose repeats itself. */
    edit: boolean;
    /** Work after a turn: memories, people's lives, the world, summaries. */
    background: boolean;
    /** The reply's length, in words. */
    words: readonly [number, number];
    /** A reply cannot move the clock further than this without a person's yes. */
    maxAdvanceMinutes: number;
    /** How the owner wants it told, in their own words. */
    style: string;
}>;
/** What is kept of them: what the story says itself, and the preset under that with its values as they were when it was chosen. */
export type StorySettings = Partial<AiSettings> & Readonly<{ /** No AI for this one, ever (practice.ts). */ practice?: true; preset?: Readonly<{ id: string; version: number; title: string; values: Partial<AiSettings> }> }>;
export const AI_DEFAULTS: AiSettings = Object.freeze({ track: true, review: true, edit: true, background: true, words: [150, 400] as const, maxAdvanceMinutes: 1440, style: '' });

/** A note background work left for the narrator: a chapter's summary, a possible hook. */
export type StoryNote = Readonly<{ covers?: readonly string[]; kind: string; text: string; ofSeq: number; for: 'all' | 'narrator' | readonly string[] }>;

export type Scene = Readonly<{
    measure?: (part:'memory'|'context'|'narration'|'checks',ms:number)=>void;
    /** A queued retry can request a more constrained answer without replaying failed output. */
    retryFormat?: boolean;
    supersededScene?: boolean;
    disputedEvidence?: readonly string[];
    backgroundAttempt?: number;
    trackerRetry?: boolean;
    piercingSight?:ReadonlyMap<string,string|null>;
    campaignGuidance?:string;
    /** On a resolved campaign step the frame already contains its final state. */
    campaignStart?:string;
    /** Quoted text for a wording-only revision, never a new player action. */
    rewriteText?:string;
    references?:readonly string[];
    inheritedLore?:ReturnType<typeof import('@cn2/modules').activePacks>;
    resolvedCampaign?:boolean;
    deliberating?:boolean;
    /** Earlier unread changes must be planned first. This reply starts at attempt one in the queue. */
    deferTracking?: boolean;
    /** Only the turn service can persist a job for a slow first read. */
    allowTrackingHandoff?: boolean;
    /** Consume only the original call. Its billing status is unknown after restart. */
    requireTrackingHandoff?: boolean;
    storyId: string;
    attemptId: string | null;
    branchId: string;
    head: number;
    state: State;
    events: readonly HistoryEvent[];
    /** The talk so far, oldest first, without the newest message. */
    lines: readonly StoryLine[];
    frame: SceneFrame;
    sections: readonly PromptSection[];
    notes: readonly StoryNote[];
    settings: AiSettings;
    /** The newest message, exactly as typed. */
    player: string;
}>;

/** An operation read from text, with the words that show it. */
export type Candidate = Readonly<{ op: Operation; quote: string; beat: number; activity?: readonly {end:number; minutes:number}[] }>;
/** Something a person should decide. `ops` are what would happen if they agree. */
export type Finding = Readonly<{
    validationCode?: string;
    kind: 'held' | 'conflict' | 'untracked' | 'suggestion';
    why: string;
    quote: string;
    ops: readonly Operation[];
    /** Records the finding rests on. */
    cites: readonly string[];
}>;
/** One line of a prompt's account of itself: what was given, left out or kept back, and why. Kept-back text is never copied here. */
export type ContextEntry = Readonly<{ id: string; section: string; tokens: number; status: 'included' | 'omitted' | 'withheld'; why: string }>;
export type Manifest = Readonly<{ fits?: boolean; contextTokens: number; reply: number; used: number; entries: readonly ContextEntry[] }>;
export type ReadStage = 'context_fit'|'configuration'|'length_no_text'|'length_partial'|'json_object'|'answer_schema'|'missing_quote'|'unsupported_operation'|'ambiguous'|'cancelled'|'provider'|'inconclusive'|'invalid_timing'|'evidence';
export type ReadDecision = Readonly<{
    branch:string; occurrence:string; revision:string; parent?:string;
    mode:'inline'|'queued'|'manual'|'handoff'|'restored'|'background';
    result:'applied'|'held'|'pending'|'replaced'|'retry'|'unresolved'|'replay_conflict'|'commit_conflict'|'stale'|'stage_refused'|'background';
    minutes?:number; net?:number; staged?:number; carryIn?:number; carryOut?:number; due?:number; holds?:number; operations?:number;
}>;
export type Step = Readonly<{ proposed?:number; stage?:ReadStage; answerPresent?:boolean; previewAvailable?:boolean;
    comparison?:'unchanged'|'missing'|'introduced'|'changed'|'ambiguous'|'aligned'|'retired';
    request?:{messages:number; before:number; final:number; system:number; output:number; attempt:'ordinary'|'format'|'expanded'};
 clock?: { planned:number; held:number; heldMinutes:number }; omittedOperations?: number; role: string; ok: boolean; why: string | null; dropped: readonly string[]; receipt: (Partial<Pick<CallReceipt,'queueMs'|'attempts'|'firstTextMs'|'inputEstimate'|'outputLimit'>> & { failure?: NonNullable<CallReceipt['error']>['kind']; uncertain?: boolean } & Pick<CallReceipt, 'id' | 'model' | 'finish' | 'totalMs' | 'usage' | 'costMicros'>) | null }>;
export type Edit = Readonly<{ start: number; end: number; before: string; after: string; cite: string; clock?: { verdict: "contradicted"; at: string; audience: string; revision: string; beat: number } }>;
export type Trace = Readonly<{ decision?:ReadDecision; manifest: Manifest | null; steps: readonly Step[]; edits: readonly Edit[]; notes: readonly string[] }>;

/** A GivenView without where it stands: what the storyteller's side lays out. */
export type GivenLines = Omit<GivenView, 'head' | 'line'>;

export type StopReason = 'interrupted' | 'failed' | 'incomplete' | 'limit' | 'too-long' | 'clarify' | 'withheld';
export type Draft =
    /** `tracked` false: it was not read for changes; `retry`: reading it again by itself is safe (nothing was billed for nothing). */
    | Readonly<{ kind: 'reply'; text: string; /** As the model wrote it, before any correction. */ draft: string; candidates: readonly Candidate[]; independentTime?: Candidate; tracked: boolean; trackingPending?: boolean; retry: boolean; findings: readonly Finding[]; trace: Trace }>
    /** Nothing is committed. `text` is what was written so far; `message` says what to do. */
    | Readonly<{ kind: 'stopped'; reason: StopReason; text: string; message: string; finish: Finish | null; trace: Trace }>;

/** What a saved reply changed, read again (after a failure, or an edit). */
export type Tracking =
    | Readonly<{ kind: 'read'; partial?: boolean; candidates: readonly Candidate[]; findings: readonly Finding[]; nothing: boolean; trace: Trace }>
    | Readonly<{ kind: 'unread'; why: string; retry: boolean; trace: Trace }>;

export type Background = 'memory' | 'world' | 'npc' | 'relate' | 'scene' | 'campaign' | 'simulate' | 'summary' | 'people' | 'persona' | 'fans' | 'posts' | 'autopilot';
export type Proposal =
    | Readonly<{ kind: 'proposed'; ops: readonly Operation[]; review: readonly Finding[]; note: (Omit<StoryNote, 'ofSeq'> & Readonly<{ /** The stretch of history a summary stands for. */ from?: number; upTo?: number }>) | null; trace: Trace }>
    | Readonly<{ kind: 'nothing'; why: string; retry: boolean; /** The owner's limit or pause holds it; nothing was sent. */ waits: boolean; ambiguous: boolean; trace: Trace }>;

export interface Director {
    /** Propose a single currently available player action. No targets or effects leave the engine. */
    campaignIntent?(scene: Scene, labels: readonly string[], signal: AbortSignal): Promise<{index:number;quote:string;more:boolean} | 'clarify' | 'limit' | null>;
    /** What it writes holds nothing to keep from anyone and changes nothing: it may be shown to all as it is written (the mock). */
    readonly open?: boolean;
    /** The player's turn: interpret, compose, draft, read, check, correct. `onText` gets the provisional draft as it is written. */
    turn(scene: Scene, signal: AbortSignal, onText: (piece: string) => void): Promise<Draft>;
    /** Read one saved reply for what changed. */
    track(scene: Scene, reply: string, signal: AbortSignal): Promise<Tracking>;
    /** Which background work this turn calls for. Decided from the state, without a model. */
    due(scene: Scene, reply: string, ops: readonly Operation[]): Background[];
    background(role: Background, scene: Scene, signal: AbortSignal): Promise<Proposal>;
}
