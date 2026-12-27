// The ports use cases need. Adapters implement them; use cases never reach past them.
import type { EventBody, HistoryEvent, State } from '@cn2/core';
import type { StoryEvent, StoryRole } from '@cn2/contracts';

export interface Clock { now(): Date }
export interface Ids { next(): string }

/** A storage health probe for readiness (P03.2). */
export interface StorageProbe { check(): Promise<{ ok: boolean; detail?: string }> }

export type AccountRecord = Readonly<{ id: string; name: string; passwordHash: string; authEpoch: number; disabled: boolean; createdAt: string }>;
export type SessionRecord = Readonly<{ tokenHash: string; accountId: string; csrf: string; authEpoch: number; createdAt: string; expiresAt: string }>;
export type StoryRecord = Readonly<{ id: string; ownerId: string; title: string; createdAt: string }>;

export interface Accounts {
    create(a: AccountRecord): void;
    byName(name: string): AccountRecord | null;
    byId(id: string): AccountRecord | null;
}
export interface Sessions {
    create(s: SessionRecord): void;
    get(tokenHash: string): SessionRecord | null;
    delete(tokenHash: string): void;
}
export interface Stories {
    /** Creates the story, its owner membership and its main branch in one transaction; a repeated key returns the first story. */
    create(s: StoryRecord, createKey: string | null, mainBranchId: string): StoryRecord;
    get(id: string): StoryRecord | null;
    role(storyId: string, accountId: string): StoryRole | null;
    listFor(accountId: string): Array<StoryRecord & { role: StoryRole }>;
}

/** A model or local service that writes text (ADR-0001). P08 adds real adapters; P03.3 has the mock. */
export interface Provider {
    readonly id: string;
    readonly kind: 'mock' | 'api' | 'local';
    stream(prompt: string, signal: AbortSignal): AsyncIterable<string>;
}

// ---- History (P04) --------------------------------------------------------------------------------------------

export type BranchRecord = Readonly<{ id: string; storyId: string; parentId: string | null; forkSeq: number | null; head: number; createdAt: string }>;
export type RevisionSource = 'typed' | 'generated' | 'edited' | 'restored' | 'imported';
export type RevisionRecord = Readonly<{ id: string; occurrence: string; text: string; source: RevisionSource; parentId: string | null; createdAt: string }>;

/** A command's receipt: who sent which key to which branch, a digest of its body, and what it produced. */
export type CommandKey = Readonly<{ principal: string; key: string; digest: string }>;
export type JobSpec = Readonly<{ workKey: string; kind: string; payload: unknown }>;

export type Commit = Readonly<{
    branchId: string;
    expectedHead: number;
    eventId: string;
    body: EventBody;
    actorId: string | null;
    now: string;
    command: CommandKey | null;
    /** New rows written with the event, all or nothing. */
    occurrences?: ReadonlyArray<{ id: string; role: 'player' | 'reply'; authorId: string | null }>;
    revisions?: ReadonlyArray<{ id: string; occurrence: string; text: string; source: RevisionSource; parentId: string | null }>;
    identities?: ReadonlyArray<{ namespace: string; sourceId: string; targetId: string }>;
    /** Background work, recorded in the same transaction (the outbox). */
    jobs?: readonly JobSpec[];
    /** Also record a 'changed' delivery for open pages, in the same transaction. */
    announce?: boolean;
    /** Consume this preview in the same transaction; a preview already used makes the commit a conflict (P05.2). */
    preview?: string;
}>;
export type CommitResult =
    | { kind: 'committed'; seq: number; delivery: StoredEvent | null }
    | { kind: 'duplicate'; seq: number }
    | { kind: 'conflict' }
    | { kind: 'stale'; head: number };

/** A planned batch kept for a later apply (P05.2). Single use, bound to its principal, branch and head. */
export type PreviewRecord = Readonly<{ token: string; storyId: string; branchId: string; principal: string; head: number; body: EventBody; createdAt: string; expiresAt: string; consumedAt: string | null }>;

export interface History {
    currentBranch(storyId: string): BranchRecord;
    branch(id: string): BranchRecord | null;
    branches(storyId: string): BranchRecord[];
    /** The branch's whole history in order, inherited events included, up to `upTo` (default: the head). */
    events(branchId: string, upTo?: number): HistoryEvent[];
    /** What a command key already produced on this branch: the first result for the same body, a conflict for another. */
    receipt(principal: string, branchId: string, key: string, digest: string): { kind: 'duplicate'; seq: number } | { kind: 'conflict' } | null;
    savePreview(r: PreviewRecord): void;
    preview(token: string): PreviewRecord | null;
    /** One transaction: the receipt check, the expected head, the rows, the event, the new head, the receipt and the jobs. */
    commit(c: Commit): CommitResult;
    /** A new branch whose history is the source's up to `atSeq`. */
    fork(sourceId: string, atSeq: number, newId: string, now: string): BranchRecord;
    setCurrent(storyId: string, branchId: string): void;
    revision(id: string): RevisionRecord | null;
    revisionsOf(occurrence: string): RevisionRecord[];
    /** The target an import already created for a source id, if any. */
    mapped(namespace: string, sourceId: string): string | null;
    /** Checkpoints carry a digest; one that fails it is ignored. */
    saveSnapshot(branchId: string, state: State, reducerVersion: number): void;
    /** The newest valid checkpoint at or before `seq` on this branch or, within the shared prefix, its ancestors. */
    snapshotAtOrBefore(branchId: string, seq: number, reducerVersion: number): State | null;
}

// ---- Turns and the story's delivery stream (P03.4) -------------------------------------------------------------

export type StoredEvent = StoryEvent & { id: number };
export type AttemptRecord = Readonly<{ attemptId: string; commandId: string; branchId: string; baseHead: number; playerText: string; text: string }>;

export interface Turns {
    running(storyId: string): AttemptRecord | null;
    lastEventId(storyId: string): number;
    /** Records the attempt and its 'started' delivery, or explains why not. A known command returns its attempt. */
    begin(storyId: string, a: { attemptId: string; command: CommandKey; expectedHead: number; playerText: string; now: string }):
        | { kind: 'started'; attemptId: string; event: StoredEvent }
        | { kind: 'duplicate'; attemptId: string }
        | { kind: 'conflict' }
        | { kind: 'busy'; attemptId: string }
        | { kind: 'stale'; head: number };
    token(storyId: string, attemptId: string, text: string): StoredEvent;
    /** Commits the turn as one history event (occurrences, revisions, outbox jobs) only if the branch head is still
     *  the attempt's base; otherwise discards it as stale. Returns the committed or discarded delivery. */
    commit(storyId: string, attemptId: string, ids: { event: string; player: string; playerRevision: string; reply: string; replyRevision: string }, now: string, jobs: readonly JobSpec[]): StoredEvent;
    discard(storyId: string, attemptId: string, reason: 'interrupted' | 'failed' | 'stale'): StoredEvent;
    unfinished(): Array<{ storyId: string; attemptId: string }>;
    eventsAfter(storyId: string, after: number, limit: number): StoredEvent[];
    /** A delivery saying the branch changed (a fork made current), for open tabs to reload. */
    changed(storyId: string, branchId: string, head: number): StoredEvent;
}

// ---- Durable jobs (P04.4) --------------------------------------------------------------------------------------

export type JobState = 'queued' | 'running' | 'completed' | 'cancelled' | 'failed' | 'unknown';
export type JobRecord = Readonly<{ id: string; workKey: string; kind: string; branchId: string | null; payload: unknown; state: JobState; fence: number; attempts: number; leaseUntil: string | null; reason: string | null }>;
export type Lease = Readonly<{ job: JobRecord; fence: number }>;

export interface Jobs {
    /** Claims the oldest due queued job, or a running one whose lease expired and which is safe to run again. A claim raises the fence. */
    claim(owner: string, now: Date, leaseMs: number, kinds: readonly string[]): Lease | null;
    /** Extends a lease; false if a later claim took the job (the fence moved) or it was cancelled. */
    renew(lease: Lease, now: Date, leaseMs: number): boolean;
    /** Ends a job, writing its derived result in the same transaction; refused (false, nothing written) if the fence moved. */
    finish(lease: Lease, state: 'completed' | 'failed' | 'cancelled', reason: string | null, derivation?: Derivation | null): boolean;
    cancel(workKey: string, reason: string): boolean;
    /** Running jobs whose lease expired: idempotent kinds go back to queued; others become unknown and wait for a decision. */
    expire(now: Date, idempotentKinds: readonly string[]): { requeued: number; unknown: number };
    get(workKey: string): JobRecord | null;
    /** An owner's decision on an unknown job: run it again, or record it as failed. */
    resolve(workKey: string, decision: 'retry' | 'fail'): boolean;
    derivations(branchId: string): Derivation[];
}

/** Data derived from history by background work (notes now; summaries and memories later). Never canonical: rebuilt from history. */
export type Derivation = Readonly<{ workKey: string; kind: string; branchId: string; ofSeq: number; text: string }>;

export type Ports = Readonly<{ accounts: Accounts; sessions: Sessions; stories: Stories; history: History; turns: Turns; jobs: Jobs; ids: Ids; clock: Clock }>;
