import { test, expect, type Page } from '@playwright/test';
import { axe, kitchen } from './play.ts';

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
async function join(page: Page, name: string) {
    page.setDefaultTimeout(8000);
    await page.goto('/');
    await page.getByLabel('Name').fill(name);
    await page.getByLabel('Password').fill(name + ' long password');
    await button(page, 'Sign in').click();
    await page.getByRole('link', { name: 'Parties', exact: true }).click();
    await button(page, 'Night crossing ? Player').click();
    await expect(page.getByRole('heading', { name: 'Night crossing' })).toBeVisible();
}

test('P11.1: a private note reaches only the GM, late players wait and a revoked player loses access', async ({ page, browser }) => {
    test.setTimeout(45000);
    page.setDefaultTimeout(8000);
    await kitchen(page, 'The crossing', [], 'Slate');
    await page.goto('/parties');
    await page.getByRole('combobox', { name: 'Story', exact: true }).selectOption({ label: 'The crossing' });
    await page.getByLabel('Party name').fill('Night crossing');
    await button(page, 'Start party').click();
    const seat = async (name: string, label: string) => {
        await page.getByLabel('Account name').fill(name);
        await page.getByLabel('Seat label').fill(label);
        await button(page, 'Add seat').click();
        await expect(page.getByRole('heading', { name: label, exact: true })).toBeVisible();
    };
    await seat('Dune', 'Scout');
    await expect(button(page, 'Lock round')).toBeDisabled();
    const scout = await browser.newContext({ viewport: { width: 320, height: 640 } });
    const guide = await browser.newContext();
    const player = await scout.newPage(), other = await guide.newPage();
    try {
        await join(player, 'Dune');
        await expect(player.getByText('GM controls')).toHaveCount(0);
        await player.getByLabel('Action for the group').fill('I wait.');
        await player.getByLabel('Note for the GM only').fill('Silent compass');
        await button(player, 'Submit action').click();
        await expect(button(player, 'Revise action')).toBeEnabled();
        await expect(player.getByLabel('Action for the group')).toHaveValue('I wait.');
        expect(await player.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
        expect(await axe(player)).toEqual([]);
        await button(page, 'Check again').click();
        await expect(page.getByText('GM only ? Silent compass')).toBeVisible();
        await button(page, 'Lock round').click();
        await expect(page.getByText(/Round locked/)).toBeVisible();
        await seat('Reed', 'Guide');
        await join(other, 'Reed');
        await expect(other.getByText('Waiting for the next collection')).toBeVisible();
        await expect(other.locator('main')).not.toContainText('Silent compass');
        await expect(other.getByRole('textbox')).toHaveCount(0);
        await page.locator('summary').filter({ hasText: 'Remove seat' }).first().click();
        await button(page, 'Remove Scout').click();
        await expect(page.getByText(/Collecting actions/)).toBeVisible();
        await button(player, 'Check again').click();
        await expect(player.getByText('This party is unavailable.')).toBeVisible();
        await expect(player.getByRole('textbox')).toHaveCount(0);
        await button(other, 'Check again').click();
        await expect(other.getByLabel('Action for the group')).toBeEditable();
        await expect(other.locator('main')).not.toContainText('Silent compass');
    } finally { await guide.close(); await scout.close(); }
});
