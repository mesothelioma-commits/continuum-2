// Only enabled explicitly inside a private Linux service. No TCP listener.
import { createServer } from 'node:net';
import { chmodSync, mkdtempSync, rmdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { Head, Id } from '@cn2/contracts';
import { pick } from '@cn2/intelligence';
import { openReviews, dismissReview, campaignRequest, saveConnection, type Secrets, applyPreview, previewCommand, viewStory, recentClock, type Context, type Ports, type Publish } from '@cn2/application';

const clock = z.string().regex(/^\d{4}-\d\d-\d\dT\d\d:\d\d$/);
// Local owner-only maintenance. Keep story text, money, publication and
// authoring controls outside this surface. Normal operation schemas still apply.
const repairOp=z.strictObject({
    kind:z.enum(['clock.advance','place.move','scene.set','touch.end','posture.set',
        'item.move','item.create','item.update','item.remove','media.platformsOn','media.outletUpdate',
        'media.add','story.thread','memory.update','memory.add','substance.define','fluid.set']),
    schema:z.number().int().positive(),payload:z.record(z.string(),z.unknown())
}).refine(o=>{
    const d=o.payload;
    if(o.kind==='clock.advance')return typeof d['minutes']==='number'&&d['minutes']>0&&d['minutes']<=60;
    if(o.kind==='item.remove')return Id.safeParse(d['item']).success;
    if(o.kind==='media.add')return d['purpose']==='private';
    if(o.kind==='media.outletUpdate')return d['registered']===false && Object.keys(d).every(k=>['outlet','handle','registered'].includes(k));
    return true;
});
const request = z.union([
    z.strictObject({ action:z.literal('campaign-update'), story:Id, approve:z.string().length(64).optional(),
        file:z.strictObject({payload:z.looseObject({id:Id,version:z.int().positive()}),checksum:z.string().length(64)}) }),
    z.strictObject({action:z.literal('tracker-limits'),story:Id, expectedOutput:z.number().int(),
        normal:z.number().int().min(100).max(1_000_000),retry:z.number().int().min(100).max(1_000_000)}),
    z.strictObject({action:z.literal('dismiss-reviewed'),story:Id,branch:Id,head:Head,at:clock,ids:z.array(Id).min(1).max(200)}),
    z.strictObject({ action: z.literal('audit'), story: Id }),
    z.strictObject({ action: z.enum(['preview','apply']), story: Id, branch: Id, head: Head, at: clock,
        change: z.union([z.strictObject({ops:z.array(repairOp).min(1).max(50).refine(ops=>ops.filter(o=>o.kind==='clock.advance').length<=1)}),z.strictObject({ advance: z.number().int().min(1).max(60) }),
            z.strictObject({ playerPlace: z.string().trim().min(1).max(120) }),
            z.strictObject({ place: z.string().trim().min(1).max(120) }),
            z.strictObject({ summary: z.string().trim().min(1).max(1000) })]) }),
]);

export function ownerCommand(p: Ports, publish: Publish, owner: string, raw: unknown, secrets?: Secrets) {
    const parsed = request.safeParse(raw);
    if (!parsed.success) return { status: 'invalid' };
    const q = parsed.data, a = p.accounts.byName(owner);
    if (!a || a.disabled || !p.admins.isAdmin(a.id) || p.stories.role(q.story,a.id) !== 'owner') return { status: 'denied' };
    const ctx: Context = { accountId: a.id, authEpoch: a.authEpoch, principal: { kind: 'account', id: a.id },
        worldId: null, campaignId: null, branchId: null, actorId: null, baseRevision: null,
        now: p.clock.now(), traceId: randomUUID(), signal: new AbortController().signal };
    // The story identifies an existing private library pin. Never launch or repin here.
    if (q.action === 'campaign-update') {
        const pin = p.library.instance(q.story);
        if (!pin || pin.legacy || pin.test || pin.id !== q.file.payload.id || pin.version + 1 !== q.file.payload.version ||
            !p.library.campaign(a.id,pin.id,pin.version)) return {status:'denied'};
        const result = campaignRequest(ctx,p,{action:'install',file:q.file,approve:q.approve});
        if (result.approval) return {status:'preview', approval:result.approval, version:q.file.payload.version};
        return {status:result.campaign ? 'installed' : 'invalid'};
    }
    // Initialize only unset limits on the active tracker. Further changes use
    // the administrator form. Never accept an address, model or credential here.
    if (q.action === 'tracker-limits') {
        const c = pick(p.models,'extract')?.connection;
        if (!c || !secrets || c.maxOutput!==q.expectedOutput || c.trackerOutput!==undefined || c.trackerRetryOutput!==undefined)
            return {status:'unavailable'};
        const saved = saveConnection(ctx,{admins:p.admins,models:p.models,secrets,clock:p.clock},
            {...c,trackerOutput:q.normal,trackerRetryOutput:q.retry});
        return saved.kind==='ok' ? {status:'configured',normal:saved.value.trackerOutput,retry:saved.value.trackerRetryOutput} : {status:saved.kind};
    }
    const v = viewStory(ctx,p,q.story,{ lines: 1 });
    if (!v?.scene) return { status: 'unavailable' };
    if (q.action === 'audit') return { status: 'audit', branch: v.branch.id, head: v.head, at: v.scene.at,
        place: v.scene.place?.name, people: v.scene.people.map(({name,posture,activity}) => ({name,posture,activity})),
        clock: recentClock(ctx,p,q.story) };
    if (q.branch !== v.branch.id || q.head !== v.head || q.at !== v.scene.at?.slice(0,16)) return { status: 'stale' };
    if(v.attempt)return {status:'busy'};
    if(q.action==='dismiss-reviewed'){
        const open=new Set(openReviews(ctx,p,q.story)?.filter(r=>r.finding.kind!=='untracked').map(r=>r.id));
        if(new Set(q.ids).size!==q.ids.length || q.ids.some(id=>!open.has(id)))return {status:'stale'};
        let closed=0;
        for(const id of q.ids){
            const result=dismissReview(ctx,p,q.story,id,{commandId:randomUUID(),expectedHead:q.head},publish);
            if(result.kind!=='committed')return {status:result.kind,closed};
            closed++;
        }
        return {status:'committed',closed};
    }
    const ops = 'ops' in q.change ? q.change.ops : ['advance' in q.change ? { kind: 'clock.advance', schema: 1, payload: { minutes: q.change.advance } } :
        'playerPlace' in q.change ? { kind: 'place.move', schema: 1, payload: { actor: v.scene.you.id, to: q.change.playerPlace } } :
        { kind: 'scene.set', schema: 1, payload: 'place' in q.change ? { ...q.change, carry: false } : q.change }];
    const plan = previewCommand(ctx,p,q.story,{ expectedHead: q.head, ops });
    if (plan.kind !== 'preview') return { status: plan.kind };
    const events = plan.events.map(e => e.type);
    if (q.action === 'preview') return { status: 'preview', events, ...("ops" in q.change ? {} : {change:q.change}) };
    const result = applyPreview(ctx,p,q.story,{ token: plan.token, commandId: randomUUID() },publish);
    return { status: result.kind, events };
}

export async function startOwnerTool(p: Ports, publish: Publish, owner: string, wake: () => void, secrets: Secrets) {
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
            if (input.length > 2 * 1024 * 1024) return void s.destroy();
            if (!input.includes('\n') || s.writableEnded) return;
            try {
                const result = ownerCommand(p,publish,owner,JSON.parse(input),secrets);
                s.end(JSON.stringify(result) + '\n');
                if (result.status === 'committed') wake();
            } catch { if (!s.writableEnded) s.end('{"status":"error"}\n'); }
        });
    });
    server.maxConnections = 4;
    await new Promise<void>((resolve,reject) => { server.once('error',reject); server.listen(path,resolve); });
    return () => server.close(() => rmdirSync(dir));
}
