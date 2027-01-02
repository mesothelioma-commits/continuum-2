// A story's AI from the outside (P08.3): stop a reply, keep a stopped draft, read a reply again, what waits for a
// decision, what the owner chose, and a turn's account of itself. Authorization is in the use cases.
import type { FastifyInstance, FastifyReply } from 'fastify';
import { AiSettingsBody, UsePreset, Decide, Id, KeepDraft, PreviewReview, type AiView, type GivenView, type PreviewReceipt, type ReviewItem, type TurnTrace, type WorkView } from '@cn2/contracts';
import { diagnostics, applyReview, askToRead, dismissReview, headText, keepDraft, reviewQueue, previewReview, readAi, readTrace, readWork, saveAi, sceneOf, usePreset, viewStory, CATALOG, type AiSettings, type ChangeResult, type Publish, type ReviewRecord, type WireProblem } from '@cn2/application';
import { given, pick, qualityTrend } from '@cn2/intelligence';
import type { RouteKit } from './model-routes.ts';
import { directInference } from './optional.ts';

type Kit = Omit<RouteKit, 'admin'> & Readonly<{
    build: string;
    publish: Publish;
    answer: (reply: FastifyReply, r: ChangeResult) => FastifyReply;
    refuse: (reply: FastifyReply, reason: string, problems?: WireProblem[]) => FastifyReply;
    stop: (storyId: string) => boolean;
    /** There is something to do: wake the worker. */
    wake: () => void;
}>;
type P = { Params: { id: string; rid: string; key: string; occ: string; commandId: string } };
const item = (r: ReviewRecord): ReviewItem => ({ id: r.id, source: r.source, kind: r.finding.kind, why: r.finding.why, quote: r.finding.quote, ops: [...r.finding.ops], cites: [...r.finding.cites], line: r.occurrence, createdAt: r.createdAt });
const view = (s: AiSettings): AiView['settings'] => ({ ...s, words: [s.words[0], s.words[1]] });
/** What does each kind of work now: the connection set for it, or for everything. */
const WORK = [['write', 'narrate'], ['read', 'extract'], ['check', 'review'], ['edit', 'edit'], ['background', 'memory']] as const;

export function storyAiRoutes(app: FastifyInstance, k: Kit): void {
    const { ports: p, contextFor, fail } = k, NONE = 'Not found.';
    const ids = (...list: string[]) => list.every(x => Id.safeParse(x).success);

    app.post<P>('/api/v2/stories/:id/stop', async (req, reply) => {
        const ctx = contextFor(req, reply);
        if (!ctx) return reply;
        const role = ids(req.params.id) ? p.stories.role(req.params.id, ctx.accountId) : null;
        if (!role) return fail(reply, 'not-found', NONE);
        if (role === 'viewer') return fail(reply, 'refused', 'Viewers cannot change the story.');
        return { stopped: k.stop(req.params.id) };
    });
    app.post<P>('/api/v2/stories/:id/turns/:commandId/keep', async (req, reply) => {
        const ctx = contextFor(req, reply);
        if (!ctx) return reply;
        if (!ids(req.params.id, req.params.commandId)) return fail(reply, 'not-found', NONE);
        const body = KeepDraft.safeParse(req.body);
        if (!body.success) return fail(reply, 'malformed', 'The request was not understood.');
        const r = keepDraft(ctx, p, req.params.id, { ...body.data, turn: req.params.commandId }, k.publish);
        if (r.kind === 'committed') k.wake();
        return k.answer(reply, r);
    });
    app.post<P>('/api/v2/stories/:id/lines/:occ/track', async (req, reply) => {
        const ctx = contextFor(req, reply);
        if (!ctx) return reply;
        const r = ids(req.params.id, req.params.occ) ? askToRead(ctx, p, req.params.id, req.params.occ) : { kind: 'not-found' as const };
        if (r.kind === 'not-found') return fail(reply, 'not-found', NONE);
        if (r.kind === 'refused') return fail(reply, 'refused', r.reason);
        k.wake();
        return reply.code(202).send({ queued: true });
    });

    app.get<P & { Querystring: { page?: string; detail?:string } }>('/api/v2/stories/:id/diagnostics', async (req, reply) => {
        const ctx = contextFor(req, reply);
        if (!ctx) return reply;
        reply.header('Cache-Control', 'private, no-store');
        const page = req.query.page ?? '0';
        if (typeof page !== 'string' || !/^\d{1,6}$/.test(page)) return fail(reply, 'malformed', 'Check the page number.');
        const result = ids(req.params.id) && diagnostics(ctx, p, req.params.id, Number(page), k.build, req.query.detail==="3");
        if(result && req.query.detail!=="2" && req.query.detail!=="3") return {models:result.models,report:result.report};
        return result || fail(reply, 'not-found', NONE);
    });

    app.get<P>('/api/v2/stories/:id/reviews', async (req, reply) => {
        const ctx = contextFor(req, reply);
        if (!ctx) return reply;
        const list = ids(req.params.id) ? reviewQueue(ctx, p, req.params.id) : null;
        return list ? { reviews: list.map(({record,level,reason}) => ({ ...item(record), level, reason })) } : fail(reply, 'not-found', NONE);
    });
    for (const [verb, run] of [['apply', applyReview], ['dismiss', dismissReview]] as const) {
        app.post<P>(`/api/v2/stories/:id/reviews/:rid/${verb}`, async (req, reply) => {
            const ctx = contextFor(req, reply);
            if (!ctx) return reply;
            if (!ids(req.params.id, req.params.rid)) return fail(reply, 'not-found', NONE);
            const body = Decide.safeParse(req.body);
            return body.success ? k.answer(reply, run(ctx, p, req.params.id, req.params.rid, body.data, k.publish)) : fail(reply, 'malformed', 'The request was not understood.');
        });
    }
    app.post<P>('/api/v2/stories/:id/reviews/:rid/preview', async (req, reply) => {
        const ctx = contextFor(req, reply);
        if (!ctx) return reply;
        if (!ids(req.params.id, req.params.rid)) return fail(reply, 'not-found', NONE);
        const body = PreviewReview.safeParse(req.body);
        if (!body.success) return fail(reply, 'malformed', 'The request was not understood.');
        const r = previewReview(ctx, p, req.params.id, req.params.rid, body.data.expectedHead);
        switch (r.kind) {
            case 'not-found': return fail(reply, 'not-found', NONE);
            case 'refused': return k.refuse(reply, r.reason, r.problems);
            case 'preview': { const out: Pick<PreviewReceipt, 'head' | 'events' | 'affected' | 'words'> = { head: headText(r.head, r.branchId), words: r.words, events: r.events, affected: r.affected }; return out; }
            default: return k.answer(reply, r);
        }
    });

    app.get<P>('/api/v2/stories/:id/ai', async (req, reply) => {
        const ctx = contextFor(req, reply);
        if (!ctx) return reply;
        const r = ids(req.params.id) ? readAi(ctx, p, req.params.id) : null;
        if (!r) return fail(reply, 'not-found', NONE);
        const owner = p.stories.role(req.params.id, ctx.accountId) === 'owner';
        const out: AiView = { ...r, settings: view(r.settings), inherited: view(r.inherited), models: owner ? WORK.map(([does, purpose]) => { const m = pick(p.models, purpose,directInference()); return { does, model: m?.model ?? null, local: m?.connection.kind === 'local' }; }) : null };
        return out;
    });
    app.put<P>('/api/v2/stories/:id/ai', async (req, reply) => {
        const ctx = contextFor(req, reply);
        if (!ctx) return reply;
        if (!ids(req.params.id) || !p.stories.role(req.params.id, ctx.accountId)) return fail(reply, 'not-found', NONE);
        const body = AiSettingsBody.safeParse(req.body);
        if (!body.success) return fail(reply, 'malformed', 'The request was not understood.');
        const r = saveAi(ctx, p, req.params.id, body.data);
        return r.kind === 'ok' ? { settings: view(r.settings) } : r.kind === 'forbidden' ? fail(reply, 'forbidden', 'Only the story\'s owner can change this.') : fail(reply, 'not-found', NONE);
    });
    app.put<P>('/api/v2/stories/:id/ai/preset', async (req, reply) => {
        const ctx = contextFor(req, reply);
        if (!ctx) return reply;
        if (!ids(req.params.id)) return fail(reply, 'not-found', NONE);
        const body = UsePreset.safeParse(req.body);
        if (!body.success) return fail(reply, 'malformed', 'The request was not understood.');
        const r = usePreset(ctx, p, req.params.id, body.data.preset);
        return r.kind === 'ok' ? { settings: view(r.settings) } : r.kind === 'refused' ? k.refuse(reply, r.reason) : r.kind === 'forbidden' ? fail(reply, 'forbidden', 'Only the story\'s owner can change this.') : fail(reply, 'not-found', NONE);
    });
    // What a reply was written from, or the next one would be: only what the player's character may know, the rest counted.
    app.get<{ Params: { id: string }; Querystring: { line?: string } }>('/api/v2/stories/:id/given', async (req, reply) => {
        const ctx = contextFor(req, reply);
        if (!ctx) return reply;
        const line = req.query.line ?? null, x = ids(req.params.id, ...(line === null ? [] : [line])) ? sceneOf(ctx, p, req.params.id, line) : null;
        if (!x) return fail(reply, 'not-found', NONE);
        const m = pick(p.models, 'narrate',directInference()), out: GivenView = { head: x.head, line, ...given(CATALOG, x.scene, x.trace, m && { model: m.model, contextTokens: m.connection.contextTokens, maxOutput: m.connection.maxOutput }) };
        return out;
    });
    app.get<P>('/api/v2/stories/:id/quality', async (req, reply) => {
        const ctx = contextFor(req, reply);
        if (!ctx) return reply;
        const v = ids(req.params.id) ? viewStory(ctx, p, req.params.id) : null;
        return v ? { trend: qualityTrend(v.messages.filter(m => m.role === 'reply').map(m => m.text), readAi(ctx, p, req.params.id)!.settings.words) } : fail(reply, 'not-found', NONE);
    });
    app.get<P>('/api/v2/stories/:id/work', async (req, reply) => {
        const ctx = contextFor(req, reply);
        if (!ctx) return reply;
        const work: WorkView[] | null = ids(req.params.id) ? readWork(ctx, p, req.params.id) : null;
        return work ? { work } : fail(reply, 'not-found', NONE);
    });
    // The key of a turn is its attempt id; a piece of work's is in the list above.
    app.get<P>('/api/v2/stories/:id/traces/:key', async (req, reply) => {
        const ctx = contextFor(req, reply);
        if (!ctx) return reply;
        const t = ids(req.params.id) && req.params.key.length <= 300 ? readTrace(ctx, p, req.params.id, req.params.key) : null;
        if (!t) return fail(reply, 'not-found', NONE);
        const out: TurnTrace = { key: t.key, createdAt: t.createdAt, trace: t.trace };
        return out;
    });
}
