// P01.1 and P01.2: what a player or admin can do in the reference, read from its code (not its docs), so
// undocumented paths are included. Writes registers/journeys.csv and registers/settings.csv.
//
// node tools/p01/extract_journeys.mjs [reference]   (default ../continuum-next-reference; read only)
import { readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = resolve(fileURLToPath(new URL('../..', import.meta.url)));
const REF = resolve(process.argv[2] ?? join(ROOT, '..', 'continuum-next-reference'));
const read = p => readFileSync(join(REF, p), 'utf8');
const lineOf = (text, idx) => text.slice(0, idx).split('\n').length;
const csv = rows => rows.map(r => r.map(v => { const s = String(v ?? ''); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; }).join(',')).join('\n') + '\n';

const journeys = [];
const add = (id, host, kind, entry, source, owner, disposition = 'preserved', note = '') => journeys.push([id, host, kind, entry, source, owner, disposition, note, 'unverified', '']);

// Server routes (the app). Owner by area.
const server = read('app/server.mjs');
const area = path => /backups|diagnostics|users|password|me\b|setup/.test(path) ? 'P03 Platform'
    : /parties/.test(path) ? 'P11 Platform' : /import|export|media\/(export|restore)/.test(path) ? 'P14 Data'
    : /campaign|library/.test(path) ? 'P12 Authoring' : /connections|personas|avatar|st-image|images/.test(path) ? 'P10 Web' : 'P10 Web';
for (const m of server.matchAll(/p === '(\/api\/[^']+)'(?: && m === '([A-Z]+)')?|p\.match\(\/\^(\\\/api[^$]*?)\(/g)) {
    const path = m[1] ?? m[3].replace(/\\\//g, '/') + '…';
    add(`api:${m[2] ?? 'ANY'}:${path}`, 'app', 'api', `${m[2] ?? ''} ${path}`.trim(), `app/server.mjs:${lineOf(server, m.index)}`, area(path));
}
for (const m of server.matchAll(/sub === '(\/[a-z-]+)'(?: && m === '([A-Z]+)')?/g)) {
    const owner = /send|regenerate|stop|edit|remove|hide|version|fix|review|context/.test(m[1]) ? 'P08 AI' : /continue|handoff|history|export/.test(m[1]) ? 'P14 Data'
        : /packs|update-campaign/.test(m[1]) ? 'P05 Core' : /world|city|plan/.test(m[1]) ? 'P09 Simulation' : /knows|memories/.test(m[1]) ? 'P07 Core' : 'P10 Web';
    add(`api:${m[2] ?? 'ANY'}:/api/chats/:id${m[1]}`, 'app', 'api', `${m[2] ?? ''} /api/chats/:id${m[1]}`.trim(), `app/server.mjs:${lineOf(server, m.index)}`, owner);
}
// Actions inside a route: Review, packs, parties, the phone and studio buttons.
const play = read('app/play.mjs');
for (const m of new Set([...play.matchAll(/action === '([a-z-]+)'/g)].map(x => x[1]))) add(`action:review-or-packs:${m}`, 'app', 'action', m, 'app/play.mjs', 'P08 AI');
const parties = read('app/parties.mjs');
for (const m of new Set([...parties.matchAll(/kind === '([a-z-]+)'/g)].map(x => x[1]))) add(`action:party:${m}`, 'app', 'action', m, 'app/parties.mjs', 'P11 Platform');
for (const f of ['app/fans.mjs', 'app/studio.mjs']) {
    const t = read(f);
    const names = new Set([...t.matchAll(/(?:action|kind|act) === '([a-z][a-z0-9-]*)'|^\s{4}'?([a-z][a-zA-Z0-9-]*)'?: (?:\(|async \()/gm)].map(x => x[1] ?? x[2]));
    for (const n of names) add(`action:${f.includes('fans') ? 'phone' : 'studio'}:${n}`, 'app', 'action', n, f, 'P10 Web');
}
// Screens of the app.
const app = read('app/public/app.js');
for (const m of app.matchAll(/^\s*(?:(?:async )?function|const) ([a-zA-Z]+(?:Page|Screen|Panel))\b/gm)) add(`screen:${m[1]}`, 'app', 'screen', m[1], `app/public/app.js:${lineOf(app, m.index)}`, 'P10 Web');
// The SillyTavern extension: slash commands, menu entries, panel tabs.
const index = read('index.js');
for (const m of index.matchAll(/name: '([a-z]+)',\s*callback/g)) add(`st:command:/${m[1]}`, 'sillytavern', 'command', `/${m[1]}`, `index.js:${lineOf(index, m.index)}`, 'P13 Adapters', 'retired', 'undocumented in the player guide; retired with the extension (ADR-0002)');
for (const m of index.matchAll(/<span>([^<]+)<\/span>/g)) add(`st:menu:${m[1]}`, 'sillytavern', 'menu', m[1], `index.js:${lineOf(index, m.index)}`, 'P13 Adapters', 'retired', 'retired with the extension (ADR-0002)');
const panel = read('src/ui/panel.js');
for (const m of new Set([...panel.matchAll(/\['([a-z-]+)', '([A-Z][^']+)'\]/g)].map(x => `${x[1]}|${x[2]}`))) { const [k, label] = m.split('|'); add(`st:tab:${k}`, 'sillytavern', 'panel tab', label, 'src/ui/panel.js', 'P10 Web', 'redesigned', 'ADR-0002: becomes a native web app screen'); }
for (const f of ['src/ui/dashboard.js', 'src/ui/fandesk.js', 'src/ui/shootbar.js', 'src/ui/actionbar.js', 'src/ui/customize.js', 'src/ui/author-tab.js', 'src/ui/packs-tab.js', 'src/ui/health-tab.js', 'src/ui/stances-ui.js', 'src/ui/acts-ui.js', 'src/ui/settings.js'])
    add(`st:ui:${f.split('/').pop().replace('.js', '')}`, 'sillytavern', 'panel', f.split('/').pop().replace('.js', ''), f, 'P10 Web', 'redesigned', 'ADR-0002: becomes a native web app screen');
// Story operations by hand: every op is a journey through Review → Your own change (both hosts).
add('both:hand-change', 'both', 'action', 'a change by hand (any operation, previewed)', 'app/play.mjs reviewAction ops; src/ui/panel.js', 'P08 AI');

const header = ['id', 'host', 'kind', 'entry', 'legacySource', 'owner', 'disposition', 'note', 'status', 'v2Evidence'];
const seen = new Set();
const unique = journeys.filter(r => !seen.has(r[0]) && seen.add(r[0]));
writeFileSync(join(ROOT, 'registers/journeys.csv'), csv([header, ...unique.sort((a, b) => a[0].localeCompare(b[0]))]));

// Settings: the engine's defaults (both hosts) and the app's settings screen.
const { DEFAULT_SETTINGS } = await import(pathToFileURL(join(REF, 'src/store.js')).href);
const { FIELDS } = await import(pathToFileURL(join(REF, 'app/settings.mjs')).href);
const inApp = new Map(FIELDS.map(f => [f.key ?? f.id ?? f.name, f]));
const settingOwner = k => /track|maxAdvance|continuity|repair|reply|response|profile|fallback|model|tokens|temperature|context|budget|position|depth|role/i.test(k) ? 'P08 AI'
    : /daily|cents|calls|spend|cost/i.test(k) ? 'P08 AI' : /toast|font|theme|reading|dashboard|layout/i.test(k) ? 'P10 Web' : /recall|chapter|memor|summary/i.test(k) ? 'P07 Core' : /fan|news|npc|outfit|autopilot|persona|people|world/i.test(k) ? 'P09 Simulation' : 'P05 Core';
const rows = Object.entries(DEFAULT_SETTINGS).map(([k, v]) => {
    const spend = /^daily(BackgroundCalls|BackgroundCents)$/.test(k);
    return [k, JSON.stringify(v).slice(0, 80), inApp.has(k) ? 'both' : 'sillytavern', settingOwner(k), spend ? 'redesigned' : 'preserved',
        spend ? 'ADR-0001: owner-set spending limit, off by default' : '',
        spend ? 'converted to an owner limit (0 means off), ADR-0001' : 'carried by key into the v2 settings of its module; the default is kept', 'unverified', ''];
});
for (const [k] of inApp) if (k && !(k in DEFAULT_SETTINGS)) rows.push([k, '', 'app', settingOwner(k), 'preserved', 'app-only setting', 'carried by key into the v2 web settings', 'unverified', '']);
writeFileSync(join(ROOT, 'registers/settings.csv'), csv([['key', 'legacyDefault', 'host', 'owner', 'disposition', 'note', 'migration', 'status', 'v2Evidence'], ...rows]));
console.log(`${unique.length} journeys, ${rows.length} settings`);
