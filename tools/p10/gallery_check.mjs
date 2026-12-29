// Open the generated evidence directly. No app, accounts, provider or web server.
import assert from 'node:assert/strict';
import { chromium } from '@playwright/test';

const browser = await chromium.launch();
try {
    const page = await browser.newPage({ offline: true, reducedMotion: 'reduce' });
    page.setDefaultTimeout(5000);
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.goto(new URL('../../evidence/P10/gallery.html', import.meta.url).href);
    const cards = page.locator('article:visible');
    const count = page.getByRole('status');
    assert.equal(await count.textContent(), '23 of 23 families');
    assert.equal(await page.locator('[data-result]').count(), 231);
    await page.keyboard.press('Tab');
    assert.ok(await page.locator('#query').evaluate(el => el === document.activeElement));
    await page.keyboard.type('Session changed');
    assert.equal(await cards.count(), 1);
    assert.equal(await cards.locator('h2').textContent(), 'Shell');
    await page.locator('#query').fill('');
    await page.getByLabel('Evidence', { exact: true }).selectOption('deferred');
    assert.equal(await cards.count(), 2);
    await page.locator('#query').fill('party roster');
    assert.equal(await cards.count(), 1);
    await cards.locator('summary').focus();
    await page.keyboard.press('Enter');
    assert.equal(await cards.locator('[data-result]:visible').count(), 21);
    await page.locator('#query').fill('no such card');
    assert.equal(await count.textContent(), '0 of 23 families');
    await page.locator('#query').fill('');
    await page.locator('#result').selectOption('');
    await page.locator('details').evaluateAll(nodes => nodes.forEach(node => { node.open = true; }));
    await page.locator('img').evaluateAll(nodes => Promise.all(nodes.map(img => {
        img.loading = 'eager';
        return img.decode();
    })));
    for (const width of [320, 390, 824, 1440]) {
        await page.setViewportSize({ width, height: 720 });
        for (const size of ['100%', '200%']) {
            await page.evaluate(value => { document.documentElement.style.fontSize = value; }, size);
            assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), width + ' at ' + size);
        }
    }
    assert.deepEqual(errors, []);
    console.log('Gallery passed offline: keyboard, combined filters, all captures, four widths and two text sizes.');
} finally {
    await browser.close();
}
