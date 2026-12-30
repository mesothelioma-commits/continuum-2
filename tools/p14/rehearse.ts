// Run with the clean, dependency-installed P13 checkout as the only argument.
// The two applications operate only on new installation copies under a private temp directory.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { canonical, importStory, stateAt, viewStory } from '@cn2/application';
import { digest as hash, openStore, portsOf, SCHEMA_VERSION } from '@cn2/persistence';
import { fakeClock, testContext } from '@cn2/testkit';
import { ALEX, id, NOTHING, setup } from '../../apps/server/test/play.ts';
import { fileBackups, inspectBackup } from '../../apps/server/src/backups.ts';
import { recover } from './recover.ts';

const previous = '84ef70fcad38bfca8674325b290ad041542374df';
if (process.argv.length !== 3) throw new Error('Supply the clean previous build directory');
const old = resolve(process.argv[2]!);
const scratch = mkdtempSync(join(tmpdir(),'cn2-p14-'));
function run(cmd: string,args: string[]) {
    const r = spawnSync(cmd,args,{ cwd:old,encoding:'utf8' });
    assert.equal(r.status,0,'Previous build process failed');
    return r.stdout.trim();
}
assert.equal(run('git',['rev-parse','HEAD']),previous);
assert.equal(run('git',['status','--porcelain','--','apps','packages']),'');
const older = join(scratch,'prior.sqlite'), fixture = join(scratch,'v1.json');
const oldStory = run(process.execPath,['--input-type=module','-e',`
    import { setup, NOTHING } from './apps/server/test/play.ts';
    import { exportStory } from '@cn2/application';
    import { writeFileSync } from 'node:fs';
    const e = setup({ narrate:{ text:'The lantern shines.' },extract:NOTHING });
    await e.turn('I light the lantern.');
    const file = exportStory(e.ctx(),e.p,e.story).file;
    if (file.version !== 1 || e.view().messages.length !== 2) throw new Error();
    writeFileSync(process.argv[1],JSON.stringify(file));
    e.store.backup(process.argv[2]);
    console.log(e.story); e.store.close();
`,fixture,older]);
assert.equal(inspectBackup(older).version,20);
const installation = join(scratch,'new-play');
recover(older,installation);
const file = join(installation,'continuum.sqlite');
const e = setup({ narrate:{ text:'A bell answers.' },extract:NOTHING },{ file });
assert.equal(e.store.version(),SCHEMA_VERSION);
const imported = importStory(e.ctx(),e.p,JSON.parse(readFileSync(fixture,'utf8')),id());
assert.equal(imported.kind,'ok');
assert.equal(viewStory(e.ctx(),e.p,imported.receipt.story.id)!.messages[0]!.text,'I light the lantern.');
await e.turn('I ring the bell.');
await e.work();
assert.equal(e.view().messages.length,2);
const backups = join(scratch,'backups');
const saved = join(backups,fileBackups(backups,e.store.backup).make(e.clock.now()).name);
e.store.close();
console.log('Previous build ' + previous + ' schema 20 and story format 1 verified');
const read = (path: string) => {
    const store = openStore(path), clock = fakeClock(), p = portsOf(store,{ next:id },clock);
    try {
        const stories = [oldStory,imported.receipt.story.id,e.story].map(story => {
            const v = viewStory(testContext(ALEX,clock),p,story)!;
            return { view:v, state:stateAt(p,v.branch.id,undefined,'cold') };
        });
        const db = new DatabaseSync(path,{ readOnly:true });
        const totals: Record<string,number> = {};
        try {
            for (const row of db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all()) {
                const name = String(row['name']);
                assert.match(name,/^[a-zA-Z0-9_]+$/);
                totals[name] = Number(db.prepare('SELECT COUNT(*) AS n FROM "'+name+'"').get()!['n']);
            }
        } finally { db.close(); }
        return { story:hash(canonical(stories.map(x => x.view))),state:hash(canonical(stories.map(x => x.state))),totals:hash(canonical(totals)),tables:Object.keys(totals).length,lines:stories.reduce((n,x) => n+x.view.messages.length,0) };
    } finally { store.close(); }
};
const baseline = read(file);
assert.equal(baseline.lines,6);
for (const pass of [1,2]) {
    const target = join(scratch,'recovery-'+pass);
    recover(saved,target);
    const result = read(join(target,'continuum.sqlite'));
    assert.deepEqual(result,baseline);
    console.log('Recovery '+pass+' '+JSON.stringify(result));
}
const fallback = join(scratch,'rollback');
assert.throws(() => recover(older,fallback,undefined,20));
assert.throws(() => recover(saved,fallback,saved,20));
recover(older,fallback,saved,20);
assert.equal(run(process.execPath,['--input-type=module','-e',`
    import { openStore, portsOf } from '@cn2/persistence';
    import { viewStory } from '@cn2/application';
    import { fakeClock, testContext } from '@cn2/testkit';
    import { ALEX, id } from './apps/server/test/play.ts';
    const store = openStore(process.argv[1]), clock = fakeClock();
    store.migrate(clock.now());
    const v = viewStory(testContext(ALEX,clock),portsOf(store,{next:id},clock),process.argv[2]);
    if (v.messages.length !== 2 || v.messages[0].text !== 'I light the lantern.') throw new Error();
    console.log('earlier play verified'); store.close();
`,join(fallback,'continuum.sqlite'),oldStory]),'earlier play verified');
assert.deepEqual(read(join(fallback,'preserved.sqlite')),baseline);
assert.deepEqual(read(file),baseline);
console.log('PASS old build opened separate rollback, newer play and all totals preserved');
