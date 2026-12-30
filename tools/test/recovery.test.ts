import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { openStore, SCHEMA_VERSION } from '@cn2/persistence';
import { fileBackups, inspectBackup } from '../../apps/server/src/backups.ts';
import { recover } from '../p14/recover.ts';

const scratch = () => mkdtempSync(join(tmpdir(),'cn2-safe-'));
function source() {
    const root = scratch(), store = openStore(join(root,'synthetic.sqlite'));
    store.migrate(new Date());
    return { root, store };
}

test('P14.1 UTC daily and six calendar months, leap day, no pruning manual or upgrade files', () => {
    const { root,store } = source(), dir = join(root,'checks');
    const copies = fileBackups(dir,store.backup);
    const day = (d: string) => new Date(d+'T07:00:00Z');
    const initial = day('2028-02-29'), key = crypto.randomUUID();
    const manual = copies.make(initial,key), upgrade = copies.beforeUpgrade(22,initial);
    assert.equal(copies.make(day('2028-03-02'),key).name,manual.name);
    const [first,month] = copies.tick(initial);
    assert.deepEqual(copies.tick(initial),[]);
    assert.deepEqual(fileBackups(dir,store.backup).tick(initial),[]);
    assert.equal(inspectBackup(join(dir,month!.name)).version,SCHEMA_VERSION);
    const has = (name: string) => existsSync(join(dir,name));
    copies.tick(day('2028-03-13')); assert.ok(has(first!.name));
    copies.tick(day('2028-03-14')); assert.ok(!has(first!.name));
    copies.tick(day('2028-08-28')); assert.ok(has(month!.name));
    copies.tick(day('2028-08-29')); assert.ok(!has(month!.name));
    const end = copies.tick(day('2029-08-31'))[1]!;
    copies.tick(day('2030-02-27')); assert.ok(has(end.name));
    copies.tick(day('2030-02-28')); assert.ok(!has(end.name));
    assert.ok(has(manual.name) && has(upgrade.name));
    assert.ok(copies.list().every(x => x.bytes>0));
    store.close();
});

test('P14.3 backup interruptions never expose partial data or expire the last good copy', () => {
    const { root,store } = source(), now = new Date('2029-04-01');
    for (const stop of ['before-copy','after-copy','verified','published','retention']) {
        const dir = join(root,stop), good = fileBackups(dir,store.backup);
        const old = good.tick(new Date('2028-01-01'));
        const broken = fileBackups(dir,store.backup,stage => { if (stage === stop) throw new Error('stop'); });
        assert.throws(() => broken.tick(now),/stop/);
        assert.ok(old.every(b => existsSync(join(dir,b.name))));
        assert.ok(good.list().every(x => inspectBackup(join(dir,x.name)).version === SCHEMA_VERSION));
        good.tick(now); good.tick(now);
        assert.equal(good.list().length,2);
    }
    const dir = join(root,'short'); mkdirSync(dir);
    const bad = fileBackups(dir,path => { writeFileSync(path,'incomplete'); });
    assert.throws(() => bad.make(now));
    writeFileSync(join(dir,'abandoned.sqlite.part'),'partial');
    writeFileSync(join(dir,'corrupt.sqlite'),'invalid');
    assert.deepEqual(bad.list(),[]);
    const key = crypto.randomUUID();
    const lost = fileBackups(dir,store.backup,step => { if (step === 'published') throw new Error('lost'); });
    assert.throws(() => lost.make(now,key),/lost/);
    const good = fileBackups(dir,store.backup);
    good.make(now,key);
    assert.equal(good.list().length,1);
    assert.ok(readdirSync(dir).includes('corrupt.sqlite'));
    writeFileSync(join(dir,good.list()[0]!.name+'-wal'),'incomplete');
    assert.deepEqual(good.list(),[]);
    store.close();
});

test('P14.4 staged restore never replaces an occupied installation and rollback preserves subsequent play', () => {
    const { root,store } = source(), old = join(root,'before.sqlite'), latest = join(root,'later.sqlite');
    store.backup(old);
    store.accounts.create({ id:crypto.randomUUID(),name:'Example',passwordHash:'synthetic',authEpoch:1,disabled:false,createdAt:new Date().toISOString() });
    store.backup(latest);
    assert.throws(() => recover(latest,join(root,'wrong'),old,SCHEMA_VERSION-1));
    for (const stop of ['checked','preserved','copied','verified','published']) {
        const target = join(root,stop);
        assert.throws(() => recover(old,target,latest,SCHEMA_VERSION,step => { if (stop === step) throw new Error('stop'); }),/stop/);
        assert.equal(existsSync(target),stop === 'published');
        const r = recover(old,target,latest);
        assert.equal(r.repeated,stop === 'published');
        assert.equal(inspectBackup(join(target,'continuum.sqlite')).accounts,0);
        assert.equal(inspectBackup(join(target,'preserved.sqlite')).accounts,1);
        assert.throws(() => recover(latest,target));
        assert.equal(inspectBackup(join(target,'continuum.sqlite')).accounts,0);
    }
    assert.equal(inspectBackup(latest).accounts,1);
    store.close();
});
