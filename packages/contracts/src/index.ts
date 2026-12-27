// Wire and state schemas shared by the server, worker and web app (docs/API-SPECIFICATION.md). Runtime-validated
// with zod; OpenAPI is generated from these in a later ticket.
import { z } from 'zod';

/** The /api/v2 protocol range this build speaks (ADR-0003 point 7). Changes inside v2 are additive. */
export const PROTOCOL = { major: 2, minor: 0 } as const;

export const Id = z.uuid();
export type Id = z.infer<typeof Id>;

export const ErrorCode = z.enum([
    'malformed', 'unauthenticated', 'not-found', 'conflict', 'busy', 'stale', 'refused', 'unavailable', 'upgrade-required', 'internal',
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
