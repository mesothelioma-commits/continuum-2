// Operator-only installation. No source file or unreached script passes through the browser.
import { readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { openStore, portsOf } from '@cn2/persistence';
import { campaignRequest } from '@cn2/application';
import { AccountName } from '@cn2/contracts';

function install() {
    const [name, path, approve] = process.argv.slice(2);
    const dir = process.env['CN2_DATA_DIR'];
    if (!dir || !name || !path) throw Error('Missing arguments');
    const db = join(dir, 'continuum.sqlite');
    if (!statSync(db).isFile() || statSync(path).size > 16 * 1024 * 1024) throw Error('Invalid file');
    const file = JSON.parse(readFileSync(path, 'utf8'));
    if (file?.payload?.publication !== 'distribution') throw Error('Play editions only');
    const store = openStore(db);
    try {
        const account = store.accounts.byName(AccountName.parse(name));
        if (!account || account.disabled) throw Error('Unavailable account');
        const p = portsOf(store, { next: randomUUID }, { now: () => new Date() });
        const r = campaignRequest({
            accountId: account.id, authEpoch: account.authEpoch, principal: { kind: 'account', id: account.id },
            actorId: null, worldId: null, campaignId: null, branchId: null, baseRevision: null,
            now: new Date(), traceId: randomUUID(), signal: new AbortController().signal,
        }, p, { action: 'install', file, approve });
        if (r.error || !r.campaign) throw Error('Not installed');
        console.log(r.approval ? `${r.summary}\nRepeat with approval argument ${r.approval}` : 'Campaign installed.');
    } finally { store.close(); }
}

try { install(); } catch {
    console.error('Check CN2_DATA_DIR, account, distribution file, version and approval. Usage: node apps/server/src/install-campaign.ts <account> <file> [approval]');
    process.exitCode = 1;
}
