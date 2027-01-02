// Model connections, calls and spending limits (P08.1, ADR-0001, docs/AI-ORCHESTRATION.md "Provider signal contract").
// The application asks for work by purpose; which connection and model answer it is the owner's choice. Every call
// leaves one receipt in one shape, whatever the provider: what it was for, who answered, timing, attempts, how it
// ended, what it used and what it cost. What is not known stays unknown (null), never zero.
import { privateOption, privateModelUrl, type ModelRouting, type RuntimeContract } from '@cn2/contracts';
import type { Context } from '@cn2/core';
import type { RuntimeStatus } from '@cn2/contracts';
import { runtimeBudgetProblem } from './runtime.ts';

export type ChatMessage = Readonly<{ role: 'system' | 'user' | 'assistant'; content: string }>;
/** core: the player's turn (narration, tracking, checks). background: everything a story can do without for a while. */
export type Lane = 'core' | 'background';
export type ModelRequest = Readonly<{
    /** Local fence for queued calls, never part of a provider request. */
    routingRevision?: number;
    purpose: string;
    lane: Lane;
    messages: readonly ChatMessage[];
    maxOutput?: number;
    trackerRetry?: boolean;
    /** A bounded regeneration must never fan out into additional transport attempts. */
    singleAttempt?: boolean;
    backgroundRetry?: boolean;
    /** The answer is JSON: asked of the provider where it supports that; always validated by the caller. */
    json?: boolean;
    storyId?: string | null;
    attemptId?: string | null;
}>;

/** How a call ended. Only 'stop' is a complete answer. */
export type Finish = 'stop' | 'length' | 'filter' | 'incomplete' | 'cancelled' | 'error';
export type CallErrorKind =
    | 'none-configured' | 'limit' | 'paused' | 'auth' | 'not-found' | 'bad-request' | 'too-long' | 'busy' | 'unreachable' | 'timeout' | 'cancelled' | 'provider';
export type CallError = Readonly<{
    kind: CallErrorKind;
    message: string;
    retryable: boolean;
    /** The provider may have done (and billed) the work. */
    ambiguous: boolean;
}>;
export type Usage = Readonly<{
    input: number | null;
    output: number | null;
    cached: number | null;
    /** A reported subset of output tokens. Never add it to cost twice. */
    reasoning?: number;
    /** false: our own estimate. */
    measured: boolean;
}>;
export type CallReceipt = Readonly<{
    id: string;
    purpose: string;
    lane: Lane;
    storyId: string | null;
    attemptId: string | null;
    connection: string | null;
    adapter: string | null;
    model: string | null;
    startedAt: string;
    firstTextMs: number | null;
    /** Elapsed time waiting for declared inference capacity, included in totalMs. */
    queueMs?: number;
    totalMs: number;
    /** Requests sent. A second is sent only when the first was certainly not taken. */
    attempts: number;
    finish: Finish;
    /** The provider's own word for how it ended. */
    native: string | null;
    /** The provider's id for the request, if it gave one. */
    providerId: string | null;
    inputEstimate?: number;
    outputLimit?: number;
    usage: Usage;
    /** Millionths of a dollar; null when unknown. */
    costMicros: number | null;
    error: CallError | null;
}>;
export type ModelAnswer = Readonly<{ text: string; receipt: CallReceipt }>;

/** The port every orchestration step uses. It never throws for a provider's failure: the receipt says what happened. */
export interface Models {
    /** Hold one set of destinations for an orchestration step, stopping after an administrator changes them. */
    pin?(): Models & { current(): boolean; strict: boolean };
    runtimeStatus?(): RuntimeStatus[];
    ask(req: ModelRequest, signal: AbortSignal, onText?: (piece: string) => void): Promise<ModelAnswer>;
    /** Is there a connection for this purpose? */
    ready(purpose: string): boolean;
    /** What the model for this purpose can hold and write, in tokens; null when none is set up. */
    room(purpose: string): TokenRoom | null;
}
export const isComplete = (a: ModelAnswer) => a.receipt.finish === 'stop' && a.receipt.error === null;

// ---- connections ----------------------------------------------------------------------------------------------

export type AdapterId = 'openai' | 'anthropic' | 'ollama';
/** Prices in millionths of a dollar per million tokens. */
export type Prices = Readonly<{ input: number; output: number }>;
export type Connection = Readonly<{
    runtime?: RuntimeContract | undefined;
    id: string;
    name: string;
    adapter: AdapterId;
    /** api: a provider reached over the network, billed. local: the owner's own service, free. */
    kind: 'api' | 'local';
    baseUrl: string;
    model: string;
    /** What the model can hold and write, in tokens. */
    contextTokens: number;
    maxOutput: number;
    trackerOutput?: number | undefined;
    trackerRetryOutput?: number | undefined;
    prices: Prices | null;
    /** Fields added to the request body (the provider's own settings). */
    extra: Readonly<Record<string, unknown>>;
    enabled: boolean;
}>;
/** Which connection serves a purpose; '*' serves the rest. */
export type Assignment = Readonly<{ purpose: string; connectionId: string; model: string | null }>;

/** A daily limit the owner set. None exist until they do. `scope`: 'all' stories together, or one story's id. */
export type Limit = Readonly<{ id: string; scope: string; lane: 'all' | 'background'; calls: number | null; costMicros: number | null }>;
/** `reservedMicros`: what calls in flight could still cost. `unknownCost`: calls whose cost no one reported. */
export type Spending = Readonly<{ calls: number; costMicros: number; unknownCost: number; reservedMicros: number }>;
export type Pause = 'off' | 'background' | 'all';
export type Reservation = Readonly<{
    id: string; purpose: string; lane: Lane; storyId: string | null; attemptId: string | null; connection: string; model: string;
    estimateMicros: number | null; startedAt: string; day: string;
}>;

export interface ModelStore {
    connections(): Connection[];
    putConnection(c: Connection): void;
    deleteConnection(id: string): boolean;
    assignments(): Assignment[];
    routing(): ModelRouting;
    routingRevision(): number;
    setAssignments(list: readonly Assignment[], routing?: ModelRouting, expectedRevision?: number): boolean;
    limits(): Limit[];
    setLimits(list: readonly Limit[]): void;
    /** The owner's pause: background work waits, or everything does. */
    paused(): Pause;
    setPaused(p: Pause): void;
    /**
     * One transaction: check every limit that applies against what was spent and what is reserved today, then reserve
     * this call. The last free call goes to exactly one asker (LLM-304, LLM-403).
     */
    reserve(r: Reservation): { ok: true } | { ok: false; limit: Limit; why: 'calls' | 'cost' | 'unpriced' };
    /** The call as it ended, in place of its reservation. A receipt is stored once. */
    settle(receipt: CallReceipt): void;
    /** Reservations a stopped server left: counted as calls whose cost is unknown. Returns how many. */
    recover(): number;
    receipts(storyId: string | null, limit: number): CallReceipt[];
    spent(day: string, storyId: string | null): { all: Spending; background: Spending };
}
/** Keys are kept apart from the database (so no backup or copy of it holds one) and no use case ever returns one. */
export interface Secrets {
    has(connectionId: string): boolean;
    get(connectionId: string): string | null;
    set(connectionId: string, key: string): void;
    delete(connectionId: string): void;
}
export interface Admins { isAdmin(accountId: string): boolean }

export const dayOf = (d: Date) => d.toISOString().slice(0, 10);

/** Whether a call fits a limit, given what was spent. Pure, so the store and its tests share it. */
export function limitProblem(l: Limit, spent: Spending, estimateMicros: number | null): 'calls' | 'cost' | 'unpriced' | null {
    if (l.calls !== null && spent.calls >= l.calls) return 'calls';
    if (l.costMicros === null) return null;
    if (estimateMicros === null) return 'unpriced';
    // A free call never breaks a cost limit; any other must fit with all that is in flight.
    if (estimateMicros > 0 && spent.costMicros + spent.reservedMicros + estimateMicros > l.costMicros) return 'cost';
    return null;
}

// ---- the owner's use cases ------------------------------------------------------------------------------------

export type AdminPorts = Readonly<{ admins: Admins; models: ModelStore; secrets: Secrets; clock: { now(): Date }; runtimeStatus?: (() => RuntimeStatus[]) | undefined }>;
export type AdminResult<T> = { kind: 'forbidden' } | { kind: 'refused'; reason: string } | { kind: 'missing' } | { kind: 'ok'; value: T };
export type ConnectionView = Connection & { hasKey: boolean };
export type ModelSettings = { connections: ConnectionView[]; runtimeStatus?: RuntimeStatus[]; assignments: Assignment[]; routing: ModelRouting; routingRevision: number; limits: Limit[]; paused: Pause; today: { all: Spending; background: Spending } };

/** What is wrong with a connection, or null. */
export type TokenRoom = { contextTokens: number; maxOutput: number; trackerOutput?: number | undefined; trackerRetryOutput?: number | undefined };
export function trackerBudget(room: TokenRoom, retry = false): number {
    const normal = room.trackerOutput ?? Math.min(6000,room.maxOutput);
    return retry ? room.trackerRetryOutput ?? Math.max(normal,Math.min(10000,room.maxOutput)) : normal;
}

export function connectionProblem(c: Connection): string | null {
    let u: URL;
    try { u = new URL(c.baseUrl); } catch { return 'The address is not a web address.'; }
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return 'The address must start with https:// or http://.';
    if (u.username || u.password) return 'Put the key in the key field, not in the address.';
    if (u.search || u.hash) return 'The address must not carry a query.';
    if (c.kind === 'api' && u.protocol !== 'https:') return 'A provider\'s address must use https. For an address without it, choose a local service.';
    if (c.maxOutput >= c.contextTokens) return 'The model must be able to hold more than it writes.';
    const normal = trackerBudget(c), retry = trackerBudget(c,true);
    if (![normal,retry].every(n=>Number.isInteger(n) && n>=100 && n<c.contextTokens && n<=1_000_000) ||
        normal > c.maxOutput || retry < normal) return 'Check tracker limits. The first must fit the usual output limit and the retry must fit the context and be at least the first.';
    const roles=c.extra['cn2Roles'];
    if (roles!==undefined && (!roles || Array.isArray(roles) || typeof roles!=='object' ||
        Object.entries(roles).some(([key,value])=> !/^(?:narrate|intent|extract|review|character|memory|world|npc|relate|edit|scene|campaign|create-campaign|simulate|summary)(?:-retry)?$/.test(key) ||
            !value || typeof value!=='object' || Array.isArray(value) ||
            Object.keys(value).some(k=>!['reasoning_effort','reasoning','thinking','enable_thinking'].includes(k)))))
        return 'Check cn2Roles. Use a role name and only reasoning settings supported by the service.';
    if (privateOption(c.extra)) return 'Extra settings must not hold credentials. Use the separate key field.';
    return null;
}
const view = (p: AdminPorts, c: Connection): ConnectionView => ({ ...c, extra: privateOption(c.extra) ? {} : c.extra, hasKey: p.secrets.has(c.id) });
const isAdmin = (ctx: Context, p: AdminPorts) => p.admins.isAdmin(ctx.accountId);

/** Everything about connections but their keys. Administrators only. */
export function modelSettings(ctx: Context, p: AdminPorts): AdminResult<ModelSettings> {
    if (!isAdmin(ctx, p)) return { kind: 'forbidden' };
    return {
        kind: 'ok', value: {
            ...(p.runtimeStatus ? {runtimeStatus:p.runtimeStatus()} : {}),
            connections: p.models.connections().map(c => view(p, c)), assignments: p.models.assignments(), routing: p.models.routing(), routingRevision:p.models.routingRevision(), limits: p.models.limits(),
            paused: p.models.paused(), today: p.models.spent(dayOf(p.clock.now()), null),
        },
    };
}
/** Add or change a connection. `key`: a new key, '' to remove it, undefined to leave it as it is. */
export function saveConnection(ctx: Context, p: AdminPorts, c: Connection, key?: string): AdminResult<ConnectionView> {
    if (!isAdmin(ctx, p)) return { kind: 'forbidden' };
    const bad = connectionProblem(c);
    if (bad) return { kind: 'refused', reason: bad };
    const resources = runtimeBudgetProblem([...p.models.connections().filter(x => x.id !== c.id), c], p.models.assignments());
    if (resources) return { kind: 'refused', reason: resources };
    if (key !== undefined && /[^\x20-\x7e]/.test(key)) return { kind: 'refused', reason: 'That key has a character in it that keys do not have.' };
    const was = p.models.connections().find(x => x.id === c.id);
    // A key belongs to the address it was entered for: it never follows a connection to another one by itself.
    if (was && key === undefined && p.secrets.has(c.id) && new URL(was.baseUrl).origin !== new URL(c.baseUrl).origin) {
        return { kind: 'refused', reason: 'The address changed. Enter the key again for the new address.' };
    }
    p.models.putConnection(c);
    if (key !== undefined) { if (key) p.secrets.set(c.id, key); else p.secrets.delete(c.id); }
    return { kind: 'ok', value: view(p, c) };
}
export function removeConnection(ctx: Context, p: AdminPorts, id: string): AdminResult<null> {
    if (!isAdmin(ctx, p)) return { kind: 'forbidden' };
    if (!p.models.deleteConnection(id)) return { kind: 'missing' };
    p.secrets.delete(id);
    return { kind: 'ok', value: null };
}
export function assignModels(ctx: Context, p: AdminPorts, list: readonly Assignment[], routing?: ModelRouting, revision?: number): AdminResult<Assignment[]> | {kind:'conflict'} {
    if (!isAdmin(ctx, p)) return { kind: 'forbidden' };
    if ((routing || revision !== undefined) && revision !== p.models.routingRevision()) return {kind:'conflict'};
    const known = new Set(p.models.connections().map(c => c.id));
    if (list.some(a => !known.has(a.connectionId))) return { kind: 'refused', reason: 'That connection does not exist.' };
    if (new Set(list.map(a => a.purpose)).size !== list.length) return { kind: 'refused', reason: 'A purpose is listed twice.' };
    if (routing) {
        const eligible = new Set(p.models.connections().filter(c => c.kind === 'local' && privateModelUrl(c.baseUrl)).map(c=>c.id));
        if (routing.local.some(id=>!eligible.has(id)) || new Set(routing.local).size !== routing.local.length)
            return { kind:'refused', reason:'Approve only local services on a loopback or private IP address, once each.' };
    }
    const resources = runtimeBudgetProblem(p.models.connections(), list);
    if (resources) return { kind: 'refused', reason: resources };
    if (!p.models.setAssignments(list, routing, revision)) return {kind:'conflict'};
    return { kind: 'ok', value: p.models.assignments() };
}
/** Set, change or lift limits (an empty list lifts them all). */
export function setLimits(ctx: Context, p: AdminPorts, list: readonly Limit[]): AdminResult<Limit[]> {
    if (!isAdmin(ctx, p)) return { kind: 'forbidden' };
    if (list.some(l => l.calls === null && l.costMicros === null)) return { kind: 'refused', reason: 'A limit needs a number of calls or a cost.' };
    if (new Set(list.map(l => l.id)).size !== list.length) return { kind: 'refused', reason: 'A limit is listed twice.' };
    p.models.setLimits(list);
    return { kind: 'ok', value: p.models.limits() };
}
export function pauseModels(ctx: Context, p: AdminPorts, paused: Pause): AdminResult<Pause> {
    if (!isAdmin(ctx, p)) return { kind: 'forbidden' };
    p.models.setPaused(paused);
    return { kind: 'ok', value: paused };
}
