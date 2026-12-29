// The library, cards in a story, how it is told, and the keyboard (P10.2-6): UX02-12, UX02-15, UX02-48, UX02-60, Early-T34.
import { test, expect, type Page } from '@playwright/test';
import { ask, axe, box, kitchen } from './play.ts';

test.use({ actionTimeout: 10_000 });
const SIZES = [[390, 560], [420, 690], [390, 844], [824, 618], [1440, 900]] as const;
const live = (page: Page) => expect(page.getByTestId('strip-link')).toHaveText('Connected');
const signIn = async (page: Page, who = 'Alex') => { await page.goto('/'); await page.getByLabel('Name').fill(who); await page.getByLabel('Password').fill(`${who} long password`); await page.getByRole('button', { name: 'Sign in' }).click(); await expect(page.getByRole('heading', { name: 'Your stories' })).toBeVisible(); };
const panel = (page: Page) => page.locator('.panel');
const place = async (page: Page, name: string) => { await page.getByRole('navigation', { name: 'Story and tools' }).getByRole('button', { name, exact: true }).click(); await expect(panel(page).getByRole('heading', { name, exact: true, level: 2 })).toBeVisible(); };
const enter = (page: Page) => page.getByRole('combobox', { name: 'Enter', exact: true });
const put = (page: Page, kind: string, body: object, id = crypto.randomUUID()) => ask(page, 'PUT', `/library/${id}`, { kind, base: 0, body });
const CAST = ['person', 'profile', 'voice', 'cast'];

test('a card is written, kept while it is not saved, versioned, and a change from elsewhere takes nothing away', async ({ page }) => {
    await signIn(page); const title = `Kit ${Date.now()}`; await page.getByRole('link', { name: 'Library' }).click(); await page.getByRole('button', { name: 'New card' }).click(); await expect(page.getByRole('heading', { name: 'New card' })).toBeFocused();
    await page.getByLabel('Called in your library').fill(title); await page.getByLabel('Name', { exact: true }).fill('Kit Marlow'); await page.getByLabel('Looks').fill('A wool cap'); await page.getByLabel('Age').fill('17'); await page.getByRole('button', { name: 'Save' }).click();
    await expect(page.getByRole('alert')).toContainText('Look at “Age”. 18 or older'); await expect(page.getByLabel('Age')).toBeFocused();
    await page.reload(); await expect(page.getByTestId('kept-form')).toBeVisible(); await expect(page.getByLabel('Looks')).toHaveValue('A wool cap'); await page.getByLabel('Age').fill('31'); await page.getByRole('button', { name: 'Save' }).click(); await expect(page.getByText('Saved as version 1.')).toBeVisible();
    const id = page.url().split('/').at(-1)!; expect(id).toMatch(/^[0-9a-f-]{36}$/); const kept = (await ask(page, 'GET', '/library')).items.find((x: { id: string }) => x.id === id);
    await page.getByLabel('Looks').fill('A red scarf'); await ask(page, 'PUT', `/library/${id}`, { kind: 'card', base: 1, body: { ...kept.body, looks: 'No cap at all' } }); await page.getByRole('button', { name: 'Save' }).click();
    await expect(page.getByRole('alert')).toContainText('It was changed somewhere else since you began: that is version 2.'); await expect(page.getByLabel('Looks')).toHaveValue('A red scarf'); await page.getByRole('button', { name: 'Save mine as version 3' }).click(); await expect(page.getByText('Saved as version 3.')).toBeVisible();
    await page.getByText('Earlier versions (2)').click(); await expect(page.getByTestId('version').first()).toContainText('No cap at all'); await page.getByRole('button', { name: 'Put version 1 in the form' }).click(); await expect(page.getByLabel('Looks')).toHaveValue('A wool cap'); await page.getByRole('button', { name: 'Leave it as it was' }).click(); await expect(page.getByLabel('Looks')).toHaveValue('A red scarf');
    await page.goBack(); await page.getByRole('link', { name: title }).click(); await page.getByRole('link', { name: 'Back to your library' }).click(); await expect(page.getByRole('link', { name: title })).toBeFocused();
    const row = page.getByTestId('item').filter({ hasText: title }); await row.getByText('More', { exact: true }).click(); await row.getByRole('button', { name: 'Put away' }).click(); await page.getByText(/^Put away \(/).first().click(); await page.getByRole('link', { name: title }).click();
    await page.getByRole('button', { name: `Delete ${title}` }).click(); await page.getByRole('button', { name: 'Yes, delete it' }).click(); await expect(page.getByText(`${title} was deleted.`)).toBeVisible(); await expect(page.getByRole('link', { name: title })).toHaveCount(0);
});

test('a card into the story: someone new, then a newer version, which leaves alone what the story made of them', async ({ page }) => {
    const k = await kitchen(page, 'Cards', CAST), id = crypto.randomUUID(), title = `Mara ${Date.now()}`, body = { title, name: 'Mara Quill', looks: 'Grey eyes', about: 'Repairs clocks.', manner: 'Short sentences' };
    await put(page, 'card', body, id); await place(page, 'Cards'); const p = panel(page); await p.getByLabel('Card or persona').selectOption({ label: title });
    const take = p.getByTestId('take'); await expect(take).toContainText('Mara Quill becomes someone in this story'); await expect(take.getByLabel('They are here now, in Kitchen')).toBeChecked(); const n = (await k.view()).messages.length;
    await take.getByRole('button', { name: 'Take Mara Quill into the story' }).click(); await expect(p.getByText('Mara Quill is in the story.')).toBeVisible(); await expect(p.getByTestId('used')).toContainText(`Card: ${title}, version 1`); const v = await k.view(); expect(v.scene.people.map((x: { name: string }) => x.name)).toContain('Mara Quill'); expect(v.messages.length).toBe(n);
    await k.change('/commands', { ops: [k.op('person.set', { who: 'Mara Quill', description: 'A burnt sleeve nobody may know of' })] }); await ask(page, 'PUT', `/library/${id}`, { kind: 'card', base: 1, body: { ...body, looks: 'Green eyes', manner: 'Long sentences' } }); await page.reload(); await live(page);
    await expect(p.getByTestId('used')).toContainText('The story has changed: Looks'); await p.getByRole('button', { name: 'Look at version 2 for Mara Quill' }).click(); const looks = take.getByRole('checkbox', { name: /^Looks/ });
    await expect(looks).not.toBeChecked(); await expect(take.getByRole('checkbox', { name: /^How they speak/ })).toBeChecked(); await expect(take).toContainText('Already so in the story: Name, Who they are.'); await expect(p).not.toContainText('burnt sleeve');
    await take.getByRole('button', { name: 'Take what is ticked' }).click(); await expect(p.getByTestId('used')).toContainText('version 2'); const { used } = await ask(page, 'GET', `${k.at}/cast`); expect([used[0].version, used[0].since]).toEqual([2, ['looks']]);
});

test('one’s own character is kept as a persona, and a new story starts with them', async ({ page }) => {
    const k = await kitchen(page, 'Persona', CAST), name = `Ada ${Date.now()}`; await k.change('/commands', { ops: [k.op('actor.rename', { actor: 'Sam', name }), k.op('person.set', { who: name, description: 'A silver ring' })] }); await place(page, 'Cards');
    const p = panel(page); await p.getByRole('button', { name: `Keep ${name} as a persona` }).click(); await expect(p.getByText('It is in your library.')).toBeVisible(); await p.getByRole('button', { name: 'Open it' }).click(); await expect(page.getByLabel('Looks')).toHaveValue('A silver ring');
    await page.getByRole('link', { name: 'Continuum' }).click(); await page.getByLabel('New story title').fill('With Ada'); await page.getByText('Who, where, when and which world').click(); await page.getByLabel('Persona from your library').selectOption({ label: name }); await expect(page.getByLabel('You play')).toHaveValue(name); await page.getByRole('button', { name: 'Start story' }).click(); await live(page);
    const at = `/stories/${page.url().split('/').at(-1)}`; expect((await ask(page, 'GET', `${at}/view`)).scene.you.name).toBe(name); expect((await ask(page, 'GET', `${at}/cast`)).used).toMatchObject([{ title: name, kind: 'persona', version: 1, since: [] }]);
});

test('how it is told: a preset under the story’s own settings, where each comes from, and the way back', async ({ page }) => {
    const k = await kitchen(page, 'Told'), title = `Terse ${Date.now()}`; await put(page, 'preset', { title, values: { style: 'Dry and brief', words: [60, 120] } }); await place(page, 'Storyteller'); const p = panel(page);
    await p.getByRole('combobox', { name: 'Use', exact: true }).selectOption({ label: title }); await p.getByRole('button', { name: 'Use it' }).click(); await expect(p.getByText(`${title}, version 1, as it was when you chose it.`)).toBeVisible(); await expect(p.getByLabel('How it is told')).toHaveValue('Dry and brief'); await expect(p.getByLabel('From', { exact: true })).toHaveValue('60'); await expect(p.getByText('From the preset')).toHaveCount(2);
    await p.getByLabel('to', { exact: true }).fill('30'); await expect(p.getByRole('button', { name: 'Save settings' })).toBeDisabled(); await expect(p.getByText('From 20 to 5,000, the smaller first.')).toBeVisible(); await p.getByLabel('to', { exact: true }).fill('300'); await p.getByLabel(/^Smooth out/).uncheck();
    await p.getByRole('button', { name: 'Close Storyteller' }).click(); await place(page, 'Storyteller'); await expect(p.getByLabel('to', { exact: true })).toHaveValue('300'); await p.getByRole('button', { name: 'Save settings' }).click(); await expect(p.getByText('Saved. It holds from the next reply on.')).toBeVisible();
    const ai = await ask(page, 'GET', `${k.at}/ai`); expect([ai.settings.words, ai.settings.edit, ai.from.words, ai.from.edit, ai.from.style, ai.from.track]).toEqual([[60, 300], false, 'story', 'story', 'preset', 'standard']);
    await p.getByRole('button', { name: 'Length of a reply: back to 60 to 120' }).click(); await p.getByRole('button', { name: 'Save settings' }).click(); await expect.poll(async () => (await ask(page, 'GET', `${k.at}/ai`)).from.words).toBe('preset');
});

test('what a reply was given shows only what the character may know, and counts the rest', async ({ page }) => {
    const k = await kitchen(page, 'Given', []); await k.change('/commands', { ops: [k.op('actor.create', { name: 'Vesper' }), k.op('place.move', { actor: 'Vesper', to: 'Study' })] });
    await place(page, 'Storyteller'); const p = panel(page); await p.getByRole('button', { name: 'Look at it' }).click(); await expect(p.getByRole('heading', { name: 'What the next reply is given' })).toBeFocused(); await expect(p.getByTestId('unseen')).toBeVisible(); await p.getByText(/^The rules \(/).click();
    await expect(p).not.toContainText('Vesper'); await p.getByRole('button', { name: 'Back', exact: true }).click(); await expect(p.getByRole('button', { name: 'Look at it' })).toBeFocused();
    await box(page).fill('I look round.'); await page.getByRole('button', { name: 'Send' }).click(); await expect(page.getByTestId('message')).toHaveCount(2, { timeout: 15_000 }); await expect(page.getByTestId('strip-link')).toHaveText('Connected');
    await page.getByTestId('message').nth(1).locator('.options').click(); await p.getByRole('button', { name: 'What it was given' }).click(); await expect(p.getByRole('heading', { name: 'What this reply was given' })).toBeFocused(); await expect(p).not.toContainText('Vesper'); await p.getByRole('button', { name: 'Back', exact: true }).click(); await expect(p.getByRole('button', { name: 'What it was given' })).toBeFocused();
});

test('Early-T34: find or do has keys one can change, the browser keeps its own, and no key works while writing', async ({ page }) => {
    await kitchen(page, 'Keys', [], 'Frankie'); const find = page.getByRole('dialog', { name: 'Find or do' }), look = find.getByRole('combobox', { name: 'Find or do' }); await box(page).fill('I wait'); await box(page).press('Control+k'); await expect(look).toBeFocused();
    await look.fill('mug'); await expect(find.getByRole('option', { name: 'blue mug' })).toHaveAttribute('aria-selected', 'true'); await expect(find.getByRole('group', { name: 'Things' })).toBeVisible(); await look.press('Enter'); await expect(find).toHaveCount(0); await expect(page.locator('#thing')).toBeFocused(); await expect(page.locator('#thing')).toContainText('blue mug');
    await page.keyboard.press('Control+k'); await look.fill('robin'); await find.getByRole('option', { name: 'Robin' }).click(); await expect(page.locator('#person')).toBeFocused(); await page.keyboard.press('Control+k'); await look.press('Escape'); await expect(find).toHaveCount(0); await expect(panel(page)).toBeVisible(); await expect(page.locator('#person')).toBeFocused();
    await place(page, 'Reading'); const keys = page.getByRole('region', { name: 'Keyboard' }), change = (n: string) => keys.getByRole('button', { name: new RegExp(`^(Keys|Press the keys) for ${n}`) });
    await change('Go to the text box').click(); await page.keyboard.press('Control+f'); await expect(keys.getByText('Ctrl+F: The browser, or writing, needs those keys.')).toBeVisible(); await page.keyboard.press('Control+k'); await expect(keys.getByText('Ctrl+K: Those are the keys for “Find or do”.')).toBeVisible(); await page.keyboard.press('/'); await expect(change('Go to the text box')).toHaveText('/');
    await change('Find or do').click(); await page.keyboard.press('Alt+j'); await expect(change('Find or do')).toHaveText('Alt+J'); await page.keyboard.press('Control+k'); await expect(find).toHaveCount(0); await page.reload(); await live(page);
    await page.getByRole('heading', { name: 'Reading', level: 2 }).focus(); await page.keyboard.press('/'); await expect(box(page)).toBeFocused(); await expect(box(page)).toHaveValue('I wait'); await box(page).press('End'); await page.keyboard.press('/'); await expect(box(page)).toHaveValue('I wait/'); await page.keyboard.press('Alt+j'); await expect(look).toBeFocused(); await look.press('/'); await expect(look).toHaveValue('/'); await look.press('Escape'); await expect(box(page)).toBeFocused();
    const taken = await page.evaluate(() => { const e = new KeyboardEvent('keydown', { key: 'f', code: 'KeyF', ctrlKey: true, bubbles: true, cancelable: true }); document.getElementById('turn')!.dispatchEvent(e); return e.defaultPrevented; }); expect(taken).toBe(false);
});

test('Early-T34: what Enter does is chosen on this device, and pressed twice it sends once', async ({ page }) => {
    const k = await kitchen(page, 'Enter'); await place(page, 'Reading'); await enter(page).selectOption('line'); await box(page).fill('One'); await box(page).press('End'); await box(page).press('Enter'); await page.keyboard.type('two'); await expect(box(page)).toHaveValue('One\ntwo');
    await enter(page).selectOption('send'); await box(page).press('Shift+Enter'); await expect(box(page)).toHaveValue('One\ntwo\n'); await page.getByRole('button', { name: 'Write on the full page' }).click(); await box(page).press('End'); await box(page).press('Enter'); await expect(box(page)).toHaveValue('One\ntwo\n\n'); await expect(page.getByTestId('message')).toHaveCount(0);
    await page.evaluate(() => { const t = document.getElementById('turn')!; for (let i = 0; i < 3; i++) t.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', ctrlKey: true, bubbles: true, cancelable: true })); }); await expect(page.getByTestId('message')).toHaveCount(2, { timeout: 15_000 }); await live(page); expect((await k.view()).messages).toHaveLength(2);
});

test('on a touch screen Enter starts a new line until it is told to send', async ({ browser }) => {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, baseURL: 'http://127.0.0.1:5290' }), page = await ctx.newPage(); await kitchen(page, 'Touch'); await box(page).fill('I sit'); await expect(box(page)).toHaveAttribute('enterkeyhint', 'enter'); await box(page).press('End'); await box(page).press('Enter'); await expect(box(page)).toHaveValue('I sit\n');
    await page.getByRole('navigation', { name: 'Story', exact: true }).getByRole('button', { name: 'More' }).click(); await panel(page).getByRole('button', { name: 'Find or do' }).tap(); const find = page.getByRole('dialog', { name: 'Find or do' }); await find.getByRole('combobox').fill('reading'); await find.getByRole('option', { name: 'Reading' }).tap(); await enter(page).selectOption('send'); await page.getByRole('button', { name: 'Close Reading' }).click();
    await expect(box(page)).toHaveAttribute('enterkeyhint', 'send'); await box(page).press('Enter'); await expect(page.getByTestId('message')).toHaveCount(2, { timeout: 15_000 }); await ctx.close();
});

test('someone who does not own the library sees none of it', async ({ page }) => {
    await signIn(page); const { id } = await put(page, 'persona', { title: 'Private one', name: 'Pia' }); await page.getByRole('button', { name: 'Sign out' }).click(); await signIn(page, 'Blair'); await page.goto(`/library/${id}`); await expect(page.getByRole('heading', { name: 'Not in your library' })).toBeVisible(); await expect(page.locator('body')).not.toContainText('Private one');
});

test('every size: the library, the cards, the storyteller and find or do fit, with big enough targets and no accessibility faults', async ({ page }) => {
    test.setTimeout(120_000); const k = await kitchen(page, 'Sizes', CAST), title = 'A card with a long title that goes on, for the winter story', id = crypto.randomUUID(); await put(page, 'card', { title, name: 'Mara Quill', looks: 'Grey eyes and a scar over the left brow', manner: 'Short sentences', phrases: ['Well then', 'Not today'] }, id); await put(page, 'preset', { title: 'Terse', values: { style: 'Dry' } });
    const shots = process.env['CN2_SHOTS'], fits = async (what: string, within: string) => {
        if (shots) await page.screenshot({ path: `${shots}/${what}.png` });
        expect(await page.evaluate(() => [document.documentElement, ...document.querySelectorAll('.panel-body, .palette-in, .palette [role=listbox]')].map(e => e.scrollWidth - e.clientWidth)).then(all => Math.max(...all)), what).toBeLessThanOrEqual(0); expect(await axe(page), what).toEqual([]);
        expect(await page.locator(`${within} :is(button, a, summary, select, input:not([type=checkbox]), [role=option])`).evaluateAll(all => all.filter(e => e.getClientRects().length).map(e => ({ t: (e.textContent || e.id).slice(0, 30), h: Math.round(e.getBoundingClientRect().height), w: Math.round(e.getBoundingClientRect().width) })).filter(x => x.h < 44 || x.w < 44)), what).toEqual([]);
    };
    for (const [w, h] of SIZES) {
        const at = `${w}x${h}`; await page.setViewportSize({ width: w, height: h }); await page.goto('/library'); await expect(page.getByRole('link', { name: title }).first()).toBeVisible(); await fits(`library-${at}`, 'main'); await page.goto(`/library/${id}`); await expect(page.getByLabel('Looks')).toBeVisible(); await fits(`card-${at}`, 'main');
        await page.goto(`/stories/${k.story}`); await live(page);
        for (const [name, wait] of [['Cards', 'Take from your library'], ['Storyteller', 'Which model does what'], ['Reading', 'Keyboard']] as const) {
            await page.keyboard.press('Control+k'); const find = page.getByRole('dialog', { name: 'Find or do' }); await expect(find.getByRole('option').first()).toBeVisible(); if (name === 'Cards') await fits(`find-${at}`, 'dialog'); await find.getByRole('combobox').fill(name); await find.getByRole('combobox').press('Enter'); await expect(panel(page).getByRole('heading', { name: wait })).toBeVisible();
            if (name === 'Cards') { await panel(page).getByLabel('Card or persona').selectOption(id); await expect(panel(page).getByTestId('take')).toBeVisible(); } await fits(`${name.toLowerCase()}-${at}`, '.panel');
        }
    }
});
