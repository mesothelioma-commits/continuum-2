// A story as a file and back (its owner; anyone signed in), and backups of the installation (administrators).
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { Id, Pin, STORY_FILE_BYTES, type BackupList, type ErrorCode } from '@cn2/contracts';
import { attachPackage, checkFile, exportStory, importStory, type Context, type Ports } from '@cn2/application';
import type { Backups } from './backups.ts';

type Kit = Readonly<{ ports: Ports; backups: Backups | null; contextFor: (req: FastifyRequest, reply: FastifyReply) => Context | null; fail: (reply: FastifyReply, code: ErrorCode, message: string, retryable?: boolean) => FastifyReply }>;
export function fileRoutes(app: FastifyInstance, k: Kit): void {
    const { contextFor, fail, ports: p } = k;
    app.post<{ Params: { id:string } }>('/api/v2/stories/:id/package', async (req,reply) => {
        const ctx = contextFor(req,reply); if (!ctx) return reply;
        const pin = Pin.safeParse(req.body);
        if (!pin.success || !Id.safeParse(req.params.id).success) return fail(reply,'malformed','Select a campaign edition.');
        return attachPackage(ctx,p,req.params.id,pin.data) ? { ok:true } : fail(reply,'refused','Check ownership, existing pin and public package availability.');
    });
    app.get<{ Params: { id: string }; Querystring:{ pictures?:string } }>('/api/v2/stories/:id/export', async (req, reply) => {
        const ctx = contextFor(req, reply);
        if (!ctx) return reply;
        const r = Id.safeParse(req.params.id).success ? exportStory(ctx, p, req.params.id,req.query.pictures !== 'references') : { kind: 'not-found' as const };
        if (r.kind === 'not-found') return fail(reply, 'not-found', 'Not found.');
        if (r.kind === 'forbidden') return fail(reply, 'forbidden', 'Only the story\'s owner can save a copy of it.');
        const serialized = JSON.stringify(r.file);
        if (Buffer.byteLength(serialized) > STORY_FILE_BYTES) return fail(reply,'refused','File too large. Save picture references and keep separate copies of the pictures.');
        const name = `${r.file.story.title.replace(/[^\p{L}\p{N}._-]+/gu, ' ').trim() || 'Story'} ${r.file.exportedAt.slice(0, 10)}.json`;
        return reply.header('content-type', 'application/json; charset=utf-8')
            .header('content-disposition', `attachment; filename="story.json"; filename*=UTF-8''${encodeURIComponent(name)}`).send(serialized);
    });
    // Large, so nothing of it is read for someone who is not signed in.
    const signedIn = async (req: FastifyRequest, reply: FastifyReply) => { if (!req.signed) return fail(reply, 'unauthenticated', 'Sign in to continue.'); };
    app.post('/api/v2/stories/import/check', { bodyLimit: STORY_FILE_BYTES, onRequest: signedIn }, async (req, reply) => {
        const ctx = contextFor(req, reply);
        if (!ctx) return reply;
        const r = checkFile(ctx, p, req.body);
        return r.kind === 'ok' ? r.check : fail(reply, 'refused', r.reason);
    });
    app.post('/api/v2/stories/import', { bodyLimit: STORY_FILE_BYTES, onRequest: signedIn }, async (req, reply) => {
        const ctx = contextFor(req, reply);
        if (!ctx) return reply;
        const key = req.headers['idempotency-key'];
        if (key !== undefined && !Id.safeParse(key).success) return fail(reply, 'malformed', 'The request was not understood.');
        const r = importStory(ctx, p, req.body, typeof key === 'string' ? key : null);
        if (r.kind === 'refused') return fail(reply, 'refused', r.reason);
        if (r.kind === 'conflict') return fail(reply, 'conflict', 'That Idempotency-Key was already used for a different story.');
        return reply.code(r.receipt.duplicate ? 200 : 201).send(r.receipt);
    });

    const admin = (req: FastifyRequest, reply: FastifyReply): Context | null => {
        const ctx = contextFor(req, reply);
        if (ctx && !p.admins.isAdmin(ctx.accountId)) { void fail(reply, 'forbidden', 'Only an administrator can do that.'); return null; }
        return ctx;
    };
    app.get('/api/v2/admin/backups', async (req, reply) => {
        if (!admin(req, reply)) return reply;
        const out: BackupList = { backups: k.backups?.list() ?? [] };
        return out;
    });
    app.post('/api/v2/admin/backups', async (req, reply) => {
        const ctx = admin(req, reply);
        if (!ctx) return reply;
        if (!k.backups) return fail(reply, 'unavailable', 'This server keeps no backups.');
        const key = req.headers['idempotency-key'];
        if (key !== undefined && !Id.safeParse(key).success) return fail(reply,'malformed','Invalid backup request.');
        try { return await reply.code(201).send(k.backups.make(ctx.now,typeof key === 'string' ? key : undefined)); }
        catch (e) {
            req.log.error({ traceId: req.id, err: { message: (e as Error).message } }, 'backup failed');
            return fail(reply, 'unavailable', 'The backup could not be made. Is the disk full? Nothing was changed.', true);
        }
    });
}
