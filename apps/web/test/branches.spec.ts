// The ways a story can go, in the browser (P10.2-1: U03, U05; Early-T06, T07, INT-06, INT-07): other replies, new words,
// older ones, branches, stopping and keeping, undoing. Nothing is thrown away, and nothing offers to continue a reply.
import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

const axe = async (page: Page) => (await new AxeBuilder({ page }).analyze()).violations.map(v => `${v.id}: ${v.nodes.map(n => n.target).join(' ')}`);
const box = (page: Page) => page.getByLabel('Your turn');
const line = (page: Page, i: number) => page.getByTestId('message').nth(i);
const panel = (page: Page) => page.locator('.panel');
const shot = async (page: Page, name: string) => { const to = process.env['CN2_SHOTS']; if (to) await page.screenshot({ path: `${to}/${name}.png` }); };
async function begin(page: Page, title: string, width = 1440, height = 900) {
    await page.setViewportSize({ width, height }); await page.goto('/');
    await page.getByLabel('Name').fill('Alex'); await page.getByLabel('Password').fill('Alex long password');
    await page.getByRole('button', { name: 'Sign in' }).click();
    await page.getByLabel('New story title').fill(title); await page.getByText('Who, where, when and which world').click(); await page.getByLabel('What it starts with').selectOption('blank');
    await page.getByRole('button', { name: 'Start story' }).click();
    await expect(page.getByTestId('strip-link')).toHaveText('Connected');
}
async function turn(page: Page, text: string) {
    const n = await page.getByTestId('message').count();
    await box(page).fill(text); await page.getByRole('button', { name: 'Send' }).click();
    await expect(page.getByTestId('message')).toHaveCount(n + 2, { timeout: 15_000 });
}
const options = async (page: Page, i: number) => { await line(page, i).getByRole('button', { name: /^Options for/ }).click(); await expect(page.getByRole('heading', { name: 'This line' })).toBeFocused(); };
const branches = async (page: Page, wide = true) => {
    if (wide) await page.getByRole('button', { name: 'Branches', exact: true }).click();
    else { await page.getByRole('button', { name: 'More' }).click(); await panel(page).getByRole('button', { name: 'Branches', exact: true }).click(); }
    await expect(page.getByTestId('branch').first()).toBeVisible();
};
async function fits(page: Page) {
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
    expect(await page.evaluate(() => [...document.querySelectorAll('button, input, textarea, summary')].filter(e => e.checkVisibility()).map(e => ({ e, r: e.getBoundingClientRect() }))
        .filter(({ r }) => r.height < 43.5 || r.width < 43.5 || r.left < -0.5 || r.right > innerWidth + 0.5).map(({ e, r }) => `${e.getAttribute('aria-label') ?? e.textContent} ${Math.round(r.width)}x${Math.round(r.height)}`))).toEqual([]);
}

for (const [name, width, height] of [['desk', 1440, 900], ['open fold', 824, 618], ['phone', 390, 844], ['cover', 390, 560], ['narrowest', 320, 640]] as const) {
    test(`another reply, ${name} ${width}x${height}: both stay, arrows go between them, the branches can be named, compared and put away`, async ({ page }) => {
        test.setTimeout(60_000);
        const wide = width >= 1000;
        await begin(page, `Ways ${name}`, width, height); await turn(page, 'I wait.');
        await options(page, 1); await fits(page); expect(await axe(page)).toEqual([]); await shot(page, `line-${name}`);
        await page.getByRole('textbox', { name: 'The reply' }).fill('Robin waits too.'); await page.getByRole('button', { name: 'Save', exact: true }).click();
        await expect(page.getByTestId('version')).toHaveCount(2); await page.keyboard.press('Escape'); await expect(line(page, 1).getByRole('button')).toBeFocused();
        await page.getByRole('button', { name: 'Alternate timeline' }).click();
        await expect(page.getByRole('group', { name: 'Reply 2 of 2' })).toBeVisible({ timeout: 15_000 });
        await expect(line(page, 1)).toContainText('Robin sets the mug down'); await expect(page.getByRole('button', { name: 'The reply after' })).toBeDisabled();
        await fits(page); expect(await axe(page)).toEqual([]); await shot(page, `replies-${name}`);
        await page.getByRole('button', { name: 'The reply before' }).focus(); await page.keyboard.press('Enter');
        await expect(line(page, 1)).toContainText('Robin waits too.'); await expect(page.getByRole('group', { name: 'Reply 1 of 2' })).toBeVisible();
        await expect(page.getByRole('button', { name: 'The reply after' })).toBeFocused();
        await branches(page, wide); await expect(page.getByTestId('branch')).toHaveCount(2); await expect(page.getByTestId('branch').first()).toContainText('you are here');
        await page.getByRole('button', { name: 'Rename: Branch 2' }).click(); await page.getByLabel('New name for Branch 2').fill('The mug'); await page.keyboard.press('Enter');
        await page.getByRole('button', { name: 'Compare: The mug' }).click(); await expect(page.getByTestId('compare')).toContainText('Robin waits too.'); await expect(page.getByTestId('compare')).toContainText('Robin sets the mug down');
        await fits(page); expect(await axe(page)).toEqual([]); await shot(page, `branches-${name}`);
        await page.getByRole('button', { name: 'Put away: The mug' }).click(); await expect(page.getByText('Put away (1)')).toBeVisible(); await expect(page.getByTestId('branch').filter({ visible: true })).toHaveCount(1);
        await page.getByText('Put away (1)').click(); await page.getByRole('button', { name: 'Go to it: The mug' }).click();
        await expect(page.getByTestId('branch').filter({ hasText: 'you are here' })).toContainText('The mug'); await expect(page.getByText(/^Put away \(/)).toHaveCount(0);
        await page.keyboard.press('Escape'); await expect(line(page, 1)).toContainText('Robin sets the mug down');
    });
}

test('INT-06, Early-T07: an earlier line in new words, here and on a new branch; the first branch, its lines, older words and the draft are all still there', async ({ page }) => {
    test.setTimeout(60_000);
    await begin(page, 'Fork and restore'); await turn(page, 'One.'); await turn(page, 'Two.');
    await box(page).fill('Not sent yet');
    await options(page, 1); await expect(page.locator('#edit-after')).toContainText('The 2 lines after it stay as they are');
    // Half-written words are kept when the panel closes.
    await page.getByRole('textbox', { name: 'The reply' }).fill('Robin yawns.'); await page.keyboard.press('Escape'); await options(page, 1); await expect(page.getByRole('textbox', { name: 'The reply' })).toHaveValue('Robin yawns.');
    await page.getByRole('button', { name: 'Save on a new branch' }).click();
    await expect(page.getByTestId('message')).toHaveCount(2); await expect(line(page, 1)).toContainText('Robin yawns.'); await expect(box(page)).toHaveValue('');
    await expect(page.getByRole('group', { name: 'Text kept for you' })).toContainText('Not sent yet');
    await branches(page); await page.getByRole('button', { name: 'Go to it: Branch 1' }).click();
    await expect(page.getByTestId('message')).toHaveCount(4); await expect(line(page, 1)).toContainText('Robin sets the mug down'); await expect(box(page)).toHaveValue('Not sent yet'); await page.keyboard.press('Escape');
    // Here: the lines after it stay. Then the older words again, and the last thing undone and done again.
    await options(page, 1); await page.getByRole('textbox', { name: 'The reply' }).fill('Robin nods.'); await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(line(page, 1)).toContainText('Robin nods.'); await expect(page.getByTestId('message')).toHaveCount(4);
    await page.getByRole('button', { name: 'Bring back: version 1' }).click(); await expect(line(page, 1)).toContainText('Robin sets the mug down'); await expect(page.getByTestId('version')).toHaveCount(3);
    await page.keyboard.press('Escape'); await page.getByRole('button', { name: 'Undo the edit' }).click(); await expect(line(page, 1)).toContainText('Robin nods.');
    await page.getByRole('button', { name: 'Edit it again' }).click(); await expect(line(page, 1)).toContainText('Robin sets the mug down');
    await page.reload(); await expect(page.getByTestId('message')).toHaveCount(4); await expect(box(page)).toHaveValue('Not sent yet');
    await branches(page); await page.getByRole('button', { name: 'Go to it: Branch 2' }).click(); await expect(line(page, 1)).toContainText('Robin yawns.'); await expect(page.getByTestId('message')).toHaveCount(2);
});

test('Early-T06, INT-07: a reply is stopped; what was written is offered as it is, once, and the next words are not lost; nothing offers to continue it', async ({ page }) => {
    test.setTimeout(60_000);
    await begin(page, 'Stopped'); await box(page).fill('I ask about the time.'); await page.getByRole('button', { name: 'Send' }).click();
    await expect(page.getByTestId('pending')).toContainText('Robin sets', { timeout: 10_000 }); await box(page).fill('And then I leave.');
    await page.getByRole('button', { name: 'Stop' }).click();
    const stopped = page.getByTestId('stopped'); await expect(stopped).toContainText('Robin sets'); await expect(stopped).toContainText('it is not in the story');
    await expect(page.getByTestId('message')).toHaveCount(0); await expect(box(page)).toHaveValue('And then I leave.'); await expect(page.getByRole('group', { name: 'Text kept for you' })).toContainText('I ask about the time.');
    await expect(page.getByRole('button', { name: /continue/i })).toHaveCount(0);
    expect(await axe(page)).toEqual([]); await shot(page, 'stopped');
    await page.reload(); await expect(stopped).toBeVisible();
    await page.getByRole('button', { name: 'Keep it as the reply' }).click();
    await expect(page.getByTestId('message')).toHaveCount(2); await expect(line(page, 0)).toContainText('I ask about the time.'); await expect(line(page, 1)).toContainText('Robin sets'); await expect(line(page, 1)).not.toContainText('reaching for her coat');
    await expect(stopped).toHaveCount(0); await expect(box(page)).toHaveValue('And then I leave.'); await expect(page.getByRole('group', { name: 'Text kept for you' })).toHaveCount(0);
    await page.getByRole('button', { name: /^Connection/ }).click();
    await page.getByText('Turn receipt', { exact: true }).click();
    await expect(page.locator('.receipt')).toContainText('unfinished reply were saved as written');
    await page.keyboard.press('Escape');
    // Another reply that is stopped: the story is as it was.
    await page.getByRole('button', { name: 'Alternate timeline' }).click(); await expect(page.getByTestId('pending')).toBeVisible(); await page.getByRole('button', { name: 'Stop' }).click();
    await expect(page.getByRole('alert')).toContainText('The story is as it was.'); await expect(page.getByTestId('message')).toHaveCount(2); await expect(box(page)).toHaveValue('And then I leave.'); await expect(page.getByRole('group', { name: /^Reply \d/ })).toHaveCount(0);
});

test('a turn taken back, a line taken out and put back; the options are one stop for Tab, the arrow keys go between them', async ({ page }) => {
    test.setTimeout(60_000);
    await begin(page, 'Taken back'); await turn(page, 'One.'); await turn(page, 'Two.');
    expect(await page.locator('.options').evaluateAll(all => all.map(e => (e as HTMLElement).tabIndex))).toEqual([-1, -1, -1, 0]);
    const at = (i: number) => line(page, i).getByRole('button');
    await at(3).focus(); await page.keyboard.press('ArrowUp'); await expect(at(2)).toBeFocused(); await page.keyboard.press('Home'); await expect(at(0)).toBeFocused(); await page.keyboard.press('ArrowUp'); await expect(at(0)).toBeFocused();
    await page.keyboard.press('ArrowDown'); await page.keyboard.press('Enter'); await expect(page.getByRole('heading', { name: 'This line' })).toBeFocused();
    await page.getByRole('button', { name: 'Take this line out' }).click(); await expect(page.getByTestId('message')).toHaveCount(4); await page.getByRole('button', { name: 'Yes, take it out' }).click();
    await expect(page.getByTestId('message')).toHaveCount(3); await expect(panel(page)).toHaveCount(0); await page.getByRole('button', { name: 'Put the line back' }).click(); await expect(page.getByTestId('message')).toHaveCount(4);
    await options(page, 2); await page.getByRole('button', { name: 'Take this turn back' }).click();
    await expect(page.getByTestId('message')).toHaveCount(2); await expect(box(page)).toHaveValue('Two.'); await expect(box(page)).toBeFocused();
    await page.reload(); await expect(box(page)).toHaveValue('Two.'); await box(page).fill('Two, but kinder.'); await page.getByRole('button', { name: 'Send' }).click(); await expect(page.getByTestId('message')).toHaveCount(4, { timeout: 15_000 });
    await branches(page); await page.getByRole('button', { name: 'Go to it: Branch 1' }).click(); await expect(line(page, 2)).toContainText('Two.'); await expect(page.getByTestId('message')).toHaveCount(4);
});

test('11-T15 unfinished reply: failed lookup retries the receipt without replaying the turn', async ({ page }) => {
    await begin(page, 'No second turn');
    let posts = 0;
    page.on('request', r => { if (r.method() === 'POST' && r.url().endsWith('/turns')) posts++; });
    await box(page).fill('I wait.');
    await page.getByRole('button', { name: 'Send' }).click();
    await expect(page.getByTestId('pending')).toContainText('Robin sets', { timeout: 10_000 });
    await box(page).fill('Next words.');
    await page.route('**/turns/*', r => r.request().method() === 'GET' ? r.abort() : r.continue());
    await page.getByRole('button', { name: 'Stop' }).click();
    const retry = page.getByRole('button', { name: 'Check unfinished reply' });
    await expect(retry).toBeVisible();
    await expect(box(page)).toHaveValue('Next words.');
    await expect(page.getByTestId('stopped')).toHaveCount(0);
    await page.unroute('**/turns/*');
    await retry.click();
    await expect(page.getByTestId('stopped')).toContainText('Robin sets');
    await expect(box(page)).toHaveValue('Next words.');
    await expect(page.getByTestId('message')).toHaveCount(0);
    expect(posts).toBe(1);
});
