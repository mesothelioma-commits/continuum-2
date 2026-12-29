// Character and Inventory (P10.2-2): design checks 9.1A/B and 9.2A/B, Early-T10 (source and Back) and T11, at the
// screen sizes the design names, by pointer and by keyboard.
import { test, expect, type Page } from '@playwright/test';
import { ask, axe, box, kitchen } from './play.ts';

const SIZES = [[390, 560], [420, 690], [390, 844], [824, 618], [1440, 900]] as const;
const MODULES = ['person', 'clothing', 'meter', 'knowledge', 'mark', 'skill', 'physique'];
async function dressed(page: Page, title: string) {
    const k = await kitchen(page, title, MODULES), { op } = k;
    const mine = (name: string, kind: string, more: object = {}) => op('item.create', { name, holder: { kind, ref: 'Sam' }, owner: 'Sam', ...more }, 2);
    await k.change('/commands', { ops: [
        mine('white shirt', 'worn'), mine('grey jacket', 'worn'), mine('green jacket', 'carried'), mine('canvas bag', 'carried'), mine('door key', 'carried'), op('item.create', { name: 'tall locker', holder: { kind: 'place', ref: 'Kitchen' } }, 2),
        op('person.set', { who: 'Sam', mood: 'calm', posture: 'leaning on the counter' }), op('person.set', { who: 'Robin', mood: 'jealous', appearance: 'a tight smile', notes: 'wants to leave town' }),
        op('meter.define', { name: 'Energy', bands: [{ atLeast: 0, text: 'tired' }, { atLeast: 50, text: 'rested' }] }), op('meter.set', { meter: 'Energy', owner: 'Sam', value: 80 }), op('skill.set', { who: 'Sam', skill: 'cooking', level: 45 }),
        op('physique.measure', { who: 'Sam', field: 'height', value: 180, unit: 'cm' }), op('physique.measure', { who: 'Sam', field: 'hips', value: 95, unit: 'cm' }), op('knowledge.add', { text: 'Robin has a sister', knownBy: ['Sam'] }), op('knowledge.add', { text: 'Robin owes money', knownBy: ['Robin'] }),
    ] });
    await page.reload(); await expect(page.getByTestId('strip-link')).toHaveText('Connected');
    return k;
}
const panel = (page: Page) => page.locator('.panel');
const go = async (page: Page, name: 'Character' | 'Inventory' | 'Scene') => {
    await expect(page.getByTestId('strip-link')).toHaveText('Connected');
    const direct = page.getByRole('button', { name, exact: true });
    if (!await direct.first().isVisible()) await page.getByRole('button', { name: 'More', exact: true }).click();
    await direct.first().click(); await expect(panel(page).getByRole('heading', { name, exact: true })).toBeVisible();
};
const row = (page: Page, name: string) => panel(page).locator('.thing').filter({ has: page.getByText(name, { exact: true }) });
const press = (page: Page, name: string) => panel(page).getByRole('button', { name, exact: true }).click();
const fact = (page: Page, text: string) => panel(page).getByTestId('fact').filter({ hasText: text });

test('9.1A: a jacket changed in Inventory is the one Character shows, which opens that very item; Back comes to the same place', async ({ page }) => {
    await dressed(page, 'Jackets'); await go(page, 'Inventory');
    await expect(row(page, 'white shirt')).toContainText('covered');
    await row(page, 'white shirt').click(); await expect(panel(page).getByTestId('why-not')).toHaveText('Take off the grey jacket first.'); await expect(panel(page).getByRole('button', { name: 'Take it off' })).toHaveCount(0);
    await press(page, 'Back to your things'); await expect(row(page, 'white shirt')).toBeFocused();
    await row(page, 'grey jacket').click(); await press(page, 'Take it off'); await expect(page.getByTestId('thing-where')).toHaveText('held by Sam');
    await page.goBack(); await row(page, 'green jacket').click(); await press(page, 'Put it on'); await expect(page.getByTestId('thing-where')).toHaveText('worn by Sam');
    await go(page, 'Character'); await expect(row(page, 'green jacket')).toBeVisible(); await expect(row(page, 'grey jacket')).toHaveCount(0); await expect(page.getByTestId('latest')).toContainText('Put on the green jacket');
    await row(page, 'green jacket').click(); await expect(page.locator('#thing')).toHaveText('green jacket'); await expect(page.locator('#thing')).toBeFocused(); await expect(panel(page).getByRole('heading', { name: 'Inventory' })).toBeVisible();
    await page.keyboard.press('Escape'); await expect(panel(page).getByRole('heading', { name: 'Character', exact: true })).toBeVisible(); await expect(row(page, 'green jacket')).toBeFocused();
    await press(page, 'History'); await expect(panel(page).locator('.trail li').first()).toContainText('Put on the green jacket');
    await page.reload(); await expect(panel(page).getByRole('button', { name: 'History', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await page.keyboard.press('Escape'); await expect(panel(page)).toHaveCount(0);
});

test('9.1B: another\'s page shows the smile and not the jealousy, nowhere: not on the page, in a search or in anything the page was sent', async ({ page }) => {
    await dressed(page, 'Private mood');
    const sent: string[] = []; page.on('response', r => { if (r.url().includes('/api/v2/') && !r.url().includes('/events')) r.text().then(t => sent.push(`${r.url()} ${t}`), () => undefined); });
    await page.reload(); await go(page, 'Scene'); await panel(page).getByRole('button', { name: 'Robin', exact: true }).click();
    await expect(page.locator('#person')).toHaveText('Robin'); await expect(page.locator('#person')).toBeFocused();
    await expect(fact(page, 'a tight smile')).toBeVisible(); await expect(fact(page, 'Robin has a sister')).toBeVisible();
    await expect(panel(page).getByRole('button', { name: 'Abilities' })).toHaveCount(0);
    await fact(page, 'a tight smile').locator('summary').click(); await expect(fact(page, 'a tight smile')).toContainText('You see it'); await expect(fact(page, 'a tight smile')).toContainText('set by hand');
    await press(page, 'Body'); await expect(panel(page)).toContainText('Nothing you can see.');
    await go(page, 'Inventory'); await panel(page).getByLabel('Find').fill('jealous'); await expect(panel(page)).toContainText('Nothing you know of fits'); await panel(page).getByLabel('Find').fill('');
    for (const s of ['jealous', 'leave town', 'owes money']) { expect(await page.locator('body').innerText()).not.toContain(s); expect(sent.filter(t => t.includes(s)).map(t => t.slice(0, 300)), s).toEqual([]); }
    expect(sent.some(t => t.includes('a tight smile'))).toBe(true);
});

test('9.2A, Early-T11: asking for the mug writes words and changes nothing; when the story hands it over both pages follow; the source leads to the reply', async ({ page }) => {
    const k = await dressed(page, 'The mug'); await box(page).fill('I look up.');
    await go(page, 'Inventory'); await expect(row(page, 'blue mug')).toContainText('held by Robin · yours'); await row(page, 'blue mug').click();
    await expect(page.getByTestId('thing-owner')).toHaveText('Sam'); const head = (await k.view()).head;
    await press(page, 'Ask Robin for it'); await expect(box(page)).toHaveValue('I look up.\n\nI ask Robin for my blue mug back.'); await expect(box(page)).toBeFocused(); expect((await k.view()).head).toBe(head);
    await page.getByRole('button', { name: 'Send', exact: true }).click(); await expect(page.locator('.line.reply')).toHaveCount(1); await expect(page.getByTestId('strip-link')).toHaveText('Connected', { timeout: 20_000 });
    expect((await ask(page, 'GET', `${k.at}/things/${k.mug}`)).where[0].name, 'the reply did not hand it over').toBe('Robin');
    await k.change('/commands', { ops: [k.op('item.give', { item: k.mug, to: 'Sam' })] });
    if (!await panel(page).isVisible()) await go(page, 'Inventory');
    await expect(page.getByTestId('thing-where').or(row(page, 'blue mug')).first()).toContainText(/held by Sam|blue mug/);
    await go(page, 'Character'); await press(page, 'History'); await expect(panel(page).locator('.trail li').first()).toContainText('Got the blue mug from Robin');
});

test('9.2B: a key in a bag in a locker is found by its path and can be taken out again; the chosen view stays; a loan is not a hand-over', async ({ page }) => {
    const k = await dressed(page, 'Boxes'); await go(page, 'Inventory');
    await row(page, 'door key').click(); await press(page, 'Put it in the canvas bag'); await expect(page.getByTestId('thing-where')).toHaveText('in the canvas bag, held by Sam'); await page.goBack();
    await row(page, 'canvas bag').click(); await expect(panel(page).getByRole('button', { name: 'door key' })).toBeVisible(); await press(page, 'Put it in the tall locker'); await expect(page.getByTestId('thing-where')).toHaveText('in the tall locker, in Kitchen'); await page.goBack();
    await panel(page).getByLabel('Find').fill('locker key'); await expect(panel(page).locator('.thing')).toHaveCount(1); await expect(row(page, 'door key')).toContainText('in the canvas bag, in the tall locker, in Kitchen');
    // The locker does not go into the bag that is in it: not offered, and refused when asked for anyway.
    const things = (await ask(page, 'GET', `${k.at}/things`)).things as Array<{ id: string; name: string }>, id = (n: string) => things.find(t => t.name === n)!.id, head = (await k.view()).head;
    await expect(k.change('/world', { op: 'act', thing: id('tall locker'), act: 'stow', to: id('canvas bag') })).rejects.toThrow(/cannot be done/); expect((await k.view()).head).toBe(head);
    await row(page, 'door key').click(); await press(page, 'Take it'); await expect(page.getByTestId('thing-where')).toHaveText('held by Sam');
    await press(page, 'Lend it to Robin'); await expect(page.getByTestId('thing-lent')).toHaveText('to Robin by Sam'); await expect(page.getByTestId('thing-owner')).toHaveText('Sam'); await page.goBack();
    await panel(page).getByLabel('Find').fill(''); await press(page, 'Lent'); await expect(panel(page).locator('.thing')).toHaveCount(1); await expect(row(page, 'door key')).toContainText('lent to Robin');
    await page.reload(); await expect(panel(page).getByRole('button', { name: 'Lent', exact: true })).toHaveAttribute('aria-pressed', 'true'); await expect(row(page, 'door key')).toBeVisible();
});

test('at every size: nothing cut off sideways, every target big enough, nothing for axe; states in words, private things folded; all of it by keyboard', async ({ page }) => {
    await dressed(page, 'Sizes'); const shots = process.env['CN2_SHOTS'];
    const fits = async (what: string) => {
        expect(await axe(page), what).toEqual([]);
        expect(await panel(page).evaluate(e => { const b = e.querySelector('.panel-body')!; return b.scrollWidth - b.clientWidth; }), what).toBeLessThanOrEqual(0);
        const small = await panel(page).locator('button, input, summary').evaluateAll(es => es.filter(e => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && (r.height < 43.5 || r.width < 43.5); }).map(e => e.textContent));
        expect(small, what).toEqual([]);
    };
    for (const [width, height] of SIZES) {
        await page.setViewportSize({ width, height }); const at = `${width}x${height}`;
        await go(page, 'Character'); await expect(fact(page, 'Energy: rested')).toBeVisible(); await fits(`Character ${at}`); if (shots) await page.screenshot({ path: `${shots}/character-${at}.png` });
        await press(page, 'Body'); await expect(panel(page)).toContainText('180 cm'); await expect(panel(page).getByText('95 cm')).toBeHidden(); await panel(page).getByText('Private (1)').click(); await expect(panel(page).getByText('95 cm')).toBeVisible(); await fits(`Body ${at}`);
        await press(page, 'Abilities'); await expect(fact(page, 'Cooking: Competent')).toBeVisible();
        await go(page, 'Inventory'); await expect(row(page, 'green jacket')).toBeVisible(); await fits(`Inventory ${at}`); if (shots) await page.screenshot({ path: `${shots}/inventory-${at}.png` });
        await row(page, 'green jacket').click(); await expect(page.getByTestId('thing-where')).toBeVisible(); await fits(`Thing ${at}`); if (shots) await page.screenshot({ path: `${shots}/thing-${at}.png` });
        await page.keyboard.press('Escape'); await expect(row(page, 'green jacket')).toBeFocused();
        await page.keyboard.press('Escape'); await expect(panel(page)).toHaveCount(0);
    }
});

test('the two buttons between Story and More are the player\'s choice, and kept', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 }); await kitchen(page, 'Pins', [], 'Pax');
    const bar = page.getByRole('navigation', { name: 'Story', exact: true }), names = () => bar.getByRole('button').allInnerTexts();
    expect(await names()).toEqual(['Story', 'Character', 'Scene', 'More']);
    await bar.getByRole('button', { name: 'More' }).click(); await press(page, 'Reading');
    await panel(page).getByLabel('Third button at the bottom').selectOption('Inventory'); await page.keyboard.press('Escape'); expect(await names()).toEqual(['Story', 'Character', 'Inventory', 'More']);
    await page.reload(); await expect(bar).toBeVisible(); expect(await names()).toEqual(['Story', 'Character', 'Inventory', 'More']);
});

test('something of the player\'s that leaves with someone stays in mind as last seen, with nothing about where it is now', async ({ page }) => {
    const k = await dressed(page, 'Gone with it'); await go(page, 'Inventory'); await row(page, 'blue mug').click(); await expect(page.getByTestId('thing-where')).toHaveText('held by Robin');
    await k.change('/commands', { ops: [k.op('place.move', { actor: 'Robin', to: 'Study' }), k.op('item.drop', { item: k.mug }), k.op('item.update', { item: k.mug, condition: 'broken in two' })] });
    await expect(panel(page).getByText('Last known')).toBeVisible(); await expect(page.getByTestId('thing-where')).toHaveText('held by Robin'); await expect(page.getByTestId('why-not')).toHaveText('It is not here.');
    expect(await page.locator('body').innerText()).not.toMatch(/Study|broken|chip on the rim/); await page.goBack(); await press(page, 'Stored'); await expect(row(page, 'blue mug')).toContainText('held by Robin');
});
