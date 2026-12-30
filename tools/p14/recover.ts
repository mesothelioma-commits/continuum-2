// Stopped-installation recovery from standalone checked snapshots only.
// No existing directory or active database is ever replaced.
import { constants, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { SCHEMA_VERSION } from '@cn2/persistence';
import { flush, inspectBackup } from '../../apps/server/src/backups.ts';

export function recover(source: string, target: string, later?: string, maxSchema = SCHEMA_VERSION, step: (name: string) => void = () => {}) {
    const dest = resolve(target);
    const before = inspectBackup(source), newest = later ? inspectBackup(later) : null;
    if (!Number.isSafeInteger(maxSchema) || maxSchema < 1 || maxSchema > SCHEMA_VERSION || before.version > maxSchema)
        throw new Error('The requested build cannot read this schema');
    if (maxSchema < SCHEMA_VERSION && !newest) throw new Error('Rollback requires a separate checked snapshot of newer play');
    const manifest = JSON.stringify({ before, newest, maxSchema },null,2);
    const report = 'recovery.json';
    const verify = (folder: string) => {
        if (readFileSync(join(folder,report),'utf8') !== manifest || inspectBackup(join(folder,'continuum.sqlite')).hash !== before.hash ||
            (newest && inspectBackup(join(folder,'preserved.sqlite')).hash !== newest.hash)) throw new Error('Destination differs. Keep both copies and choose an unused directory.');
    };
    if (existsSync(dest)) { verify(dest); return { ...before, repeated:true, preserved:!!newest }; }
    step('checked');
    mkdirSync(dirname(dest),{ recursive:true });
    const stage = mkdtempSync(join(dirname(dest),'.cn2-recovery-'));
    function copy(file: string, name: string) {
        const path = join(stage,name);
        copyFileSync(file,path,constants.COPYFILE_EXCL); flush(path);
    }
    if (later) { copy(later,'preserved.sqlite'); step('preserved'); }
    copy(source,'continuum.sqlite'); step('copied');
    writeFileSync(join(stage,report),manifest,{ flag:'wx',mode:0o600 }); flush(join(stage,report));
    verify(stage); step('verified');
    if (existsSync(dest)) throw new Error('Destination is occupied');
    renameSync(stage,dest); step('published');
    return { ...before, repeated:false, preserved:!!newest };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    try {
        const [command,source,destination,later,schema] = process.argv.slice(2);
        if (command === 'inspect' && source && !destination) console.log(JSON.stringify(inspectBackup(source)));
        else if (command === 'restore' && source && destination && !later) console.log(JSON.stringify(recover(source,destination)));
        else if (command === 'rollback' && source && destination && later && schema) {
            console.log(JSON.stringify(recover(source,destination,later,Number(schema))));
            console.log('Newer play is preserved separately. The earlier build cannot include those changes.');
        } else throw new Error('Check arguments');
    } catch {
        console.error('Recovery refused. Check snapshots, target build and unused destination. Existing data was not replaced.');
        process.exitCode = 1;
    }
}
