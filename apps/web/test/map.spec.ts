// The map and trips (P10.2-4): design checks 9.6A and 9.6B, the list and the drawing, and the sizes the design names.
import { test, expect, type Page } from '@playwright/test';
import { axe, box, kitchen } from './play.ts';

const SIZES = [[390, 560], [420, 690], [390, 844], [824, 618], [1440, 900]] as const;
const MORE = ['queue', 'text', 'phone', 'goal', 'schedule', 'relation', 'knowledge', 'person', 'money', 'travel', 'hours', 'floorplan'];
const live = (page: Page) => expect(page.getByTestId('strip-link')).toHaveText('Connected');
const panel = (page: Page) => page.locator('.panel');
const press = (page: Page, name: string | RegExp) => panel(page).getByRole('button', { name, exact: typeof name === 'string' }).click();
const place = (page: Page, name: string) => panel(page).getByTestId('place').filter({ has: page.getByText(name, { exact: true }) });
const go = async (page: Page) => {
    await live(page);
    const direct = page.getByRole('button', { name: 'Map', exact: true });
    if (!await direct.first().isVisible()) await page.getByRole('button', { name: /^More/ }).click();
    await direct.locator('visible=true').first().click(); await expect(panel(page).getByRole('heading', { name: 'Map', exact: true })).toBeVisible();
};
/** 9:40 PM in the flat's kitchen, the hall next door, the Harbour 0.6 miles away: twelve minutes on foot, or a $4 ride of five. A vault nobody has found. */
async function town(page: Page, title: string) {
    const k = await kitchen(page, title, MORE), { op } = k, room = (x: number) => ({ level: 'g', polygon: [[x, 0], [x + 4, 0], [x + 4, 4], [x, 4]] });
    await k.change('/commands', { ops: [op('place.create', { name: 'Old Town', sort: 'district' }, 2), op('place.create', { name: 'Flat', sort: 'apartment', parent: 'Old Town' }, 2), op('place.update', { place: 'Kitchen', parent: 'Flat', sort: 'room' }), op('place.create', { name: 'Hall', sort: 'room', parent: 'Flat' }, 2),
        op('place.create', { name: 'Harbour', sort: 'district', detail: 'Boats, and a cafe on the quay.' }, 2), op('place.create', { name: 'Vault', parent: 'Flat', hidden: true }, 2), op('place.door', { place: 'Kitchen', to: 'Hall', kind: 'archway' }), op('place.door', { place: 'Hall', to: 'Vault' })] });
    await k.change('/commands', { ops: [op('travel.map', { coords: { 'Old Town': [0, 0], Harbour: [0.6, 0] }, road: 1 }), op('travel.line', { a: 'Old Town', b: 'Harbour', by: 'rideshare', minutes: 5, cents: 400, name: 'Night ride' }), op('money.account', { name: 'Checking', owner: 'Sam', cents: 2000 }),
        op('floorplan.set', { building: 'Flat', levels: [{ id: 'g', name: 'Ground', z: 0 }], rooms: { Kitchen: room(0), Hall: room(4), Vault: room(8) }, portals: [{ kind: 'door', between: ['Kitchen', 'Hall'], at: [4, 2] }, { kind: 'door', between: ['Hall', 'Vault'], at: [8, 2] }], entrance: 'Kitchen' }), op('clock.advance', { minutes: 399 })] });
    await page.reload(); await live(page); return k;
}
const now = async (k: Awaited<ReturnType<typeof kitchen>>) => { const v = (await k.view()).scene; return [v.place.name, v.at.slice(11, 16)]; };

test('9.6A: straight into the hall; then the walk and the ride are compared, and the ride is there at 9:45 for $4', async ({ page }) => {
    const k = await town(page, 'Two ways'); await go(page); await press(page, 'Move to Hall'); await expect(panel(page).getByRole('region', { name: 'You are here' })).toContainText('Hall'); expect(await now(k)).toEqual(['Hall', '21:40']);
    await place(page, 'Harbour').click(); await expect(panel(page).locator('#place')).toBeFocused(); await expect(panel(page).getByTestId('route')).toHaveText([/Night ride 5 minutes, \$4There at 9:45 PM/, /Walk 12 minutes, freeThere at 9:52 PM/]);
    await panel(page).getByLabel('Prefer').selectOption('The cheapest'); await expect(panel(page).getByRole('radio').nth(1)).toBeChecked(); await expect(panel(page).getByRole('button', { name: 'Go: Walk, there at 9:52 PM' })).toBeVisible();
    await panel(page).getByRole('radio').nth(0).check(); await press(page, 'Go: Night ride, there at 9:45 PM'); const sure = panel(page).getByRole('group', { name: 'Before you go' }); await expect(sure).toContainText('It costs $4, paid when you leave.'); expect(await now(k)).toEqual(['Hall', '21:40']);
    await sure.getByRole('button', { name: 'Leave now' }).click(); await expect(panel(page).getByText('You are here.')).toBeVisible(); expect(await now(k)).toEqual(['Harbour', '21:45']);
    // The preference is kept for the next trip.
    await press(page, 'Back to the map'); await place(page, 'Hall').click(); await expect(panel(page).getByLabel('Prefer')).toHaveValue('cheap');
});

test('9.6B: the walk stops after four minutes; opened again it is 9:44 and eight are left, and they are walked once', async ({ page }) => {
    const k = await town(page, 'Half way'); await k.change('/commands', { ops: [k.op('place.move', { actor: 'Robin', to: 'Study' })] }); await page.reload(); await go(page); await place(page, 'Harbour').click();
    await panel(page).getByRole('radio', { name: /Walk/ }).check(); await panel(page).getByLabel('Stop after (minutes)').fill('4'); await press(page, /^Go: Walk/); const trip = panel(page).getByTestId('trip');
    await expect(trip).toContainText('4 minutes gone, 8 minutes to go. There at 9:52 PM.'); expect(await now(k)).toEqual(['On the way to Harbour', '21:44']);
    await page.reload(); await live(page); await expect(trip).toContainText('4 minutes gone, 8 minutes to go'); await expect(page.locator('.strip')).toContainText('On the way to Harbour'); await expect(place(page, 'On the way')).toHaveCount(0);
    await press(page, 'Go on'); await expect(trip).toHaveCount(0); await expect(panel(page).getByText('You are here.')).toBeVisible(); expect(await now(k)).toEqual(['Harbour', '21:52']);
});

test('who comes along is ticked, never assumed; asking them is a line for the story; terms that changed are refused and read again', async ({ page }) => {
    const k = await town(page, 'Company'); await go(page); await place(page, 'Harbour').click(); const robin = panel(page).getByRole('checkbox', { name: 'Robin' }); await expect(robin).not.toBeChecked();
    await press(page, 'Ask in the story'); await expect(box(page)).toHaveValue('“Do you want to come along to Harbour?”'); await box(page).fill('');
    await panel(page).getByRole('radio', { name: /Walk/ }).check(); await press(page, /^Go: Walk/); await expect(panel(page).getByRole('group', { name: 'Before you go' })).toContainText('Robin stays here.'); await press(page, 'Not yet');
    await robin.check(); await panel(page).getByRole('radio', { name: /Walk/ }).check(); await page.route(/\/world$/, async r => { const b = r.request().postDataJSON(); await r.continue({ postData: JSON.stringify({ ...b, minutes: 11 }) }); }, { times: 1 });
    await press(page, /^Go: Walk/); await expect(page.getByText('It is 12 minutes and free now. Look again before you leave.').first()).toBeVisible(); expect((await now(k))[1]).toBe('21:40');
    await press(page, /^Go: Walk/); await expect(panel(page).getByText('You are here.')).toBeVisible(); await expect(panel(page).getByText('Here: ')).toContainText('Robin');
});

test('the list and the drawing hold the same places, by keyboard too; a place nobody has found is nowhere in the page', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 }); await town(page, 'Plan'); const seen: string[] = []; page.on('response', async r => { if (/\/map/.test(r.url())) seen.push(await r.text().catch(() => '')); }); await go(page);
    const d = panel(page).getByTestId('drawing'); await expect(d.locator('text')).toHaveText(['Kitchen', 'Hall']); await place(page, 'Hall').focus(); await expect(d.locator('g.lit')).toHaveText('Hall');
    await d.locator('g', { hasText: 'Hall' }).click(); await expect(panel(page).locator('#place')).toHaveText('Hall'); await page.keyboard.press('Escape'); await expect(place(page, 'Hall')).toBeFocused();
    await panel(page).getByLabel('Drawing of').selectOption('The area'); await expect(d.locator('text')).toHaveText(['Harbour', 'Old Town']);
    await panel(page).getByLabel('Find a place').fill('vault'); await expect(panel(page).getByText('You know of no such place.')).toBeVisible(); await panel(page).getByLabel('Find a place').fill('old town'); await expect(panel(page).getByRole('status').filter({ hasText: 'places' })).toHaveText('3 places');
    expect(seen.length).toBeGreaterThan(0); expect(seen.join()).not.toContain('Vault'); expect(await page.content()).not.toContain('Vault');
    await press(page, 'Show the drawing'); await expect(d).toHaveCount(0); await page.reload(); await live(page); await expect(place(page, 'Hall')).toBeVisible(); await expect(d).toHaveCount(0);
});

test('every size: the map, a place and a trip fit, read well and pass the accessibility check', async ({ page }) => {
    await town(page, 'Sizes'); const shots = process.env['CN2_SHOTS'];
    const fits = async (what: string, w: number, h: number) => { expect(await panel(page).evaluate(e => { const b = e.querySelector('.panel-body')!; return b.scrollWidth - b.clientWidth; }), `${what} ${w}`).toBeLessThanOrEqual(0); expect(await axe(page), `${what} ${w}`).toEqual([]); if (shots) await page.screenshot({ path: `${shots}/map-${what}-${w}x${h}.png` }); };
    for (const [w, h] of SIZES) { await page.setViewportSize({ width: w, height: h }); await page.reload();
        // Reload restores the current panel from history. Wait for the workspace
        // before deciding whether to click its toggle, which could close it.
        await live(page);
        if (!await panel(page).isVisible()) await go(page); await expect(place(page, 'Harbour')).toBeVisible(); await fits('list', w, h); await place(page, 'Harbour').click(); await expect(panel(page).getByTestId('route')).toHaveCount(2); await press(page, /^Go: /); await fits('place', w, h); await press(page, 'Back to the map'); }
    await place(page, 'Harbour').click(); await panel(page).getByRole('radio', { name: /Walk/ }).check(); await panel(page).getByLabel('Stop after (minutes)').fill('4'); await press(page, /^Go: Walk/); await press(page, 'Leave now'); await expect(panel(page).getByTestId('trip')).toBeVisible();
    for (const [w, h] of SIZES) { await page.setViewportSize({ width: w, height: h }); await fits('trip', w, h); }
});
