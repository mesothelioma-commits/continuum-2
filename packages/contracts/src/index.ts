// Wire and state schemas shared by the server, worker and web app (docs/API-SPECIFICATION.md). Runtime-validated
// with zod; OpenAPI is generated from these in a later ticket.
import { z } from 'zod';

/** The /api/v2 protocol range this build speaks (ADR-0003 point 7). Changes inside v2 are additive. */
export const PROTOCOL = { major: 2, minor: 0 } as const;

export const Id = z.uuid();
export type Id = z.infer<typeof Id>;

export const ErrorCode = z.enum([
    'malformed', 'unauthenticated', 'forbidden', 'not-found', 'conflict', 'busy', 'stale', 'refused', 'rate-limited', 'unavailable',
    'upgrade-required', 'internal',
]);
export type ErrorCode = z.infer<typeof ErrorCode>;

/** Every error: a stable code, a safe message, the trace id and whether a retry can help. Never raw provider text. */
export const ErrorBody = z.object({
    code: ErrorCode,
    message: z.string(),
    traceId: z.string(),
    retryable: z.boolean(),
    details: z.array(z.object({ path: z.string(), problem: z.string() })).optional(),
});
export type ErrorBody = z.infer<typeof ErrorBody>;

export const Capabilities = z.object({
    protocol: z.object({ major: z.number().int(), minor: z.number().int() }),
    build: z.string(),
    providers: z.array(z.object({ id: z.string(), kind: z.enum(['mock', 'api', 'local']), available: z.boolean() })),
});
export type Capabilities = z.infer<typeof Capabilities>;

export const Health = z.object({ status: z.enum(['ok', 'not-ready']), checks: z.record(z.string(), z.object({ ok: z.boolean(), detail: z.string().optional() })) });
export type Health = z.infer<typeof Health>;

// Sessions (P03.3). A browser signs in with a name and password and gets an HttpOnly session cookie; writes also
// carry the session's CSRF token in the X-CN2-CSRF header.
export const AccountName = z.string().trim().min(2).max(40).regex(/^[\p{L}\p{N} ._-]+$/u, 'letters, numbers, spaces, dots, dashes and underscores');
export const SignIn = z.object({ name: AccountName, password: z.string().min(1).max(200) });
export type SignIn = z.infer<typeof SignIn>;
export const Me = z.object({ accountId: Id, name: z.string(), csrf: z.string() });
export type Me = z.infer<typeof Me>;

// Stories. Only members see a story; to anyone else it does not exist (404, never 403).
export const StoryRole = z.enum(['owner', 'player', 'viewer']);
export type StoryRole = z.infer<typeof StoryRole>;
export const CreateStory = z.object({ title: z.string().trim().min(1).max(120) });
export type CreateStory = z.infer<typeof CreateStory>;
export const StorySummary = z.object({ id: Id, title: z.string(), role: StoryRole, createdAt: z.iso.datetime() });
export type StorySummary = z.infer<typeof StorySummary>;
export const StoryList = z.object({ stories: z.array(StorySummary) });
export type StoryList = z.infer<typeof StoryList>;

// Turns and the story event stream (P03.4, docs/TURN-CONTRACT.md, ADR-0003). The head names the latest committed
// message; a turn names the head it expects. Streamed text is provisional until the committed event.
export const MessageRole = z.enum(['player', 'reply']);
export const Message = z.object({ id: Id, role: MessageRole, text: z.string(), seq: z.number().int() });
export type Message = z.infer<typeof Message>;
export const Attempt = z.object({ attemptId: Id, commandId: Id, playerText: z.string(), text: z.string() });
export type Attempt = z.infer<typeof Attempt>;
export const StoryView = z.object({ story: StorySummary, head: z.string(), messages: z.array(Message), attempt: Attempt.nullable(), lastEventId: z.number().int() });
export type StoryView = z.infer<typeof StoryView>;
export const SendTurn = z.object({ commandId: Id, expectedHead: z.string(), text: z.string().trim().min(1).max(8000) });
export type SendTurn = z.infer<typeof SendTurn>;
export const TurnReceipt = z.object({ attemptId: Id, duplicate: z.boolean() });
export type TurnReceipt = z.infer<typeof TurnReceipt>;

export type StoryEvent =
    | { type: 'started'; data: { attemptId: string; commandId: string; playerText: string; head: string } }
    | { type: 'token'; data: { attemptId: string; text: string } }
    | { type: 'committed'; data: { attemptId: string; head: string; messages: Message[] } }
    | { type: 'discarded'; data: { attemptId: string; commandId: string; playerText: string; reason: 'interrupted' | 'failed' | 'stale' } };
