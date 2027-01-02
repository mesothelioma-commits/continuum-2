import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { generateRuntime, preflight } from '../ai-runtime.ts';

function sample(t:TestContext) {
    const folder = mkdtempSync(join(tmpdir(),'cn2-runtime-'));
    t.after(()=>rmSync(folder,{recursive:true,force:true}));
    const weights = join(folder,'sample.gguf');
    const file = join(folder,'input.private.json'),out = join(folder,'output.private.json');
    // A synthetic header only. The tool never interprets tensor data or launches the image.
    const bytes = Buffer.alloc(131072);
    bytes.write('GGUF'); bytes.writeUInt32LE(3,4);
    writeFileSync(weights,bytes);
    const config = {
        name:'sample',image:'example.invalid/runtime@sha256:'+'1'.repeat(64),
        weights,sha256:createHash('sha256').update(bytes).digest('hex'),address:'172.20.60.2',
        threads:4,slots:2,contextTokens:8192,ramMiB:4096,
    };
    const save = (patch:object={})=>writeFileSync(file,JSON.stringify({...config,...patch}));
    save();
    return {file,out,config,save};
}

test('offline runtime emits a pinned CPU-only private profile and refuses overwriting it',async t=>{
    const {file,out,config} = sample(t);
    await generateRuntime(file,out);
    const spec = await preflight(file);
    assert.deepEqual(JSON.parse(readFileSync(out,'utf8')),spec);
    const sidecar = spec.services.inference;
    assert.equal(sidecar.image,config.image);
    assert.equal(sidecar.pull_policy,'never');
    assert.equal(sidecar.deploy,undefined);
    assert.equal(sidecar.command[sidecar.command.indexOf('--ctx-size')+1],'16384');
    assert.equal(sidecar.command[sidecar.command.indexOf('--n-gpu-layers')+1],'0');
    assert.equal(sidecar.volumes.length,1);
    assert.equal(sidecar.volumes[0]?.read_only,true);
    assert.ok(!('ports' in sidecar));
    assert.equal(spec.networks.private.internal,true);
    assert.equal(spec.networks.private.ipam.config[0]?.subnet,'172.20.60.0/24');
    await assert.rejects(generateRuntime(file,out),{code:'EEXIST'});
});

test('GPU profile requests only the selected device. Invalid input never produces a deployment.',async t=>{
    const {file,save,config} = sample(t);
    save({gpu:{deviceId:'1',layers:16}});
    const service = (await preflight(file)).services.inference;
    assert.deepEqual(service.deploy?.resources.reservations.devices[0]?.device_ids,['1']);
    assert.equal(service.command[service.command.indexOf('--n-gpu-layers')+1],'16');
    for (const patch of [
        {image:'example.invalid/runtime:latest'},{sha256:'0'.repeat(64)},{address:'198.51.100.2'},
        {address:'10.0.0.255'},{slots:0},{gpu:{deviceId:'all',layers:3}},{ports:[8080]},
        {weights:'relative.gguf'},{name:'sample$override'},{extraArgs:['--host']},
    ]) {
        save(patch);
        await assert.rejects(preflight(file));
    }
    save();
    writeFileSync(config.weights,Buffer.alloc(64));
    await assert.rejects(preflight(file),/GGUF/);
});
