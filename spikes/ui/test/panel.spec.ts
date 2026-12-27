// P02.2: the same checks on both panels. Accessibility (axe, keyboard), streaming, reconnection, offline drafts,
// stale heads and lost answers, per ADR-0003.
import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

const REPLY = 'Robin sets the mug down, glances at the clock and smiles. "Five minutes, then we go," she says, already reaching for her coat.';
const control = (page: Page, what: string, body: object = {}) => page.request.post(`/test/${what}`, { data: body });
const messages = (page: Page) => page.getByTestId('message');
const ready = async (page: Page, base: string, tokenMs = 30) => {
    await control(page, 'reset', { tokenMs });
    await page.goto(base);
    await expect(messages(page)).toHaveCount(1);
    await expect(page.getByRole('status')).toHaveText('');
};
const axe = async (page: Page) => (await new AxeBuilder({ page }).analyze()).violations.map(v => `${v.id}: ${v.nodes.length}`);

for (const app of ['react', 'svelte']) {
    const base = `/${app}/`;
    test.describe(app, () => {
        test('a reply streams as provisional text, then commits once', async ({ page }) => {
            await ready(page, base);
            await page.getByLabel('Your turn').fill('I take the mug.');
            await page.getByLabel('Your turn').press('Enter');
            await expect(page.getByTestId('pending')).toContainText('Writing… not saved yet');
            await expect(page.getByTestId('pending')).toHaveCount(0, { timeout: 10_000 });
            await expect(messages(page)).toHaveCount(3);
            await expect(messages(page).nth(2)).toHaveText(`Robin${REPLY}`);
            await expect(page.getByLabel('Your turn')).toHaveValue('');
        });

        test('dropped streams reconnect and show the reply exactly once', async ({ page }) => {
            await ready(page, base, 150); // a slow reply, so the drops land mid-stream
            await page.getByLabel('Your turn').fill('I take the mug.');
            await page.getByRole('button', { name: 'Send' }).click();
            await expect(page.getByTestId('pending')).toContainText('glances');
            await control(page, 'drop');
            await expect(page.getByTestId('pending')).toContainText('Five', { timeout: 5_000 });
            await control(page, 'drop');
            await expect(page.getByTestId('pending')).toHaveCount(0, { timeout: 10_000 });
            await expect(messages(page)).toHaveCount(3);
            await expect(messages(page).nth(2)).toHaveText(`Robin${REPLY}`);
        });

        test('a reload during a reply resumes it from the snapshot and shows each message once', async ({ page }) => {
            await ready(page, base, 150);
            await page.getByLabel('Your turn').fill('I take the mug.');
            await page.getByRole('button', { name: 'Send' }).click();
            await expect(page.getByTestId('pending')).toContainText('glances');
            await page.reload();
            await expect(page.getByTestId('pending')).toContainText('glances');
            await expect(page.getByTestId('pending')).toHaveCount(0, { timeout: 10_000 });
            await expect(messages(page)).toHaveCount(3);
            await expect(messages(page).nth(2)).toHaveText(`Robin${REPLY}`);
        });

        test('offline: the panel says so, keeps the draft across a reload, and sends once back online', async ({ page }) => {
            await ready(page, base);
            await control(page, 'offline', { on: true });
            await expect(page.getByRole('status')).toContainText('Offline');
            await page.getByLabel('Your turn').fill('Draft written offline.');
            await expect(page.getByRole('button', { name: 'Send' })).toBeDisabled();
            await page.reload();
            await expect(page.getByLabel('Your turn')).toHaveValue('Draft written offline.');
            await control(page, 'offline', { on: false });
            await expect(page.getByRole('status')).toHaveText('', { timeout: 5_000 });
            await page.getByRole('button', { name: 'Send' }).click();
            await expect(messages(page)).toHaveCount(3, { timeout: 10_000 });
            await expect(messages(page).nth(1)).toContainText('Draft written offline.');
        });

        test('a stale head is refused, explained, and the draft is kept for a second send', async ({ page }) => {
            await ready(page, base);
            await control(page, 'other-device', { silent: true });
            await page.getByLabel('Your turn').fill('I take the mug.');
            await page.getByRole('button', { name: 'Send' }).click();
            await expect(page.getByRole('alert')).toContainText('The story changed');
            await expect(page.getByLabel('Your turn')).toHaveValue('I take the mug.');
            await page.getByRole('button', { name: 'Send' }).click();
            await expect(page.getByRole('alert')).toHaveCount(0);
            await expect(page.getByTestId('pending')).toHaveCount(0, { timeout: 10_000 });
            await expect(page.getByLabel('Your turn')).toHaveValue('');
        });

        test('a lost answer: the turn arrives through the stream, the draft clears, a resend is not a second turn', async ({ page }) => {
            await ready(page, base);
            let lost = true;
            await page.route('**/turns', async r => { const res = await r.fetch(); if (lost) { lost = false; await r.abort(); } else await r.fulfill({ response: res }); });
            await page.getByLabel('Your turn').fill('I take the mug.');
            await page.getByRole('button', { name: 'Send' }).click();
            await expect(page.getByTestId('pending')).toHaveCount(0, { timeout: 10_000 });
            await expect(messages(page)).toHaveCount(3);
            await expect(page.getByLabel('Your turn')).toHaveValue('');
            const v = await (await page.request.get('/api/v2/stories/s1/view')).json();
            expect(v.messages.filter((m: { role: string }) => m.role === 'player')).toHaveLength(1);
        });

        test('keyboard: the turn box is the first stop; Shift+Enter adds a line; Enter sends', async ({ page }) => {
            await ready(page, base);
            await page.keyboard.press('Tab');
            await expect(page.getByLabel('Your turn')).toBeFocused();
            await page.keyboard.type('First line');
            await page.keyboard.press('Shift+Enter');
            await page.keyboard.type('second line');
            await expect(page.getByLabel('Your turn')).toHaveValue('First line\nsecond line');
            await page.keyboard.press('Enter');
            await expect(messages(page)).toHaveCount(3, { timeout: 10_000 });
        });

        test('axe finds no accessibility violations: idle, streaming, offline and error states', async ({ page }) => {
            await ready(page, base);
            expect(await axe(page)).toEqual([]);
            await page.getByLabel('Your turn').fill('I take the mug.');
            await page.getByLabel('Your turn').press('Enter');
            await expect(page.getByTestId('pending')).toBeVisible();
            expect(await axe(page)).toEqual([]);
            await expect(page.getByTestId('pending')).toHaveCount(0, { timeout: 10_000 });
            await control(page, 'other-device', { silent: true });
            await page.getByLabel('Your turn').fill('Again.');
            await page.getByRole('button', { name: 'Send' }).click();
            await expect(page.getByRole('alert')).toBeVisible();
            await control(page, 'offline', { on: true });
            await expect(page.getByRole('status')).toContainText('Offline');
            expect(await axe(page)).toEqual([]);
        });
    });
}
