// Shared worlds from the outside (P09.3): make a world, put a story in it, see how the story stands to it, merge a
// timeline back; and the city and its people's plans as the story has them. Authorization is in the use cases.
import type { FastifyInstance, FastifyReply } from 'fastify';
import { Id, JoinWorld, LeaveWorld, MergeWorld, NewWorld, PauseWorld, SetAround, SkipAhead, type WorldSummary } from '@cn2/contracts';
import { readAround, setAround, createWorld, leaveWorld, listWorlds, mergeTimeline, pauseWorld, previewMerge, readCity, readPlans, readSkip, setWorld, startSkip, stopSkip, storyWorld, worldAt, type WorldRecord, type WorldResult } from '@cn2/application';
import type { RouteKit } from './model-routes.ts';

type Kit = Omit<RouteKit, 'admin'> & Readonly<{ wake: () => void }>;
type P = { Params: { id: string }; Querystring: { rev?: string; who?: string } };
const summary = (w: WorldRecord): WorldSummary => ({ id: w.id, name: w.name, revision: w.revision, paused: w.paused, createdAt: w.createdAt });

export function worldRoutes(app: FastifyInstance, k: Kit): void {
    const { ports: p, contextFor, fail } = k, NONE = 'Not found.', MALFORMED = 'The request was not understood.';
    const known = (id: string) => Id.safeParse(id).success;
    const answer = <T extends object>(reply: FastifyReply, r: WorldResult<T>, done: () => unknown) => {
        switch (r.kind) {
            case 'not-found': return fail(reply, 'not-found', NONE);
            case 'refused': return fail(reply, 'refused', r.reason);
            case 'stale': return fail(reply, 'stale', 'The story or its world has moved on. Look again.', true);
            default: k.wake(); return done();
        }
    };

    app.get('/api/v2/worlds', async (req, reply) => { const ctx = contextFor(req, reply); return ctx ? { worlds: listWorlds(ctx, p).map(summary) } : reply; });
    app.post('/api/v2/worlds', async (req, reply) => {
        const ctx = contextFor(req, reply);
        if (!ctx) return reply;
        const body = NewWorld.safeParse(req.body);
        return body.success ? reply.code(201).send(summary(createWorld(ctx, p, body.data.name))) : fail(reply, 'malformed', 'A world needs a name.');
    });
    app.get<P>('/api/v2/worlds/:id', async (req, reply) => {
        const ctx = contextFor(req, reply);
        if (!ctx) return reply;
        if (req.query.rev !== undefined && !/^\d{1,15}$/.test(req.query.rev)) return fail(reply, 'malformed', MALFORMED);
        const r = known(req.params.id) ? worldAt(ctx, p, req.params.id, req.query.rev === undefined ? undefined : Number(req.query.rev)) : null;
        return r ? { ...r, world: summary(r.world) } : fail(reply, 'not-found', NONE);
    });
    app.post<P>('/api/v2/worlds/:id/pause', async (req, reply) => {
        const ctx = contextFor(req, reply);
        if (!ctx) return reply;
        const body = PauseWorld.safeParse(req.body);
        if (!body.success) return fail(reply, 'malformed', MALFORMED);
        const w = known(req.params.id) ? pauseWorld(ctx, p, req.params.id, body.data.paused) : null;
        if (!w) return fail(reply, 'not-found', NONE);
        k.wake();
        return summary(w);
    });

    app.get<P>('/api/v2/stories/:id/world', async (req, reply) => {
        const ctx = contextFor(req, reply);
        if (!ctx) return reply;
        return (known(req.params.id) ? storyWorld(ctx, p, req.params.id) : null) ?? fail(reply, 'not-found', NONE);
    });
    app.put<P>('/api/v2/stories/:id/world', async (req, reply) => {
        const ctx = contextFor(req, reply);
        if (!ctx) return reply;
        if (!known(req.params.id)) return fail(reply, 'not-found', NONE);
        const body = JoinWorld.safeParse(req.body);
        return body.success ? answer(reply, setWorld(ctx, p, req.params.id, body.data), () => storyWorld(ctx, p, req.params.id)) : fail(reply, 'malformed', MALFORMED);
    });
    app.post<P>('/api/v2/stories/:id/world/leave', async (req, reply) => {
        const ctx = contextFor(req, reply);
        if (!ctx) return reply;
        if (!known(req.params.id)) return fail(reply, 'not-found', NONE);
        const body = LeaveWorld.safeParse(req.body ?? {});
        return body.success ? answer(reply, leaveWorld(ctx, p, req.params.id, body.data.takeBack), () => ({ world: null })) : fail(reply, 'malformed', MALFORMED);
    });
    app.get<P>('/api/v2/stories/:id/world/merge', async (req, reply) => {
        const ctx = contextFor(req, reply);
        if (!ctx) return reply;
        const r = known(req.params.id) ? previewMerge(ctx, p, req.params.id) : { kind: 'not-found' as const };
        return answer(reply, r, () => (r.kind === 'ok' ? r.preview : null));
    });
    app.post<P>('/api/v2/stories/:id/world/merge', async (req, reply) => {
        const ctx = contextFor(req, reply);
        if (!ctx) return reply;
        if (!known(req.params.id)) return fail(reply, 'not-found', NONE);
        const body = MergeWorld.safeParse(req.body);
        return body.success ? answer(reply, mergeTimeline(ctx, p, req.params.id, body.data), () => storyWorld(ctx, p, req.params.id)) : fail(reply, 'malformed', MALFORMED);
    });

    // The world as the player's character can know it (P10.2-4), and what this account follows in it.
    app.get<P>('/api/v2/stories/:id/around', async (req, reply) => {
        const ctx = contextFor(req, reply);
        if (!ctx) return reply;
        return (known(req.params.id) ? readAround(ctx, p, req.params.id) : null) ?? fail(reply, 'not-found', NONE);
    });
    app.put<P>('/api/v2/stories/:id/around', async (req, reply) => {
        const ctx = contextFor(req, reply);
        if (!ctx) return reply;
        if (!known(req.params.id)) return fail(reply, 'not-found', NONE);
        const body = SetAround.safeParse(req.body);
        if (!body.success) return fail(reply, 'malformed', MALFORMED);
        const r = setAround(ctx, p, req.params.id, body.data);
        return r.kind === 'ok' ? readAround(ctx, p, req.params.id) : r.kind === 'refused' ? fail(reply, 'refused', r.reason) : fail(reply, 'not-found', NONE);
    });

    // Skip ahead (P09.4): the worker moves the clock step by step; the story can be read, and the skip stopped, meanwhile.
    app.get<P>('/api/v2/stories/:id/skip', async (req, reply) => {
        const ctx = contextFor(req, reply);
        if (!ctx) return reply;
        const r = known(req.params.id) ? readSkip(ctx, p, req.params.id) : null;
        return r ?? fail(reply, 'not-found', NONE);
    });
    app.post<P>('/api/v2/stories/:id/skip', async (req, reply) => {
        const ctx = contextFor(req, reply);
        if (!ctx) return reply;
        if (!known(req.params.id)) return fail(reply, 'not-found', NONE);
        const body = SkipAhead.safeParse(req.body);
        if (!body.success) return fail(reply, 'malformed', 'Say either how many minutes to skip, or until when.');
        const { minutes, to, ...cmd } = body.data, r = startSkip(ctx, p, req.params.id, { ...cmd, until: to ?? minutes! });
        if (r.kind === 'busy') return fail(reply, 'busy', 'A reply is being written. Try again when it is done.', true);
        if (r.kind === 'conflict') return fail(reply, 'conflict', 'That command id was used for something else.');
        return r.kind === 'ok' ? answer(reply, r, () => reply.code(202).send(readSkip(ctx, p, req.params.id))) : answer(reply, r, () => null);
    });
    app.post<P>('/api/v2/stories/:id/skip/stop', async (req, reply) => {
        const ctx = contextFor(req, reply);
        if (!ctx) return reply;
        if (!known(req.params.id)) return fail(reply, 'not-found', NONE);
        return answer(reply, stopSkip(ctx, p, req.params.id), () => readSkip(ctx, p, req.params.id));
    });

    app.get<P>('/api/v2/stories/:id/city', async (req, reply) => {
        const ctx = contextFor(req, reply);
        if (!ctx) return reply;
        return (known(req.params.id) ? readCity(ctx, p, req.params.id) : null) ?? fail(reply, 'not-found', NONE);
    });
    app.get<P>('/api/v2/stories/:id/plans', async (req, reply) => {
        const ctx = contextFor(req, reply);
        if (!ctx) return reply;
        const r = known(req.params.id) ? readPlans(ctx, p, req.params.id) : null;
        if (!r) return fail(reply, 'not-found', NONE);
        return 'refused' in r ? fail(reply, 'refused', r.refused) : r;
    });
}
