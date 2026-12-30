import {test,expect} from '@playwright/test';
import {kitchen} from './play.ts';

test('story packs persist options and gate quick actions',async ({page})=>{
    await kitchen(page,'Pack shelf');
    const open=async()=>{
        const b=page.getByRole('navigation',{name:'Story and tools'}).getByRole('button',{name:'Modules'});
        if(await b.getAttribute('aria-pressed')!=='true') await b.click();
        const s=page.locator('summary').filter({hasText:'Story packs'});
        if(await s.locator('..').getAttribute('open')===null) await s.click();
        const list=page.getByLabel('Choose a pack');
        await expect(list.locator('option')).toHaveCount(26);
        await list.selectOption('vices');
    };
    await open();
    await page.getByLabel('Enable this pack').check();
    await page.getByRole('button',{name:'Save pack'}).click();
    await expect(page.getByText('Story packs (1 enabled)')).toBeVisible();
    await page.reload();
    await open();
    await expect(page.getByLabel('Enable this pack')).toBeChecked();
    await page.getByText('Pack actions',{exact:true}).click();
    await page.getByRole('button',{name:'Draft Beer',exact:true}).click();
    await expect(page.getByLabel('Your turn')).toHaveValue('*I drink a beer.*');
    await page.getByLabel('Enable this pack').uncheck();
    await page.getByRole('button',{name:'Save pack'}).click();
    await expect(page.getByText('Story packs (0 enabled)')).toBeVisible();
});
