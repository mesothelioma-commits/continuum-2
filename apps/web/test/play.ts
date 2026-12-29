// Shared by the browser tests: a story in a kitchen, set up through the API as its owner would.
import { expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

export const box = (page: Page) => page.getByLabel('Your turn');
export const axe = async (page: Page) => (await new AxeBuilder({ page }).analyze()).violations.map(v => `${v.id}: ${v.nodes.map(n => n.target).join(' ')}`);
export const ask = (page: Page, method: string, path: string, body?: object) => page.evaluate(async ([m, p, b]) => {
    const me = await (await fetch('/api/v2/me')).json() as { csrf: string };
    const r = await fetch(`/api/v2${p}`, { method: m as string, headers: { 'x-cn2-csrf': me.csrf, 'x-cn2-protocol': '2.1', ...(b ? { 'content-type': 'application/json' } : {}) }, ...(b ? { body: JSON.stringify(b) } : {}) });
    const j = await r.json(); if (!r.ok) throw new Error(JSON.stringify(j)); return j;
}, [method, path, body] as const);

/** `more`: further modules to install. Sam (the player's) and Robin in a kitchen: Robin has Sam's blue mug, a brass key lies there; the study is next door. */
export async function kitchen(page: Page, title: string, more: readonly string[] = [], who = 'Alex') {
    await page.goto('/');
    await page.getByLabel('Name').fill(who); await page.getByLabel('Password').fill(`${who} long password`);
    await page.getByRole('button', { name: 'Sign in' }).click();
    await page.getByLabel('New story title').fill(title); await page.getByText('Who, where, when and which world').click(); await page.getByLabel('What it starts with').selectOption('blank');
    await page.getByRole('button', { name: 'Start story' }).click();
    await expect(page.getByTestId('strip-link')).toHaveText('Connected');
    const id = page.url().split('/').at(-1)!.split('?')[0]!, at = `/stories/${id}`;
    const change = async (path: string, body: object) => ask(page, 'POST', `${at}${path}`, { commandId: crypto.randomUUID(), expectedHead: (await ask(page, 'GET', `${at}/view`)).head, ...body });
    const cat = await ask(page, 'GET', '/modules') as { modules: Array<{ id: string; version: string }> }, have = new Set((await ask(page, 'GET', `${at}/view`)).modules.installed.map((m: { id: string }) => m.id));
    const newest = ['actor', 'clock', 'place', 'item', 'scene', ...more].map(m => ({ id: m, version: cat.modules.filter(x => x.id === m).map(x => x.version).sort((a, b) => a.localeCompare(b, 'en', { numeric: true })).at(-1)! }));
    await change('/modules', { action: 'update', modules: newest.filter(m => have.has(m.id)) }); await change('/modules', { action: 'install', modules: newest.filter(m => !have.has(m.id)) });
    const op = (kind: string, payload: object, schema = 1) => ({ kind, schema, payload });
    await change('/commands', { ops: [op('actor.create', { name: 'Sam' }), op('actor.create', { name: 'Robin' }), op('place.create', { name: 'Kitchen' }, 2), op('place.create', { name: 'Study' }, 2), op('place.move', { actor: 'Sam', to: 'Kitchen' }), op('place.move', { actor: 'Robin', to: 'Kitchen' }),
        op('scene.player', { actor: 'Sam' }), op('clock.begin', { at: '2026-03-02T15:01' }), op('item.create', { name: 'blue mug', holder: { kind: 'carried', ref: 'Robin' }, owner: 'Sam', detail: 'A chip on the rim.' }, 2), op('item.create', { name: 'brass key', holder: { kind: 'place', ref: 'Kitchen' } }, 2)] });
    const things = (await ask(page, 'GET', `${at}/view`)).world.entities as Array<{ id: string; name: string }>, idOf = (n: string) => things.find(t => t.name === n)!.id;
    return { change, op, at, view: () => ask(page, 'GET', `${at}/view`), story: id, mug: idOf('blue mug'), key: idOf('brass key') };
}

// Close the active scripted stream. Chromium can leave an existing stream open in offline mode.
export async function interruptibleStream(page: Page) {
    await page.addInitScript(() => {
        window.EventSource = class extends EventSource {
            constructor(url: string | URL, init?: EventSourceInit) {
                super(url, init);
                window.addEventListener('disconnect-test', () => {
                    this.close(); this.dispatchEvent(new Event('error'));
                });
            }
        };
    });
    return async () => {
        await page.route('**/stories/*/view*', r => r.abort());
        await page.evaluate(() => window.dispatchEvent(new Event('disconnect-test')));
    };
}
