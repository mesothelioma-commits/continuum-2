// AI connections, what uses them, spending limits and the pause (P08.1). Administrators only (403 to anyone else
// signed in); no answer ever holds a key. Any member of a story may read what its calls used.
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { AssignModels, Id, ModelConnection, PauseModels, SaveConnection, SetLimits, type ErrorCode } from '@cn2/contracts';
import { assignModels, modelSettings, pauseModels, removeConnection, saveConnection, setLimits, type AdminPorts, type AdminResult, type Context, type Ports } from '@cn2/application';

export type RouteKit = Readonly<{
    ports: Ports;
    admin: AdminPorts;
    contextFor: (req: FastifyRequest, reply: FastifyReply) => Context | null;
    fail: (reply: FastifyReply, code: ErrorCode, message: string, retryable?: boolean) => FastifyReply;
}>;
export function modelRoutes(app: FastifyInstance, k: RouteKit): void {
    const { contextFor, fail, admin } = k;
    const send = <T>(reply: FastifyReply, r: AdminResult<T>) => {
        switch (r.kind) {
            case 'forbidden': return fail(reply, 'forbidden', 'Only an administrator can do that.');
            case 'missing': return fail(reply, 'not-found', 'Not found.');
            case 'refused': return fail(reply, 'refused', r.reason);
            case 'ok': return reply.send(r.value ?? { ok: true });
        }
    };
    const put = <B>(path: string, schema: { safeParse(x: unknown): { success: true; data: B } | { success: false } }, run: (ctx: Context, body: B) => AdminResult<unknown>) =>
        app.put(path, async (req, reply) => {
            const ctx = contextFor(req, reply);
            if (!ctx) return reply;
            if (!k.ports.admins.isAdmin(ctx.accountId)) return send(reply, { kind: 'forbidden' }); // before the body is looked at
            const body = schema.safeParse(req.body);
            return body.success ? send(reply, run(ctx, body.data)) : fail(reply, 'malformed', 'The request was not understood.');
        });
    app.get('/api/v2/admin/models', async (req, reply) => {
        const ctx = contextFor(req, reply);
        return ctx ? send(reply, modelSettings(ctx, admin)) : reply;
    });
    put('/api/v2/admin/models/connections', SaveConnection, (ctx, b) => saveConnection(ctx, admin, b.connection, b.key));
    put('/api/v2/admin/models/assignments', AssignModels, (ctx, b) => assignModels(ctx, admin, b.assignments));
    put('/api/v2/admin/models/limits', SetLimits, (ctx, b) => setLimits(ctx, admin, b.limits));
    put('/api/v2/admin/models/pause', PauseModels, (ctx, b) => pauseModels(ctx, admin, b.paused));
    app.delete<{ Params: { cid: string } }>('/api/v2/admin/models/connections/:cid', async (req, reply) => {
        const ctx = contextFor(req, reply);
        if (!ctx) return reply;
        return send(reply, removeConnection(ctx, admin, ModelConnection.shape.id.safeParse(req.params.cid).success ? req.params.cid : ''));
    });
    app.get('/api/v2/admin/models/calls', async (req, reply) => {
        const ctx = contextFor(req, reply);
        if (!ctx) return reply;
        return k.ports.admins.isAdmin(ctx.accountId) ? { calls: k.ports.models.receipts(null, 200) } : send(reply, { kind: 'forbidden' });
    });
    app.get<{ Params: { id: string } }>('/api/v2/stories/:id/calls', async (req, reply) => {
        const ctx = contextFor(req, reply);
        if (!ctx) return reply;
        if (!Id.safeParse(req.params.id).success || !k.ports.stories.role(req.params.id, ctx.accountId)) return fail(reply, 'not-found', 'Not found.');
        return { calls: k.ports.models.receipts(req.params.id, 200) };
    });
}
