import type { FastifyInstance, FastifyReply } from 'fastify';
import { PartyJoin, PartyLeave, PartyStanding, Id, OpenParty, PartyControl, PartySubmission } from '@cn2/contracts';
import { readPartyFeed, generateParty, type Models, type Publish, changeParty, listParties, readParty, type PartyResult } from '@cn2/application';
import type { RouteKit } from './model-routes.ts';

type Params = { Params: { id: string } };
export function partyRoutes(app: FastifyInstance, { ports, contextFor, fail, publish, models }: Omit<RouteKit, 'admin'> & { publish: Publish; models: Models | undefined }) {
    const messages = {
        'not-found': 'Not found.', stale: 'The story or round changed. Check again.',
        conflict: 'That command or party already exists.', refused: 'That action is unavailable. Check the seats and round.',
    };
    function answer(reply: FastifyReply, r: PartyResult) {
        return r.kind === 'ok' ? reply.send(r.receipt) : fail(reply, r.kind, messages[r.kind]);
    }
    app.get('/api/v2/parties', async (req, reply) => {
        const ctx = contextFor(req, reply);
        return ctx ? listParties(ctx, ports) : reply;
    });
    app.get<Params>('/api/v2/parties/:id', async (req, reply) => {
        const ctx = contextFor(req, reply);
        if (!ctx) return reply;
        return (Id.safeParse(req.params.id).success && readParty(ctx, ports, req.params.id)) || fail(reply, 'not-found', messages['not-found']);
    });
    app.get<Params & { Querystring: { after?: string; as?: string } }>('/api/v2/parties/:id/feed', async (req, reply) => {
        const ctx = contextFor(req, reply);
        if (!ctx) return reply;
        const after = Number(req.query.after ?? 0);
        if (!Number.isSafeInteger(after) || after < 0) return fail(reply, 'malformed', 'Check the cursor.');
        return readPartyFeed(ctx, ports, req.params.id, after, req.query.as === 'seat') ?? fail(reply, 'not-found', messages['not-found']);
    });
    app.post<Params>('/api/v2/parties/:id/join', async (req, reply) => {
        const ctx = contextFor(req, reply);
        if (!ctx) return reply;
        const x = PartyJoin.safeParse(req.body);
        if (!x.success || !Id.safeParse(req.params.id).success) return fail(reply, 'malformed', 'Check the party and seat label.');
        return answer(reply, changeParty(ctx, ports, { kind: 'join', story: req.params.id, body: x.data }));
    });
    app.post<Params>('/api/v2/parties/:id/leave', async (req, reply) => {
        const ctx = contextFor(req, reply);
        if (!ctx) return reply;
        const x = PartyLeave.safeParse(req.body);
        if (!x.success) return fail(reply, 'malformed', 'Check the seat.');
        return answer(reply, changeParty(ctx, ports, { kind: 'leave', story: req.params.id, body: x.data }));
    });
    app.post<Params>('/api/v2/parties/:id/standing', async (req, reply) => {
        const ctx = contextFor(req, reply);
        if (!ctx) return reply;
        const x = PartyStanding.safeParse(req.body);
        if (!x.success) return fail(reply, 'malformed', 'Check the standing action.');
        return answer(reply, changeParty(ctx, ports, { kind: 'standing', story: req.params.id, body: x.data }));
    });
    app.put<Params>('/api/v2/stories/:id/party', async (req, reply) => {
        const ctx = contextFor(req, reply);
        if (!ctx) return reply;
        const x = OpenParty.safeParse(req.body);
        if (!x.success || !Id.safeParse(req.params.id).success) return fail(reply, 'malformed', 'Check the party name and story.');
        return answer(reply, changeParty(ctx, ports, { kind: 'open', story: req.params.id, body: x.data }));
    });
    app.post<Params>('/api/v2/parties/:id/submissions', async (req, reply) => {
        const ctx = contextFor(req, reply);
        if (!ctx) return reply;
        const x = PartySubmission.safeParse(req.body);
        if (!x.success || !Id.safeParse(req.params.id).success) return fail(reply, 'malformed', 'Write an action or pass.');
        return answer(reply, changeParty(ctx, ports, { kind: 'submit', story: req.params.id, body: x.data }));
    });
    app.post<Params>('/api/v2/rounds/:id/actions', async (req, reply) => {
        const ctx = contextFor(req, reply);
        if (!ctx) return reply;
        const x = PartyControl.safeParse(req.body);
        if (!x.success || !Id.safeParse(req.params.id).success) return fail(reply, 'malformed', 'Check the round action.');
        if (x.data.action === 'generate') {
            if (!models) return fail(reply, 'unavailable', 'No narrator available.');
            const controller = new AbortController();
            const cancel = () => controller.abort();
            reply.raw.once('close', cancel);
            try { return answer(reply, await generateParty(ctx, ports, req.params.id, x.data, models, controller.signal)); }
            finally { reply.raw.off('close', cancel); }
        }
        return answer(reply, changeParty(ctx, ports, { kind: 'control', round: req.params.id, body: x.data }, publish));
    });
}
