// P10.5, 11-T15. Stop individual responses, never timers, to inspect transitions on the real pages.
import { test, expect, type Page, type Route } from '@playwright/test';
import { axe, box, interruptibleStream, kitchen } from './play.ts';

const connected = (p: Page) => expect(p.getByTestId('strip-link')).toHaveText('Connected');
const send = (p: Page) => p.getByRole('button', { name: 'Send', exact: true });
const shot = async (page: Page, name: string) => {
    const folder = process.env['CN2_SHOTS'];
    if (folder) await page.screenshot({ path: folder + '/' + name + '.png', animations: 'disabled' });
};
async function hold(page: Page, path: string, finish: (r: Route) => Promise<void> = r => r.continue()) {
    const arrived = Promise.withResolvers<void>(), release = Promise.withResolvers<void>();
    await page.route(path, async r => { arrived.resolve(); await release.promise; await finish(r); }, { times: 1 });
    return { arrived: arrived.promise, release: release.resolve };
}

test('11-T15 refusal: pending locks Send, both drafts return, recover after reload', async ({ page }) => {
    const k = await kitchen(page, 'Waiting for the tide');
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(page.getByText('Nothing has happened yet.', { exact: false })).toBeVisible();
    await expect(box(page)).toHaveValue('');
    const head = (await k.view()).head, posts: string[] = [];
    page.on('request', r => { if (r.url().endsWith('/turns')) posts.push(r.method()); });
    const pending = await hold(page, '**/turns', r => r.fulfill({ status: 422, json: { code: 'refused', message: 'Please check the time.', traceId: 'test', retryable: false } }));
    await box(page).fill('I wait.');
    await send(page).focus();
    await expect(send(page)).toBeFocused();
    await send(page).press('Enter');
    await pending.arrived;
    await expect(page.getByTestId('sent')).toContainText('Waiting for the story');
    await box(page).fill('I look up.');
    await box(page).press('Enter');
    await expect(send(page)).toBeDisabled();
    await shot(page, 'waiting');
    pending.release();
    await expect(page.getByRole('alert')).toContainText('Please check the time.');
    await expect(page.locator('.spare-text')).toHaveText('I wait.');
    await expect(box(page)).toHaveValue('I look up.');
    await expect(send(page)).toBeEnabled();
    await shot(page, 'refused');
    await page.reload(); await connected(page);
    await page.getByRole('button', { name: 'Put it in the box' }).click();
    await expect(box(page)).toHaveValue('I wait.\n\nI look up.');
    expect(posts).toEqual(['POST']);
    expect((await k.view()).head).toBe(head);
});

test('11-T15 receipt: a lost answer is checked by ID before sending is enabled', async ({ page }) => {
    await kitchen(page, 'Receipt check');
    let id = '', queries = 0;
    const status = await hold(page, '**/turns/*', async r => {
        queries++;
        expect(r.request().url().endsWith('/turns/' + id)).toBe(true);
        await r.continue();
    });
    await page.route('**/turns', async r => { id = r.request().postDataJSON().commandId; await r.abort(); }, { times: 1 });
    await box(page).fill('A lost answer.');
    await send(page).click(); await status.arrived;
    await expect(page.getByTestId('sent')).toContainText('Finding out whether it arrived');
    await expect(send(page)).toBeDisabled();
    await shot(page, 'receipt');
    status.release();
    await expect(box(page)).toHaveValue('A lost answer.');
    await expect(page.getByRole('alert')).toContainText('did not reach');
    const retry = page.waitForRequest(r => r.url().endsWith('/turns'));
    await send(page).click();
    expect((await retry).postDataJSON().commandId).toBe(id);
    await expect(page.getByTestId('message')).toHaveCount(2, { timeout: 15_000 });
    expect(queries).toBe(1);
});

test('11-T15 reader: loading and read-only access preserve a draft in both shells', async ({ page }) => {
    await kitchen(page, 'Read by the window');
    await box(page).fill('Before the change.');
    const url = page.url(), posts: string[] = [];
    page.on('request', r => { if (r.method() === 'POST') posts.push(r.url()); });
    await page.route('**/stories/*/view*', async r => {
        const response = await r.fetch(), j = await response.json();
        await r.fulfill({ response, json: { ...j, story: { ...j.story, role: 'viewer' } } });
    });
    const wait = await hold(page, '**/stories/*/view*', r => r.fallback());
    await page.reload(); await wait.arrived;
    await expect(page.getByText('Loading the story…')).toBeVisible();
    await expect(box(page)).toBeDisabled();
    wait.release();
    for (const shell of ['new', 'classic']) {
        if (shell === 'classic') await page.goto(url + '?shell=classic');
        await expect(page.getByText(/^Read only\./)).toBeVisible();
        await expect(box(page)).toHaveValue('Before the change.');
        await expect(box(page)).not.toBeEditable();
        await box(page).press('Enter');
        await expect(send(page)).toBeDisabled();
        await expect(page.getByText(/Write the first turn/)).toHaveCount(0);
        await shot(page, 'reader-' + shell);
    }
    expect(posts).toEqual([]);
});

test('11-T15 storage: failed writes and a failed copy leave the text selectable', async ({ page }) => {
    await kitchen(page, 'No room');
    await page.evaluate(() => {
        const write = Storage.prototype.setItem;
        Storage.prototype.setItem = function (k, value) {
            if (k.startsWith('cn2.10:draft:')) throw new DOMException('Full', 'QuotaExceededError');
            write.call(this, k, value);
        };
        Object.defineProperty(navigator, 'clipboard', { value: { writeText: async () => { throw new Error('Unavailable'); } } });
    });
    await box(page).fill('This must stay.');
    await page.getByRole('button', { name: 'Copy it' }).click();
    await expect(page.getByRole('alert')).toContainText('Copy failed.');
    await expect(box(page)).toHaveValue('This must stay.');
    await expect(page.getByTestId('turn-state')).not.toContainText('kept');
    const connection = page.getByRole('button', { name: /^Connection/ });
    await connection.focus(); await expect(connection).toBeFocused();
    await connection.press('Enter');
    await expect(page.locator('.panel')).toContainText('Not kept');
    await page.context().setOffline(true);
    await page.getByRole('button', { name: 'Check again' }).click();
    await expect(page.locator('.status')).toContainText('Copy your text');
    await expect(page.locator('.status')).not.toContainText('kept');
    await expect(send(page)).toBeDisabled();
    await expect(box(page)).toHaveValue('This must stay.');
    await expect(page.locator('.panel')).toContainText('No answer');
    await expect(page.locator('.panel')).not.toContainText('on the page is saved');
    await shot(page, 'storage');
    await page.context().setOffline(false);
    await connected(page);
    await expect(box(page)).toHaveValue('This must stay.');
});

test('11-T15 diagnostics: loading, failed read, retry and administration denial', async ({ page }) => {
    await kitchen(page, 'Private story');
    const state = await hold(page, '**/api/v2/admin/server', r => r.abort());
    await page.goto('/admin/server'); await state.arrived;
    await expect(page.locator('main').getByRole('status').filter({ hasText: 'Loading' })).toBeVisible();
    state.release();
    await expect(page.getByRole('alert')).toContainText('could not be loaded');
    await expect(page.getByText('Loading…')).toHaveCount(0);
    const retry = page.getByRole('button', { name: 'Try again' });
    await retry.focus(); await expect(retry).toBeFocused();
    await shot(page, 'diagnostics');
    await retry.press('Enter');
    await expect(page.getByRole('heading', { name: 'How it stands' })).toBeVisible();
    await expect(page.locator('main dl')).toContainText('Storage');
    await expect(page.locator('main')).not.toContainText('Private story');
    await page.route('**/api/v2/admin/server', r => r.fulfill({ status: 403, json: { code: 'forbidden', message: 'Denied', retryable: false, traceId: 'test' } }));
    await page.reload();
    await expect(page.getByText('Only an administrator can open this page.')).toBeVisible();
    await expect(page.locator('main dl')).toHaveCount(0);
});

test('Early-T36 gallery: keyboard, folded, large type, forced colours, reduced motion and RTL', async ({ page }) => {
    await kitchen(page, 'Watching the light on a long stretch of water');
    await box(page).fill('The wind shifts.');
    await page.emulateMedia({ reducedMotion: 'reduce', forcedColors: 'active' });
    await page.setViewportSize({ width: 390, height: 844 });
    await box(page).focus();
    await page.keyboard.press('Tab');
    await expect(page.getByRole('button', { name: 'Write on the full page' })).toBeFocused();
    await shot(page, 'forced');
    await page.emulateMedia({ forcedColors: 'none' });
    await page.setViewportSize({ width: 824, height: 618 });
    await page.evaluate(() => { document.documentElement.style.fontSize = '200%'; });
    await expect(box(page)).toHaveValue('The wind shifts.');
    await expect(send(page)).toBeInViewport();
    await shot(page, 'large');
    await page.evaluate(() => { document.documentElement.style.fontSize = ''; document.documentElement.dir = 'rtl'; });
    await expect(send(page)).toBeInViewport();
    await expect(box(page)).toHaveValue('The wind shifts.');
    expect(await axe(page)).toEqual([]);
    await expect(box(page)).toHaveCSS('direction', 'ltr');
    await box(page).fill('\u05e9\u05dc\u05d5\u05dd');
    await expect(box(page)).toHaveCSS('direction', 'rtl');
    await shot(page, 'rtl');
});

test('11-T15 person: keyboard selection, pending, failure, retry and missing record', async ({ page }) => {
    await kitchen(page, 'In the doorway');
    const chip = page.getByRole('button', { name: /^Here with you/ }).first();
    await chip.focus(); await expect(chip).toBeFocused();
    await chip.press('Enter');
    const panel = page.locator('.panel');
    const read = await hold(page, '**/people/*', r => r.abort());
    await panel.getByRole('button', { name: 'Robin', exact: true }).first().click();
    await read.arrived;
    await expect(panel.locator('#person')).toHaveText('One moment');
    await expect(panel.getByRole('button', { name: 'Robin', exact: true })).toHaveAttribute('aria-pressed', 'true');
    read.release();
    await expect(panel).toContainText('It could not be loaded');
    await panel.getByRole('button', { name: 'Try again' }).click();
    await expect(panel.locator('#person')).toHaveText('Robin');
    await page.route('**/people/*', r => r.fulfill({ status: 404, json: { code: 'not-found', message: 'Missing', retryable: false, traceId: 'test' } }));
    await panel.getByRole('button', { name: /Sam/ }).first().click();
    await expect(panel.locator('#person')).toHaveText('Not here any more');
    await expect(panel.getByTestId('fact')).toHaveCount(0);
});

test('11-T15 correction: preview and approval each wait once and expose the pending state', async ({ page }) => {
    const k = await kitchen(page, 'A decision'), panel = page.locator('.panel');
    const press = (name: string) => panel.getByRole('button', { name, exact: true }).click();
    await page.getByRole('button', { name: 'Inventory', exact: true }).first().click();
    await panel.locator('.thing').filter({ has: page.getByText('blue mug', { exact: true }) }).click();
    await press('Something here is not right');
    await panel.getByRole('combobox', { name: 'Where it is', exact: true }).selectOption({ label: 'With Sam' });
    const proposal = page.getByTestId('proposal'), approve = proposal.getByRole('button', { name: 'Change it' });
    const preview = await hold(page, '**/corrections/preview');
    await press('See what it changes'); await preview.arrived;
    await expect(proposal.getByRole('heading')).toBeFocused();
    await expect(proposal.getByRole('status')).toContainText('Looking');
    await expect(approve).toBeDisabled();
    preview.release();
    await expect(proposal).toContainText('Now: with Robin');
    await expect(proposal).toContainText('Then: with you');
    await expect(approve).toBeEnabled();
    // With ordinary motion the foreground must not precede the contrasting surface.
    expect(await approve.evaluate(el => getComputedStyle(el).transitionDuration)).toBe('0s');
    const ring = () => approve.evaluate(el => getComputedStyle(el).boxShadow);
    await page.mouse.move(0, 0);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    const beforeHover = await ring();
    await approve.hover();
    await expect.poll(ring).not.toBe(beforeHover);
    const head = (await k.view()).head;
    const apply = await hold(page, '**/commands/apply');
    let count = 0;
    page.on('request', r => { if (r.url().endsWith('/commands/apply')) count++; });
    await approve.focus(); await approve.press('Enter'); await apply.arrived;
    await page.keyboard.press('Enter');
    await expect(proposal.getByRole('status')).toContainText('Saving the change');
    await expect(approve).toBeDisabled();
    await expect(proposal.getByRole('button', { name: 'Cancel' })).toBeDisabled();
    await expect(proposal.getByRole('status')).toBeInViewport({ ratio: 1 });
    await shot(page, 'applying');
    expect((await k.view()).head).toBe(head);
    apply.release();
    await expect(page.getByTestId('thing-where')).toHaveText('held by Sam');
    expect(count).toBe(1);
    await press('Undo it');
    await expect(page.getByTestId('thing-where')).toHaveText('held by Robin');
});

test('11-T15 permission: a pending ID and private prose disappear when the story becomes inaccessible', async ({ page }) => {
    const k = await kitchen(page, 'A private room');
    const url = page.url();
    await box(page).fill('A private line.');
    await send(page).click();
    await expect(page.getByTestId('pending')).toContainText('A private line.');
    await box(page).fill('My unfinished words.');
    await page.route('**/stories/*/view*', r => r.fulfill({ status: 404, json: { code: 'not-found', message: 'Missing', traceId: 'test', retryable: false } }), { times: 1 });
    await page.goto(url);
    await expect(page.getByRole('heading', { name: 'Story not found' })).toBeVisible();
    await expect(page.getByTestId('pending')).toHaveCount(0);
    await expect(box(page)).toHaveCount(0);
    await expect(page.locator('body')).not.toContainText('A private');
    await page.goto(url);
    await expect(page.getByTestId('message')).toHaveCount(2, { timeout: 15_000 });
    await expect(box(page)).toHaveValue('My unfinished words.');
    await page.route('**/stories/*/view*', async r => {
        const response = await r.fetch(), j = await response.json();
        await r.fulfill({ response, json: { ...j, story: { ...j.story, role: 'viewer' } } });
    });
    await page.reload(); await connected(page);
    await page.getByRole('button', { name: 'Options for your words' }).click();
    await expect(page.locator('.panel .sample')).toHaveText('A private line.');
    await expect(page.locator('.panel').getByRole('button', { name: 'Save', exact: true })).toHaveCount(0);
    await expect(page.locator('.panel').getByRole('button', { name: 'Take this line out' })).toHaveCount(0);
    expect((await k.view()).messages).toHaveLength(2);
});

test('11-T15 server snapshot: inspect work, refresh once, keep the last check offline and remove it on denial', async ({ page }) => {
    await kitchen(page, 'At the harbour');
    const path = '**/api/v2/admin/server';
    await page.route(path, async r => {
        const response = await r.fetch();
        await r.fulfill({ response, json: { ...await response.json(), work: [{ kind: 'track', state: 'running', at: new Date().toISOString(), count: 2 }] } });
    }, { times: 1 });
    await page.goto('/admin/server');
    const job = page.getByRole('button', { name: /Reading replies for what changed/ });
    await page.mouse.move(0, 0);
    const background = () => job.evaluate(el => getComputedStyle(el).backgroundColor);
    const before = await background();
    await job.hover(); await expect.poll(background).not.toBe(before);
    await job.click();
    await expect(job).toHaveAttribute('aria-expanded', 'true');
    await expect(page.getByText(/Last update/)).toContainText('read only');
    const check = page.getByRole('button', { name: 'Check again', exact: true });
    const pending = await hold(page, path, r => r.abort());
    await check.click(); await pending.arrived;
    await expect(check).toBeDisabled();
    await expect(page.getByText(/Checking again/)).toContainText('Last checked at');
    await expect(job).toBeVisible();
    pending.release();
    await expect(page.getByText(/out of date/)).toBeVisible();
    await page.context().setOffline(true);
    await expect(page.getByText(/Offline. Showing/)).toContainText('Last checked at');
    await expect(check).toBeDisabled();
    await page.context().setOffline(false);
    // Other workers may have queued jobs on the same synthetic server.
    await page.route(path, async r => {
        const response = await r.fetch();
        await r.fulfill({ response, json: { ...await response.json(), work: [] } });
    }, { times: 1 });
    await check.click();
    await expect(page.getByText('Nothing waits, and nothing has failed.')).toBeVisible();
    await expect(job).toHaveCount(0);
    await page.route(path, r => r.fulfill({ status: 403, json: { code: 'forbidden', message: 'Denied', retryable: false, traceId: 'test' } }));
    await check.click();
    await expect(page.getByText('Only an administrator can open this page.')).toBeVisible();
    await expect(page.locator('main dl')).toHaveCount(0);
});

test('11-T15 presence mismatch: hide conflicting details, refresh and show only a permitted name', async ({ page }) => {
    await kitchen(page, 'The quay');
    await connected(page);
    await page.route('**/people/*', async r => {
        const response = await r.fetch(), j = await response.json();
        await r.fulfill({ response, json: { ...j, here: false, name: 'A mismatched record' } });
    }, { times: 1 });
    await page.getByRole('button', { name: /^Here with you/ }).first().click();
    const panel = page.locator('.panel');
    await panel.getByRole('button', { name: 'Robin', exact: true }).first().click();
    await expect(panel.getByRole('alert')).toContainText('no longer agree');
    await expect(panel).not.toContainText('A mismatched record');
    await expect(panel.getByTestId('fact')).toHaveCount(0);
    await panel.getByRole('button', { name: 'Check who is here' }).click();
    await expect(panel.locator('#person')).toHaveText('Robin');
    await expect(panel).toContainText('Nothing you have noticed or been told.');
    await page.route('**/people/*', r => r.fulfill({ status: 403, json: { code: 'forbidden', message: 'Private detail', traceId: 'test', retryable: false } }));
    await panel.getByRole('button', { name: /Sam/ }).first().click();
    await expect(panel.locator('#person')).toHaveText('Not here any more');
    await expect(panel).not.toContainText('Private detail');
    await expect(panel.getByRole('button', { name: /Sam/ })).toHaveCount(0);
});

test('11-T15 character offline: inspect the last check without current clothing or live actions', async ({ page }) => {
    const disconnect = await interruptibleStream(page);
    await kitchen(page, 'Still waters');
    await connected(page);
    const chip = page.getByRole('button', { name: /^Here with you/ }).first();
    await page.mouse.move(0, 0);
    const colour = () => chip.evaluate(e => getComputedStyle(e).backgroundColor);
    const initial = await colour();
    await chip.hover();
    await expect.poll(colour).not.toBe(initial);
    await chip.click();
    const panel = page.locator('.panel');
    await panel.getByRole('button', { name: 'Robin', exact: true }).first().click();
    await expect(panel.locator('#person')).toHaveText('Robin');
    await disconnect();
    await expect(panel).toContainText('Offline. Last checked at');
    await expect(panel).not.toContainText('Wearing');
    await expect(panel.getByRole('button', { name: 'Relationship', exact: true })).toBeDisabled();
});

test('11-T15 character reader: no one in sight and no correction controls', async ({ page }) => {
    const k = await kitchen(page, 'The last guest', ['person']);
    await k.change('/commands', { ops: [k.op('person.set', { who: 'Sam', mood: 'calm' })] });
    await page.route('**/stories/*/view*', async r => {
        const response = await r.fetch(), j = await response.json();
        await r.fulfill({ response, json: { ...j, story: { ...j.story, role: 'viewer' }, scene: { ...j.scene, people: [] } } });
    });
    await page.reload(); await connected(page);
    await page.getByRole('button', { name: 'Character', exact: true }).first().click();
    const panel = page.locator('.panel');
    await expect(panel).toContainText('No one else is in sight.');
    await expect(panel).toContainText('Read only.');
    await panel.getByTestId('fact').filter({ hasText: 'calm' }).locator('summary').click();
    await expect(panel.getByRole('button', { name: /Put it right|Take it out/ })).toHaveCount(0);
});

test('11-T15 tools: keep the saved story during a delayed refresh and retry a stale view', async ({ page }) => {
    await kitchen(page, 'After the rain');
    await connected(page);
    const pending = await hold(page, '**/view?lines=1', r => r.abort());
    await box(page).fill('A quiet walk.');
    await send(page).click();
    await pending.arrived;
    await expect(page.getByTestId('message')).toHaveCount(2);
    await expect(page.locator('#story-status')).toContainText('Updating story tools');
    await expect(page.getByTestId('strip-people')).toHaveCount(0);
    pending.release();
    const refresh = page.getByRole('button', { name: 'Refresh story', exact: true });
    await expect(refresh).toBeVisible();
    await shot(page, 'stale-tools');
    await refresh.click();
    await expect(page.getByTestId('strip-people')).toContainText('Robin');
    await expect(page.getByTestId('message')).toHaveCount(2);
    await page.getByRole('button', { name: /^Connection/ }).click();
    const summary = page.getByText('Turn receipt', { exact: true });
    const background = () => summary.evaluate(el => getComputedStyle(el).backgroundColor);
    const before = await background();
    await summary.hover(); await expect.poll(background).not.toBe(before);
    await summary.click();
    await expect(page.locator('.receipt')).toContainText('Your turn and the reply were saved.');
    await shot(page, 'turn-receipt');
    await expect(page.locator('.receipt button')).toHaveCount(0);
    await expect(page.locator('.receipt')).not.toContainText('A quiet walk.');
});

test('11-T15 shell: disabled routes explain loading, then navigation and draft hover respond', async ({ page }) => {
    await kitchen(page, 'A new page');
    const view = await hold(page, '**/stories/*/view*');
    await page.reload(); await view.arrived;
    const nav = page.locator('.rail').getByRole('button', { name: 'Inventory', exact: true });
    await expect(nav).toBeDisabled();
    await expect(page.getByRole('status', { name: 'Story connection' })).toContainText('Loading the story');
    await expect(nav).toHaveAccessibleDescription(/Loading the story/);
    view.release(); await connected(page);
    await expect(nav).toBeEnabled();
    const colour = () => nav.evaluate(e => getComputedStyle(e).backgroundColor);
    const old = await colour();
    await nav.hover(); await expect.poll(colour).not.toBe(old);
    const border = () => page.locator('.write').evaluate(e => getComputedStyle(e).borderColor);
    const idle = await border();
    await box(page).hover(); await expect.poll(border).not.toBe(idle);
    await box(page).fill('Write locally.');
    await expect(page.getByRole('status', { name: 'Turn status' })).toHaveText('Draft, kept on this device');
    await page.reload(); await expect(box(page)).toHaveValue('Write locally.');
});

test('11-T15 session refresh: hide the old story until the new identity is verified', async ({ page }) => {
    await kitchen(page, 'Across the water');
    await connected(page);
    await box(page).fill('I stay here.');
    const read = await hold(page, '**/api/v2/me', r => r.abort());
    await page.evaluate(() => {
        const events = new BroadcastChannel('cn2-account');
        events.postMessage('in'); events.close();
    });
    await read.arrived;
    await expect(page.getByText(/Checking a new session/)).toBeVisible();
    await expect(box(page)).toHaveCount(0);
    await expect(page.getByText('Across the water')).toHaveCount(0);
    read.release();
    await page.getByRole('button', { name: 'Check session now' }).click();
    await connected(page);
    await expect(box(page)).toHaveValue('I stay here.');
});

test('11-T15 failed reply: review without retry, withhold private text and explain a missing fragment', async ({ page }) => {
    await kitchen(page, 'The footbridge');
    await connected(page);
    let posts = 0;
    const attemptId = crypto.randomUUID();
    await page.route('**/turns', r => r.fulfill({ status: 202, json: {
        attemptId, duplicate: false, status: 'discarded', reason: ['failed', 'withheld', 'interrupted'][posts++],
    } }));
    let reads = 0;
    await page.route('**/turns/*', r => ++reads === 1
        ? r.fulfill({ json: { attemptId, status: 'discarded', reason: 'failed', playerText: 'I wait.', text: '' } })
        : r.fulfill({ status: 404, json: { code: 'missing', message: 'Gone', traceId: 'test', retryable: false } }));
    await box(page).fill('I wait.');
    await send(page).click();
    await expect.poll(() => reads).toBe(1);
    await page.getByRole('button', { name: 'Review draft' }).click();
    await expect(box(page)).toBeFocused();
    await expect(box(page)).toHaveValue('I wait.');
    expect(posts).toBe(1);
    await send(page).click();
    await expect(page.getByRole('alert')).toContainText('withheld for privacy');
    await page.getByRole('button', { name: /^Connection/ }).click();
    await page.getByText('Turn receipt', { exact: true }).click();
    await expect(page.locator('.receipt')).toContainText('withheld for privacy');
    await page.keyboard.press('Escape');
    expect(reads).toBe(1);
    await send(page).click();
    await expect(page.getByText('The unfinished reply is unavailable.')).toBeVisible();
    await expect(box(page)).toHaveValue('I wait.');
    expect(posts).toBe(3);
});
