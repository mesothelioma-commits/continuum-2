import {test,expect} from '@playwright/test';
import {kitchen} from './play.ts';

// Check the public selector independently of the engine registry. A missing
// edition and a duplicate would pass a count-only check.
const original = [
    'adult-narration','adult-studio-chat','adult-studio','car-workshop-chat','car-workshop',
    'complete-people','computers-electronics-chat','computers-electronics','creator-platforms',
    'fitness-outdoors-chat','fitness-outdoors','in-bed','kitchen-garden-chat','kitchen-garden',
    'lore-adult','lore-cannabis','lore-lingerie','love-languages','npcs','outfits','own-choices',
    'personalities','photo-video-chat','photo-video','vices',
];
const technical = [
    'lore-aftermarket','lore-car-culture','lore-dynamics','lore-electronics','lore-imaging',
    'lore-powertrain','lore-vehicles','lore-weapons','lore-workshop',
];

test('story packs persist options and gate quick actions',async ({page})=>{
    await kitchen(page,'Pack shelf');
    const open=async()=>{
        const b=page.getByRole('navigation',{name:'Story and tools'}).getByRole('button',{name:'Modules'});
        if(await b.getAttribute('aria-pressed')!=='true') await b.click();
        const s=page.locator('summary').filter({hasText:'Story packs'});
        if(await s.locator('..').getAttribute('open')===null) await s.click();
        const list=page.getByLabel('Choose a pack');
        await expect.poll(()=>list.locator('option').evaluateAll(options=>
            options.map(option=>option.getAttribute('value')).sort()
        )).toEqual(['',...original,...technical].sort());
        await list.selectOption('lore-imaging');
        await expect(page.locator('strong').filter({hasText:'Lore: Photography and video equipment'})).toBeVisible();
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
