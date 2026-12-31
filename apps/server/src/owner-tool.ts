// Only enabled explicitly inside a private Linux service. No TCP listener.
import { createServer } from 'node:net';
import { chmodSync, mkdtempSync, rmdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { Head, Id } from '@cn2/contracts';
import { applyPreview, previewCommand, viewStory, recentClock, type Context, type Ports, type Publish } from '@cn2/application';

const clock = z.string().regex(/^\d{4}-\d\d-\d\dT\d\d:\d\d$/);
const request = z.union([
    z.strictObject({ action: z.literal('audit'), story: Id }),
    z.strictObject({ action: z.enum(['preview','apply']), story: Id, branch: Id, head: Head, at: clock,
        change: z.union([z.strictObject({ advance: z.number().int().min(1).max(60) }),
            z.strictObject({ playerPlace: z.string().trim().min(1).max(120) }),
            z.strictObject({ place: z.string().trim().min(1).max(120) }),
            z.strictObject({ summary: z.string().trim().min(1).max(1000) })]) }),
]);

export function ownerCommand(p: Ports, publish: Publish, owner: string, raw: unknown) {
    const parsed = request.safeParse(raw);
    if (!parsed.success) return { status: 'invalid' };
    const q = parsed.data, a = p.accounts.byName(owner);
    if (!a || a.disabled || !p.admins.isAdmin(a.id) || p.stories.role(q.story,a.id) !== 'owner') return { status: 'denied' };
    const ctx: Context = { accountId: a.id, authEpoch: a.authEpoch, principal: { kind: 'account', id: a.id },
        worldId: null, campaignId: null, branchId: null, actorId: null, baseRevision: null,
        now: p.clock.now(), traceId: randomUUID(), signal: new AbortController().signal };
    const v = viewStory(ctx,p,q.story,{ lines: 1 });
    if (!v?.scene) return { status: 'unavailable' };
    if (q.action === 'audit') return { status: 'audit', branch: v.branch.id, head: v.head, at: v.scene.at,
        place: v.scene.place?.name, people: v.scene.people.map(({name,posture,activity}) => ({name,posture,activity})),
        clock: recentClock(ctx,p,q.story) };
    if (q.branch !== v.branch.id || q.head !== v.head || q.at !== v.scene.at?.slice(0,16)) return { status: 'stale' };
    const operation = 'advance' in q.change ? { kind: 'clock.advance', schema: 1, payload: { minutes: q.change.advance } } :
        'playerPlace' in q.change ? { kind: 'place.move', schema: 1, payload: { actor: v.scene.you.id, to: q.change.playerPlace } } :
        { kind: 'scene.set', schema: 1, payload: 'place' in q.change ? { ...q.change, carry: false } : q.change };
    const plan = previewCommand(ctx,p,q.story,{ expectedHead: q.head, ops: [operation] });
    if (plan.kind !== 'preview') return { status: plan.kind };
    const events = plan.events.map(e => e.type);
    if (q.action === 'preview') return { status: 'preview', events, change: q.change };
    const result = applyPreview(ctx,p,q.story,{ token: plan.token, commandId: randomUUID() },publish);
    return { status: result.kind, events };
}

export async function startOwnerTool(p: Ports, publish: Publish, owner: string, wake: () => void) {
    if (process.platform !== 'linux') throw Error('Local owner tool requires Linux');
    const dir = mkdtempSync(join(tmpdir(),'cn2-owner-'));
    chmodSync(dir,0o700);
    const path = join(dir,'control.sock');
    const server = createServer(s => {
        let input = '';
        s.setTimeout(5000, () => s.destroy());
        s.on('error', () => s.destroy());
        s.setEncoding('utf8');
        s.on('data', chunk => {
            input += chunk;
            if (input.length > 8192) return void s.destroy();
            if (!input.includes('\n') || s.writableEnded) return;
            try {
                const result = ownerCommand(p,publish,owner,JSON.parse(input));
                s.end(JSON.stringify(result) + '\n');
                if (result.status === 'committed') wake();
            } catch { if (!s.writableEnded) s.end('{"status":"error"}\n'); }
        });
    });
    server.maxConnections = 4;
    await new Promise<void>((resolve,reject) => { server.once('error',reject); server.listen(path,resolve); });
    return () => server.close(() => rmdirSync(dir));
}
