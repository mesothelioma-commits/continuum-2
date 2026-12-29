// Owner administration from the command line (P03.3). Accounts are created by the owner; there is no public sign-up.
// The first account runs the installation (AI connections and spending limits); others are made administrators here.
//   CN2_DATA_DIR=/abs/path node apps/server/src/admin.ts create-account <name>     (password on the first line of stdin)
//   CN2_DATA_DIR=/abs/path node apps/server/src/admin.ts set-password <name>       (password on stdin; ends its sessions)
//   CN2_DATA_DIR=/abs/path node apps/server/src/admin.ts make-admin <name>         (or remove-admin)
// The app does the same under Administration (P10.4-1); this is the way back in when nobody can.
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { AccountName } from '@cn2/contracts';
import { openStore } from '@cn2/persistence';
import { hashPassword } from './auth.ts';

const [command, rawName] = process.argv.slice(2);
const dataDir = process.env['CN2_DATA_DIR'];
if (!['create-account', 'set-password', 'make-admin', 'remove-admin'].includes(command ?? '') || !rawName || !dataDir) {
    console.error('usage: CN2_DATA_DIR=/abs/path node apps/server/src/admin.ts create-account|set-password|make-admin|remove-admin <name>   (create-account, set-password: password on stdin)');
    process.exit(2);
}
const name = AccountName.safeParse(rawName);
if (!name.success) { console.error(`name: ${name.error.issues[0]?.message}`); process.exit(2); }
if (command === 'make-admin' || command === 'remove-admin') {
    const store = openStore(join(dataDir, 'continuum.sqlite'));
    store.migrate(new Date());
    const a = store.accounts.byName(name.data);
    if (a) store.admins.set(a.id, command === 'make-admin');
    store.close();
    if (!a) { console.error(`no account is named ${name.data}`); process.exit(1); }
    console.log(`${name.data} is ${command === 'make-admin' ? 'now' : 'no longer'} an administrator`);
    process.exit(0);
}
let input = '';
for await (const chunk of process.stdin) input += String(chunk);
const password = input.split(/\r?\n/)[0] ?? '';
if (password.length < 10) { console.error('password: at least 10 characters'); process.exit(2); }

mkdirSync(dataDir, { recursive: true });
const store = openStore(join(dataDir, 'continuum.sqlite'));
store.migrate(new Date());
const known = store.accounts.byName(name.data);
if (command === 'set-password') {
    if (known) store.accounts.change(known.id, { passwordHash: await hashPassword(password) });
    store.close();
    console.log(known ? `${name.data} has a new password` : `no account is named ${name.data}`);
    process.exit(known ? 0 : 1);
}
if (known) { console.error(`an account named ${name.data} already exists`); store.close(); process.exit(1); }
const id = randomUUID();
store.accounts.create({ id, name: name.data, passwordHash: await hashPassword(password), authEpoch: 1, disabled: false, createdAt: new Date().toISOString() });
store.close();
console.log(`created account ${name.data} (${id})`);
