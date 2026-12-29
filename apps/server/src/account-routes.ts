// What belongs to the signed-in account itself, and accounts and the server's state for administrators (P10.4-1).
// There is no address for what someone else chose, plays or wrote.
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { AddAccount, ChangeAccount, ChangePassword, Id, PreferencesPatch, type AccountList, type ServerState } from '@cn2/contracts';
import { addAccount, changeAccount, readAccounts, readPreferences, renewSessions, savePreferences, workState, type AdminResult, type Context } from '@cn2/application';
import { hashPassword, verifyPassword, type SignInLimiter } from './auth.ts';
import type { RouteKit } from './model-routes.ts';

type Kit = Omit<RouteKit, 'admin'> & Readonly<{ limiter: SignInLimiter; session: (req: FastifyRequest) => string; server: (account: string) => Promise<Omit<ServerState, 'work'>> }>;
export function accountRoutes(app: FastifyInstance, k: Kit): void {
    const { ports: p, contextFor, fail } = k;
    app.get('/api/v2/me/preferences', async (req, reply) => { const ctx = contextFor(req, reply); return ctx ? readPreferences(ctx, p) : reply; });
    app.patch('/api/v2/me/preferences', async (req, reply) => {
        const ctx = contextFor(req, reply);
        if (!ctx) return reply;
        const body = PreferencesPatch.safeParse(req.body);
        return body.success ? savePreferences(ctx, p, body.data) : fail(reply, 'malformed', 'The request was not understood.');
    });
    // The old password is asked for again, and guesses at it are counted like those at signing in.
    app.put('/api/v2/me/password', async (req, reply) => {
        const ctx = contextFor(req, reply);
        if (!ctx) return reply;
        const body = ChangePassword.safeParse(req.body), key = `password|${ctx.accountId}`;
        if (!body.success) return fail(reply, 'malformed', 'A password has at least 10 characters.');
        if (k.limiter.blocked(key, ctx.now.getTime())) return fail(reply, 'rate-limited', 'Too many attempts. Try again in a few minutes.', true);
        if (!await verifyPassword(body.data.current, p.accounts.byId(ctx.accountId)?.passwordHash ?? null)) { k.limiter.fail(key, ctx.now.getTime()); return fail(reply, 'refused', 'That is not your password now.'); }
        k.limiter.clear(key);
        renewSessions(ctx, p, k.session(req), await hashPassword(body.data.password));
        return { ok: true };
    });
    app.delete('/api/v2/sessions/others', async (req, reply) => { const ctx = contextFor(req, reply); if (!ctx) return reply; renewSessions(ctx, p, k.session(req)); return { ok: true }; });

    /** Administrators only, before anything they sent is looked at. */
    const admin = (req: FastifyRequest, reply: FastifyReply): Context | null => {
        const ctx = contextFor(req, reply);
        if (ctx && !p.admins.isAdmin(ctx.accountId)) { void fail(reply, 'forbidden', 'Only an administrator can do that.'); return null; }
        return ctx;
    };
    const send = <T>(reply: FastifyReply, r: AdminResult<T>, as: (x: T) => unknown = x => x) =>
        r.kind === 'ok' ? as(r.value) : r.kind === 'forbidden' ? fail(reply, 'forbidden', 'Only an administrator can do that.') : r.kind === 'missing' ? fail(reply, 'not-found', 'Not found.') : fail(reply, 'refused', r.reason);
    app.get('/api/v2/admin/accounts', async (req, reply) => { const ctx = admin(req, reply); return ctx ? send(reply, readAccounts(ctx, p), (accounts): AccountList => ({ accounts })) : reply; });
    app.post('/api/v2/admin/accounts', async (req, reply) => {
        const ctx = admin(req, reply);
        if (!ctx) return reply;
        const body = AddAccount.safeParse(req.body);
        if (!body.success) return fail(reply, 'malformed', 'A name has 2 to 40 letters, numbers, spaces, dots, dashes or underscores; a password at least 10 characters.');
        const r = addAccount(ctx, p, { name: body.data.name, passwordHash: await hashPassword(body.data.password) });
        if (r.kind === 'ok') { req.log.info({ traceId: req.id, by: ctx.accountId, account: r.value.id }, 'account made'); void reply.code(201); }
        return send(reply, r);
    });
    app.patch<{ Params: { aid: string } }>('/api/v2/admin/accounts/:aid', async (req, reply) => {
        const ctx = admin(req, reply);
        if (!ctx) return reply;
        const body = ChangeAccount.safeParse(req.body);
        if (!body.success) return fail(reply, 'malformed', 'A password has at least 10 characters.');
        if (!Id.safeParse(req.params.aid).success) return fail(reply, 'not-found', 'Not found.');
        const { password, ...rest } = body.data, r = changeAccount(ctx, p, req.params.aid, { ...rest, passwordHash: password === undefined ? undefined : await hashPassword(password) });
        if (r.kind === 'ok') req.log.info({ traceId: req.id, by: ctx.accountId, account: r.value.id, changed: Object.keys(body.data) }, 'account changed');
        return send(reply, r);
    });
    app.get('/api/v2/admin/server', async (req, reply) => {
        const ctx = admin(req, reply);
        if (!ctx) return reply;
        const work = workState(ctx, p);
        if (work.kind !== 'ok') return send(reply, work);
        const out: ServerState = { ...await k.server(ctx.accountId), work: work.value };
        return out;
    });
}
