// The journal (P10.2-4): design checks 9.5A and 9.5B, private notes, goals, and the sizes the design names.
import { test, expect, type Page } from '@playwright/test';
import { ask, axe, box, kitchen } from './play.ts';

const SIZES = [[390, 560], [420, 690], [390, 844], [824, 618], [1440, 900]] as const;
const MORE = ['queue', 'text', 'phone', 'goal', 'story', 'memory', 'schedule', 'consent', 'relation', 'knowledge', 'person'];
const live = (page: Page) => expect(page.getByTestId('strip-link')).toHaveText('Connected');
const panel = (page: Page) => page.locator('.panel');
const press = (page: Page, name: string) => panel(page).getByRole('button', { name, exact: true }).click();
const entry = (page: Page, text: string | RegExp) => panel(page).getByTestId('entry').filter({ hasText: text });
const go = async (page: Page, part?: string) => {
    await live(page);
    const direct = page.getByRole('button', { name: 'Journal', exact: true });
    if (!await direct.first().isVisible()) await page.getByRole('button', { name: /^More/ }).click();
    await direct.locator('visible=true').first().click(); await expect(panel(page).getByRole('heading', { name: 'Journal', exact: true })).toBeVisible();
    if (part) await press(page, part);
};
/** Eighty days, each with one move; every other time Jo is there. `line`: what the newest entries with Jo came with (the mock storyteller changes nothing). */
async function months(page: Page, title: string) {
    const k = await kitchen(page, title, MORE), { op } = k, at = { line: '' };
    await page.route(/\/journal\/entries/, async r => { const a = await r.fetch(), j = await a.json(); await r.fulfill({ response: a, json: { ...j, entries: j.entries.map((x: { source: object }) => (at.line ? { ...x, source: { ...x.source, line: at.line, story: true } } : x)) } }); });
    await k.change('/commands', { ops: [op('actor.create', { name: 'Jo Park' }), op('place.create', { name: 'Pier' }, 2), op('place.move', { actor: 'Jo Park', to: 'Pier' })] });
    for (let i = 0; i < 80; i += 10) await k.change('/commands', { ops: Array.from({ length: 10 }, (_, n) => [op('clock.advance', { minutes: 1440 }), op('place.move', { actor: 'Sam', to: (i + n) % 2 ? 'Study' : 'Pier' })]).flat() });
    await page.reload(); await live(page);
    return { ...k, from: at };
}

test('9.5A: whose the mug is and who has it stand side by side, and nothing asks to be settled', async ({ page }) => {
    const k = await kitchen(page, 'Two facts', MORE), { op } = k;
    await k.change('/commands', { ops: [op('knowledge.add', { text: 'The blue mug belongs to Sam', knownBy: ['Sam'] }), op('item.give', { item: 'blue mug', to: 'Sam' }), op('item.give', { item: 'blue mug', to: 'Robin' })] });
    await page.reload(); await go(page, 'Known'); await expect(entry(page, 'The blue mug belongs to Sam')).toHaveCount(1);
    await press(page, 'Timeline'); await expect(entry(page, 'Passed the blue mug to Robin')).toHaveCount(1); await expect(entry(page, 'The blue mug belongs to Sam')).toHaveCount(1);
    await expect(page.locator('body')).not.toContainText(/contradict|conflict|To review/i); expect((await k.view()).reviews).toBeFalsy();
});

for (const [width, height] of [[1440, 900], [390, 844]] as const) test(`9.5B, ${width}x${height}: months narrowed to Jo, a source looked up in the story, and back to the same filter, entry and place`, async ({ page }) => {
    await page.setViewportSize({ width, height }); const k = await months(page, `Months ${width}`);
    await box(page).fill('I look around.'); await page.getByRole('button', { name: 'Send' }).click(); await expect(page.getByTestId('message')).toHaveCount(2, { timeout: 15_000 }); await live(page);
    k.from.line = (await page.getByTestId('message').last().getAttribute('data-line'))!;
    await go(page, 'Timeline'); await expect(panel(page).getByTestId('found')).toHaveText(/^8\d entries$/); await expect(panel(page).getByTestId('entry')).toHaveCount(40);
    await panel(page).getByText('Narrow it down').click(); await panel(page).getByLabel('Person').selectOption({ label: 'Jo Park' }); await expect(panel(page).getByTestId('narrowed')).toHaveText('Only Jo Park'); await expect(panel(page).getByTestId('found')).toHaveText('40 entries');
    const it = panel(page).getByTestId('entry').nth(30), id = await it.getAttribute('data-entry'); await it.locator('summary').click(); await expect(it.getByRole('button', { name: 'Show it in the story' })).toBeVisible();
    await it.evaluate(e => e.scrollIntoView({ block: 'center' })); await page.waitForTimeout(400);
    const y = () => page.locator(`[data-entry="${id}"]`).evaluate(e => e.getBoundingClientRect().top - e.closest('.panel-body')!.getBoundingClientRect().top), was = await y();
    await it.getByRole('button', { name: 'Show it in the story' }).click(); await expect(page.locator(`[data-line="${k.from.line}"]`)).toBeFocused();
    if (width < 1000) { await expect(panel(page)).toHaveCount(0); await page.getByRole('button', { name: 'Back to Journal' }).click(); }
    const same = async () => {
        await expect(panel(page).getByTestId('narrowed')).toHaveText('Only Jo Park'); await expect(page.locator(`[data-entry="${id}"] details`)).toHaveAttribute('open', ''); await expect.poll(async () => Math.abs(await y() - was)).toBeLessThan(4);
    };
    await same(); await page.reload(); await live(page); await same();
    await press(page, 'Show everything'); await expect(panel(page).getByTestId('found')).toHaveText(/^8\d entries$/);
});

test('older and newer entries come in as asked for; what is read stays where it is; one can look for words and days', async ({ page }) => {
    await months(page, 'Paging'); await go(page, 'Timeline'); await expect(panel(page).getByTestId('entry')).toHaveCount(40);
    const more = panel(page).getByRole('button', { name: /^Show older/ }), mark = panel(page).getByTestId('entry').nth(39), id = await mark.getAttribute('data-entry'); await more.scrollIntoViewIfNeeded(); const y = () => page.locator(`[data-entry="${id}"]`).evaluate(e => e.getBoundingClientRect().top), was = await y();
    await more.click(); await expect(panel(page).getByTestId('entry')).toHaveCount(80); expect(Math.abs(await y() - was)).toBeLessThan(3); await more.click(); await expect(more).toHaveCount(0);
    const find = panel(page).getByRole('searchbox', { name: 'Find in the journal' }); await find.fill('pier'); await find.press('Enter'); await expect(panel(page).getByTestId('narrowed')).toHaveText('Only “pier”'); await expect(panel(page).getByTestId('found')).toHaveText('40 entries');
    await press(page, 'Show everything'); await panel(page).getByText('Narrow it down').click(); await panel(page).getByLabel('From').fill('2026-05-18'); await expect(panel(page).getByRole('region', { name: 'Thursday, May 21, 2026' })).toBeVisible(); await expect(panel(page).getByTestId('found')).toHaveText('4 entries');
});

test('a private note: kept while it is written, saved, told, changed, forgotten and deleted; another device’s change is not lost', async ({ page }) => {
    const sent: string[] = [], k = await kitchen(page, 'Notes', MORE); page.on('response', r => { if (/\/view/.test(r.url())) r.text().then(t => sent.push(t), () => undefined); });
    await page.reload(); await go(page, 'Notes'); await press(page, 'New note'); await expect(page.locator('#note')).toBeFocused(); const words = panel(page).getByLabel('Your words'); await words.fill('Ask Robin about the key'); await expect(panel(page)).toContainText('Not saved yet. Kept on this device.');
    await page.reload(); await live(page); await expect(words).toHaveValue('Ask Robin about the key'); await panel(page).getByLabel('Tags').fill('plan, #clue'); await panel(page).getByLabel('Remind me').fill('2026-03-04T10:00'); await panel(page).getByLabel('Pinned').check(); await press(page, 'Save');
    await expect(page.locator('#note')).toHaveText('Note'); await expect(panel(page)).toContainText('The narrator does not know this note.'); const [n] = (await ask(page, 'GET', `${k.at}/journal`)).notes; expect([n.text, n.tags, n.told]).toEqual(['Ask Robin about the key', ['plan', 'clue'], null]);
    await press(page, 'Tell it, for when it matters'); await expect(panel(page)).toContainText('The narrator recalls this when it matters.');
    await words.fill('Ask Robin about the lock'); await press(page, 'Save'); await expect(panel(page)).toContainText('The narrator still knows the old words: “Ask Robin about the key”'); await press(page, 'Tell the new words'); await expect(panel(page)).toContainText('The narrator recalls this when it matters.');
    await ask(page, 'PUT', `${k.at}/notes/${n.id}`, { rev: 2, text: 'From the other device' }); await words.fill('From this one'); await press(page, 'Save'); await expect(panel(page).getByRole('alert')).toContainText('From the other device'); await press(page, 'Save mine over it'); await expect(panel(page).getByRole('alert')).toHaveCount(0); expect((await ask(page, 'GET', `${k.at}/journal`)).notes[0].text).toBe('From this one');
    await press(page, 'Let the narrator forget it'); await expect(panel(page)).toContainText('The narrator does not know this note.');
    await press(page, 'Back'); await press(page, 'Ahead'); await expect(panel(page).getByTestId('coming')).toContainText('From this one'); await panel(page).getByTestId('note').getByRole('button').click();
    await press(page, 'Delete this note'); await press(page, 'Yes, delete it for good'); await expect(panel(page).getByTestId('note')).toHaveCount(0); await expect(panel(page)).toContainText('Nothing the story has set a time for.');
    expect(sent.filter(t => /Ask Robin/.test(t) && !/memory/.test(t))).toEqual([]);
});

test('a line is marked and written about from its options', async ({ page }) => {
    await kitchen(page, 'Marks', MORE); await box(page).fill('I look around.'); await page.getByRole('button', { name: 'Send' }).click(); await expect(page.getByTestId('message')).toHaveCount(2, { timeout: 15_000 }); await live(page);
    await page.getByRole('button', { name: 'Options for the reply' }).click(); await press(page, 'Mark this line'); await expect(panel(page)).toContainText('Marked. It is in your Journal'); await press(page, 'Write a note about it');
    await expect(panel(page).locator('blockquote')).toContainText('Robin sets the mug down'); await panel(page).getByLabel('Your words').fill('She is in a hurry'); await press(page, 'Save'); await expect(page.locator('#note')).toHaveText('Note');
    await page.getByRole('button', { name: 'Close Journal' }).click(); await go(page, 'Notes'); await expect(panel(page).getByTestId('note')).toHaveText([/She is in a hurry.*About a line/, /“Robin sets the mug down.*Marked line/]);
});

test('goals and what is coming: set one, put it off, take it up again, done; an answer is given where it belongs; nothing of others’ goals', async ({ page }) => {
    const k = await kitchen(page, 'Goals', MORE), { op } = k; await k.change('/commands', { ops: [op('goal.set', { who: 'Robin', title: 'SECRET surprise', deadline: '2026-03-05' }), op('story.thread', { title: 'SECRET thread' }), op('goal.set', { who: 'Robin', title: 'walk the pier', needs: { with: ['Sam'] } })] }); await k.change('/commands', { ops: [op('goal.ask', { goal: 'walk the pier', at: '2026-03-03T17:00' })] });
    await page.reload(); await go(page); const coming = panel(page).getByTestId('coming'), goal = panel(page).getByTestId('goal'); await expect(coming).toHaveText([/walk the pier.*Waiting for your answer/]);
    await press(page, 'Set a goal'); await panel(page).getByLabel('What you want').fill('Learn to sail'); await panel(page).getByLabel('By').fill('2026-03-10T12:00'); await press(page, 'Set it'); await expect(goal).toContainText('Learn to sail'); await expect(coming).toHaveCount(2);
    await goal.locator('summary').click(); await press(page, 'Put it off'); await expect(goal).toContainText('Put off'); await expect(coming).toHaveCount(1); await press(page, 'Take it up again'); await expect(coming).toHaveCount(2); await press(page, 'Done'); await expect(panel(page).getByText('Done or let go (1)')).toBeVisible();
    await coming.getByRole('button', { name: /walk the pier/ }).click(); await expect(page.locator('#tie')).toHaveText('Robin'); await press(page, 'Back'); await expect(coming.getByRole('button', { name: /walk the pier/ })).toBeFocused(); await expect(page.locator('body')).not.toContainText('SECRET');
});

test('at every size: nothing cut off sideways, every target big enough, nothing for axe', async ({ page }) => {
    test.setTimeout(120_000); const k = await months(page, 'Journal sizes'), { op } = k, shots = process.env['CN2_SHOTS'];
    await k.change('/commands', { ops: [op('goal.set', { who: 'Sam', title: 'Learn to sail before the summer is over', motive: 'the sea', deadline: '2026-06-10' }), op('knowledge.add', { text: 'Jo Park keeps the spare key under the third flowerpot', knownBy: ['Sam'] })] });
    await ask(page, 'PUT', `${k.at}/notes/${crypto.randomUUID()}`, { rev: 0, text: 'Ask Jo about the flowerpot before the ferry leaves', tags: ['plan'], pinned: true, remind: '2026-05-23T10:00' }); await page.reload();
    const fits = async (what: string) => {
        expect(await axe(page), what).toEqual([]);
        expect(await panel(page).evaluate(e => { const b = e.querySelector('.panel-body')!; return b.scrollWidth - b.clientWidth; }), what).toBeLessThanOrEqual(0);
        expect(await panel(page).locator('button, input:not([type=checkbox]), select, summary').evaluateAll(es => es.filter(e => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && (r.height < 43.5 || r.width < 43.5); }).map(e => e.textContent || e.tagName)), what).toEqual([]);
    };
    for (const [width, height] of SIZES) {
        await page.setViewportSize({ width, height }); const at = `${width}x${height}`, shot = async (n: string) => { await fits(`${n} ${at}`); if (shots) await page.screenshot({ path: `${shots}/journal-${n}-${at}.png` }); };
        await go(page, 'Ahead'); await expect(panel(page).getByTestId('goal')).toBeVisible(); await shot('ahead');
        await press(page, 'Timeline'); await expect(panel(page).getByTestId('entry').first()).toBeVisible(); await panel(page).getByTestId('entry').first().locator('summary').click(); await shot('timeline'); await panel(page).getByText('Narrow it down').click(); await shot('narrow');
        await press(page, 'Known'); await expect(entry(page, 'flowerpot')).toBeVisible(); await shot('known');
        await press(page, 'Notes'); await shot('notes'); await panel(page).getByTestId('note').getByRole('button').click(); await expect(page.locator('#note')).toBeFocused(); await panel(page).getByText('About nobody in particular').click(); await shot('note');
        await page.keyboard.press('Escape'); await page.keyboard.press('Escape'); await expect(panel(page)).toHaveCount(0);
    }
});
