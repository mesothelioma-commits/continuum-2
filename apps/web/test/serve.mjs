// Starts a throwaway installation for the browser tests: a new data folder, accounts made with the admin tool,
// then the real server with the mock provider slowed so tests can act mid-reply. Used by playwright.config.ts.
import { spawn, spawnSync } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const ROOT = join(import.meta.dirname, '..', '..', '..');
const port = process.argv[2] ?? '5290';
const dataDir = mkdtempSync(join(tmpdir(), 'cn2-e2e-'));
const env = { PATH: process.env.PATH ?? process.env.Path, SystemRoot: process.env.SystemRoot, TEMP: process.env.TEMP, TMP: process.env.TMP, CN2_DATA_DIR: dataDir };
// What is chosen in the app follows the account, so a test that chooses has an account of its own.
// The separate administration suite creates Quinn through the UI.
const names = process.argv[3] === 'admin' ? ['Alex', 'Blair', 'Casey'] : ['Alex', 'Blair', 'Casey', 'Dale', 'Emery', 'Frankie', 'Gray', 'Harper', 'Indigo', 'Jules', 'Kai', 'Lane', 'Marlo', 'Noel', 'Oakley', 'Pax', 'Quinn', 'Reese', 'Sage', 'Tatum', 'Vale', 'Linden', 'Slate', 'Dune', 'Reed', 'Aspen', 'Rowan', 'Aster', 'Lake', 'Elm', 'Birch', 'Pine', 'Cedar', 'Fir', 'BuilderTester', 'LaunchTester', 'AlternateTester', 'SetupReader', 'ReaderPanel', 'ReaderGap', 'PhoneReader', 'DeskReader', 'InstallReader', 'BrandReader'];
if(process.argv[3]!=='admin')names.push('GuideTester');
for (const name of names) {
    const r = spawnSync(process.execPath, [join(ROOT, 'apps/server/src/admin.ts'), 'create-account', name], { env, input: `${name} long password\n`, encoding: 'utf8' });
    if (r.status !== 0) { console.error(r.stdout, r.stderr); process.exit(1); }
}
const server = spawn(process.execPath, [join(ROOT, 'apps/server/src/main.ts')], {
    env: { ...env, CN2_PORT: port, CN2_MOCK_PROVIDER: 'true', CN2_MOCK_TOKEN_MS: process.env.CN2_MOCK_TOKEN_MS ?? '150', CN2_WEB_ROOT: join(ROOT, 'apps/web/dist'), CN2_LOG_LEVEL: 'warn' },
    stdio: 'inherit',
});
for (const s of ['SIGINT', 'SIGTERM']) process.on(s, () => server.kill());
server.on('exit', code => process.exit(code ?? 0));
