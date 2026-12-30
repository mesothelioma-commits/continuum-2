// Run through real_copy_run.sh --v2 CONTAINER LABEL SCRIPT [ARGS...].
// Docker volumes stay on the selected daemon. Only the owner-supplied diagnostic output comes back.
import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { closeSync, mkdirSync, openSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export function dockerClient(host) {
    return (args, input, output = 'pipe') => {
        const r = spawnSync('docker', [...host, ...args], {
            input, encoding: 'utf8', stdio: ['pipe', output, output === 'pipe' ? 'pipe' : output],
            maxBuffer: 16 * 1024 * 1024,
        });
        if (r.status !== 0) throw new Error(`Docker ${args[0]} failed (exit ${r.status ?? 'unknown'})`);
        return r.stdout?.trim() ?? '';
    };
}

// Executed in the running installation's exact image. Only the snapshot helper sees /source.
async function snapshot(mode) {
    const { DatabaseSync, backup } = await import('node:sqlite');
    const { createHash } = await import('node:crypto');
    const { createReadStream, copyFileSync, constants, statSync } = await import('node:fs');
    const src = '/source/continuum.sqlite', dst = '/data/continuum.sqlite';
    const digest = async file => {
        const h = createHash('sha256');
        for await (const chunk of createReadStream(file)) h.update(chunk);
        return h.digest('hex');
    };
    const counts = db => db.prepare(`SELECT
        (SELECT count(*) FROM stories) AS stories, (SELECT count(*) FROM branches) AS branches,
        (SELECT count(*) FROM events) AS events, (SELECT count(*) FROM occurrences) AS occurrences,
        (SELECT count(*) FROM revisions) AS revisions, (SELECT max(id) FROM schema_migrations) AS migration`).get();
    const db = new DatabaseSync(src, { readOnly: true });
    try {
        const before = counts(db);
        if (mode === 'check') return before;
        if (mode === 'backup') {
            await backup(db, dst);
            const out = new DatabaseSync(dst);
            try {
                out.exec('PRAGMA journal_mode=DELETE');
                if (out.prepare('PRAGMA integrity_check').get().integrity_check !== 'ok' ||
                    out.prepare('PRAGMA foreign_key_check').get() ||
                    JSON.stringify(counts(out)) !== JSON.stringify(before) ||
                    JSON.stringify(counts(db)) !== JSON.stringify(before)) throw new Error('Snapshot validation failed');
            } finally { out.close(); }
        } else {
            copyFileSync(src, dst, constants.COPYFILE_EXCL);
            if (await digest(src) !== await digest(dst)) throw new Error('Copy differs');
        }
        const a = statSync(src), b = statSync(dst);
        if (a.dev === b.dev && a.ino === b.ino) throw new Error('Shared file');
        return before;
    } finally { db.close(); }
}

export function runCopy(docker, container, label, script, args, output) {
    if (!/^[a-zA-Z0-9][a-zA-Z0-9_.-]*$/.test(container) || !/^[a-z0-9-]{1,48}$/.test(label))
        throw new Error('Expected a container name, lowercase label and diagnostic script');
    const id = docker(['inspect', '--type', 'container', '--format', '{{.Id}}', container]);
    const inspect = field => docker(['inspect', '--type', 'container', '--format', field, id]);
    const image = inspect('{{.Image}}');
    const running = () => inspect('{{.Id}} {{.State.Running}}') === id + ' true';
    if (!running() || inspect('{{.Config.WorkingDir}}') !== '/app' ||
        inspect('{{range .Config.Env}}{{if eq . "CN2_DATA_DIR=/data"}}yes{{end}}{{end}}') !== 'yes')
        throw new Error('Expected a running Continuum 2.0 image with /app and /data');
    const source = JSON.parse(inspect('{{json .Mounts}}')).filter(m => m.Destination === '/data');
    if (source.length !== 1 || !['volume','bind'].includes(source[0].Type)) throw new Error('Expected a single data mount');
    const mount = source[0], origin = mount.Type === 'volume' ? mount.Name : mount.Source;
    if (!origin || /[,\r\n]/.test(origin)) throw new Error('Unsupported data mount');
    const run = ['run', '--rm', '--pull=never', '--network=none', '--read-only', '--cap-drop=ALL',
        '--security-opt=no-new-privileges', '--entrypoint=node'];
    const volumes = [];
    const volume = kind => {
        const name = 'cn2-' + kind + '-' + label + '-' + randomUUID();
        docker(['volume', 'create', name]);
        volumes.push(name);
        return 'type=volume,src=' + name + ',dst=/data';
    };
    const helper = (mode, src, dest) => docker([...run, '--mount', src + ',dst=/source,readonly',
        ...(dest ? ['--mount', dest] : ['--tmpfs', '/data']), image, '--no-warnings', '--input-type=module',
        '-e', `console.log(JSON.stringify(await (${snapshot})('${mode}')))`]);
    const original = 'type=' + mount.Type + ',src=' + origin + (mount.Type === 'volume' ? ',volume-nocopy' : '');
    let retained;
    try {
        const before = helper('backup', original, volume('backup'));
        retained = volumes[0];
        console.log('Checked backup retained in server volume', retained);
        const work = volume('work');
        if (helper('copy', 'type=volume,src=' + volumes[0] + ',volume-nocopy', work) !== before)
            throw new Error('Copy count mismatch');
        // Use a private tmpfs for the supplied file. The only persistent mount is the disposable copy.
        const install = "const fs=require('node:fs');fs.symlinkSync('/data','/r/work');fs.writeFileSync('/r/test.mjs',fs.readFileSync(0))";
        try {
            docker([...run, '-i', '--mount', work, '--tmpfs', '/r:mode=1777', image, '--no-warnings', '-e',
                install + ";const r=require('node:child_process').spawnSync(process.execPath,['--no-warnings','/r/test.mjs','/app',...process.argv.slice(1)],{stdio:'inherit'});process.exitCode=r.status??1",
                '--', ...args], script, output);
        } finally {
            if (!running() || helper('check', original) !== before) throw new Error('Source changed or stopped during diagnostic');
        }
        return JSON.parse(before);
    } finally {
        for (const name of volumes.reverse()) {
            if (name === retained) continue;
            docker(['volume','rm',name]);
        }
    }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
    const [container, label, file, ...args] = process.argv.slice(2);
    const host = process.env.CN_HOST;
    if (!host || !/^[A-Za-z0-9][A-Za-z0-9_.@-]*$/.test(host) || !/^[a-z0-9-]{1,48}$/.test(label ?? '') || !file)
        throw new Error('Usage: CN_HOST=alias bash tools/real_copy_run.sh --v2 CONTAINER LABEL SCRIPT [ARGS...]');
    const script = readFileSync(file);
    const dir = fileURLToPath(new URL('../scratch/', import.meta.url));
    mkdirSync(dir, { recursive: true, mode: 0o700 });
    const out = openSync(dir + 'real-copy-' + label + '.out', 'wx', 0o600);
    try {
        runCopy(dockerClient(['--host', 'ssh://' + host]), container, label, script, args, out);
        console.log('Copy test passed. Source counts unchanged and container still running.');
    } finally { closeSync(out); }
}
