import { test, expect, type Page } from '@playwright/test';
import { ask, axe } from './play.ts';

async function login(page: Page, name: string) {
    await page.goto('/');
    await page.getByLabel('Name').fill(name);
    await page.getByLabel('Password').fill(name + ' long password');
    await page.getByRole('button', { name: 'Sign in' }).click();
    await page.getByRole('link', { name: 'Library' }).click();
}

test('P12.2-4 Early-T24 branching campaign, Early-T30 keyboard room, review and import', async ({ page, browser }) => {
    await page.setViewportSize({ width: 390, height: 824 });
    await login(page,'Rowan');
    const button = (name: string) => page.getByRole('button', { name, exact: true });
    const field = (name: string) => page.getByLabel(name, { exact: true });
    const place = crypto.randomUUID();
    await ask(page,'PUT','/templates/' + crypto.randomUUID(),{ base: 0, body: {
        title: 'North quay', calendar: { name: 'Tide', firstYear: 1, week: 7, months: [30] },
        places: [{ id: place, name: 'Pier', hidden: false }], routes: [], rules: [],
        people: [{ id: crypto.randomUUID(), name: 'Guide', institution: '', home: place }],
    } });
    await page.getByRole('link', { name: 'Campaign Studio' }).click();
    await button('Start in North quay (v1)').click();
    await field('Campaign name').fill('Return trip');
    await field('Rights or licence').fill('Original test material');
    await field('Vehicle (optional)').fill('Ferry');
    await field('Side objective (optional)').fill('Deliver parcel');
    await field('Author secret (excluded from sharing)').fill('PRIVATE-SIGNAL');
    await button('Add role').click();
    await field('Role').fill('Courier'); await field('Personal goal').fill('Return on time');
    await field('Return vehicle').first().check(); await field('Complete side objective').first().check();
    await page.locator('summary').filter({ hasText: 'Room and nested objects' }).press('Enter');
    await button('Add marker').press('Enter');
    await field('Marker name').fill('Wardrobe'); await field('Description').fill('A wooden door');
    await field('Horizontal').fill('25'); await button('Add marker').press('Enter');
    await field('Marker name').last().fill('Pocket');
    await field('Description').last().fill('A note');
    await page.getByRole('combobox',{ name: 'Inside' }).last().press('End');
    await page.locator('summary').filter({ hasText: 'Module versions' }).press('Enter');
    await field('Module gear').selectOption('');
    await button('Preview campaign').click();
    await expect(page.getByRole('alert')).toContainText('Missing module: gear');
    await button('Use recommended modules').click();
    await page.locator('summary').filter({ hasText: 'Module versions' }).press('Enter');
    await button('Preview campaign').click();
    await button('1. Inspect Wardrobe').press('Enter');
    await button('1. Inspect Pocket').press('Enter');
    await expect(page.getByText('A note',{ exact: true })).toBeVisible();
    await button('Follow the trail').click();
    await expect(page.getByText('Ferry', { exact: false }).filter({ hasText: 'returned' }).last()).toBeVisible();
    await expect(page.locator('main p').filter({ hasText: 'Deliver parcel' })).toContainText('complete');
    await button('Restart playtest').click(); await button('Ask for help').click();
    await expect(page.locator('main strong').filter({ hasText: 'A new lead opens.' })).toBeVisible();
    expect(await axe(page)).toEqual([]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
    await button('Approve and save campaign').click();
    await expect(page.getByText('Saved campaign version 1.')).toBeVisible();
    await button('Review public export').click();
    await expect(page.locator('pre')).not.toContainText('PRIVATE-SIGNAL');
    const download = page.waitForEvent('download');
    await button('I have checked privacy and rights. Download package').click();
    const path = await (await download).path();
    const other = await browser.newPage({ baseURL: new URL(page.url()).origin });
    try {
        await login(other,'Aster');
        await other.getByRole('link', { name: 'Campaign Studio' }).click();
        await expect(other.getByLabel('Preview package')).toBeEnabled();
        await other.getByLabel('Preview package').setInputFiles(path);
        await expect(other.getByRole('heading', { name: 'Review Return trip' })).toBeVisible();
        await other.getByRole('button',{ name: 'Approve and save campaign' }).click();
        await expect(other.getByText('Saved campaign version 1.')).toBeVisible();
        await expect(other.getByLabel('Author secret (excluded from sharing)')).toHaveValue('');
    } finally { await other.close(); }
});
