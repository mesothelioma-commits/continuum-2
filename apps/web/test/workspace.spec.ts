// What the new workspace adds (P10.1): the same page on a desk, an open fold, a phone and a fold's cover, by keyboard
// and by touch; the reader is never moved; one account's text never shows for another.
import { test, expect, type Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import AxeBuilder from '@axe-core/playwright';

async function signIn(page: Page, name = 'Alex') {
    await page.goto('/');
    await page.getByLabel('Name').fill(name);
    await page.getByLabel('Password').fill(`${name} long password`);
    await page.getByRole('button', { name: 'Sign in' }).click();
    await expect(page.getByRole('heading', { name: 'Your stories' })).toBeVisible();
}
async function newStory(page: Page, title: string, world = false) {
    await page.getByLabel('New story title').fill(title);
    await page.getByText('Who, where, when and which world').click(); await page.getByLabel('What it starts with').selectOption(world ? 'mug' : 'blank');
    await page.getByRole('button', { name: 'Start story' }).click();
    await expect(page.getByTestId('strip-link')).toHaveText('Connected');
}
const box = (page: Page) => page.getByLabel('Your turn');
const axe = async (page: Page) => (await new AxeBuilder({ page }).analyze()).violations.map(v => `${v.id}: ${v.nodes.map(n => n.target).join(' ')}`);
async function turn(page: Page, text: string) {
    const before = await page.getByTestId('message').count();
    await box(page).fill(text);
    await page.getByRole('button', { name: 'Send' }).click();
    await expect(page.getByTestId('message')).toHaveCount(before + 2, { timeout: 15_000 });
}
/** Nothing sticks out sideways, and everything one can press is big enough and on the screen. */
async function fits(page: Page) {
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
    const small = await page.evaluate(() => [...document.querySelectorAll('button, a, select, textarea')].filter(e => e.checkVisibility()).map(e => ({ e, r: e.getBoundingClientRect() }))
        .filter(({ r }) => r.height < 43.5 || r.width < 43.5 || r.left < -0.5 || r.right > innerWidth + 0.5).map(({ e, r }) => `${e.textContent || e.id} ${Math.round(r.width)}x${Math.round(r.height)}`));
    expect(small).toEqual([]);
}

for (const [name, width, height] of [['desk', 1440, 900], ['open fold', 824, 618], ['phone', 390, 844], ['cover', 390, 560], ['narrowest', 320, 640]] as const) {
    test(`${name} ${width}x${height}: a turn, every panel, no sideways scrolling, no axe finding`, async ({ page }) => {
        await page.setViewportSize({ width, height });
        await signIn(page);
        await newStory(page, `Room ${name}`, true);
        await fits(page); expect(await axe(page)).toEqual([]);
        await turn(page, 'I take the mug.');
        expect(await page.getByRole('region', { name: 'Story' }).evaluate(e => e.clientHeight)).toBeGreaterThan(height * 0.45);
        const wide = width >= 1000;
        for (const tool of ['Scene', 'Modules', 'Reading']) {
            if (wide) await page.getByRole('button', { name: tool, exact: true }).click();
            else { await page.getByRole('button', { name: 'More' }).click(); await page.locator('.panel').getByRole('button', { name: tool, exact: true }).click(); }
            await expect(page.getByRole('heading', { name: tool, exact: true })).toBeFocused();
            await fits(page); expect(await axe(page)).toEqual([]);
            // Beside the story there is no need to stop it; over it, it cannot be reached by accident.
            expect(await page.locator('main').evaluate(e => (e as HTMLElement).inert)).toBe(!wide);
            await page.keyboard.press('Escape');
            await expect(page.locator('.panel')).toHaveCount(0);
        }
    });
}

test('Back closes the panel before it leaves the story, a reload keeps it, and focus goes back to what opened it', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await signIn(page); await newStory(page, 'Back');
    const url = page.url(), scene = page.getByRole('navigation', { name: 'Story', exact: true }).getByRole('button', { name: 'Scene' });
    await scene.focus(); await page.keyboard.press('Enter');
    await expect(page.getByRole('heading', { name: 'Scene' })).toBeVisible();
    await page.reload();
    await expect(page.getByRole('heading', { name: 'Scene' })).toBeVisible();
    await page.goBack();
    await expect(page.locator('.panel')).toHaveCount(0);
    expect(page.url()).toBe(url);
    await scene.focus(); await page.keyboard.press('Enter'); await page.keyboard.press('Escape');
    await expect(scene).toBeFocused();
    await page.goBack();
    await expect(page.getByRole('heading', { name: 'Your stories' })).toBeVisible();
});

test('keyboard: Enter sends, Shift+Enter does not, and choosing a word does not; the full page keeps the same box and caret', async ({ page }) => {
    await signIn(page); await newStory(page, 'Keys');
    await box(page).focus();
    await page.keyboard.type('One'); await page.keyboard.press('Shift+Enter'); await page.keyboard.type('two');
    await expect(box(page)).toHaveValue('One\ntwo');
    await box(page).dispatchEvent('keydown', { key: 'Enter', keyCode: 229, isComposing: true, bubbles: true });
    await expect(page.getByTestId('sent')).toHaveCount(0); await expect(page.getByTestId('pending')).toHaveCount(0);
    await box(page).evaluate((e: HTMLTextAreaElement) => { e.setSelectionRange(2, 5); (window as any).same = e; });
    await page.getByRole('button', { name: 'Write on the full page' }).click();
    await expect(box(page)).toBeFocused();
    expect(await box(page).evaluate((e: HTMLTextAreaElement) => [e === (window as any).same, e.selectionStart, e.selectionEnd, e.clientHeight > innerHeight / 2])).toEqual([true, 2, 5, true]);
    await page.setViewportSize({ width: 390, height: 560 }); // folded while writing
    expect(await box(page).evaluate((e: HTMLTextAreaElement) => [e === (window as any).same, e.selectionStart, e.selectionEnd, document.activeElement === e])).toEqual([true, 2, 5, true]);
    await page.keyboard.press('Escape');
    await page.keyboard.press('Control+End'); await page.keyboard.press('Enter');
    await expect(page.getByTestId('message')).toHaveCount(2, { timeout: 15_000 });
    await expect(page.getByTestId('turn-state')).toHaveText('Saved');
    await expect(page.getByTestId('announce')).toHaveText('The reply is finished and saved.');
});

test('touch: Enter starts a new line and Send sends', async ({ browser }) => {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
    const page = await ctx.newPage();
    await signIn(page); await newStory(page, 'Touch');
    await box(page).tap(); await page.keyboard.type('One'); await page.keyboard.press('Enter'); await page.keyboard.type('two');
    await expect(box(page)).toHaveValue('One\ntwo');
    await page.getByRole('button', { name: 'Send' }).tap();
    await expect(page.getByTestId('message')).toHaveCount(2, { timeout: 15_000 });
    await ctx.close();
});

test('someone reading further up stays there while a reply is written, a panel opens and the window changes', async ({ page }) => {
    test.setTimeout(60_000);
    await page.setViewportSize({ width: 1100, height: 500 });
    await signIn(page); await newStory(page, 'Long');
    for (let i = 1; i <= 4; i++) await turn(page, `Turn ${i}. ${'I look around the harbor and take my time. '.repeat(12)}`);
    const read = page.getByRole('region', { name: 'Story' });
    await box(page).fill('One more.'); await page.getByRole('button', { name: 'Send' }).click();
    await expect(page.getByTestId('pending')).toBeVisible();
    await read.evaluate(e => { e.scrollTop = e.scrollHeight / 3; });
    /** The line at the top edge and how far into it the edge is. */
    const at = () => read.evaluate(e => { const top = e.getBoundingClientRect().top; for (const l of e.querySelectorAll<HTMLElement>('[data-line]')) { const r = l.getBoundingClientRect(); if (r.bottom > top) return { id: l.dataset['line'], part: (top - r.top) / r.height }; } return null; });
    await expect(page.getByRole('button', { name: /Jump to latest/ })).toBeVisible();
    const before = (await at())!;
    const still = async () => { await expect.poll(async () => { const n = (await at())!; return n.id === before.id && Math.abs(n.part - before.part) < 0.05; }).toBe(true); };
    await expect(page.getByRole('button', { name: 'New below. Jump to latest' })).toBeVisible();
    await still();
    await expect(page.getByTestId('message')).toHaveCount(10, { timeout: 15_000 });
    await still();
    await page.getByRole('button', { name: 'Scene', exact: true }).click(); await still();
    await page.setViewportSize({ width: 600, height: 700 }); await still();
    await page.setViewportSize({ width: 1100, height: 500 }); await still();
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: /Jump to latest/ }).click();
    await expect.poll(() => read.evaluate(e => e.scrollHeight - e.scrollTop - e.clientHeight)).toBeLessThan(3);
});

test('another account in this browser sees nothing of the first, in any tab; each finds its own draft again', async ({ page }) => {
    await signIn(page); await newStory(page, 'Mine alone');
    await box(page).fill('Only for me.');
    const tab2 = await page.context().newPage();
    await tab2.goto(page.url());
    await expect(box(tab2)).toHaveValue('Only for me.');
    await page.getByRole('button', { name: /Sign out/ }).click();
    await expect(page.getByRole('heading', { name: 'Sign in to Continuum' })).toBeVisible();
    await expect(tab2.getByRole('heading', { name: 'Sign in to Continuum' })).toBeVisible(); // told, without being touched
    await expect(tab2.getByText('Mine alone')).toHaveCount(0);
    await signIn(page, 'Blair');
    await expect(tab2.getByRole('heading', { name: 'Story not found' })).toBeVisible();
    await expect(page.getByText('Mine alone')).toHaveCount(0);
    expect(await tab2.locator('body').innerText()).not.toContain('Only for me.');
    await page.getByRole('button', { name: 'Sign out' }).click();
    await signIn(page);
    await expect(box(tab2)).toHaveValue('Only for me.');
});

test('a session that ended: back to signing in, and then to the same story with the draft', async ({ page }) => {
    await signIn(page); await newStory(page, 'Ended');
    await box(page).fill('Half a thought');
    await page.context().clearCookies();
    await page.getByRole('button', { name: 'Send' }).click();
    await expect(page.getByText('Your session ended.')).toBeVisible();
    await page.getByLabel('Name').fill('Alex'); await page.getByLabel('Password').fill('Alex long password');
    await page.getByRole('button', { name: 'Sign in' }).click();
    await expect(page.getByRole('heading', { name: 'Ended' })).toBeVisible();
    await expect(box(page)).toHaveValue('Half a thought');
});

test('every colour theme passes axe with the story, a panel and the voices on screen; the choice stays', async ({ page }) => {
    test.setTimeout(60_000);
    await signIn(page, 'Dale'); await newStory(page, 'Themes', true);
    await turn(page, 'I say "hello" and *wave*.');
    await expect(page.locator('.quote').first()).toHaveText('"hello"');
    expect(await page.getByTestId('message').first().textContent()).toBe('YouI say "hello" and *wave*.');
    await page.getByRole('button', { name: 'Reading', exact: true }).click();
    for (const t of ['Graphite', 'AMOLED', 'Light', 'Contrast', 'WarmPaper', 'Monochrome']) {
        await page.getByLabel('Colours').selectOption(t);
        expect(await axe(page), t).toEqual([]);
    }
    await page.getByLabel('Text size').selectOption('32');
    await fits(page);
    await page.reload();
    await expect(page.getByLabel('Colours')).toHaveValue('Monochrome');
    expect(await page.evaluate(() => document.documentElement.dataset['theme'])).toBe('Monochrome');
});

test('Home: a story saved to this device comes back as a new one; a damaged file is refused; a backup of everything', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await signIn(page); await newStory(page, 'Keep me', true);
    await turn(page, 'I say "hello".');
    await page.goto('/');
    await page.getByTestId('story').filter({ hasText: 'Keep me' }).first().getByText('More', { exact: true }).click();
    const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('link', { name: 'Save a copy of Keep me', exact: true }).first().click()]);
    expect(download.suggestedFilename()).toMatch(/^Keep me 20\d\d-\d\d-\d\d\.json$/);
    const text = await readFile((await download.path())!, 'utf8'), file = (name: string, t: string) => ({ name, mimeType: 'application/json', buffer: Buffer.from(t) });
    await page.getByLabel('Story file').setInputFiles(file('bad.json', text.replace('hello', 'jello')));
    await expect(page.getByRole('alert')).toContainText('damaged'); await expect(page.getByRole('button', { name: 'Restore as a new story' })).toBeDisabled();
    await page.getByLabel('Story file').setInputFiles(file('good.json', text));
    await page.getByRole('button', { name: 'Restore as a new story' }).click();
    await expect(page.getByText('Restored: 1 turn, 1 branch.')).toBeVisible();
    await page.getByRole('button', { name: 'Back up now' }).click();
    await expect(page.getByTestId('last-backup')).toContainText('Last backup: ');
    await fits(page); expect(await axe(page)).toEqual([]);
    await page.getByRole('button', { name: 'Open Keep me (copy)' }).click();
    await expect(page.getByTestId('message').first()).toHaveText('YouI say "hello".');
    await page.getByRole('button', { name: 'Scene', exact: true }).click();
    await expect(page.getByTestId('holder-mug')).toHaveText('mug: held by Robin');
});

test('Home: someone who is not an administrator is not shown backups', async ({ page }) => {
    await signIn(page, 'Blair');
    await expect(page.getByRole('heading', { name: 'Restore a story' })).toBeVisible();
    await expect(page.getByText('Backup of everything')).toHaveCount(0);
});

/** A request made by the signed-in page itself, with its session. */
const ask = (page: Page, method: string, path: string, body?: object) => page.evaluate(async ([m, p, b]) => {
    const me = await (await fetch('/api/v2/me')).json() as { csrf: string };
    const r = await fetch(`/api/v2${p}`, { method: m as string, headers: { 'x-cn2-csrf': me.csrf, 'x-cn2-protocol': '2.1', ...(b ? { 'content-type': 'application/json' } : {}) }, ...(b ? { body: JSON.stringify(b) } : {}) });
    const j = await r.json(); if (!r.ok) throw new Error(JSON.stringify(j)); return j;
}, [method, path, body] as const);

/** Sam (the player's) in a lounge with four others, and someone across town. */
async function evening(page: Page, title: string) {
    await newStory(page, title);
    const at = `/stories/${page.url().split('/').at(-1)}`, change = async (path: string, body: object) => ask(page, 'POST', `${at}${path}`, { commandId: crypto.randomUUID(), expectedHead: (await ask(page, 'GET', `${at}/view`)).head, ...body });
    const cat = await ask(page, 'GET', '/modules') as { modules: Array<{ id: string; version: string }> }, want = ['actor', 'clock', 'place', 'item', 'scene', 'person', 'environment'];
    const newest = want.map(m => ({ id: m, version: cat.modules.filter(x => x.id === m).map(x => x.version).sort((a, b) => a.localeCompare(b, 'en', { numeric: true })).at(-1)! }));
    const have = new Set((await ask(page, 'GET', `${at}/view`)).modules.installed.map((m: { id: string }) => m.id));
    await change('/modules', { action: 'update', modules: newest.filter(m => have.has(m.id)) });
    await change('/modules', { action: 'install', modules: newest.filter(m => !have.has(m.id)) });
    const op = (kind: string, payload: object, schema = 1) => ({ kind, schema, payload }), people = ['Sam Reed', 'Robin Vale', 'Dana Fox', 'Lee Park', 'Noor Aziz'];
    await change('/commands', { ops: [...[...people, 'Kim Oduya'].map(name => op('actor.create', { name })), op('place.create', { name: 'The lounge at the end of the long corridor' }, 2), op('place.create', { name: 'Pier' }, 2),
        ...people.map(actor => op('place.move', { actor, to: 'The lounge at the end of the long corridor' })), op('place.move', { actor: 'Kim Oduya', to: 'Pier' }),
        op('place.door', { place: 'The lounge at the end of the long corridor', to: 'Pier', state: 'closed' }), op('person.set', { who: 'Robin Vale', posture: 'on the sofa', activity: 'reading' }),
        op('scene.player', { actor: 'Sam Reed' }), op('clock.begin', { at: '2026-03-02T15:01' })] });
    return { change, op };
}

for (const [name, width, height] of [['desk', 1440, 900], ['open fold', 824, 618], ['phone', 390, 844], ['cover', 390, 560], ['narrowest', 320, 640]] as const) {
    test(`the status strip, ${name} ${width}x${height}: when, where, who, what waits; each opens its detail; nobody else is named`, async ({ page }) => {
        // What waits comes from a model in real use; here the answers are filled in on their way.
        await page.route(/\/stories\/[^/]+\/view/, async r => { const a = await r.fetch(); await r.fulfill({ response: a, json: { ...await a.json(), reviews: 2 } }); });
        await page.route('**/stories/*/reviews', r => r.fulfill({ json: { reviews: [{ id: '00000000-0000-4000-8000-000000000001', source: 'tracking', kind: 'held', why: 'Robin does not have the key.', quote: 'Robin hands over the key', ops: [], cites: [], line: null, createdAt: '2026-01-01T00:00:00.000Z' }] } }));
        await page.setViewportSize({ width, height });
        await signIn(page); await evening(page, `Strip ${name}`);
        const strip = page.locator('.strip'), part = (n: string | RegExp) => strip.getByRole('button', { name: n });
        await expect(part(/^Story time: .*3:01 PM Monday, March 2, 2026$/)).toBeVisible();
        await expect(part('Place: The lounge at the end of the long corridor')).toBeVisible();
        await expect(part(/^Here with you: .* Robin Vale, Dana Fox, Lee Park, Noor Aziz$/)).toBeVisible();
        await expect(part('2 to review')).toBeVisible(); await expect(part('Connection: Connected')).toBeVisible();
        if (width >= 1000) { await expect(page.getByTestId('strip-people')).toHaveText('Robin, Dana, Lee and 1 more'); await expect(page.getByTestId('strip-clock')).toHaveText('Mon, Mar 2 · 3:01 PM'); }
        else if (width >= 720) await expect(page.getByTestId('strip-people')).toHaveText('Robin and 3 more');
        if (process.env['CN2_SHOTS']) await page.screenshot({ path: `${process.env['CN2_SHOTS']}/strip-${name}.png` });
        // No part is squeezed out of its own button (a long place ends in dots instead).
        expect(await strip.locator('button').evaluateAll(l => l.filter(b => { const r = b.getBoundingClientRect(); return [...b.children].some(c => { const k = c.getBoundingClientRect(); return k.width > 1 && !c.classList.contains('sr-only') && (k.left < r.left || k.right > r.right); }); }).map(b => b.className))).toEqual([]);
        await fits(page); expect(await axe(page)).toEqual([]);
        for (const [n, heading] of [[/^Here with you/, 'Scene'], ['2 to review', 'To review'], [/^Connection/, 'Connection']] as const) {
            await part(n).click();
            await expect(page.getByRole('heading', { name: heading, exact: true })).toBeFocused();
            if (heading === 'Scene') { await expect(page.getByTestId('here-person').first()).toHaveText('Robin Valeon the sofareading'); await expect(page.locator('.panel')).toContainText('door, closed'); }
            if (heading === 'To review') await expect(page.getByTestId('waiting')).toContainText('Robin does not have the key.');
            if (process.env['CN2_SHOTS']) await page.screenshot({ path: `${process.env['CN2_SHOTS']}/strip-${name}-${heading}.png` });
            await fits(page); expect(await axe(page)).toEqual([]);
            await page.keyboard.press('Escape');
            await expect(part(n)).toBeFocused();
        }
        expect(await page.content()).not.toContain('Kim');
    });
}

test('the strip follows the story, says when it is too dark to see, and keeps the order one chose', async ({ page }) => {
    await signIn(page, 'Emery'); const { change, op } = await evening(page, 'Strip follows');
    await expect(page.getByTestId('strip-people')).toHaveText('Robin, Dana, Lee and 1 more');
    await change('/commands', { ops: [op('clock.advance', { minutes: 90 }), op('environment.light', { place: 'The lounge at the end of the long corridor', light: 'dark' })] });
    await expect(page.getByTestId('strip-clock')).toHaveText('Mon, Mar 2 · 4:31 PM');
    await expect(page.getByTestId('strip-people')).toHaveText('Too dark to see');
    await expect(page.locator('.strip').getByRole('button', { name: 'Review log', exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Reading', exact: true }).click();
    await page.getByRole('button', { name: 'Move People forward' }).click(); await page.getByRole('button', { name: 'Move People forward' }).click();
    const order = () => page.locator('.strip button').evaluateAll(l => l.map(e => e.classList[1]));
    expect(await order()).toEqual(['people', 'clock', 'place', 'reviews', 'link']);
    await page.reload();
    await expect(page.getByTestId('strip-clock')).toBeVisible();
    expect((await order())[0]).toBe('people');
});

for (const shell of ['workspace', 'classic']) test(`11-T15 draft conflict: caret movement, further typing and reload preserve both tabs with ${shell}`, async ({ page }) => {
    await signIn(page); await newStory(page, 'Parallel notes');
    await box(page).fill('First words.');
    const other = await page.context().newPage();
    await other.goto(page.url() + (shell === 'classic' ? '?shell=classic' : ''));
    await expect(box(other)).toHaveValue('First words.');
    await box(other).fill('Second tab.');
    const compare = page.getByRole('region', { name: 'Compare drafts' });
    await expect(compare).toContainText('Second tab.');
    await box(page).press('Home');
    await box(page).fill('Edited here.');
    await expect(page.getByRole('button', { name: 'Send', exact: true })).toBeDisabled();
    await expect(box(other)).toHaveValue('Second tab.');
    await page.reload();
    await expect(box(page)).toHaveValue('Edited here.');
    await expect(compare).toContainText('Second tab.');
    await compare.getByRole('button', { name: 'Combine both' }).click();
    await expect(box(page)).toHaveValue('Second tab.\n\nEdited here.');
    await expect(compare).toHaveCount(0);
    await other.getByRole('button', { name: 'Use other draft' }).click();
    await expect(box(other)).toHaveValue('Second tab.\n\nEdited here.');
    await page.reload();
    await expect(box(page)).toHaveValue('Second tab.\n\nEdited here.');
    await expect(page.getByTestId('message')).toHaveCount(0);
});

test('11-T15 session race: a late account read cannot reopen the story after sign-out', async ({ page }) => {
    await signIn(page); await newStory(page, 'Private window');
    await box(page).fill('Private draft.');
    const gate = Promise.withResolvers<void>(), ready = Promise.withResolvers<void>();
    await page.route('**/api/v2/me', async r => {
        const response = await r.fetch();
        ready.resolve(); await gate.promise;
        await r.fulfill({ response });
    }, { times: 1 });
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    await ready.promise;
    const signedOut = page.waitForResponse('**/sessions/current');
    await page.getByRole('button', { name: /Sign out/ }).click();
    await signedOut;
    const finished = page.waitForResponse('**/api/v2/me');
    gate.resolve(); await finished;
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    await expect(page.getByRole('heading', { name: 'Sign in to Continuum' })).toBeVisible();
    await expect(page.locator('body')).not.toContainText('Private window');
    await expect(box(page)).toHaveCount(0);
});
