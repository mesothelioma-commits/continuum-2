// P10.4-1, Early-T01: the practice story, from Home to the end of its guide, with the ordinary screens and no AI.
import { test, expect, type Page } from '@playwright/test';
import { ask, axe, box } from './play.ts';

test.describe.configure({ mode: 'default' });
const SIZES = [[390, 560], [420, 690], [390, 844], [824, 618], [1440, 900]] as const;
const live = (page: Page) => expect(page.getByTestId('strip-link')).toHaveText('Connected');
const signIn = async (page: Page) => { await page.goto('/'); await page.getByLabel('Name').fill('Quinn'); await page.getByLabel('Password').fill('Quinn long password'); await page.getByRole('button', { name: 'Sign in' }).click(); await expect(page.getByRole('heading', { name: 'Your stories' })).toBeVisible(); };
const begin = async (page: Page) => { await page.getByRole('button', { name: 'Try a practice story' }).click(); await live(page); };
const guide = (page: Page) => page.getByRole('region', { name: 'Practice', exact: true }), step = (page: Page) => page.getByTestId('step');
const fix = async (page: Page) => { await page.locator('.panel').getByText('Something here is not right', { exact: true }).click(); await page.getByRole('combobox', { name: 'Where it is', exact: true }).selectOption({ label: 'In Hallway' }); await page.getByRole('button', { name: 'See what it changes' }).click(); await page.getByRole('button', { name: 'Change it' }).click(); };

for (const [w, h, name] of [[390, 560, 'closed phone'], [1440, 900, 'desk']] as const) test(`every step with the ordinary screens, ${name}; it says throughout that no AI is used`, async ({ page }) => {
    await page.setViewportSize({ width: w, height: h }); await signIn(page); await begin(page);
    const close = async () => { if (w < 1000) await page.keyboard.press('Escape'); }, show = () => page.getByRole('button', { name: 'Show me where' }).click();
    await expect(guide(page)).toContainText('Practice: no AI is used'); await expect(guide(page)).toContainText('0 of 7 steps');
    await expect(step(page)).toHaveText('Let some time pass'); await show(); if (w < 1000) await expect(page.getByTestId('step-here')).toContainText('Advance 10 minutes'); await page.getByRole('button', { name: 'Advance 10 minutes' }).click(); await expect(page.getByTestId('clock')).toContainText('3:10'); await close();
    await expect(step(page)).toHaveText('Hand something over'); await show(); await page.getByRole('button', { name: 'Hand it to Robin' }).click(); await close();
    await expect(step(page)).toHaveText('See what only Sam knows'); await show(); await page.getByRole('button', { name: 'Known', exact: true }).click(); await expect(page.locator('.panel')).toContainText('under the blue flowerpot'); await close();
    await expect(step(page)).toHaveText('Put a mistake right'); await show(); await fix(page); await expect(page.getByRole('button', { name: 'Undo it' })).toBeVisible();
    if (w < 1000) await expect(page.getByTestId('step-here')).toContainText('Undo it'); else await expect(step(page)).toHaveText('Take a change back');
    await page.getByRole('button', { name: 'Undo it' }).click(); await page.getByRole('button', { name: 'Do it again' }).click(); await close();
    await expect(step(page)).toHaveText('Take a turn'); await box(page).fill('I ask Robin about the rain.'); await page.getByRole('button', { name: 'Send' }).click(); await expect(page.getByTestId('message')).toHaveCount(2, { timeout: 30_000 }); await expect(page.getByTestId('message').last()).toContainText(/script|practice/i);
    await expect(step(page)).toHaveText('Leave and come back'); await expect(guide(page)).toContainText('6 of 7 steps'); await guide(page).getByRole('button', { name: 'Go to Home' }).click(); await page.getByRole('button', { name: /^Resume/ }).click(); await live(page);
    await expect(step(page)).toHaveText('That is all you need to begin'); await expect(guide(page)).toContainText('7 of 7 steps');
    await guide(page).getByRole('button', { name: /Hide$/ }).click(); await expect(step(page)).toHaveCount(0); await page.reload(); await live(page); await expect(step(page)).toHaveCount(0); await expect(guide(page)).toContainText('no AI is used');
    await page.getByRole('button', { name: /^Connection/ }).click(); await expect(page.getByTestId('writer')).toContainText('no AI is asked for anything');
});

test('it can be left at once: steps passed over, the guide closed, a story of one’s own has none of it', async ({ page }) => {
    await signIn(page); await begin(page); for (let i = 0; i < 7; i++) await guide(page).getByRole('button', { name: 'Skip this step' }).click(); await expect(step(page)).toHaveText('That is all you need to begin');
    await guide(page).getByRole('button', { name: 'Start a story of your own' }).click(); await page.getByRole('button', { name: 'Quick Play' }).click(); await live(page); await expect(guide(page)).toHaveCount(0);
    await page.getByRole('button', { name: /^Connection/ }).click(); await expect(page.getByTestId('writer')).toContainText('set up for trying things out');
    const v = await ask(page, 'GET', `/stories/${page.url().split('/').at(-1)!.split('?')[0]}/view`); expect(JSON.stringify(v)).not.toMatch(/Robin|umbrella|flowerpot/);
});

test('every size: the guide fits, leaves room for the story, its buttons are big enough and it passes the accessibility check', async ({ page }) => {
    await signIn(page); await begin(page); const shots = process.env['CN2_SHOTS'];
    for (const [w, h] of SIZES) {
        await page.setViewportSize({ width: w, height: h }); await expect(step(page)).toBeVisible(); if (shots) await page.screenshot({ path: `${shots}/practice-${w}x${h}.png` });
        expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0); expect(await axe(page), `${w}`).toEqual([]); await expect(box(page)).toBeInViewport();
        expect(await guide(page).getByRole('button').evaluateAll(all => all.map(e => e.getBoundingClientRect()).filter(r => r.height < 44 || r.width < 44).length), `${w}`).toBe(0);
        if (w < 1000) { await guide(page).getByRole('button', { name: 'Show me where' }).click(); await expect(page.getByTestId('step-here')).toBeVisible(); if (shots) await page.screenshot({ path: `${shots}/practice-panel-${w}x${h}.png` }); expect(await axe(page), `${w} panel`).toEqual([]); await page.keyboard.press('Escape'); }
    }
});
