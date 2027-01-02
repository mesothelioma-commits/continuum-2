// One's own account, and looking after the server (P10.4-1: U14, Early-T21, Early-T25, INT-12). It has a server of its
// own: what is set here holds for everyone on it.
import { test, expect, type Browser, type Page } from '@playwright/test';
import { spawn, type ChildProcess } from 'node:child_process';
import { join } from 'node:path';
import { axe } from './play.ts';

test.describe.configure({ mode: 'serial' });
const PORT = 5291, BASE = `http://127.0.0.1:${PORT}`, KEY = 'sk-SECRET-typed-here', PASS = 'quite a long password';
let server: ChildProcess;
test.beforeAll(async () => {
    server = spawn(process.execPath, [join(import.meta.dirname, 'serve.mjs'), String(PORT), 'admin'], { stdio: ['pipe', 'ignore', 'inherit'] });
    await expect.poll(() => fetch(`${BASE}/health/ready`).then(r => r.ok, () => false), { timeout: 50_000 }).toBe(true);
});
test.afterAll(async () => { const gone = new Promise(r => server.once('exit', r)); server.stdin!.end('stop\n'); await gone; });
const signIn = async (page: Page, who: string, password = `${who} long password`) => { await page.goto(BASE); await page.getByLabel('Name').fill(who); await page.getByLabel('Password').fill(password); await page.getByRole('button', { name: 'Sign in' }).click(); };
const home = (page: Page) => expect(page.getByRole('heading', { name: 'Your stories' })).toBeVisible();
const other = async (browser: Browser, who: string, password?: string) => { const page = await (await browser.newContext()).newPage(); await signIn(page, who, password); return page; };
const row = (page: Page, name: string) => page.getByTestId('account').filter({ hasText: name });
const more = async (page: Page, name: string, act: string) => { if (await row(page, name).locator('details').getAttribute('open') === null) await row(page, name).locator('summary').click(); await row(page, name).getByRole('button', { name: act, exact: true }).click(); };
const tab = (page: Page, name: string) => page.getByRole('navigation', { name: 'Administration' }).getByRole('link', { name, exact: true }).click();
const said = (page: Page, text: string | RegExp) => expect(page.getByRole('status').filter({ hasText: text })).toBeVisible();

test('INT-12: whoever is no administrator is offered nothing, and a typed address shows nothing and keeps nothing', async ({ page }) => {
    await signIn(page, 'Blair'); await home(page); await expect(page.getByRole('link', { name: 'Administration' })).toHaveCount(0);
    for (const at of ['/admin', '/admin/ai', '/admin/limits', '/admin/server']) { await page.goto(BASE + at); await expect(page.getByText('Only an administrator can open this page.')).toBeVisible(); await expect(page.locator('main')).not.toContainText(/Alex|Spending|Backup|Limits/); }
    expect(await page.evaluate(() => JSON.stringify({ ...localStorage, ...sessionStorage }))).not.toMatch(/administrator|connections/i);
});

test('an account is made, made an administrator while it is signed in, and loses it with the page open: the next step closes it', async ({ page, browser }) => {
    await signIn(page, 'Alex'); await page.getByRole('link', { name: 'Administration' }).click(); await expect(page.getByRole('heading', { name: 'Administration', level: 1 })).toBeFocused();
    await page.getByLabel('Name', { exact: true }).fill('Quinn'); await page.getByLabel('Password', { exact: true }).fill(PASS); await page.getByRole('button', { name: 'Add it' }).click(); await said(page, 'Quinn can sign in now.'); await expect(row(page, 'Quinn')).toContainText('0 stories · Not signed in anywhere');
    const quinn = await other(browser, 'Quinn', PASS); await home(quinn); await more(page, 'Quinn', 'Make an administrator'); await said(page, 'Quinn is an administrator now.');
    await quinn.reload(); await quinn.getByRole('link', { name: 'Administration' }).click(); await expect(row(quinn, 'Alex')).toBeVisible();
    await more(page, 'Quinn', 'Take administration away'); await more(quinn, 'Blair', 'Make an administrator'); await expect(quinn.getByText('Only an administrator can open this page.')).toBeVisible(); await expect(quinn.getByRole('link', { name: 'Administration' })).toHaveCount(0); await page.reload(); await expect(row(page, 'Blair')).not.toContainText('Administrator');
    // Closing it signs it out where it is open; nothing of it stays on the page.
    await quinn.goto(BASE); await home(quinn); await more(page, 'Quinn', 'Close the account'); await row(page, 'Quinn').getByRole('button', { name: 'Yes, close it' }).click(); await said(page, 'Quinn is signed out'); await expect(row(page, 'Quinn')).toContainText('Closed');
    await quinn.getByRole('link', { name: 'Library' }).click(); await expect(quinn.getByRole('heading', { name: 'Sign in to Continuum' })).toBeVisible(); await quinn.context().close();
    await more(page, 'Alex', 'Take administration away'); await expect(page.getByRole('alert')).toContainText('Someone has to be able to look after this server');
});

test('one\'s own password: what is wrong is said, the other device is signed out and this one is not', async ({ page, browser }) => {
    await signIn(page, 'Casey'); await home(page); const there = await other(browser, 'Casey'); await home(there); await page.getByRole('link', { name: 'Casey, your account' }).click(); await expect(page.getByRole('heading', { name: 'Your account' })).toBeFocused(); expect(await axe(page)).toEqual([]);
    const fill = async (now: string, next: string, again = next) => { await page.getByLabel('Your password now').fill(now); await page.getByLabel('New password', { exact: true }).fill(next); await page.getByLabel('New password again').fill(again); await page.getByRole('button', { name: 'Change it' }).click(); };
    await fill('x', 'short'); await expect(page.getByRole('alert')).toContainText('at least 10'); await fill('x', PASS, `${PASS}!`); await expect(page.getByRole('alert')).toContainText('not the same'); await fill('wrong', PASS); await expect(page.getByRole('alert')).toContainText('not your password now');
    await fill('Casey long password', PASS); await said(page, 'Your password is changed.'); await expect(page.getByLabel('Your password now')).toHaveValue('');
    await there.reload(); await expect(there.getByRole('heading', { name: 'Sign in to Continuum' })).toBeVisible(); await signIn(there, 'Casey', PASS); await home(there);
    await page.getByRole('button', { name: 'Sign out everywhere else' }).click(); await said(page, 'You are signed in here only.'); await there.reload(); await expect(there.getByRole('heading', { name: 'Sign in to Continuum' })).toBeVisible(); await page.reload(); await expect(page.getByRole('heading', { name: 'Your account' })).toBeVisible(); await there.context().close();
});

test('Early-T25: a connection is made without its key ever coming back; limits are there only when set; backup and state', async ({ page }) => {
    const answers: string[] = []; page.on('response', async r => { if (r.url().includes('/admin/')) answers.push(await r.text().catch(() => '')); });
    await signIn(page, 'Alex'); await page.getByRole('link', { name: 'Administration' }).click(); await tab(page, 'AI'); await expect(page.getByText('There is none yet')).toBeVisible();
    await page.getByRole('button', { name: 'Add a connection' }).click(); await expect(page.getByRole('heading', { name: 'A new connection' })).toBeFocused(); expect(await axe(page)).toEqual([]);
    await page.getByLabel('What it is').selectOption({ label: 'Ollama on a computer of yours' }); await expect(page.getByLabel('Address')).toHaveValue('http://127.0.0.1:11434'); await page.getByLabel('What it is').selectOption({ label: 'Anthropic' }); await expect(page.getByLabel('Address')).toHaveValue('https://api.anthropic.com');
    await page.getByLabel('Called').fill('My provider'); await page.getByLabel('Model', { exact: true }).fill('test-model'); await page.getByLabel('Key').fill(KEY); await page.getByText('What it holds and costs').click(); await page.getByLabel('Dollars for a million tokens read').fill('0.25');
    await page.getByLabel('Tracker output tokens').fill('6000');
    await page.getByLabel('Tracker retry tokens').fill('10000');
    await page.getByRole('button', { name: 'Save', exact: true }).click(); await expect(page.getByRole('alert')).toContainText('Give both prices'); await page.getByLabel('Dollars for a million tokens written').fill('1.5'); await page.getByRole('button', { name: 'Save', exact: true }).click(); await said(page, 'My provider is saved.');
    const c = page.getByTestId('connection'); await expect(c).toContainText('test-model · Anthropic · A key is kept · Nothing uses it yet');
    await c.getByRole('button', { name: 'Change My provider' }).click(); await expect(page.getByLabel('Key', { exact: true })).toHaveValue(''); await page.getByText('What it holds and costs').click(); await expect(page.getByLabel('Dollars for a million tokens read')).toHaveValue('0.25');
    await expect(page.getByLabel('Tracker output tokens')).toHaveValue('6000');
    await expect(page.getByLabel('Tracker retry tokens')).toHaveValue('10000'); await page.getByLabel('Model', { exact: true }).fill('other-model'); await page.getByRole('button', { name: 'Save', exact: true }).click(); await expect(c).toContainText('other-model · Anthropic · A key is kept');
    await page.getByRole('combobox', { name: 'Everything', exact: true }).selectOption('my-provider'); await said(page, 'It holds from the next call on.'); await expect(c).not.toContainText('Nothing uses it yet'); await page.getByLabel('AI calls').selectOption('background'); await said(page, 'Saved.');
    await tab(page, 'Spending'); await expect(page.getByText('None is set.')).toBeVisible(); await expect(page.getByTestId('today')).toHaveText('0 calls, $0.00'); const all = page.getByRole('group', { name: 'Everything' });
    await all.getByLabel('Dollars').fill('two'); await page.getByRole('button', { name: 'Save the limits' }).click(); await expect(page.getByRole('alert')).toContainText('dollars look like'); await all.getByLabel('Dollars').fill('2.50'); await page.getByRole('button', { name: 'Save the limits' }).click(); await said(page, 'Saved.');
    await page.reload(); await expect(all.getByLabel('Dollars')).toHaveValue('2.5'); await expect(page.getByText('None is set.')).toHaveCount(0); await expect(page.getByRole('group', { name: 'Work after a turn' }).getByLabel('Calls')).toHaveValue('');
    await all.getByLabel('Dollars').fill(''); await page.getByRole('button', { name: 'Save the limits' }).click(); await expect(page.getByText('None is set.')).toBeVisible();
    await tab(page, 'Server'); await expect(page.getByText('Works', { exact: true })).toBeVisible(); await expect(page.getByText('Nothing waits, and nothing has failed.')).toBeVisible(); await page.getByRole('button', { name: 'Back up now' }).click(); await expect(page.getByTestId('last-backup')).toContainText('Last backup: ');
    await tab(page, 'AI'); await c.getByRole('button', { name: 'Change My provider' }).click(); await page.getByRole('button', { name: 'Remove it' }).click(); await page.getByRole('button', { name: 'Yes, remove it and its key' }).click(); await expect(c).toHaveCount(0);
    expect(answers.length).toBeGreaterThan(8); expect(answers.join('')).not.toContain(KEY); expect(await page.evaluate(() => JSON.stringify({ ...localStorage, ...sessionStorage }))).not.toContain('SECRET');
});

test('every part at five sizes: nothing sticks out, targets are big enough, no axe finding', async ({ page }) => {
    await signIn(page, 'Alex'); await home(page);
    for (const [w, h] of [[1440, 900], [824, 618], [390, 844], [390, 560], [320, 640]] as const) for (const at of ['admin/accounts', 'admin/ai', 'admin/limits', 'admin/server', 'account']) {
        await page.setViewportSize({ width: w, height: h }); await page.goto(`${BASE}/${at}`); await expect(page.locator('main h2').nth(1)).toBeVisible(); if (at === 'admin/accounts') await row(page, 'Blair').locator('summary').click(); if (at === 'admin/ai') { await page.getByRole('button', { name: 'Add a connection' }).click(); await page.getByText('What it holds and costs').click(); }
        expect(await page.locator('.bar > *').evaluateAll(all => all.flatMap((a, i) => all.slice(i + 1).filter(b => { const x = a.getBoundingClientRect(), y = b.getBoundingClientRect(); return a.scrollWidth > a.clientWidth + 1 || (x.left < y.right && y.left < x.right && x.top < y.bottom && y.top < x.bottom); }).map(b => `${a.textContent} over ${b.textContent}`))), `${at} ${w}`).toEqual([]);
        if (process.env['CN2_SHOTS']) await page.screenshot({ path: `${process.env['CN2_SHOTS']}/${at.replace('/', '-')}-${w}x${h}.png`, fullPage: true });
        expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), `${at} ${w}`).toBeLessThanOrEqual(0); expect(await axe(page), `${at} ${w}`).toEqual([]);
        expect(await page.locator(':is(button, a, summary, select, input:not([type=checkbox]))').evaluateAll(all => all.filter(e => e.getClientRects().length).map(e => { const r = e.getBoundingClientRect(); return `${(e.textContent || e.id).slice(0, 20)} ${Math.round(r.width)}x${Math.round(r.height)}`; }).filter(x => { const [, a, b] = /(\d+)x(\d+)$/.exec(x)!; return Number(a) < 44 || Number(b) < 44; })), `${at} ${w}`).toEqual([]);
    }
});

test('11-T15 operator: configure nested options and inspect bounded administrator activity', async ({ page }) => {
    await signIn(page, 'Alex'); await home(page);
    await page.getByRole('link', { name: 'Administration' }).click(); await tab(page, 'AI');
    await page.getByRole('button', { name: 'Add a connection' }).click();
    await page.getByLabel('What it is').selectOption({ label: 'Ollama on a computer of yours' });
    await page.getByLabel('Called').fill('Synthetic service');
    await page.getByLabel('Model', { exact: true }).fill('test-only');
    await page.getByText('Provider options', { exact: true }).click();
    const options = page.getByLabel('Request options');
    const save = page.getByRole('button', { name: 'Save', exact: true });
    await options.fill('[]'); await save.click();
    await expect(page.getByRole('alert')).toContainText('JSON object');
    await options.fill('{"options":{"authorization":null}}'); await save.click();
    await expect(page.getByRole('alert')).toContainText('credentials');
    await options.fill('{"options":{"temperature":0.6}}'); await save.click();
    await page.getByRole('button', { name: 'Change Synthetic service' }).click();
    await page.getByText('Provider options', { exact: true }).click();
    expect(JSON.parse(await options.inputValue())).toEqual({ options: { temperature: 0.6 } });
    await tab(page, 'Server');
    const activity = page.getByRole('region', { name: 'Recent administrator actions' });
    await expect(activity).toContainText('Saved a connection');
    await expect(activity).not.toContainText(/Synthetic service|temperature|test-only/);
    expect(await axe(page)).toEqual([]);
});

test('save a scheduled private route, inspect it after reload and require confirmation before trials',async({page})=>{
    await signIn(page,'Alex');await home(page);await page.goto(BASE+'/admin/ai');
    const button=(name:string)=>page.getByRole('button',{name,exact:true});
    await button('Add a connection').click();
    await page.getByLabel('What it is').selectOption('local');
    await page.getByLabel('Called').fill('Local trial');
    await page.getByLabel('Model',{exact:true}).fill('fictional');
    await page.getByLabel('Schedule inference on shared hardware').check();
    await page.getByLabel('Host name',{exact:true}).fill('workstation');
    await button('Save').click();
    await expect(page.getByText('Local trial',{exact:true}).first()).toBeVisible();
    await page.getByText('Set up routing',{exact:true}).click();
    await page.getByLabel('Operating mode').selectOption('local');
    await page.getByLabel('Approve Local trial').check();
    await page.getByLabel('Default task \u00b7 route').selectOption('local-trial');
    await page.getByLabel('Comparison tracker \u00b7 route').selectOption('local-trial');
    await button('Apply routing').click();
    await said(page,'Routing saved.');
    await page.reload();
    await expect(page.getByText(/Active mode . local/)).toBeVisible();
    await expect(page.getByText(/workstation \/ cpu/)).toBeVisible();
    await page.getByText('Compare trackers',{exact:true}).click();
    await expect(button('Run 12 synthetic requests')).toBeVisible();
    await expect(page.getByText(/No stories are read or changed/)).toBeVisible();

    await test.step('a comparison can pass one minute, report a late error or stop while reading the response',async()=>{
        await page.clock.install();
        await page.evaluate(()=>{
            const real=window.fetch.bind(window), encoder=new TextEncoder();
            let run=0;
            window.fetch=async(input,init)=>{
                if(input!=='/api/v2/admin/models/trial')return real(input,init);
                const result=++run===1?{version:1,cases:[],passed:true}:
                    {code:'refused',message:'Comparison expired.',traceId:'test',retryable:false};
                return new Response(new ReadableStream({
                    start(stream){
                        // The server has sent a heartbeat so even a late error arrives as HTTP 200.
                        stream.enqueue(encoder.encode(' \n'));
                        const timer=setTimeout(()=>{
                            stream.enqueue(encoder.encode(JSON.stringify(result)));
                            stream.close();
                        },75_000);
                        init?.signal?.addEventListener('abort',()=>{
                            clearTimeout(timer);
                            stream.error(new DOMException('Stopped','AbortError'));
                        },{once:true});
                    },
                }),{headers:{'content-type':'application/json'}});
            };
        });
        const run=button('Run 12 synthetic requests'), stop=button('Stop comparison');
        await run.click();
        await page.clock.fastForward(61_000);
        await expect(page.getByText(/Comparing trackers.*ten minutes/)).toBeVisible();
        await page.clock.fastForward(15_000);
        await expect(page.getByText(/Candidate passed these cases/)).toBeVisible();
        await run.click();
        await page.clock.fastForward(76_000);
        await expect(page.getByRole('alert')).toHaveText('Comparison expired.');
        await run.click();
        await page.clock.fastForward(61_000);
        await stop.click();
        await expect(page.getByRole('alert')).toContainText('Stopped.');
        await expect(run).toBeEnabled();
    });
});
