// Relationships (P10.2-3): design checks 9.4A and 9.4B, someone who is not here, and the sizes the design names.
import { test, expect, type Page } from '@playwright/test';
import { axe, box, kitchen } from './play.ts';

const SIZES = [[390, 560], [420, 690], [390, 844], [824, 618], [1440, 900]] as const;
async function known(page: Page, title: string) {
    const k = await kitchen(page, title, ['queue', 'text', 'phone', 'goal', 'consent', 'relation', 'knowledge', 'person']), { op } = k;
    await k.change('/commands', { ops: [op('actor.create', { name: 'Jo Park' }), op('actor.create', { name: 'Kim' }), op('place.create', { name: 'Pier' }, 2), op('place.move', { actor: 'Jo Park', to: 'Kitchen' })] });
    await k.change('/commands', { ops: [op('place.move', { actor: 'Jo Park', to: 'Study' }), op('knowledge.add', { text: 'Jo Park plays the cello', knownBy: ['Sam'] }),
        op('relation.status', { between: ['Sam', 'Robin'], status: 'best friends' }), op('relation.first', { between: ['Sam', 'Robin'], what: 'First dance', when: 'at the fair', before: true }), op('relation.set', { from: 'Sam', to: 'Robin', summary: 'Trusts Robin with the keys', values: { trust: 71 } }), op('relation.set', { from: 'Robin', to: 'Sam', summary: 'Secretly in love', values: { attraction: 88 } }),
        op('consent.propose', { title: 'Road trip', by: 'Robin', with: ['Sam'], terms: ['Sam drives'] }), op('consent.permit', { who: 'Robin', from: 'Sam', what: 'borrow the car' }), op('consent.limit', { who: 'Sam', text: 'No filming' }), op('consent.stance', { who: 'Sam', what: 'dancing', stance: 'enjoys' }),
        op('goal.set', { who: 'Jo Park', title: 'walk the pier', needs: { with: ['Sam'], place: 'Pier' } })] });
    await k.change('/commands', { ops: [op('goal.ask', { goal: 'walk the pier', at: '2026-03-03T17:00' })] });
    await page.reload(); await live(page);
    return k;
}
const live = (page: Page) => expect(page.getByTestId('strip-link')).toHaveText('Connected');
const panel = (page: Page) => page.locator('.panel');
const go = async (page: Page) => {
    await live(page);
    const direct = page.getByRole('button', { name: 'Relationships', exact: true });
    if (!await direct.first().isVisible()) await page.getByRole('button', { name: /^More/ }).click();
    await direct.locator('visible=true').first().click(); await expect(panel(page).getByRole('heading', { name: 'Relationships', exact: true })).toBeVisible();
};
const row = (page: Page, name: string) => panel(page).locator('.thing').filter({ has: page.getByText(name, { exact: true }) });
const press = (page: Page, name: string) => panel(page).getByRole('button', { name, exact: true }).click();
const item = (page: Page, kind: 'meeting' | 'deal' | 'go-ahead', text: string) => panel(page).getByTestId(kind).filter({ hasText: text });

test('9.4A: a proposed meeting shows as proposed; a yes makes it a date, which is on the list; the conversation is one step away and Back returns', async ({ page }) => {
    await known(page, 'The pier'); await go(page);
    await expect(row(page, 'Jo Park')).toContainText('1 waiting for your answer'); await expect(panel(page)).not.toContainText('Kim'); await row(page, 'Jo Park').click(); await expect(page.locator('#tie')).toBeFocused();
    const m = item(page, 'meeting', 'walk the pier'); await expect(m).toContainText('Proposed: Tue, Mar 3, 5:00 PM, Pier'); await expect(m).toContainText('Jo Park asked you');
    await m.getByRole('button', { name: 'Yes' }).click(); await expect(m).toContainText('Agreed: Tue, Mar 3, 5:00 PM, Pier'); await expect(m.getByRole('button', { name: 'Yes' })).toHaveCount(0);
    await press(page, 'Message or call'); await expect(page.locator('#thread')).toBeFocused(); await expect(panel(page).getByTestId('text')).toContainText(/Are you free Tuesday|walk the pier/);
    await press(page, 'Back'); await expect(page.locator('#tie')).toHaveText('Jo Park'); await expect(panel(page).getByRole('button', { name: 'Message or call' })).toBeFocused();
    await press(page, 'Back'); await expect(row(page, 'Jo Park')).toBeFocused(); await expect(row(page, 'Jo Park')).toContainText('walk the pier, Tue, Mar 3, 5:00 PM'); await expect(row(page, 'Jo Park')).not.toContainText('waiting');
});

test('Back finds its place on a slow line too: the heading has the focus until the page is there, then the button does', async ({ page }) => {
    const k = await known(page, 'Slow line'); await go(page); await row(page, 'Jo Park').click(); await press(page, 'Message or call'); await expect(page.locator('#thread')).toBeFocused();
    // The story moves meanwhile, so the page has to be read again; the answer takes three seconds.
    await page.route(/\/relationships$/, async r => { await new Promise(f => setTimeout(f, 3000)); await r.continue(); }); await k.change('/commands', { ops: [k.op('clock.advance', { minutes: 1 })] }); await expect(page.locator('.strip')).toContainText('3:02 PM');
    await press(page, 'Back'); await expect(panel(page).getByRole('heading', { level: 2 })).toBeFocused(); await expect(panel(page).getByRole('button', { name: 'Message or call' })).toBeFocused({ timeout: 10_000 });
});

test('another time is an answer too: it says no to the first and is there with the new one', async ({ page }) => {
    await known(page, 'Later'); await go(page); await row(page, 'Jo Park').click(); const m = item(page, 'meeting', 'walk the pier');
    await m.getByRole('button', { name: 'Another time' }).click(); await m.getByLabel('When').fill('2026-03-04T18:00'); await m.getByRole('button', { name: 'Suggest it' }).click(); await expect(item(page, 'meeting', 'Mar 4, 6:00 PM')).toContainText('Agreed');
});

test('9.4B: stepping out of an agreement on a new branch; the first branch still has it, and its history keeps every step', async ({ page }) => {
    const k = await known(page, 'Two branches'); await go(page); await row(page, 'Robin').click(); const d = item(page, 'deal', 'Road trip');
    await expect(d).toContainText('Proposed'); await expect(d).toContainText('Sam drives'); await d.getByRole('button', { name: 'Yes' }).click(); await expect(d).toContainText('Agreed');
    const first = (await k.view()).branch.id; await k.change('/forks', { atSeq: Number(/^s(\d+)/.exec((await k.view()).head)![1]), makeCurrent: true }); await expect.poll(async () => (await k.view()).branch.id).not.toBe(first);
    await live(page); await expect(d).toContainText('Agreed'); await d.getByRole('button', { name: 'Step out of it' }).click(); await expect(d).toContainText('Withdrawn'); await expect(d.getByRole('button')).toHaveCount(0);
    await d.getByText('What happened (3)').click(); await expect(d.locator('.trail li')).toContainText(['Robin proposed it: Sam drives', 'You said yes', 'You withdrew']);
    await k.change(`/branches/${first}/current`, {}); await expect(d).toContainText('Agreed'); await expect(d.getByText('What happened (2)')).toBeVisible();
});

test('in words, not scores; nothing of how Robin feels; a go-ahead is taken back; pinned and filtered; Talk writes and does not send', async ({ page }) => {
    const sent: string[] = []; const k = await known(page, 'Friends'); page.on('response', r => { if (r.url().includes('/api/v2/') && !r.url().includes('/events')) r.text().then(t => sent.push(t), () => undefined); });
    await page.reload(); await go(page); await row(page, 'Robin').click();
    await expect(page.getByTestId('tie-status')).toHaveText(/best friends since Mon, Mar 2/); await expect(panel(page)).toContainText('Trusts Robin with the keys'); await expect(panel(page).getByTestId('fact').filter({ hasText: 'First dance' })).toContainText('at the fair');
    await expect(page.locator('body')).not.toContainText(/Secretly|71|88/); expect(sent.filter(t => /Secretly in love|attraction/.test(t))).toEqual([]);
    await item(page, 'go-ahead', 'borrow the car').getByRole('button', { name: 'Take it back: borrow the car' }).click(); await expect(item(page, 'go-ahead', 'borrow the car')).toHaveCount(0);
    await panel(page).getByRole('button', { name: 'Pin Robin' }).click(); const head = (await k.view()).head; await press(page, 'Talk'); await expect(box(page)).toHaveValue('I say to Robin: '); expect((await k.view()).head).toBe(head);
    if (!await panel(page).isVisible()) await go(page); await press(page, 'Back'); await press(page, 'Pinned'); await expect(panel(page).getByRole('list', { name: 'People you know' }).getByRole('listitem')).toHaveCount(1); await press(page, 'Here'); await expect(row(page, 'Jo Park')).toHaveCount(0);
    await page.reload(); await expect(panel(page).getByRole('button', { name: 'Here', exact: true })).toHaveAttribute('aria-pressed', 'true'); await expect(panel(page)).toContainText('No filming'); await expect(panel(page).getByText('dancing: enjoys')).toBeHidden();
});

test('someone who is not here has a page with what is in mind about them, and nothing of how they look now', async ({ page }) => {
    const k = await known(page, 'Away'); await k.change('/commands', { ops: [k.op('person.set', { who: 'Jo Park', appearance: 'a red coat', mood: 'cross' })] }); await go(page); await row(page, 'Jo Park').click(); await press(page, 'Character');
    await expect(page.locator('#person')).toHaveText('Jo Park'); await expect(panel(page)).toContainText('Not in sight now; together last Mon, Mar 2, 3:01 PM.'); await expect(panel(page).getByTestId('fact')).toHaveText([/Jo Park plays the cello/]); await expect(page.locator('body')).not.toContainText(/red coat|cross|Wearing/);
    await press(page, 'Relationship'); await expect(page.locator('#tie')).toHaveText('Jo Park'); await page.keyboard.press('Escape'); await expect(panel(page).getByRole('button', { name: 'Relationship' })).toBeFocused();
});

test('at every size: nothing cut off sideways, every target big enough, nothing for axe', async ({ page }) => {
    await known(page, 'People sizes'); const shots = process.env['CN2_SHOTS'];
    const fits = async (what: string) => {
        expect(await axe(page), what).toEqual([]);
        expect(await panel(page).evaluate(e => { const b = e.querySelector('.panel-body')!; return b.scrollWidth - b.clientWidth; }), what).toBeLessThanOrEqual(0);
        expect(await panel(page).locator('button, input, summary').evaluateAll(es => es.filter(e => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && (r.height < 43.5 || r.width < 43.5); }).map(e => e.textContent)), what).toEqual([]);
    };
    for (const [width, height] of SIZES) {
        await page.setViewportSize({ width, height }); const at = `${width}x${height}`;
        await go(page); await expect(row(page, 'Robin')).toBeVisible(); await fits(`People ${at}`); if (shots) await page.screenshot({ path: `${shots}/people-${at}.png` });
        await row(page, 'Robin').click(); await expect(item(page, 'deal', 'Road trip')).toBeVisible(); await panel(page).getByText('What happened (1)').click(); await fits(`Robin ${at}`); if (shots) await page.screenshot({ path: `${shots}/tie-${at}.png` });
        await page.goBack(); await row(page, 'Jo Park').click(); await panel(page).getByRole('button', { name: 'Another time' }).click(); await fits(`Jo ${at}`); if (shots) await page.screenshot({ path: `${shots}/meeting-${at}.png` });
        await page.keyboard.press('Escape'); await page.keyboard.press('Escape'); await expect(panel(page)).toHaveCount(0);
    }
});
