// Reading a long story (P10.1-4): it opens where one left off, comes in pages, and the passage in front of the reader
// never moves; folding, the on-screen keyboard and a reload included.
import { test, expect, type Page } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const LONG = join(import.meta.dirname, '..', '..', 'server', 'test', 'long.ts');
let file: string;
test.beforeAll(() => { file = join(mkdtempSync(join(tmpdir(), 'cn2-long-')), 'long.json'); execFileSync(process.execPath, [LONG, '1000', file]); });

async function openLong(page: Page, story = file, turns = 1000, account = 'Alex') {
    await page.goto('/');
    await page.getByLabel('Name').fill(account); await page.getByLabel('Password').fill(account + ' long password');
    await page.getByRole('button', { name: 'Sign in' }).click();
    await page.getByLabel('Story file').setInputFiles({ name: 'long.json', mimeType: 'application/json', buffer: readFileSync(story) });
    await page.getByRole('button', { name: 'Restore as a new story' }).click();
    await expect(page.getByText(new RegExp(`Restored: ${turns.toLocaleString('en-US').replace(',', ',?')} turns`))).toBeVisible({ timeout: 60_000 });
    await page.getByRole('button', { name: 'Open Kitchen (copy)' }).first().click();
    await expect(page.getByTestId('strip-link')).toHaveText('Connected');
}
const read = (page: Page) => page.getByRole('region', { name: 'Story' });
/** The line at the top edge and how far below it that line begins, in pixels. */
const at = (page: Page) => read(page).evaluate(e => { const top = e.getBoundingClientRect().top; for (const l of e.querySelectorAll<HTMLElement>('[data-line]')) { const r = l.getBoundingClientRect(); if (r.bottom > top) return { id: l.dataset['line']!, text: l.textContent!, off: Math.round(r.top - top), part: (top - r.top) / r.height }; } return null; });
const left = (page: Page) => read(page).evaluate(e => e.scrollHeight - e.scrollTop - e.clientHeight);

test('1,000 turns: opens at the end with a part of it; pages back without a jump; a reply and a reload leave the reader where they are', async ({ page }) => {
    test.setTimeout(90_000);
    await openLong(page);
    await expect(page.getByTestId('message').last()).toContainText('Reply 1000.');
    expect(await page.getByTestId('message').count()).toBe(60);
    await expect.poll(() => left(page)).toBeLessThan(3);
    const seen = new Set<string>();
    for (let i = 0; i < 40; i++) {
        // As a wheel does it, and then look whether anything moved by itself while lines came in above.
        await read(page).evaluate(e => { e.scrollTop -= 700; });
        const a = (await at(page))!;
        await page.waitForTimeout(60);
        const off = await read(page).evaluate((e, id) => Math.round(e.querySelector(`[data-line="${id}"]`)!.getBoundingClientRect().top - e.getBoundingClientRect().top), a.id);
        expect(Math.abs(off - a.off), `step ${i}: the same line, from ${a.off} to ${off}`).toBeLessThanOrEqual(1);
        seen.add(a.text.slice(0, 20));
    }
    expect(await page.getByTestId('message').count()).toBeLessThanOrEqual(300);
    expect(seen.size, 'it did go back (a step at the edge waits for the next part)').toBeGreaterThan(20);
    const place = (await at(page))!;
    await page.getByLabel('Your turn').fill('I wave.'); await page.getByRole('button', { name: 'Send' }).click();
    await expect(page.getByRole('button', { name: 'New below. Jump to latest' })).toBeVisible();
    await expect(page.getByTestId('turn-state')).toHaveText('Saved', { timeout: 15_000 });
    expect((await at(page))!.id).toBe(place.id);
    await page.reload();
    await expect(page.getByRole('button', { name: 'Jump to latest' })).toBeVisible();
    await expect.poll(async () => { const n = (await at(page))!; return n.id === place.id && Math.abs(n.part - place.part) < 0.05; }).toBe(true);
    // Another width: the same passage at the top.
    await page.setViewportSize({ width: 390, height: 700 });
    await expect.poll(async () => (await at(page))!.id).toBe(place.id);
    await page.getByRole('button', { name: 'Jump to latest' }).click();
    await expect(page.getByTestId('message').last()).toContainText('smiles');
    await expect.poll(() => left(page)).toBeLessThan(3);
    await page.reload();
    await expect(page.getByTestId('message').last()).toContainText('smiles');
    await expect.poll(() => left(page)).toBeLessThan(3);
    // Without a wheel or a finger: the button at the top of what is loaded.
    await page.getByRole('button', { name: /^Show earlier lines/ }).focus(); await page.keyboard.press('Enter');
    await expect.poll(() => page.getByTestId('message').count()).toBeGreaterThan(60);
});

test('the top edge between two lines: another width, and back, and the line below it is still the first', async ({ page }) => {
    await openLong(page); await expect.poll(() => left(page)).toBeLessThan(3);
    // Just past the end of a line, before a long one that wraps when there is less room, so that the space between it and the next is at the edge.
    const id = await read(page).evaluate(e => { const all = [...e.querySelectorAll<HTMLElement>('[data-line]')], i = all.findLastIndex((l, n) => n < all.length - 12 && l.classList.contains('reply') && l.textContent!.length > 140), a = all[i - 1]!, b = all[i]!; e.scrollTop += a.getBoundingClientRect().bottom + 1 - e.getBoundingClientRect().top; return b.dataset['line']!; });
    const before = (await at(page))!; expect(before.id).toBe(id); expect(before.off).toBeGreaterThan(4); await page.waitForTimeout(400);
    for (const width of [390, 1280, 320]) { await page.setViewportSize({ width, height: 700 }); await page.waitForTimeout(300); const now = (await at(page))!; expect([now.id, Math.abs(now.off - before.off) <= 1], `${width}`).toEqual([id, true]); }
});

test('folding ten times keeps the words, the selection, the passage and the open panel', async ({ page }) => {
    test.setTimeout(90_000);
    await page.setViewportSize({ width: 824, height: 618 });
    await openLong(page);
    await read(page).evaluate(e => { e.scrollTop -= 900; });
    await expect(page.getByRole('button', { name: 'Jump to latest' })).toBeVisible();
    await page.getByLabel('Your turn').fill('Half a thought, kept.');
    await page.getByLabel('Your turn').evaluate((e: HTMLTextAreaElement) => { e.focus(); e.setSelectionRange(5, 9); (window as any).same = e; });
    await page.waitForTimeout(300);
    const place = (await at(page))!;
    for (let i = 0; i < 10; i++) for (const [width, height] of [[390, 560], [824, 618]] as const) {
        await page.setViewportSize({ width, height });
        await expect.poll(async () => { const n = (await at(page))!; return n.id === place.id && Math.abs(n.part - place.part) < 0.05; }, { message: `fold ${i} ${width}` }).toBe(true);
    }
    expect(await page.getByLabel('Your turn').evaluate((e: HTMLTextAreaElement) => [e === (window as any).same, document.activeElement === e, e.value, e.selectionStart, e.selectionEnd])).toEqual([true, true, 'Half a thought, kept.', 5, 9]);
    await page.getByRole('button', { name: 'More', exact: true }).click(); await page.locator('.panel').getByRole('button', { name: 'Reading', exact: true }).click();
    for (const [width, height] of [[390, 560], [824, 618], [390, 560]] as const) { await page.setViewportSize({ width, height }); await expect(page.getByRole('heading', { name: 'Reading' })).toBeVisible(); }
    // A browser can clamp the hidden scroll offset before reporting a resize. Force that ordering.
    await page.locator('main[inert] .read').evaluate(e => {
        e.scrollTop = 0;
        e.dispatchEvent(new Event('scroll'));
    });
    await page.keyboard.press('Escape');
    await expect.poll(async () => (await at(page))!.id).toBe(place.id);
});

test('a short cover with a keyboard over it: the story keeps room, Send and the box stay in reach', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 560 });
    await openLong(page);
    await page.getByLabel('Your turn').fill('One line.');
    const got: Array<[number, number, number]> = [];
    for (const keys of [0, 220, 260, 300, 340]) {
        // What a browser does when its keyboard opens: the page keeps its size and the part one can see gets shorter.
        await page.evaluate(k => { const v = window.visualViewport!; Object.defineProperty(v, 'height', { configurable: true, get: () => innerHeight - k }); v.dispatchEvent(new Event('resize')); }, keys);
        await expect.poll(() => page.locator('.app').evaluate(e => Math.round(e.getBoundingClientRect().height))).toBe(560 - keys);
        const r = await read(page).evaluate(e => { const line = parseFloat(getComputedStyle(e.querySelector('.prose')!).lineHeight); return { h: e.clientHeight, lines: Math.floor(e.clientHeight / line) }; });
        got.push([keys, r.h, r.lines]);
        for (const el of [page.getByLabel('Your turn'), page.getByRole('button', { name: 'Send' })]) { const b = (await el.boundingBox())!; expect(b.y + b.height, `keyboard ${keys}`).toBeLessThanOrEqual(560 - keys); expect(b.height).toBeGreaterThanOrEqual(43.5); }
        await expect.poll(() => left(page)).toBeLessThan(3);
    }
    console.log(`keyboard, story px, whole lines: ${JSON.stringify(got)}`);
    expect(got[0]![1]).toBeGreaterThanOrEqual(390); expect(got[2]![1]).toBeGreaterThanOrEqual(135);
});

// 11-T13, run by hand (CN2_MEASURE=1): 30 samples of each, on this computer and in this browser only.
for (const turns of [20, 1000, 10_000]) test(`measured: ${turns} turns`, async ({ page }) => {
    test.skip(!process.env['CN2_MEASURE'], 'a measurement, not a check');
    test.setTimeout(280_000);
    const story = join(mkdtempSync(join(tmpdir(), 'cn2-long-')), 'm.json');
    execFileSync(process.execPath, [LONG, String(turns), story]);
    await openLong(page, story, turns);
    const url = page.url(), took: Record<string, number[]> = { open: [], back: [], key: [] };
    for (let i = 0; i < 30; i++) {
        let t = performance.now();
        await page.goto(url); await page.getByTestId('message').last().waitFor();
        took['open']!.push(performance.now() - t);
        // From a key press to the frame that shows it.
        took['key']!.push(await page.getByLabel('Your turn').evaluate(async (e: HTMLTextAreaElement) => { const a = performance.now(); e.focus(); document.execCommand('insertText', false, 'a'); await new Promise(r => requestAnimationFrame(() => setTimeout(r, 0))); return performance.now() - a; }));
        if (turns > 30) {
            const n = await page.getByTestId('message').count();
            t = performance.now();
            await page.getByRole('button', { name: /^Show earlier lines/ }).evaluate((e: HTMLElement) => e.click());
            await page.waitForFunction(k => document.querySelectorAll('[data-testid=message]').length > k, n, { polling: 'raf' });
            took['back']!.push(performance.now() - t);
        }
    }
    const at = (l: number[], q: number) => Math.round([...l].sort((a, b) => a - b)[Math.min(l.length - 1, Math.floor(l.length * q))]!);
    const bytes = await page.evaluate(async u => (await (await fetch(`/api/v2/stories/${u}/view?lines=60`)).text()).length, url.split('/').at(-1));
    console.log(`MEASURED ${turns} turns: ${Object.entries(took).filter(([, l]) => l.length).map(([k, l]) => `${k} median ${at(l, 0.5)} ms, 95% ${at(l, 0.95)} ms`).join('; ')}; view ${Math.round(bytes / 1024)} KB`);
});

test('Reading controls stay in place and respond while a save is pending', async ({page}) => {
    await page.setViewportSize({width:1905,height:995});
    await openLong(page,file,1000,'ReaderPanel');
    await page.getByRole('button',{name:'Reading',exact:true}).filter({visible:true}).click();
    const panel=page.locator('.panel'), spacing=panel.getByLabel('Line spacing');
    const top=()=>spacing.evaluate(e=>e.getBoundingClientRect().top);
    const position=await top();
    const gate=Promise.withResolvers<void>();
    await page.route('**/me/preferences',async route=>{
        if(route.request().method()==='PATCH') await gate.promise;
        await route.continue();
    });
    try {
        await spacing.selectOption('1.75');
        await expect(panel).toContainText('Saving reading settings');
        const shift=await top()-position;
        const timings=await panel.getByLabel('Send button on the left').evaluate(async el=>{
            const results:number[]=[];
            const observer=new MutationObserver(entries=>{ mutations+=entries.length; });
            let mutations=0;
            observer.observe(document.documentElement,{attributes:true});
            for(let i=0;i<12;i++){
                await new Promise(requestAnimationFrame);
                const start=performance.now();
                (el as HTMLInputElement).click();
                el.getBoundingClientRect();
                results.push(performance.now()-start);
            }
            await Promise.resolve();
            observer.disconnect();
            return {mutations,results};
        });
        if (process.env['CN2_READING_TIMINGS']) console.log(JSON.stringify({shift,...timings}));
        await spacing.selectOption('2');
        await expect(spacing).toHaveValue('2');
        expect(shift).toBe(0);
        expect(timings.mutations).toBe(0);
    } finally { gate.resolve(); }
    await expect(panel).toContainText('Reading settings saved');
    expect(await top()).toBe(position);
});
