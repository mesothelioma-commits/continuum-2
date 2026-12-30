import { test, expect, type Page } from '@playwright/test';
import { ask, axe, box, kitchen } from './play.ts';

const live = (page: Page) => expect(page.getByTestId('strip-link')).toHaveText('Connected');
async function send(page: Page, text: string) {
    await box(page).fill(text);
    await page.getByRole('button',{ name: 'Send', exact: true }).click();
}
const lines = (page: Page) => page.getByTestId('message');

test('P13.1-2 G10 two native clients resume a pending branch, reject a stale edit and continue a restored copy without integrations', async ({ page, browser, baseURL }) => {
    const origin = new URL(baseURL!).origin;
    const unexpected: string[] = [];
    const second = await browser.newPage({ baseURL: origin });
    for (const client of [page,second]) {
        await client.context().route('**/*', r => {
            const u = new URL(r.request().url());
            if (u.origin !== origin || /sillytavern|continuum-next|\/api\/(?!v2\/)/i.test(u.pathname)) { unexpected.push(u.pathname); return r.abort(); }
            return r.continue();
        });
    }
    try {
        const k = await kitchen(page,'Lighthouse shift',[],'Elm');
        const url = page.url();
        await send(page,'I wave.');
        await expect(lines(page)).toHaveCount(2,{ timeout: 15000 });
        const v = await k.view();
        await k.change('/forks',{ atSeq: Number(/^s(\d+)/.exec(v.head)![1]), makeCurrent: true });
        const branch = (await k.view()).branch.id;
        expect(branch).not.toBe(v.branch.id);
        await second.goto('/');
        await second.getByLabel('Name').fill('Elm'); await second.getByLabel('Password').fill('Elm long password');
        await second.getByRole('button',{ name: 'Sign in' }).click();
        await expect(second.getByRole('link',{ name: 'Library' })).toBeVisible();
        await second.goto(url); await live(second);
        const before = await ask(second,'GET',k.at + '/view');
        expect(before.story.role).toBe('owner'); expect(before.branch.id).toBe(branch);
        await page.reload(); await live(page);
        await send(page,'Second signal.');
        await expect(second.getByTestId('pending')).toBeVisible();
        await second.context().setOffline(true);
        await expect(lines(page)).toHaveCount(4,{ timeout: 15000 });
        await second.context().setOffline(false);
        await second.evaluate(() => window.dispatchEvent(new Event('online')));
        await live(second); await expect(lines(second)).toHaveCount(4);
        const accepted = await k.view();
        expect((await ask(second,'GET',k.at + '/view')).messages).toEqual(accepted.messages);
        const stale = await second.evaluate(async ({ path, head }) => {
            const me = await (await fetch('/api/v2/me')).json();
            return (await fetch('/api/v2' + path,{ method: 'POST',headers: { 'x-cn2-csrf': me.csrf, 'x-cn2-protocol': '2.1','content-type':'application/json' },
                body: JSON.stringify({ commandId: crypto.randomUUID(), expectedHead: head, text: 'Stale replacement.' }) })).status;
        },{ path: k.at + '/lines/' + before.messages[0].id + '/revisions', head: before.head });
        expect(stale).toBe(412);
        await k.change('/lines/' + accepted.messages[0].id + '/revisions',{ text: 'I wave again.' });
        await expect(lines(second).first()).toContainText('I wave again.');
        const file = await ask(second,'GET',k.at + '/export');
        const restored = await ask(second,'POST','/stories/import',file);
        await second.goto('/stories/' + restored.story.id); await live(second);
        await expect(lines(second).first()).toContainText('I wave again.');
        await send(second,'Carry on.'); await expect(lines(second)).toHaveCount(6,{ timeout: 15000 });
        expect((await k.view()).messages).toHaveLength(4);
        expect(unexpected).toEqual([]);
    } finally { await second.close(); }
});

test('P13.3 Assets at phone width, consent, missing picture, relink and text fallback, P14.2 picture restore', async ({ page }) => {
    const k = await kitchen(page,'Picture study',[],'Lake');
    const png = await page.evaluate(() => {
        const canvas = document.createElement('canvas'); canvas.width = canvas.height = 12;
        canvas.getContext('2d')!.fillRect(0,0,12,12);
        return canvas.toDataURL().split(',')[1]!;
    });
    const file = { name: 'tile.png', mimeType: 'image/png', buffer: Buffer.from(png,'base64') };
    await page.setViewportSize({ width: 390, height: 824 });
    await page.goto('/library'); await page.getByRole('link',{ name: 'Assets' }).click();
    await page.getByRole('combobox',{ name: 'Story', exact: true }).selectOption(k.story);
    await page.getByLabel('Picture description').fill('Dark tile');
    await page.getByLabel('PNG file').setInputFiles(file);
    const keep = page.getByRole('button',{ name: 'Keep picture' });
    await expect(keep).toBeDisabled();
    await page.getByRole('checkbox').check(); await keep.click();
    const picture = page.getByRole('img',{ name: 'Dark tile' });
    await expect(picture).toBeVisible();
    await expect(page.getByText(/Local voice is off/)).toBeVisible();
    expect(await axe(page)).toEqual([]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
    await page.getByText('Label a spot').click();
    await page.getByLabel('Spot name').fill('Corner');
    await page.getByRole('button',{ name:'Add label' }).click();
    await expect(page.getByRole('button',{ name:'1. Corner' })).toBeVisible();
    page.once('dialog',d => d.accept());
    await page.getByRole('button',{ name: 'Unlink picture' }).click();
    await expect(page.getByText(/Relink the same picture/)).toBeVisible();
    await expect(picture).toHaveCount(0);
    await expect(page.getByRole('listitem').filter({ hasText:'Corner' })).toBeVisible();
    await page.getByLabel('Relink matching PNG').setInputFiles(file);
    await expect(picture).toBeVisible();
    await page.getByRole('button',{ name:'1. Corner' }).press('Enter');
    await expect(page.getByRole('listitem').filter({ hasText:'Corner' })).toBeFocused();
    const small = await ask(page,'GET',k.at+'/export?pictures=references');
    expect((await ask(page,'POST','/stories/import/check',small)).missing).toEqual(['Dark tile']);
    const full = await ask(page,'GET',k.at+'/export');
    expect(full.version).toBe(2);
    const receipt = await ask(page,'POST','/stories/import',full);
    const library = await ask(page,'GET','/stories/'+receipt.story.id+'/assets');
    expect(library.pictures[0].labels[0].name).toBe('Corner');
    await page.getByRole('link',{ name: 'Open story' }).click();
    await live(page); await expect(box(page)).toBeEnabled();
});
