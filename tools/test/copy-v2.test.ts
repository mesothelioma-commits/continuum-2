import test from 'node:test';
import assert from 'node:assert/strict';
import { runCopy } from '../copy-v2.mjs';
import { isolated } from '../p03/compose-check.mjs';

test('Compose smoke tests reject the playtest port and shared storage before starting', () => {
    const cfg = () => ({
        name:'test', networks:{default:{name:'test_default'}}, volumes:{'cn2-data':{name:'test_cn2-data'}},
        services:{server:{image:'continuum2:dev',build:{args:{}}, environment:{CN2_MOCK_PROVIDER:'true'},
            ports:[{host_ip:'127.0.0.1', target:5280, published:'5280'}],
            volumes:[{type:'volume',source:'cn2-data',target:'/data'}]}},
    });
    for (const port of [0,5280,65536,NaN]) assert.throws(() => isolated(cfg(),'test',port));
    const shared = cfg();
    shared.volumes['cn2-data'].name = 'continuum2-dev_cn2-data';
    assert.throws(() => isolated(shared,'test',15280));
    const checked = isolated(cfg(),'test',15280).services.server;
    assert.equal(checked.image,'test:test');
    assert.equal(checked.ports[0].published,'15280');
});

function fixture(fail = '', destination = '/data') {
    const created: string[] = [], removed: string[] = [], runs: string[][] = [];
    const docker = (args: string[]) => {
        if (args[0] === 'inspect') {
            const field = args[4]!;
            if (field.includes('Config.Env')) return 'yes';
            if (field.includes('Mounts')) return JSON.stringify([{Destination:destination,Type:'volume',Name:'synthetic'}]);
            if (field.includes('WorkingDir')) return '/app';
            if (field.includes('Running')) return 'id true';
            return field === '{{.Image}}' ? 'sha256:synthetic' : 'id';
        }
        if (args[0] === 'volume') {
            (args[1] === 'create' ? created : removed).push(args[2]!);
            return args[2]!;
        }
        runs.push(args);
        if (fail === 'backup' || (fail === 'script' && args.includes('-i'))) throw new Error('simulated failure');
        if (fail === 'mismatch' && runs.length === 2) return '{"events":2}';
        return '{"events":1}';
    };
    return {created,removed,runs,run:() => runCopy(docker,'container','check','',[],'pipe')};
}

test('2.0 diagnostic has no source or backup mount and the source is read-only for both checks', () => {
    const f = fixture();
    assert.deepEqual(f.run(),{events:1});
    assert.equal(f.runs.length,4);
    for (const r of f.runs) assert.ok(r.includes('--network=none') && r.includes('--read-only'));
    for (const r of [f.runs[0]!,f.runs[3]!]) assert.ok(r.includes('type=volume,src=synthetic,volume-nocopy,dst=/source,readonly'));
    const diagnostic = f.runs[2]!;
    assert.equal(diagnostic.filter(x => x === '--mount').length,1);
    assert.ok(diagnostic.includes('type=volume,src='+f.created[1]+',dst=/data'));
    assert.deepEqual(f.removed,[f.created[1]]);
});

test('2.0 copy refuses incompatible mounts and failed snapshots before diagnostic execution', () => {
    const wrong = fixture('','/other');
    assert.throws(wrong.run,/data mount/);
    assert.equal(wrong.created.length,0);
    const failed = fixture('backup');
    assert.throws(failed.run,/simulated/);
    assert.deepEqual(failed.removed,failed.created);
    const mismatch = fixture('mismatch');
    assert.throws(mismatch.run,/count mismatch/);
    assert.equal(mismatch.runs.length,2);
    assert.deepEqual(mismatch.removed,[mismatch.created[1]]);
});

test('2.0 failed diagnostic rechecks source and removes only the work volume', () => {
    const f = fixture('script');
    assert.throws(f.run,/simulated/);
    assert.equal(f.runs.length,4);
    assert.deepEqual(f.removed,[f.created[1]]);
});
