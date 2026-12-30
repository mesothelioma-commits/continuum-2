// How the story looks, and that it follows the account (P10.4-1: U13, Early-T19, Early-T20, 11-T09). Each test has an
// account of its own: what it chooses would be the others' look as well.
import { test, expect, type Page } from '@playwright/test';
import { ask, axe, box, kitchen } from './play.ts';

const panel = (page: Page) => page.locator('.panel');
const open = async (page: Page) => { await expect(page.getByTestId('strip-link')).toHaveText('Connected'); if (await panel(page).getByRole('heading', { name: 'Reading', level: 2 }).isVisible()) return; await page.keyboard.press('Control+k'); const find = page.getByRole('dialog', { name: 'Find or do' }); await find.getByRole('combobox').fill('Reading'); await find.getByRole('combobox').press('Enter'); await expect(panel(page).getByRole('heading', { name: 'Reading', level: 2 })).toBeVisible(); };
const voice = (page: Page, v: string) => panel(page).getByTestId(`voice-${v}`);
const pick = (page: Page, v: string, name: string) => voice(page, v).getByRole('combobox', { name, exact: true });
const say = async (page: Page, text: string) => { const n = await page.getByTestId('message').count(); await box(page).fill(text); await page.getByRole('button', { name: 'Send' }).click(); await expect(page.getByTestId('message')).toHaveCount(n + 2, { timeout: 15_000 }); };
const look = (page: Page, at: string) => page.getByTestId('message').first().locator(at).first().evaluate(e => { const c = getComputedStyle(e); return [c.color, c.fontSize, c.fontStyle, c.fontWeight, c.fontFamily.split(',')[0]]; });
const theme = (page: Page) => page.evaluate(() => document.documentElement.dataset['theme']);
const chosen = async (page: Page) => (await ask(page, 'GET', '/me/preferences')).chosen;
const signIn = async (page: Page, who: string) => { await page.goto('/'); await page.getByLabel('Name').fill(who); await page.getByLabel('Password').fill(`${who} long password`); await page.getByRole('button', { name: 'Sign in' }).click(); await expect(page.getByRole('heading', { name: 'Your stories' })).toBeVisible(); };
const TEXT = 'I wait. "Five more minutes," I say. *I sit down.*';

test('Early-T19: only the voice that is chosen changes, the words do not; it is so after a reload and on another device', async ({ page, browser }) => {
    const k = await kitchen(page, 'Voices', [], 'Kai'); await say(page, TEXT); const line = page.getByTestId('message').first();
    const was = { told: await look(page, '.prose'), said: await look(page, '.quote'), done: await look(page, '.action') };
    await open(page); await voice(page, 'speech').locator('summary').click();
    await pick(page, 'speech', 'Size').selectOption('125'); await pick(page, 'speech', 'Slanted').selectOption('true'); await pick(page, 'speech', 'Letters').selectOption('typed'); await voice(page, 'speech').getByLabel('Colour').fill('#ffcc88');
    const said = await look(page, '.quote'); expect(said[0]).toBe('rgb(255, 204, 136)'); expect(parseFloat(said[1]!)).toBeCloseTo(parseFloat(was.said[1]!) * 1.25, 1); expect(said[2]).toBe('italic'); expect(said[4]).toBe('ui-monospace');
    expect(await look(page, '.prose')).toEqual(was.told); expect(await look(page, '.action')).toEqual(was.done);
    await voice(page, 'narration').locator('summary').click(); await pick(page, 'narration', 'Bold').selectOption('true'); await pick(page, 'narration', 'Size').selectOption('150');
    expect((await look(page, '.prose'))[3]).toBe('700'); expect(await look(page, '.quote')).toEqual(said); expect(await look(page, '.action')).toEqual(was.done);
    await expect(line.locator('.mark').first()).toBeHidden(); await panel(page).getByLabel('Show the asterisks round actions').check(); await expect(line.locator('.mark').first()).toBeVisible();
    expect(await line.textContent()).toContain(TEXT); expect((await k.view()).transcript?.[0]?.text ?? TEXT).toBe(TEXT);
    await expect.poll(async () => (await chosen(page)).marks).toBe(true);
    await page.reload(); await expect(page.locator('.quote').first()).toBeVisible(); expect(await look(page, '.quote')).toEqual(said);
    // Another device, with a text size of its own.
    const other = await (await browser.newContext({ baseURL: 'http://127.0.0.1:5290' })).newPage(); await signIn(other, 'Kai'); await other.goto(`/stories/${k.story}`); await expect(other.locator('.quote').first()).toHaveCSS('color', 'rgb(255, 204, 136)'); expect(await look(other, '.quote')).toEqual(said);
    await open(other); await other.getByRole('combobox', { name: /^Text size/ }).selectOption('26'); await voice(other, 'speech').locator('summary').click(); await voice(other, 'speech').getByRole('button', { name: '“Speech” as standard' }).click();
    await expect.poll(async () => (await chosen(other)).voices.speech).toEqual({}); await page.reload(); await expect(page.locator('.quote').first()).toBeVisible(); await expect.poll(() => look(page, '.quote')).toEqual(was.said); expect((await look(page, '.prose'))[3]).toBe('700');
    await other.context().close();
});

test('a colour that is hard to read says so and can be taken back; the choice is made by keyboard; the look is on Home too and goes at signing out', async ({ page }) => {
    await kitchen(page, 'Contrast', [], 'Lane'); await open(page); await panel(page).getByLabel('Colours').selectOption('Light');
    const s = voice(page, 'action'); await s.locator('summary').focus(); await page.keyboard.press('Enter'); await expect(s.getByLabel('Colour')).toBeVisible();
    await s.getByLabel('Colour').fill('#dddddd'); await expect(s.getByRole('status')).toContainText('Hard to read on this background');
    await s.getByRole('button', { name: 'Colour of the theme' }).click(); await expect(s.getByRole('status')).toHaveCount(0);
    expect((await chosen(page)).theme).toBeUndefined();
    await page.goto('/library'); await expect.poll(() => theme(page)).toBe('Light'); await page.goto('/'); await expect.poll(() => theme(page)).toBe('Light');
    await page.reload(); await expect.poll(() => theme(page)).toBe('Light');
    await page.getByRole('button', { name: 'Sign out' }).click(); await expect(page.getByRole('heading', { name: 'Sign in to Continuum' })).toBeVisible(); expect(await theme(page)).not.toBe('Light');
});

test('the same account can use AMOLED on a phone and Graphite on desktop, with separate choices for another account', async ({ page, browser }) => {
    const k = await kitchen(page, 'Colours', [], 'PhoneReader');
    const colours = (p: Page) => panel(p).getByLabel('Colours, this device');
    await open(page);
    await colours(page).selectOption('Graphite');
    const mobile = await browser.newContext({ baseURL: 'http://127.0.0.1:5290', viewport: { width: 390, height: 844 }, hasTouch: true });
    try {
        const phone = await mobile.newPage();
        await signIn(phone, 'PhoneReader');
        await phone.goto(`/stories/${k.story}`); await open(phone);
        await expect(colours(phone)).toHaveValue('system');
        await colours(phone).selectOption('AMOLED');
        await panel(phone).getByLabel('Line spacing').selectOption('1.75');
        await expect.poll(async () => (await chosen(phone)).leading).toBe(1.75);
        await page.reload(); await open(page);
        await expect(colours(page)).toHaveValue('Graphite');
        await expect(panel(page).getByLabel('Line spacing')).toHaveValue('1.75');
        await phone.reload(); await open(phone);
        await expect(colours(phone)).toHaveValue('AMOLED');
        expect((await chosen(phone)).theme).toBeUndefined();
    } finally { await mobile.close(); }
    const signOut = async () => {
        await page.goto('/');
        await page.getByRole('button', { name: 'Sign out' }).click();
        await expect(page.getByRole('heading', { name: 'Sign in to Continuum' })).toBeVisible();
    };
    await signOut();
    await kitchen(page, 'Second account', [], 'DeskReader'); await open(page);
    await expect(colours(page)).toHaveValue('system');
    await colours(page).selectOption('Light');
    await signOut();
    await signIn(page, 'PhoneReader');
    await expect.poll(() => theme(page)).toBe('Graphite');
});

async function playerLayout(container: ReturnType<Page['locator']>) {
    const player = container.locator('.line.player').last();
    await expect(player).toHaveCSS('border-right-width', '3px');
    await expect(player).toHaveCSS('border-left-width', '0px');
    for (const edge of ['top', 'bottom']) {
        await expect(player).toHaveCSS(`margin-${edge}`, '48px');
        await expect(player).toHaveCSS(`border-${edge}-width`, '1px');
        await expect(player).toHaveCSS(`padding-${edge}`, '16px');
    }
}

test('Early-T20: marks are drawn right while a reply comes in and after; what is escaped or unfinished stays as it is written', async ({ page }) => {
    await kitchen(page, 'Marks', [], 'Marlo');
    await say(page, '**Listen**, "she *really* left," and \\*nothing\\* about `*code*` or 2 * 3. *An open end');
    const mine = page.getByTestId('message').first(); await expect(mine.locator('.strong')).toHaveText('**Listen**'); await expect(mine.locator('.quote .action')).toHaveText('*really*'); await expect(mine.locator('.action')).toHaveCount(1); await expect(mine.locator('.code')).toHaveText('`*code*`');
    await expect(mine).toContainText('\\*nothing\\*'); await expect(mine).toContainText('*An open end');
    await playerLayout(page.locator('.read-area'));
    const gap = await mine.evaluate(el => el.nextElementSibling!.getBoundingClientRect().top - el.getBoundingClientRect().bottom);
    expect(gap).toBeGreaterThanOrEqual(48);
    // A quotation that is still open is plain; closed, it is speech. The words before it stay.
    await box(page).fill('Go on.'); await page.getByRole('button', { name: 'Send' }).click(); const p = page.getByTestId('pending');
    await expect(p).toContainText('"Five', { timeout: 10_000 }); await playerLayout(p); expect(await p.locator('.quote').count()).toBeLessThanOrEqual(1); await expect(page.getByTestId('message')).toHaveCount(4, { timeout: 15_000 });
    const separation = await page.getByTestId('message').nth(2).evaluate(el => {
        const rect = el.getBoundingClientRect();
        return [rect.top - el.previousElementSibling!.getBoundingClientRect().bottom,
            el.nextElementSibling!.getBoundingClientRect().top - rect.bottom];
    });
    expect(Math.min(...separation)).toBeGreaterThanOrEqual(48);
    await expect(page.getByTestId('message').last().locator('.quote')).toHaveText('"Five minutes, then we go,"');
});

test('a layout that makes no sense is the standard one, with the draft kept; a choice made without the server is sent later, over what came meanwhile', async ({ page }) => {
    await kitchen(page, 'Odd', [], 'Noel'); await box(page).fill('A draft that stays.');
    await ask(page, 'PATCH', '/me/preferences', { theme: 'Plaid', strip: ['nowhere'], pins: ['x', 'x'], leading: 2 });
    await page.reload(); await expect(box(page)).toHaveValue('A draft that stays.'); await expect(page.locator('.strip button')).toHaveCount(5); await expect(page.getByTestId('strip-reviews')).toHaveText('Review log'); await open(page); await expect(panel(page).getByLabel('Colours')).toHaveValue('system'); await expect(panel(page).getByLabel('Line spacing')).toHaveValue('2');
    await page.route('**/me/preferences', r => (r.request().postData()?.includes('1.75') ? r.abort() : r.continue()));
    await panel(page).getByLabel('Line spacing').selectOption('1.75');
    await panel(page).getByLabel('Colours').selectOption('Contrast'); expect(await theme(page)).toBe('Contrast'); await page.reload(); await expect.poll(() => theme(page)).toBe('Contrast');
    expect((await chosen(page)).theme).toBe('Plaid'); await ask(page, 'PATCH', '/me/preferences', { marks: true }); await page.unroute('**/me/preferences');
    await page.reload(); await expect.poll(async () => (await chosen(page)).leading).toBe(1.75); expect((await chosen(page)).theme).toBe('Plaid'); await open(page); await expect(panel(page).getByLabel('Show the asterisks round actions')).toBeChecked(); await expect(box(page)).toHaveValue('A draft that stays.');
    await panel(page).getByRole('button', { name: 'Back to the standard look' }).click(); await expect.poll(async () => await chosen(page)).toEqual({ theme: 'Plaid' }); await expect(panel(page).getByLabel('Colours')).toHaveValue('system');
});

test('the voices at five sizes: nothing sticks out, targets are big enough, no axe finding', async ({ page }) => {
    await kitchen(page, 'Sizes', [], 'Oakley'); await say(page, TEXT);
    for (const [w, h] of [[1440, 900], [824, 618], [390, 844], [390, 560], [320, 640]] as const) {
        await page.setViewportSize({ width: w, height: h }); await page.reload(); await open(page); for (const v of ['narration', 'speech', 'action']) await voice(page, v).locator('summary').click();
        await expect(pick(page, 'action', 'Size')).toBeVisible(); await pick(page, 'speech', 'Bold').selectOption(w === 1440 ? 'true' : 'false'); await voice(page, 'action').getByLabel('Colour').fill('#777777');
        if (process.env['CN2_SHOTS']) { await panel(page).getByRole('heading', { name: 'How the story’s voices look' }).scrollIntoViewIfNeeded(); await page.screenshot({ path: `${process.env['CN2_SHOTS']}/voices-${w}x${h}.png` }); }
        await voice(page, 'action').getByRole('button', { name: 'Colour of the theme' }).click();
        expect(await page.evaluate(() => Math.max(...[document.documentElement, ...document.querySelectorAll('.panel-body')].map(e => e.scrollWidth - e.clientWidth))), `${w}`).toBeLessThanOrEqual(0); expect(await axe(page), `${w}`).toEqual([]);
        expect(await page.locator('.panel :is(button, a, summary, select, input:not([type=checkbox]))').evaluateAll(all => all.filter(e => e.getClientRects().length).map(e => { const r = e.getBoundingClientRect(); return `${(e.textContent || e.id).slice(0, 20)} ${Math.round(r.width)}x${Math.round(r.height)}`; }).filter(x => { const [, a, b] = /(\d+)x(\d+)$/.exec(x)!; return Number(a) < 44 || Number(b) < 44; })), `${w}`).toEqual([]);
    }
});

test('11-T15 layout: save progress, a failed patch and explicit retry on one account', async ({ page }) => {
    await kitchen(page, 'A new arrangement', [], 'Linden');
    await open(page);
    const gate = Promise.withResolvers<void>();
    let attempts = 0;
    await page.route('**/me/preferences', async r => {
        if (r.request().method() !== 'PATCH' || ++attempts > 1) return r.continue();
        await gate.promise; await r.abort();
    });
    await panel(page).getByLabel('Line spacing').selectOption('1.75');
    await expect(panel(page)).toContainText('Saving reading settings');
    gate.resolve();
    await expect(panel(page)).toContainText('Waiting to save');
    await panel(page).getByRole('button', { name: 'Retry saving' }).click();
    await expect(panel(page)).toContainText('Reading settings saved');
    expect(attempts).toBe(2);
    expect((await chosen(page)).leading).toBe(1.75);
});

test('Reading adjusts both player margins independently and remembers them on reload', async ({ page }) => {
    await kitchen(page, 'Spacing', [], 'ReaderGap');
    await say(page, 'Look around.');
    await say(page, 'Step forward.');
    const player = page.locator('.line.player').last();
    const gaps = () => player.evaluate(el => {
        const rect = el.getBoundingClientRect();
        return [Math.round(rect.top - el.previousElementSibling!.getBoundingClientRect().bottom),
            Math.round(el.nextElementSibling!.getBoundingClientRect().top - rect.bottom)];
    });
    await open(page);
    await panel(page).getByLabel('Space above').selectOption('96');
    await expect.poll(gaps).toEqual([96, 48]);
    await panel(page).getByLabel('Space below').selectOption('16');
    await expect.poll(gaps).toEqual([96, 16]);
    await page.reload();
    await open(page);
    await expect.poll(gaps).toEqual([96, 16]);
    await panel(page).getByRole('button', { name: 'Back to the standard look' }).click();
    await expect.poll(gaps).toEqual([48, 48]);
});
