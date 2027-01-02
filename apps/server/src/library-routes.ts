// Cards, personas and presets of the signed-in account, and taking a card into a story (P10.2-6). Who may do what is
// decided in the use cases; what belongs to another account is not there.
import type { FastifyInstance, FastifyReply } from 'fastify';
import { ChangeItem, Id, PreviewCard, SaveItem, UseCard } from '@cn2/contracts';
import { privateRecall, setupRequest, campaignMenu, campaignRequest, campaignShelf, studioIndex, stageScenario, readEdition, packageEdition, listTemplates, readTemplate, saveTemplate, changeItem, deleteItem, previewCard, readCast, readLibrary, readVersions, saveItem, useCard, type ChangeResult, type ItemResult, type Publish, type WireProblem } from '@cn2/application';
import type { RouteKit } from './model-routes.ts';
import { guidedCreation } from '@cn2/application';

type Kit = Omit<RouteKit, 'admin'> & Readonly<{ models: import('@cn2/application').Models|undefined; publish: Publish; answer: (reply: FastifyReply, r: ChangeResult) => FastifyReply; refuse: (reply: FastifyReply, reason: string, problems?: WireProblem[]) => FastifyReply }>;
type P = { Params: { id: string } };
export function libraryRoutes(app: FastifyInstance, k: Kit): void {
    const { ports: p, contextFor, fail } = k, NONE = 'Not found.', ODD = 'The request was not understood.';
    const said = (reply: FastifyReply, r: ItemResult, trace: string) => {
        switch (r.kind) {
            case 'ok': return reply.send(r.item);
            case 'changed': return reply.code(409).send({ code: 'conflict', message: 'It was changed somewhere else since.', traceId: trace, retryable: false, item: r.item });
            case 'refused': return k.refuse(reply, r.reason);
            default: return fail(reply, 'not-found', NONE);
        }
    };
    app.post('/api/v2/campaigns/guide',{bodyLimit:512*1024},async(req,reply)=>{
        const ctx=contextFor(req,reply);
        if(!ctx)return reply;
        reply.header('Cache-Control','private, no-store');
        const abort=new AbortController();
        const cancel=()=>abort.abort();
        reply.raw.once('close',cancel);
        try{return await guidedCreation({...ctx,signal:AbortSignal.any([ctx.signal,abort.signal])},p,k.models,req.body);}
        finally{reply.raw.off('close',cancel);}
    });
    app.post('/api/v2/campaigns/setup',{bodyLimit:512*1024},async(req,reply)=>{
        const ctx=contextFor(req,reply);
        if(!ctx)return reply;
        const abort=new AbortController();
        const cancel=()=>abort.abort();
        reply.raw.once('close',cancel);
        try{return await setupRequest({...ctx,signal:AbortSignal.any([ctx.signal,abort.signal])},p,k.models,req.body);}
        finally{reply.raw.off('close',cancel);}
    });
    app.get('/api/v2/campaigns', async (req, reply) => {
        const ctx=contextFor(req,reply);
        return ctx ? campaignShelf(ctx,p) : reply;
    });
    app.post('/api/v2/campaigns',{bodyLimit:16*1024*1024},async(req,reply)=>{
        const ctx=contextFor(req,reply);
        return ctx ? campaignRequest(ctx,p,req.body) : reply;
    });
    app.get<P>('/api/v2/stories/:id/private-recall',async(req,reply)=>{
        const ctx=contextFor(req,reply);
        if(!ctx)return reply;
        reply.header('Cache-Control','private, no-store');
        return privateRecall(p,ctx.accountId,req.params.id);
    });
    app.get<P>('/api/v2/stories/:id/campaign',async(req,reply)=>{
        const ctx=contextFor(req,reply);
        if(!ctx) return reply;
        if(p.stories.role(req.params.id,ctx.accountId)!=='owner') return {run:null};
        const record=p.library.instance(req.params.id);
        if(!record) return {run:null};
        const {guidance,boundary,script,...run}=record;
        return {run,...campaignMenu(p,req.params.id)};
    });
    app.get('/api/v2/studio', async (req, reply) => {
        const ctx = contextFor(req, reply);
        return ctx ? studioIndex(ctx, p) : reply;
    });
    app.post('/api/v2/studio', { bodyLimit: 1024 * 1024 }, async (req, reply) => {
        const ctx = contextFor(req, reply);
        return ctx ? stageScenario(ctx, p, req.body) : reply;
    });
    app.get<P & { Querystring: { version?: string; file?: string } }>('/api/v2/studio/:id', async (req, reply) => {
        const ctx = contextFor(req, reply);
        if (!ctx) return reply;
        const { version, file } = req.query;
        if ((file !== undefined && file !== 'public') || !Id.safeParse(req.params.id).success || !version || !/^[1-9][0-9]{0,8}$/.test(version)) return fail(reply, 'malformed', ODD);
        if (file === 'public') return packageEdition(ctx, p, req.params.id, Number(version)) ?? fail(reply, 'not-found', 'Check the cast, hidden homes and private words before sharing.');
        return readEdition(ctx, p, req.params.id, Number(version)) ?? fail(reply, 'not-found', NONE);
    });
    app.get('/api/v2/templates', async (req, reply) => {
        const ctx = contextFor(req, reply);
        return ctx ? listTemplates(ctx, p) : reply;
    });
    app.get<P & { Querystring: { version?: string } }>('/api/v2/templates/:id', async (req, reply) => {
        const ctx = contextFor(req, reply);
        if (!ctx) return reply;
        const v = req.query.version;
        if (!Id.safeParse(req.params.id).success || (v !== undefined && !/^[1-9][0-9]{0,8}$/.test(v))) return fail(reply, 'malformed', ODD);
        return readTemplate(ctx, p, req.params.id, v === undefined ? undefined : Number(v)) ?? fail(reply, 'not-found', NONE);
    });
    app.put<P>('/api/v2/templates/:id', async (req, reply) => {
        const ctx = contextFor(req, reply);
        if (!ctx) return reply;
        if (!Id.safeParse(req.params.id).success) return fail(reply, 'malformed', ODD);
        const result = saveTemplate(ctx, p, req.params.id, req.body);
        if (result === 'changed') return fail(reply, 'conflict', 'A newer version exists. Open it or save your work as a copy.');
        if (result === 'invalid') return fail(reply, 'malformed', 'Check the places, calendar, routes, people and rules.');
        return result;
    });
    app.get('/api/v2/library', async (req, reply) => { const ctx = contextFor(req, reply); return ctx ? readLibrary(ctx, p) : reply; });
    app.get<P>('/api/v2/library/:id/versions', async (req, reply) => {
        const ctx = contextFor(req, reply);
        if (!ctx) return reply;
        return (Id.safeParse(req.params.id).success ? readVersions(ctx, p, req.params.id) : null) ?? fail(reply, 'not-found', NONE);
    });
    app.put<P>('/api/v2/library/:id', async (req, reply) => {
        const ctx = contextFor(req, reply);
        if (!ctx) return reply;
        const body = SaveItem.safeParse(req.body);
        if (!Id.safeParse(req.params.id).success || !body.success) return fail(reply, 'malformed', ODD);
        return said(reply, saveItem(ctx, p, req.params.id, body.data), String(req.id));
    });
    app.patch<P>('/api/v2/library/:id', async (req, reply) => {
        const ctx = contextFor(req, reply);
        if (!ctx) return reply;
        const body = ChangeItem.safeParse(req.body);
        if (!body.success) return fail(reply, 'malformed', ODD);
        return Id.safeParse(req.params.id).success ? said(reply, changeItem(ctx, p, req.params.id, body.data), String(req.id)) : fail(reply, 'not-found', NONE);
    });
    app.delete<P>('/api/v2/library/:id', async (req, reply) => {
        const ctx = contextFor(req, reply);
        if (!ctx) return reply;
        return Id.safeParse(req.params.id).success && deleteItem(ctx, p, req.params.id) ? reply.code(204).send() : fail(reply, 'not-found', NONE);
    });

    app.get<P>('/api/v2/stories/:id/cast', async (req, reply) => {
        const ctx = contextFor(req, reply);
        if (!ctx) return reply;
        return (Id.safeParse(req.params.id).success ? readCast(ctx, p, req.params.id) : null) ?? fail(reply, 'not-found', NONE);
    });
    app.post<P>('/api/v2/stories/:id/cast/preview', async (req, reply) => {
        const ctx = contextFor(req, reply);
        if (!ctx) return reply;
        if (!Id.safeParse(req.params.id).success) return fail(reply, 'not-found', NONE);
        const body = PreviewCard.safeParse(req.body);
        if (!body.success) return fail(reply, 'malformed', ODD);
        const r = previewCard(ctx, p, req.params.id, body.data);
        switch (r.kind) {
            case 'ok': return r.preview;
            case 'refused': return k.refuse(reply, r.reason);
            case 'stale': return k.answer(reply, r);
            default: return fail(reply, 'not-found', NONE);
        }
    });
    app.post<P>('/api/v2/stories/:id/cast', async (req, reply) => {
        const ctx = contextFor(req, reply);
        if (!ctx) return reply;
        if (!Id.safeParse(req.params.id).success) return fail(reply, 'not-found', NONE);
        const body = UseCard.safeParse(req.body);
        return body.success ? k.answer(reply, useCard(ctx, p, req.params.id, body.data, k.publish)) : fail(reply, 'malformed', ODD);
    });
}
