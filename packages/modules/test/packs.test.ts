import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { replay, validate, type HistoryEvent } from '@cn2/core';
import { CATALOG, editions, packBundle, packDefaults, type PackChoice } from '../src/index.ts';

const sources=readFileSync(new URL('../src/packs/original.json',import.meta.url),'utf8').replaceAll('\r\n','\n').slice(2,-3).split(/(?<=\n),\n/);
const rows=readFileSync(new URL('../../../registers/packs.csv',import.meta.url),'utf8').trim().split(/\r?\n/).slice(1);
const on=editions.map(({id,version})=>({id,version,on:true,options:{}}));
function apply(packs:PackChoice[], history:HistoryEvent[]=[]) {
    const bundle=packBundle(CATALOG,replay(CATALOG,history).bundle,packs);
    const event:HistoryEvent={id:'e'+history.length,seq:history.length+1,body:{type:'modules.changed',action:'set',bundle:[...bundle]}};
    validate(CATALOG,history,event.body);
    return [...history,event];
}
test('exact original shelf',()=>{
    assert.equal(rows.length,25);
    assert.equal(sources.length,25);
    assert.equal(editions.length,34);
    assert.equal(new Set(editions.map(p=>p.id)).size,34);
});
for(const [i,p] of editions.slice(0,sources.length).entries()) test('original pack '+p.id,()=>{
    const [,id,version,,hash]=rows[i]!.split(',');
    assert.equal(id,p.id);
    assert.equal(version,p.version);
    assert.equal(createHash('sha256').update(sources[i]!).digest('hex'),hash);
    const toggle=(options:PackChoice['options'])=>apply([{...on[i]!,options}]);
    const history=toggle({});
    const end=replay(CATALOG,apply([],history));
    assert.deepEqual(end.world['packs'],{changes:[]});
    const defaults=packDefaults(p);
    for(const [k,v] of Object.entries(defaults)) {
        const o=p.options?.find(o=>o.id===k);
        for(const value of o?.choices?.map(c=>c.id)??[typeof v==='boolean'?!v:'example']) toggle({[k]:value});
    }
});
test('all chat and content editions together, including all platforms',()=>{
    const history=apply(on.map(x=>x.id==='creator-platforms'?{...x,options:Object.fromEntries(Object.keys(packDefaults(editions.find(p=>p.id===x.id)!)).filter(k=>k.startsWith('platform-')).map(k=>[k,true]))}:x));
    const w=replay(CATALOG,history).world;
    assert.equal(Object.keys((w['media'] as {outlets:object}).outlets).length,4);
    assert.deepEqual(replay(CATALOG,apply([],history)).world['packs'],{changes:[]});
    assert.throws(()=>apply([...on,on[0]!]));
    assert.throws(()=>apply([{...on[0]!,options:{tone:'invalid'}}]));
});
