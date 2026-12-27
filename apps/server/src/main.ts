// Server entry point. Startup order (docs/DEPLOYMENT.md): verify configuration and storage, migrate once, check the
// schema, then listen. Shutdown: stop accepting requests, then close storage.
//   CN2_DATA_DIR=/abs/path node apps/server/src/main.ts
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { openStore } from '@cn2/persistence';
import { mockProvider } from '@cn2/intelligence';
import { loadConfig } from './config.ts';
import { buildApp } from './app.ts';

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
try {
    store.migrate(new Date());
} catch (e) {
    console.error(e instanceof Error ? e.message : String(e));
    store.close();
    process.exit(3);
}

const app = buildApp({
    build: BUILD, storage: store, logLevel: config.logLevel, trustProxy: config.trustProxy, publicOrigin: config.publicOrigin, sessionDays: config.sessionDays,
    ports: { accounts: store.accounts, sessions: store.sessions, stories: store.stories, turns: store.turns, ids: { next: randomUUID }, clock: { now: () => new Date() } },
    providers: config.mockProvider ? [mockProvider({ tokenMs: config.mockTokenMs })] : [],
    webRoot: config.webRoot ?? join(import.meta.dirname, '..', '..', 'web', 'dist'),
});
let stopping = false;
async function stop(signal: string) {
    if (stopping) return;
    stopping = true;
    app.log.info({ signal }, 'stopping');
    await app.close();
    store.close();
    process.exit(0);
}
for (const s of ['SIGINT', 'SIGTERM'] as const) process.on(s, () => void stop(s));
process.stdin.on('data', d => { if (String(d).trim() === 'stop') void stop('stdin'); }); // a graceful stop where signals cannot be sent (Windows tests)
process.stdin.on('error', () => {});

const address = await app.listen({ host: config.host, port: config.port });
app.log.info({ address, schema: store.version(), build: BUILD }, 'ready');
