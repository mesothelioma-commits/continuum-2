import type { FastifyInstance, FastifyReply } from 'fastify';
import { Id, OpenParty, PartyControl, PartySubmission } from '@cn2/contracts';
import { changeParty, listParties, readParty, type PartyResult } from '@cn2/application';
import type { RouteKit } from './model-routes.ts';

type Params = { Params: { id: string } };
export function partyRoutes(app: FastifyInstance, { ports, contextFor, fail }: Omit<RouteKit, 'admin'>) {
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
        return answer(reply, changeParty(ctx, ports, { kind: 'control', round: req.params.id, body: x.data }));
    });
}
