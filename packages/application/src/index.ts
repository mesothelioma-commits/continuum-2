// Use cases and the ports they need. Adapters (persistence, intelligence, the HTTP server) implement the ports;
// use cases never reach past them. Authorization is decided here, once, for every entry point (CLAUDE.md
// invariant 1): a story is visible only to its members, and to anyone else it does not exist.
import type { Context } from '@cn2/core';
import type { Attempt, Message, StoryEvent, StoryRole, StorySummary, StoryView } from '@cn2/contracts';

export type { Context } from '@cn2/core';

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
    /** Creates the story and its owner membership in one transaction; a repeated key returns the first story. */
    create(s: StoryRecord, createKey: string | null): StoryRecord;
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

export type StoredEvent = StoryEvent & { id: number };

/** Turns, attempts and the story's event log. Every method is one transaction. */
export interface Turns {
    head(storyId: string): string;
    messages(storyId: string): Message[];
    running(storyId: string): Attempt | null;
    lastEventId(storyId: string): number;
    /** Records the attempt and its 'started' event, or explains why not. A known commandId returns its attempt. */
    begin(storyId: string, a: { attemptId: string; commandId: string; expectedHead: string; playerText: string; now: string }):
        | { kind: 'started'; attemptId: string; event: StoredEvent }
        | { kind: 'duplicate'; attemptId: string }
        | { kind: 'busy'; attemptId: string }
        | { kind: 'stale'; head: string };
    token(storyId: string, attemptId: string, text: string): StoredEvent;
    /** Writes the player line and the reply, moves the head and drops the attempt's token events, only if the head is still the attempt's base;
     *  otherwise discards the attempt as stale. Returns the committed or discarded event. */
    commit(storyId: string, attemptId: string, ids: { player: string; reply: string }, now: string): StoredEvent;
    discard(storyId: string, attemptId: string, reason: 'interrupted' | 'failed' | 'stale'): StoredEvent;
    /** Attempts left running by a stopped server; discarded at startup. */
    unfinished(): Array<{ storyId: string; attemptId: string }>;
    eventsAfter(storyId: string, after: number, limit: number): StoredEvent[];
    /** The oldest event id still kept, for gap detection; 0 when none. */
    firstEventId(storyId: string): number;
}

export type Ports = Readonly<{ accounts: Accounts; sessions: Sessions; stories: Stories; turns: Turns; ids: Ids; clock: Clock }>;

/** The signed-in account behind a request, or null. Sessions die with their expiry, a changed epoch, or a disabled account. */
export function resolveSession(p: Ports, tokenHash: string): (SessionRecord & { account: AccountRecord }) | null {
    const s = p.sessions.get(tokenHash);
    if (!s) return null;
    const account = p.accounts.byId(s.accountId);
    if (!account || account.disabled || account.authEpoch !== s.authEpoch || Date.parse(s.expiresAt) <= p.clock.now().getTime()) {
        p.sessions.delete(tokenHash);
        return null;
    }
    return { ...s, account };
}

const summary = (s: StoryRecord, role: StoryRole): StorySummary => ({ id: s.id, title: s.title, role, createdAt: s.createdAt });

export function createStory(ctx: Context, p: Ports, input: { title: string; createKey: string | null }): StorySummary {
    const s = p.stories.create({ id: p.ids.next(), ownerId: ctx.accountId, title: input.title, createdAt: ctx.now.toISOString() }, input.createKey);
    const role = p.stories.role(s.id, ctx.accountId);
    if (!role) throw new Error('a created story has no owner membership');
    return summary(s, role);
}

/** null when the story does not exist or the account is not a member: callers answer both the same way. */
export function readStory(ctx: Context, p: Ports, storyId: string): StorySummary | null {
    const role = p.stories.role(storyId, ctx.accountId);
    if (!role) return null;
    const s = p.stories.get(storyId);
    return s ? summary(s, role) : null;
}

export function listStories(ctx: Context, p: Ports): StorySummary[] {
    return p.stories.listFor(ctx.accountId).map(s => summary(s, s.role));
}

export function viewStory(ctx: Context, p: Ports, storyId: string): StoryView | null {
    const story = readStory(ctx, p, storyId);
    if (!story) return null;
    return { story, head: p.turns.head(storyId), messages: p.turns.messages(storyId), attempt: p.turns.running(storyId), lastEventId: p.turns.lastEventId(storyId) };
}

export type SendResult =
    | { kind: 'not-found' } | { kind: 'refused'; reason: string }
    | { kind: 'busy'; attemptId: string } | { kind: 'stale'; head: string }
    | { kind: 'accepted'; attemptId: string; duplicate: boolean; event: StoredEvent | null };

/** Accept a player's turn (TURN-CONTRACT steps 1-2). The caller then runs the attempt; see runAttempt. */
export function sendTurn(ctx: Context, p: Ports, storyId: string, input: { commandId: string; expectedHead: string; text: string }): SendResult {
    const role = p.stories.role(storyId, ctx.accountId);
    if (!role) return { kind: 'not-found' };
    if (role === 'viewer') return { kind: 'refused', reason: 'Viewers cannot send turns.' };
    const r = p.turns.begin(storyId, { attemptId: p.ids.next(), commandId: input.commandId, expectedHead: input.expectedHead, playerText: input.text, now: ctx.now.toISOString() });
    switch (r.kind) {
        case 'started': return { kind: 'accepted', attemptId: r.attemptId, duplicate: false, event: r.event };
        case 'duplicate': return { kind: 'accepted', attemptId: r.attemptId, duplicate: true, event: null };
        default: return r;
    }
}

/** Stream the provider's reply into token events, then commit or discard (TURN-CONTRACT steps 2 and 5). */
export async function runAttempt(p: Ports, provider: Provider, storyId: string, attemptId: string, playerText: string, publish: (e: StoredEvent) => void, signal: AbortSignal): Promise<'committed' | 'discarded'> {
    try {
        for await (const text of provider.stream(playerText, signal)) publish(p.turns.token(storyId, attemptId, text));
        const done = p.turns.commit(storyId, attemptId, { player: p.ids.next(), reply: p.ids.next() }, p.clock.now().toISOString());
        publish(done);
        return done.type === 'committed' ? 'committed' : 'discarded';
    } catch {
        publish(p.turns.discard(storyId, attemptId, signal.aborted ? 'interrupted' : 'failed'));
        return 'discarded';
    }
}
