import { test, expect } from '@playwright/test';
import { box, kitchen } from './play.ts';

for (const [width,height,who] of [[360,800,'Birch'],[390,844,'Pine'],[768,1024,'Cedar'],[1280,800,'Fir']] as const) {
    test('P16.3 offline draft and delayed reconnect '+width+'x'+height, async ({page,context})=>{
        await page.setViewportSize({width,height});
        const k=await kitchen(page,'Quiet harbour',[],who);
        const connected=()=>expect(page.getByTestId('strip-link')).toHaveText('Connected',{timeout:15000});
        await connected();
        await context.setOffline(true);
        const text='I wave.';
        await box(page).fill(text);
        await expect(box(page)).toHaveValue(text);
        await context.setOffline(false);
        await connected();
        await expect(box(page)).toHaveValue(text);
        await page.getByRole('button',{name:'Send',exact:true}).click();
        const messages=page.getByTestId('message');
        await expect(messages).toHaveCount(2,{timeout:15000});
        const saved=await k.view();
        let delayed=0;
        await page.route('**/view*',async route=>{
            delayed++;
            await new Promise(resolve=>setTimeout(resolve,350));
            await route.continue();
        });
        await page.reload();
        await connected();
        await expect(messages).toHaveCount(2);
        expect(delayed).toBeGreaterThan(0);
        expect((await k.view()).head).toBe(saved.head);
        expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    });
}
