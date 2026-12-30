// Publish only complete, independently checked copies. The schedule owns only
// dated, content-addressed automatic files, never a manual or upgrade copy.
import { closeSync, existsSync, fsyncSync, linkSync, lstatSync, mkdirSync, openSync, readSync, readdirSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import type { Backup } from '@cn2/contracts';

export type Backups = Readonly<{ list(): Backup[]; make(now: Date, key?: string): Backup }>;
type Step = (stage: string) => void;
const auto = /^(daily|monthly)-(\d{4}-\d{2}-\d{2})-([a-f0-9]{64})\.sqlite$/;
const sealed = /-([a-f0-9]{64})\.sqlite$/;

export function fileHash(path: string) {
    const hash = createHash('sha256'), buf = Buffer.alloc(1024*1024), fd = openSync(path,'r');
    try {
        let n;
        while ((n = readSync(fd,buf,0,buf.length,null)) > 0) hash.update(buf.subarray(0,n));
        return hash.digest('hex');
    } finally { closeSync(fd); }
}
export function flush(path: string) {
    const fd = openSync(path,'r+');
    try { fsyncSync(fd); } finally { closeSync(fd); }
}
const hasSidecar = (file: string) => ['-wal','-shm','-journal'].some(x => existsSync(file+x));
export function inspectBackup(file: string) {
    if (!lstatSync(file).isFile() || hasSidecar(file)) throw new Error('Expected a standalone snapshot');
    const expected = sealed.exec(file)?.[1], hash = fileHash(file);
    if (expected && expected !== hash) throw new Error('Backup checksum mismatch');
    const db = new DatabaseSync(file,{ readOnly:true });
    try {
        db.exec('PRAGMA trusted_schema=OFF');
        if (db.prepare('PRAGMA integrity_check').get()?.['integrity_check'] !== 'ok' || db.prepare('PRAGMA foreign_key_check').get()) throw new Error('Backup integrity check failed');
        const version = Number(db.prepare('SELECT MAX(id) AS v FROM schema_migrations').get()?.['v']);
        if (!Number.isSafeInteger(version) || version < 1) throw new Error('Unknown schema');
        const count = (name: string) => version < 2 ? 0 : Number(db.prepare('SELECT COUNT(*) AS n FROM ' + name).get()!['n']);
        return { hash, version, accounts: count('accounts'), stories: count('stories') };
    } finally { db.close(); }
}

export function fileBackups(dir: string, copy: (file: string) => void, step: Step = () => {}) {
    const checked = new Map<string,string>();
    function about(name: string): Backup {
        const path = join(dir,name), stat = lstatSync(path);
        const stamp = [stat.size,stat.mtimeMs,stat.ctimeMs].join('/');
        if (!stat.isFile() || hasSidecar(path)) throw new Error('Expected regular file');
        if (checked.get(name) !== stamp) { inspectBackup(path); checked.set(name,stamp); }
        return { name, bytes:stat.size, at:stat.mtime.toISOString() };
    }
    const list = () => {
        const rows: Backup[] = [];
        for (const name of existsSync(dir) ? readdirSync(dir) : []) {
            if (!name.endsWith('.sqlite')) continue;
            try { rows.push(about(name)); } catch { /* unverified or incomplete copies are not offered */ }
        }
        return rows.sort((a,b) => b.at.localeCompare(a.at));
    };
    function publish(prefix: string) {
        mkdirSync(dir,{ recursive:true });
        const part = join(dir,randomUUID() + '.sqlite.part');
        try {
            step('before-copy'); copy(part); step('after-copy');
            const { hash } = inspectBackup(part);
            flush(part); step('verified');
            const name = prefix + '-' + hash + '.sqlite';
            linkSync(part,join(dir,name)); step('published');
            return about(name);
        } finally { if (existsSync(part)) unlinkSync(part); }
    }
    return {
        list,
        make(now: Date, key?: string) {
            if (key && !/^[a-f0-9-]{36}$/i.test(key)) throw new Error('Invalid backup key');
            const prefix = 'manual-' + (key || now.toISOString().replace(/[:.]/g,'-') + '-' + randomUUID());
            return (key && list().find(b => b.name.startsWith(prefix+'-'))) || publish(prefix);
        },
        beforeUpgrade(schema: number, now: Date) {
            return publish('pre-schema-' + schema + '-' + now.toISOString().replace(/[:.]/g,'-'));
        },
        tick(now: Date) {
            const day = now.toISOString().slice(0,10), month = day.slice(0,7);
            const prior = list().filter(x => auto.test(x.name));
            const made: Backup[] = [];
            if (!prior.some(x => x.name.startsWith('daily-' + day + '-'))) made.push(publish('daily-' + day));
            if (!prior.some(x => x.name.startsWith('monthly-' + month + '-'))) made.push(publish('monthly-' + day));
            step('retention');
            // Compare UTC buckets so February and leap years need no duration approximation.
            for (const b of prior) {
                const [,kind,date,hash] = auto.exec(b.name)!;
                const when = new Date(date + 'T00:00:00Z');
                if (!Number.isFinite(when.valueOf()) || when.toISOString().slice(0,10) !== date) continue;
                const last = new Date(Date.UTC(when.getUTCFullYear(),when.getUTCMonth()+7,0)).getUTCDate();
                const expiry = Date.UTC(when.getUTCFullYear(),when.getUTCMonth()+6,Math.min(last,when.getUTCDate()));
                const expired = kind === 'daily' ? Date.parse(day) - when.valueOf() >= 14*86400000 : now.valueOf() >= expiry;
                if (!expired) continue;
                const file = join(dir,b.name);
                if (lstatSync(file).isFile() && fileHash(file) === hash) { unlinkSync(file); checked.delete(b.name); }
            }
            return made;
        },
    };
}
