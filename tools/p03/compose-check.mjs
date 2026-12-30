import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dockerClient, runCopy } from '../copy-v2.mjs';

export function isolated(config, project, port) {
    assert.ok(Number.isInteger(port) && port >= 1024 && port <= 65535 && port !== 5280, 'Choose a separate host port');
    assert.equal(config.name, project);
    assert.deepEqual(Object.keys(config.services), ['server']);
    const server = config.services.server;
    assert.equal(config.volumes['cn2-data'].name, project + '_cn2-data');
    assert.equal(config.networks.default.name, project + '_default');
    assert.deepEqual(server.volumes.map(v => [v.type, v.source, v.target]), [['volume','cn2-data','/data']]);
    assert.equal(server.environment.CN2_MOCK_PROVIDER, 'true');
    assert.equal(server.ports.length, 1);
    assert.equal(server.ports[0].host_ip, '127.0.0.1');
    assert.equal(server.ports[0].target, 5280);
    server.ports[0].published = String(port);
    server.image = project + ':test';
    server.build.args.CN2_BUILD = project;
    server.restart = 'no';
    return config;
}

async function main(port) {
    process.chdir(fileURLToPath(new URL('../../', import.meta.url)));
    const project = 'cn2-check-' + randomUUID();
    const base = 'http://127.0.0.1:' + port;
    const docker = dockerClient([]);
    const endpoint = process.env.DOCKER_HOST || docker(['context','inspect','--format','{{.Endpoints.docker.Host}}']);
    assert.match(endpoint, /^(unix|npipe):/, 'Local Docker only');
    const prefix = ['compose','--project-name',project,'-f'];
    const config = isolated(JSON.parse(docker([...prefix,'compose.yaml','config','--format','json'])), project, port);
    const compose = (...args) => {
        const r = spawnSync('docker', [...prefix,'-',...args], { input: JSON.stringify(config), encoding:'utf8' });
        if (r.status !== 0) throw new Error(`Compose ${args[0]} failed: ${r.stderr.slice(-1200)}`);
        return r.stdout.trim();
    };
    const get = async (path, options = {}) => {
        const r = await fetch(base + path, { redirect: 'error', signal: AbortSignal.timeout(20000), ...options });
        assert.ok(r.ok, path + ' HTTP ' + r.status);
        return r;
    };
    const post = (path, body, headers) => get('/api/v2/' + path, {
        method:'POST', headers:{'content-type':'application/json', ...headers}, body:JSON.stringify(body),
    });
    const inspect = (id, field) => docker(['inspect','--format',field,id]);
    const verify = async () => {
        const id = compose('ps','-q','server');
        assert.match(id, /^[a-f0-9]{64}$/);
        assert.equal(inspect(id,'{{.State.Health.Status}}'),'healthy');
        assert.equal(docker(['port',id,'5280/tcp']), '127.0.0.1:' + port);
        const caps = await (await get('/api/v2/capabilities')).json();
        assert.equal(caps.build, project);
        assert.deepEqual(caps.providers.map(p => p.id), ['mock']);
        assert.equal((await (await get('/health/ready')).json()).status, 'ok');
        return id;
    };
    let built = false;
    try {
        console.log('Checking', project, base);
        compose('build','server');
        built = true;
        compose('up','--no-build','--pull','never','-d','--wait','--wait-timeout','90');
        const id = await verify();
        assert.match(await (await get('/')).text(), /<html/i);
        assert.notEqual(docker(['exec',id,'id','-u']), '0');
        assert.equal(inspect(id,'{{.HostConfig.ReadonlyRootfs}}'), 'true');
        docker(['exec',id,'sh','-c','touch /data/.w && rm /data/.w']);
        console.log('Healthy, isolated loopback port, mock only, web UI, non-root, read-only root and writable data verified');
        const password = randomUUID();
        docker(['exec','-i',id,'node','apps/server/src/admin.ts','create-account','Tester'], password + '\n');
        const login = await post('sessions',{ name:'Tester', password });
        const headers = { cookie:login.headers.get('set-cookie').split(';')[0], 'x-cn2-csrf':(await login.json()).csrf };
        const story = (await (await post('stories',{ title:'Compose check' },headers)).json()).id;
        const path = 'stories/' + story;
        const view = async () => (await get('/api/v2/' + path + '/view', { headers })).json();
        const initial = await view();
        assert.equal(initial.messages.length, 0);
        const text = 'I take the mug.';
        await post(path + '/turns',{commandId:randomUUID(),expectedHead:initial.head,text},headers);
        const events = await get('/api/v2/' + path + '/events?after=0',{headers});
        let stream = '';
        for await (const chunk of events.body) {
            stream += Buffer.from(chunk).toString();
            if (stream.includes('event: committed')) break;
        }
        assert.match(stream, /event: started[\s\S]+event: token[\s\S]+event: committed/);
        const saved = await view();
        assert.notEqual(saved.head, initial.head);
        assert.deepEqual(saved.messages.map(m => m.role), ['player','reply']);
        assert.equal(saved.messages[0].text, text);
        assert.match(saved.messages[1].text, /^Robin sets the mug/);
        console.log('Sign-in, branch head, streamed turn and committed pair verified');

        const test = `
            import { DatabaseSync } from 'node:sqlite';
            import { existsSync } from 'node:fs';
            import { networkInterfaces } from 'node:os';
            import assert from 'node:assert/strict';
            assert.deepEqual(process.argv.slice(2), ['/app','two words','--literal']);
            assert.equal(existsSync('/source'),false);
            assert.ok(Object.keys(networkInterfaces()).every(n => n === 'lo'));
            const db = new DatabaseSync('/r/work/continuum.sqlite');
            assert.equal(db.prepare('SELECT count(*) n FROM occurrences').get().n,2);
            db.exec("UPDATE stories SET title='copy only'");
            db.close();
        `;
        // Track only volumes created by this test. The real workflow retains checked backups.
        const backups = new Set();
        let report;
        const watched = (args, ...rest) => {
            const value = docker(args, ...rest);
            if (args[0] === 'run' && args.includes('-i')) report = value;
            if (args[0] === 'volume' && args[1] === 'create' && args[2].startsWith('cn2-backup-' + project + '-'))
                backups.add(value);
            return value;
        };
        const copy = code => runCopy(watched,id,project,code,['two words','--literal'],'pipe');
        let counts;
        try {
            counts = copy(test);
            assert.equal(counts.stories, 1);
            assert.equal(counts.occurrences, 2);
            assert.throws(() => copy('process.exit(42)'), /exit 42/);
            copy(readFileSync(new URL('../copy-summary.mjs',import.meta.url)));
            assert.deepEqual(JSON.parse(report), {stories:1,branches:1,committedTurns:1,occurrences:2,revisions:2});
            assert.equal(backups.size, 3);
            for (const name of backups) {
                const check = `const db=new (require('node:sqlite').DatabaseSync)('/data/continuum.sqlite',{readOnly:true});
                    if(db.prepare('SELECT title FROM stories').get().title!=='Compose check') process.exit(1)`;
                docker(['run','--rm','--network=none','--read-only','--mount','type=volume,src='+name+',dst=/data,readonly,volume-nocopy',
                    '--entrypoint=node',config.services.server.image,'--no-warnings','-e',check]);
            }
        } finally {
            for (const name of backups) docker(['volume','rm',name]);
        }
        assert.equal(docker(['volume','ls','-q','--filter','name=cn2-.*-' + project]), '');
        console.log('Backup integrity, separate copy, no network, diagnostic failure and cleanup verified', counts);

        compose('stop','server');
        assert.equal(inspect(id,'{{.State.ExitCode}}'),'0');
        const logs = compose('logs','server');
        assert.ok(logs.includes('"msg":"stopping"') && !logs.includes(password));
        compose('up','--no-build','--pull','never','-d','--wait','--wait-timeout','90');
        await verify();
        const restored = await view();
        assert.equal(restored.head,saved.head);
        assert.deepEqual(restored.messages,saved.messages);
        const stories = await (await get('/api/v2/stories',{headers})).text();
        assert.ok(stories.includes('Compose check') && !stories.includes('copy only'));
        console.log('Orderly stop, password omission, session, original title and saved turn after restart verified');
    } finally {
        if (built) {
            compose('down','--volumes','--rmi','all');
            const filter = 'label=com.docker.compose.project=' + project;
            for (const kind of ['container','volume','network']) {
                assert.equal(docker([kind,'ls','-q',...(kind === 'container' ? ['-a'] : []),'--filter',filter]), '');
            }
        }
    }
    console.log('compose check: PASS');
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main(Number(process.argv[2] ?? 15280));
