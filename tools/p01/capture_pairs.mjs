// P01.4: paired host outputs. Each synthetic conversation is played through the reference's two hosts (the
// SillyTavern extension's tracker on a test host, and the app's play loop) with the reference's own harness, and
// what each made of it is recorded side by side. A difference between the hosts is recorded, not hidden: v2
// decides which is right (in the evidence). Branched: the app regenerates the last
// reply with another outcome and switches versions; the state is recorded after each step, with the saved chat
// file (as the app exports it) so v2's importer has a representative save to read.
//
// node tools/p01/capture_pairs.mjs <disposable reference clone> <fixture dir> <out dir>
// Run it on a disposable clone (the reference's own tests write into it); tools/p01/run_capture.sh does that.
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { isDeepStrictEqual } from 'node:util';

const [clone, fxDir, out] = process.argv.slice(2).map(p => resolve(p));
const from = p => import(pathToFileURL(join(clone, p)).href);
const { runApp, runExtension, summarize } = await from('tests/harness/fixture.mjs');
const play = await from('app/play.mjs');
const store = await from('src/store.js');
const { messagesOf, getChat } = await from('app/chats.mjs');
mkdirSync(out, { recursive: true });

const isTracker = sys => /"op":"fact\.add"/.test(String(sys ?? ''));
// Only the save's shape and engine data, not timestamps that change each run.
// Random message ids become id-1, id-2… in the order first seen, so references between messages stay intact.
const stable = v => {
    const ids = new Map();
    const json = JSON.stringify(v, (k, x) => (/^(send_date|gen_started|gen_finished|created|updated|at|ts|savedAt)$/.test(k) && typeof x !== 'object' ? '<time>'
        : /^time_to_first_token$|_ms$|^ms$/.test(k) && typeof x === 'number' ? '<ms>' : x));
    return JSON.parse(json.replace(/"[0-9a-f]{16}"/g, h => { if (!ids.has(h)) ids.set(h, `"id-${ids.size + 1}"`); return ids.get(h); }));
};
const saveOf = (db, user, id) => {
    const chat = getChat(db, user.id, id);
    return stable({ header: chat.header, messages: messagesOf(db, id) });
};

const report = [], saves = {}, apps = {}, fixtures = {};
for (const f of readdirSync(fxDir).filter(f => f.endsWith('.json')).sort()) {
    const fx = JSON.parse(readFileSync(join(fxDir, f), 'utf8'));
    // The reference harness reads the last turn's words for the prompt lines; a chat with no turns has none, so the
    // opening stands in for them (a harness limit, not an engine one; recorded in the evidence).
    if (!fx.turns.length) fx.turns.at = () => ({ player: '', reply: fx.opening });
    const name = f.replace(/\.json$/, '');
    let ext, app, extErr = null, appErr = null, branch = null, save = null;
    try { ext = await runExtension(fx); } catch (e) { extErr = String(e.message ?? e); }
    try {
        app = await runApp(fx, {
            after: async ({ db, user, id }) => {
                save = saveOf(db, user, id);
                if (!fx.regenerate) return;
                const steps = { beforeRegenerate: summarize(store.current().state, (await play.reviewView(db, user, id)).items, fx) };
                const last = messagesOf(db, id).length - 1;
                play.useModel({
                    async stream(_c, _m, _o, { onText }) { onText(fx.regenerate.reply); return { text: fx.regenerate.reply, usage: null }; },
                    async complete(_c, messages) { return { choices: [{ message: { content: isTracker(messages[0]?.content) ? JSON.stringify(fx.regenerate.tracker) : 'OK' } }] }; },
                });
                await play.playTurn(db, user, id, { kind: 'regenerate' }, () => {});
                steps.afterRegenerate = summarize(store.current().state, (await play.reviewView(db, user, id)).items, fx);
                await play.pickVersion(db, user, id, last, 1, { key: (await play.view(db, user, id)).messages.at(-1).key });
                steps.backToVersion1 = summarize(store.current().state, (await play.reviewView(db, user, id)).items, fx);
                await play.pickVersion(db, user, id, last, 2, { key: (await play.view(db, user, id)).messages.at(-1).key });
                steps.againVersion2 = summarize(store.current().state, (await play.reviewView(db, user, id)).items, fx);
                branch = steps;
                save = saveOf(db, user, id);
            },
        });
    } catch (e) { appErr = String(e.stack ?? e.message ?? e).split('\n').slice(0, 3).join(' | '); }
    // Branched: the hosts are compared before the regeneration (the extension's harness has no versions); picking
    // version 1 again must give back that same world, and version 2 the regenerated one.
    if (branch) {
        branch.version1Restores = isDeepStrictEqual(branch.backToVersion1, branch.beforeRegenerate);
        branch.version2Restores = isDeepStrictEqual(branch.againVersion2, branch.afterRegenerate);
    }
    const agree = !extErr && !appErr && isDeepStrictEqual(ext, branch ? branch.beforeRegenerate : app);
    writeFileSync(join(out, `${name}.paired.json`), JSON.stringify({ fixture: f, extension: ext ?? { error: extErr }, app: app ?? { error: appErr }, agree, ...(branch ? { branch } : {}) }, null, 2) + '\n');
    if (save) writeFileSync(join(out, `${name}.save.json`), JSON.stringify(save, null, 2) + '\n');
    saves[name] = save; apps[name] = app; fixtures[name] = fx;
    report.push({ fixture: name, agree, extErr, appErr, ...(branch ? { version1Restores: branch.version1Restores, version2Restores: branch.version2Restores } : {}) });
}
// A save from before message ids (the shape of the owner's longest real chat, P01 save profile): the duplicate
// conversation's save with every message id and turn owner taken out, and one chapter summary over its first
// exchange. The app must open it to the same world as the save with ids, and keep the chapter.
if (saves.duplicate) {
    const { openDb } = await from('app/db.mjs');
    const { createUser } = await from('app/auth.mjs');
    const { importChat, toStChat } = await from('app/chats.mjs');
    const { rangeHash, validChapters } = await from('src/chapters.js');
    const legacy = structuredClone(saves.duplicate);
    for (const m of legacy.messages) delete m.cn_id;
    const cn = legacy.header.chat_metadata.continuumNext;
    for (const turn of Object.values(cn.turns ?? {})) delete turn.occ;
    cn.chapters = [{ start: 0, end: 2, text: 'Synthetic summary of the first exchange.', hash: rangeHash(legacy.messages, 0, 2) }];
    writeFileSync(join(out, 'legacy-no-ids.save.json'), JSON.stringify(legacy, null, 2) + '\n');
    const db = openDb(':memory:');
    const u = createUser(db, { name: 'sam', password: 'correct horse' });
    const user = { id: u, name: 'sam', admin: false };
    const id = importChat(db, u, toStChat(legacy.header, legacy.messages), { source: 'p01:legacy-no-ids' });
    play.useModel({ async stream() { return { text: '', usage: null }; }, async complete() { return { choices: [{ message: { content: 'OK' } }] }; } });
    let result;
    try {
        await play.view(db, user, id);
        const world = summarize(store.current().state, (await play.reviewView(db, user, id)).items, fixtures.duplicate);
        const after = messagesOf(db, id);
        result = {
            fixture: 'legacy-no-ids', sameWorldAsWithIds: isDeepStrictEqual(world, apps.duplicate),
            chaptersKept: validChapters(getChat(db, u, id).header.chat_metadata.continuumNext.chapters, after).length,
            messagesGivenIdsOnOpen: after.filter(m => m.cn_id).length, messages: after.length,
        };
        writeFileSync(join(out, 'legacy-no-ids.paired.json'), JSON.stringify({ ...result, world }, null, 2) + '\n');
    } catch (e) { result = { fixture: 'legacy-no-ids', error: String(e.stack ?? e).split('\n').slice(0, 3).join(' | ') }; }
    finally { play.useModel(null); play.closeSession(); }
    report.push(result);
}
writeFileSync(join(out, 'summary.json'), JSON.stringify(report, null, 2) + '\n');
console.log(JSON.stringify(report, null, 1));
