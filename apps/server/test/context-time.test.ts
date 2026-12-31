import test from 'node:test';
import assert from 'node:assert/strict';
import { setup, NOTHING, read, wait, op } from './play.ts';

const estimate = (quote:string,minutes:number,status='done') => ({text:JSON.stringify({ops:[],elapsed:{quote,minutes,status}})});
async function check(text:string,minutes:number,extract=NOTHING,player='I nod.',mode='normal') {
    const e = setup({narrate:{text},extract},{settings:{maxAdvanceMinutes:mode==='limit'?5:60,track:mode!=='off'}});
    try {
        if (mode==='pause') e.run(op('clock.pause',{paused:true}));
        await e.turn(player);
        assert.equal(e.now().slice(11,16),new Date(Date.UTC(2026,2,2,15,1+minutes)).toISOString().slice(11,16),text);
        assert.ok(e.models.count('extract')<=1);
    } finally { e.store.close(); }
}

test('one contextual total covers unfamiliar tasks, implied transitions and overlapping conversation',async()=>{
    const end='Robin mounts the last specimen';
    await check('They sort the fossils. '+end+'.',23,estimate(end,23));
    await check('They walk home. '+end+'. "'+'hello '.repeat(170)+'"',14,estimate(end,14));
    await check('The hall falls silent.',8,estimate('I tune the harpsichord',8),'I tune the harpsichord.');
    await check('They walk home.',5);
    await check('Three minutes later they arrive.',3,read(wait(3,'Three minutes later')));
});
test('context cannot rely on projected, reported, invented or repeated evidence',async()=>{
    const q='they calibrate the prism';
    for (const text of ['If '+q+', it might work.', '"'+q+'."', 'Tomorrow '+q+'.', q+'. '+q+'.','They sit quietly.'])
        await check(text,0,estimate(q,12));
    for (const mode of ['limit','pause','off']) await check(q+'.',0,estimate(q,12),'I nod.',mode);
    await check(q+'.',0,estimate(q,61));
    await check(q+'.',0,estimate(q,12,'planned'));
    await check('She waits for ten minutes.',10,estimate('She waits for ten minutes',32));
});
