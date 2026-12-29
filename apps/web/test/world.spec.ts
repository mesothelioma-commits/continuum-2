// The world and skipping ahead (P10.2-4): design checks 9.7A and 9.7B, what is followed, and the sizes the design names.
import { test, expect, type Page } from '@playwright/test';
import { axe, box, kitchen } from './play.ts';

const SIZES = [[390, 560], [420, 690], [390, 844], [824, 618], [1440, 900]] as const;
const MORE = ['queue', 'text', 'phone', 'goal', 'schedule', 'relation', 'knowledge', 'person', 'money', 'travel', 'hours', 'calendar', 'resident', 'city'];
const CLOSED = 'Island ferry stops for repairs', FIXED = 'Island ferry back at five';
const live = (page: Page) => expect(page.getByTestId('strip-link')).toHaveText('Connected');
const panel = (page: Page) => page.locator('.panel');
const press = (page: Page, name: string | RegExp) => panel(page).getByRole('button', { name, exact: typeof name === 'string' }).click();
const matter = (page: Page, words: string) => panel(page).getByTestId('matter').filter({ hasText: words });
const go = async (page: Page, name = 'World') => {
    await live(page);
    const direct = page.getByRole('button', { name: new RegExp(`^${name}`) });
    if (!await direct.first().isVisible()) await page.getByRole('button', { name: /^More/ }).click();
    await direct.locator('visible=true').first().click(); await expect(panel(page).getByRole('heading', { name, exact: true })).toBeVisible();
};
/** 3:01 PM in Old Town; a ferry to the Island, dinner there with Robin at six, a quiz tomorrow, and a vault nobody has found. */
async function harbour(page: Page, title: string, who = 'Alex') {
    const k = await kitchen(page, title, MORE, who), { op } = k;
    await k.change('/commands', { ops: [op('place.create', { name: 'Old Town', sort: 'district' }, 2), op('place.update', { place: 'Kitchen', parent: 'Old Town', sort: 'apartment' }), op('place.create', { name: 'Island', sort: 'district' }, 2), op('place.create', { name: 'Lantern', sort: 'dining', parent: 'Island' }, 2), op('place.create', { name: 'Vault', parent: 'Old Town', hidden: true }, 2),
        op('travel.map', { coords: { 'Old Town': [0, 0], Island: [4, 0] }, road: 1 }), op('money.account', { name: 'Checking', owner: 'Sam', cents: 2000 }), op('travel.line', { a: 'Old Town', b: 'Island', by: 'ferry', minutes: 20, cents: 500, name: 'Island ferry' }), op('goal.set', { who: 'Robin', title: 'Dinner on the island', needs: { place: 'Lantern', with: ['Sam'] } }),
        op('calendar.add', { title: 'Quiz', when: 'tue', from: '19:00', to: '21:00', place: 'Lantern', about: 'Teams of four.', price: '$3' }), op('city.event', { text: 'SECRET-A light in the vault', place: 'Vault' })] });
    await k.change('/commands', { ops: [op('goal.ask', { goal: 'Dinner on the island', at: '2026-03-02T18:00' })] }); await page.reload(); await live(page);
    return { ...k, close: () => k.change('/commands', { ops: [op('city.report', { headline: CLOSED, text: 'The pump has to be changed.', as: 'announced', by: 'The ferry company', line: 'Island ferry', shut: true, starts: '2026-03-02T16:00', ends: '2026-03-02T20:00' })] }) };
}
const clock = async (k: { view: () => Promise<{ scene: { at: string } }> }) => (await k.view()).scene.at.slice(0, 16);

test('9.7A: a ferry closure marks the app once, and changes the line that is followed, the dinner and the way there', async ({ page }) => {
    const k = await harbour(page, 'Closure'); await go(page); await expect(panel(page).getByTestId('line')).toContainText('Running'); await press(page, 'Follow Island ferry'); await expect(panel(page).getByRole('button', { name: 'Follow Island ferry' })).toHaveAttribute('aria-pressed', 'true');
    await page.keyboard.press('Escape'); const at = await clock(k); await k.close(); await k.close().catch(() => undefined); const mark = page.locator('.rail, .bottom').locator('visible=true').first().locator('.news'); await expect(mark).toHaveText(/^1 piece of news touches your plans/);
    await go(page); const plans = panel(page).getByRole('region', { name: 'Touches your plans' }); await expect(plans).toContainText(CLOSED); await expect(plans).toContainText('Dinner on the island: The Island ferry is closed until 8:00 PM.'); await expect(mark).toHaveCount(0);
    await press(page, 'Following'); await expect(panel(page).getByTestId('line')).toContainText('Closes Mon, Mar 2, 4:00 PM, until Mon, Mar 2, 8:00 PM'); await expect(matter(page, CLOSED)).toHaveCount(1);
    await press(page, 'Calendar'); await expect(panel(page).getByTestId('own-date').filter({ hasText: 'Dinner' })).toContainText('The Island ferry is closed until 8:00 PM.');
    await press(page, 'Following'); await matter(page, CLOSED).click(); await expect(panel(page).locator('#matter')).toBeFocused(); await press(page, 'Show Island'); await expect(panel(page).getByTestId('route').filter({ hasText: 'Island ferry' })).toBeVisible(); await expect(panel(page)).toContainText('Island');
    // Reading took no time.
    expect(await clock(k)).toBe(at);
});

test('marks for news can be turned off: the news is there all the same, and no mark comes, also after a reload', async ({ page }) => {
    const k = await harbour(page, 'Quiet', 'Indigo'); await go(page); await panel(page).getByText('Marks for news').click(); await panel(page).getByRole('checkbox').uncheck(); await page.keyboard.press('Escape'); await k.close(); await page.reload(); await live(page);
    await expect(page.locator('.news', { hasText: 'touches your plans' })).toHaveCount(0); await go(page); await expect(panel(page).getByRole('region', { name: 'Touches your plans' })).toContainText(CLOSED);
});

test('9.7B: the correction stands first and the first report is kept below it; what is private is nowhere in the page', async ({ page }) => {
    const seen: string[] = []; page.on('response', async r => { if (/\/around/.test(r.url())) seen.push(await r.text().catch(() => '')); });
    const k = await harbour(page, 'Correction'); await k.close(); await k.change('/commands', { ops: [k.op('clock.advance', { minutes: 20 }), k.op('city.report', { headline: FIXED, about: CLOSED, change: 'correction', ends: '2026-03-02T17:00' })] }); await page.reload(); await go(page); await press(page, 'News'); await expect(panel(page).getByTestId('matter')).toHaveCount(1);
    await expect(matter(page, FIXED)).toContainText('Corrected · Announced'); await matter(page, FIXED).click(); await expect(panel(page).locator('#matter')).toHaveText(FIXED); const old = panel(page).getByTestId('versions'); await expect(old).toContainText(CLOSED); await expect(old).toContainText('Announced, by The ferry company'); await expect(old).toContainText('Mon, Mar 2, 4:00 PM to 8:00 PM'); await expect(panel(page)).toContainText('Mon, Mar 2, 4:00 PM to 5:00 PM');
    await expect(panel(page).getByRole('heading', { name: 'What it does to your plans' })).toHaveCount(0); expect(seen.length).toBeGreaterThan(0); expect(seen.join()).not.toMatch(/SECRET|Vault/); expect(await page.content()).not.toMatch(/SECRET|Vault/);
    await page.keyboard.press('Escape'); await expect(matter(page, FIXED)).toBeFocused();
});

test('a public date: a reminder lands in the calendar once, a line for the story in the box; and when nothing answers, the last known stays with a word on it', async ({ page }) => {
    const k = await harbour(page, 'Quiz'); await go(page); await press(page, 'Calendar'); const quiz = panel(page).getByTestId('date').first(); await expect(quiz).toContainText('7:00 PM to 9:00 PM'); await quiz.locator('summary').click(); await expect(quiz).toContainText('Teams of four. Price: $3');
    await expect(quiz.getByLabel('Remind me')).toHaveValue('2026-03-03T19:00'); await quiz.getByLabel('Remind me').fill('2026-03-03T17:30'); await quiz.getByRole('button', { name: 'Set the reminder' }).click(); await expect(panel(page).getByTestId('own-date').filter({ hasText: 'Quiz' })).toHaveCount(1); await expect(panel(page).getByTestId('own-date').filter({ hasText: 'Quiz' })).toContainText('Your note · 5:30 PM');
    await quiz.getByRole('button', { name: 'Write about it' }).click(); await expect(box(page)).toHaveValue('I want to go to Quiz at Lantern.');
    // Beside the story the page stays open. The next reading fails: what was read stays, and says so.
    await page.route(/\/around$/, r => r.abort()); await k.change('/commands', { ops: [k.op('clock.advance', { minutes: 5 })] }); const old = panel(page).getByRole('status').filter({ hasText: 'may be out of date' }); await expect(old).toBeVisible(); await expect(quiz).toBeVisible();
    await page.unroute(/\/around$/); await old.getByRole('button', { name: 'Try again' }).click(); await expect(old).toHaveCount(0); await expect(quiz).toBeVisible();
});

test('skipping: what goes by is said first; it arrives, the closure is over, and one can go back to before it', async ({ page }) => {
    const k = await harbour(page, 'Skip'); await go(page); await press(page, 'Skip ahead'); await expect(panel(page).locator('#matter')).toBeFocused(); await expect(panel(page).getByRole('group', { name: 'Goes by without you' })).toContainText('Dinner on the island'); await panel(page).getByRole('radio', { name: /Another time/ }).check(); await panel(page).getByLabel('Until', { exact: true }).fill('2026-03-05T10:00');
    await press(page, 'Skip to Thu, Mar 5, 10:00 AM'); await expect(panel(page).getByTestId('skipped')).toContainText('From Mon, Mar 2, 3:01 PM to Thu, Mar 5, 10:00 AM.', { timeout: 30_000 }); expect(await clock(k)).toBe('2026-03-05T10:00');
    await press(page, 'Go back to before it'); await expect.poll(() => clock(k)).toBe('2026-03-02T15:01'); await expect(page.locator('.strip')).toContainText('3:01 PM');
});

test('every size: each part, a matter and the skip fit, read well and pass the accessibility check', async ({ page }) => {
    const k = await harbour(page, 'Sizes'); await k.close(); await page.reload(); const shots = process.env['CN2_SHOTS'];
    const fits = async (what: string, w: number, h: number) => { expect(await panel(page).evaluate(e => { const b = e.querySelector('.panel-body')!; return b.scrollWidth - b.clientWidth; }), `${what} ${w}`).toBeLessThanOrEqual(0); expect(await panel(page).locator('dd').evaluateAll(all => all.filter(e => e.clientWidth < 120).length), `room for words, ${what} ${w}`).toBe(0); expect(await axe(page), `${what} ${w}`).toEqual([]); if (shots) await page.screenshot({ path: `${shots}/world-${what}-${w}x${h}.png` }); };
    for (const [w, h] of SIZES) {
        await page.setViewportSize({ width: w, height: h });
        await page.reload();
        // Navigation restores the previous panel during startup. Clicking its toggle again closes it.
        await live(page);
        if (!await panel(page).isVisible()) await go(page);
        await expect(panel(page).getByRole('heading', { name: 'World', exact: true })).toBeVisible();
        for (const part of ['Nearby', 'Calendar', 'News']) { await press(page, part); await fits(part, w, h); }
        await matter(page, CLOSED).click(); await expect(panel(page).locator('#matter')).toBeVisible(); await fits('matter', w, h); await page.keyboard.press('Escape');
        await press(page, 'Nearby'); await press(page, 'Skip ahead'); await expect(panel(page).getByRole('button', { name: /^Skip to/ })).toBeVisible(); await fits('skip', w, h); await page.keyboard.press('Escape');
    }
});
