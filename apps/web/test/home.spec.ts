// Home (P10.2-5): design checks 9.9A and 9.9B, Early-T02, the archive and the trash, and the sizes the design names.
import { readFile } from 'node:fs/promises';
import { test, expect, type Page } from '@playwright/test';
import { ask, axe, box, kitchen } from './play.ts';

// One after another, with an account no other test uses: Home shows whatever was played last.
test.describe.configure({ mode: 'default' });
const SIZES = [[390, 560], [420, 690], [390, 844], [824, 618], [1440, 900]] as const;
const live = (page: Page) => expect(page.getByTestId('strip-link')).toHaveText('Connected');
const signIn = async (page: Page) => { await page.goto('/'); await page.getByLabel('Name').fill('Casey'); await page.getByLabel('Password').fill('Casey long password'); await page.getByRole('button', { name: 'Sign in' }).click(); await expect(page.getByRole('heading', { name: 'Your stories' })).toBeVisible(); };
const row = (page: Page, title: string) => page.getByTestId('story').filter({ has: page.getByRole('link', { name: title, exact: true }) });
const more = async (page: Page, title: string) => { await row(page, title).getByText('More', { exact: true }).click(); return row(page, title); };
const story = (page: Page) => page.url().split('/').at(-1)!;

test('9.9A: closed in the middle of a turn on a small screen and opened again on a larger one: the same passage, words and branch, and nothing written', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 560 }); const k = await kitchen(page, 'Harbor lights', [], 'Casey');
    for (let i = 0; i < 6; i++) { await box(page).fill(`I walk on, step ${i}. ${'The rain keeps falling on the quay. '.repeat(6)}`); await page.getByRole('button', { name: 'Send' }).click(); await expect(page.getByTestId('message')).toHaveCount(2 * i + 2, { timeout: 15_000 }); }
    await k.change('/forks', { atSeq: Number(/^s(\d+)/.exec((await k.view()).head)![1]), makeCurrent: true }); await page.reload(); await live(page);
    const fourth = page.getByTestId('message').nth(4); await fourth.evaluate(e => e.scrollIntoView({ block: 'start' })); await page.waitForTimeout(400); await box(page).fill('I turn back and'); const was = await k.view();
    await page.goto('/'); const on = page.getByRole('region', { name: 'Harbor lights' }); await expect(on).toContainText('You are Sam · Kitchen · Mon, Mar 2, 3:01 PM'); await expect(on).toContainText('2 in all'); await expect(on.getByTestId('kept-draft')).toBeVisible(); await expect(on).toContainText('Saved ');
    await page.setViewportSize({ width: 824, height: 618 }); await on.getByRole('button', { name: 'Resume' }).click(); await live(page);
    await expect(box(page)).toHaveValue('I turn back and'); await expect(fourth).toBeInViewport(); const now = await k.view(); expect([now.head, now.branch.id, now.scene.at, now.messages.length]).toEqual([was.head, was.branch.id, was.scene.at, was.messages.length]);
});

test('9.9B: a file of a story one has says so before anything is done; cancelled, nothing changes; restored, the first stays as it was', async ({ page }) => {
    const k = await kitchen(page, 'Twice', [], 'Casey'), was = JSON.stringify((await k.view()).world); await page.goto('/'); const r = await more(page, 'Twice');
    const [d] = await Promise.all([page.waitForEvent('download'), r.getByRole('link', { name: 'Save a copy of Twice' }).click()]), text = await readFile((await d.path())!, 'utf8'), n = (await ask(page, 'GET', '/stories')).stories.length;
    const choose = () => page.getByLabel('Story file').setInputFiles({ name: 'twice.json', mimeType: 'application/json', buffer: Buffer.from(text) }), look = page.getByTestId('file-check');
    await choose(); await expect(look).toContainText('It was saved from a story you still have: Twice. That one stays as it is.'); await expect(look).toContainText('Pictures are not in story files yet'); await page.getByRole('button', { name: 'Cancel' }).click();
    await expect(look).toHaveCount(0); expect((await ask(page, 'GET', '/stories')).stories).toHaveLength(n); expect(JSON.stringify((await k.view()).world)).toBe(was);
    await choose(); await page.getByRole('button', { name: 'Restore as a new story' }).click(); await expect(page.getByText(/^Restored: 0 turns/)).toBeVisible(); await expect(row(page, 'Twice (copy)')).toHaveCount(1); expect(JSON.stringify((await k.view()).world)).toBe(was);
    await choose(); await expect(look).toContainText('This file was restored before: Twice (copy). You would have it twice.');
});

test('Early-T02: Quick Play has everything and somebody to be; a second story can share a world, which is said before it is made', async ({ page }) => {
    await signIn(page); await page.getByRole('button', { name: 'Quick Play' }).click(); await live(page); await expect(page.locator('.strip')).toContainText('Home'); await expect(page.locator('.strip')).toContainText('9:00 AM');
    const v = await ask(page, 'GET', `/stories/${story(page)}/view`); expect(v.modules.installed.length).toBeGreaterThan(50); expect([v.scene.you.name, v.messages.length]).toEqual(['Casey', 0]);
    const start = async (title: string) => { await page.goto('/'); await page.getByLabel('New story title').fill(title); await page.getByText('Who, where, when and which world').click(); };
    await start('Bay one'); await page.getByLabel('You play').fill('Ada Birch'); await page.getByLabel('Where it begins').fill('Pier'); await page.getByLabel(/^A new shared world/).check(); await expect(page.getByRole('button', { name: 'Start story' })).toBeDisabled(); await page.getByLabel('Name of the world').fill('Bayside'); await page.getByRole('button', { name: 'Start story' }).click(); await live(page); await expect(page.locator('.strip')).toContainText('Pier');
    await start('Bay two'); await page.getByLabel(/^Only hear of a world you have/).check(); await page.getByLabel('World', { exact: true }).selectOption({ label: 'Bayside' }); await page.getByRole('button', { name: 'Start story' }).click(); await live(page); expect((await ask(page, 'GET', `/stories/${story(page)}/world`)).world).toMatchObject({ mode: 'readonly', world: { name: 'Bayside' } });
});

test('pinned, renamed, archived and back; the trash, put back, and deleting for good only with the title', async ({ page }) => {
    await kitchen(page, 'Old barn', [], 'Casey'); await page.goto('/'); let r = await more(page, 'Old barn'); await r.getByRole('button', { name: 'Pin' }).click(); await expect(page.getByRole('list', { name: 'Pinned' }).getByRole('link', { name: 'Old barn', exact: true })).toBeVisible();
    r = row(page, 'Old barn'); if (!await r.getByLabel('Title').isVisible()) await more(page, 'Old barn'); await r.getByLabel('Title').fill('New barn'); await r.getByRole('button', { name: 'Rename' }).click(); await expect(page.getByText('Renamed to New barn.')).toBeVisible();
    const open = async () => { const x = row(page, 'New barn'); if (!await x.getByLabel('Title').isVisible()) await more(page, 'New barn'); return x; };
    await (await open()).getByRole('button', { name: 'Archive' }).click(); await expect(page.getByText('New barn is under Archived.')).toBeVisible(); await expect(page.getByRole('region', { name: 'New barn' })).toHaveCount(0); await page.getByText(/^Archived \(/).click(); await (await open()).getByRole('button', { name: 'Take out of the archive' }).click(); await expect(page.getByRole('region', { name: 'New barn' })).toBeVisible();
    await (await open()).getByRole('button', { name: 'Move to trash' }).click(); await expect(row(page, 'New barn')).toHaveCount(0); await page.getByText(/^Trash \(/).click(); const t = page.getByTestId('trashed').filter({ hasText: 'New barn' }); await t.getByRole('button', { name: 'Put back' }).click(); await expect(row(page, 'New barn')).toHaveCount(1);
    await (await open()).getByRole('button', { name: 'Move to trash' }).click(); if (!await t.isVisible()) await page.getByText(/^Trash \(/).click(); await t.getByRole('button', { name: 'Delete for good' }).click(); await expect(t).toContainText('This deletes New barn: 0 turns, 1 branch. It cannot be undone here.'); await expect(t).toContainText('Backups made earlier still hold it.');
    const sure = t.locator('button.danger'); await expect(sure).toBeDisabled(); await t.getByRole('textbox').fill('New barn'); await sure.click(); await expect(page.getByText('New barn was deleted for good.')).toBeVisible(); await expect(t).toHaveCount(0); await page.reload(); await expect(row(page, 'New barn')).toHaveCount(0);
});

test('every size: Home with all of it open fits, its targets are big enough and it passes the accessibility check', async ({ page }) => {
    await kitchen(page, 'A long title that goes on for a while, about the winter when the harbour froze', [], 'Casey'); const id = story(page), extra = (await ask(page, 'POST', '/stories', { title: 'For the trash' })).id; await ask(page, 'PATCH', `/stories/${extra}`, { trashed: true }); await ask(page, 'PATCH', `/stories/${id}`, { pinned: true });
    const shots = process.env['CN2_SHOTS'];
    for (const [w, h] of SIZES) {
        await page.setViewportSize({ width: w, height: h }); await page.goto('/'); await expect(page.getByRole('heading', { name: 'Your stories' })).toBeVisible(); await expect(page.getByRole('button', { name: /^(Resume|Begin)/ })).toBeInViewport(); if (shots) await page.screenshot({ path: `${shots}/home-${w}x${h}.png` });
        await page.getByText('Who, where, when and which world').click(); await page.getByText(/^Trash \(/).click(); await page.getByTestId('trashed').first().getByRole('button', { name: 'Delete for good' }).click(); await page.getByTestId('story').first().getByText('More', { exact: true }).click();
        expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0); expect(await axe(page), `${w}`).toEqual([]);
        expect(await page.locator('main button, main a, main summary, main select').evaluateAll(all => all.filter(e => e.getClientRects().length).map(e => ({ t: e.textContent!.slice(0, 30), h: Math.round(e.getBoundingClientRect().height), w: Math.round(e.getBoundingClientRect().width) })).filter(x => x.h < 44 || x.w < 44)), `${w}`).toEqual([]);
        if (shots) await page.screenshot({ path: `${shots}/home-all-${w}x${h}.png`, fullPage: true });
    }
});
