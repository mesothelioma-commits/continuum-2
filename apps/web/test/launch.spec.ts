import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import { test,expect } from '@playwright/test';
import { join } from 'node:path';
test('Start Campaign through Studio, Home and Library with independent instances',async({page})=>{
    test.setTimeout(90000);
    await page.setViewportSize({width:390,height:844});
    await page.goto('/');
    await page.getByLabel('Name').fill('LaunchTester');
    await page.getByLabel('Password').fill('LaunchTester long password');
    const button=(name:string)=>page.getByRole('button',{name,exact:true});
    await button('Sign in').click();
    await page.getByRole('link',{name:'Library',exact:true}).click();
    await page.getByRole('link',{name:'Campaign Studio'}).click();
    await button('Install campaign').click();
    await page.getByLabel('Campaign file',{exact:true}).setInputFiles(join(import.meta.dirname,'../../../fixtures/clock-shop.campaign.json'));
    await button('Validate campaign').click();
    await button('Approve and install').click();
    const urls=new Set<string>();
    for(const entry of ['Studio','Home','Library']) {
        if(entry==='Home'){await page.goto('/');await button('Start Campaign').click();}
        if(entry==='Library') await page.goto('/library');
        await page.getByRole('region',{name:'Campaigns'}).getByRole('button',{name:'Start Campaign',exact:true}).first().click();
        const d=page.getByRole('dialog');
        await expect(d.getByText(/operations/)).toBeVisible();
        if(entry==='Studio' && process.env['CN2_LAUNCH_SHOTS']) await page.screenshot({path:join(process.env['CN2_LAUNCH_SHOTS'],'campaign-setup.png')});
        if(entry==='Library'){
            await d.locator('summary').filter({hasText:'Maker'}).click();
            await d.getByLabel('Maker name').fill('Ellis');
        }
        expect(await d.evaluate(el=>el.scrollWidth<=el.clientWidth+2)).toBe(true);
        await d.getByRole('button',{name:'Start Campaign'}).click();
        await expect(page.getByText('The workshop bell rings. A parcel slides under the door.',{exact:true})).toHaveCount(1);
        await expect(page.getByLabel('Your turn')).toBeVisible();
        urls.add(page.url());
    }
    expect(urls.size).toBe(3);
    if(process.env['CN2_LAUNCH_SHOTS']) await page.screenshot({path:join(process.env['CN2_LAUNCH_SHOTS'],'campaign-opening.png')});
    await page.reload();
    await expect(page.getByText('The workshop bell rings. A parcel slides under the door.',{exact:true})).toHaveCount(1);
    await button('More').click();
    await page.locator('.panel').getByRole('button',{name:'Modules',exact:true}).click();
    await button('Start Again').click();
    const again=page.getByRole('dialog',{name:'Start Campaign'});
    await expect(again).toBeVisible();
    await again.getByRole('button',{name:'Cancel'}).click();
    await page.goto('/library');
    await button('Playtest').click();
    await button('Launch playtest').click();
    await expect(page.getByLabel('Your turn')).toBeVisible();
    await button('More').click();
    await page.locator('.panel').getByRole('button',{name:'Modules',exact:true}).click();
    await button('Inspect simulation').click();
    await expect(page.locator('pre').filter({hasText:'Open shutters'})).toBeVisible();
    page.once('dialog',d=>void d.accept());
    await button('Discard playtest').click();
    await expect(page.getByLabel('New story title')).toBeVisible();
});

test('Studio builds, approves and begins an open-ended edition without a scene graph',async({page})=>{
    await page.goto('/');
    await page.getByLabel('Name').fill('BuilderTester');
    await page.getByLabel('Password').fill('BuilderTester long password');
    const button=(name:string)=>page.getByRole('button',{name,exact:true});
    await button('Sign in').click();
    await page.getByRole('link',{name:'Library',exact:true}).click();
    await page.getByRole('link',{name:'Campaign Studio'}).click();
    await button('New full campaign').click();
    const editor=page.getByRole('group',{name:'Open-ended campaign'});
    await editor.getByLabel('Campaign title').fill('The Foundry');
    await editor.getByLabel('Author').fill('Demo');
    await editor.getByLabel('Opening location').fill('Lighthouse');
    await editor.getByLabel('Starting date and time').fill('2026-01-08T17:35');
    await editor.getByLabel('New player name').fill('Lou');
    await editor.getByLabel('Opening message').fill('A foghorn sounds.');
    await button('Review campaign payload').click();
    await button('Validate campaign').click();
    await button('Approve and install').click();
    await button('Start Campaign').first().click();
    await page.getByRole('dialog').getByRole('button',{name:'Start Campaign'}).click();
    await expect(page.getByText('A foghorn sounds.',{exact:true})).toHaveCount(1);
    await expect(button('Alternate timeline')).toHaveCount(0);
});

test('phone regenerates a narrated campaign choice while keeping the opening fixed',async({page})=>{
    await page.setViewportSize({width:390,height:844});
    await page.goto('/');
    await page.getByLabel('Name').fill('AlternateTester');
    await page.getByLabel('Password').fill('AlternateTester long password');
    const button=(name:string)=>page.getByRole('button',{name,exact:true});
    await button('Sign in').click();
    await page.getByRole('link',{name:'Library',exact:true}).click();
    await page.getByRole('link',{name:'Campaign Studio'}).click();
    await button('Install campaign').click();
    const {payload}=JSON.parse(readFileSync(join(import.meta.dirname,'../../../fixtures/clock-shop.campaign.json'),'utf8'));
    payload.narrative=[
        {title:'Shop',text:'The workshop.',choices:[{label:'Wind the clock',target:1,operations:[{kind:'clock.advance',payload:{minutes:3}}]}]},
        {title:'Ready',text:'The gears engage.',choices:[]},
    ];
    const ordered=JSON.stringify(payload,(_,v)=>v && typeof v==='object' && !Array.isArray(v)
        ? Object.fromEntries(Object.keys(v).sort().map(k=>[k,v[k]])) : v);
    const checksum=createHash('sha256').update(ordered).digest('hex');
    await page.getByLabel('Campaign file',{exact:true}).setInputFiles({name:'trial.json',mimeType:'application/json',
        buffer:Buffer.from(JSON.stringify({payload,checksum}))});
    await button('Validate campaign').click();
    await button('Approve and install').click();
    await page.getByRole('region',{name:'Campaigns'}).getByRole('button',{name:'Start Campaign',exact:true}).first().click();
    await page.getByRole('dialog').getByRole('button',{name:'Start Campaign'}).click();
    await expect(page.getByLabel('Your turn')).toBeVisible();
    await expect(button('Alternate timeline')).toHaveCount(0);
    await page.getByLabel('Your turn').fill('Wind the clock');
    await button('Send').click();
    await expect(button('Alternate timeline')).toBeVisible({timeout:15000});
    await page.reload();
    await button('Rewrite reply').click();
    await expect(page.getByTestId('pending')).toBeVisible();
    await expect(button('Undo the edit')).toBeVisible({timeout:15000});
    await expect(page.getByTestId('message')).toHaveCount(3);
    await page.reload();
    await expect(button('Rewrite reply')).toBeVisible();
    await button('Alternate timeline').click();
    await expect(page.getByRole('group',{name:'Reply 2 of 2'})).toBeVisible({timeout:15000});
});
