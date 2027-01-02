import { test,expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { DiagnosticReport, DiagnosticReportV2 } from '@cn2/contracts';
import { kitchen,box } from './play.ts';

test('Story diagnostics load on demand and download only the safe report',async({page})=>{
    const k=await kitchen(page,'Synthetic private title');
    await box(page).fill('I write a private synthetic line.');
    await page.getByRole('button',{name:'Send',exact:true}).click();
    await expect(page.getByTestId('message')).toHaveCount(2,{timeout:15000});
    let reads=0;
    page.on('request',r=>{if(r.url().includes('/diagnostics?')) reads++;});
    await page.getByRole('button',{name:'Storyteller',exact:true}).filter({visible:true}).click();
    const toggle=page.getByText('Story diagnostics',{exact:true});
    await expect(toggle).toBeVisible();
    expect(reads).toBe(0);
    await page.route('**/me/preferences?sample',r=>r.fulfill({status:503,body:'private response'}));
    await page.evaluate(async()=>{await fetch('/api/v2/me/preferences?sample');});
    await page.getByRole('heading',{name:'Storyteller',exact:true}).evaluate(h=>{
        h.addEventListener('click',()=>{const end=performance.now()+140; while(performance.now()<end) { /* synthetic main thread delay */ }},{once:true});
        (h as HTMLElement).click();
    });
    await page.evaluate(()=>new Promise(requestAnimationFrame));
    const response=page.waitForResponse(r=>r.url().includes('/diagnostics?'));
    await toggle.click();
    const result=await response;
    expect(result.status()).toBe(200);
    expect(result.headers()['cache-control']).toContain('no-store');
    const button=page.getByRole('button',{name:'Download diagnostic report'});
    await expect(button).toBeVisible();
    await page.getByText(/^Model runs \(/).click();
    await page.setViewportSize({width:390,height:844});
    await expect(button).toBeVisible();
    expect(await page.locator('.panel-body').evaluate(p=>p.scrollWidth<=p.clientWidth+1)).toBe(true);
    const pending=page.waitForEvent('download');
    await button.click();
    const text=readFileSync(await (await pending).path(),'utf8');
    const report=DiagnosticReport.parse(JSON.parse(text));
    expect(report.device?.some(x=>x.kind==='slow-click')).toBe(true);
    expect(text).not.toContain('private response');
    const {device: _device,...server}=report;
    expect(server).toEqual((await result.json()).report);
    for(const value of ['private synthetic','Synthetic private',k.at.slice(9),'"models"']) expect(text).not.toContain(value);
    const detailed=page.getByRole('button',{name:'Download detailed report (v2)'});
    for (const [width,height] of [[360,420],[820,740]] as const) {
        await page.setViewportSize({width,height});
        await page.locator('.panel-body').evaluate(p=>p.style.fontSize='125%');
        await detailed.focus();
        await expect(detailed).toBeFocused();
        expect(await page.locator('.panel-body').evaluate(p=>p.scrollWidth<=p.clientWidth+1)).toBe(true);
    }
    const next=page.waitForEvent('download');
    await detailed.press('Enter');
    const v2=readFileSync(await (await next).path(),'utf8');
    // The browser harness uses the open streaming writer, which has no model receipts.
    const detailedReport=DiagnosticReportV2.parse(JSON.parse(v2));
    expect(detailedReport.details).toEqual((await result.json()).details);
    expect(detailedReport.details).toHaveLength(report.runs.length);
    for(const value of ['private synthetic','Synthetic private',k.at.slice(9),'"models"']) expect(v2).not.toContain(value);
    // Exercise the owner view with a populated synthetic read as well.
    const sample=await result.json();
    sample.report.runs=[{ref:1,at:sample.report.generated,used:null,room:null,corrections:1,clockCorrections:0,steps:[],signals:[]}];
    sample.attempts=['opaque-transient-reference'];
    sample.details=[{run:1,scope:'linked',elapsed:{saved:130,tracked:240},turn:2,branch:1,revision:1,parent:null,mode:'queued',result:'replaced',
        minutes:2,staged:2,net:0,carryIn:149,carryOut:1,operations:1,holds:0,due:1,steps:[]}];
    await page.route('**/diagnostics?**',route=>route.fulfill({json:sample}));
    await page.getByRole('button',{name:'Refresh diagnostics'}).click();
    const run=page.getByText(/Run 1 .*Linked history/);
    if(!await run.isVisible()) await page.getByText(/^Model runs \(/).click();
    await run.click();
    await expect(page.getByText(/Recorded 2 min.*net 0 min/)).toBeVisible();
    await expect(page.getByText(/Server saved 130.*Tracking complete 240/)).toBeVisible();
    const timingFile=page.waitForEvent('download');
    await detailed.click();
    const raw=readFileSync(await (await timingFile).path(),'utf8');
    expect(raw).not.toContain('opaque-transient-reference');
    expect(DiagnosticReportV2.parse(JSON.parse(raw)).details[0]?.elapsed?.tracked).toBe(240);
    await expect.poll(()=>reads).toBe(2);
});
