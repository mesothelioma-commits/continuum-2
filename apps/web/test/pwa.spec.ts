import { test, expect, devices } from '@playwright/test';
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
    expect(manifest.icons.map((i:{purpose:string})=>i.purpose)).toContain('maskable');
    for (const icon of manifest.icons) {
        const size=await page.evaluate(async (src:string)=>{
            const image=new Image(); image.src=src; await image.decode();
            return image.naturalWidth+'x'+image.naturalHeight;
        },icon.src);
        expect(size).toBe(icon.sizes);
    }
    await page.evaluate(async()=>{await navigator.serviceWorker.ready;});
    await expect.poll(()=>page.evaluate(()=>!!navigator.serviceWorker.controller)).toBe(true);
    const session=await context.newCDPSession(page);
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
