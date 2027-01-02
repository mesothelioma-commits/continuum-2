// The HTTP application: routes, identity, authorization, telemetry and protocol checks (ADR-0003). Built without
// listening, so tests can inject requests; main.ts wires it to configuration, storage and a port.
//
// Identity: an HttpOnly session cookie. Every request gets a fresh Context (packages/core) built from the session;
// use cases in packages/application decide authorization. Writes need the session's CSRF token in X-CN2-CSRF and,
// when the browser sends an Origin, the server's own origin. Telemetry: every response carries X-Trace-Id, and one
// log line per request records trace, route, status, time and account, never story text or credentials.
import Fastify, { type FastifyInstance, type FastifyReply, type FastifyRequest } from 'fastify';
import { randomUUID } from 'node:crypto';
import { CampaignMove, Correction, type CorrectionPreview, AnotherReply, SwitchBranch, UpdateBranch, ChangeStory, DeleteStory, PROTOCOL, PROTOCOL_MIN_MINOR, CreateStory, Id, LinesQuery, ViewQuery, SendTurn, SignIn, LivedQuery, RoutesQuery, SaveNote, WorldCommand, EditLine, RestoreRevision, DeleteLine, UndoEvent, ForkBranch, RunCommand, PreviewCommand, ApplyPreview, ChangePacks, PackAction, ChangeModules, type ChangeReceipt, type ForkReceipt, type PreviewReceipt, type ModuleCatalog, type Capabilities, type ErrorBody, type ErrorCode, type Health, type Me, type StoryList, type TurnReceipt, type TurnStatus } from '@cn2/contracts';
import { campaignMove, anotherReply, compareBranches, listBranches, switchBranch, updateBranch, createStory, readHome, changeStory, deleteStory, CreateRefused, readLines, readStory, readPerson, readPhone, readTies, readPages, readJournal, readMap, readRoutes, readLived, saveNote, deleteNote, readThing, readThings, isPractice, practiceWriter, resolveSession, runAttempt, sendTurn, viewStory, worldCommand, editLine, restoreRevision, deleteLine, undoEvent, forkStory, headText, lineRevisions, turnStatus, CreateConflict, runCommand, previewCommand, previewCorrection, readChoices, applyPreview, changePacks, packAction, changeModules, moduleCatalog, type WireProblem, type Director, type ChangeResult, type Context, type Ports, type Provider, type Secrets, type StorageProbe, type StoredEvent } from '@cn2/application';
import { existsSync } from 'node:fs';
import fastifyStatic from '@fastify/static';
import { chatBridge } from './chat-bridge.ts';
import { chatRoutes } from './chat-routes.ts';
import { memorySecrets } from './secrets.ts';
import { modelRoutes } from './model-routes.ts';
import { storyAiRoutes } from './story-ai-routes.ts';
import { worldRoutes } from './world-routes.ts';
import { fileRoutes } from './file-routes.ts';
import type { AdminActivity } from '@cn2/contracts';
import { accountRoutes } from './account-routes.ts';
import { partyRoutes } from './party-routes.ts';
import { assetRoutes } from './asset-routes.ts';
import { libraryRoutes } from './library-routes.ts';
import type { Backups } from './backups.ts';
import { createHub, type Hub } from './hub.ts';
import { COOKIE, SignInLimiter, newToken, readCookie, sessionCookie, tokenHash, verifyPassword } from './auth.ts';

export type AppDeps = Readonly<{
    build: string;
    storage: StorageProbe;
    ports: Ports;
    providers?: readonly Provider[];
    integrations?: import('./optional.ts').Integrations;
    partyModels?: import('@cn2/application').Models;
    /** The role graph and what is set up to write with it (P08); a story is written by it whenever `kind` is not null. */
    director?: Readonly<{ writer: Director; kind: () => 'api' | 'local' | null }>;
    /** Who listens to which story; shared with the worker (main.ts). */
    hub?: Hub;
    /** Where provider keys are kept (main.ts: a file beside the database). */
    secrets?: Secrets;
    chatSecrets?: Secrets;
    logLevel?: string;
    trustProxy?: boolean;
    publicOrigin?: string | null;
    sessionDays?: number;
    logStream?: { write(line: string): void };
    /** The built web app (apps/web/dist), served at /. */
    webRoot?: string | null;
    /** Seconds between keep-alive comments on event streams. */
    heartbeatSeconds?: number;
    /** Checked copies of the whole database (main.ts: files beside it). */
    backups?: Backups;
    /** The database's size and what is left on its disk. */
    disk?: () => { bytes: number | null; free: number | null };
    /** Called after a turn commits (wakes the worker). */
    onCommitted?: () => void;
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
        logController: new Fastify.LogController({ disableRequestLogging: true }),
        bodyLimit: 256 * 1024,
    });
    const p = deps.ports;
    const sessionMs = (deps.sessionDays ?? 30) * 86_400_000;
    const secureCookies = (deps.publicOrigin ?? '').startsWith('https:');
    const limiter = new SignInLimiter();
    const kindReady = () => deps.director?.kind() ?? null;
    app.decorateRequest('signed', null);
    app.decorateRequest('started', 0n);

    const fail = (reply: FastifyReply, code: ErrorCode, message: string, retryable = false) =>
        reply.code(STATUS[code]).send(errorBody(code, message, String(reply.request.id), retryable));
    const NOT_FOUND = 'Not found.';

    app.addHook('onRequest', async (req, reply) => {
        req.started = process.hrtime.bigint();
        reply.header('x-trace-id', req.id);
        reply.header('cache-control', 'no-store');
        // A page from a build outside the protocol range (another major, or a minor older than the oldest served) is told
        // to reload (ADR-0003 point 7).
        const sent = req.headers['x-cn2-protocol'];
        const [major, minor] = typeof sent === 'string' ? sent.split('.').map(Number) : [];
        if (typeof sent === 'string' && req.url.startsWith('/api/v2/') && (major !== PROTOCOL.major || !(Number(minor) >= PROTOCOL_MIN_MINOR))) {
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
    // A bounded view of successful operations on this instance. Never collect parameters or bodies.
    const actions: Record<string, AdminActivity['action']> = {
        'POST /api/v2/admin/accounts': 'create', 'PATCH /api/v2/admin/accounts/:aid': 'account',
        'PUT /api/v2/admin/models/connections': 'connection', 'DELETE /api/v2/admin/models/connections/:cid': 'remove',
        'PUT /api/v2/admin/models/assignments': 'assign', 'PUT /api/v2/admin/models/limits': 'limits',
        'PUT /api/v2/admin/models/pause': 'pause', 'POST /api/v2/admin/backups': 'backup',
    };
    const recent: Array<Omit<AdminActivity, 'you'> & { by: string }> = [];
    app.addHook('onResponse', async (req, reply) => {
        const action = actions[`${req.method} ${req.routeOptions.url}`];
        if (action && req.signed && reply.statusCode >= 200 && reply.statusCode < 300) {
            recent.unshift({ action, at: p.clock.now().toISOString(), by: req.signed.account.id });
            if (recent.length > 30) recent.pop();
        }
        req.log.info({
            traceId: req.id, method: req.method, route: req.routeOptions.url ?? 'unmatched', status: reply.statusCode,
            ms: Number(process.hrtime.bigint() - req.started) / 1e6, account: req.signed?.account.id ?? null,
        }, 'request');
    });

    /** The per-request context, or a 401 already sent. */
    const contextFor = (req: FastifyRequest, reply: FastifyReply, timeoutMs = 60_000): Context | null => {
        if (req.signed && req.headers['x-cn2-account'] && req.headers['x-cn2-account'] !== req.signed.account.id) {
            void fail(reply,'unauthenticated','The signed-in account changed.'); return null;
        }
        if (!req.signed) { void fail(reply, 'unauthenticated', 'Sign in to continue.'); return null; }
        return Object.freeze({
            accountId: req.signed.account.id, worldId: null, campaignId: null, branchId: null, actorId: null,
            principal: Object.freeze({ kind: 'account' as const, id: req.signed.account.id }), authEpoch: req.signed.authEpoch, baseRevision: null,
            now: p.clock.now(), traceId: String(req.id), signal: AbortSignal.timeout(timeoutMs),
        });
    };

    app.get('/health/live', async () => ({ status: 'ok' }));
    app.get('/health/ready', async (_req, reply) => {
        const storage = await deps.storage.check();
        const body: Health = { status: storage.ok ? 'ok' : 'not-ready', checks: { storage } };
        return reply.code(storage.ok ? 200 : 503).send(body);
    });
    app.get('/api/v2/capabilities', async (): Promise<Capabilities> => ({
        protocol: { ...PROTOCOL, minMinor: PROTOCOL_MIN_MINOR }, build: deps.build,
        providers: [...(kindReady() ? [{ id: 'connection', kind: kindReady()!, available: true }] : []), ...(deps.providers ?? []).map(x => ({ id: x.id, kind: x.kind, available: true }))],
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
        const me: Me = { accountId: account.id, name: account.name, csrf, admin: p.admins.isAdmin(account.id) };
        return reply.code(201).header('set-cookie', sessionCookie(token, sessionMs / 1000, secureCookies)).send(me);
    });
    app.get('/api/v2/me', async (req, reply) => {
        if (!req.signed) return fail(reply, 'unauthenticated', 'Sign in to continue.');
        const me: Me = { accountId: req.signed.account.id, name: req.signed.account.name, csrf: req.signed.csrf, admin: p.admins.isAdmin(req.signed.account.id) };
        return me;
    });
    app.delete('/api/v2/sessions/current', async (req, reply) => {
        if (req.signed) p.sessions.delete(req.signed.tokenHash);
        return reply.code(204).header('set-cookie', sessionCookie('', 0, secureCookies)).send();
    });

    app.get('/api/v2/stories', async (req, reply) => {
        const ctx = contextFor(req, reply);
        if (!ctx) return reply;
        const list: StoryList = readHome(ctx, p);
        return list;
    });
    app.post('/api/v2/stories', async (req, reply) => {
        const ctx = contextFor(req, reply);
        if (!ctx) return reply;
        const body = CreateStory.safeParse(req.body);
        const key = req.headers['idempotency-key'];
        if (!body.success || (key !== undefined && !Id.safeParse(key).success)) return fail(reply, 'malformed', 'A story needs a title.');
        try {
            return reply.code(201).send(createStory(ctx, p, { ...body.data, createKey: typeof key === 'string' ? key : null }));
        } catch (e) {
            // The same Idempotency-Key with another title or template (ce9ebc9 audit A08): nothing was created or changed.
            if (e instanceof CreateConflict) return fail(reply, 'conflict', 'That Idempotency-Key was already used for a different story.');
            if (e instanceof CreateRefused) return fail(reply, 'refused', e.message);
            throw e;
        }
    });
    // Rename, pin, put away, and the trash (P10.2-5). Deleting for good takes the title written out.
    app.patch<{ Params: { id: string } }>('/api/v2/stories/:id', async (req, reply) => {
        const ctx = contextFor(req, reply);
        if (!ctx) return reply;
        const body = ChangeStory.safeParse(req.body);
        if (!body.success) return fail(reply, 'malformed', 'The request was not understood.');
        const r = Id.safeParse(req.params.id).success ? changeStory(ctx, p, req.params.id, body.data) : { kind: 'not-found' as const };
        return r.kind === 'ok' ? r.story : r.kind === 'refused' ? fail(reply, 'refused', r.reason) : fail(reply, 'not-found', NOT_FOUND);
    });
    app.delete<{ Params: { id: string } }>('/api/v2/stories/:id', async (req, reply) => {
        const ctx = contextFor(req, reply);
        if (!ctx) return reply;
        const body = DeleteStory.safeParse(req.body);
        if (!body.success) return fail(reply, 'malformed', 'The request was not understood.');
        const r = Id.safeParse(req.params.id).success ? deleteStory(ctx, p, req.params.id, body.data.title) : { kind: 'not-found' as const };
        return r.kind === 'ok' ? reply.code(204).send() : r.kind === 'refused' ? fail(reply, 'refused', r.reason) : fail(reply, 'not-found', NOT_FOUND);
    });
    app.get<{ Params: { id: string } }>('/api/v2/stories/:id', async (req, reply) => {
        const ctx = contextFor(req, reply);
        if (!ctx) return reply;
        const story = Id.safeParse(req.params.id).success ? readStory(ctx, p, req.params.id) : null;
        return story ?? fail(reply, 'not-found', NOT_FOUND);
    });

    // Turns and the event stream (P03.4). Replies are written by the server and keep going if a tab disconnects;
    // every tab follows the story's numbered events and resumes from the last one it saw (ADR-0003 points 2, 3, 6).
    const hub = deps.hub ?? createHub(), publish = hub.publish;
    const running = new Map<string, { storyId: string; ac: AbortController; done: Promise<unknown> }>();
    const afterCommit = deps.onCommitted ?? (() => {});
    const start = (storyId: string, attemptId: string, playerText: string, provider: Provider | Director, rewrite?:string) => {
        const ac = new AbortController();
        const done = runAttempt(p, provider, storyId, attemptId, playerText, publish(storyId), ac.signal, rewrite).then(r => { if (r === 'committed') afterCommit(); return r; })
            .catch(err => app.log.error({ attemptId, err: { message: (err as Error).message } }, 'attempt could not be settled'))
            .finally(() => running.delete(attemptId));
        running.set(attemptId, { storyId, ac, done });
    };
    for (const u of p.turns.unfinished()) { const d = p.turns.discard(u.storyId, u.attemptId, 'interrupted'); if (d) publish(u.storyId)(d); } // left by a stopped server
    // Fastify waits for active responses before onClose. Story streams have no natural end.
    const streams = new Set<() => void>();
    app.addHook('preClose', async () => {
        for (const end of streams) end();
    });
    // Stopping: cancel running replies and wait until each is recorded as discarded, before storage closes.
    app.addHook('onClose', async () => {
        const all = [...running.values()];
        for (const r of all) r.ac.abort(new Error('server stopping'));
        await Promise.all(all.map(r => r.done));
    });

    app.get<{ Params: { id: string } }>('/api/v2/stories/:id/view', async (req, reply) => {
        const ctx = contextFor(req, reply);
        if (!ctx) return reply;
        const q = ViewQuery.safeParse(req.query);
        if (!q.success) return fail(reply, 'malformed', 'The request was not understood.');
        const view = Id.safeParse(req.params.id).success ? viewStory(ctx, p, req.params.id, q.data) : null;
        return view ?? fail(reply, 'not-found', NOT_FOUND);
    });
    app.get<{ Params: { id: string } }>('/api/v2/stories/:id/lines', async (req, reply) => {
        const ctx = contextFor(req, reply);
        if (!ctx) return reply;
        const q = LinesQuery.safeParse(req.query);
        if (!q.success) return fail(reply, 'malformed', 'The request was not understood.');
        const page = Id.safeParse(req.params.id).success ? readLines(ctx, p, req.params.id, q.data) : null;
        return page ?? fail(reply, 'not-found', NOT_FOUND);
    });
    // What the player's character can tell about: everything, one thing, one person. Something they cannot know of answers as something that does not exist.
    app.get<{ Params: { id: string } }>('/api/v2/stories/:id/things', async (req, reply) => {
        const ctx = contextFor(req, reply);
        if (!ctx) return reply;
        return (Id.safeParse(req.params.id).success ? readThings(ctx, p, req.params.id) : null) ?? fail(reply, 'not-found', NOT_FOUND);
    });
    app.get<{ Params: { id: string; person: string } }>('/api/v2/stories/:id/people/:person', async (req, reply) => {
        const ctx = contextFor(req, reply);
        if (!ctx) return reply;
        return (Id.safeParse(req.params.id).success ? readPerson(ctx, p, req.params.id, req.params.person) : null) ?? fail(reply, 'not-found', NOT_FOUND);
    });
    app.get<{ Params: { id: string } }>('/api/v2/stories/:id/phone', async (req, reply) => {
        const ctx = contextFor(req, reply);
        if (!ctx) return reply;
        return (Id.safeParse(req.params.id).success ? readPhone(ctx, p, req.params.id) : null) ?? fail(reply, 'not-found', NOT_FOUND);
    });
    app.get<{ Params: { id: string } }>('/api/v2/stories/:id/relationships', async (req, reply) => {
        const ctx = contextFor(req, reply);
        if (!ctx) return reply;
        return (Id.safeParse(req.params.id).success ? readTies(ctx, p, req.params.id) : null) ?? fail(reply, 'not-found', NOT_FOUND);
    });
    app.get<{ Params: { id: string } }>('/api/v2/stories/:id/pages', async (req, reply) => {
        const ctx = contextFor(req, reply);
        if (!ctx) return reply;
        return (Id.safeParse(req.params.id).success ? readPages(ctx, p, req.params.id) : null) ?? fail(reply, 'not-found', NOT_FOUND);
    });
    app.get<{ Params: { id: string } }>('/api/v2/stories/:id/map', async (req, reply) => {
        const ctx = contextFor(req, reply);
        if (!ctx) return reply;
        return (Id.safeParse(req.params.id).success ? readMap(ctx, p, req.params.id) : null) ?? fail(reply, 'not-found', NOT_FOUND);
    });
    app.get<{ Params: { id: string } }>('/api/v2/stories/:id/map/routes', async (req, reply) => {
        const ctx = contextFor(req, reply);
        if (!ctx) return reply;
        const q = RoutesQuery.safeParse(req.query);
        if (!q.success) return fail(reply, 'malformed', 'The request was not understood.');
        return (Id.safeParse(req.params.id).success ? readRoutes(ctx, p, req.params.id, q.data) : null) ?? fail(reply, 'not-found', NOT_FOUND);
    });
    // The journal: what the character has, and this account's own notes.
    app.get<{ Params: { id: string } }>('/api/v2/stories/:id/journal', async (req, reply) => {
        const ctx = contextFor(req, reply);
        if (!ctx) return reply;
        return (Id.safeParse(req.params.id).success ? readJournal(ctx, p, req.params.id) : null) ?? fail(reply, 'not-found', NOT_FOUND);
    });
    app.get<{ Params: { id: string } }>('/api/v2/stories/:id/journal/entries', async (req, reply) => {
        const ctx = contextFor(req, reply);
        if (!ctx) return reply;
        const q = LivedQuery.safeParse(req.query);
        if (!q.success) return fail(reply, 'malformed', 'The request was not understood.');
        return (Id.safeParse(req.params.id).success ? readLived(ctx, p, req.params.id, q.data) : null) ?? fail(reply, 'not-found', NOT_FOUND);
    });
    app.put<{ Params: { id: string; note: string } }>('/api/v2/stories/:id/notes/:note', async (req, reply) => {
        const ctx = contextFor(req, reply);
        if (!ctx) return reply;
        if (!Id.safeParse(req.params.id).success || !Id.safeParse(req.params.note).success) return fail(reply, 'not-found', NOT_FOUND);
        const body = SaveNote.safeParse(req.body);
        if (!body.success) return fail(reply, 'malformed', 'A note has words, at most 8,000 characters, or a line it marks.');
        const r = saveNote(ctx, p, req.params.id, req.params.note, body.data);
        switch (r.kind) {
            case 'ok': return r.note;
            case 'changed': return reply.code(409).send({ ...errorBody('conflict', 'This note was changed somewhere else since.', String(req.id)), note: r.note });
            case 'refused': return refuse(reply, r.reason);
            default: return fail(reply, 'not-found', NOT_FOUND);
        }
    });
    app.delete<{ Params: { id: string; note: string } }>('/api/v2/stories/:id/notes/:note', async (req, reply) => {
        const ctx = contextFor(req, reply);
        if (!ctx) return reply;
        return Id.safeParse(req.params.id).success && Id.safeParse(req.params.note).success && deleteNote(ctx, p, req.params.id, req.params.note) ? reply.code(204).send() : fail(reply, 'not-found', NOT_FOUND);
    });
    app.get<{ Params: { id: string; thing: string } }>('/api/v2/stories/:id/things/:thing', async (req, reply) => {
        const ctx = contextFor(req, reply);
        if (!ctx) return reply;
        const thing = Id.safeParse(req.params.id).success ? readThing(ctx, p, req.params.id, req.params.thing) : null;
        return thing ?? fail(reply, 'not-found', NOT_FOUND);
    });
    /** Send a turn, start writing its reply, and say so. */
    const takeTurn = (req: FastifyRequest, reply: FastifyReply, ctx: Context, storyId: string, turn: { commandId: string; expectedHead: string; text: string }, provider: Provider | Director, rewrite?:string) => {
        const r = sendTurn(ctx, p, storyId, turn, rewrite);
        switch (r.kind) {
            case 'not-found': return fail(reply, 'not-found', NOT_FOUND);
            case 'refused': return fail(reply, 'refused', r.reason);
            case 'busy': return reply.code(409).send({ ...errorBody('busy', 'A reply is being written.', String(req.id), true), attemptId: r.attemptId });
            case 'stale': return reply.code(412).send({ ...errorBody('stale', 'The story changed since this page was drawn.', String(req.id)), head: headText(r.head, r.branchId) });
            case 'conflict': return fail(reply, 'conflict', 'That command id was already used for a different request.');
            case 'accepted': {
                if (r.event) { publish(storyId)(r.event); start(storyId, r.attemptId, turn.text, provider, rewrite); }
                const receipt: TurnReceipt = { attemptId: r.attemptId, duplicate: r.duplicate, status: r.status, reason: r.reason };
                return reply.code(202).send(receipt);
            }
        }
    };
    const writer = (storyId: string) => (isPractice(p, storyId) ? practiceWriter : kindReady() ? deps.director!.writer : deps.providers?.[0]);
    app.post<{ Params: { id: string } }>('/api/v2/stories/:id/turns', async (req, reply) => {
        const ctx = contextFor(req, reply);
        if (!ctx) return reply;
        const body = SendTurn.safeParse(req.body);
        if (!Id.safeParse(req.params.id).success) return fail(reply, 'not-found', NOT_FOUND);
        if (!body.success) return fail(reply, 'malformed', 'A turn needs some text.');
        const provider = writer(req.params.id);
        if (!provider) return fail(reply, 'unavailable', 'No AI connection is set up yet.', true);
        return takeTurn(req, reply, ctx, req.params.id, body.data, provider);
    });
    app.post<{ Params:{id:string;occ:string} }>('/api/v2/stories/:id/lines/:occ/rewrite',async(req,reply)=>{
        const ctx=contextFor(req,reply);
        if(!ctx)return reply;
        const {id,occ}=req.params, body=AnotherReply.safeParse(req.body);
        if(!Id.safeParse(id).success || !Id.safeParse(occ).success)return fail(reply,'not-found',NOT_FOUND);
        if(!body.success)return fail(reply,'malformed','The request was not understood.');
        const provider=writer(id);
        if(!provider)return fail(reply,'unavailable','No AI connection is set up yet.',true);
        return takeTurn(req,reply,ctx,id,{...body.data,text:''},provider,occ);
    });
    // Another reply to the same turn (P10.2-1): on a branch of its own; the first one keeps all that followed it.
    app.post<{ Params: { id: string; occ: string } }>('/api/v2/stories/:id/lines/:occ/again', async (req, reply) => {
        const ctx = contextFor(req, reply);
        if (!ctx) return reply;
        const { id, occ } = req.params, body = AnotherReply.safeParse(req.body);
        if (!Id.safeParse(id).success || !Id.safeParse(occ).success) return fail(reply, 'not-found', NOT_FOUND);
        if (!body.success) return fail(reply, 'malformed', 'The request was not understood.');
        const provider = writer(id);
        if (!provider) return fail(reply, 'unavailable', 'No AI connection is set up yet.', true);
        const r = anotherReply(ctx, p, id, occ, body.data, publish);
        switch (r.kind) {
            case 'not-found': return fail(reply, 'not-found', NOT_FOUND);
            case 'refused': return fail(reply, 'refused', r.reason);
            case 'busy': return fail(reply, 'busy', 'A reply is being written.', true);
            case 'conflict': return fail(reply, 'conflict', 'That command id was already used for a different request.');
            case 'stale': return reply.code(412).send({ ...errorBody('stale', 'The story changed since this page was drawn.', String(req.id)), head: headText(r.head, r.branchId) });
            case 'ready': return takeTurn(req, reply, ctx, id, { commandId: body.data.commandId, expectedHead: r.expectedHead, text: r.text }, provider);
        }
    });
    // What became of one of the caller's turn commands (ce9ebc9 audit A04): a page that lost its answer, or a fresh
    // one, asks before it decides whether the text it kept was sent.
    app.get<{ Params: { id: string; commandId: string } }>('/api/v2/stories/:id/turns/:commandId', async (req, reply) => {
        const ctx = contextFor(req, reply);
        if (!ctx) return reply;
        if (!Id.safeParse(req.params.id).success || !Id.safeParse(req.params.commandId).success) return fail(reply, 'not-found', NOT_FOUND);
        const r = turnStatus(ctx, p, req.params.id, req.params.commandId);
        if (r.kind === 'not-found') return fail(reply, 'not-found', NOT_FOUND);
        const out: TurnStatus = { attemptId: r.attemptId, status: r.status, reason: r.reason, playerText: r.playerText, text: r.text, message: r.message };
        return out;
    });
    app.get<{ Params: { id: string }; Querystring: { after?: string; account?: string } }>('/api/v2/stories/:id/events', async (req, reply) => {
        const ctx = contextFor(req, reply);
        if (!ctx) return reply;
        const storyId = req.params.id;
        if (!Id.safeParse(storyId).success || !readStory(ctx, p, storyId)) return fail(reply, 'not-found', NOT_FOUND);
        if (req.query.account && req.query.account !== ctx.accountId) return fail(reply,'unauthenticated','The signed-in account changed.');
        const header = req.headers['last-event-id'];
        const after = Number(typeof header === 'string' ? header : req.query.after ?? 0) || 0;
        reply.hijack();
        const res = reply.raw;
        res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store', connection: 'keep-alive', 'x-accel-buffering': 'no', 'x-trace-id': String(req.id) });
        // Asked again before anything is sent: whoever signed out, was closed or left the story hears nothing more.
        const token = req.signed!.tokenHash, still = () => { if (resolveSession(p, token) && p.stories.role(storyId, ctx.accountId)) return true; res.end(); return false; };
        const send = (e: StoredEvent) => still() && res.write(`id: ${e.id}\nevent: ${e.type}\ndata: ${JSON.stringify(e.data)}\n\n`);
        res.write('retry: 1000\n\n');
        // Replay and subscribe in one synchronous step, so no event falls between them.
        for (const e of p.turns.eventsAfter(storyId, after, 10_000)) send(e);
        const leave = hub.listen(storyId, send);
        const beat = setInterval(() => still() && res.write(': keep-alive\n\n'), (deps.heartbeatSeconds ?? 15) * 1000);
        const detach = () => {
            if (!streams.delete(end)) return;
            clearInterval(beat);
            leave();
        };
        const end = () => {
            detach();
            res.end();
        };
        streams.add(end);
        res.once('close', detach);
    });

    const refuse = (reply: FastifyReply, reason: string, problems?: WireProblem[]) =>
        reply.code(422).send({ ...errorBody('refused', reason, String(reply.request.id)), ...(problems ? { problems } : {}) });

    // Changes to history (P04): world commands, line edits, restores, deletions, undo and forks. Each names the head it
    // expects and carries a command id; see packages/application commitChange.
    const answer = (reply: FastifyReply, r: ChangeResult) => {
        switch (r.kind) {
            case 'not-found': return fail(reply, 'not-found', NOT_FOUND);
            case 'refused': return refuse(reply, r.reason, r.problems);
            case 'busy': return fail(reply, 'busy', 'A reply is being written. Try again when it is saved.', true);
            case 'conflict': return fail(reply, 'conflict', 'That command id was already used for a different request.');
            case 'stale': return reply.code(412).send({ ...errorBody('stale', 'The story changed since this page was drawn.', String(reply.request.id)), head: headText(r.head, r.branchId) });
            case 'committed': { const receipt: ChangeReceipt = { head: headText(r.head, r.branchId), duplicate: r.duplicate }; return reply.send(receipt); }
        }
    };
    type P = { Params: { id: string; occ?: string } };
    const route = <S extends { safeParse(x: unknown): { success: true; data: any } | { success: false } }>(path: string, schema: S, run: (ctx: Context, storyId: string, body: any, occ: string | undefined) => ChangeResult) =>
        app.post<P>(path, async (req, reply) => {
            const ctx = contextFor(req, reply);
            if (!ctx) return reply;
            if (!Id.safeParse(req.params.id).success || (req.params.occ !== undefined && !Id.safeParse(req.params.occ).success)) return fail(reply, 'not-found', NOT_FOUND);
            const body = schema.safeParse(req.body);
            if (!body.success) return fail(reply, 'malformed', 'The request was not understood.');
            return answer(reply, run(ctx, req.params.id, body.data, req.params.occ));
        });
    route('/api/v2/stories/:id/world', WorldCommand, (ctx, id, b) => worldCommand(ctx, p, id, b, publish));
    route('/api/v2/stories/:id/lines/:occ/revisions', EditLine, (ctx, id, b, occ) => editLine(ctx, p, id, occ!, b, publish));
    route('/api/v2/stories/:id/lines/:occ/restore', RestoreRevision, (ctx, id, b, occ) => restoreRevision(ctx, p, id, occ!, b, publish));
    route('/api/v2/stories/:id/lines/:occ/delete', DeleteLine, (ctx, id, b, occ) => deleteLine(ctx, p, id, occ!, b, publish));
    route('/api/v2/stories/:id/undo', UndoEvent, (ctx, id, b) => undoEvent(ctx, p, id, b, publish));
    // Module operations (P05): run a batch, preview it, apply a preview, change the story's modules.
    route('/api/v2/stories/:id/commands', RunCommand, (ctx, id, b) => runCommand(ctx, p, id, b, publish));
    route('/api/v2/stories/:id/commands/apply', ApplyPreview, (ctx, id, b) => applyPreview(ctx, p, id, b, publish));
    route('/api/v2/stories/:id/packs', ChangePacks, (ctx, id, b) => changePacks(ctx, p, id, b, publish));
    route('/api/v2/stories/:id/campaign-move', CampaignMove, (ctx,id,b)=>campaignMove(ctx,p,id,b,publish));
    route('/api/v2/stories/:id/pack-action', PackAction, (ctx, id, b) => packAction(ctx, p, id, b, publish));
    route('/api/v2/stories/:id/modules', ChangeModules, (ctx, id, b) => changeModules(ctx, p, id, b, publish));
    app.post<P>('/api/v2/stories/:id/commands/preview', async (req, reply) => {
        const ctx = contextFor(req, reply);
        if (!ctx) return reply;
        if (!Id.safeParse(req.params.id).success) return fail(reply, 'not-found', NOT_FOUND);
        const body = PreviewCommand.safeParse(req.body);
        if (!body.success) return fail(reply, 'malformed', 'The request was not understood.');
        const r = previewCommand(ctx, p, req.params.id, body.data);
        switch (r.kind) {
            case 'not-found': return fail(reply, 'not-found', NOT_FOUND);
            case 'refused': return refuse(reply, r.reason, r.problems);
            case 'busy': return fail(reply, 'busy', 'A reply is being written. Try again when it is saved.', true);
            case 'stale': return reply.code(412).send({ ...errorBody('stale', 'The story changed since this page was drawn.', String(req.id)), head: headText(r.head, r.branchId) });
            case 'preview': { const out: PreviewReceipt = { token: r.token, head: headText(r.head, r.branchId), words: r.words, events: r.events, affected: r.affected, expiresAt: r.expiresAt }; return out; }
        }
    });
    // Putting a wrong fact right from its page (P10.3-1): applied like any other preview.
    app.get<{ Params: { id: string; thing: string } }>('/api/v2/stories/:id/corrections/things/:thing', async (req, reply) => {
        const ctx = contextFor(req, reply);
        if (!ctx) return reply;
        return (Id.safeParse(req.params.id).success ? readChoices(ctx, p, req.params.id, req.params.thing) : null) ?? fail(reply, 'not-found', NOT_FOUND);
    });
    app.post<P>('/api/v2/stories/:id/corrections/preview', async (req, reply) => {
        const ctx = contextFor(req, reply);
        if (!ctx) return reply;
        if (!Id.safeParse(req.params.id).success) return fail(reply, 'not-found', NOT_FOUND);
        const body = Correction.safeParse(req.body);
        if (!body.success) return fail(reply, 'malformed', 'The request was not understood.');
        const r = previewCorrection(ctx, p, req.params.id, body.data);
        // Only the words go out: the events could name what the character does not know.
        if (r.kind === 'preview') { const out: CorrectionPreview = { token: r.token, head: headText(r.head, r.branchId), words: r.words, expiresAt: r.expiresAt }; return out; }
        return answer(reply, r);
    });
    app.get('/api/v2/modules', async (req, reply) => {
        if (!contextFor(req, reply)) return reply;
        const out: ModuleCatalog = moduleCatalog();
        return out;
    });
    app.get<P>('/api/v2/stories/:id/lines/:occ/revisions', async (req, reply) => {
        const ctx = contextFor(req, reply);
        if (!ctx) return reply;
        const occ = req.params.occ ?? '';
        if (!Id.safeParse(req.params.id).success || !Id.safeParse(occ).success) return fail(reply, 'not-found', NOT_FOUND);
        // The line's revisions as this branch's history names them (ce9ebc9 audit A10), not every branch's.
        const revs = lineRevisions(ctx, p, req.params.id, occ);
        return revs ? { revisions: revs.map(r => ({ id: r.id, text: r.text, source: r.source, createdAt: r.createdAt })) } : fail(reply, 'not-found', NOT_FOUND);
    });
    app.post<P>('/api/v2/stories/:id/forks', async (req, reply) => {
        const ctx = contextFor(req, reply);
        if (!ctx) return reply;
        const body = ForkBranch.safeParse(req.body);
        if (!Id.safeParse(req.params.id).success) return fail(reply, 'not-found', NOT_FOUND);
        if (!body.success) return fail(reply, 'malformed', 'The request was not understood.');
        const r = forkStory(ctx, p, req.params.id, body.data, publish);
        switch (r.kind) {
            case 'not-found': return fail(reply, 'not-found', NOT_FOUND);
            case 'refused': return fail(reply, 'refused', r.reason);
            case 'conflict': return fail(reply, 'conflict', 'That command id was already used for a different request.');
            case 'stale': return reply.code(412).send({ ...errorBody('stale', 'The story changed since this page was drawn.', String(req.id)), head: headText(r.head, r.branchId) });
            case 'forked': { const out: ForkReceipt = { branchId: r.branchId, head: headText(r.head, r.branchId), duplicate: r.duplicate }; return reply.code(r.duplicate ? 200 : 201).send(out); }
        }
    });

    // The story's branches (P10.2-1): what there is, going to one, naming it or putting it away, and what two differ in.
    app.get<P>('/api/v2/stories/:id/branches', async (req, reply) => {
        const ctx = contextFor(req, reply);
        if (!ctx) return reply;
        const list = Id.safeParse(req.params.id).success ? listBranches(ctx, p, req.params.id) : null;
        return list ? { branches: list } : fail(reply, 'not-found', NOT_FOUND);
    });
    type B = { Params: { id: string; branch: string } };
    const both = (q: B['Params']) => Id.safeParse(q.id).success && Id.safeParse(q.branch).success;
    app.post<B>('/api/v2/stories/:id/branches/:branch/current', async (req, reply) => {
        const ctx = contextFor(req, reply);
        if (!ctx) return reply;
        const body = SwitchBranch.safeParse(req.body);
        if (!both(req.params)) return fail(reply, 'not-found', NOT_FOUND);
        if (!body.success) return fail(reply, 'malformed', 'The request was not understood.');
        return answer(reply, switchBranch(ctx, p, req.params.id, req.params.branch, body.data, publish));
    });
    app.put<B>('/api/v2/stories/:id/branches/:branch', async (req, reply) => {
        const ctx = contextFor(req, reply);
        if (!ctx) return reply;
        const body = UpdateBranch.safeParse(req.body);
        if (!both(req.params)) return fail(reply, 'not-found', NOT_FOUND);
        if (!body.success) return fail(reply, 'malformed', 'A name has 1 to 80 characters.');
        const r = updateBranch(ctx, p, req.params.id, req.params.branch, body.data);
        return r.kind === 'ok' ? { branches: listBranches(ctx, p, req.params.id)! } : r.kind === 'refused' ? refuse(reply, r.reason) : fail(reply, 'not-found', NOT_FOUND);
    });
    app.get<B>('/api/v2/stories/:id/branches/:branch/compare', async (req, reply) => {
        const ctx = contextFor(req, reply);
        if (!ctx) return reply;
        const d = both(req.params) ? compareBranches(ctx, p, req.params.id, req.params.branch) : null;
        return d ?? fail(reply, 'not-found', NOT_FOUND);
    });

    modelRoutes(app, { models:deps.partyModels, ports: p, admin: { admins: p.admins, models: p.models, secrets: deps.secrets ?? memorySecrets(), clock: p.clock, runtimeStatus: deps.partyModels?.runtimeStatus }, contextFor, fail });

    fileRoutes(app, { ports: p, backups: deps.backups ?? null, contextFor, fail });
    worldRoutes(app, { ports: p, contextFor, fail, wake: afterCommit });
    accountRoutes(app, { ports: p, contextFor, fail, limiter, session: req => req.signed!.tokenHash, server: async account => ({ activity: recent.map(({ action, at, by }) => ({ action, at, you: by === account })), build: deps.build, storage: { detail: '', ...await deps.storage.check() }, ...(deps.disk?.() ?? { bytes: null, free: null }) }) });
    chatRoutes(app,chatBridge({p,secrets:deps.chatSecrets ?? memorySecrets(),models:deps.partyModels,publish}),contextFor);
    partyRoutes(app, { ports: p, contextFor, fail, publish, models: deps.partyModels });
    assetRoutes(app, { ports: p, contextFor, fail }, deps.integrations);
    libraryRoutes(app, { ports: p, models:deps.partyModels, contextFor, fail, publish, answer, refuse });
    storyAiRoutes(app, {
        build: deps.build,
        ports: p, contextFor, fail, publish, answer, refuse, wake: afterCommit,
        stop: storyId => { const mine = [...running.values()].filter(r => r.storyId === storyId); for (const r of mine) r.ac.abort(new Error('stopped by a person')); return mine.length > 0; },
    });

    if (deps.webRoot && existsSync(deps.webRoot)) {
        void app.register(fastifyStatic, { root: deps.webRoot, prefix: '/', wildcard: false, preCompressed: true, index: ['index.html'] });
    }
    app.setNotFoundHandler((req, reply) => {
        // Routes of the web app fall back to its page; unknown API and health paths get the error body.
        if (deps.webRoot && req.method === 'GET' && !req.url.startsWith('/api/') && !req.url.startsWith('/health/') && existsSync(deps.webRoot)) {
            return reply.header('cache-control', 'no-cache').sendFile('index.html');
        }
        return fail(reply, 'not-found', NOT_FOUND);
    });
    app.setErrorHandler((err, req, reply) => {
        const e = err as { statusCode?: number; validation?: unknown };
        if (e.validation || (e.statusCode && e.statusCode >= 400 && e.statusCode < 500)) return fail(reply, 'malformed', 'The request was not understood.');
        req.log.error({ traceId: req.id, err: { message: (err as Error).message, stack: (err as Error).stack } }, 'unhandled error');
        return fail(reply, 'internal', 'Something went wrong on the server.', true);
    });
    return app;
}
