// P10.4-1: a world shared by one owner's stories, from the page (join, hear, go one's own way, come back, pause, leave),
// and Home as its owner arranges it.
import { test, expect, type Page } from '@playwright/test';
import { ask, axe, box } from './play.ts';

const SIZES = [[390, 560], [420, 690], [390, 844], [824, 618], [1440, 900]] as const;
const live = (page: Page) => expect(page.getByTestId('strip-link')).toHaveText('Connected');
const signIn = async (page: Page, who: string) => { await page.goto('/'); await page.getByLabel('Name').fill(who); await page.getByLabel('Password').fill(`${who} long password`); await page.getByRole('button', { name: 'Sign in' }).click(); await expect(page.getByRole('heading', { name: 'Your stories' })).toBeVisible(); };
const make = async (page: Page, title: string, you: string) => (await ask(page, 'POST', '/stories', { title, template: 'full', start: { you, place: 'Pier', at: '2026-05-04T09:00' } })).id as string;
const panel = (page: Page) => page.locator('.panel'), press = (page: Page, name: string) => panel(page).getByRole('button', { name, exact: true }).click();
const open = async (page: Page, id: string) => { await page.goto(`/stories/${id}`); await live(page); if (!await panel(page).count()) await page.getByRole('button', { name: 'World', exact: true }).click(); await press(page, 'Share this world'); };
const small = (page: Page, where: string) => page.locator(`${where} :is(button, a, summary, select, input:not([type=radio], [type=checkbox]))`).evaluateAll(all => all.filter(e => e.getClientRects().length).map(e => ({ t: e.textContent!.slice(0, 30), r: e.getBoundingClientRect() })).filter(x => x.r.height < 43.5 || x.r.width < 43.5).map(x => x.t));

test('one owner’s two stories: joined, heard, on its own way and back, paused, left with what went out taken back', async ({ page }) => {
    await signIn(page, 'Vale'); const one = await make(page, 'Bay one', 'Ada'), two = await make(page, 'Bay two', 'Bo');
    await ask(page, 'POST', `/stories/${one}/commands`, { commandId: crypto.randomUUID(), expectedHead: (await ask(page, 'GET', `/stories/${one}/view`)).head, ops: [{ kind: 'city.event', schema: 1, payload: { text: 'A regatta fills the bay' } }] });
    await open(page, one); await expect(panel(page)).toContainText('Nothing here is heard in your other stories'); await panel(page).getByLabel('Its name').fill('Tidewater'); await panel(page).getByLabel(/^All public events since/).check(); await panel(page).getByLabel(/^What other stories call/).fill('Pier'); await press(page, 'Join this world');
    await expect(panel(page).getByRole('heading', { name: 'Tidewater' })).toBeFocused(); await expect(panel(page)).toContainText('A regatta fills the bay', { timeout: 20_000 });
    await open(page, two); await panel(page).getByRole('combobox', { name: 'World' }).selectOption({ label: 'Tidewater' }); await panel(page).getByLabel(/^Only hear of it/).check(); await press(page, 'Join this world');
    await expect(page.getByTestId('mode')).toContainText('Nothing of this story goes out'); await expect(panel(page)).toContainText('A regatta fills the bay', { timeout: 20_000 }); await expect(panel(page)).toContainText('from Pier');
    await press(page, 'Go its own way'); await expect(panel(page)).toContainText('It can come back later'); await press(page, 'Go its own way'); await expect(page.getByTestId('mode')).toContainText('It goes its own way');
    await press(page, 'See what coming back would do'); await expect(page.getByTestId('merge')).toContainText('Send out'); expect((await ask(page, 'GET', `/stories/${two}/world`)).world.mode).toBe('alternate');
    await press(page, 'Come back like this'); await expect(page.getByTestId('mode')).toContainText('What happens in public here is heard');
    await press(page, 'Pause the world'); await expect(page.getByTestId('mode')).toContainText('The world is paused'); await press(page, 'Let the world go on'); await expect(page.getByTestId('mode')).not.toContainText('paused');
    await open(page, one); await press(page, 'Leave'); await panel(page).getByLabel(/^Take back what went out/).check(); await press(page, 'Leave this world'); await expect(panel(page).getByRole('heading', { name: 'A world of its own' })).toBeFocused();
    expect((await ask(page, 'GET', `/stories/${one}/world`)).world).toBeNull(); await press(page, 'Back to World'); await expect(panel(page).getByRole('button', { name: 'Share this world' })).toBeVisible();
});

test('what does not go together is settled first; what is told is what is sent; every size fits', async ({ page }) => {
    await signIn(page, 'Reese'); const id = await make(page, 'Bay three', 'Cy'), w = await ask(page, 'POST', '/worlds', { name: 'Long Reach' }); await ask(page, 'PUT', `/stories/${id}/world`, { worldId: w.id, mode: 'alternate' });
    const head = (await ask(page, 'GET', `/stories/${id}/view`)).head, asked: unknown[] = [], line = { at: '2026-05-04T09:00:00', text: 'The ferry stops running', from: null };
    await page.route('**/world/merge', r => (r.request().method() === 'GET' ? r.fulfill({ json: { head, revision: 3, publishes: [line], arrives: [line], withdraws: [], conflicts: [{ about: 'Harbour office', mine: ['It opens'], theirs: ['It closes'], ways: ['mine', 'theirs'] }, { about: 'Berth 4', mine: ['Cy has it'], theirs: ['Pier holds it'], ways: ['theirs'] }] } }) : (asked.push(r.request().postDataJSON()), r.fulfill({ status: 412, json: { code: 'stale', message: 'The story or its world has moved on. Look again.', traceId: 'x', retryable: true } }))));
    await open(page, id); await press(page, 'See what coming back would do'); const back = panel(page).getByRole('button', { name: 'Come back like this' }); await expect(back).toBeDisabled();
    const own = panel(page).getByRole('group', { name: /Berth 4/ }); await expect(own.getByLabel(/^Keep this story/)).toBeDisabled(); await own.getByLabel(/^Take the world/).check(); await expect(back).toBeDisabled(); await panel(page).getByRole('group', { name: /Harbour office/ }).getByLabel(/^Keep this story/).check();
    const shots = process.env['CN2_SHOTS']; for (const [w, h] of SIZES) { await page.setViewportSize({ width: w, height: h }); await expect(page.getByTestId('merge')).toBeVisible(); if (shots) await page.screenshot({ path: `${shots}/shared-${w}x${h}.png` }); expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0); expect(await panel(page).locator('.panel-body').evaluate(e => e.scrollWidth - e.clientWidth)).toBeLessThanOrEqual(0); expect(await axe(page), `${w}`).toEqual([]); expect(await panel(page).getByRole('radio').evaluateAll(all => all.every(r => r.getBoundingClientRect().width <= 32 && r.parentElement!.getBoundingClientRect().height >= 44))).toBe(true); expect(await small(page, '.shared'), `${w}`).toEqual([]); }
    await back.click(); await expect(panel(page)).toContainText('Look again'); expect(asked).toEqual([{ expectedHead: head, revision: 3, settle: { 'Berth 4': 'theirs', 'Harbour office': 'mine' } }]);
});

test('Home as one arranges it follows the account; the last story opens by itself only on opening the app; the trash asks before it deletes by itself', async ({ page, browser }) => {
    await signIn(page, 'Sage'); await make(page, 'Old lane', 'Ada'); await make(page, 'High street', 'Ada'); await page.reload(); await page.getByText('Arrange this page').click();
    const heads = () => page.locator('main h2').allTextContents(), arrange = page.locator('.arrange');
    expect((await heads()).slice(0, 3)).toEqual(['High street', 'All stories', 'New story']); await arrange.getByRole('button', { name: 'Move up New story' }).click(); await arrange.getByLabel('Restore a story').uncheck();
    expect((await heads()).slice(0, 3)).toEqual(['High street', 'New story', 'All stories']); expect(await heads()).not.toContain('Restore a story');
    await arrange.getByLabel('The trash deletes a story').selectOption('30'); await expect(arrange).toContainText('without asking again'); expect((await ask(page, 'GET', '/stories')).trashDays).toBeNull(); await arrange.getByRole('button', { name: 'Delete after 30 days' }).click(); await expect(arrange.getByText('without asking again')).toHaveCount(0); expect((await ask(page, 'GET', '/stories')).trashDays).toBe(30);
    const shots = process.env['CN2_SHOTS']; for (const [w, h] of SIZES) { await page.setViewportSize({ width: w, height: h }); if (shots) { await arrange.scrollIntoViewIfNeeded(); await page.screenshot({ path: `${shots}/home-${w}x${h}.png`, fullPage: true }); } expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0); expect(await axe(page), `${w}`).toEqual([]); expect(await small(page, '.arrange'), `${w}`).toEqual([]); }
    const kept = page.waitForResponse(r => r.url().endsWith('/me/preferences') && r.request().method() === 'PATCH'); await arrange.getByLabel(/^Open the story I played last/).check(); await kept;
    await page.goto('/'); await live(page); await expect(box(page)).toBeVisible(); await page.getByRole('button', { name: 'Home', exact: true }).click(); await expect(page.getByRole('heading', { name: 'Your stories' })).toBeVisible(); await page.reload(); await expect(page.getByRole('heading', { name: 'Your stories' })).toBeVisible();
    // Another device has the same page.
    const other = await (await browser.newContext()).newPage(); await signIn(other, 'Sage'); await expect.poll(async () => (await other.locator('main h2').allTextContents()).slice(0, 3)).toEqual(['High street', 'New story', 'All stories']); await other.context().close();
    await page.goto('/?safe'); await expect(page.getByRole('heading', { name: 'Your stories' })).toBeVisible(); expect(await heads()).toContain('Restore a story');
});
