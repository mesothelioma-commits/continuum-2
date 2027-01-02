// P03.4 in a real browser against the real server: type a turn, watch the mock reply stream as unsaved text, see
// it committed once. Reconnects (dropped network, reload, a second browser) show the same reply exactly once.
import { test, expect, type Page, type Browser, type BrowserContext } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import net from 'node:net';

/** A relay between browser and server that the tests can cut (every open connection dropped, new ones refused) and restore. */
function relay(listenPort: number, targetPort: number) {
    const sockets = new Set<net.Socket>();
    let cut = false;
    const server = net.createServer(client => {
        if (cut) { client.destroy(); return; }
        const upstream = net.connect(targetPort, '127.0.0.1');
        for (const s of [client, upstream]) { sockets.add(s); s.on('close', () => sockets.delete(s)); s.on('error', () => {}); }
        client.pipe(upstream).pipe(client);
    });
    return {
        start: () => new Promise<void>(r => server.listen(listenPort, '127.0.0.1', () => r())),
        stop: () => new Promise<void>(r => { for (const s of sockets) s.destroy(); server.close(() => r()); }),
        cut: () => { cut = true; for (const s of sockets) s.destroy(); },
        restore: () => { cut = false; },
        url: `http://127.0.0.1:${listenPort}`,
    };
}
const net1 = relay(5291 + Number(process.env['TEST_PARALLEL_INDEX'] ?? 0), 5290); // one for each worker
const isClassic = () => test.info().project.name === 'classic';
const useShell = (c: BrowserContext) => c.addInitScript(s => sessionStorage.setItem('cn2.10:shell', s), isClassic() ? 'classic' : 'new');
test.beforeEach(({ context }) => useShell(context));
/** Bring a tool up: the first shell shows them all at once, the new one has one panel. */
async function see(page: Page, tool: 'Scene' | 'Modules') {
    if (isClassic()) {
        const box = page.locator('details.modules');
        if (tool === 'Modules' && await box.getAttribute('open') === null) await box.locator('summary.module-title').click();
        return;
    }
    const b = page.getByRole('navigation', { name: 'Story and tools' }).getByRole('button', { name: tool });
    if (await b.getAttribute('aria-pressed') !== 'true') await b.click();
    await expect(page.getByRole('heading', { name: tool, exact: true })).toBeVisible();
}
test.beforeAll(() => net1.start());
test.afterAll(() => net1.stop());

const REPLY = 'Robin sets the mug down, glances at the clock and smiles. "Five minutes, then we go," she says, already reaching for her coat.';

async function signIn(page: Page, name: string, base = '') {
    await page.goto(`${base}/`);
    await page.getByLabel('Name').fill(name);
    await page.getByLabel('Password').fill(`${name} long password`);
    await page.getByRole('button', { name: 'Sign in' }).click();
    await expect(page.getByRole('heading', { name: 'Your stories' })).toBeVisible();
}
async function newStory(page: Page, title: string) {
    await page.getByLabel('New story title').fill(title); await page.getByText('Who, where, when and which world').click(); await page.getByLabel('What it starts with').selectOption('blank');
    await page.getByRole('button', { name: 'Start story' }).click();
    await expect(page.getByRole('heading', { name: title })).toBeVisible();
    await expect(page.getByRole('status', { name: 'Story connection' })).toHaveText('');
}
async function send(page: Page, text: string) {
    await page.getByLabel('Your turn').fill(text);
    await page.getByLabel('Your turn').press('Enter');
    await expect(page.getByTestId('pending')).toContainText('Writing… not saved yet');
}
const messages = (page: Page) => page.getByTestId('message');
async function expectCommittedOnce(page: Page, player: string) {
    await expect(page.getByTestId('pending')).toHaveCount(0, { timeout: 15_000 });
    await expect(messages(page)).toHaveText([`You${player}`, `Narrator${REPLY}`]);
}
async function secondBrowser(browser: Browser, name: string, url: string) {
    const ctx = await browser.newContext();
    await useShell(ctx);
    const page = await ctx.newPage();
    await signIn(page, name);
    await page.goto(url);
    return { ctx, page };
}

test('a turn streams as unsaved text, then is saved once; the draft clears', async ({ page }) => {
    await signIn(page, 'Alex');
    await newStory(page, 'Harbor one');
    await send(page, 'I take the mug.');
    await expect(page.getByTestId('pending')).toContainText('glances');
    await expectCommittedOnce(page, 'I take the mug.');
    await expect(page.getByLabel('Your turn')).toHaveValue('');
    await page.reload(); // a page loaded after the save shows it once too
    await expect(page.getByRole('status', { name: 'Story connection' })).toHaveText('');
    await expect(messages(page)).toHaveText([`YouI take the mug.`, `Narrator${REPLY}`]);
});

test('a dropped network mid-reply: the panel says offline, reconnects, and shows the reply exactly once', async ({ page }) => {
    await signIn(page, 'Alex', net1.url);
    await newStory(page, 'Harbor two');
    await send(page, 'I wait.');
    await expect(page.getByTestId('pending')).toContainText('glances');
    net1.cut();
    await expect(page.getByRole('status', { name: 'Story connection' })).toContainText('Offline', { timeout: 10_000 });
    await page.waitForTimeout(1500); // words keep arriving on the server meanwhile
    net1.restore();
    await expect(page.getByRole('status', { name: 'Story connection' })).toHaveText('', { timeout: 10_000 });
    await expectCommittedOnce(page, 'I wait.');
});

test('a reload mid-reply resumes the same reply and saves it once', async ({ page }) => {
    await signIn(page, 'Alex');
    await newStory(page, 'Harbor three');
    await send(page, 'I look at the clock.');
    await expect(page.getByTestId('pending')).toContainText('glances');
    await expect.poll(()=>page.evaluate(()=>JSON.parse(sessionStorage.getItem('cn2.turn-times')??'[]').at(-1)?.firstFrame)).toBeGreaterThan(0);
    await page.reload();
    await expect(page.getByTestId('pending')).toContainText('glances');
    await expectCommittedOnce(page, 'I look at the clock.');
    await expect.poll(()=>page.evaluate(()=>JSON.parse(sessionStorage.getItem('cn2.turn-times')??'[]').at(-1)?.finalFrame)).toBeGreaterThan(0);
    const marks=await page.evaluate(()=>JSON.parse(sessionStorage.getItem('cn2.turn-times')!));
    expect(marks).toHaveLength(1);
    expect(marks[0].received).toBeGreaterThanOrEqual(marks[0].firstFrame);
    expect(marks[0].finalFrame).toBeGreaterThanOrEqual(marks[0].received);
    expect(JSON.stringify(marks)).not.toMatch(/glances|clock/);
});

test('a second browser opened mid-reply follows the same reply, and both show it once', async ({ page, browser }) => {
    await signIn(page, 'Alex');
    await newStory(page, 'Harbor four');
    // Signed in beforehand: on a busy machine that can take longer than the whole reply. The story is opened mid-reply.
    const other = await secondBrowser(browser, 'Alex', '/');
    await send(page, 'I put on my coat.');
    await expect(page.getByTestId('pending')).toContainText('glances');
    await other.page.goto(page.url());
    await expect(other.page.getByTestId('pending')).toContainText('glances');
    await expectCommittedOnce(page, 'I put on my coat.');
    await expectCommittedOnce(other.page, 'I put on my coat.');
    await expect(other.page.getByRole('button', { name: 'Send' })).toBeDisabled(); // nothing typed there
    await other.ctx.close();
});

test('another account opening the story\'s address sees only "not found"', async ({ page, browser }) => {
    await signIn(page, 'Alex');
    await newStory(page, 'Private harbor');
    const other = await secondBrowser(browser, 'Blair', page.url());
    await expect(other.page.getByRole('heading', { name: 'Story not found' })).toBeVisible();
    await expect(other.page.getByText('Private harbor')).toHaveCount(0);
    await other.ctx.close();
});

test('a draft written offline survives a reload and is sent once back online', async ({ page }) => {
    await signIn(page, 'Alex', net1.url);
    await newStory(page, 'Harbor five');
    net1.cut();
    await expect(page.getByRole('status', { name: 'Story connection' })).toContainText('Offline', { timeout: 10_000 });
    await page.getByLabel('Your turn').fill('Written while offline.');
    await expect(page.getByRole('button', { name: 'Send' })).toBeDisabled();
    net1.restore();
    await page.reload();
    await expect(page.getByLabel('Your turn')).toHaveValue('Written while offline.');
    await expect(page.getByRole('status', { name: 'Story connection' })).toHaveText('', { timeout: 10_000 });
    await page.getByRole('button', { name: 'Send' }).click();
    await expectCommittedOnce(page, 'Written while offline.');
});

test('axe finds no accessibility violations on sign-in, the story list, and the panel idle and streaming', async ({ page }) => {
    const axe = async () => (await new AxeBuilder({ page }).analyze()).violations.map(v => `${v.id}: ${v.nodes.length}`);
    await page.goto('/');
    await expect(page.getByLabel('Name')).toBeVisible();
    expect(await axe()).toEqual([]);
    await signIn(page, 'Alex');
    expect(await axe()).toEqual([]);
    await newStory(page, 'Harbor six');
    expect(await axe()).toEqual([]);
    await send(page, 'Hello.');
    expect(await axe()).toEqual([]);
});

test('P04: two tabs of one browser pass the mug and move the clock, and both show one state, live and after a reload', async ({ page }) => {
    await signIn(page, 'Alex');
    await page.getByLabel('New story title').fill('Mug test');
    await page.getByText('Who, where, when and which world').click(); await page.getByLabel('What it starts with').selectOption('mug');
    await page.getByRole('button', { name: 'Start story' }).click();
    await see(page, 'Scene');
    await expect(page.getByTestId('holder-mug')).toHaveText('mug: held by Robin');
    await expect(page.getByTestId('clock')).toHaveText('Day 1, 00:00');
    const tab2 = await page.context().newPage();
    await tab2.goto(page.url());
    await see(tab2, 'Scene');
    await expect(tab2.getByTestId('holder-mug')).toHaveText('mug: held by Robin');

    await page.getByRole('button', { name: 'Give the mug to Sam' }).click();
    for (const p of [page, tab2]) await expect(p.getByTestId('holder-mug')).toHaveText('mug: held by Sam'); // tab 2 follows without a reload
    await tab2.getByRole('button', { name: 'Advance 10 minutes' }).click();
    for (const p of [page, tab2]) await expect(p.getByTestId('clock')).toHaveText('Day 1, 00:10');
    await page.getByRole('button', { name: 'Give the mug to Robin' }).click();
    await expect(tab2.getByTestId('holder-mug')).toHaveText('mug: held by Robin');
    await tab2.getByRole('button', { name: 'Advance 10 minutes' }).click();
    for (const p of [page, tab2]) {
        await expect(p.getByTestId('clock')).toHaveText('Day 1, 00:20');
        await expect(p.getByTestId('holder-mug')).toHaveText('mug: held by Robin');
    }
    for (const p of [page, tab2]) {
        await p.reload();
        await see(p, 'Scene');
        await expect(p.getByTestId('holder-mug')).toHaveText('mug: held by Robin');
        await expect(p.getByTestId('clock')).toHaveText('Day 1, 00:20');
    }
    await expect(page.getByRole('alert')).toHaveCount(0);
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
    await tab2.close();
});

test('P05: two tabs update, disable and roll back the story\'s modules; a refused change is explained and changes nothing', async ({ page }) => {
    await signIn(page, 'Alex');
    await page.getByLabel('New story title').fill('Module test');
    await page.getByText('Who, where, when and which world').click(); await page.getByLabel('What it starts with').selectOption('mug');
    await page.getByRole('button', { name: 'Start story' }).click();
    await see(page, 'Scene');
    await expect(page.getByTestId('places')).toHaveText('Robin: Kitchen · Sam: Kitchen');
    const tab2 = await page.context().newPage();
    await tab2.goto(page.url());
    for (const p of [page, tab2]) await see(p, 'Modules');
    await expect(tab2.getByTestId('module-place')).toContainText('place 1.0.0');

    await page.getByRole('button', { name: 'Update place to 1.1.0' }).click();
    for (const p of [page, tab2]) await expect(p.getByTestId('module-place')).toContainText('place 1.1.0');
    // Place cannot go while item needs it: refused with the reason, and nothing changes.
    await tab2.getByRole('button', { name: 'Disable place' }).click();
    await expect(tab2.getByRole('alert')).toContainText('item requires place');
    await expect(page.getByTestId('module-place')).toContainText('place 1.1.0');
    await tab2.getByRole('button', { name: 'Roll back the last module change' }).click();
    for (const p of [page, tab2]) await expect(p.getByTestId('module-place')).toContainText('place 1.0.0');

    await page.getByRole('button', { name: 'Disable item' }).click();
    for (const p of [page, tab2]) {
        await expect(p.getByTestId('module-item')).toHaveCount(0);
        await see(p, 'Scene');
        await expect(p.getByTestId('holder-mug')).toHaveCount(0);
    }
    await see(tab2, 'Modules');
    await tab2.getByRole('button', { name: 'Install item (restores its records)' }).click();
    for (const p of [page, tab2]) { await see(p, 'Scene'); await expect(p.getByTestId('holder-mug')).toHaveText('mug: held by Robin'); }
    await page.reload();
    await expect(page.getByTestId('holder-mug')).toHaveText('mug: held by Robin');
    await see(page, 'Modules');
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
    await tab2.close();
});

// ---- the ce9ebc9 audit (evidence/audit-ce9ebc9) -----------------------------------------------------------------

const storyIdOf = (page: Page) => /\/stories\/([0-9a-f-]{36})$/.exec(new URL(page.url()).pathname)![1]!;
/** A request made by the signed-in page itself, with its session and CSRF token, as the app would. */
async function pageApi(page: Page, method: string, path: string, body?: object) {
    return page.evaluate(async ([m, p, b]) => {
        const me = await (await fetch('/api/v2/me')).json() as { csrf: string };
        const r = await fetch(`/api/v2${p}`, { method: m as string, headers: { 'x-cn2-csrf': me.csrf, 'x-cn2-protocol': '2.1', ...(b ? { 'content-type': 'application/json' } : {}) }, ...(b ? { body: JSON.stringify(b) } : {}) });
        return { status: r.status, body: await r.json().catch(() => null) };
    }, [method, path, body] as const);
}

test('A04: a turn this page sent but never saw finish gives its text back on the next load', async ({ page }) => {
    await signIn(page, 'Alex');
    await newStory(page, 'Harbor recover');
    const id = storyIdOf(page);
    // As if the page had sent a turn and closed before learning its fate, and the server never received it.
    const me = (await pageApi(page, 'GET', '/me')).body as { accountId: string };
    const v = (await pageApi(page, 'GET', `/stories/${id}/view`)).body as { head: string; branch: { id: string } };
    const key = `cn2.10:sent:${JSON.stringify([me.accountId, id, v.branch.id, 'story'])}`;
    await page.evaluate(([k, rec]) => localStorage.setItem(k, rec), [key, JSON.stringify({ commandId: crypto.randomUUID(), expectedHead: v.head, text: 'The words I sent.' })] as const);
    await page.reload();
    await expect(page.getByLabel('Your turn')).toHaveValue('The words I sent.');
    await expect(page.getByRole('alert')).toContainText('did not reach the story');
    expect(await page.evaluate(k => localStorage.getItem(k), key)).toBeNull();
    // A turn that is saved leaves nothing to give back.
    await page.getByRole('button', { name: 'Send' }).click();
    await expectCommittedOnce(page, 'The words I sent.');
    await page.reload();
    await expect(page.getByLabel('Your turn')).toHaveValue('');
    await expect(page.getByRole('alert')).toHaveCount(0);
});

test('A01: a fork at the same point is a change an open tab notices: its next turn names the new branch', async ({ page }) => {
    await signIn(page, 'Alex');
    await newStory(page, 'Harbor fork');
    const id = storyIdOf(page);
    const tab2 = await page.context().newPage();
    await tab2.goto(page.url());
    await expect(tab2.getByRole('status', { name: 'Story connection' })).toHaveText('');
    const v = (await pageApi(page, 'GET', `/stories/${id}/view`)).body as { head: string; branch: { id: string } };
    const told = tab2.waitForResponse(r => r.url().includes(`/stories/${id}/view`));
    const fork = await pageApi(page, 'POST', `/stories/${id}/forks`, { commandId: crypto.randomUUID(), expectedHead: v.head, atSeq: 0, makeCurrent: true });
    expect(fork.status).toBe(201);
    const child = (fork.body as { branchId: string }).branchId;
    expect(child).not.toBe(v.branch.id);
    await (await told).finished();
    await tab2.evaluate(() => new Promise(r => requestAnimationFrame(() => setTimeout(r, 0))));
    // Tab 2 was told the story changed and read it again: the turn it sends is planned on the child.
    const sent = tab2.waitForRequest(r => r.url().endsWith(`/stories/${id}/turns`) && r.method() === 'POST');
    await send(tab2, 'On the new branch.');
    expect((await sent).postDataJSON().expectedHead).toBe(`s0@${child}`);
    await expectCommittedOnce(tab2, 'On the new branch.');
    await expect(tab2.getByRole('alert')).toHaveCount(0);
    await tab2.close();
});
