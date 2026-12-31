// Run in the service container. One JSON request on stdin. Never accepts a network host.
import { createConnection } from 'node:net';
import { lstatSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
const dirs = readdirSync(tmpdir()).filter(name => {
    if (!/^cn2-owner-[a-zA-Z0-9]{6}$/.test(name)) return false;
    const st = lstatSync(join(tmpdir(),name));
    return st.isDirectory() && (st.mode & 0o077) === 0 && st.uid === process.getuid?.();
});
if (dirs.length !== 1) throw Error('Expected one private owner tool directory');
let input = '';
for await (const c of process.stdin) input += c;
const client = createConnection(join(tmpdir(),dirs[0]!,'control.sock'));
client.setTimeout(10000, () => client.destroy(Error('Check current state before retrying')));
client.on('connect', () => client.write(input.trim() + '\n'));
client.pipe(process.stdout);
