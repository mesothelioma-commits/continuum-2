// P02.1 spike: one client process. A writer sends turns like a browser tab: read the head, commit against it, and on
// a stale answer read the head again and resend the same command. Each acknowledged commit is printed at once
// ("ACK <command>"), so a crash test can check that every acknowledged turn survived. A reader reads the page's
// projection in a loop until the stop file appears. The last line is a JSON summary.
import { existsSync } from 'node:fs';
import { open } from './stores.ts';

const a = JSON.parse(process.argv[2]) as { kind: string; spec: string; role: 'writer' | 'reader'; branches: string[]; count: number; prefix: string; stop?: string; go?: string; ack?: boolean };
const store = await open(a.kind, a.spec);
// A start barrier: every client is connected before any of them writes, so the clients really overlap.
process.stdout.write('READY\n');
while (a.go && !existsSync(a.go)) await new Promise(r => setTimeout(r, 2));
const lat: number[] = [], waits: number[] = [], heads: number[] = [], loops: number[] = [];
let stale = 0, dup = 0, errors = 0;
const errorKinds: Record<string, number> = {};
const t0 = performance.now();

if (a.role === 'writer') {
    for (let i = 0; i < a.count; i++) {
        const branch = a.branches[i % a.branches.length], cmd = `${a.prefix}-${i}`;
        const l0 = performance.now();
        for (let tries = 0; ; tries++) {
            try {
                const h0 = performance.now();
                const head = await store.head(branch);
                heads.push(performance.now() - h0);
                const o = await store.commit(branch, cmd, head);
                if (o.result === 'stale') { stale++; continue; }
                if (o.result === 'duplicate') dup++;
                lat.push(o.totalMs); waits.push(o.lockWaitMs);
                if (a.ack) process.stdout.write(`ACK ${cmd}\n`); // crash tests only: a pipe write per commit can stall the client
                loops.push(performance.now() - l0);
                break;
            } catch (e) {
                errors++;
                const k = String((e as { code?: string }).code ?? (e as Error).message).slice(0, 60);
                errorKinds[k] = (errorKinds[k] ?? 0) + 1;
                if (tries > 20) throw e;
            }
        }
    }
} else {
    while (!existsSync(a.stop!)) {
        const s = performance.now();
        await store.read(a.branches[0]);
        lat.push(performance.now() - s);
    }
}
await store.close();
process.stdout.write(JSON.stringify({ role: a.role, ms: performance.now() - t0, lat, waits, heads, loops, stale, dup, errors, errorKinds }) + '\n');
