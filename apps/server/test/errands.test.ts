import test from 'node:test';
import assert from 'node:assert/strict';
import { setup, NOTHING, read, wait } from './play.ts';

async function check(reply: string, minutes: number, player = 'I nod.', extract = NOTHING) {
    const e = setup({ narrate: { text: reply }, extract });
    try {
        await e.turn(player);
        assert.equal(e.now().slice(11,16), new Date(Date.UTC(2026,2,2,15,1+minutes)).toISOString().slice(11,16),reply);
        assert.equal(e.models.count('extract'),1);
    } finally { e.store.close(); }
}

test('walk and shopping use distinct intervals, including implied arrival and a later unrelated negative',async()=>{
    await check('Halfway down the street they pass an old tree. Robin grabs a cart, but does not find a map. They browse one aisle after another. Sam smiles as they compare fruit. Robin heads for checkout.',17);
    await check('They walk to the supermarket. Then they shop for groceries.',17,'We walk to the supermarket.');
    await check('Robin walks three blocks to the park.',6);
    await check('They finish their shopping.',12);
    await check('They walk to the shop. They wait for five minutes.',5,'I nod.',read(wait(5,'They wait for five minutes.')));
});
test('shopping cues cannot create time from plans, quotes or a location alone',async()=>{
    for (const t of ['They might shop for groceries.', '"We walk to the market."', 'They walk to the window.',
        'They plan to walk home.', 'Halfway down the street a bird sings.', 'She heads to checkout.',
        'They do not take a basket. They see an aisle. They head to checkout.']) await check(t,0);
});
