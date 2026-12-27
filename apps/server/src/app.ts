// The HTTP application: routes, identity, authorization, telemetry and protocol checks (ADR-0003). Built without
// listening, so tests can inject requests; main.ts wires it to configuration, storage and a port.
//
// Identity: an HttpOnly session cookie. Every request gets a fresh Context (packages/core) built from the session;
// use cases in packages/application decide authorization. Writes need the session's CSRF token in X-CN2-CSRF and,
// when the browser sends an Origin, the server's own origin. Telemetry: every response carries X-Trace-Id, and one
// log line per request records trace, route, status, time and account, never story text or credentials.
import Fastify, { type FastifyInstance, type FastifyReply, type FastifyRequest } from 'fastify';
import { randomUUID } from 'node:crypto';
import { PROTOCOL, CreateStory, Id, SignIn, type Capabilities, type ErrorBody, type ErrorCode, type Health, type Me, type StoryList } from '@cn2/contracts';
import { createStory, listStories, readStory, resolveSession, type Context, type Ports, type Provider, type StorageProbe } from '@cn2/application';
import { COOKIE, SignInLimiter, newToken, readCookie, sessionCookie, tokenHash, verifyPassword } from './auth.ts';

export type AppDeps = Readonly<{
    build: string;
    storage: StorageProbe;
    ports: Ports;
    providers?: readonly Provider[];
    logLevel?: string;
    trustProxy?: boolean;
    publicOrigin?: string | null;
    sessionDays?: number;
    logStream?: { write(line: string): void };
}>;

const STATUS: Record<ErrorCode, number> = {
    malformed: 400, unauthenticated: 401, 'not-found': 404, conflict: 409, busy: 409, stale: 412, refused: 422,
    'rate-limited': 429, unavailable: 503, 'upgrade-required': 426, internal: 500, forbidden: 403,
};
export function errorBody(code: ErrorCode, message: string, traceId: string, retryable = false): ErrorBody {
    return { code, message, traceId, retryable };
}

type Signed = { account: { id: string; name: string }; csrf: string; tokenHash: string; authEpoch: number };
declare module 'fastify' {
    interface FastifyRequest { signed: Signed | null; started: bigint }
}

export function buildApp(deps: AppDeps): FastifyInstance {
    const app = Fastify({
        logger: { level: deps.logLevel ?? 'info', ...(deps.logStream ? { stream: deps.logStream } : {}) },
        genReqId: () => randomUUID(),
        trustProxy: deps.trustProxy ?? false,
        disableRequestLogging: true,
        bodyLimit: 256 * 1024,
    });
    const p = deps.ports;
    const sessionMs = (deps.sessionDays ?? 30) * 86_400_000;
    const secureCookies = (deps.publicOrigin ?? '').startsWith('https:');
    const limiter = new SignInLimiter();
    app.decorateRequest('signed', null);
    app.decorateRequest('started', 0n);

    const fail = (reply: FastifyReply, code: ErrorCode, message: string, retryable = false) =>
        reply.code(STATUS[code]).send(errorBody(code, message, String(reply.request.id), retryable));
    const NOT_FOUND = 'Not found.';

    app.addHook('onRequest', async (req, reply) => {
        req.started = process.hrtime.bigint();
        reply.header('x-trace-id', req.id);
        reply.header('cache-control', 'no-store');
        // A page from a build that speaks another protocol major is told to reload (ADR-0003 point 7).
        const sent = req.headers['x-cn2-protocol'];
        if (typeof sent === 'string' && req.url.startsWith('/api/v2/') && Number(sent.split('.')[0]) !== PROTOCOL.major) {
            return fail(reply, 'upgrade-required', 'This page is out of date. Reload to continue.');
        }
        const token = readCookie(req.headers.cookie, COOKIE);
        if (token) {
            const s = resolveSession(p, tokenHash(token));
            if (s) req.signed = { account: { id: s.account.id, name: s.account.name }, csrf: s.csrf, tokenHash: s.tokenHash, authEpoch: s.authEpoch };
        }
        if (req.method !== 'GET' && req.method !== 'HEAD') {
            const origin = req.headers.origin;
            const own = deps.publicOrigin ?? `${req.protocol}://${req.headers.host}`;
            if (origin && origin !== own) return fail(reply, 'forbidden', 'This request came from another site.');
            const signingIn = req.method === 'POST' && req.url === '/api/v2/sessions'; // guarded by Origin and the JSON body instead
            if (req.signed && !signingIn && req.headers['x-cn2-csrf'] !== req.signed.csrf) return fail(reply, 'forbidden', 'This page is out of date. Reload to continue.');
        }
    });
    app.addHook('onResponse', async (req, reply) => {
        req.log.info({
            traceId: req.id, method: req.method, route: req.routeOptions.url ?? 'unmatched', status: reply.statusCode,
            ms: Number(process.hrtime.bigint() - req.started) / 1e6, account: req.signed?.account.id ?? null,
        }, 'request');
    });

    /** The per-request context, or a 401 already sent. */
    const contextFor = (req: FastifyRequest, reply: FastifyReply): Context | null => {
        if (!req.signed) { void fail(reply, 'unauthenticated', 'Sign in to continue.'); return null; }
        return Object.freeze({
            accountId: req.signed.account.id, worldId: null, campaignId: null, branchId: null, actorId: null,
            principal: Object.freeze({ kind: 'account' as const, id: req.signed.account.id }), authEpoch: req.signed.authEpoch, baseRevision: null,
            now: p.clock.now(), traceId: String(req.id), signal: AbortSignal.timeout(60_000),
        });
    };

    app.get('/health/live', async () => ({ status: 'ok' }));
    app.get('/health/ready', async (_req, reply) => {
        const storage = await deps.storage.check();
        const body: Health = { status: storage.ok ? 'ok' : 'not-ready', checks: { storage } };
        return reply.code(storage.ok ? 200 : 503).send(body);
    });
    app.get('/api/v2/capabilities', async (): Promise<Capabilities> => ({
        protocol: { ...PROTOCOL }, build: deps.build,
        providers: (deps.providers ?? []).map(x => ({ id: x.id, kind: x.kind, available: true })),
    }));

    app.post('/api/v2/sessions', async (req, reply) => {
        const body = SignIn.safeParse(req.body);
        if (!body.success) return fail(reply, 'malformed', 'Enter a name and a password.');
        const key = `${body.data.name.toLowerCase()}|${req.ip}`;
        const now = p.clock.now();
        if (limiter.blocked(key, now.getTime())) return fail(reply, 'rate-limited', 'Too many attempts. Try again in a few minutes.', true);
        const account = p.accounts.byName(body.data.name);
        const ok = await verifyPassword(body.data.password, account?.passwordHash ?? null);
        if (!ok || !account || account.disabled) {
            limiter.fail(key, now.getTime());
            return fail(reply, 'unauthenticated', 'That name and password do not match an account.');
        }
        limiter.clear(key);
        const token = newToken(), csrf = newToken();
        p.sessions.create({ tokenHash: tokenHash(token), accountId: account.id, csrf, authEpoch: account.authEpoch, createdAt: now.toISOString(), expiresAt: new Date(now.getTime() + sessionMs).toISOString() });
        req.signed = { account: { id: account.id, name: account.name }, csrf, tokenHash: tokenHash(token), authEpoch: account.authEpoch };
        const me: Me = { accountId: account.id, name: account.name, csrf };
        return reply.code(201).header('set-cookie', sessionCookie(token, sessionMs / 1000, secureCookies)).send(me);
    });
    app.get('/api/v2/me', async (req, reply) => {
        if (!req.signed) return fail(reply, 'unauthenticated', 'Sign in to continue.');
        const me: Me = { accountId: req.signed.account.id, name: req.signed.account.name, csrf: req.signed.csrf };
        return me;
    });
    app.delete('/api/v2/sessions/current', async (req, reply) => {
        if (req.signed) p.sessions.delete(req.signed.tokenHash);
        return reply.code(204).header('set-cookie', sessionCookie('', 0, secureCookies)).send();
    });

    app.get('/api/v2/stories', async (req, reply) => {
        const ctx = contextFor(req, reply);
        if (!ctx) return reply;
        const list: StoryList = { stories: listStories(ctx, p) };
        return list;
    });
    app.post('/api/v2/stories', async (req, reply) => {
        const ctx = contextFor(req, reply);
        if (!ctx) return reply;
        const body = CreateStory.safeParse(req.body);
        const key = req.headers['idempotency-key'];
        if (!body.success || (key !== undefined && !Id.safeParse(key).success)) return fail(reply, 'malformed', 'A story needs a title.');
        return reply.code(201).send(createStory(ctx, p, { title: body.data.title, createKey: typeof key === 'string' ? key : null }));
    });
    app.get<{ Params: { id: string } }>('/api/v2/stories/:id', async (req, reply) => {
        const ctx = contextFor(req, reply);
        if (!ctx) return reply;
        const story = Id.safeParse(req.params.id).success ? readStory(ctx, p, req.params.id) : null;
        return story ?? fail(reply, 'not-found', NOT_FOUND);
    });

    app.setNotFoundHandler((_req, reply) => fail(reply, 'not-found', NOT_FOUND));
    app.setErrorHandler((err, req, reply) => {
        const e = err as { statusCode?: number; validation?: unknown };
        if (e.validation || (e.statusCode && e.statusCode >= 400 && e.statusCode < 500)) return fail(reply, 'malformed', 'The request was not understood.');
        req.log.error({ traceId: req.id, err: { message: (err as Error).message, stack: (err as Error).stack } }, 'unhandled error');
        return fail(reply, 'internal', 'Something went wrong on the server.', true);
    });
    return app;
}
