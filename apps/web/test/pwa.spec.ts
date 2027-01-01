import { test, expect, devices } from '@playwright/test';
import { createHash } from 'node:crypto';
import { kitchen } from './play.ts';

test.use({ ...devices['Pixel 7'] });

test('Android sees a standalone app with real icons, and offline launch exposes no saved content', async ({page,context}) => {
    await page.goto('/library');
    await expect(page.getByRole('heading',{name:'Sign in to Continuum'})).toBeVisible();
    const link=page.locator('link[rel=manifest]');
    await expect(link).toHaveAttribute('href','/manifest.webmanifest');
    const response=await page.request.get('/manifest.webmanifest');
    expect(response.headers()['content-type']).toContain('manifest+json');
    const manifest=await response.json();
    expect(manifest).toMatchObject({name:'Continuum',id:'/',start_url:'/',scope:'/',display:'standalone'});
    // New installs must bypass the old URLs, which can still be in the phone's cache.
    // An older manifest should keep working until the browser picks up the update.
    for (const [name, sizes, purpose] of [
        ['continuum-192','192x192','any'],
        ['continuum-512','512x512','any'],
        ['continuum-maskable','512x512','maskable'],
    ] as const) {
        const original=await page.request.get('/'+name+'.png');
        expect(original.headers()['content-type']).toContain('image/png');
        const bytes=await original.body();
        const digest=createHash('sha256').update(bytes).digest('hex').slice(0,12);
        const src=`/${name}.${digest}.png`;
        expect(manifest.icons).toContainEqual({src,sizes,purpose,type:'image/png'});
        expect(await (await page.request.get(src)).body()).toEqual(bytes);
    }
    for (const icon of manifest.icons) {
        expect(icon.src).toMatch(/^\/[\w-]+\.[0-9a-f]{12}\.png$/);
        const size=await page.evaluate(async (src:string)=>{
            const image=new Image(); image.src=src; await image.decode();
            return image.naturalWidth+'x'+image.naturalHeight;
        },icon.src);
        expect(size).toBe(icon.sizes);
    }
    await page.evaluate(async()=>{await navigator.serviceWorker.ready;});
    await expect.poll(()=>page.evaluate(()=>!!navigator.serviceWorker.controller)).toBe(true);
    const session=await context.newCDPSession(page);
    const installed=await session.send('Page.getAppManifest');
    expect(JSON.parse(installed.data ?? '{}')).toEqual(manifest);
    const {installabilityErrors}=await session.send('Page.getInstallabilityErrors');
    expect(installabilityErrors).toEqual([]);
    await context.setOffline(true);
    try {
        const offline=await page.goto('/');
        expect(offline?.status()).toBe(503);
        await expect(page.getByRole('heading',{name:'Continuum is offline'})).toBeVisible();
        expect(await page.evaluate(()=>caches.keys())).toEqual([]);
        expect(await page.evaluate(()=>fetch('/api/v2/me').then(()=>true,()=>false))).toBe(false);
    } finally {await context.setOffline(false);}
    await page.getByRole('link',{name:'Try again'}).click();
    await expect(page.getByRole('heading',{name:'Sign in to Continuum'})).toBeVisible();
});

test('Home offers the browser prompt once and hides installation after acceptance',async({page})=>{
    await kitchen(page,'Install check',[],'InstallReader');
    await page.goto('/');
    await expect(page.getByRole('heading',{name:'Your stories'})).toBeVisible();
    await page.evaluate(()=>{
        const event=Object.assign(new Event('beforeinstallprompt',{cancelable:true}),{
            prompt:async()=>{document.body.dataset['prompted']='yes';return {outcome:'accepted'};},
        });
        window.dispatchEvent(event);
    });
    await page.getByRole('button',{name:'Install Continuum',exact:true}).click();
    await expect(page.locator('body')).toHaveAttribute('data-prompted','yes');
    await expect(page.getByText('Install Continuum',{exact:true})).toHaveCount(0);
});

test('Brand artwork fits the sign-in, Home and both rail widths',async({page},info)=>{
    const art=(selector:string)=>page.locator(selector).evaluate(el=>getComputedStyle(el,'::before').backgroundImage);
    await page.emulateMedia({colorScheme:'light'});
    await page.setViewportSize({width:320,height:568});
    await page.goto('/');
    await expect.poll(()=>art('.welcome')).toContain('/continuum-horizontal-light.svg');
    await expect(page.locator('link[rel=apple-touch-icon]')).toHaveAttribute('href','/apple-touch-icon.png');
    await expect(page.locator('link[rel=icon]')).toHaveCount(2);
    expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(320);
    await page.screenshot({path:info.outputPath('cover.png')});
    await page.setViewportSize({width:1360,height:900});
    await page.emulateMedia({colorScheme:'dark'});
    await expect.poll(()=>art('.welcome')).toContain('/continuum-stacked.svg');
    await page.locator('.welcome').screenshot({path:info.outputPath('welcome.png')});
    await kitchen(page,'Identity',[],'BrandReader');
    const home=page.getByRole('button',{name:'Continuum',exact:true});
    await expect(home).toBeVisible();
    await expect.poll(()=>art('.rail .logo')).toContain('/continuum-horizontal.svg');
    expect((await home.boundingBox())?.height).toBe(52);
    await home.screenshot({path:info.outputPath('wide.png')});
    await page.getByRole('button',{name:'Narrow menu'}).click();
    await expect.poll(()=>art('.rail .logo')).toContain('/continuum.svg');
    await home.screenshot({path:info.outputPath('mini.png')});
    await home.click();
    await expect(page.getByRole('link',{name:'Continuum',exact:true})).toBeVisible();
    await expect.poll(()=>art('.home-link')).toContain('/continuum-horizontal.svg');
    for(const src of ['/favicon.svg','/favicon.ico','/favicon-32.png','/apple-touch-icon.png']){
        const res=await page.request.get(src);
        expect(res.headers()['content-type']).toContain('image/');
    }
    const compressed=await page.request.get('/continuum-horizontal.svg',{headers:{'Accept-Encoding':'gzip'}});
    expect(compressed.headers()['content-encoding']).toBe('gzip');
    expect(await compressed.text()).toContain('<svg');
});
