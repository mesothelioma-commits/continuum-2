import type { FastifyInstance } from 'fastify';
import { Album, AssetAction, Id, PictureInput, RelayRequest, VoiceRequest, type AssetPage, type RelayRequest as Delivery } from '@cn2/contracts';
import { isPractice, ownerScope, pictureFor, pictureScene, relayMessage, resolveSession, shownPicture, type AssetRecord, type Context, type Ports } from '@cn2/application';
import type { RouteKit } from './model-routes.ts';
import { cleanPicture, digest, pcm, type ImageAdapter, type Integrations } from './optional.ts';

type Story = { Params: { story: string } };
type Item = { Params: { story: string; id: string } };
const root = '/api/v2/stories/:story/assets';
const large = { bodyLimit: 6 * 1024 * 1024 };
const unknown = 'Acceptance uncertain. Check this job. A new request may cost extra.';

export async function deliver(ctx: Context, p: Ports, services: Integrations, story: string, input: Delivery) {
    const msg = relayMessage(ctx,p,story,input.id,input.cursor,input.asSeat);
    if (!msg || !input.consent || isPractice(p,story)) return null;
    const route = services.routes?.find(r => r.story === story && r.owner === ctx.accountId && r.seat === msg.seat);
    if (!route) return null;
    const prior = p.assets.atomic(() => {
        const old = p.assets.dispatch(msg.id);
        if (!old) p.assets.record({ id: msg.id, story, owner: ctx.accountId, route: route.identity, status: 'sending' });
        return old;
    });
    if (prior && (prior.route !== route.identity || prior.owner !== ctx.accountId || prior.story !== story)) return null;
    if (prior && prior.status !== 'unknown') return prior.status;
    const signal = AbortSignal.timeout(15000);
    let accepted = false;
    try {
        if (prior) accepted = await route.check(msg.id,signal);
        else { await route.send(msg,signal); accepted = true; }
    } catch { /* Ambiguous delivery can only be checked by its original ID. */ }
    const status = accepted || p.assets.dispatch(msg.id)?.status === 'sent' ? 'sent' : 'unknown';
    if (p.assets.dispatch(msg.id)) p.assets.record({ id: msg.id, story, owner: ctx.accountId, route: route.identity, status });
    return relayMessage(ctx,p,story,msg.id,input.cursor,input.asSeat) ? status : null;
}

function reserve(p: Ports, story: string, purpose: string, connection: string) {
    if (p.models.paused() === 'all' || isPractice(p,story)) return null;
    const startedAt = p.clock.now().toISOString();
    const call = { id: p.ids.next(), purpose, lane: 'core' as const, storyId: story, attemptId: null, connection, model: purpose, startedAt };
    if (!p.models.reserve({ ...call, estimateMicros: null, day: startedAt.slice(0,10) }).ok) return null;
    return (ok: boolean) => p.models.settle({ ...call, adapter: connection, firstTextMs: null, totalMs: p.clock.now().getTime()-Date.parse(startedAt),
        attempts: 1, finish: ok ? 'stop' : 'error', native: null, providerId: null, costMicros: null,
        usage: { input: null, output: null, cached: null, measured: false },
        error: ok ? null : { kind: 'provider', message: 'No confirmed completion.', ambiguous: true, retryable: false } });
}

export function mediaService(p: Ports, services: Integrations) {
    const active = new Map<string,AbortController>();
    const jobs = new Set<Promise<void>>();
    function launch(ctx: Context, x: AssetRecord, adapter: ImageAdapter, finish: ((ok: boolean) => void) | null) {
        const ctrl = new AbortController(), signal = AbortSignal.any([ctrl.signal,AbortSignal.timeout(60000)]);
        active.set(x.id,ctrl);
        const work = async () => {
            let ok = false;
            try {
                const answer = finish ? await adapter.start(x.id,x.prompt,x.seed!,signal) : await adapter.check(x.id,x.remote,signal);
                signal.throwIfAborted();
                const data = answer.png ? cleanPicture(answer.png) : null;
                p.assets.atomic(() => {
                    if (p.assets.get(x.id)?.status !== 'running') return;
                    const scope = pictureScene(ctx,p,x.story);
                    if (!scope || scope.head !== x.head || scope.branch !== x.branch || x.epoch !== ctx.authEpoch) {
                        p.assets.save({ ...x, status: 'cancelled', note: 'Access or scene changed. Result discarded.' }); return;
                    }
                    ok = !!data || !!answer.remote;
                    if (data) {
                        p.assets.put(x.story,data.hash,data.png);
                        p.assets.save({ ...x, hash: data.hash, status: 'ready', note: '' });
                    } else p.assets.save({ ...x, remote: answer.remote ?? x.remote, status: answer.failed ? 'failed' : 'unknown',
                        note: answer.failed ? 'Service reported a failure.' : answer.remote ? 'Queued. Check this job for its result.' : unknown });
                });
            } catch {
                if (p.assets.get(x.id)?.status === 'running') p.assets.save({ ...x, status: 'unknown', note: unknown });
            } finally { active.delete(x.id); finish?.(ok); }
        };
        const job = work();
        jobs.add(job);
        void job.then(() => jobs.delete(job), () => jobs.delete(job));
    }

    function create(ctx: Context, story: string, x: PictureInput) {
        const scope = pictureScene(ctx,p,story);
        if (!scope || !x.consent) return null;
        const request = digest(JSON.stringify(x));
        const old = p.assets.get(x.id);
        if (old) return old.request === request && pictureFor(ctx,p,story,x.id) ? shownPicture(old) : null;
        if (scope.head !== x.head) return null;
        const data = x.png === undefined ? null : cleanPicture(x.png);
        const adapter = services.image;
        const parent = x.variant && pictureFor(ctx,p,story,x.variant);
        if (x.variant && !parent) return null;
        const family = parent ? parent.family ?? parent.id : x.id;
        const version = parent ? 1 + Math.max(...p.assets.list(story,ctx.accountId,scope.branch).filter(y => (y.family ?? y.id) === family).map(y => y.version ?? 1)) : 1;
        const job: AssetRecord = { family, version, selected: !parent, purpose: x.purpose ?? 'reference', id: x.id, caption: x.caption, at: p.clock.now().toISOString(), hash: data?.hash ?? null, story, head: x.head,
            branch: scope.branch, owner: ctx.accountId, epoch: ctx.authEpoch, request, remote: null, note: '', prompt: '',
            source: 'Upload', status: data ? 'ready' : 'running' };
        if (data) {
            p.assets.atomic(() => { p.assets.put(story,data.hash,data.png); p.assets.save(job); });
        } else {
            if (!adapter) return null;
            job.source = adapter.name; job.adapter = adapter.identity;
            job.seed = x.seed ?? parseInt(digest(x.id).slice(0,7),16);
            job.prompt = [scope.scene,x.caption].filter(Boolean).join('\n');
            const finish = p.assets.atomic(() => {
                const end = reserve(p,story,'picture',adapter.name);
                if (end) p.assets.save(job);
                return end;
            });
            if (!finish) return null;
            launch(ctx,job,adapter,finish);
        }
        return shownPicture(job);
    }
    function act(ctx: Context,story: string,id: string,input: { action: string; png?: string | undefined; revision?: number | undefined; labels?: AssetRecord['labels'] }) {
        const job = pictureFor(ctx,p,story,id), adapter = services.image;
        if (!job) return null;
        if (['label','archive','restore','choose'].includes(input.action)) {
            if (input.revision !== (job.revision ?? 0) || !job.hash) return null;
            if (input.action === 'label') {
                if (!input.labels) return null;
                job.labels = input.labels;
            } else if (input.action === 'choose') {
                if (job.status !== 'ready') return null;
                job.selected = true;
            } else job.archived = input.action === 'archive';
            job.revision = (job.revision ?? 0) + 1;
            p.assets.atomic(() => {
                if (input.action === 'choose') for (const sibling of p.assets.list(story,ctx.accountId,job.branch)) {
                    if (sibling.id !== job.id && (sibling.family ?? sibling.id) === (job.family ?? job.id)) {
                        p.assets.save({ ...sibling, selected:false, revision:(sibling.revision ?? 0)+1 });
                    }
                }
                p.assets.save(job);
            });
        } else if (input.action === 'unlink' && job.status === 'ready') {
            job.status = 'missing'; job.note = 'Relink the same picture to keep its description.';
            p.assets.atomic(() => { p.assets.save(job); p.assets.prune(story); });
        } else if (input.action === 'repair' && (job.status === 'missing' || (job.status === 'ready' && job.hash && !p.assets.has(story,job.hash))) && input.png) {
            const data = cleanPicture(input.png);
            if (job.hash !== data.hash) return null;
            job.status = 'ready'; job.note = '';
            p.assets.atomic(() => { p.assets.put(story,data.hash,data.png); p.assets.save(job); });
        } else if (input.action === 'cancel' && ['running','unknown'].includes(job.status)) {
            job.status = 'cancelled'; job.note = 'Result blocked. The provider may still finish or bill the request.';
            p.assets.save(job); active.get(id)?.abort();
            if (adapter?.identity === job.adapter && adapter && job.remote) void adapter.cancel?.(id,job.remote,AbortSignal.timeout(10000)).catch(() => {});
        } else if (input.action === 'check' && job.status === 'unknown' && adapter && adapter.identity === job.adapter &&
            !active.has(id) && job.epoch === ctx.authEpoch && pictureScene(ctx,p,story)?.head === job.head) {
            job.status = 'running'; job.note = 'Checking the existing request.';
            p.assets.save(job); launch(ctx,job,adapter,null);
        } else return null;
        return shownPicture(job);
    }
    return { create, act, async close() { for (const ctrl of active.values()) ctrl.abort(); await Promise.allSettled(jobs); } };
}

export function assetRoutes(app: FastifyInstance, k: Omit<RouteKit,'admin'>, services: Integrations = {}) {
    const { ports: p, contextFor, fail } = k, media = mediaService(p,services);
    app.addHook('onClose',async () => media.close());
    app.get<Story>(root,async (req,reply) => {
        const ctx = contextFor(req,reply); if (!ctx) return reply;
        const story = req.params.story, scope = pictureScene(ctx,p,story);
        if (!scope) return fail(reply,'not-found','Not found.');
        const practice = isPractice(p,story);
        const pictures = p.assets.list(story,ctx.accountId,scope.branch).map(x => {
            if (x.status === 'ready' && x.hash && !p.assets.has(story,x.hash)) {
                x.status = 'missing'; x.note = 'File missing. Relink the original picture.';
            }
            return shownPicture(x);
        });
        const pin = p.archive.packageOf(story,ctx.accountId);
        const campaign = pin ? p.library.edition(ctx.accountId,pin.id,pin.version)?.scenario.title + ' v' + pin.version : null;
        return { ...scope, pictures, campaign,
            image: practice ? null : services.image?.name ?? null, voice: !practice && !!services.voice } satisfies AssetPage;
    });
    app.get<Item>(root + '/:id',async (req,reply) => {
        const ctx = contextFor(req,reply); if (!ctx) return reply;
        const { story,id } = req.params, job = pictureFor(ctx,p,story,id);
        const bytes = job?.status === 'ready' && job.hash && p.assets.bytes(story,job.hash);
        if (!bytes) return fail(reply,'not-found','No picture available.');
        return reply.header('Cache-Control','private, no-store').type('image/png').send(Buffer.from(bytes,'base64'));
    });
    app.post<Story>(root,large,async (req,reply) => {
        const ctx = contextFor(req,reply); if (!ctx) return reply;
        const parsed = PictureInput.safeParse(req.body);
        if (!parsed.success) return fail(reply,'malformed','Check your description, consent and picture size.');
        try { return media.create(ctx,req.params.story,parsed.data) ?? fail(reply,'refused','Check the current scene, adapter, pause or spending limit. No new submission.'); }
        catch { return fail(reply,'refused','Could not accept the picture. Check the library before trying again.'); }
    });
    app.post<Item>(root + '/:id',large,async (req,reply) => {
        const ctx = contextFor(req,reply); if (!ctx) return reply;
        const parsed = AssetAction.safeParse(req.body);
        if (!parsed.success) return fail(reply,'malformed','Unknown action.');
        try { return media.act(ctx,req.params.story,req.params.id,parsed.data) ?? fail(reply,'refused','Check the current job, provider or matching picture.'); }
        catch { return fail(reply,'refused','Check the PNG file.'); }
    });
    app.post<Story>(root + '/album/restore', { bodyLimit: 24*1024*1024 },async (req,reply) => {
        const ctx = contextFor(req,reply); if (!ctx) return reply;
        const story = req.params.story, scope = pictureScene(ctx,p,story), input = Album.safeParse(req.body);
        if (!scope || !input.success) return fail(reply,'refused','Check the picture file.');
        try {
            p.assets.atomic(() => {
                for (const x of input.data.pictures) {
                    const old = p.assets.get(x.id), data = x.png === undefined ? null : cleanPicture(x.png);
                    if (data && data.hash !== x.hash) throw new Error();
                    if (old) {
                        if (!pictureFor(ctx,p,story,x.id) || old.hash !== x.hash || old.caption !== x.caption) throw new Error();
                        if (data && (old.status === 'missing' || !p.assets.has(story,x.hash))) media.act(ctx,story,x.id,{ action: 'repair', png: data.png });
                        continue;
                    }
                    if (data) p.assets.put(story,x.hash,data.png);
                    p.assets.save({ id: x.id, owner: ctx.accountId, story, head: scope.head, branch: scope.branch, epoch: ctx.authEpoch, at: ctx.now.toISOString(), hash: x.hash,
                        source: 'Restored', purpose: x.purpose ?? 'reference', labels: x.labels ?? [], caption: x.caption, status: data ? 'ready' : 'missing', note: '', remote: null, prompt: '', request: '' });
                }
            });
            return { ok: true };
        } catch { return fail(reply,'refused','Conflicting reference or invalid picture. Nothing imported.'); }
    });
    app.post<Story>(root + '/voice/local',large,async (req,reply) => {
        const ctx = contextFor(req,reply); if (!ctx) return reply;
        const story = req.params.story, branch = ownerScope(ctx,p,story), parsed = VoiceRequest.safeParse(req.body);
        if (!branch || !services.voice || !parsed.success) return fail(reply,'refused','Local voice unavailable or consent missing.');
        if (parsed.data.kind === 'listen') {
            try { pcm(parsed.data.wav); } catch { return fail(reply,'malformed','Choose a mono 16-bit PCM WAV.'); }
        }
        const finish = reserve(p,story,'voice','Local voice');
        if (!finish) return fail(reply,'refused','Check pause or spending limits.');
        const ctrl = new AbortController();
        reply.raw.once('close',() => ctrl.abort());
        let ok = false;
        try {
            const result = await services.voice(parsed.data,AbortSignal.any([ctrl.signal,AbortSignal.timeout(45000)]));
            if (resolveSession(p,req.signed!.tokenHash)?.accountId !== ctx.accountId || ownerScope(ctx,p,story) !== branch) return fail(reply,'not-found','No access.');
            ok = true;
            return result;
        } catch { return fail(reply,'refused','Voice request interrupted. No automatic retry.'); }
        finally { finish(ok); }
    });
    app.get<Story>('/api/v2/parties/:story/destination',async (req,reply) => {
        const ctx = contextFor(req,reply); if (!ctx) return reply;
        const story = req.params.story;
        const seats = (services.routes ?? []).filter(r => r.story === story && r.owner === ctx.accountId && !isPractice(p,story)).map(r => r.seat);
        return { seats };
    });
    app.post<Story>('/api/v2/parties/:story/deliver',async (req,reply) => {
        const ctx = contextFor(req,reply); if (!ctx) return reply;
        const input = RelayRequest.safeParse(req.body);
        if (!input.success || !Id.safeParse(req.params.story).success) return fail(reply,'malformed','Check the delivery.');
        const status = await deliver(ctx,p,services,req.params.story,input.data);
        return status ? { status } : fail(reply,'not-found','No authorized destination.');
    });
}
