// Explicit operator configuration only. Request bodies never choose a destination or a workflow.
import { readFileSync } from 'node:fs';
import { decoded, digest } from '@cn2/persistence';
export { cleanPicture, digest } from '@cn2/persistence';
import { z } from 'zod';
import { privateModelUrl, type VoiceRequest } from '@cn2/contracts';

export type ImageAnswer = { png?: string | undefined; remote?: string | undefined; failed?: boolean | undefined };
export type ImageAdapter = {
    name: string; identity: string;
    start: (id: string, prompt: string, seed: number, signal: AbortSignal) => Promise<ImageAnswer>;
    check: (id: string, remote: string | null, signal: AbortSignal) => Promise<ImageAnswer>;
    cancel?: (id: string, remote: string, signal: AbortSignal) => Promise<void>;
};
export type Message = { id: string; story: string; owner: string; seat: string | null; shared: string; personal: string | null };
export type Relay = {
    story: string; owner: string; seat: string | null; identity: string;
    send: (m: Message, signal: AbortSignal) => Promise<void>;
    check: (id: string, signal: AbortSignal) => Promise<boolean>;
};
export type Integrations = {
    image?: ImageAdapter;
    voice?: (input: VoiceRequest, signal: AbortSignal) => Promise<{ text?: string; wav?: string }>;
    routes?: Relay[];
};

/** Refuse private inference under Node's automatic environment proxy transport. Inbound web proxies are unrelated. */
export function directInference(env: NodeJS.ProcessEnv = process.env, args = process.execArgv): boolean {
    const selected = env['NODE_USE_ENV_PROXY'] === '1' || /--use[-_]env[-_]proxy/.test([env['NODE_OPTIONS'],...args].join(' '));
    return !selected || ![env['HTTP_PROXY'],env['HTTPS_PROXY'],env['http_proxy'],env['https_proxy']].some(Boolean);
}
export function pcm(value: string) {
    const b = decoded(value,3100000);
    if (b.length < 46 || b.toString('latin1',0,4) !== 'RIFF' || b.readUInt32LE(4) !== b.length-8 ||
        b.toString('latin1',8,16) !== 'WAVEfmt ' || b.readUInt32LE(16) !== 16 || b.readUInt16LE(20) !== 1 ||
        b.readUInt16LE(22) !== 1 || b.readUInt16LE(34) !== 16 || b.readUInt32LE(24)<8000 || b.readUInt32LE(24)>48000 ||
        b.readUInt16LE(32)!==2 || b.readUInt32LE(28)!==b.readUInt32LE(24)*2 || b.toString('latin1',36,40) !== 'data' ||
        b.readUInt32LE(40)!==b.length-44 || b.length%2) throw new Error('Expected mono PCM WAV');
    return value;
}

const loopback = (u: URL) => ['127.0.0.1','[::1]','localhost'].includes(u.hostname);
const endpoint = z.url().refine(s => {
    const u = new URL(s);
    return !u.username && !u.password && !u.search && !u.hash && (u.protocol === 'https:' || (u.protocol === 'http:' && loopback(u)));
});
const local = endpoint.refine(s => loopback(new URL(s)));
const config = z.strictObject({
    image: z.discriminatedUnion('kind', [
        z.strictObject({ kind: z.literal('bridge'), url: endpoint, token: z.string().optional() }),
        z.strictObject({ kind: z.literal('comfy'), url: local, workflow: z.record(z.string(),z.unknown()) }),
    ]).optional(),
    voice: local.optional(),
    routes: z.array(z.strictObject({ story: z.uuid(), owner: z.uuid(), seat: z.uuid().nullable(), url: endpoint, token: z.string().min(1) })).optional(),
});
const result = z.object({ png: z.string().optional(), remote: z.string().min(1).max(200).optional(), failed: z.boolean().optional() });

export function configured(file: string | undefined, request: typeof fetch = fetch, localOnly: () => boolean = () => false): Integrations {
    if (!file) return {};
    const parsed = config.safeParse(JSON.parse(readFileSync(file,'utf8')));
    if (!parsed.success) throw new Error('Invalid optional integration settings');
    const cfg = parsed.data, services: Integrations = {};
    const call = async (url: string, signal: AbortSignal, body?: object, token?: string, binary = false, relay = false) => {
        // Operator-configured image and speech adapters are AI too. Messaging relays have independent opt-in.
        if (!relay && localOnly()) {
            if (!directInference()) throw new Error('Local AI requires direct connections.');
            const target = new URL(url), local = privateModelUrl(target.origin);
            if (!local) throw new Error('Local AI only. Check the integration address.');
            target.hostname = new URL(local).hostname;
            url = target.href;
        }
        const r = await request(url,{ signal, redirect: 'error', method: body ? 'POST' : 'GET',
            headers: { 'content-type': 'application/json', ...(token ? { authorization: 'Bearer ' + token } : {}) },
            ...(body ? { body: JSON.stringify(body) } : {}) });
        if (!r.ok || !r.body) throw new Error('Service unavailable');
        const reader = r.body.getReader(), chunks: Uint8Array[] = [];
        let total = 0;
        for (;;) {
            const next = await reader.read();
            if (next.done) break;
            if ((total += next.value.length) > 6000000) { await reader.cancel(); throw new Error('Too large'); }
            chunks.push(next.value);
        }
        const b = Buffer.concat(chunks);
        return binary ? b.toString('base64') : JSON.parse(b.toString('utf8'));
    };
    const img = cfg.image;
    if (img) {
        const root = img.url.replace(/\/$/,'');
        const identity = digest(img.kind + root);
        if (img.kind === 'bridge') services.image = {
            name: 'Image bridge', identity,
            start: async (id,prompt,seed,signal) => result.parse(await call(root,signal,{ action: 'start', id, prompt, seed },img.token)),
            check: async (id,remote,signal) => result.parse(await call(root,signal,{ action: 'check', id, remote },img.token)),
            cancel: async (id,remote,signal) => { await call(root,signal,{ action: 'cancel', id, remote },img.token); },
        };
        else services.image = {
            name: 'Local ComfyUI', identity,
            start: async (id,prompt,seed,signal) => {
                const graph = JSON.parse(JSON.stringify(img.workflow),(_,v) => v === '$PROMPT' ? prompt : v === '$SEED' ? seed : v);
                const data = await call(root + '/prompt',signal,{ prompt: graph, client_id: id });
                return { remote: z.uuid().parse(data.prompt_id) };
            },
            check: async (_,remote,signal) => {
                if (!remote || !z.uuid().safeParse(remote).success) return {};
                const history = (await call(root + '/history/' + remote,signal))[remote];
                if (history?.status?.status_str === 'error') return { failed: true };
                for (const out of Object.values(history?.outputs ?? {}) as Array<{ images?: unknown[] }>) {
                    const image = out.images?.[0];
                    if (!image) continue;
                    const safe = z.string().regex(/^[A-Za-z0-9 _.-]*$/).refine(x => !x.includes('..'));
                    const q = z.object({ filename: safe, subfolder: safe, type: z.literal('output') }).parse(image);
                    return { png: await call(root + '/view?' + new URLSearchParams(q),signal,undefined,undefined,true) };
                }
                return { remote };
            },
            cancel: async (_,remote,signal) => { await call(root + '/queue',signal,{ delete: [remote] }); },
        };
    }
    if (cfg.voice) services.voice = async (input,signal) => {
        const data = await call(cfg.voice!,signal,input);
        return input.kind === 'listen' ? { text: z.string().max(4000).parse(data.text) } : { wav: pcm(data.wav) };
    };
    services.routes = cfg.routes?.map(r => ({
        story: r.story, owner: r.owner, seat: r.seat, identity: digest(r.url),
        async send(message,signal) {
            const answer = await call(r.url,signal,{ action: 'deliver', ...message },r.token,false,true);
            if (answer.accepted !== message.id) throw new Error('Missing receipt');
        },
        async check(id,signal) { return (await call(r.url,signal,{ action: 'check', id },r.token,false,true)).accepted === id; },
    })) ?? [];
    return services;
}
