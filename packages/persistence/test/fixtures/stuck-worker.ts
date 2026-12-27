// A child process for the worker-kill test: claims a job at a fixed time with a 30-second lease, says so, and hangs.
import { openStore } from '@cn2/persistence';

const [file] = process.argv.slice(2) as [string];
const store = openStore(file);
const lease = store.jobs.claim('stuck', new Date('2026-06-01T09:00:00.000Z'), 30_000, ['turn-note']);
if (!lease) { console.error('nothing to claim'); process.exit(1); }
process.stdout.write('claimed\n');
setInterval(() => {}, 1000);
