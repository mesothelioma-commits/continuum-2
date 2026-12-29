// The character's phone (P10.2-3): design checks 9.3A, Early-T12, 11-T06 and 11-T08, at the sizes the design names.
import { test, expect, type Page } from '@playwright/test';
import { ask, axe, box, kitchen } from './play.ts';

const SIZES = [[390, 560], [420, 690], [390, 844], [824, 618], [1440, 900]] as const;
async function phones(page: Page, title: string, who = 'Alex') {
    const k = await kitchen(page, title, ['text', 'phone'], who), { op } = k;
    await k.change('/commands', { ops: [op('actor.create', { name: 'Jo Park' }), op('place.create', { name: 'Cellar' }, 2), op('place.move', { actor: 'Jo Park', to: 'Kitchen' })] });
    await k.change('/commands', { ops: [op('place.move', { actor: 'Jo Park', to: 'Study' }), op('text.add', { from: 'Jo Park', to: 'Sam', text: 'Are you home?' }), op('text.add', { from: 'the landlord', to: 'Sam', text: 'Rent is due' })] });
    await page.reload(); await live(page);
    return { ...k, phone: async () => (await ask(page, 'GET', `${k.at}/phone`)).phone };
}
const live = (page: Page) => expect(page.getByTestId('strip-link')).toHaveText('Connected');
const panel = (page: Page) => page.locator('.panel');
const go = async (page: Page) => {
    await live(page);
    const direct = page.locator('nav, .panel').getByRole('button', { name: /^Phone/ });
    if (!await direct.first().isVisible()) await page.getByRole('button', { name: /^More/ }).click();
    await direct.locator('visible=true').first().click(); await expect(panel(page).getByRole('heading', { name: 'Phone', exact: true })).toBeVisible();
};
const row = (page: Page, name: string) => panel(page).locator('.thing').filter({ has: page.getByText(name, { exact: true }) });
const press = (page: Page, name: string) => panel(page).getByRole('button', { name, exact: true }).click();
const words = (page: Page) => panel(page).getByLabel(/^Message to/);
const texts = (page: Page) => panel(page).getByTestId('text');

test('9.3A: a message whose answer is lost is kept, asked again and there once, at one time; the story\'s draft and the other thread are untouched', async ({ page }) => {
    const k = await phones(page, 'Lost answer'); await box(page).fill('I look out of the window.');
    await go(page); await row(page, 'the landlord').click(); await words(page).fill('On Friday'); await press(page, 'Back to the phone'); await expect(row(page, 'the landlord')).toBeFocused();
    await row(page, 'Jo Park').click(); await expect(page.locator('#thread')).toBeFocused(); await expect(texts(page)).toHaveText([/Are you home\?/]);
    // The server takes it, but no answer comes back.
    const sent: string[] = [];
    await page.route('**/world', async r => { const b = r.request().postDataJSON() as { op: string; commandId: string }; if (b.op !== 'text') return r.continue(); sent.push(b.commandId); await r.fetch(); await r.abort(); });
    await words(page).fill('Yes, come over'); await press(page, 'Send message');
    await expect(panel(page).getByText('It is not known whether it was sent.')).toBeVisible(); await expect(words(page)).toHaveValue(''); await words(page).fill('and bring the key');
    await page.reload(); await expect(panel(page).getByText('It is not known whether it was sent.')).toBeVisible(); await expect(words(page)).toHaveValue('and bring the key');
    await page.unroute('**/world'); page.on('request', r => { if (r.url().endsWith('/world') && r.postDataJSON().op === 'text') sent.push(r.postDataJSON().commandId); });
    await live(page); await press(page, 'Try again'); await expect(panel(page).getByTestId('on-its-way')).toHaveCount(0);
    await expect(texts(page)).toHaveCount(2); await expect(texts(page).last()).toContainText('Yes, come over'); await expect(texts(page).last()).toContainText('3:01 PM · sent'); expect(new Set(sent).size).toBe(1); expect(sent.length).toBeGreaterThan(1);
    const jo = (await k.phone()).threads.find((t: { who: { name: string } }) => t.who.name === 'Jo Park'); expect(jo.texts.map((t: { text: string }) => t.text)).toEqual(['Are you home?', 'Yes, come over']);
    await expect(words(page)).toHaveValue('and bring the key'); await press(page, 'Back to the phone'); await row(page, 'the landlord').click(); await expect(words(page)).toHaveValue('On Friday'); await expect(box(page)).toHaveValue('I look out of the window.');
});

test('refused: the words are back in that thread with the reason; no reception is not the app being offline', async ({ page, context }) => {
    // An open stream outlives setOffline on this machine: the test cuts it itself.
    await page.addInitScript(() => { const all: EventSource[] = [], Real = EventSource; Object.assign(window, { cut: () => all.forEach(e => { e.close(); e.dispatchEvent(new Event('error')); }), EventSource: class extends Real { constructor(u: string | URL) { super(u); all.push(this); } } }); });
    const k = await phones(page, 'Cellar'); await go(page); await row(page, 'Jo Park').click(); await expect(texts(page)).toHaveCount(1); await live(page);
    await expect.poll(async () => (await k.phone()).threads.find((t: { who: { name: string } }) => t.who.name === 'Jo Park').unread).toBe(0);
    // The signal goes while the message is on its way.
    await page.route('**/world', async r => { if (r.request().postDataJSON().op === 'text') await k.change('/commands', { ops: [k.op('phone.signal', { place: 'Kitchen', on: false })] }); await r.continue(); });
    await words(page).fill('Wait for me'); await press(page, 'Send message');
    await expect(panel(page).getByRole('alert')).toContainText('Not sent.'); await expect(words(page)).toHaveValue('Wait for me'); await expect(page.getByTestId('phone-line')).toHaveText('No reception here.');
    await expect(panel(page).getByRole('button', { name: 'Send message' })).toBeDisabled(); await expect(panel(page).getByRole('button', { name: 'Call', exact: true })).toBeDisabled(); await live(page); await expect(panel(page)).not.toContainText('This device is offline');
    await page.unroute('**/world'); await k.change('/commands', { ops: [k.op('phone.signal', { place: 'Kitchen', on: true })] }); await expect(page.getByTestId('phone-line')).toHaveCount(0);
    await context.setOffline(true); await page.evaluate(() => (window as unknown as { cut: () => void }).cut()); await expect(panel(page)).toContainText('This device is offline', { timeout: 15_000 }); await expect(page.getByTestId('phone-line')).toHaveCount(0); await words(page).fill('Wait for me there');
    await context.setOffline(false); await live(page); await expect(words(page)).toHaveValue('Wait for me there'); await press(page, 'Send message'); await expect(texts(page).last()).toContainText('Wait for me there');
});

test('Early-T12, 11-T06: a call rings, is not answered, or lasts its minutes once; words for the story wait in the box', async ({ page }) => {
    const k = await phones(page, 'Calls'); await go(page); await row(page, 'Jo Park').click(); await expect(texts(page)).toHaveCount(1); await live(page);
    await press(page, 'Call'); await expect(panel(page).getByText('Calling Jo Park')).toBeVisible(); const head = (await k.view()).head;
    await press(page, 'Go on in the story'); await expect(box(page)).toHaveValue('I call Jo Park.'); expect((await k.view()).head, 'nothing is sent by itself').toBe(head);
    await k.change('/commands', { ops: [k.op('clock.advance', { minutes: 3 })] }); if (!await panel(page).isVisible()) await go(page);
    await expect(panel(page).getByText('Calling Jo Park')).toHaveCount(0); await press(page, 'Back to the phone'); await press(page, 'Calls'); await expect(panel(page).getByTestId('call')).toHaveText([/Jo Park.*You called, no answer/]);
    await k.change('/commands', { ops: [k.op('phone.call', { from: 'Jo Park', to: 'Sam' })] }); await expect(page.getByTestId('strip-ring')).toHaveText('Jo Park is calling');
    await press(page, 'Answer'); await expect(panel(page).getByText('On the phone with Jo Park')).toBeVisible(); await expect(page.getByTestId('strip-ring')).toHaveCount(0);
    await k.change('/commands', { ops: [k.op('clock.advance', { minutes: 12 })] }); await live(page); const minute = (await k.view()).world.minute;
    await press(page, 'Hang up'); await expect(panel(page).getByTestId('call').first()).toContainText('They called, 12 min'); await page.reload(); await expect(panel(page).getByTestId('call').first()).toContainText('They called, 12 min'); await expect(panel(page).getByTestId('call')).toHaveCount(2); expect((await k.view()).world.minute).toBe(minute);
});

test('11-T08: marks for news can be off, one kind or all; the inbox stays, and so does the warning that text cannot be kept', async ({ page }) => {
    const k = await phones(page, 'Quiet', 'Harper'), nav = page.getByRole('navigation', { name: 'Story and tools' }).getByRole('button', { name: /^Phone/ });
    await expect(nav).toHaveAccessibleName(/2 unread/); await go(page); await panel(page).getByText('Marks for news').click(); await panel(page).getByLabel('Messages', { exact: true }).last().uncheck(); await expect(nav).toHaveAccessibleName('Phone');
    await k.change('/commands', { ops: [k.op('phone.call', { from: 'Jo Park', to: 'Sam' })] }); await expect(page.getByTestId('strip-ring')).toBeVisible();
    await panel(page).getByLabel('Mark news from the phone').uncheck(); await expect(page.getByTestId('strip-ring')).toHaveCount(0); await expect(panel(page).getByText('Jo Park is calling')).toBeVisible();
    await page.reload(); await expect(row(page, 'the landlord')).toContainText('1 unread'); await expect(nav).toHaveAccessibleName('Phone');
    await page.evaluate(() => { Storage.prototype.setItem = () => { throw new Error('full'); }; });
    await row(page, 'the landlord').click(); await words(page).fill('Soon'); await expect(panel(page).getByRole('alert')).toContainText('no room to keep your text');
});

test('at every size: nothing cut off sideways, every target big enough, nothing for axe; opened, written and left by keyboard', async ({ page }) => {
    const k = await phones(page, 'Phone sizes'), shots = process.env['CN2_SHOTS'];
    await k.change('/commands', { ops: Array.from({ length: 45 }, (_, i) => k.op('text.add', { from: i % 2 ? 'Sam' : 'Jo Park', to: i % 2 ? 'Jo Park' : 'Sam', text: `Message ${i + 1}${i === 44 ? ' with quite a few more words in it, so that it takes more than one line' : ''}` })) });
    const fits = async (what: string) => {
        expect(await axe(page), what).toEqual([]);
        expect(await panel(page).evaluate(e => { const b = e.querySelector('.panel-body')!; return b.scrollWidth - b.clientWidth; }), what).toBeLessThanOrEqual(0);
        expect(await panel(page).locator('button, textarea, summary').evaluateAll(es => es.filter(e => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && (r.height < 43.5 || r.width < 43.5); }).map(e => e.textContent)), what).toEqual([]);
    };
    for (const [width, height] of SIZES) {
        await page.setViewportSize({ width, height }); const at = `${width}x${height}`;
        await go(page); await expect(row(page, 'Jo Park')).toBeVisible(); await fits(`Phone ${at}`); if (shots) await page.screenshot({ path: `${shots}/phone-${at}.png` });
        await row(page, 'Jo Park').focus(); await page.keyboard.press('Enter'); await expect(page.locator('#thread')).toBeFocused(); await expect(texts(page).last()).toBeInViewport(); await expect(page.locator('#thread')).toBeInViewport(); await expect(texts(page)).toHaveCount(40);
        await live(page); await fits(`Thread ${at}`); await words(page).fill(`From ${at}`); await expect(words(page)).toBeInViewport(); if (shots) await page.screenshot({ path: `${shots}/thread-${at}.png` });
        await page.keyboard.press('Enter'); await expect(texts(page).last()).toContainText(`From ${at}`);
        await page.keyboard.press('Escape'); await expect(row(page, 'Jo Park')).toBeFocused(); await page.keyboard.press('Escape'); await expect(panel(page)).toHaveCount(0);
    }
});
