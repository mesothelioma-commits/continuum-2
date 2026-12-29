// One thing, three ways to it (P10.1-5, UI-EXT-01): a list, a photograph and the keyboard open the same record of the
// same story. The photograph may be missing, unsafe to show or broken, and the story goes on without it.
import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

const W = 1600, H = 1000, MUG = [0.35, 0.42, 0.16, 0.18] as const, KEY = [0.7, 0.5, 0.1, 0.1] as const;
const box = (page: Page) => page.getByLabel('Your turn');
const axe = async (page: Page) => (await new AxeBuilder({ page }).analyze()).violations.map(v => `${v.id}: ${v.nodes.map(n => n.target).join(' ')}`);
const ask = (page: Page, method: string, path: string, body?: object) => page.evaluate(async ([m, p, b]) => {
    const me = await (await fetch('/api/v2/me')).json() as { csrf: string };
    const r = await fetch(`/api/v2${p}`, { method: m as string, headers: { 'x-cn2-csrf': me.csrf, 'x-cn2-protocol': '2.1', ...(b ? { 'content-type': 'application/json' } : {}) }, ...(b ? { body: JSON.stringify(b) } : {}) });
    const j = await r.json(); if (!r.ok) throw new Error(JSON.stringify(j)); return j;
}, [method, path, body] as const);

/** Sam (the player's) and Robin in a kitchen: Robin has Sam's blue mug, a brass key lies there; the study is next door. */
async function kitchen(page: Page, title: string) {
    await page.goto('/');
    await page.getByLabel('Name').fill('Alex'); await page.getByLabel('Password').fill('Alex long password');
    await page.getByRole('button', { name: 'Sign in' }).click();
    await page.getByLabel('New story title').fill(title);
    await page.getByRole('button', { name: 'Start story' }).click();
    await expect(page.getByTestId('strip-link')).toHaveText('Connected');
    const id = page.url().split('/').at(-1)!.split('?')[0]!, at = `/stories/${id}`;
    const change = async (path: string, body: object) => ask(page, 'POST', `${at}${path}`, { commandId: crypto.randomUUID(), expectedHead: (await ask(page, 'GET', `${at}/view`)).head, ...body });
    const cat = await ask(page, 'GET', '/modules') as { modules: Array<{ id: string; version: string }> }, have = new Set((await ask(page, 'GET', `${at}/view`)).modules.installed.map((m: { id: string }) => m.id));
    const newest = ['actor', 'clock', 'place', 'item', 'scene'].map(m => ({ id: m, version: cat.modules.filter(x => x.id === m).map(x => x.version).sort((a, b) => a.localeCompare(b, 'en', { numeric: true })).at(-1)! }));
    await change('/modules', { action: 'update', modules: newest.filter(m => have.has(m.id)) }); await change('/modules', { action: 'install', modules: newest.filter(m => !have.has(m.id)) });
    const op = (kind: string, payload: object, schema = 1) => ({ kind, schema, payload });
    await change('/commands', { ops: [op('actor.create', { name: 'Sam' }), op('actor.create', { name: 'Robin' }), op('place.create', { name: 'Kitchen' }, 2), op('place.create', { name: 'Study' }, 2), op('place.move', { actor: 'Sam', to: 'Kitchen' }), op('place.move', { actor: 'Robin', to: 'Kitchen' }),
        op('scene.player', { actor: 'Sam' }), op('clock.begin', { at: '2026-03-02T15:01' }), op('item.create', { name: 'blue mug', holder: { kind: 'carried', ref: 'Robin' }, owner: 'Sam', detail: 'A chip on the rim.' }, 2), op('item.create', { name: 'brass key', holder: { kind: 'place', ref: 'Kitchen' } }, 2)] });
    const things = (await ask(page, 'GET', `${at}/view`)).world.entities as Array<{ id: string; name: string }>, idOf = (n: string) => things.find(t => t.name === n)!.id;
    return { change, op, at, story: id, mug: idOf('blue mug'), key: idOf('brass key') };
}
const region = (id: string, entity: string, bounds: readonly number[]) => ({ id, entity, labelFrom: 'label', action: 'inspect', shape: 'rect', bounds, fallback: 'builtin.inspectItem' });
type Look = { version?: string; art?: 'kept' | 'missing' | 'other size'; fit?: 'contain' | 'cover'; focal?: number[]; api?: string; both?: boolean; name?: 'now' | 'before' };
/** Puts a look on the device by hand, as P12 will do it from the app: a drawn kitchen with the mug where the mark says. */
async function put(page: Page, k: { story: string; mug: string; key: string }, o: Look = {}) {
    const pack = {
        id: 'test.kitchen', version: o.version ?? '1.0.0', author: 'test', interfaceApi: o.api ?? '1.x-proposal', permissions: ['visibleItems.read', 'visibleFacts.inspect'], required: ['inventory'], optional: ['media'], layouts: ['compact'],
        slot: 'inventory.detail', fallback: 'builtin.inventoryList', assets: [{ id: 'kitchen', path: 'images/kitchen.png', rights: 'drawn by the test', optional: true }],
        image: { asset: 'kitchen', width: W, height: H, fit: o.fit ?? 'contain', focal: o.focal ?? [0.5, 0.5] },
        regions: [region('mug', k.mug, MUG), ...(o.both ? [region('key', k.key, [MUG[0] + 0.1, MUG[1], 0.16, 0.18])] : [region('key', k.key, KEY)])],
    };
    await page.evaluate(async ([pack, art, story, W, H, MUG, KEY, name]) => {
        const c = document.createElement('canvas'), small = art === 'other size'; c.width = small ? W / 2 : W; c.height = H;
        const g = c.getContext('2d')!; g.fillStyle = '#6b7f8c'; g.fillRect(0, 0, W, H); g.fillStyle = '#b08d57'; g.fillRect(0, H * 0.6, W, H * 0.4);
        for (const [b, col] of [[MUG, '#2456c4'], [KEY, '#d9a520']] as const) { g.fillStyle = col; g.fillRect(b[0]! * W, b[1]! * H, b[2]! * W, b[3]! * H); }
        const me = await (await fetch('/api/v2/me')).json() as { accountId: string }, key = `cn2.10:look:${JSON.stringify([me.accountId, story])}`;
        const was = JSON.parse(localStorage.getItem(key) ?? '{"now":null,"before":null,"shown":true}');
        localStorage.setItem(key, JSON.stringify({ ...was, [name]: { pack, files: art === 'missing' ? {} : { 'images/kitchen.png': c.toDataURL('image/png') } } }));
    }, [pack, o.art ?? 'kept', k.story, W, H, [...MUG], [...KEY], o.name ?? 'now'] as const);
}
const openScene = async (page: Page) => { await page.getByRole('button', { name: 'Scene', exact: true }).first().click(); await expect(page.getByRole('heading', { name: 'Things here' })).toBeVisible(); };
const art = (page: Page) => page.locator('.frame img');
const row = (page: Page, name: string) => page.locator('.things').getByRole('button', { name: new RegExp(`^${name}`) }).last();
const title = (page: Page) => page.locator('#thing');
/** A point of the picture on the screen, worked out here and not by the page. */
async function at(page: Page, u: number, v: number, fit: 'contain' | 'cover' = 'contain', focal = [0.5, 0.5]) {
    const b = await page.getByTestId('frame').evaluate(e => { const r = e.getBoundingClientRect(); return { x: r.left + e.clientLeft, y: r.top + e.clientTop, w: e.clientWidth, h: e.clientHeight }; });
    const s = Math[fit === 'contain' ? 'min' : 'max'](b.w / W, b.h / H);
    return [b.x + (b.w - s * W) * focal[0]! + s * W * u, b.y + (b.h - s * H) * focal[1]! + s * H * v] as const;
}
const MIDDLE = [MUG[0] + MUG[2] / 2, MUG[1] + MUG[3] / 2] as const;

test('Early-T26, INT-08: the list, the picture and the keyboard open one record; a handed-over mug changes all of them; looking asks for nothing but the record', async ({ page }) => {
    const k = await kitchen(page, 'Three ways'); await put(page, k); await page.reload(); await openScene(page);
    await expect(art(page)).toBeVisible();
    const asked: string[] = []; page.on('request', r => { if (r.url().includes('/api/')) asked.push(`${r.method()} ${new URL(r.url()).pathname.replace(/[0-9a-f-]{36}/g, '…')}`); });
    const record = async () => { await expect(title(page)).toHaveText('blue mug'); await expect(title(page)).toBeFocused(); await expect(page.getByTestId('thing-where')).toBeVisible(); return page.locator('.panel-body').innerText(); };
    await row(page, 'blue mug').click(); const byList = await record();
    expect(byList).toContain('held by Robin'); expect(byList).toContain('A chip on the rim.'); expect(byList).toContain('Robin has it. Ask for it in the story.'); await expect(page.getByTestId('thing-owner')).toHaveText('Sam');
    await expect(page.locator('.panel').getByRole('button', { name: /Take it|Give it|Put it/ })).toHaveCount(0);
    await page.keyboard.press('Escape'); await expect(row(page, 'blue mug')).toBeFocused();
    await expect(art(page)).toBeVisible(); await page.mouse.click(...await at(page, ...MIDDLE)); expect(await record()).toBe(byList);
    await page.goBack(); await expect(page.getByRole('heading', { name: 'Things here' })).toBeVisible();
    const mark = page.locator('[data-region=mug]'); await mark.focus(); await page.keyboard.press('Enter'); expect(await record()).toBe(byList);
    await page.keyboard.press('Escape'); await expect(mark).toBeFocused(); // back to the mark, not the list
    expect([...new Set(asked)]).toEqual(['GET /api/v2/stories/…/things/' + k.mug.replace(/[0-9a-f-]{36}/g, '…')]);
    await mark.focus(); await page.keyboard.press('Enter'); await record();
    await k.change('/commands', { ops: [k.op('item.give', { item: 'blue mug', to: 'Sam' })] });
    await expect(page.getByTestId('thing-where')).toHaveText('held by Sam'); await expect(page.getByTestId('thing-owner')).toHaveText('Sam');
    await page.getByRole('button', { name: 'Give it to Robin' }).click();
    await expect(page.getByTestId('thing-where')).toHaveText('held by Robin'); await expect(page.getByTestId('why-not')).toHaveText('Robin has it. Ask for it in the story.');
    await page.getByRole('button', { name: 'Back to the scene' }).click();
    await expect(row(page, 'blue mug')).toContainText('with Robin');
    await page.getByRole('button', { name: 'List', exact: true }).click(); await expect(page.getByTestId('frame')).toHaveCount(0); await expect(row(page, 'blue mug')).toContainText('with Robin');
});

test('Early-T27: the right thing at every size and crop, beside the picture nothing, closer and moved; two marks on one spot ask which', async ({ page }) => {
    const k = await kitchen(page, 'Geometry');
    for (const [fit, focal] of [['contain', [0.5, 0.5]], ['cover', [0.3, 0.5]]] as const) {
        await put(page, k, { fit, focal: [...focal] }); await page.reload(); await page.getByRole('heading', { name: 'Geometry' }).waitFor();
        if (!await page.locator('.panel').count()) await openScene(page);
        // Any other shape of box, as a layout may give it: bars beside a contained picture, a cut one when it covers.
        await page.addStyleTag({ content: '.frame { aspect-ratio: auto !important; height: 300px; }' });
        for (const [width, height] of [[1440, 900], [824, 618], [390, 844], [320, 640]] as const) {
            await page.setViewportSize({ width, height }); await expect(art(page)).toBeVisible();
            await page.getByTestId('frame').evaluate(e => e.scrollIntoView({ block: 'center' }));
            await page.waitForTimeout(50);
            await page.mouse.click(...await at(page, 0.05, 0.05, fit, [...focal])); await expect(title(page)).toHaveCount(0);
            if (fit === 'contain') { const [x, y] = await at(page, 0.5, 0); await page.mouse.click(x, y - 4); await expect(title(page)).toHaveCount(0); }
            for (const [u, v, name] of [[MIDDLE[0], MIDDLE[1], 'blue mug'], [MUG[0] + 0.005, MUG[1] + 0.005, 'blue mug'], [0.75, 0.55, 'brass key']] as const) {
                const p = await at(page, u, v, fit, [...focal]), f = (await page.getByTestId('frame').boundingBox())!;
                if (p[0] < f.x + 2 || p[0] > f.x + f.width - 2) { await expect(row(page, name)).toBeVisible(); continue; } // cut away: the list still has it
                await page.mouse.click(...p); await expect(title(page), `${fit} ${width} ${name}`).toHaveText(name);
                await page.getByRole('button', { name: 'Back to the scene' }).click(); await expect(art(page)).toBeVisible();
                await page.getByTestId('frame').evaluate(e => e.scrollIntoView({ block: 'center' }));
            }
        }
    }
    await put(page, k); await page.setViewportSize({ width: 1440, height: 900 }); await page.reload(); await expect(art(page)).toBeVisible();
    await page.getByRole('button', { name: 'Closer' }).click(); await page.getByRole('button', { name: 'Closer' }).click();
    const f = (await page.getByTestId('frame').boundingBox())!, mid = [f.x + f.width / 2, f.y + f.height / 2] as const;
    await page.mouse.move(...mid); await page.mouse.down(); await page.mouse.move(mid[0] + 60, mid[1] + 30, { steps: 5 }); await page.mouse.up();
    await expect(title(page)).toHaveCount(0); // moving is not choosing
    const drawn = (await page.locator('[data-region=mug]').boundingBox())!; await page.mouse.click(drawn.x + drawn.width / 2, drawn.y + drawn.height / 2); await expect(title(page)).toHaveText('blue mug');
    await put(page, k, { both: true }); await page.reload(); await page.getByRole('button', { name: 'Back to the scene' }).click(); await expect(art(page)).toBeVisible();
    await page.mouse.click(...await at(page, MUG[0] + 0.13, MIDDLE[1]));
    await page.getByRole('group', { name: 'Which one?' }).getByRole('button', { name: 'brass key' }).click(); await expect(title(page)).toHaveText('brass key');
});

test('Early-T28: without its picture everything can still be reached; a thing that leaves takes its name, mark, row, picture and open page with it', async ({ page }) => {
    const k = await kitchen(page, 'Missing art');
    for (const kind of ['missing', 'other size'] as const) {
        await put(page, k, { art: kind }); await page.reload(); if (!await page.locator('.panel').count()) await openScene(page);
        await expect(page.getByTestId('frame')).toContainText('There is no picture to show.'); await expect(page.locator('.mark-on')).toHaveCount(0); await expect(row(page, 'blue mug')).toBeVisible();
    }
    await put(page, k); await page.reload(); await expect(art(page)).toBeVisible(); await expect(page.locator('.mark-on')).toHaveCount(2);
    await k.change('/commands', { ops: [k.op('place.move', { actor: 'Robin', to: 'Study' })] });
    await expect(page.locator('.mark-on')).toHaveCount(0); await expect(art(page)).toHaveCount(0); await expect(row(page, 'brass key')).toBeVisible(); // the mug can be seen in the picture
    const html = await page.content(); expect(html).not.toContain('mug'); expect(html).not.toContain(k.mug); expect(html).not.toContain('data:image');
    await k.change('/commands', { ops: [k.op('place.move', { actor: 'Robin', to: 'Kitchen' })] });
    await row(page, 'blue mug').click(); await expect(title(page)).toHaveText('blue mug');
    await k.change('/commands', { ops: [k.op('place.move', { actor: 'Robin', to: 'Study' })] });
    await expect(title(page)).toHaveText('Not here any more'); expect(await page.content()).not.toContain('mug');
    await page.keyboard.press('Escape'); await expect(page.getByRole('heading', { name: 'Scene', exact: true })).toBeFocused();
});

test('Early-T29: a look that cannot be used or stops working is off, the draft and the story are not touched, and the version before works; ?safe reads none', async ({ page }) => {
    const k = await kitchen(page, 'Broken look'); await put(page, k, { name: 'before' }); await put(page, k, { version: '2.0.0', api: '9.0' });
    await box(page).fill('A draft that stays.'); const head = (await ask(page, 'GET', `${k.at}/view`)).head;
    await page.reload(); await openScene(page);
    await expect(page.locator('.things')).toContainText('The picture view is off. It cannot be used'); await expect(row(page, 'blue mug')).toBeVisible(); await expect(box(page)).toHaveValue('A draft that stays.');
    await page.getByRole('button', { name: 'Use the version before' }).click(); await expect(art(page)).toBeVisible();
    // One that passes every check and still fails while it is drawn.
    await page.getByRole('button', { name: 'List', exact: true }).click();
    await page.evaluate(() => { Object.defineProperty(HTMLImageElement.prototype, 'naturalWidth', { get() { throw new Error('broken'); } }); });
    await page.getByRole('button', { name: 'Picture', exact: true }).click();
    await expect(page.locator('.things')).toContainText('It stopped working.'); await expect(page.getByTestId('frame')).toHaveCount(0); await expect(box(page)).toHaveValue('A draft that stays.');
    await row(page, 'blue mug').click(); await expect(title(page)).toHaveText('blue mug'); await page.keyboard.press('Escape');
    await page.reload(); await expect(page.locator('.things')).toContainText('It stopped working.'); // off for the visit
    await page.getByRole('button', { name: 'Try it again' }).click(); await expect(art(page)).toBeVisible();
    await page.goto(`${page.url().split('?')[0]}?safe`); if (!await page.locator('.panel').count()) await openScene(page);
    await expect(row(page, 'blue mug')).toBeVisible(); await expect(page.getByRole('button', { name: 'Picture', exact: true })).toHaveCount(0); await expect(page.locator('.things')).not.toContainText('is off');
    await expect(box(page)).toHaveValue('A draft that stays.'); expect((await ask(page, 'GET', `${k.at}/view`)).head).toBe(head);
});

test('9.10B: no picture, high contrast, large text, keyboard only: the mug is given back, its line is found, and the list returns', async ({ page }) => {
    const k = await kitchen(page, 'Keyboard only'); await put(page, k, { art: 'missing' });
    await k.change('/commands', { ops: [k.op('item.give', { item: 'blue mug', to: 'Sam' })] });
    await page.evaluate(async () => { const me = await (await fetch('/api/v2/me')).json(); localStorage.setItem(`cn2.10:prefs:${me.accountId}`, JSON.stringify({ theme: 'Contrast', size: 26 })); });
    await page.reload(); await expect(box(page)).toBeVisible();
    /** Tab until this has the focus: it can be reached, and the way there ends. */
    const tabTo = async (name: string | RegExp) => { const want = page.getByRole('button', { name }).first(); for (let i = 0; i < 60; i++) { if (await want.evaluate(e => e === document.activeElement).catch(() => false)) return; await page.keyboard.press('Tab'); } throw new Error(`no way to ${name} by keyboard`); };
    await tabTo('Scene'); await page.keyboard.press('Enter');
    await tabTo(/^blue mug/); await page.keyboard.press('Enter'); await expect(title(page)).toBeFocused();
    await tabTo('Give it to Robin'); await page.keyboard.press('Enter'); await expect(page.getByTestId('thing-where')).toHaveText('held by Robin'); expect(await axe(page)).toEqual([]);
    await page.keyboard.press('Escape'); await expect(row(page, 'blue mug')).toBeFocused();
    await page.keyboard.down('Shift'); for (let i = 0; i < 8 && !await page.getByRole('button', { name: 'List', exact: true }).evaluate(e => e === document.activeElement); i++) await page.keyboard.press('Tab'); await page.keyboard.up('Shift');
    await page.keyboard.press('Enter'); await expect(page.getByTestId('frame')).toHaveCount(0); await expect(row(page, 'blue mug')).toContainText('with Robin');
});

for (const [name, width, height] of [['desk', 1440, 900], ['open fold', 824, 618], ['phone', 390, 844], ['cover', 390, 560], ['narrowest', 320, 640]] as const) test(`things and one thing, ${name} ${width}x${height}: nothing sticks out, targets are big enough, no axe finding; the line it came from`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    // The mock storyteller changes nothing, so the record's own line is filled in on its way.
    let line = '';
    await page.route(/\/things\//, async r => { const a = await r.fetch(); await r.fulfill({ response: a, json: { ...await a.json(), ...(line ? { source: { line, story: true } } : {}) } }); });
    const k = await kitchen(page, `Room ${name}`); await put(page, k); await page.reload();
    await box(page).fill('I look around.'); await page.getByRole('button', { name: 'Send' }).click(); await expect(page.getByTestId('message')).toHaveCount(2, { timeout: 15_000 });
    line = (await page.getByTestId('message').first().getAttribute('data-line'))!;
    /** The marks have a row each in the list, which is the big enough way to the same thing. */
    const fits = async () => {
        expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
        expect(await page.evaluate(() => [...document.querySelectorAll('button:not(.mark-on), a, select, textarea')].filter(e => e.checkVisibility()).map(e => ({ e, r: e.getBoundingClientRect() })).filter(({ r }) => r.height < 43.5 || r.width < 43.5 || r.left < -0.5 || r.right > innerWidth + 0.5).map(({ e }) => e.textContent))).toEqual([]);
        expect(await axe(page)).toEqual([]);
    };
    await openScene(page); await expect(art(page)).toBeVisible(); await page.getByRole('button', { name: 'Show what can be chosen' }).click(); await fits();
    if (process.env['CN2_SHOTS']) { await page.getByTestId('frame').scrollIntoViewIfNeeded(); await page.screenshot({ path: `${process.env['CN2_SHOTS']}/things-${name}.png` }); }
    await row(page, 'blue mug').click(); await expect(page.getByTestId('thing-where')).toBeVisible(); await fits();
    if (process.env['CN2_SHOTS']) await page.screenshot({ path: `${process.env['CN2_SHOTS']}/thing-${name}.png` });
    await page.getByRole('button', { name: 'Show it in the story' }).click();
    await expect(page.locator(`[data-line="${line}"]`)).toBeFocused(); await expect(page.locator('.panel')).toHaveCount(width >= 1000 ? 1 : 0);
});
