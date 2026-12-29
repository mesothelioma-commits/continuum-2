// 11-T15. Scripted prose makes no world changes, so attach a source to the item read.
import { test, expect, type Page } from '@playwright/test';
import { axe, box, kitchen } from './play.ts';

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const around = /\/view\?.*around=/;
const shot = async (page: Page, name: string) => {
    const dir = process.env['CN2_SHOTS'];
    if (dir) await page.screenshot({ path: dir + '/' + name + '.png', animations: 'disabled' });
};
async function story(page: Page) {
    const k = await kitchen(page, 'Across the river');
    await box(page).fill('I wait.');
    await button(page, 'Send').click();
    await expect(page.getByTestId('message')).toHaveCount(2, { timeout: 15_000 });
    const reply = page.getByTestId('message').last(), line = (await reply.getAttribute('data-line'))!;
    return { reply, line, revise: (text: string) => k.change('/lines/' + line + '/revisions', { text }) };
}
async function item(page: Page, line: string | null) {
    const lost = { line: null, story: true };
    const history = [{ at: null, text: 'It moved.', source: lost }, { at: null, text: 'It returned.', source: { line, story: true } }];
    await page.route(/\/things\//, async r => {
        const response = await r.fetch();
        await r.fulfill({ response, json: { ...await response.json(), history, source: line ? { line, story: true } : null } });
    });
    await expect(page.getByTestId('strip-link')).toHaveText('Connected');
    const list = button(page, 'Inventory').first();
    if (!await list.isVisible()) await button(page, 'More').click();
    await list.click();
    await page.locator('.panel .thing').filter({ has: page.getByText('blue mug', { exact: true }) }).click();
    await expect(page.getByTestId('thing-where')).toBeVisible();
    return button(page, 'Show it in the story');
}

test('11-T15 source lookup: keyboard, pending, cancel, retry and selected line', async ({ page }) => {
    const { line, reply } = await story(page);
    const show = await item(page, line);
    const bg = () => show.evaluate(e => getComputedStyle(e).backgroundColor);
    const idle = await bg();
    await show.hover(); await expect.poll(bg).not.toBe(idle);
    await show.focus(); await page.keyboard.press('Tab'); await page.keyboard.press('Shift+Tab');
    await expect(show).toBeFocused();
    expect(await show.evaluate(e => e.matches(':focus-visible') && getComputedStyle(e).outlineStyle !== 'none')).toBe(true);
    const gate = Promise.withResolvers<void>();
    await page.route(around, async r => { await gate.promise; await r.continue(); }, { times: 1 });
    await page.keyboard.press('Enter');
    await expect(page.getByText('Finding the source…')).toBeVisible();
    await shot(page, 'pending');
    await page.locator('.source-status button').click();
    const done = page.waitForResponse(around);
    gate.resolve(); await done;
    await expect(reply).not.toBeFocused();
    await page.route(around, r => r.abort(), { times: 1 });
    await show.click();
    await expect(page.getByText('The source could not be loaded.')).toBeVisible();
    await button(page, 'Check again').click();
    await expect(reply).toBeFocused();
    await expect(reply).toHaveAttribute('aria-current', 'location');
    await shot(page, 'located');
    expect(await axe(page)).toEqual([]);
    await button(page, 'Dismiss').click();
    await expect(reply).not.toHaveAttribute('aria-current', 'location');
});

test('11-T15 source absent: no invented link and partial history explains the gap', async ({ page }) => {
    await story(page);
    const show = await item(page, null);
    await expect(page.getByText('No source recorded for where it is.')).toBeVisible();
    await expect(show).toHaveCount(0);
    await page.getByText('Where it has been').click();
    await expect(page.getByText('Source line unavailable.')).toHaveCount(2);
    await expect(page.locator('.trail button')).toHaveCount(0);
});

test('11-T15 source missing: preserve the draft and remove prose on denied retry', async ({ page }) => {
    await story(page);
    await box(page).fill('Unsent words.');
    const show = await item(page, crypto.randomUUID());
    await page.getByText('Where it has been').click();
    await expect(page.getByText('Source line unavailable.')).toHaveCount(1);
    await expect(page.locator('.trail button')).toHaveCount(1);
    await show.click();
    await expect(page.getByText('This line is unavailable on this branch.')).toBeVisible();
    await expect(box(page)).toHaveValue('Unsent words.');
    await page.route(around, r => r.fulfill({ status: 404, json: { code: 'not-found', message: 'Missing', traceId: 'test', retryable: false } }));
    await button(page, 'Check again').click();
    await expect(page.getByRole('heading', { name: 'Story not found' })).toBeVisible();
    await expect(page.locator('.source-status, .panel, [data-line]')).toHaveCount(0);
    await expect(page.locator('body')).not.toContainText('I wait.');
});

test('11-T15 source revised: recheck before comparing the changed line', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const { line, reply, revise } = await story(page);
    await (await item(page, line)).click();
    await expect(reply).toBeFocused();
    await revise('A distant sound.');
    await expect(page.locator('.source-status')).toContainText('The story changed.');
    await expect(reply).not.toHaveAttribute('aria-current', 'location');
    await button(page, 'Check again').click();
    await expect(reply).toHaveText(/A distant sound/);
    await expect(page.locator('.source-status')).toContainText('This line was edited.');
    await shot(page, 'revised');
    await button(page, 'Compare versions').click();
    await expect(page.getByTestId('version')).toHaveCount(2);
});

test('11-T15 line comparison: an edit survives a competing revision and reopening', async ({ page }) => {
    const { reply, revise } = await story(page);
    const open = button(page, 'Options for the reply');
    const color = () => open.evaluate(e => getComputedStyle(e).color);
    const idle = await color();
    await open.hover(); await expect.poll(color).not.toBe(idle);
    await open.click();
    const editor = page.locator('textarea.edit'), save = button(page, 'Save');
    await editor.fill('My revision.');
    await revise('Another revision.');
    const conflict = page.getByRole('alert').filter({ hasText: 'Compare your edit' });
    await expect(conflict).toContainText('Another revision.');
    await expect(save).toBeDisabled();
    await editor.fill('Still mine.');
    await page.keyboard.press('Escape'); await open.click();
    await expect(editor).toHaveValue('Still mine.');
    await expect(save).toBeDisabled();
    await shot(page, 'comparison');
    expect(await axe(page)).toEqual([]);
    await button(page, 'Keep my edit').click();
    await expect(reply).toContainText('Another revision.');
    await save.click();
    await expect(reply).toContainText('Still mine.');
    await revise('More words.');
    await expect(editor).toHaveValue('More words.');
});

test('11-T15 source reader: permitted trace has no edit controls', async ({ page }) => {
    const { line, reply } = await story(page);
    await page.route('**/stories/*/view*', async r => {
        const response = await r.fetch(), j = await response.json();
        await r.fulfill({ response, json: { ...j, story: { ...j.story, role: 'viewer' } } });
    });
    await page.reload();
    await (await item(page, line)).click();
    await expect(reply).toBeFocused();
    await expect(box(page)).not.toBeEditable();
    await button(page, 'Options for the reply').click();
    await expect(page.locator('.panel .sample')).toBeVisible();
    await expect(page.locator('textarea.edit')).toHaveCount(0);
});

test('11-T15 source offline: trace only the saved copy', async ({ page }) => {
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
    const { line, reply } = await story(page);
    const show = await item(page, line);
    await page.route('**/stories/*/view*', r => r.abort());
    await page.evaluate(() => window.dispatchEvent(new Event('disconnect-test')));
    await show.click();
    await expect(reply).toBeFocused();
    await expect(page.locator('.source-status')).toContainText('Saved copy');
    await expect(button(page, 'Send')).toBeDisabled();
    await expect(reply).toHaveAttribute('aria-current', 'location');
    await shot(page, 'offline');
});
