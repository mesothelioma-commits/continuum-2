// The HTTP application: routes, errors and protocol checks (ADR-0003). Built without listening, so tests can
// inject requests. main.ts wires it to configuration, storage and a port.
import Fastify, { type FastifyInstance } from 'fastify';
import { randomUUID } from 'node:crypto';
import { PROTOCOL, type Capabilities, type ErrorBody, type ErrorCode, type Health } from '@cn2/contracts';
import type { StorageProbe } from '@cn2/application';

export type AppDeps = Readonly<{
    build: string;
    storage: StorageProbe;
    logLevel?: string;
    trustProxy?: boolean;
}>;

const STATUS: Record<ErrorCode, number> = {
    malformed: 400, unauthenticated: 401, 'not-found': 404, conflict: 409, busy: 409, stale: 412, refused: 422,
    unavailable: 503, 'upgrade-required': 426, internal: 500,
};
export function errorBody(code: ErrorCode, message: string, traceId: string, retryable = false): ErrorBody {
    return { code, message, traceId, retryable };
}

export function buildApp(deps: AppDeps): FastifyInstance {
    const app = Fastify({
        logger: { level: deps.logLevel ?? 'info', redact: ['req.headers.cookie', 'req.headers.authorization'] },
        genReqId: () => randomUUID(),
        trustProxy: deps.trustProxy ?? false,
        disableRequestLogging: false,
    });
    const fail = (reply: import('fastify').FastifyReply, code: ErrorCode, message: string, retryable = false) =>
        reply.code(STATUS[code]).send(errorBody(code, message, String(reply.request.id), retryable));

    // A page from an older or newer build that speaks another protocol major is told to reload (ADR-0003 point 7).
    app.addHook('onRequest', async (req, reply) => {
        const sent = req.headers['x-cn2-protocol'];
        if (typeof sent === 'string' && req.url.startsWith('/api/v2/')) {
            const major = Number(sent.split('.')[0]);
            if (major !== PROTOCOL.major) return fail(reply, 'upgrade-required', 'This page is out of date. Reload to continue.');
        }
    });

    app.get('/health/live', async () => ({ status: 'ok' }));
    app.get('/health/ready', async (_req, reply) => {
        const storage = await deps.storage.check();
        const body: Health = { status: storage.ok ? 'ok' : 'not-ready', checks: { storage } };
        return reply.code(storage.ok ? 200 : 503).send(body);
    });
    app.get('/api/v2/capabilities', async (): Promise<Capabilities> => ({ protocol: { ...PROTOCOL }, build: deps.build, providers: [] }));

    app.setNotFoundHandler((_req, reply) => fail(reply, 'not-found', 'Not found.'));
    app.setErrorHandler((err, req, reply) => {
        const e = err as { statusCode?: number; validation?: unknown };
        if (e.validation || e.statusCode === 400) return fail(reply, 'malformed', 'The request was not understood.');
        req.log.error({ err }, 'unhandled error');
        return fail(reply, 'internal', 'Something went wrong on the server.', true);
    });
    return app;
}
