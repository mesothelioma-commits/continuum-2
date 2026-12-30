import test from 'node:test';
import assert from 'node:assert/strict';
import {inventoryText} from '../src/roles/director.ts';
import {unsafeEdit} from '../src/roles/core.ts';

test('large inventories keep every field and identifier with fewer repeated tokens',()=>{
    const items=Array.from({length:750},(_,i)=>({id:crypto.randomUUID(),name:'Tool '+i,holder:{kind:'place',id:'shelf-'+(i%12)},qty:1,sort:'tool',condition:'new'}));
    const raw=JSON.stringify(items), compact=inventoryText(items);
    const restored=compact.split('\n').flatMap(line=>{
        const group=JSON.parse(line);
        return group['items [id,name,qty,attributes?]'].map(([id,name,qty,extra]:[string,string,number,object])=>({id,name,holder:group.holder,qty,...extra}));
    });
    assert.deepEqual(restored.sort((a,b)=>a.name.localeCompare(b.name)),items.sort((a,b)=>a.name.localeCompare(b.name)));
    assert.ok(compact.length<raw.length*0.8);
    assert.equal(inventoryText(items.slice(0,2)),JSON.stringify(items.slice(0,2)));
});
test('a wardrobe citation does not establish an invented fastening',()=>{
    assert.ok(unsafeEdit('a sleeve','an open coat','Robin: wearing: coat.',''));
    assert.equal(unsafeEdit('a sleeve','an open coat','Robin: wearing: coat [open].',''),null);
});
