// Preview in words, putting right, and what waits for a decision (P10.3-1): INT-09, INT-10, Early-T08, 11-T12, at the
// screen sizes the design names, by pointer and by keyboard.
import { test, expect, type Page } from '@playwright/test';
import { ask, axe, interruptibleStream, kitchen } from './play.ts';

const SIZES = [[390, 560], [420, 690], [390, 844], [824, 618], [1440, 900]] as const;
const panel = (page: Page) => page.locator('.panel'), row = (page: Page, name: string) => panel(page).locator('.thing').filter({ has: page.getByText(name, { exact: true }) });
const press = (page: Page, name: string) => panel(page).getByRole('button', { name, exact: true }).click(), change = (page: Page) => page.getByTestId('change');
const go = async (page: Page, name: 'Character' | 'Inventory') => {
    await expect(page.getByTestId('strip-link')).toHaveText('Connected'); const direct = page.getByRole('button', { name, exact: true });
    if (!await direct.first().isVisible()) await page.getByRole('button', { name: 'More', exact: true }).click();
    await direct.first().click(); await expect(panel(page).getByRole('heading', { name, exact: true })).toBeVisible();
};
const seq = (head: string) => Number(/^s(\d+)/.exec(head)![1]);
const toMug = async (page: Page) => { await go(page, 'Inventory'); await row(page, 'blue mug').click(); await expect(page.getByTestId('thing-where')).toHaveText('held by Robin'); };
const where = (page: Page) => panel(page).getByRole('combobox', { name: 'Where it is', exact: true });
const propose = async (page: Page, spot: string) => { await press(page, 'Something here is not right'); await expect(panel(page).getByRole('heading', { name: 'What is so' })).toBeFocused(); await where(page).selectOption(spot); await press(page, 'See what it changes'); await expect(panel(page).getByRole('heading', { name: 'What this changes' })).toBeFocused(); };

test('INT-10: a wrong holder is put right in words and undone; whose it is stays, and cancelling changes nothing', async ({ page }) => {
    const k = await kitchen(page, 'Wrong hands'), head = (await k.view()).head; await toMug(page);
    await propose(page, 'With Sam'); await expect(change(page)).toHaveText('blue mug: WhereNow: with RobinThen: with you'); await expect(page.getByTestId('more')).toHaveCount(0); expect((await k.view()).head).toBe(head);
    await press(page, 'Cancel'); await expect(where(page).locator('option:checked')).toHaveText('With Sam'); await press(page, 'See what it changes'); await press(page, 'Change it');
    await expect(page.getByTestId('thing-where')).toHaveText('held by Sam'); await expect(page.getByTestId('thing-owner')).toHaveText('Sam'); await expect(panel(page).getByRole('button', { name: 'Something here is not right' })).toBeFocused(); await expect(panel(page)).toContainText('set by hand');
    await expect(page.getByRole('button', { name: 'Undo the last change' })).toBeVisible(); await press(page, 'Undo it'); await expect(page.getByTestId('thing-where')).toHaveText('held by Robin'); await expect(panel(page).getByRole('button', { name: 'Do it again' })).toBeVisible(); expect(seq((await k.view()).head)).toBe(seq(head) + 2);
    await press(page, 'Something here is not right'); await press(page, 'There is no such thing'); await expect(change(page)).toHaveText('blue mugGoes: with Robin'); await press(page, 'Take it out of the story'); await expect(page.locator('#thing')).toHaveText('Not here any more'); await expect(page.locator('#thing')).toBeFocused(); await press(page, 'Undo it'); await expect(page.locator('#thing')).toHaveText('blue mug');
    expect(await page.locator('body').innerText()).not.toMatch(/item\.move|"kind"|payload/);
});

test('INT-09, Early-T08: once the mug has moved elsewhere the old approval does nothing; the proposal stays, shows how things are now, and is approved again', async ({ page }) => {
    const k = await kitchen(page, 'Two at once'); await toMug(page); await propose(page, 'With Sam'); await expect(change(page)).toContainText('with Robin');
    await k.change('/commands', { ops: [k.op('item.drop', { item: k.mug })] });
    await expect(panel(page).getByRole('alert')).toContainText('The story has changed since this was shown'); await expect(panel(page).getByRole('button', { name: 'Change it' })).toHaveCount(0);
    const between = (await k.view()).head; await press(page, 'See what it changes now'); await expect(change(page)).toHaveText('blue mug: WhereNow: in KitchenThen: with you'); expect((await k.view()).head).toBe(between);
    // It moves while the approval is on its way: the server says so, and nothing is made of it.
    let raced = ''; await page.route('**/commands/apply', async r => { if (!raced) { await k.change('/commands', { ops: [k.op('item.move', { item: k.mug, to: { kind: 'carried', ref: 'Robin' } })] }); raced = (await k.view()).head; } await r.continue(); });
    await press(page, 'Change it'); await expect(panel(page).getByRole('alert')).toContainText('Nothing was changed'); expect((await k.view()).head).toBe(raced);
    await press(page, 'See what it changes now'); await expect(change(page)).toContainText('with Robin'); await press(page, 'Change it'); await expect(page.getByTestId('thing-where')).toHaveText('held by Sam'); expect(seq((await k.view()).head)).toBe(seq(raced) + 1);
});

test('a proposal that took too long is shown again, and an answer that got lost is asked for again without a second change', async ({ page }) => {
    const k = await kitchen(page, 'Slow'); await toMug(page); await propose(page, 'In Kitchen'); let n = 0; const head = (await k.view()).head;
    await page.route('**/commands/apply', async r => {
        if (++n === 1) return r.fulfill({ status: 422, json: { code: 'refused', message: 'That preview has expired. Preview again.', retryable: false, traceId: 'x' } });
        if (n === 2) { await r.fetch(); return r.abort(); }
        return r.continue();
    });
    await press(page, 'Change it'); await expect(panel(page).getByRole('alert')).toContainText('expired'); expect((await k.view()).head).toBe(head);
    await press(page, 'See what it changes now'); await press(page, 'Change it'); await expect(page.getByTestId('thing-where')).toHaveText('in Kitchen'); expect(n).toBe(3); expect(seq((await k.view()).head)).toBe(seq(head) + 1);
});

test('a fact on a page is put right by keyboard; what cannot be put right there does not offer it; a reader is offered nothing', async ({ page }) => {
    const k = await kitchen(page, 'Facts', ['person', 'knowledge', 'skill', 'meter']), { op } = k;
    await k.change('/commands', { ops: [op('person.set', { who: 'Sam', mood: 'calm' }), op('person.set', { who: 'Robin', mood: 'jealous', posture: 'standing' }), op('knowledge.add', { text: 'Robin has a sister', knownBy: ['Sam'] }), op('skill.set', { who: 'Sam', skill: 'cooking', level: 45 })] });
    await go(page, 'Character'); const fact = (t: string) => panel(page).getByTestId('fact').filter({ hasText: t });
    await fact('calm').locator('summary').focus(); await page.keyboard.press('Enter'); await fact('calm').getByRole('button', { name: 'Put it right: Mood: calm' }).focus(); await page.keyboard.press('Enter');
    const box = panel(page).getByLabel('What is so'); await expect(box).toBeFocused(); await page.keyboard.press('Control+A'); await page.keyboard.type('restless'); await page.keyboard.press('Tab'); await expect(panel(page).getByRole('button', { name: 'See what it changes' })).toBeFocused(); await page.keyboard.press('Enter');
    await expect(change(page)).toHaveText('Sam: MoodNow: calmThen: restless'); await panel(page).getByRole('button', { name: 'Change it' }).focus(); await page.keyboard.press('Enter'); await expect(fact('restless')).toBeVisible(); await expect(fact('calm')).toHaveCount(0);
    await press(page, 'Abilities'); await fact('Cooking').locator('summary').click(); await expect(fact('Cooking').getByRole('button')).toHaveCount(0);
    await panel(page).getByRole('button', { name: 'Robin', exact: true }).click(); await fact('sister').locator('summary').click(); await fact('sister').getByRole('button', { name: /^Put it right/ }).click(); await press(page, 'Take it out');
    await expect(change(page)).toHaveText('What you knowGoes: Robin has a sister'); await press(page, 'Take it out'); await expect(fact('sister')).toHaveCount(0); await expect(page.locator('#person')).toBeFocused(); await press(page, 'Undo it'); await expect(fact('sister')).toHaveCount(1); expect(await page.locator('body').innerText()).not.toContain('jealous');
    await page.route('**/stories/*/view*', async r => { const a = await r.fetch(), j = await a.json(); await r.fulfill({ response: a, json: { ...j, story: { ...j.story, role: 'viewer' } } }); });
    await page.reload(); await go(page, 'Inventory'); await row(page, 'blue mug').click(); await expect(page.getByTestId('thing-where')).toBeVisible(); await expect(panel(page).getByRole('button', { name: 'Something here is not right' })).toHaveCount(0);
});

/** What waits comes from a model in real use. Here the list is filled in on its way, and each decision is made for real as the same operation. */
async function waiting(page: Page, k: Awaited<ReturnType<typeof kitchen>>) {
    const uuid = (n: number) => `00000000-0000-4000-8000-00000000000${n}`, give = k.op('item.move', { item: k.mug, to: { kind: 'carried', ref: 'Sam' } }), base = { source: 'tracking', cites: [], line: null, createdAt: '2026-01-01T00:00:00.000Z' };
    let open = [{ ...base, id: uuid(1), kind: 'held', why: 'It was not clear who took the mug.', quote: 'the mug changes hands', ops: [give] }, { ...base, id: uuid(2), kind: 'conflict', why: 'The story says: the brass key is in the kitchen.', quote: 'the key in the study', ops: [], line: uuid(9) },
        { ...base, id: uuid(3), kind: 'untracked', why: 'The reply was saved, but reading it for changes failed.', quote: '', ops: [], line: uuid(9) }];
    const read: string[] = [];
    await page.route(/\/stories\/[^/]+\/view/, async r => { const a = await r.fetch(); await r.fulfill({ response: a, json: { ...await a.json(), reviews: open.length } }); });
    await page.route('**/stories/*/reviews', r => r.fulfill({ json: { reviews: open } }));
    await page.route('**/reviews/*/preview', async r => { try { await r.fulfill({ json: await ask(page, 'POST', `${k.at}/commands/preview`, { ...r.request().postDataJSON(), ops: [give] }) }); } catch (e) { await r.fulfill({ status: 412, json: JSON.parse(/\{.*\}/.exec(String(e))![0]) }); } });
    await page.route(/\/reviews\/[^/]+\/(apply|dismiss)$/, async r => {
        const [, id, how] = /reviews\/([^/]+)\/(\w+)$/.exec(r.request().url())!, body = r.request().postDataJSON();
        const made = how === 'apply' ? await ask(page, 'POST', `${k.at}/commands`, { ...body, ops: [give] }) : { head: body.expectedHead, duplicate: false };
        open = open.filter(x => x.id !== id); await r.fulfill({ json: made });
    });
    await page.route('**/lines/*/track', r => { read.push(r.request().url()); return r.fulfill({ status: 202, json: { queued: true } }); });
    await page.reload(); await expect(page.getByTestId('strip-link')).toHaveText('Connected');
    return { read, item: (t: string) => page.getByTestId('waiting').filter({ hasText: t }) };
}
test('what waits is counted, says why, shows what it would do, and is applied, dismissed or read again; playing on needs none of it', async ({ page }) => {
    const k = await kitchen(page, 'Decide'), w = await waiting(page, k);
    await expect(page.getByLabel('Your turn')).toBeEnabled(); await page.getByRole('button', { name: '3 to review' }).click(); await expect(page.getByTestId('waiting')).toHaveCount(3);
    await expect(w.item('brass key')).toContainText('No fact was named that shows this'); await expect(w.item('brass key').getByRole('button', { name: 'See what it would change' })).toHaveCount(0); await expect(w.item('brass key').getByRole('button', { name: 'Change the reply’s words' })).toBeVisible();
    const held = w.item('who took the mug'); await held.getByRole('button', { name: 'See what it would change' }).click(); await expect(change(page)).toHaveText('blue mug: WhereNow: with RobinThen: with you');
    await expect(held).toHaveAttribute('aria-current', 'true');
    await held.getByRole('button', { name: 'Cancel' }).click(); await expect(held.getByRole('button', { name: 'See what it would change' })).toBeFocused(); await held.getByRole('button', { name: 'See what it would change' }).click(); await expect(change(page)).toBeVisible();
    await k.change('/commands', { ops: [k.op('item.drop', { item: k.mug })] }); await expect(held.getByRole('alert')).toContainText('has changed since'); await held.getByRole('button', { name: 'See what it changes now' }).click(); await expect(change(page)).toContainText('Now: in Kitchen');
    await held.getByRole('button', { name: 'Apply it' }).click(); await expect(page.getByTestId('decided')).toHaveText('Applied. The story has it now.'); await expect(page.getByTestId('decided')).toBeFocused(); await expect(page.getByTestId('waiting')).toHaveCount(2);
    expect((await ask(page, 'GET', `${k.at}/things/${k.mug}`)).where[0].name).toBe('Sam');
    await w.item('failed').getByRole('button', { name: 'Read it again' }).click(); await expect(page.getByTestId('decided')).toContainText('being read again'); expect(w.read).toHaveLength(1);
    await w.item('failed').getByRole('button', { name: 'It changed nothing' }).click(); await expect(page.getByTestId('waiting')).toHaveCount(1); await w.item('brass key').getByRole('button', { name: 'Dismiss' }).click(); await expect(panel(page)).toContainText('Nothing waits for you.');
});

test('at every size: nothing cut off sideways, every target big enough, nothing for axe', async ({ page }) => {
    test.slow(); const k = await kitchen(page, 'Sizes', ['person']), shots = process.env['CN2_SHOTS']; await k.change('/commands', { ops: [k.op('person.set', { who: 'Sam', mood: 'calm' })] }); await waiting(page, k);
    const fits = async (what: string) => {
        expect(await axe(page), what).toEqual([]);
        expect(await panel(page).evaluate(e => { const b = e.querySelector('.panel-body')!; return Math.max(b.scrollWidth - b.clientWidth, ...[...b.querySelectorAll('*')].map(x => x.getBoundingClientRect().right - b.getBoundingClientRect().right)); }), what).toBeLessThanOrEqual(0);
        const small = await panel(page).locator('button, input, select, summary').evaluateAll(es => es.filter(e => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && (r.height < 43.5 || r.width < 43.5); }).map(e => e.outerHTML.slice(0, 80))); expect(small, what).toEqual([]);
        if (shots) await page.screenshot({ path: `${shots}/${what.replaceAll(' ', '-')}.png` });
    };
    for (const [width, height] of SIZES) {
        await page.setViewportSize({ width, height }); const at = `${width}x${height}`;
        await toMug(page); await press(page, 'Something here is not right'); await where(page).selectOption('With Sam'); await fits(`form ${at}`); await press(page, 'See what it changes'); await expect(change(page)).toBeVisible(); await fits(`changes ${at}`); await press(page, 'Cancel'); await press(page, 'Cancel');
        await page.keyboard.press('Escape'); await page.keyboard.press('Escape'); await expect(panel(page)).toHaveCount(0);
        await go(page, 'Character'); const f = panel(page).getByTestId('fact').filter({ hasText: 'calm' }); await f.locator('summary').click(); await f.getByRole('button', { name: /^Put it right/ }).click(); await fits(`fact ${at}`); await page.keyboard.press('Escape'); await expect(panel(page)).toHaveCount(0);
        await page.getByRole('button', { name: '3 to review' }).click(); await expect(page.getByTestId('waiting')).toHaveCount(3); await fits(`review ${at}`); await page.getByRole('button', { name: 'See what it would change' }).click(); await expect(change(page)).toBeVisible(); await fits(`decide ${at}`); await page.keyboard.press('Escape'); await expect(panel(page)).toHaveCount(0);
    }
});

test('11-T15 confirmation: an expired preview cannot post, denial removes the comparison', async ({ page }) => {
    const k = await kitchen(page, 'Closing time');
    await toMug(page);
    await page.route('**/corrections/preview', async r => {
        const response = await r.fetch();
        await r.fulfill({ response, json: { ...await response.json(), expiresAt: new Date(Date.now() - 1000).toISOString() } });
    }, { times: 1 });
    const before = (await k.view()).head;
    await propose(page, 'With Sam');
    const proposal = page.getByTestId('proposal');
    await expect(proposal).toContainText('expired');
    await expect(proposal.getByRole('button', { name: 'Change it' })).toHaveCount(0);
    await page.route('**/corrections/preview', r => r.fulfill({ status: 403, json: { code: 'forbidden', message: 'Private detail', traceId: 'test', retryable: false } }));
    await press(page, 'See what it changes now');
    await expect(proposal).toContainText('no longer available');
    await expect(proposal).not.toContainText('Private detail');
    await expect(change(page)).toHaveCount(0);
    await press(page, 'Cancel');
    await expect(proposal).toHaveCount(0);
    expect((await k.view()).head).toBe(before);
});

test('11-T15 approval uncertainty: a saved change with three lost answers is checked once', async ({ page }) => {
    const k = await kitchen(page, 'A quiet answer');
    await toMug(page);
    await press(page, 'Something here is not right');
    const preview = panel(page).getByRole('button', { name: 'See what it changes', exact: true });
    await expect(preview).toBeDisabled();
    await expect(panel(page)).toContainText('Choose or edit something');
    await where(page).selectOption('With Sam');
    await preview.click();
    const ids: string[] = [];
    await page.route('**/commands/apply', async r => {
        ids.push(r.request().postDataJSON().commandId);
        await r.fetch(); await r.abort();
    });
    const start = seq((await k.view()).head);
    await press(page, 'Change it');
    await expect(page.getByTestId('proposal')).toContainText('The result is uncertain');
    await expect(panel(page)).not.toContainText('Nothing was changed');
    await expect(page.getByTestId('thing-where')).toHaveText('held by Sam');
    expect(ids).toHaveLength(3);
    expect(new Set(ids).size).toBe(1);
    expect(seq((await k.view()).head)).toBe(start + 1);
});

test('11-T15 review offline: compare the open change, hold approval and cancel without writing', async ({ page }) => {
    const disconnect = await interruptibleStream(page);
    const k = await kitchen(page, 'Quiet kitchen'), w = await waiting(page, k);
    const before = (await k.view()).head;
    await page.getByRole('button', { name: '3 to review' }).click();
    const held = w.item('who took the mug');
    await held.getByRole('button', { name: 'See what it would change' }).click();
    await expect(change(page)).toContainText('with Robin');
    await disconnect();
    await expect(held).toContainText('Reconnect to approve.');
    await expect(change(page)).toContainText('with Robin');
    await expect(held.getByRole('button', { name: 'Apply it' })).toBeDisabled();
    await held.getByRole('button', { name: 'Cancel' }).click();
    await expect(held.getByRole('button', { name: 'Dismiss' })).toBeDisabled();
    await expect(page.getByTestId('proposal')).toHaveCount(0);
    await page.unroute('**/stories/*/view*');
    expect((await k.view()).head).toBe(before);
});

test('11-T15 empty confirmation: close without applying, hold a missing choice', async ({ page }) => {
    const k = await kitchen(page, 'Nothing to apply');
    await toMug(page);
    const initial = (await k.view()).head;
    await page.route('**/corrections/preview', async r => {
        const response = await r.fetch();
        await r.fulfill({ response, json: { ...await response.json(), words: { rows: [], more: false } } });
    }, { times: 1 });
    await propose(page, 'With Sam');
    const proposal = page.getByTestId('proposal');
    await expect(proposal).toContainText('It makes no difference');
    await expect(proposal.getByRole('button', { name: 'Change it' })).toHaveCount(0);
    await proposal.getByRole('button', { name: 'Close', exact: true }).click();
    expect((await k.view()).head).toBe(initial);
    await page.route('**/corrections/things/*', async r => {
        const response = await r.fetch();
        await r.fulfill({ response, json: { ...await response.json(), where: [] } });
    });
    await k.change('/commands', { ops: [k.op('item.drop', { item: k.mug })] });
    await expect(panel(page)).toContainText('A choice is no longer available');
    await expect(panel(page).getByRole('button', { name: 'See what it changes', exact: true })).toBeDisabled();
    await press(page, 'Cancel');
});

test('quiet review log stays accessible without a warning count', async ({page}) => {
    await kitchen(page,'Quiet review log');
    const entry = {source:'simulate',kind:'suggestion',quote:'A cup',why:'Check the cup.',ops:[],cites:[],line:null,createdAt:'2026-01-01T00:00:00.000Z'};
    await page.route('**/stories/*/reviews', r => r.fulfill({ json:{reviews:[
        {...entry,id:'00000000-0000-4000-8000-000000000001',level:'diagnostic',reason:'Advisory only.'},
        {...entry,id:'00000000-0000-4000-8000-000000000002',level:'routine',reason:'Already recorded.'},
    ]}}));
    await page.getByRole('button',{name:'Review log',exact:true}).click();
    await expect(page.getByText('Nothing waits for you.')).toBeVisible();
    await page.getByText('Diagnostics (1)',{exact:true}).click();
    await expect(page.getByText('Advisory only.')).toBeVisible();
    await page.getByText('Routine (1)',{exact:true}).click();
    await expect(page.getByText('Already recorded.')).toBeVisible();
    await expect(page.getByRole('button',{name:'Apply it'})).toHaveCount(0);
});

test('owner can preview and apply a state repair without changing story lines',async({page})=>{
    const k=await kitchen(page,'State repair');
    const before=await k.view();
    await page.getByRole('button',{name:'Review log',exact:true}).click();
    await page.getByText('Correct several details',{exact:true}).click();
    const field=page.getByLabel('State changes (JSON)');
    await field.fill('[]');
    await press(page,'Preview state corrections');
    await expect(page.getByText(/Enter a JSON list/)).toBeVisible();
    await field.fill(JSON.stringify([k.op('item.move',{item:k.mug,to:{kind:'carried',ref:'Sam'}})]));
    await press(page,'Preview state corrections');
    await expect(change(page)).toContainText('blue mug');
    expect((await k.view()).head).toBe(before.head);
    await press(page,'Apply state corrections');
    await expect(page.getByTestId('decided')).toContainText('State corrected');
    const after=await k.view();
    expect(after.messages).toEqual(before.messages);
    expect(after.head).not.toBe(before.head);
});
