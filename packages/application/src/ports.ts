// The ports use cases need. Adapters implement them; use cases never reach past them.
import type { EventBody, HistoryEvent, State } from '@cn2/core';
import type { PartyDelivery, PartyVersion, PartyRules, PartyFinding, ChangeItem, DiscardReason, LibraryBody, LibraryItem, PreferencesView, LibraryVersions, StoryContents, StoryEvent, StoryRole } from '@cn2/contracts';
import type { Admins, ModelStore } from './models.ts';
import type { Finding, StorySettings, Trace } from './director.ts';
import type { ModuleEvent, Operation } from '@cn2/core';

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
    list(): AccountListed[];
    /**
     * One step. A new password, a closed account or `renew` ends every session of it but `keep`. 'last-admin': it would
     * leave no open account that is an administrator, and nothing was changed.
     */
    change(id: string, x: Readonly<{ admin?: boolean; disabled?: boolean; passwordHash?: string; renew?: true }>, keep?: string): 'ok' | 'missing' | 'last-admin';
}
export type AccountListed = Omit<AccountRecord, 'passwordHash' | 'authEpoch'> & Readonly<{ admin: boolean; stories: number; /** Of the sessions there still are. */ lastSignIn: string | null }>;
export interface Sessions {
    create(s: SessionRecord): void;
    get(tokenHash: string): SessionRecord | null;
    delete(tokenHash: string): void;
}
/** A story's first event, written in the same transaction as the story (a template's starting world). */
export type InitialEvent = Readonly<{ eventId: string; body: EventBody }>;
/** A story in one account's list. `archivedAt` and `pinned` are that account's own; `playedAt`: when it last did something there. */
export type ListedStory = StoryRecord & Readonly<{ role: StoryRole; playedAt: string; pinned: boolean; archivedAt: string | null; trashedAt: string | null; branch: string | null; branches: number }>;
export type StoryChange = Readonly<{ title?: string; pinned?: boolean; archivedAt?: string | null; trashedAt?: string | null }>;
export type CreateResult = { kind: 'created' | 'existing'; story: StoryRecord } | { kind: 'conflict' };
export interface Stories {
    /**
     * Creates the story, its owner membership, its main branch and its first event, if any, in one transaction. A
     * repeated key with the same request digest returns the first story and writes nothing; the same key with another
     * request is a conflict (ce9ebc9 audit A08).
     */
    create(s: StoryRecord, createKey: string | null, mainBranchId: string, initial?: InitialEvent | readonly InitialEvent[] | null, digest?: string): CreateResult;
    get(id: string): StoryRecord | null;
    /** null for a story in the trash too: it is there for nobody until it is put back. */
    role(storyId: string, accountId: string): StoryRole | null;
    /** How many accounts can read it. */
    members(storyId: string): number;
    /** The last played first, those in the trash too; or only this one. */
    listFor(accountId: string, storyId?: string): ListedStory[];
    /** Title and trash are the story's; pinning and putting away this account's. */
    change(storyId: string, accountId: string, x: StoryChange): void;
    /** How much is in it. */
    size(storyId: string): { turns: number; branches: number; notes: number };
    /** For good, with everything in it. What its AI calls cost stays in the totals, and what it told a shared world stays there. */
    purge(storyId: string): void;
    /** This account's stories that a file is a copy of, or that were made from it: by the file's checksum, or by a branch in it. */
    twins(accountId: string, digest: string, branchIds: readonly string[]): Array<{ id: string; title: string; how: 'original' | 'restored'; trashed: boolean }>;
}

/** A model or local service that writes text (ADR-0001). P08 adds real adapters; P03.3 has the mock. */
export interface Provider {
    readonly id: string;
    readonly kind: 'mock' | 'api' | 'local';
    stream(prompt: string, signal: AbortSignal): AsyncIterable<string>;
}

// ---- History (P04) --------------------------------------------------------------------------------------------

export type BranchRecord = Readonly<{ id: string; storyId: string; parentId: string | null; forkSeq: number | null; head: number; createdAt: string;
    name: string | null; archivedAt: string | null; /** Made for another reply to the turn after its fork. */ again: boolean }>;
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
    /** For a person to look at, and items this change settles (P08.3). An item already closed makes the commit a conflict. */
    reviews?: readonly ReviewRecord[];
    closeReviews?: Readonly<{ ids: readonly string[]; status: 'applied' | 'dismissed' | 'settled' }>;
    trace?: TraceRecord;
    /** A note derived from this history, written with it; its `ofSeq` may be this event's own. */
    note?: Derivation;
    /** A stopped turn whose draft a person keeps: it becomes the committed one. Already kept makes the commit a conflict. */
    kept?: string;
}>;
export type CommitResult =
    | { kind: 'committed'; seq: number; delivery: StoredEvent | null }
    | { kind: 'duplicate'; seq: number }
    | { kind: 'conflict' }
    | { kind: 'stale'; head: number };

/** Something for a person to decide, tied to the reply (and the exact revisions) it came from. */
export type ReviewRecord = Readonly<{
    id: string; storyId: string; branchId: string; occurrence: string | null; revision: string | null;
    traceKey?: string;
    status: 'open' | 'applied' | 'dismissed' | 'settled'; source: string; finding: Finding; createdAt: string; closedAt: string | null;
}>;
/** One turn's or one piece of background work's account of itself. Holds private lines' ids, never their words. */
export type TraceRecord = Readonly<{ key: string; storyId: string; createdAt: string; trace: Trace }>;
export interface Direction {
    diagnosticPage(storyId: string, offset: number, limit: number): {
        reviews: ReviewRecord[];
        totals: Record<ReviewRecord['status'], number>;
        moreTraces: boolean; selected?:number;
        traces: TraceRecord[];
        tasks: { key: string; at: string; system: string; state: string; attempts: number; reason: string }[];
    };
    /** As they were kept: read them with `settingsOf`. */
    settings(storyId: string): StorySettings | null;
    saveSettings(storyId: string, s: StorySettings): void;
    review(id: string): ReviewRecord | null;
    /** Newest last. */
    reviews(storyId: string, status: ReviewRecord['status'] | null): ReviewRecord[];
    /** Items and an account that go with no change to history. */
    record(list: readonly ReviewRecord[], trace: TraceRecord | null): void;
    /** Closes an open item without changing the story; false if it was closed already. */
    close(id: string, status: 'dismissed' | 'settled', now: string): boolean;
    trace(storyId: string, key: string): TraceRecord | null;
}
/** A planned batch kept for a later apply (P05.2). Single use, bound to its principal, branch and head. */
export type PreviewRecord = Readonly<{ token: string; storyId: string; branchId: string; principal: string; head: number; body: EventBody; createdAt: string; expiresAt: string; consumedAt: string | null }>;

/** A fork as a command (ce9ebc9 audit A02): its receipt is kept on the source branch with the branch it made. */
export type ForkCommit = Readonly<{ storyId: string; sourceId: string; expectedHead: number; atSeq: number; newId: string; now: string; command: CommandKey; makeCurrent: boolean; again?: boolean }>;
export type ForkResult =
    | { kind: 'forked'; branch: BranchRecord; delivery: StoredEvent | null }
    | { kind: 'duplicate'; branchId: string }
    | { kind: 'conflict' }
    | { kind: 'stale'; head: number };

export interface History {
    currentBranch(storyId: string): BranchRecord;
    branch(id: string): BranchRecord | null;
    /** In the order they were made. */
    branches(storyId: string): BranchRecord[];
    /** When the last thing on it was saved, or null when nothing was. */
    savedAt(branchId: string): string | null;
    /** The branch's whole history in order, inherited events included, up to `upTo` (default: the head). */
    events(branchId: string, upTo?: number): HistoryEvent[];
    /** Force storage reads for an independent cold comparison. */
    coldEvents?(branchId: string, upTo: number): HistoryEvent[];
    /** What a command key already produced on this branch: the first result for the same body, a conflict for another. */
    receipt(principal: string, branchId: string, key: string, digest: string): { kind: 'duplicate'; seq: number } | { kind: 'conflict' } | null;
    savePreview(r: PreviewRecord): void;
    preview(token: string): PreviewRecord | null;
    /** One transaction: the receipt check, the expected head, the rows, the event, the new head, the receipt and the jobs. */
    commit(c: Commit): CommitResult;
    /** A new branch whose history is the source's up to `atSeq`. */
    fork(sourceId: string, atSeq: number, newId: string, now: string): BranchRecord;
    /**
     * One transaction: the receipt on the source branch, the expected head, the new branch, the receipt, and, when it
     * is made current, the switch and its 'changed' delivery. A retry returns the first branch and changes nothing.
     */
    forkCommand(c: ForkCommit): ForkResult;
    setCurrent(storyId: string, branchId: string): void;
    /** Makes another branch current and tells open pages, only if the story is still at that branch and head; else null. */
    switchTo(storyId: string, c: { from: string; head: number; to: string }): StoredEvent | null;
    describe(branchId: string, c: { name: string | null; archivedAt: string | null }): void;
    /** One event of the branch's history, inherited ones included. */
    eventAt(branchId: string, seq: number): HistoryEvent | null;
    /** When something last happened on the branch. */
    lastAt(branchId: string): string;
    /** Whether an event of the branch still counts: not undone, or done again. */
    stands(branchId: string, seq: number): boolean;
    revision(id: string): RevisionRecord | null;
    /** Every revision of a line in any branch. Not for display: a branch shows the revisions its own events name. */
    revisionsOf(occurrence: string): RevisionRecord[];
    /** The given revisions, in one read (any order; unknown ids are left out). */
    revisions(ids: readonly string[]): RevisionRecord[];
    /** Same selected revisions, text only. Optional for adapters that only provide full records. */
    revisionTexts?(ids:readonly string[]): ReadonlyMap<string,string>;
    /** The target an import already created in this story for a source id, if any (ce9ebc9 audit A05). */
    mapped(storyId: string, namespace: string, sourceId: string): string | null;
    /** Checkpoints carry a digest; one that fails it is ignored. */
    saveSnapshot(branchId: string, state: State, reducerVersion: number): void;
    /** The newest valid checkpoint at or before `seq` on this branch or, within the shared prefix, its ancestors. */
    snapshotAtOrBefore(branchId: string, seq: number, reducerVersion: number): State | null;
}

// ---- Turns and the story's delivery stream (P03.4) -------------------------------------------------------------

export type StoredEvent = StoryEvent & { id: number };
export type AttemptRecord = Readonly<{ attemptId: string; commandId: string; branchId: string; baseHead: number; playerText: string; text: string }>;
export type AttemptStatus = 'running' | 'committed' | 'discarded';
/** What became of a turn command (ce9ebc9 audit A04). */
export type TurnState = Readonly<{ attemptId: string; status: AttemptStatus; reason: string | null; playerText: string;
    /** What was written before it stopped, and what the player was told. */
    text: string; message: string | null; branchId: string; baseHead: number }>;
export type { DiscardReason } from '@cn2/contracts';
/** What a turn's commit carries besides its lines. `text`: the reply as corrected (the streamed draft unless given). */
export type TurnExtras = Readonly<{ rewrite?:{ occurrence:string; parent:string }; campaignStep?: { namespace:string; target:number; prior?:readonly number[] }; speechCarry?: number; text?: string; /** The draft before corrections, kept with the attempt. */ draft?: string; ops?: readonly Operation[]; events?: readonly ModuleEvent[]; tracked?: false; reviews?: readonly ReviewRecord[]; trace?: TraceRecord }>;

export interface Turns {
    running(storyId: string): AttemptRecord | null;
    lastEventId(storyId: string): number;
    /**
     * Records the attempt and its 'started' delivery, or explains why not. The expected head names its branch: the
     * receipt is looked up there first, and the turn starts only if that branch is current and at that head (a bare
     * head, with no branch, is stale). A known command returns its attempt and what became of it.
     */
    begin(storyId: string, a: { attemptId: string; command: CommandKey; expectedHead: number; expectedBranch: string | null; playerText: string; now: string }):
        | { kind: 'started'; attemptId: string; event: StoredEvent }
        | { kind: 'duplicate'; attemptId: string; status: AttemptStatus; reason: string | null }
        | { kind: 'conflict' }
        | { kind: 'busy'; attemptId: string }
        | { kind: 'stale'; head: number; branchId: string };
    attempt(attemptId: string): AttemptRecord | null;
    /** What became of this principal's turn command in this story, or null if there is none. */
    status(storyId: string, principal: string, commandId: string): TurnState | null;
    token(storyId: string, attemptId: string, text: string): StoredEvent;
    /** Commits the turn as one history event (occurrences, revisions, outbox jobs) only if the branch head is still
     *  the attempt's base; otherwise discards it as stale. Returns the committed or discarded delivery. */
    commit(storyId: string, attemptId: string, ids: { event: string; player: string; playerRevision: string; reply: string; replyRevision: string }, now: string, jobs: readonly JobSpec[], extras?: TurnExtras): StoredEvent;
    /** Discards a running attempt and returns its delivery; an attempt already committed or discarded is left as it is (null, nothing announced). */
    discard(storyId: string, attemptId: string, reason: DiscardReason, extras?: Readonly<{ message?: string; trace?: TraceRecord; /** Kept as the draft instead of what was streamed. */ text?: string }>): StoredEvent | null;
    unfinished(): Array<{ storyId: string; attemptId: string }>;
    eventsAfter(storyId: string, after: number, limit: number): StoredEvent[];
    /** A delivery with the same head: something else on the page changed (what waits for the owner). */
    refresh(storyId: string, branchId: string, head: number): StoredEvent;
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
    /** How many there are of each kind and state but finished and cancelled ones, and when the newest last changed. */
    standing(): Array<{ kind: string; state: string; count: number; at: string }>;
    /** Jobs of these kinds whose outcome is unknown. */
    unknown(kinds: readonly string[]): JobRecord[];
    /** Is there one queued or running about this line? */
    pending(branchId: string, kind: string, occurrence: string): boolean;
    /** What becomes of an unknown job: run again, or recorded as failed, by the owner unless `why` says otherwise. */
    resolve(workKey: string, decision: 'retry' | 'fail', why?: string): boolean;
    /** The branch's newest jobs of these kinds, newest first, each with when it is due and when it last changed. */
    recent(branchId: string, kinds: readonly string[], limit: number): Array<{ job: JobRecord; due: string; updatedAt: string }>;
    derivations(branchId: string): Derivation[];
    /** Queues work outside a commit, from `due` on (now if not given). A known key is left as it is. */
    add(specs: readonly JobSpec[], branchId: string, now: string, due?: string): void;
    /** Puts a claimed job back until `due`; refused if the fence moved. It counts as a try only if `counts`. */
    defer(lease: Lease, due: string, reason: string, counts?: boolean): boolean;
}

/**
 * Data derived from history by background work (notes now; summaries and memories later). Never canonical: rebuilt
 * from history. `sourceRevision` is the revision it was written from (null for kinds with none), so a reader can tell
 * whether it still describes the active text (ce9ebc9 audit A11).
 */
export type Derivation = Readonly<{ workKey: string; kind: string; branchId: string; ofSeq: number; text: string; sourceRevision: string | null }>;

// ---- Shared worlds (P09.3) --------------------------------------------------------------------------------------

export type WorldRecord = Readonly<{ id: string; name: string; ownerId: string; revision: number; paused: boolean; createdAt: string }>;
/**
 * shared: reads what others publish as its clock reaches it, and publishes. readonly: reads what other stories publish,
 * publishes nothing. alternate: reads the world as it was at `atRev`, publishes nothing (a fork, or a copy to try things in).
 */
export type WorldMode = 'shared' | 'readonly' | 'alternate';
/** What a person settled when a timeline was merged: publications not to take, and its own not to publish (event:slot). */
export type WorldChoices = Readonly<{ declined?: readonly string[]; withheld?: readonly string[]; /** Told to the owner once: rows of the log. */ told?: readonly string[] }>;
export type WorldMember = Readonly<{
    branchId: string; storyId: string; worldId: string; mode: WorldMode; atRev: number | null;
    /** The name other stories see, or null: they see none. */
    writer: string | null;
    /** Nothing up to `sinceSeq` is published. Everything up to `publishedSeq` was looked at. At `syncedSeq` the world had been read up to `readRev`. */
    sinceSeq: number; publishedSeq: number; syncedSeq: number; readRev: number;
    choices: WorldChoices; joinedAt: string;
}>;
/** One row of a world's log. A withdrawal names the row it takes back in `previous`; a fact that replaces one names it too. */
export type WorldEntry = Readonly<{
    rev: number; id: string; kind: 'fact' | 'withdrawal'; storyId: string; branchId: string; writer: string | null;
    /** Where it came from: the story's event, and which part of it. */
    eventId: string; slot: string;
    /** When it happened, by the clock of the story it happened in. */
    at: string; op: Operation | null; text: string; entity: string | null;
    /** The one story it is for, or null: everyone in the world. */
    audience: string | null;
    /** Revisions that must have arrived first. */
    deps: readonly number[]; previous: number | null;
    /** A claim that lost: the revision of the claim that holds the thing. */
    conflict: number | null; recordedAt: string;
}>;
export interface Worlds {
    create(w: Omit<WorldRecord, 'revision' | 'paused'>): void;
    get(id: string): WorldRecord | null;
    listFor(accountId: string): WorldRecord[];
    /** Pausing stops all exchange. Resuming has every shared member look at its whole history again: nothing is published twice. */
    pause(id: string, paused: boolean): void;
    member(branchId: string): WorldMember | null;
    members(worldId: string): WorldMember[];
    save(m: WorldMember): void;
    leave(branchId: string): void;
    /** Oldest first, up to `upTo` (default: all). */
    log(worldId: string, upTo?: number): WorldEntry[];
    /**
     * Adds rows at a checked head, all or none, with the writer's watermark: null, and nothing written, if the world has
     * moved on from `expectedRev`. Revisions are given in order from there.
     */
    publish(c: Readonly<{ worldId: string; expectedRev: number; rows: ReadonlyArray<Omit<WorldEntry, 'rev'>>; branchId: string; publishedSeq: number }>): number | null;
    /** What a branch had read when it came to a point of its own history (the first time counts). */
    ack(branchId: string, seq: number, rev: number): void;
    /** Current branches with something to publish or to read, in worlds that are not paused. */
    behind(): string[];
}

/** A whole story, out of storage and back in as another one (P10.4). */
export interface Archive {
    atomic<T>(f: () => T): T;
    validatePicture(png: string): { hash: string; png: string };
    pin(story: string, account: string, id: string, version: number): void;
    packageOf(story: string, account: string): { id: string; version: number } | null;
    /** Read in one piece; the story exists. */
    read(storyId: string): StoryContents;
    /** Writes a new story with these rows, all or nothing. Every id in them is new. A repeated key is answered as `Stories.create` answers it. */
    write(s: StoryRecord, x: StoryContents, createKey: string | null, digest: string): CreateResult;
    /** SHA-256, in hex. */
    digest(text: string): string;
}

/** What one account wrote for itself in a story (P10.2-4). Kept beside the history, never in it: no prompt, no other member and no rule reads it. */
export type NoteRecord = Readonly<{
    id: string; storyId: string; accountId: string; rev: number; text: string; tags: readonly string[]; who: ReadonlyArray<{ id: string; name: string }>;
    /** The line it marks, the story's time then, and the story's time to be reminded at. */
    line: string | null; at: string | null; remind: string | null; pinned: boolean; done: boolean;
    /** Memories of the story made from it, on any branch. */
    told: readonly string[]; createdAt: string; updatedAt: string;
}>;
export interface Notes {
    /** One account's, in the order they were made. */
    list(storyId: string, accountId: string): NoteRecord[];
    get(id: string): NoteRecord | null;
    /** Written over `rev` (0: a new one), as `rev` + 1; false, and nothing written, if it is not at that one. */
    save(n: Omit<NoteRecord, 'rev'>, rev: number): boolean;
    /** Not a change of its words: the revision stays. */
    tell(id: string, memory: string): void;
    delete(id: string): void;
}

/** A card, persona or preset of one account at its newest version (P10.2-6). */
export type LibraryRecord = LibraryItem & Readonly<{ accountId: string }>;
export interface Library {
    campaigns(owner:string): {id:string;version:number}[];
    campaign(owner:string,id:string,version:number): import('@cn2/contracts').CampaignBody|null;
    setups(owner:string,campaign:string,version:number):import('@cn2/contracts').SavedSetup[];
    setup(owner:string,campaign:string,version:number,id:string,revision:number):import('@cn2/contracts').SetupDraft|null;
    saveSetup(owner:string,campaign:string,version:number,id:string,revision:number,name:string,draft:import('@cn2/contracts').SetupDraft,prologue:string):void;
    setupPlay(owner:string,story:string,id:string,revision:number):void;
    installCampaign(owner:string,body:import('@cn2/contracts').CampaignBody,checksum:string):void;
    instance(story:string): (import('@cn2/contracts').CampaignInstance & {guidance:string;boundary:number;script:import("@cn2/contracts").CampaignScript})|null;
    launch(story:string,pin:import('@cn2/contracts').CampaignInstance,guidance:string,boundary:number,script:import("@cn2/contracts").CampaignScript):void;
    keepTest(story:string):void;
    campaignWorld(id:string):boolean;
    bindWorld(owner:string,id:string,fingerprint:string):void;
    worldMatches(owner:string,id:string,fingerprint:string):boolean;
    digest(text: string): string;
    scenarios(owner: string): import('@cn2/contracts').StudioIndex['items'];
    edition(owner: string, id: string, version?: number): import('@cn2/contracts').Edition | null;
    appendEdition(owner: string, item: import('@cn2/contracts').Edition): void;
    atomic<T>(f: () => T): T;
    templates(owner: string): import('@cn2/contracts').WorldIndex;
    template(owner: string, id: string, version?: number): import('@cn2/contracts').WorldEdition | null;
    appendTemplate(owner: string, edition: import('@cn2/contracts').WorldEdition): void;
    /** By kind, then as they were made. */
    list(accountId: string): LibraryRecord[];
    get(id: string): LibraryRecord | null;
    /** Newest first. */
    versions(id: string): LibraryVersions['versions'];
    body(id: string, version: number): LibraryBody | null;
    /** Version `base` + 1 (0: a new one); false, and nothing written, if it is not at `base`. */
    save(x: Readonly<{ id: string; accountId: string; kind: LibraryItem['kind']; body: LibraryBody; now: string }>, base: number): boolean;
    /** Not a new version. Only one preset is the standard one; one put away is not. */
    change(id: string, x: ChangeItem): void;
    delete(id: string): void;
}

/** What one account follows in a story's world, and the ids of what it had seen there when it last looked (null: it never did). */
export type Watching = Readonly<{ follows: readonly string[]; seen: readonly string[] | null }>;
export interface WatchingStore { get(storyId: string, accountId: string): Watching | null; save(storyId: string, accountId: string, w: Watching): void }

/** What each account chose for itself. A change is one step: read, merged by name (null: taken out) and written. */
export interface PreferenceStore { get(accountId: string): PreferencesView | null; change(accountId: string, patch: Readonly<Record<string, unknown>>, now: string): PreferencesView; /** The accounts that chose something for this. */ having(key: string): string[] }

export type Ports = Readonly<{ assets: AssetStore; parties: PartyStore; preferences: PreferenceStore; library: Library; watching: WatchingStore; notes: Notes; archive: Archive; worlds: Worlds; accounts: Accounts; sessions: Sessions; stories: Stories; history: History; turns: Turns; jobs: Jobs; direction: Direction; admins: Admins; models: ModelStore; ids: Ids; clock: Clock }>;

export type PartyReview = {
    head: string; findings: PartyFinding[]; selected: PartyVersion[]; approval: string | null;
    pending: { id: string; target: string | null; ownerEpoch: number } | null;
    published: boolean; cancelled: boolean; recovery: boolean;
};
type Seat = { actor?: string | null; standing?: string; absent?: boolean; id: string; account: string; auth: number; label: string; epoch: number; revision: number; next: boolean; words: import('@cn2/contracts').PartyWords | null };
export type PartyRecord = {
    briefing?: string; rules?: PartyRules; review?: PartyReview; number?: number; banned?: string[];
    id: string; name: string; roundId: string; head: string; revision: number;
    paused: boolean; locked: boolean; lock: number; seats: Seat[];
};
export interface PartyStore {
    atomic<T>(f: () => T): T;
    ids(account: string): string[];
    frozen(story: string, lock: number): PartyRecord | null;
    resolve(story: string, lock: number, resolution: object): void;
    version(story: string, lock: number, version: PartyVersion): void;
    versions(story: string, lock: number): PartyVersion[];
    deliver(story: string, account: string, receipt: PartyDelivery): void;
    feed(story: string, account: string, seat: string, after: number): PartyDelivery[];
    get(story: string): PartyRecord | null;
    story(round: string): string | null;
    receipt(story: string, account: string, key: string, digest: string): 'conflict' | { revision: number; roundId: string } | null;
    save(party: PartyRecord, account: string, key: string, digest: string, action: string, at: string): void;
}

export type AssetRecord = import('@cn2/contracts').Picture & { story: string; owner: string; branch: string; epoch: number; request: string; adapter?: string; remote: string | null; prompt: string };
export type Dispatch = { id: string; story: string; owner: string; status: 'sending' | 'unknown' | 'sent'; route: string };
export interface AssetStore {
    atomic<T>(f: () => T): T;
    list(story: string, owner: string, branch: string): AssetRecord[];
    get(id: string): AssetRecord | null;
    save(x: AssetRecord): void;
    has(story: string, digest: string): boolean;
    bytes(story: string, digest: string): string | null;
    put(story: string, digest: string, bytes: string): void;
    prune(story: string): void;
    dispatch(id: string): Dispatch | null;
    record(d: Dispatch): void;
    recover(): void;
}
