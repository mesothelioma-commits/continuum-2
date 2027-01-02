// Offline operator tool. Verify a local GGUF, then optionally emit a standalone private Compose
// specification. No subprocesses, network access, model loading, Docker socket or app data.
import { createHash } from 'node:crypto';
import { createReadStream, lstatSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { dirname, isAbsolute, relative, resolve, sep } from 'node:path';
import { z } from 'zod';

class Invalid extends Error {}
const root = realpathSync(resolve(import.meta.dirname, '..'));
function outside(path:string) {
    const rel = relative(root,path);
    if (!isAbsolute(rel) && rel !== '..' && !rel.startsWith('..'+sep)) throw new Invalid('Keep all private inputs and outputs outside the project.');
}
function safeFile(path:string) {
    const stat = lstatSync(path);
    if (!stat.isFile()) throw new Invalid('Use regular files. Symlinks and devices are unsupported.');
    const real = realpathSync(path);
    outside(real);
    return {real,stat};
}
const specification = z.strictObject({
    name:z.string().regex(/^[a-z][a-z0-9-]{0,31}$/),
    image:z.string().max(320).regex(/^[a-z0-9]+(?:[.-][a-z0-9]+)*(?::[0-9]{1,5})?(?:\/[a-z0-9]+(?:[._-][a-z0-9]+)*)+@sha256:[a-f0-9]{64}$/),
    weights:z.string().max(4096).regex(/\.gguf$/i),
    sha256:z.string().regex(/^[a-f0-9]{64}$/),
    address:z.ipv4(),
    threads:z.number().int().min(1).max(4096),
    slots:z.number().int().min(1).max(128),
    contextTokens:z.number().int().min(1000).max(10_000_000),
    ramMiB:z.number().int().min(256).max(16_777_216),
    gpu:z.strictObject({deviceId:z.string().regex(/^(?:0|[1-9][0-9]{0,2})$/),layers:z.number().int().min(1).max(4096)}).optional(),
});

export async function preflight(config:string) {
    const input = safeFile(config);
    if (input.stat.size > 16384) throw new Invalid('The runtime specification exceeds 16 KiB.');
    const parsed = specification.safeParse(JSON.parse(readFileSync(input.real,'utf8')));
    if (!parsed.success) throw new Invalid('Check the runtime fields, pinned image digest and model checksum.');
    const x = parsed.data;
    const [a,b,c,d] = x.address.split('.').map(Number);
    if (!(a===10 || (a===172 && b!>=16 && b!<=31) || (a===192 && b===168)) || d!<2 || d!>254)
        throw new Invalid('Choose an unused private IPv4 address ending in 2 through 254.');
    if (!isAbsolute(x.weights)) throw new Invalid('Use an absolute path for the weights.');
    const file = safeFile(x.weights);
    if (/[$\x00-\x1f]/.test(file.real)) throw new Invalid('Use a model path without control or interpolation characters.');
    if (file.stat.size<24) throw new Invalid('Missing GGUF header.');
    const digest = createHash('sha256');
    let size = 0;
    for await (const data of createReadStream(file.real)) {
        if (size===0 && (data.readUInt32LE(0)!==0x46554747 || ![2,3].includes(data.readUInt32LE(4))))
            throw new Invalid('Expected GGUF version 2 or 3.');
        size+=data.length;
        digest.update(data);
    }
    const after = lstatSync(file.real);
    if (size!==file.stat.size || after.ino!==file.stat.ino || after.mtimeMs!==file.stat.mtimeMs || digest.digest('hex')!==x.sha256)
        throw new Invalid('The model changed or its checksum did not match.');
    const name = 'cn2-model-'+x.name;
    return {
        name,
        services:{
            inference:{
                profiles:['inference'],image:x.image,pull_policy:'never',
                entrypoint:['/app/llama-server'],
                command:[
                    '--model','/model.gguf','--alias',x.name,'--host','0.0.0.0','--port','8080',
                    '--ctx-size',String(x.contextTokens*x.slots),'--parallel',String(x.slots),
                    '--threads',String(x.threads),'--n-gpu-layers',String(x.gpu?.layers ?? 0),
                    '--no-webui','--no-context-shift','--no-cache-prompt','--cache-ram','0',
                ],
                user:'65534:65534',read_only:true,cap_drop:['ALL'],security_opt:['no-new-privileges:true'],
                tmpfs:['/tmp:rw,nosuid,nodev,noexec,size=128m'],pids_limit:Math.max(256,x.threads*4),
                mem_limit:x.ramMiB+'m',cpus:x.threads,stop_grace_period:'60s',
                ...(x.gpu ? {deploy:{resources:{reservations:{devices:[
                    {driver:'nvidia',device_ids:[x.gpu.deviceId],capabilities:['gpu']},
                ]}}}} : {}),
                healthcheck:{
                    test:['CMD','curl','--silent','--fail','--max-time','2','http://127.0.0.1:8080/health'],
                    interval:'15s',timeout:'3s',start_period:'3m',retries:3,
                },
                volumes:[{type:'bind',source:file.real,target:'/model.gguf',read_only:true,bind:{create_host_path:false}}],
                networks:{private:{ipv4_address:x.address}},dns:['127.0.0.1'],
            },
        },
        networks:{private:{
            name,driver:'bridge',internal:true,enable_ipv6:false,
            driver_opts:{'com.docker.network.bridge.gateway_mode_ipv4':'isolated'},
            ipam:{config:[{subnet:[a,b,c,'0/24'].join('.')}]},
        }},
    };
}

export async function generateRuntime(config:string, output?:string) {
    if (!config || !config.endsWith('.private.json') || (output!==undefined && !output.endsWith('.private.json')))
        throw new Invalid('Use a .private.json suffix for both files.');
    const compose = await preflight(config);
    if (output) {
        outside(realpathSync(dirname(output)));
        writeFileSync(output, JSON.stringify(compose,null,2)+'\n',{flag:'wx',mode:0o600});
    }
}

if (import.meta.main) {
    try {
        const [config,output,...other] = process.argv.slice(2);
        if (!config || other.length) throw new Invalid('Run node tools/ai-runtime.ts runtime.private.json [compose.private.json]');
        await generateRuntime(config,output);
        console.log(output ? 'Model verified. Private Compose file created. Nothing started.' : 'Model verified. No output written.');
    } catch (error) {
        console.error(error instanceof Invalid ? error.message : 'Preflight failed. Check the input JSON, paths, permissions and that the output is new.');
        process.exitCode=1;
    }
}
