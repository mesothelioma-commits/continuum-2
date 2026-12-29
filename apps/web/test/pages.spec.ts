// The pages the character runs and their bank (P10.2-3): design checks 9.3B, 11-T07 and Early-T12, and the sizes the
// design names.
import { test, expect, type Page } from '@playwright/test';
import { axe, kitchen } from './play.ts';

const SIZES = [[390, 560], [420, 690], [390, 844], [824, 618], [1440, 900]] as const;
/** Tuesday 9:40 PM. A page with 900 followers that keeps $45 of every $185 and holds a sale for a quarter of an hour. */
async function creator(page: Page, title: string, who = 'Alex') {
    const k = await kitchen(page, title, ['queue', 'text', 'phone', 'money', 'consent', 'schedule', 'media'], who), { op } = k;
    await k.change('/commands', { ops: [op('clock.set', { at: '2026-03-03T21:40' }), op('money.account', { name: 'Checking', owner: 'Sam', cents: 125_000 }),
        op('media.outlet', { name: 'Fansite', registered: true, handle: '@sam', feePct: 4500 / 185, holdHours: 0.25, payoutAccount: 'Checking', priceCents: 1850, metrics: { followers: 900 } }),
        op('media.fans', { outlet: 'Fansite', commentRate: 0, dmPerSubDay: 0, dmPerFollowerDay: 0, shareChance: 0 }), op('media.project', { title: 'Harbor walk', stage: 'ready' }), op('media.project', { title: 'Beach day', stage: 'ready', participants: ['Sam', 'Robin'] })] });
    await page.reload(); await live(page);
    return k;
}
const live = (page: Page) => expect(page.getByTestId('strip-link')).toHaveText('Connected');
const panel = (page: Page) => page.locator('.panel');
const go = async (page: Page, app: string) => {
    await live(page);
    if (!await panel(page).isVisible()) {
        const direct = page.getByRole('button', { name: /^Phone/ });
        if (!await direct.first().isVisible()) await page.getByRole('button', { name: /^More/ }).click();
        await direct.locator('visible=true').first().click();
    }
    await panel(page).getByRole('group', { name: 'Also on it' }).getByRole('button', { name: new RegExp(`^${app}`) }).click(); await expect(page.locator('#thread')).toHaveText(app);
};
const press = (page: Page, name: string) => panel(page).getByRole('button', { name, exact: true }).click();
const tab = (page: Page, name: string) => panel(page).getByRole('group', { name: 'What to show' }).getByRole('button', { name: new RegExp(`^${name}`) }).click();
const item = (page: Page, kind: string, text: string) => panel(page).getByTestId(kind).filter({ hasText: text });
const figure = (page: Page, id: string) => expect(panel(page).getByTestId(id));

test('9.3B, 11-T07: a post is set for 10 PM and read back before it is; up once across 10 PM and a reload; $140 in the bank at 10:15, one line, nothing left to cash out', async ({ page }) => {
    const k = await creator(page, 'Ten o’clock'); await go(page, 'Fansite'); await figure(page, 'followers').toHaveText('900'); await tab(page, 'Content');
    await item(page, 'draft', 'Beach day').getByRole('button', { name: 'Post it' }).click(); const f = panel(page).getByRole('form', { name: 'Post it: Beach day' });
    await expect(f.getByTestId('preview')).toContainText('“Beach day” goes up on Fansite now, for $18.50.'); await expect(f.getByTestId('preview')).toContainText('In it: Robin. No agreement about posting it is recorded.'); await expect(f.getByTestId('preview')).toContainText('Fansite keeps $4.50 of each sale.');
    await f.getByLabel('At a set time of the story').check(); await f.getByLabel('When').fill('2026-03-03T22:00'); await expect(f.getByTestId('preview')).toContainText('goes up on Fansite Tue, Mar 3, 10:00 PM'); await f.getByRole('button', { name: 'Set it' }).click();
    await expect(item(page, 'dated', 'Beach day')).toContainText('Scheduled: Tue, Mar 3, 10:00 PM'); await expect(item(page, 'draft', 'Beach day')).toHaveCount(0);
    await k.change('/world', { op: 'advance', minutes: 20 }); await expect(item(page, 'post', 'Beach day')).toContainText('Posted: Tue, Mar 3, 10:00 PM'); await page.reload(); await live(page); await expect(item(page, 'post', 'Beach day')).toHaveCount(1); await expect(item(page, 'dated', 'Beach day')).toHaveCount(0);
    await k.change('/commands', { ops: [k.op('media.sale', { project: 'Beach day', count: 10 })] }); await tab(page, 'Earnings'); await expect(panel(page).getByTestId('held-sale')).toContainText('$185 less $45 in fees: $140'); await expect(panel(page).getByTestId('held-sale')).toContainText('clears Tue, Mar 3, 10:15 PM');
    await figure(page, 'ready').toHaveText('$0'); await expect(panel(page).getByRole('button', { name: /^Cash out/ })).toHaveCount(0);
    await press(page, 'Back to the phone'); await go(page, 'Bank'); await figure(page, 'balance').toHaveText('$1,250');
    await k.change('/world', { op: 'advance', minutes: 15 }); await figure(page, 'balance').toHaveText('$1,390'); await expect(panel(page).getByTestId('ledger')).toHaveCount(1); await expect(panel(page).getByTestId('ledger')).toContainText(/Fansite payout.*\+\$140.*10:15 PM/);
    await panel(page).getByTestId('ledger').getByText('Fansite payout').click(); await expect(panel(page)).toContainText('It came with the passing of time'); await expect(panel(page)).toContainText('This is the story’s money, not yours.');
    await press(page, 'Back to the phone'); await expect(panel(page).getByRole('button', { name: 'Bank' })).toBeFocused(); await go(page, 'Fansite'); await figure(page, 'held').toHaveText('$0'); await expect(panel(page).getByTestId('payout')).toContainText('$140');
});

test('Early-T12: requests, sponsors, private messages and comments are apart; each is answered once, and the marks go with it', async ({ page }) => {
    const k = await creator(page, 'The inbox'), { op } = k;
    await k.change('/commands', { ops: [op('media.release', { project: 'Beach day', outlet: 'Fansite' }), op('media.comment', { outlet: 'Fansite', user: 'mossy_hare', text: 'Lovely light' }), op('media.message', { outlet: 'Fansite', user: 'quill22', text: 'Do you ship?' }),
        op('media.use', { action: 'request', by: 'willow_cat', service: 'Fansite', cents: 9000, text: 'A birthday clip?', kind: 'video' }), op('media.sponsor', { name: 'Tidewater Coffee', pay: 'cash' })] });
    await k.change('/commands', { ops: [op('media.sponsorOffer', { sponsor: 'Tidewater Coffee', outlet: 'Fansite', to: 'Sam', pay: { kind: 'cash', cents: 30_000 }, days: 10 })] });
    await expect(page.getByRole('button', { name: /^Phone.*2 waiting on your pages/ }).first()).toBeVisible(); await go(page, 'Fansite'); await panel(page).getByText('2 answers to give').click();
    const ask = item(page, 'ask', 'willow_cat'), deal = item(page, 'sponsor', 'Tidewater Coffee'); await expect(ask).toContainText('$90'); await expect(ask).toContainText('Waiting for your answer'); await expect(item(page, 'fan-line', 'quill22')).toBeVisible(); await expect(panel(page)).not.toContainText('Lovely light');
    await ask.getByRole('button', { name: 'Accept' }).click(); await expect(ask).toContainText('Accepted, to be done'); await expect(ask.getByRole('button')).toHaveCount(0);
    await expect(deal).toContainText('$300, paid when it is posted'); await expect(deal).toContainText('10 days from your yes'); await deal.getByRole('button', { name: 'Ask for more' }).click(); await deal.getByLabel('Your price in $').fill('305'); await deal.getByRole('button', { name: 'Ask', exact: true }).click(); await expect(deal).toContainText('$305');
    await expect(deal.getByRole('button', { name: 'Ask for more' })).toHaveCount(0); await deal.getByRole('button', { name: 'Accept' }).click(); await expect(deal).toContainText('Agreed, to be posted'); await expect(deal).toContainText('Posted by'); await expect(page.getByText('waiting on your pages')).toHaveCount(0);
    // An answer half written is still there after a reload.
    const line = item(page, 'fan-line', 'quill22'); await line.getByRole('button', { name: 'Answer quill22' }).click(); await line.getByLabel('Answer to quill22').fill('Not yet.'); await page.reload(); await live(page); await expect(line.getByLabel('Answer to quill22')).toHaveValue('Not yet.'); await line.getByRole('button', { name: 'Send answer' }).click(); await expect(line).toContainText('Sam answered: Not yet.');
    await tab(page, 'Audience'); const said = item(page, 'fan-line', 'mossy_hare'); await expect(said).toContainText('on Beach day'); await said.getByRole('button', { name: 'Answer mossy_hare' }).click(); await said.getByLabel('Answer to mossy_hare').fill('Thank you!'); await said.getByRole('button', { name: 'Answer in public' }).click(); await expect(said).toContainText('Sam answered: Thank you!');
    await tab(page, 'Earnings'); await figure(page, 'expected').toHaveText('$373.11'); await figure(page, 'held').toHaveText('$0'); await figure(page, 'ready').toHaveText('$0');
});

test('a post whose agreement is taken back does not go up, says why, and cannot be posted by hand; the marks can be turned off', async ({ page }) => {
    const k = await creator(page, 'Taken back', 'Gray'), { op } = k;
    await k.change('/commands', { ops: [op('consent.propose', { title: 'Release', by: 'Sam', with: ['Robin'] }), op('consent.respond', { deal: 'Release', who: 'Robin', answer: 'yes' }), op('media.projectUpdate', { project: 'Beach day', deal: 'Release' }), op('media.post', { project: 'Beach day', outlet: 'Fansite', at: '2026-03-03T22:00' }), op('consent.withdraw', { deal: 'Release', who: 'Robin' })] });
    await k.change('/world', { op: 'advance', minutes: 60 }); await go(page, 'Fansite'); await panel(page).getByText('Beach day did not go up').click(); const d = item(page, 'dated', 'Beach day'); await expect(d).toContainText('Did not go up'); await expect(d).toContainText('someone said no to posting it');
    await d.getByRole('button', { name: 'Set it again' }).click(); await expect(d.getByTestId('preview')).toContainText('Agreement “Release”: someone stepped out'); await expect(d.getByRole('button', { name: 'Set it', exact: true })).toBeDisabled(); await d.getByRole('button', { name: 'Not now' }).click();
    await d.getByRole('button', { name: 'Do not post it' }).click(); await expect(d).toHaveCount(0); await expect(item(page, 'draft', 'Beach day')).toContainText('Someone in it said no to posting it.');
    await k.change('/commands', { ops: [op('media.use', { action: 'request', by: 'willow_cat', service: 'Fansite', cents: 9000, text: 'A clip?', kind: 'video' })] }); await expect(page.getByText('1 waiting on your pages').first()).toBeAttached();
    await press(page, 'Back to the phone'); await panel(page).getByText('Marks for news').click(); await panel(page).getByLabel('Requests and sponsors on your pages').uncheck(); await expect(page.getByText('waiting on your pages')).toHaveCount(0); await go(page, 'Fansite'); await tab(page, 'Inbox'); await expect(item(page, 'ask', 'willow_cat')).toBeVisible();
});

test('at every size: nothing cut off sideways, every target big enough, nothing for axe', async ({ page }) => {
    test.setTimeout(120_000); const k = await creator(page, 'Page sizes'), { op } = k, shots = process.env['CN2_SHOTS'];
    await k.change('/commands', { ops: [op('media.release', { project: 'Beach day', outlet: 'Fansite' }), op('media.sale', { project: 'Beach day', count: 10 }), op('media.comment', { outlet: 'Fansite', user: 'mossy_hare', text: 'Lovely light' }), op('media.use', { action: 'request', by: 'willow_cat', service: 'Fansite', cents: 9000, text: 'A birthday clip?', kind: 'video' }), op('media.sponsor', { name: 'Tidewater Coffee', pay: 'cash' }), op('money.pay', { account: 'Checking', cents: -400, memo: 'Ride home' })] });
    await k.change('/commands', { ops: [op('media.sponsorOffer', { sponsor: 'Tidewater Coffee', outlet: 'Fansite', to: 'Sam', pay: { kind: 'cash', cents: 30_000 }, days: 10 })] });
    const fits = async (what: string) => {
        expect(await axe(page), what).toEqual([]);
        expect(await panel(page).evaluate(e => { const b = e.querySelector('.panel-body')!; return b.scrollWidth - b.clientWidth; }), what).toBeLessThanOrEqual(0);
        expect(await panel(page).locator('button, input:not([type=checkbox]), select, textarea, summary').evaluateAll(es => es.filter(e => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && (r.height < 43.5 || r.width < 43.5); }).map(e => e.textContent)), what).toEqual([]);
        if (shots) await page.screenshot({ path: `${shots}/pages-${what.replace(/ /g, '-')}.png` });
    };
    for (const [width, height] of SIZES) {
        await page.setViewportSize({ width, height }); const at = `${width}x${height}`; await page.reload(); await go(page, 'Fansite');
        for (const t of ['Summary', 'Content', 'Inbox', 'Audience', 'Earnings']) { await tab(page, t); if (t === 'Content') { await item(page, 'draft', 'Harbor walk').getByRole('button', { name: 'Post it' }).click(); await panel(page).getByLabel('At a set time of the story').check(); } await fits(`${t} ${at}`); }
        await press(page, 'Back to the phone'); await go(page, 'Bank'); await fits(`Bank ${at}`); await press(page, 'Back to the phone'); await fits(`Phone ${at}`);
    }
});
