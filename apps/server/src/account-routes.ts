// What belongs to the signed-in account itself (P10.4-1). There is no address for anyone else's.
import type { FastifyInstance } from 'fastify';
import { PreferencesPatch } from '@cn2/contracts';
import { readPreferences, savePreferences } from '@cn2/application';
import type { RouteKit } from './model-routes.ts';

export function accountRoutes(app: FastifyInstance, k: Omit<RouteKit, 'admin'>): void {
    const { ports: p, contextFor, fail } = k;
    app.get('/api/v2/me/preferences', async (req, reply) => { const ctx = contextFor(req, reply); return ctx ? readPreferences(ctx, p) : reply; });
    app.patch('/api/v2/me/preferences', async (req, reply) => {
        const ctx = contextFor(req, reply);
        if (!ctx) return reply;
        const body = PreferencesPatch.safeParse(req.body);
        return body.success ? savePreferences(ctx, p, body.data) : fail(reply, 'malformed', 'The request was not understood.');
    });
}
