// P01.4: the shape of the owner's real saves, to check that the synthetic fixtures cover what real stories hold.
// Runs only through tools/real_copy_run.sh, on a copy (/r/work/continuum.sqlite), opened read-only. It prints
// numbers and engine field names only: no titles, names, message text, campaign or pack ids, or settings values.
//
// CN_HOST=... bash tools/real_copy_run.sh p01-save-profile tools/p01/profile_saves.mjs
import { DatabaseSync } from 'node:sqlite';
import { createHash } from 'node:crypto';

const COPY = process.env.PROFILE_DB ?? '/r/work/continuum.sqlite'; // PROFILE_DB: a made-up database, for a local check only
const db = new DatabaseSync(COPY, { readOnly: true });
const count = t => { try { return db.prepare(`SELECT count(*) AS n FROM ${t}`).get().n; } catch { return null; } };
const tables = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all().map(r => r.name);
const hist = arr => { const h = {}; for (const v of arr) h[v] = (h[v] ?? 0) + 1; return h; };

const chats = db.prepare('SELECT id, header FROM chats ORDER BY id').all().map((c, n) => {
    const header = JSON.parse(c.header);
    const md = header.chat_metadata ?? {};
    const cn = md.continuumNext ?? null;
    const msgs = db.prepare('SELECT data FROM messages WHERE chat_id = ? ORDER BY idx').all(c.id).map(r => JSON.parse(r.data));
    const replies = msgs.filter(m => !m.is_user && !m.is_system);
    const seen = new Set();
    let duplicates = 0;
    for (const m of msgs) { const h = createHash('sha256').update(String(m.mes ?? '')).digest('hex'); if (seen.has(h) && m.mes) duplicates++; seen.add(h); }
    const versions = replies.map(m => m.swipes?.length ?? 1);
    const ids = msgs.map(m => m.cn_id || m.extra?.cnId || null);
    return {
        chat: `chat-${n + 1}`,
        messages: msgs.length, player: msgs.filter(m => m.is_user).length, replies: replies.length, system: msgs.filter(m => m.is_system).length,
        hidden: msgs.filter(m => m.is_hidden || m.extra?.hidden).length,
        pictures: msgs.filter(m => m.extra?.media?.length || m.extra?.image).length,
        speakers: new Set(msgs.map(m => m.name)).size,
        identicalText: duplicates,
        repliesWithVersions: versions.filter(v => v > 1).length, mostVersions: Math.max(1, ...versions),
        versionsHistogram: hist(versions.map(v => (v > 5 ? '6+' : String(v)))),
        messagesWithId: ids.filter(Boolean).length, distinctIds: new Set(ids.filter(Boolean)).size,
        appIds: msgs.filter(m => m.cn_id).length, extensionIds: msgs.filter(m => m.extra?.cnId).length,
        copiesMarked: msgs.filter(m => m.extra?.cnDup).length,
        engine: cn ? {
            headerKeys: Object.keys(cn).sort(),
            trackedTurns: Object.keys(cn.turns ?? {}).length,
            turnKeysForCopies: Object.keys(cn.turns ?? {}).filter(k => /~\d+$/.test(k)).length,
            turnsWithOwnerId: Object.values(cn.turns ?? {}).filter(v => v?.occ).length,
            chapters: Array.isArray(cn.chapters) ? cn.chapters.length : cn.chapters ? Object.keys(cn.chapters).length : 0,
            review: (cn.review ?? []).length, lost: (cn.lost ?? []).length,
            packsOn: Object.keys(cn.packs ?? {}).length,
            campaign: !!cn.campaign, world: !!(cn.world ?? cn.campaign?.world),
            handoff: !!(cn.handoff ?? cn.from), replayPoints: count('replay') == null ? null : db.prepare('SELECT count(*) AS n FROM replay WHERE chat_id = ?').get(c.id).n,
        } : null,
        groupChat: !!(header.group ?? md.group ?? md.groupId),
    };
});

const out = {
    file: COPY, opened: 'read-only',
    tables: Object.fromEntries(tables.map(t => [t, count(t)])),
    jobs: tables.includes('jobs') ? hist(db.prepare('SELECT status FROM jobs').all().map(r => r.status)) : null,
    parties: tables.includes('parties') ? count('parties') : null,
    chats,
};
console.log(JSON.stringify(out, null, 1));
