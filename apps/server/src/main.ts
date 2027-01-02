// Server entry point. Startup order (docs/DEPLOYMENT.md): verify configuration and storage, migrate once, check the
// schema, then listen. Shutdown: stop accepting requests, then close storage.
//   CN2_DATA_DIR=/abs/path node apps/server/src/main.ts
import { mkdirSync, statSync, statfsSync } from 'node:fs';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { openStore, portsOf, SCHEMA_VERSION } from '@cn2/persistence';
import { CATALOG, directorHandlers, emptyTrash, handlers, isPractice, settleUnknown, syncWorlds, workOnce } from '@cn2/application';
import { director, gateway, mockProvider, pick } from '@cn2/intelligence';
import { loadConfig } from './config.ts';
import { configured, directInference, type Integrations } from './optional.ts';
import { startOwnerTool } from './owner-tool.ts';
import { buildApp } from './app.ts';
import { createHub } from './hub.ts';
import { fileSecrets } from './secrets.ts';
import { fileBackups } from './backups.ts';

const BUILD = process.env['CN2_BUILD'] ?? 'dev';
delete process.env['CN2_BUILD']; // set by the image, not a setting

const loaded = loadConfig(process.env);
if (!loaded.ok) {
    console.error(`Configuration problems:\n${loaded.problems.map(p => `  - ${p}`).join('\n')}`);
    process.exit(2);
}
const { config } = loaded;

mkdirSync(config.dataDir, { recursive: true });
const store = openStore(join(config.dataDir, 'continuum.sqlite'));
const backups = fileBackups(join(config.dataDir, 'backups'), store.backup);
try {
    const have = store.version();
    if (have > 0 && have < SCHEMA_VERSION) { // a checked copy before upgrading (rollback: restore it)
        const copy = backups.beforeUpgrade(SCHEMA_VERSION,new Date()).name;
        console.error(`backed up schema ${have} to ${copy}`);
    }
    store.migrate(new Date());
    store.expireDrafts(new Date());
} catch (e) {
    console.error(e instanceof Error ? e.message : String(e));
    store.close();
    process.exit(3);
}

const ports = portsOf(store, { next: randomUUID }, { now: () => new Date() });
const scheduled = () => {
    try { backups.tick(ports.clock.now()); }
    catch { console.error('Scheduled backup failed. Check storage. The next check will retry.'); }
};
scheduled();
const backupTimer = setInterval(scheduled, 15 * 60_000);
store.assets.recover();
store.models.recover(); // calls a stopped server left: their cost stays unknown
const secrets = fileSecrets(join(config.dataDir, 'model-keys.json'));

// The Director writes with whatever connections the owner set up; until there is one, a development build may use the mock.
const models = gateway({ store: store.models, secrets, newId: randomUUID, closed: id => isPractice(ports, id), direct:directInference() });
const writer = director({ models, catalog: CATALOG }), hub = createHub();

// The worker runs inside the server for now (one process, one writer): it wakes after each turn and every few seconds.
// Three lines of work, so that reading a reply never waits behind the world's own business, nor a skip ahead behind either.
const workerStop = new AbortController();
const { work, skip, ...reading } = directorHandlers(writer, hub.publish);
const lines = [{ busy: false, handlers: { ...handlers, ...reading } }, { busy: false, handlers: { work: work! } }, { busy: false, handlers: { skip: skip! } }];
async function drain(line: (typeof lines)[number]) {
    if (line.busy || workerStop.signal.aborted) return;
    line.busy = true;
    try { while ((await workOnce(ports, `server-${process.pid}`, { leaseMs: 30_000, signal: workerStop.signal, handlers: line.handlers })) !== 'idle' && !workerStop.signal.aborted); }
    catch (e) { console.error('worker:', e instanceof Error ? e.message : e); }
    finally { line.busy = false; }
}
// Stories that share a world: publish what is new, take what each story's clock has reached (P09.3).
let sharing = false;
async function share() {
    if (sharing || workerStop.signal.aborted) return;
    sharing = true;
    try { if (await syncWorlds(ports, hub.publish, workerStop.signal)) setTimeout(wake, 0); }
    catch (e) { if (!workerStop.signal.aborted) console.error('worlds:', e instanceof Error ? e.message : e); }
    finally { sharing = false; }
}
function wake() {
    if (workerStop.signal.aborted) return;
    try { settleUnknown(ports); } catch (e) { console.error('worker:', e instanceof Error ? e.message : e); }
    for (const line of lines) void drain(line);
    void share();
}
const tick = setInterval(wake, 5_000);
// What has been in the trash for as long as its owner chose (nobody has to choose; then nothing goes by itself).
const sweep = (expire = true) => {
    if (workerStop.signal.aborted) return;
    if (expire) try { store.expireDrafts(new Date()); } catch { console.error('Draft expiration failed. Retrying next hour.'); }
    try { emptyTrash(ports); } catch (e) { console.error('trash:', e instanceof Error ? e.message : e); }
};
sweep(false);
const sweeps = setInterval(sweep, 3_600_000);

let integrations: Integrations = {};
try { integrations = configured(config.integrations, fetch, () => store.models.routing().mode === 'local'); }
catch { console.error('Optional integrations disabled. Check the settings file.'); }
const app = buildApp({
    integrations,
    chatSecrets:fileSecrets(join(config.dataDir,'party-channels.json')),
    partyModels: models,
    build: BUILD, storage: store, logLevel: config.logLevel, trustProxy: config.trustProxy, publicOrigin: config.publicOrigin, sessionDays: config.sessionDays,
    disk: () => { try { const f = statfsSync(config.dataDir); return { bytes: statSync(join(config.dataDir, 'continuum.sqlite')).size, free: f.bavail * f.bsize }; } catch { return { bytes: null, free: null }; } },
    ports, secrets, hub, backups,
    director: { writer, kind: () => pick(store.models, 'narrate', directInference())?.connection.kind ?? null },
    onCommitted: wake,
    providers: config.mockProvider ? [mockProvider({ tokenMs: config.mockTokenMs })] : [],
    webRoot: config.webRoot ?? join(import.meta.dirname, '..', '..', 'web', 'dist'),
});
const localOwner = config.localOwner;
const stopOwner = localOwner ? await startOwnerTool(ports, hub.publish, localOwner, wake, secrets) : undefined;
let stopping = false;
async function stop(signal: string) {
    if (stopping) return;
    stopping = true;
    app.log.info({ signal }, 'stopping');
    workerStop.abort();
    clearInterval(tick); clearInterval(sweeps); clearInterval(backupTimer);
    stopOwner?.();
    await app.close();
    store.close();
    process.exit(0);
}
for (const s of ['SIGINT', 'SIGTERM'] as const) process.on(s, () => void stop(s));
process.stdin.on('data', d => { if (String(d).trim() === 'stop') void stop('stdin'); }); // a graceful stop where signals cannot be sent (Windows tests)
process.stdin.on('error', () => {});

const address = await app.listen({ host: config.host, port: config.port });
app.log.info({ address, schema: store.version(), build: BUILD }, 'ready');
