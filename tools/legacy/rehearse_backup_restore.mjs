// P00.4: rehearse the legacy backup and restore on a separate volume, with made-up data only.
//
// node tools/legacy/rehearse_backup_restore.mjs <disposable reference copy> <work dir> <backup dir on another volume>
//
// 1. Seeds a fresh database through the reference's own modules: an account, a story with message versions and an
//    engine history in its metadata, a picture (stored in the database), a finished job.
// 2. Fingerprints it, backs it up with the reference's backup() to the other volume, and checks the backup.
// 3. Changes the live database after the backup (a message added, the picture deleted): the loss to recover from.
// 4. Stages the restore, then starts the real server (node app/server.mjs), which carries it out before opening the
//    database; stops it; starts it a second time; stops it.
// 5. Passes when the restored database matches the fingerprint taken before the backup (messages, pictures, history,
//    jobs), and the copy the restore saved first matches the changed state (so a restore can be undone).
// Never point it at a real database or the live checkout: it refuses the live checkout's path.
//
// --existing: use the database already at <work dir>/continuum.sqlite (a COPY of a real one, made beforehand from a
// fresh checked backup) instead of seeding made-up data. It refuses to run where /data holds a database,
// so it runs only in a throwaway container that mounts nothing but the copy's folder.
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, rmSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { DatabaseSync } from 'node:sqlite';

const existing = process.argv.includes('--existing');
const [ref, work, backups] = process.argv.slice(2).filter(a => a !== '--existing').map(p => p && resolve(p));
if (!ref || !work || !backups) throw new Error('usage: rehearse_backup_restore.mjs <reference copy> <work dir> <backup dir>');
if (basename(ref) === 'continuum-next') throw new Error('refused: that is the live checkout; use a disposable copy');
if (resolve(work).slice(0, 2).toLowerCase() === resolve(backups).slice(0, 2).toLowerCase()) console.warn('warning: work and backup folders are on the same volume');
const mod = p => import(pathToFileURL(join(ref, p)).href);
const { openDb } = await mod('app/db.mjs');
const { createUser } = await mod('app/auth.mjs');
const { importChat } = await mod('app/chats.mjs');
const { saveImage } = await mod('app/images.mjs');
const { startJob, stepDone, finishJob } = await mod('app/jobs.mjs');
const { backup, stageRestore, listBackups } = await mod('app/backup.mjs');

// The app's image declares /data as a volume, so a throwaway container gets an empty one: refused only if it holds a database.
if (existing && existsSync('/data') && readdirSync('/data').some(f => /\.sqlite/.test(f))) throw new Error('refused: /data holds a database here, so this may be the live server; run in a container that mounts only the copy');
for (const d of existing ? [backups] : [work, backups]) { rmSync(d, { recursive: true, force: true }); mkdirSync(d, { recursive: true }); }
const dbFile = join(work, 'continuum.sqlite');
if (existing && !existsSync(dbFile)) throw new Error('no copy at ' + dbFile);
const report = { steps: [] };
const step = (name, ok, detail = {}) => { report.steps.push({ name, ok, ...detail }); console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}`); };

// 1. Seed.
const sha = x => createHash('sha256').update(x).digest('hex');
const png = Buffer.from('89504e470d0a1a0a0000000d4948445200000001000000010806000000' + '1f15c4890000000d49444154789c63f8cfc0f01f0005000201a5f6d6a50000000049454e44ae426082', 'hex');
if (!existing) {
    const db = openDb(dbFile);
    const u = createUser(db, { name: 'rehearsal', password: 'correct horse battery', admin: true });
    const header = { user_name: 'Sam', character_name: 'Robin', chat_metadata: { continuumNext: { v: 1, enabled: true, turns: { k1: { ops: [{ op: 'clock.advance', minutes: 14, src: 'user' }], tracked: true } }, review: [] } } };
    const msgs = [
        { name: 'Sam', is_user: true, mes: 'I open the door.', send_date: '2026-10-05T09:00:00Z' },
        { name: 'Robin', is_user: false, mes: 'Robin looks up.', swipes: ['Robin waves.', 'Robin looks up.'], swipe_id: 1, send_date: '2026-10-05T09:01:00Z' },
        { name: 'Sam', is_user: true, mes: 'Hello.', send_date: '2026-10-05T09:02:00Z' },
    ];
    const chat = importChat(db, u, [header, ...msgs].map(x => JSON.stringify(x)).join('\n'), { title: 'Rehearsal', source: 'upload' });
    const img = saveImage(db, u, chat, { data: png, format: 'png' }, 'a made-up picture');
    const job = startJob(db, { userId: u, chatId: chat, kind: 'after-reply', key: `chat:${chat}:after:x`, plan: ['track'] });
    stepDone(db, job, 'track');
    finishJob(db, job);
    db.close();
    step('seeded a made-up story', true, { picture: img });
}

// A fingerprint of what must survive: every row of the story tables (pictures by their bytes' hash).
function fingerprint(file) {
    const db = new DatabaseSync(file, { readOnly: true });
    try {
        // A start marks jobs that were running when the copy was made as cut off: their status columns are not compared.
        const VOLATILE = { jobs: ['status', 'finished', 'lease_until', 'seen'] };
        const rows = t => db.prepare(`SELECT * FROM ${t} ORDER BY 1`).all().map(r => { for (const k of VOLATILE[t] ?? []) delete r[k]; return r; }).map(r => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, v instanceof Uint8Array ? `sha256:${sha(v)}` : v])));
        const parts = {};
        for (const t of ['users', 'chats', 'messages', 'images', 'jobs']) parts[t] = rows(t);
        return { hash: sha(JSON.stringify(parts)), counts: Object.fromEntries(Object.entries(parts).map(([k, v]) => [k, v.length])) };
    } finally { db.close(); }
}
const before = fingerprint(dbFile);
step('fingerprinted the story before the backup', true, before);

// 2. Back up to the other volume.
{
    const db = openDb(dbFile);
    const r = backup(db, backups, { label: 'rehearsal' });
    db.close();
    step('backup written and checked on the other volume', !!r.ok && !!r.file, { file: r.file && basename(r.file), counts: r.counts, problems: r.problems });
    report.backup = r.file && basename(r.file);
}

// 3. Lose something after the backup.
{
    const db = new DatabaseSync(dbFile);
    const chat = db.prepare('SELECT id FROM chats LIMIT 1').get().id;
    const last = db.prepare('SELECT idx, data FROM messages WHERE chat_id = ? ORDER BY idx DESC LIMIT 1').get(chat);
    const msg = { ...JSON.parse(last.data), mes: 'A message written after the backup.', cn_id: 'after0backup0001' };
    db.prepare('INSERT INTO messages (chat_id, idx, data) VALUES (?, ?, ?)').run(chat, last.idx + 1, JSON.stringify(msg));
    db.prepare('DELETE FROM images').run();
    db.close();
}
const changed = fingerprint(dbFile);
step('changed the live story after the backup (a message added, the picture deleted)', changed.hash !== before.hash, changed);

// 4. Stage the restore, then restart the real server twice.
const staged = stageRestore(backups, report.backup);
step('restore staged', staged.ok, { problems: staged.problems });
function runServer(port) {
    return new Promise((done, fail) => {
        const p = spawn(process.execPath, [join(ref, 'app/server.mjs')], { env: { ...process.env, PORT: String(port), CONTINUUM_DB: dbFile, CONTINUUM_BACKUPS: backups, ST_DATA: '' }, stdio: ['ignore', 'pipe', 'pipe'] });
        let log = '';
        const timer = setTimeout(() => { p.kill(); fail(new Error(`server did not start: ${log}`)); }, 20000);
        const onData = async d => {
            log += d;
            if (!/listening on port/.test(log)) return;
            clearTimeout(timer);
            let status = null;
            try { status = (await fetch(`http://127.0.0.1:${port}/`)).status; } catch (e) { status = e.message; }
            p.once('exit', () => done({ status, log: log.split('\n').filter(l => /restored|cut off|listening|failed|not done/.test(l)).map(l => l.replace(/[A-Za-z]:\\[^ ]*\\/g, '')) }));
            p.kill();
        };
        p.stdout.on('data', onData);
        p.stderr.on('data', d => { log += d; });
    });
}
const port = 18000 + Math.floor(Math.random() * 1000);
const first = await runServer(port);
step('first start carried out the restore and served the app', first.status === 200 && first.log.some(l => /restored/.test(l)), first);
const second = await runServer(port + 1);
step('second start served the app with nothing left to restore', second.status === 200 && !second.log.some(l => /restored/.test(l)), second);

// 5. Compare.
const after = fingerprint(dbFile);
step('restored story matches the fingerprint taken before the backup', after.hash === before.hash, after);
const saved = listBackups(backups).find(b => /before-restore/.test(b.name));
const undo = saved ? fingerprint(join(backups, saved.name)) : null;
step('the copy saved before the restore matches the changed state (undo)', !!undo && undo.hash === changed.hash, { file: saved?.name, ...(undo ?? {}) });
report.ok = report.steps.every(s => s.ok);
console.log(JSON.stringify(report, null, 2));
process.exitCode = report.ok ? 0 : 1;
