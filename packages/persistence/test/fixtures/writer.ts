// A child process for the kill test: commits one-minute world commands as fast as it can and prints "ack <commandId>"
// only after each commit has returned. The test kills it with SIGKILL at a random point.
import { worldCommand, headText } from '@cn2/application';
import { openStore, portsOf } from '@cn2/persistence';
import { testContext } from '@cn2/testkit';

const [file, storyId, accountId, round] = process.argv.slice(2) as [string, string, string, string];
const store = openStore(file);
store.migrate(new Date());
const clock = { now: () => new Date() };
const p = portsOf(store, { next: () => crypto.randomUUID() }, clock);
for (let i = 0; ; i++) {
    const commandId = `00000000-0000-4000-8000-${(Number(round) * 1_000_000 + i).toString(16).padStart(12, '0')}`;
    const r = worldCommand(testContext(accountId, clock), p, storyId, { commandId, expectedHead: ((b) => headText(b.head, b.id))(p.history.currentBranch(storyId)), op: 'advance', minutes: 1 }, () => () => {});
    if (r.kind !== 'committed') { console.error(`unexpected ${r.kind}`); process.exit(1); }
    process.stdout.write(`ack ${commandId}\n`);
}
