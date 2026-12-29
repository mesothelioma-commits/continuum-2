// What the new workspace adds (P10.1): the same page on a desk, an open fold, a phone and a fold's cover, by keyboard
// and by touch; the reader is never moved; one account's text never shows for another.
import { test, expect, type Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import AxeBuilder from '@axe-core/playwright';

async function signIn(page: Page, name = 'Alex') {
    await page.goto('/');
    await page.getByLabel('Name').fill(name);
    await page.getByLabel('Password').fill(`${name} long password`);
    await page.getByRole('button', { name: 'Sign in' }).click();
    await expect(page.getByRole('heading', { name: 'Your stories' })).toBeVisible();
}
async function newStory(page: Page, title: string, world = false) {
    await page.getByLabel('New story title').fill(title);
    if (world) await page.getByLabel('Start with the test world (Robin, Sam and a mug)').check();
    await page.getByRole('button', { name: 'Start story' }).click();
    await expect(page.getByTestId('strip-link')).toHaveText('Connected');
}
const box = (page: Page) => page.getByLabel('Your turn');
const axe = async (page: Page) => (await new AxeBuilder({ page }).analyze()).violations.map(v => `${v.id}: ${v.nodes.map(n => n.target).join(' ')}`);
async function turn(page: Page, text: string) {
    const before = await page.getByTestId('message').count();
    await box(page).fill(text);
    await page.getByRole('button', { name: 'Send' }).click();
    await expect(page.getByTestId('message')).toHaveCount(before + 2, { timeout: 15_000 });
}
/** Nothing sticks out sideways, and everything one can press is big enough and on the screen. */
async function fits(page: Page) {
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
    const small = await page.evaluate(() => [...document.querySelectorAll('button, a, select, textarea')].filter(e => e.checkVisibility()).map(e => ({ e, r: e.getBoundingClientRect() }))
        .filter(({ r }) => r.height < 43.5 || r.width < 43.5 || r.left < -0.5 || r.right > innerWidth + 0.5).map(({ e, r }) => `${e.textContent || e.id} ${Math.round(r.width)}x${Math.round(r.height)}`));
    expect(small).toEqual([]);
}

for (const [name, width, height] of [['desk', 1440, 900], ['open fold', 824, 618], ['phone', 390, 844], ['cover', 390, 560], ['narrowest', 320, 640]] as const) {
    test(`${name} ${width}x${height}: a turn, every panel, no sideways scrolling, no axe finding`, async ({ page }) => {
        await page.setViewportSize({ width, height });
        await signIn(page);
        await newStory(page, `Room ${name}`, true);
        await fits(page); expect(await axe(page)).toEqual([]);
        await turn(page, 'I take the mug.');
        expect(await page.getByRole('region', { name: 'Story' }).evaluate(e => e.clientHeight)).toBeGreaterThan(height * 0.45);
        const wide = width >= 1000;
        for (const tool of ['Scene', 'Modules', 'Reading']) {
            if (wide) await page.getByRole('button', { name: tool, exact: true }).click();
            else { await page.getByRole('button', { name: 'More' }).click(); await page.locator('.panel').getByRole('button', { name: tool, exact: true }).click(); }
            await expect(page.getByRole('heading', { name: tool, exact: true })).toBeFocused();
            await fits(page); expect(await axe(page)).toEqual([]);
            // Beside the story there is no need to stop it; over it, it cannot be reached by accident.
            expect(await page.locator('main').evaluate(e => (e as HTMLElement).inert)).toBe(!wide);
            await page.keyboard.press('Escape');
            await expect(page.locator('.panel')).toHaveCount(0);
        }
    });
}

test('Back closes the panel before it leaves the story, a reload keeps it, and focus goes back to what opened it', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await signIn(page); await newStory(page, 'Back');
    const url = page.url(), scene = page.getByRole('navigation', { name: 'Story', exact: true }).getByRole('button', { name: 'Scene' });
    await scene.focus(); await page.keyboard.press('Enter');
    await expect(page.getByRole('heading', { name: 'Scene' })).toBeVisible();
    await page.reload();
    await expect(page.getByRole('heading', { name: 'Scene' })).toBeVisible();
    await page.goBack();
    await expect(page.locator('.panel')).toHaveCount(0);
    expect(page.url()).toBe(url);
    await scene.focus(); await page.keyboard.press('Enter'); await page.keyboard.press('Escape');
    await expect(scene).toBeFocused();
    await page.goBack();
    await expect(page.getByRole('heading', { name: 'Your stories' })).toBeVisible();
});

test('keyboard: Enter sends, Shift+Enter does not, and choosing a word does not; the full page keeps the same box and caret', async ({ page }) => {
    await signIn(page); await newStory(page, 'Keys');
    await box(page).focus();
    await page.keyboard.type('One'); await page.keyboard.press('Shift+Enter'); await page.keyboard.type('two');
    await expect(box(page)).toHaveValue('One\ntwo');
    await box(page).dispatchEvent('keydown', { key: 'Enter', keyCode: 229, isComposing: true, bubbles: true });
    await expect(page.getByTestId('sent')).toHaveCount(0); await expect(page.getByTestId('pending')).toHaveCount(0);
    await box(page).evaluate((e: HTMLTextAreaElement) => { e.setSelectionRange(2, 5); (window as any).same = e; });
    await page.getByRole('button', { name: 'Write on the full page' }).click();
    await expect(box(page)).toBeFocused();
    expect(await box(page).evaluate((e: HTMLTextAreaElement) => [e === (window as any).same, e.selectionStart, e.selectionEnd, e.clientHeight > innerHeight / 2])).toEqual([true, 2, 5, true]);
    await page.setViewportSize({ width: 390, height: 560 }); // folded while writing
    expect(await box(page).evaluate((e: HTMLTextAreaElement) => [e === (window as any).same, e.selectionStart, e.selectionEnd, document.activeElement === e])).toEqual([true, 2, 5, true]);
    await page.keyboard.press('Escape');
    await page.keyboard.press('Control+End'); await page.keyboard.press('Enter');
    await expect(page.getByTestId('message')).toHaveCount(2, { timeout: 15_000 });
    await expect(page.getByTestId('turn-state')).toHaveText('Saved');
    await expect(page.getByTestId('announce')).toHaveText('The reply is finished and saved.');
});

test('touch: Enter starts a new line and Send sends', async ({ browser }) => {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
    const page = await ctx.newPage();
    await signIn(page); await newStory(page, 'Touch');
    await box(page).tap(); await page.keyboard.type('One'); await page.keyboard.press('Enter'); await page.keyboard.type('two');
    await expect(box(page)).toHaveValue('One\ntwo');
    await page.getByRole('button', { name: 'Send' }).tap();
    await expect(page.getByTestId('message')).toHaveCount(2, { timeout: 15_000 });
    await ctx.close();
});

test('someone reading further up stays there while a reply is written, a panel opens and the window changes', async ({ page }) => {
    test.setTimeout(60_000);
    await page.setViewportSize({ width: 1100, height: 500 });
    await signIn(page); await newStory(page, 'Long');
    for (let i = 1; i <= 4; i++) await turn(page, `Turn ${i}. ${'I look around the harbor and take my time. '.repeat(12)}`);
    const read = page.getByRole('region', { name: 'Story' });
    await box(page).fill('One more.'); await page.getByRole('button', { name: 'Send' }).click();
    await expect(page.getByTestId('pending')).toBeVisible();
    await read.evaluate(e => { e.scrollTop = e.scrollHeight / 3; });
    /** The line at the top edge and how far into it the edge is. */
    const at = () => read.evaluate(e => { const top = e.getBoundingClientRect().top; for (const l of e.querySelectorAll<HTMLElement>('[data-line]')) { const r = l.getBoundingClientRect(); if (r.bottom > top) return { id: l.dataset['line'], part: (top - r.top) / r.height }; } return null; });
    await expect(page.getByRole('button', { name: /Jump to latest/ })).toBeVisible();
    const before = (await at())!;
    const still = async () => { await expect.poll(async () => { const n = (await at())!; return n.id === before.id && Math.abs(n.part - before.part) < 0.05; }).toBe(true); };
    await expect(page.getByRole('button', { name: 'New below. Jump to latest' })).toBeVisible();
    await still();
    await expect(page.getByTestId('message')).toHaveCount(10, { timeout: 15_000 });
    await still();
    await page.getByRole('button', { name: 'Scene', exact: true }).click(); await still();
    await page.setViewportSize({ width: 600, height: 700 }); await still();
    await page.setViewportSize({ width: 1100, height: 500 }); await still();
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: /Jump to latest/ }).click();
    await expect.poll(() => read.evaluate(e => e.scrollHeight - e.scrollTop - e.clientHeight)).toBeLessThan(3);
});

test('another account in this browser sees nothing of the first, in any tab; each finds its own draft again', async ({ page }) => {
    await signIn(page); await newStory(page, 'Mine alone');
    await box(page).fill('Only for me.');
    const tab2 = await page.context().newPage();
    await tab2.goto(page.url());
    await expect(box(tab2)).toHaveValue('Only for me.');
    await page.getByRole('button', { name: /Sign out/ }).click();
    await expect(page.getByRole('heading', { name: 'Sign in to Continuum' })).toBeVisible();
    await expect(tab2.getByRole('heading', { name: 'Sign in to Continuum' })).toBeVisible(); // told, without being touched
    await expect(tab2.getByText('Mine alone')).toHaveCount(0);
    await signIn(page, 'Blair');
    await expect(tab2.getByRole('heading', { name: 'Story not found' })).toBeVisible();
    await expect(page.getByText('Mine alone')).toHaveCount(0);
    expect(await tab2.locator('body').innerText()).not.toContain('Only for me.');
    await page.getByRole('button', { name: 'Sign out' }).click();
    await signIn(page);
    await expect(box(tab2)).toHaveValue('Only for me.');
});

test('a session that ended: back to signing in, and then to the same story with the draft', async ({ page }) => {
    await signIn(page); await newStory(page, 'Ended');
    await box(page).fill('Half a thought');
    await page.context().clearCookies();
    await page.getByRole('button', { name: 'Send' }).click();
    await expect(page.getByText('Your session ended.')).toBeVisible();
    await page.getByLabel('Name').fill('Alex'); await page.getByLabel('Password').fill('Alex long password');
    await page.getByRole('button', { name: 'Sign in' }).click();
    await expect(page.getByRole('heading', { name: 'Ended' })).toBeVisible();
    await expect(box(page)).toHaveValue('Half a thought');
});

test('every colour theme passes axe with the story, a panel and the voices on screen; the choice stays', async ({ page }) => {
    test.setTimeout(60_000);
    await signIn(page); await newStory(page, 'Themes', true);
    await turn(page, 'I say "hello" and *wave*.');
    await expect(page.locator('.quote').first()).toHaveText('"hello"');
    expect(await page.getByTestId('message').first().textContent()).toBe('YouI say "hello" and *wave*.');
    await page.getByRole('button', { name: 'Reading', exact: true }).click();
    for (const t of ['Graphite', 'AMOLED', 'Light', 'Contrast', 'WarmPaper', 'Monochrome']) {
        await page.getByLabel('Colours').selectOption(t);
        expect(await axe(page), t).toEqual([]);
    }
    await page.getByLabel('Text size').selectOption('32');
    await fits(page);
    await page.reload();
    await expect(page.getByLabel('Colours')).toHaveValue('Monochrome');
    expect(await page.evaluate(() => document.documentElement.dataset['theme'])).toBe('Monochrome');
});

test('Home: a story saved to this device comes back as a new one; a damaged file is refused; a backup of everything', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await signIn(page); await newStory(page, 'Keep me', true);
    await turn(page, 'I say "hello".');
    await page.goto('/');
    const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('link', { name: 'Save a copy of Keep me', exact: true }).first().click()]);
    expect(download.suggestedFilename()).toMatch(/^Keep me 20\d\d-\d\d-\d\d\.json$/);
    const text = await readFile((await download.path())!, 'utf8'), file = (name: string, t: string) => ({ name, mimeType: 'application/json', buffer: Buffer.from(t) });
    await page.getByLabel('Story file').setInputFiles(file('bad.json', text.replace('hello', 'jello')));
    await page.getByRole('button', { name: 'Restore as a new story' }).click();
    await expect(page.getByRole('alert')).toContainText('damaged');
    await page.getByLabel('Story file').setInputFiles(file('good.json', text));
    await page.getByRole('button', { name: 'Restore as a new story' }).click();
    await expect(page.getByText('Restored: 1 turn, 1 branch.')).toBeVisible();
    await page.getByRole('button', { name: 'Back up now' }).click();
    await expect(page.getByTestId('last-backup')).toContainText('Last backup: ');
    await fits(page); expect(await axe(page)).toEqual([]);
    await page.getByRole('button', { name: 'Open Keep me (copy)' }).click();
    await expect(page.getByTestId('message').first()).toHaveText('YouI say "hello".');
    await page.getByRole('button', { name: 'Scene', exact: true }).click();
    await expect(page.getByTestId('holder-mug')).toHaveText('mug: held by Robin');
});

test('Home: someone who is not an administrator is not shown backups', async ({ page }) => {
    await signIn(page, 'Blair');
    await expect(page.getByRole('heading', { name: 'Restore a story' })).toBeVisible();
    await expect(page.getByText('Backup of everything')).toHaveCount(0);
});
