// AI connections, what uses them, spending limits and the pause (P08.1). Administrators only (403 to anyone else
// signed in); no answer ever holds a key. Any member of a story may read what its calls used.
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { TrackerTrialRequest,TrackerTrial,type ErrorBody } from '@cn2/contracts';
import { CATALOG,trackerTrial,resolveSession,type Models } from '@cn2/application';
import { director } from '@cn2/intelligence';
import { AssignModels, Id, ModelConnection, PauseModels, SaveConnection, SetLimits, type ErrorCode } from '@cn2/contracts';
import { assignModels, modelSettings, pauseModels, removeConnection, saveConnection, setLimits, type AdminPorts, type AdminResult, type Context, type Ports } from '@cn2/application';

export type RouteKit = Readonly<{
    models?: Models|undefined;
    ports: Ports;
    admin: AdminPorts;
    contextFor: (req: FastifyRequest, reply: FastifyReply, timeoutMs?: number) => Context | null;
    fail: (reply: FastifyReply, code: ErrorCode, message: string, retryable?: boolean) => FastifyReply;
}>;
export function modelRoutes(app: FastifyInstance, k: RouteKit): void {
    const { contextFor, fail, admin } = k;
    const send = <T>(reply: FastifyReply, r: AdminResult<T> | {kind:'conflict'}) => {
        switch (r.kind) {
            case 'conflict': return fail(reply, 'conflict', 'AI connections changed. Reload and check the addresses before saving.');
            case 'forbidden': return fail(reply, 'forbidden', 'Only an administrator can do that.');
            case 'missing': return fail(reply, 'not-found', 'Not found.');
            case 'refused': return fail(reply, 'refused', r.reason);
            case 'ok': return reply.send(r.value ?? { ok: true });
        }
    };
    const put = <B>(path: string, schema: { safeParse(x: unknown): { success: true; data: B } | { success: false } }, run: (ctx: Context, body: B) => AdminResult<unknown> | {kind:'conflict'}) =>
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
    let comparing: AbortController | null = null;
    app.addHook('preClose', async () => { comparing?.abort(); });
    app.post('/api/v2/admin/models/trial',async(req,reply)=>{
        // All twelve calls share one ten-minute deadline. Each role still has its own shorter timeout.
        const ctx=contextFor(req,reply,600_000);
        if(!ctx) return reply;
        const token=req.signed!.tokenHash;
        const allowed=()=>k.ports.admins.isAdmin(ctx.accountId) && !!resolveSession(k.ports,token);
        if(!allowed()) return send(reply,{kind:'forbidden'});
        const requested=TrackerTrialRequest.safeParse(req.body);
        if(!requested.success) return fail(reply,'malformed','Confirm a synthetic tracker comparison.');
        if(requested.data.routingRevision!==k.ports.models.routingRevision()) return fail(reply,'conflict','Routing changed. Refresh before comparing.');
        if(comparing) return fail(reply,'busy','A comparison is running.');
        const pinned=k.models?.pin?.(), models=pinned??k.models;
        if(!models || !models.ready('shadow') || !models.ready('extract') ||
            !k.ports.models.assignments().some(a=>a.purpose==='shadow'))
            return fail(reply,'refused','Assign both the current tracker and a comparison tracker first.');
        const cancel=new AbortController(), close=()=>cancel.abort();
        const signal=AbortSignal.any([cancel.signal,ctx.signal]);
        const current=()=>allowed() && (!pinned || pinned.current());
        const writer=(purpose:string)=>director({catalog:CATALOG,models:{
            ready:()=>models.ready(purpose),room:()=>models.room(purpose),
            ask:(r,s)=>{
                s.throwIfAborted();
                if(!current()) throw new Error('Revoked');
                return models.ask({...r,purpose,storyId:null,attemptId:null,singleAttempt:true,lane:'background'},s);
            },
        }});
        comparing=cancel;
        const res=reply.raw;
        res.once('close',close);
        // Keep idle proxies connected. Leading whitespace is valid JSON, so old clients still
        // read a single document. Delay committing 200 so quick failures retain their HTTP status.
        const beat=setInterval(()=>{
            if(signal.aborted || res.destroyed) return;
            try {
                if(!current()) return close();
                if(!res.headersSent){
                    reply.hijack();
                    res.writeHead(200,{
                        'content-type':'application/json; charset=utf-8', 'x-accel-buffering':'no',
                        'cache-control':'no-store', 'x-trace-id':ctx.traceId,
                    });
                }
                res.write('\n');
            } catch { close(); }
        },15_000);
        try {
            const result=TrackerTrial.parse(await trackerTrial(writer('extract'),writer('shadow'),signal));
            signal.throwIfAborted();
            if(!current()) throw new Error('Revoked');
            if(!res.headersSent) return result;
            res.end(JSON.stringify(result));
        } catch {
            if(res.destroyed) return;
            const message=ctx.signal.aborted ? 'The comparison reached its ten-minute limit.' :
                'Comparison stopped. Check access, assignments and availability.';
            if(!res.headersSent) return fail(reply,'refused',message);
            res.end(JSON.stringify({code:'refused',message,traceId:ctx.traceId,retryable:false} satisfies ErrorBody));
        } finally {
            clearInterval(beat);
            comparing=null;
            res.off('close',close);
        }
    });
    put('/api/v2/admin/models/connections', SaveConnection, (ctx, b) => saveConnection(ctx, admin, b.connection, b.key));
    put('/api/v2/admin/models/assignments', AssignModels, (ctx, b) => assignModels(ctx, admin, b.assignments, b.routing, b.routingRevision));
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
