// Use cases and the ports they need. Adapters (persistence, intelligence, the HTTP server) implement the ports;
// use cases never reach past them. Authorization is decided here, once, for every entry point (CLAUDE.md
// invariant 1): a story is visible only to its members, and to anyone else it does not exist.
import type { Context } from '@cn2/core';
import type { StoryRole, StorySummary } from '@cn2/contracts';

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

export type Ports = Readonly<{ accounts: Accounts; sessions: Sessions; stories: Stories; ids: Ids; clock: Clock }>;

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
